import { SpecCase, SpecSuite, Step } from '../types';
import { uniqueName } from '../names';
import { byEndpoint, headerLines, usesUnique } from './common';
import { cypressAuth, cypressSettings, cypressWhen } from './cypress';
import { CHECKS, CLEANUP, FAST, REQUEST_HELPERS, authHelpers, formats } from './jsHarness';
import { JS_DIALECTS, JsDialect, JsFramework } from './jsDialects';
import { access, assertion, js, quote, statusArgument } from './jsSyntax';
import { comment, indentLines } from './literal';

const VERBS: Record<string, string> = { POST: 'created', PUT: 'updated', PATCH: 'updated', DELETE: 'deleted' };

const RESERVED = ['res', 'schemas', 'credential', 'cleanups', 'context', 'page', 'browser', 'request', 'test', 'expect', 'unique', 'options', 'http', 'check', 'group'];

function call(step: Step): string {
  const options = [
    ...(step.auth === 'session' ? [] : [`auth: ${quote(step.auth)}`]),
    ...(Object.keys(step.query).length > 0 ? [`query: ${js(step.query)}`] : []),
    ...(Object.keys(step.headers).length > 0 ? [`headers: ${js(step.headers, 2)}`] : []),
    ...(step.body ? [`${step.body.kind}: ${js(step.body.value, 2)}`] : []),
  ];
  const line = `api(${quote(step.method)}, ${js(`{{env:${step.base}}}${step.path}`)}`;
  if (options.length === 0) return `${line})`;
  const short = `${line}, { ${options.join(', ')} })`;
  return short.length < 140 && !short.includes('\n') ? short : `${line}, {\n${options.map((option) => `  ${option},`).join('\n')}\n})`;
}

/** Saves values, registers the clean-up, then checks. A failed check still cleans up. */
function afterCall(step: Step, name: string, dialect: JsDialect): string[] {
  const { expect } = step;
  const saved = Object.entries(step.save).map(([variable, path]) => `const ${variable} = ${access(`${name}.body`, path)};`);
  const [owner] = Object.keys(step.save);
  const undo = step.undo ? [`if (${owner}) onCleanup(() => ${call(step.undo)});`] : [];
  return [
    ...saved,
    ...undo,
    `expectStatus(${name}, ${statusArgument(expect.status)});`,
    ...(expect.schema ? [`expectSchema(${name}, schemas.${expect.schema});`] : []),
    ...expect.assertions.map((check) => assertion(check, name, dialect.style, 0)),
    ...(expect.maxMs ? [`expectFast(${name}, ${expect.maxMs});`] : []),
  ];
}

function body(item: SpecCase, dialect: JsDialect): string {
  const taken = new Set([...RESERVED, ...item.steps.flatMap((step) => Object.keys(step.save))]);
  const named = item.steps.map((step, i) => {
    const last = i === item.steps.length - 1;
    const base = last && item.kind !== 'flow' ? 'res' : VERBS[step.method] ?? (Object.values(step.save).some((path) => path.includes('[')) ? 'listed' : 'found');
    const name = base === 'res' ? base : uniqueName(base, taken);
    taken.add(name);
    return { step, name, note: item.kind === 'flow' ? [`// ${comment(step.title)}`] : [] };
  });
  const start = usesUnique(item) ? ['const unique = uniqueId();'] : [];
  if (!dialect.chained) {
    const blocks = named.map(({ step, name, note }) => [...note, `const ${name} = ${dialect.blocking ? '' : 'await '}${call(step)};`, ...afterCall(step, name, dialect)].join('\n'));
    return [...start, blocks.join('\n\n')].join('\n');
  }
  const nested = named.reduceRight((inner, { step, name, note }) => {
    const lines = [...afterCall(step, name, dialect), ...(inner ? ['', inner] : [])].join('\n');
    return [...note, `${call(step)}.then((${name}) => {`, indentLines(lines, 2), '});'].join('\n');
  }, '');
  return [...start, nested].join('\n');
}

