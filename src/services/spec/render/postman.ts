import { SpecCase, SpecSuite, Step } from '../types';
import { UNIQUE } from '../placeholders';
import { formPairs } from '../httpBody';
import { FORMAT_PATTERNS } from '../jsonSchema';
import { Json, JsonSchema } from '../types';
import { byEndpoint, headerLines, usesUnique } from './common';
import { invalidValue, loginVariables, missingLogin } from './jsHarness';
import { access, js } from './jsSyntax';

/** Postman reads `{{name}}` itself, so placeholders only need renaming. */
const own = (text: string): string => text.replace(/\{\{env:(\w+)\}\}/g, '{{$1}}');

const script = (listen: 'test' | 'prerequest', lines: string[]) => ({ listen, script: { type: 'text/javascript', exec: lines.flatMap((line) => line.split('\n')) } });

/** Postman checks schemas with ajv, which wants patterns spelled out. */
export function standardSchema(schema: JsonSchema): Record<string, unknown> {
  const { format, properties, items, additionalProperties, ...rest } = schema;
  const pattern = format && FORMAT_PATTERNS[format];
  const source = pattern?.flags.includes('i') ? pattern.source.replace(/a-f/g, 'a-fA-F') : pattern?.source;
  return {
    ...rest,
    ...(source ? { pattern: source } : {}),
    ...(properties ? { properties: Object.fromEntries(Object.entries(properties).map(([name, child]) => [name, standardSchema(child)])) } : {}),
    ...(items ? { items: standardSchema(items) } : {}),
    ...(additionalProperties ? { additionalProperties: standardSchema(additionalProperties) } : {}),
  };
}

/** Turns an expected value into script code that reads saved variables. */
function expected(value: Json): string {
  if (typeof value !== 'string' || !value.includes('{{')) return js(value);
  const saved = value.match(/^\{\{(\w+)\}\}$/);
  // JSON.stringify, not js(): the placeholder has to reach Postman as text.
  return saved ? `pm.collectionVariables.get('${saved[1]}')` : `pm.variables.replaceIn(${JSON.stringify(own(value))})`;
}

function checks(step: Step, suite: SpecSuite): string[] {
  const { expect } = step;
  const label = step.title.slice(0, 80);
  const rules = expect.status.map((rule) => (typeof rule === 'number' ? `pm.response.code === ${rule}` : `Math.floor(pm.response.code / 100) === ${rule[0]}`));
  const saved = Object.entries(step.save);
  const needsBody = saved.length > 0 || expect.assertions.length > 0;
  return [
    ...(needsBody ? ['let body;', 'try { body = pm.response.json(); } catch (error) { body = pm.response.text(); }'] : []),
    ...saved.map(([name, path]) => `pm.collectionVariables.set('${name}', ${access('body', path)});`),
    `pm.test(${js(`${label}: status is ${expect.status.join(' or ')}`)}, () => pm.expect(${rules.join(' || ')}, \`got \${pm.response.code}: \${pm.response.text().slice(0, 300)}\`).to.equal(true));`,
    ...(expect.schema ? [`pm.test(${js(`${label}: body matches its schema`)}, () => pm.response.to.have.jsonSchema(${js(standardSchema(suite.schemas[expect.schema]) as Json)}));`] : []),
    ...expect.assertions.map(({ path, op, value = null }) => {
      const actual = access('body', path);
      const what = path || 'body';
      if (op === 'absent') return `pm.test(${js(`${label}: ${what} is absent`)}, () => pm.expect(${actual} == null).to.equal(true));`;
      if (op === 'notEmpty') return `pm.test(${js(`${label}: ${what} has content`)}, () => pm.expect(${actual}?.length).to.be.above(0));`;
      if (op === 'maxItems') return `pm.test(${js(`${label}: ${what} holds at most ${String(value)} items`)}, () => pm.expect(${actual}?.length).to.be.at.most(${js(value)}));`;
      return `pm.test(${js(`${label}: ${what} has the expected value`)}, () => pm.expect(${actual}).to.eql(${expected(value)}));`;
    }),
    ...(expect.maxMs ? [`pm.test(${js(`${label}: answers within ${expect.maxMs} ms`)}, () => pm.expect(pm.response.responseTime).to.be.at.most(${expect.maxMs}));`] : []),
  ];
}

function requestOf(step: Step, suite: SpecSuite, numeric: string[] = []) {
  const { auth } = suite;
  const type = step.body && { json: 'application/json', form: 'application/x-www-form-urlencoded', text: undefined }[step.body.kind];
  const headers = Object.entries(step.headers).map(([key, value]) => ({ key, value: own(value) }));
  if (type) headers.push({ key: 'content-type', value: type });
  if (auth.kind !== 'none' && step.auth === 'session') headers.push({ key: auth.headerName, value: `${auth.prefix}{{${auth.env}}}` });
  if (auth.kind !== 'none' && step.auth === 'invalid') headers.push({ key: auth.headerName, value: invalidValue(auth) });
  const query = Object.entries(step.query).flatMap(([key, value]) => [value].flat().map((item) => ({ key, value: own(item) })));
  const raw = `{{${step.base}}}${own(step.path)}`;
  const { body } = step;
  return {
    method: step.method,
    header: headers,
    url: {
      raw: query.length > 0 ? `${raw}?${query.map(({ key, value }) => `${key}=${value}`).join('&')}` : raw,
      host: [`{{${step.base}}}`],
      path: own(step.path).split('/').slice(1),
      ...(query.length > 0 ? { query } : {}),
    },
    ...(body?.kind === 'json' ? { body: { mode: 'raw', raw: jsonBody(body.value, numeric), options: { raw: { language: 'json' } } } } : {}),
    ...(body?.kind === 'form' ? { body: { mode: 'urlencoded', urlencoded: formPairs(body.value).map(([key, value]) => ({ key, value: own(value), type: 'text' })) } } : {}),
    ...(body?.kind === 'text' ? { body: { mode: 'raw', raw: own(String(body.value)) } } : {}),
  };
}

