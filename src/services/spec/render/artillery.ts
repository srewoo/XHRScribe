import { Json, JsonSchema, SpecCase, SpecSuite, Step } from '../types';
import { headerLines } from './common';
import { loginVariables } from './jsHarness';
import { comment } from './literal';

const MAX_FIELDS = 15;

/** JSON strings are valid YAML, which avoids YAML's quoting rules altogether. */
const yaml = (value: unknown): string => JSON.stringify(value);

/** Artillery's own placeholders. Its per-user id is reused, so each test adds a number. */
const own = (text: string, position: number): string => text
  .replace(/\{\{env:(\w+)\}\}/g, '{{ $env.$1 }}')
  .replace(/\{\{unique\}\}/g, `{{ $uuid }}-${position}`)
  .replace(/\{\{(\w+)\}\}/g, '{{ $1 }}');

const filled = (value: Json, position: number): Json => JSON.parse(own(JSON.stringify(value), position)) as Json;

/** Fields every recorded response had, down to where arrays start. */
function requiredPaths(schema: JsonSchema | undefined, at = ''): string[] {
  if (!schema?.properties) return [];
  return (schema.required ?? []).flatMap((key) => {
    const path = at ? `${at}.${key}` : key;
    const nested = schema.properties![key]?.type === 'object' ? requiredPaths(schema.properties![key], path) : [];
    return nested.length > 0 ? nested : [path];
  }).filter((path) => /^[\w.$-]+$/.test(path));
}

/** A cookie sign-in lands in the virtual user's own jar, which then answers for every request. */
const usesJar = ({ auth }: SpecSuite): boolean => auth.kind === 'cookie' && auth.login !== undefined;

const isSignIn = (step: Step, { auth }: SpecSuite): boolean => step.path === auth.login?.path && step.method === auth.login?.method;

/** With a jar, requests that must not be signed in have to come before the sign-in. */
function inOrder(cases: SpecCase[], suite: SpecSuite): SpecCase[] {
  if (!usesJar(suite)) return cases;
  const signedIn = (item: SpecCase) => item.steps.some((step) => step.auth === 'session');
  const signsIn = (item: SpecCase) => item.steps.some((step) => isSignIn(step, suite));
  const open = cases.filter((item) => !signedIn(item));
  const session = cases.filter((item) => signedIn(item) && item.steps.every((step) => step.auth === 'session'));
  return [...open.filter((item) => !signsIn(item)), ...open.filter(signsIn), ...session];
}

function request(step: Step, suite: SpecSuite, position: number): string[] {
  const { auth, schemas } = suite;
  const { expect, body } = step;
  const credential = auth.login ? '{{ credential }}' : `{{ $env.${auth.env} }}`;
  const headers = {
    ...Object.fromEntries(Object.entries(step.headers).map(([key, value]) => [key, own(value, position)])),
    ...(auth.kind !== 'none' && step.auth !== 'none' && !(usesJar(suite) && step.auth === 'session') ? { [auth.headerName]: `${auth.prefix}${step.auth === 'invalid' ? 'invalid' : credential}` } : {}),
  };
  const equals = expect.assertions.filter(({ op, value }) => op === 'equals' && value !== null && typeof value !== 'object');
  const captured = [
    ...Object.entries(step.save).map(([name, path]) => ({ json: `$${path.startsWith('[') ? '' : '.'}${path}`, as: name })),
    ...equals.map(({ path }, i) => ({ json: `$${path.startsWith('[') ? '' : '.'}${path}`, as: `actual${i + 1}` })),
  ];
  const status = expect.status[0];
  const fields = expect.schema ? requiredPaths(schemas[expect.schema]).slice(0, MAX_FIELDS) : [];
  return [
    `- ${step.method.toLowerCase()}:`,
    `    url: ${yaml(own(step.base === Object.keys(suite.bases)[0] ? step.path : `{{env:${step.base}}}${step.path}`, position))}`,
    '    followRedirect: false',
    ...(Object.keys(headers).length > 0 ? [`    headers: ${yaml(headers)}`] : []),
    ...(Object.keys(step.query).length > 0 ? [`    qs: ${yaml(filled(step.query, position))}`] : []),
    ...(body ? [`    ${{ json: 'json', form: 'form', text: 'body' }[body.kind]}: ${yaml(filled(body.value, position))}`] : []),
    ...(captured.length > 0 ? ['    capture:', ...captured.map((item) => `      - ${yaml(item)}`)] : []),
    '    expect:',
    `      - statusCode: ${yaml(status)}`,
    ...fields.map((path) => `      - hasProperty: ${yaml(path)}`),
    ...equals.map(({ value }, i) => `      - equals: ${yaml([`{{ actual${i + 1} }}`, own(String(value), position)])}`),
  ];
}

function flow(item: SpecCase, suite: SpecSuite, position: number): string[] {
  const undo = item.steps.some((step) => step.method === 'DELETE') ? [] : item.steps.flatMap((step) => (step.undo ? [step.undo] : []));
  return [`# ${comment(`${item.endpoint}: ${item.title}`)}`, ...[...item.steps, ...undo].flatMap((step) => request(step, suite, position))];
}

export function renderArtillery(suite: SpecSuite): string {
  const { auth } = suite;
  const wanted = suite.cases.filter(({ kind, destructive }) => kind !== 'exploratory' && !destructive);
  const cases = inOrder(wanted, suite);
  const left = wanted.length - cases.length;
  const [target] = Object.keys(suite.bases);
  const { login } = auth;
  const pad = (lines: string[], by: number) => lines.map((line) => ' '.repeat(by) + line);
  const signIn = login ? [
    `- ${login.method.toLowerCase()}:`, `    url: ${yaml(login.path)}`, `    ${login.body.kind}: ${yaml(filled(login.body.value, 0))}`,
    ...(login.tokenPath ? ['    capture:', `      - ${yaml({ json: `$.${login.tokenPath}`, as: 'credential' })}`] : []),
    '    expect:', '      - statusCode: [200, 201, 204]',
  ] : [];
  const before = login?.tokenPath ? [
    'before:', '  flow:',
    ...pad(signIn, 4),
  ] : [];
  const signedInFrom = usesJar(suite) ? cases.findIndex((item) => item.steps.some((step) => step.auth === 'session')) : -1;
  const steps = cases.flatMap((item, i) => [...(i === signedInFrom ? ['# Signs in. The cookie is sent from here on.', ...signIn] : []), ...flow(item, suite, i + 1)]);
  const header = headerLines({ ...suite, cases }, 'artillery run');
  return `${header.map((line) => `# ${line}`.trimEnd()).join('\n')}
# Each virtual user runs every request once. Raise arrivalRate to add load.
# Artillery has no schema check, so this file checks statuses, fields and values.
# ${[target, ...loginVariables(auth)].join(', ')} must be set.
${left > 0 ? `# ${left} recorded ${left === 1 ? 'test is' : 'tests are'} left out: they need a signed-in and a signed-out user at once.\n` : ''}config:
  target: ${yaml(`{{ $env.${target} }}`)}
  phases:
    - duration: 1
      arrivalCount: 1
  plugins:
    expect:
      reportFailuresAsErrors: true
    ensure: {}
  ensure:
    maxErrorRate: 0
${before.length > 0 ? `${before.join('\n')}\n` : ''}scenarios:
  - name: ${yaml(comment(suite.title))}
    flow:
${pad(steps, 6).join('\n')}
`;
}