function renderCase(item: SpecCase, dialect: JsDialect): string {
  const conditions = [...(item.requires ?? []), ...(item.destructive ? ['RUN_DESTRUCTIVE'] : [])];
  if (dialect.chained && item.kind === 'exploratory') conditions.unshift('RUN_EXPLORATORY');
  const ready = `${dialect.chained ? '() => ' : ''}${conditions.join(' && ')}`;
  const runner = conditions.length > 0 ? `when(${ready})` : dialect.test;
  return `${runner}(${quote(item.title)}, ${dialect.chained || dialect.blocking ? '() =>' : 'async () =>'} {\n${indentLines(body(item, dialect), 2)}\n});`;
}

function sections(suite: SpecSuite, dialect: JsDialect): string[] {
  const { cases } = suite;
  const has = (test: (item: SpecCase) => boolean) => cases.some(test);
  const flagNames = [
    ...(has(({ destructive }) => !!destructive) ? ['RUN_DESTRUCTIVE'] : []),
    ...(has(({ kind }) => kind === 'exploratory') ? ['RUN_EXPLORATORY'] : []),
  ];
  const constants = suite.env.map(({ name, defaultValue }) => `const ${name} = ${dialect.env(name)}${defaultValue === undefined ? '' : ` || ${quote(defaultValue)}`};`);
  const flags = flagNames.map((name) => `const ${name} = String(${dialect.env(name)}) === '1';`);
  const skip = dialect.blocking ? '(() => {})' : `${dialect.test}.skip`;
  const conditional = dialect.chained ? [cypressWhen] : has((item) => !!item.destructive || !!item.requires) ? [`// Skips a test when something it needs is not set.\nconst when = (ready/*any*/) => (ready ? ${dialect.test} : ${skip});`] : [];
  const cleanup = dialect.chained ? CLEANUP.slice(0, CLEANUP.indexOf('async function')).trimEnd() : CLEANUP;
  return [
    ...(dialect.imports ? [dialect.imports] : []),
    dialect.chained ? cypressSettings(suite.env, flagNames) : [...constants, ...flags].join('\n'),
    `// Shapes seen in the recorded responses.\nconst schemas = ${js(suite.schemas as never)};`,
    formats(), CHECKS,
    ...(has(({ steps }) => steps.some(({ expect }) => expect.maxMs)) ? [FAST] : []),
    REQUEST_HELPERS, dialect.chained ? cypressAuth(suite) : authHelpers(suite), dialect.transport, cleanup, dialect.hooks, ...conditional,
  ];
}

function suites(suite: SpecSuite, dialect: JsDialect): string {
  const groups = byEndpoint(suite.cases.filter(({ kind }) => kind !== 'exploratory')).map(([endpoint, cases]) =>
    `${dialect.describe}(${quote(endpoint)}, () => {\n${indentLines(cases.map((item) => renderCase(item, dialect)).join('\n\n'), 2)}\n});`);
  const probes = suite.cases.filter(({ kind }) => kind === 'exploratory');
  if (probes.length > 0) {
    const inner = probes.map((item) => renderCase({ ...item, title: `${item.endpoint} ${item.title}` }, dialect)).join('\n\n');
    const open = dialect.blocking ? 'if (RUN_EXPLORATORY) group' : dialect.chained ? 'describe' : `(RUN_EXPLORATORY ? ${dialect.describe} : ${dialect.describe}.skip)`;
    groups.push(`// The recording did not show how the API answers these, so they run only with RUN_EXPLORATORY=1.\n${open}('exploratory', () => {\n${indentLines(inner, 2)}\n});`);
  }
  const all = groups.join('\n\n');
  return dialect.blocking ? `export default function () {\n${indentLines(all, 2)}\n}` : all;
}

const annotate = (code: string, typescript: boolean): string => code
  .replace(/\/\*(any(?:\[\])?)\*\//g, typescript ? ': $1' : '')
  .replace(/\/\*Promise\*\//g, typescript ? ': Promise<any>' : '');

export function renderJavaScript(suite: SpecSuite, framework: JsFramework): string {
  const dialect = JS_DIALECTS[framework];
  const header = headerLines(suite, dialect.command).map((line) => `// ${line}`.trimEnd()).join('\n');
  const annotated = annotate(sections(suite, dialect).join('\n\n'), !!dialect.typescript);
  const helpers = dialect.blocking ? annotated.replace(/\basync (?=function|\(|_)/g, '').replace(/\bawait /g, '') : annotated;
  return `${header}\n${helpers}\n\n${suites(suite, dialect)}\n`;
}
