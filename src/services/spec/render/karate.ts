import { FORMAT_PATTERNS } from '../jsonSchema';
import { parts } from '../placeholders';
import { Json, SpecCase, SpecSuite, Step } from '../types';
import { headerLines, usesUnique } from './common';
import { invalidValue, loginVariables, missingLogin } from './jsHarness';
import { js } from './jsSyntax';
import { Syntax, comment, indentLines, literal } from './literal';

const quote = (text: string): string => `'${JSON.stringify(text).slice(1, -1).replace(/\\"/g, '"').replace(/'/g, "\\'")}'`;
const reference = (item: { variable: string } | { env: string } | { unique: true }): string => ('variable' in item ? item.variable : 'env' in item ? item.env : 'unique');

/** A plain JavaScript expression, joined with + because older engines lack template literals. */
const expression = (text: string): string => parts(text).map((item) => ('text' in item ? quote(item.text) : reference(item))).join(' + ') || "''";

/** Karate evaluates `#(...)` inside JSON. */
const EMBEDDED: Syntax = {
  text: (text) => JSON.stringify(text),
  mixed: (items) => JSON.stringify(`#(${items.map((item) => ('text' in item ? quote(item.text) : reference(item))).join(' + ')})`),
  reference: (item) => JSON.stringify(`#(${reference(item)})`),
  key: (name) => JSON.stringify(name),
  constants: { true: 'true', false: 'false', null: 'null' },
};

/** One line, because a feature step ends at the line break. */
const json = (value: Json): string => literal(value, EMBEDDED).replace(/,\n\s*([}\]])/g, ' $1').replace(/\n\s*/g, ' ');

const access = (path: string): string => (path.startsWith('[') ? `response${path}` : path ? `response.${path}` : 'response');

function checks(step: Step): string[] {
  const { status, schema, assertions, maxMs } = step.expect;
  const rules = status.map((rule) => (typeof rule === 'number' ? `responseStatus == ${rule}` : `(responseStatus >= ${rule[0]}00 && responseStatus <= ${rule[0]}99)`));
  return [
    status.length === 1 && typeof status[0] === 'number' ? `Then status ${status[0]}` : `Then assert ${rules.join(' || ')}`,
    ...(schema ? [`And match schemaErrors(response, schemas.${schema}, 'body') == []`] : []),
    ...assertions.map(({ path, op, value = null }) => {
      if (op === 'absent') return `And match ${access(path)} == '#notpresent'`;
      if (op === 'notEmpty') return `And assert ${access(path)}.length > 0`;
      if (op === 'maxItems') return `And assert ${access(path)}.length <= ${String(value)}`;
      return `And match ${access(path)} == ${typeof value === 'string' ? expression(value) : json(value)}`;
    }),
    ...(maxMs ? [`And assert responseTime <= ${maxMs}`] : []),
  ];
}

const nullSafe = (path: string): string => {
  const keys = access(path).replace(/^response/, '').match(/\.\w+|\[\d+\]/g) ?? [];
  const guards = keys.map((_, i) => `response${keys.slice(0, i).join('')}`);
  return `${guards.join(' && ')} ? ${access(path)} : null`;
};

function request(step: Step, suite: SpecSuite): string[] {
  const { auth } = suite;
  const header = step.auth === 'invalid' ? quote(invalidValue(auth)) : `${auth.prefix ? `${quote(auth.prefix)} + ` : ''}session.credential`;
  const { body } = step;
  const lines = [
    `Given url ${expression(`{{env:${step.base}}}${step.path}`)}`,
    ...Object.entries(step.query).map(([key, value]) => `And param ${/^\w+$/.test(key) ? key : quote(key)} = ${Array.isArray(value) ? `[${value.map(expression).join(', ')}]` : expression(value)}`),
    ...Object.entries(step.headers).map(([key, value]) => `And header ${key} = ${expression(value)}`),
    ...(auth.kind !== 'none' && step.auth !== 'none' ? [`And header ${auth.headerName} = ${header}`] : []),
    ...(body?.kind === 'json' ? [`And request ${json(body.value)}`] : []),
    ...(body?.kind === 'form' ? Object.entries(body.value as Record<string, Json>).map(([key, value]) => `And form field ${key} = ${Array.isArray(value) ? `[${value.map((one) => expression(String(one))).join(', ')}]` : expression(String(value))}`) : []),
    ...(body?.kind === 'text' ? [`And request ${expression(String(body.value))}`] : []),
  ];
  // Karate insists on a body for these methods.
  if (!body && /^(POST|PUT|PATCH)$/.test(step.method)) lines.push("And request ''");
  return [...lines, `When method ${step.method.toLowerCase()}`];
}

function undoLine(step: Step, suite: SpecSuite): string[] {
  if (!step.undo) return [];
  const [owner] = Object.keys(step.save);
  const { auth } = suite;
  const header = auth.kind !== 'none' && step.undo.auth === 'session' ? `.header(${quote(auth.headerName)}, ${auth.prefix ? `${quote(auth.prefix)} + ` : ''}session.credential)` : '';
  return [`* def cleanupUrl = ${owner} ? ${expression(`{{env:${step.undo.base}}}${step.undo.path}`)} : null`,
    `* configure afterScenario = function() { if (cleanupUrl) karate.http(cleanupUrl)${header}.delete() }`];
}