/** Saved numbers lose the quotes around their placeholder, so they are sent as numbers. */
const jsonBody = (value: Json, numeric: string[]): string =>
  numeric.reduce((text, name) => text.split(`"{{${name}}}"`).join(`{{${name}}}`), own(JSON.stringify(value, null, 2)));

function folder(item: SpecCase, suite: SpecSuite) {
  const conditions = [...(item.requires ?? []), ...(item.destructive ? ['RUN_DESTRUCTIVE'] : []), ...(item.kind === 'exploratory' ? ['RUN_EXPLORATORY'] : [])];
  const skip = conditions.length > 0 ? [`if (!(${conditions.map((name) => `pm.variables.get('${name}')`).join(' && ')})) pm.execution.skipRequest();`] : [];
  const numeric = item.steps.flatMap((step) => step.numeric ?? []);
  const steps = item.steps.map((step, i) => ({
    name: item.kind === 'flow' ? step.title : `${step.method} ${own(step.path)}`,
    event: [
      ...(skip.length > 0 || (i === 0 && usesUnique(item)) ? [script('prerequest', [...skip, ...(i === 0 && usesUnique(item) ? [`pm.collectionVariables.set('unique', Date.now().toString(36) + Math.random().toString(36).slice(2, 7));`] : [])])] : []),
      script('test', checks(step, suite)),
    ],
    request: requestOf(step, suite, numeric),
    response: [],
    ...OWN_COOKIES,
  }));
  const undo = item.steps.flatMap((step) => (step.undo ? [{ step, undo: step.undo }] : [])).reverse().map(({ step, undo }) => ({
    name: `clean up: ${undo.method} ${own(undo.path)}`,
    event: [script('prerequest', [...skip, `if (!pm.collectionVariables.get('${Object.keys(step.save)[0]}')) pm.execution.skipRequest();`])],
    request: requestOf(undo, suite),
    response: [],
    ...OWN_COOKIES,
  }));
  return { name: item.title, item: [...steps, ...undo] };
}

/** Each request says which cookies it sends, so none leak from the one before. */
const OWN_COOKIES = { protocolProfileBehavior: { disableCookies: true } };

function signIn(suite: SpecSuite) {
  const { auth } = suite;
  if (auth.kind === 'none' || !auth.login) return [];
  const { login } = auth;
  const names = loginVariables(auth);
  const read = auth.kind === 'cookie'
    ? "pm.response.headers.filter((header) => header.key.toLowerCase() === 'set-cookie').map((header) => header.value.split(';')[0]).join('; ')"
    : access('pm.response.json()', login.tokenPath!);
  const step: Step = { title: 'sign in', base: login.base, method: login.method, path: login.path, query: {}, headers: {}, body: login.body, auth: 'none', expect: { status: ['2xx'], assertions: [] }, save: {} };
  return [{
    name: 'Sign in',
    event: [
      script('prerequest', [
        `if (pm.variables.get('${auth.env}')) pm.execution.skipRequest();`,
        ...(names.length > 0 ? [`if (!(${names.map((name) => `pm.variables.get('${name}')`).join(' && ')})) throw new Error(${js(missingLogin(auth))});`] : []),
      ]),
      script('test', [
        `pm.test('signs in', () => pm.expect(pm.response.code < 300, pm.response.text().slice(0, 300)).to.equal(true));`,
        `pm.collectionVariables.set('${auth.env}', ${read});`,
      ]),
    ],
    request: requestOf(step, suite),
    response: [],
    ...OWN_COOKIES,
  }];
}

export function renderPostman(suite: SpecSuite): string {
  const probes = suite.cases.filter(({ kind }) => kind === 'exploratory');
  const variables = suite.env.map(({ name, description, defaultValue }) => ({ key: name, value: defaultValue ?? '', description }));
  const collection = {
    info: {
      name: suite.title,
      description: headerLines(suite, 'newman run').slice(1).join('\n').trim(),
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    variable: [...variables, ...(JSON.stringify(suite.cases).includes(UNIQUE) ? [{ key: 'unique', value: '' }] : [])],
    item: [
      ...signIn(suite),
      ...byEndpoint(suite.cases.filter(({ kind }) => kind !== 'exploratory')).map(([name, cases]) => ({ name, item: cases.map((item) => folder(item, suite)) })),
      ...(probes.length > 0 ? [{ name: 'Exploratory (set RUN_EXPLORATORY to 1)', item: probes.map((item) => folder({ ...item, title: `${item.endpoint} ${item.title}` }, suite)) }] : []),
    ],
  };
  return `${JSON.stringify(collection, null, 2)}\n`;
}