function scenario(item: SpecCase, suite: SpecSuite): string {
  const conditions = [...(item.requires ?? []), ...(item.destructive ? ["env('RUN_DESTRUCTIVE')"] : []), ...(item.kind === 'exploratory' ? ["env('RUN_EXPLORATORY')"] : [])];
  const lines = [
    ...(conditions.length > 0 ? [`* if (!(${conditions.join(' && ')})) karate.abort()`] : []),
    ...(usesUnique(item) ? ["* def unique = java.util.UUID.randomUUID().toString().substring(0, 12) + ''"] : []),
    ...item.steps.flatMap((step) => [
      ...(item.kind === 'flow' ? [`# ${comment(step.title)}`] : []),
      ...request(step, suite),
      ...Object.entries(step.save).map(([name, path]) => `* def ${name} = ${nullSafe(path)}`),
      ...undoLine(step, suite),
      ...checks(step),
    ]),
  ];
  return `${item.kind === 'exploratory' ? '@exploratory\n' : ''}Scenario: ${comment(`${item.endpoint}: ${item.title}`)}\n${indentLines(lines.join('\n'), 2)}`;
}

function signIn({ auth }: SpecSuite): string[] {
  if (auth.kind === 'none') return [];
  const { login } = auth;
  const names = loginVariables(auth);
  const read = login?.tokenPath ? `res.body.${login.tokenPath}` : "res.header('set-cookie').split(';')[0]";
  const call = login ? `
  if (${names.map((name) => `!${name}`).join(' || ') || 'false'}) { karate.log(${quote(missingLogin(auth))}); return { credential: null } }
  var res = karate.http(${expression(`{{env:${login.base}}}${login.path}`)}).header('Content-Type', '${login.body.kind === 'form' ? 'application/x-www-form-urlencoded' : 'application/json'}').post(${login.body.kind === 'form'
    ? Object.entries(login.body.value as Record<string, string>).map(([key, value], i) => `${quote(`${i ? '&' : ''}${key}=`)} + encodeURIComponent(${expression(value)})`).join(' + ')
    : js(login.body.value)});
  return { credential: ${read} }` : `
  karate.log(${quote(missingLogin(auth))});
  return { credential: null }`;
  return [`* def signIn =\n"""\nfunction() {\n  if (${auth.env}) return { credential: ${auth.env} };${call}\n}\n"""`, '* def session = callonce signIn'];
}

const SCHEMA_CHECK = `* def schemaErrors =
"""
function check(value, schema, at) {
  if (value === undefined) return [at + ' is missing'];
  var types = schema.type ? [].concat(schema.type) : [];
  var type = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
  if (types.length > 0 && types.indexOf(type) < 0) return [at + ' should be ' + types.join(' or ') + ' but is ' + type];
  var errors = [];
  if (type === 'array') {
    for (var i = 0; i < value.length; i++) errors = errors.concat(check(value[i], schema.items || {}, at + '[' + i + ']'));
  } else if (type === 'object') {
    var keys = Object.keys(value);
    (schema.required || []).forEach(function(key) { if (keys.indexOf(key) < 0) errors.push(at + '.' + key + ' is missing') });
    keys.forEach(function(key) { errors = errors.concat(check(value[key], (schema.properties || {})[key] || schema.additionalProperties || {}, at + '.' + key)) });
  } else if (type === 'string') {
    if (schema.format && !new RegExp(formats[schema.format]).test(value)) errors.push(at + ' should be a ' + schema.format);
    if (schema.minLength && value.length < schema.minLength) errors.push(at + ' should not be empty');
  } else if (value < schema.minimum) errors.push(at + ' should be at least ' + schema.minimum);
  return errors;
}
"""`;

export function renderKarate(suite: SpecSuite): string {
  const patterns = Object.fromEntries(Object.entries(FORMAT_PATTERNS).map(([name, pattern]) => [name, pattern.flags.includes('i') ? pattern.source.replace(/a-f/g, 'a-fA-F') : pattern.source]));
  const background = [
    `* def env = function(name, fallback) { var value = java.lang.System.getenv(name); return value ? value + '' : fallback }`,
    ...suite.env.map(({ name, defaultValue }) => `* def ${name} = env('${name}', ${defaultValue === undefined ? 'null' : quote(defaultValue)})`),
    '* configure followRedirects = false',
    `* def formats = ${JSON.stringify(patterns)}`,
    `# Shapes seen in the recorded responses.\n* def schemas =\n"""\n${JSON.stringify(suite.schemas, null, 2)}\n"""`,
    SCHEMA_CHECK,
    ...signIn(suite),
  ];
  return `${headerLines(suite, 'java -jar karate.jar').map((line) => `# ${line}`.trimEnd()).join('\n')}
Feature: ${comment(suite.title)}

Background:
${indentLines(background.join('\n'), 2)}

${suite.cases.map((item) => scenario(item, suite)).join('\n\n')}
`;
}
