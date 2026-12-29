import { FORMAT_PATTERNS } from '../jsonSchema';
import { uniqueName } from '../names';
import { pathKeys } from '../placeholders';
import { Assertion, Json, SpecCase, SpecSuite, Step } from '../types';
import { byEndpoint, headerLines, usesUnique } from './common';
import { invalidValue, loginVariables, missingLogin } from './jsHarness';
import { Syntax, comment, indentLines, literal } from './literal';

export type PythonClient = 'pytest' | 'httpx';

const quote = (text: string): string => JSON.stringify(text).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const snake = (name: string): string => name.replace(/([a-z\d])([A-Z])/g, '$1_$2').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').toLowerCase();
const KEYWORDS = new Set(['and', 'as', 'class', 'def', 'del', 'from', 'global', 'id', 'import', 'in', 'is', 'lambda', 'not', 'or', 'pass', 'type', 'with']);
const variableName = (name: string): string => (KEYWORDS.has(snake(name)) ? `${snake(name)}_` : snake(name));

const PY: Syntax = {
  text: quote,
  mixed: (items) => `f${quote(items.map((item) => ('text' in item ? item.text.replace(/[{}]/g, '$&$&') : `{${PY.reference(item)}}`)).join(''))}`,
  reference: (item) => ('variable' in item ? variableName(item.variable) : 'env' in item ? item.env : 'unique'),
  key: quote,
  constants: { true: 'True', false: 'False', null: 'None' },
};
const py = (value: Json, indent = 0): string => literal(value, PY, indent);

const pathArguments = (path: string): string => pathKeys(path).map((key) => `, ${typeof key === 'number' ? key : quote(key)}`).join('');

const HELPERS = `

def expect_status(res, *expected):
    """Fails with the response body in the message, which is usually where the reason is."""
    ok = any(rule == res.status or rule == f"{res.status // 100}xx" for rule in expected)
    assert ok, f"{res.request} returned {res.status}, expected {' or '.join(map(str, expected))}: {str(res.body)[:500]}"


def expect_schema(res, schema):
    errors = schema_errors(res.body, schema)
    assert not errors, f"{res.request} does not match its schema:\\n  " + "\\n  ".join(errors[:10])


def type_of(value):
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "boolean"
    if isinstance(value, (int, float)):
        return "number"
    return {str: "string", list: "array", dict: "object"}[type(value)]


def schema_errors(value, schema, at="body"):
    if value is MISSING:
        return [f"{at} is missing"]
    types = schema.get("type", [])
    types = [types] if isinstance(types, str) else types
    actual = type_of(value)
    if types and actual not in types:
        return [f"{at} should be {' or '.join(types)} but is {actual}"]
    if actual == "array":
        return [error for i, item in enumerate(value) for error in schema_errors(item, schema.get("items", {}), f"{at}[{i}]")]
    if actual == "object":
        errors = [f"{at}.{key} is missing" for key in schema.get("required", []) if key not in value]
        for key, item in value.items():
            child = schema.get("properties", {}).get(key) or schema.get("additionalProperties") or {}
            errors += schema_errors(item, child, f"{at}.{key}")
        return errors
    if actual == "number" and value < schema.get("minimum", value):
        return [f"{at} should be at least {schema['minimum']}"]
    if actual == "string" and len(value) < schema.get("minLength", 0):
        return [f"{at} should not be empty"]
    if actual == "string" and "format" in schema and not re.search(FORMATS[schema["format"]], value):
        return [f"{at} should be a {schema['format']}"]
    return []


def get(body, *path):
    """Reads a nested value, or None when any part of the path is missing."""
    for key in path:
        try:
            body = body[key]
        except (KeyError, IndexError, TypeError):
            return None
    return body
`;

function transport(client: PythonClient): string {
  const request = client === 'pytest'
    ? 'requests.request(method, url, params=query, headers=sent, allow_redirects=False, timeout=30, **payload)'
    : 'httpx.request(method, url, params=query, headers=sent, follow_redirects=False, timeout=30, **payload)';
  const text = client === 'pytest' ? '{"data": text.encode()}' : '{"content": text.encode()}';
  return `

def api(method, url, *, auth="session", query=None, headers=None, json=None, form=None, text=None):
    sent = {"accept": "application/json, text/plain, */*", **(headers or {}), **credentials_for(auth)}
    payload = {}
    if json is not None:
        payload = {"json": json}
    elif form is not None:
        payload = {"data": form}
    elif text is not None:
        payload = ${text}
    started = time.monotonic()
    response = ${request}
    try:
        body = response.json()
    except ValueError:
        body = response.text or MISSING
    return SimpleNamespace(
        request=f"{method} {response.url}", status=response.status_code, headers=response.headers,
        cookies=response.cookies, body=body, ms=(time.monotonic() - started) * 1000,
    )
`;
}

function authCode({ auth }: SpecSuite): string {
  if (auth.kind === 'none') return '\n\ndef credentials_for(_auth):\n    return {}\n';
  const names = loginVariables(auth);
  const header = quote(auth.headerName);
  const missing = `pytest.fail(${quote(missingLogin(auth))})`;
  const { login } = auth;
  const source = login && (auth.kind === 'cookie'
    ? '"; ".join(f"{name}={value}" for name, value in res.cookies.items())'
    : `get(res.body${pathArguments(login.tokenPath!)})`);
  const signIn = login ? `${names.length > 0 ? `        if not (${names.join(' and ')}):\n            ${missing}\n` : ''}        res = api("${login.method}", ${py(`{{env:${login.base}}}${login.path}`)}, auth="none", ${login.body.kind}=${py(login.body.value, 8)})
        expect_status(res, "2xx")
        SESSION["credential"] = ${source}
        assert SESSION["credential"], "The sign-in response held no ${auth.kind === 'cookie' ? 'cookie' : 'token'}"` : `        ${missing}`;
  return `

SESSION = {"credential": ${auth.env}}


def credentials_for(auth):
    """Signs in once, on first use, and shares the result."""
    if auth == "none":
        return {}
    if auth == "invalid":
        return {${header}: ${quote(invalidValue(auth))}}
    if not SESSION["credential"]:
${signIn}
    return {${header}: ${auth.prefix ? `f"${auth.prefix}{SESSION['credential']}"` : "SESSION['credential']"}}
`;
}

function check({ path, op, value = null }: Assertion, name: string): string {
  const actual = `get(${name}.body${pathArguments(path)})`;
  if (op === 'absent') return `assert ${actual} is None`;
  if (op === 'notEmpty') return path ? `assert ${actual}` : `assert ${name}.body`;
  if (op === 'maxItems') return `assert len(${actual}) <= ${py(value)}`;
  const constant = value === null || typeof value === 'boolean';
  return `assert ${actual} ${constant ? 'is' : '=='} ${py(value)}`;
}

function call(step: Step): string {
  const options = [
    ...(step.auth === 'session' ? [] : [`auth="${step.auth}"`]),
    ...(Object.keys(step.query).length > 0 ? [`query=${py(step.query)}`] : []),
    ...(Object.keys(step.headers).length > 0 ? [`headers=${py(step.headers)}`] : []),
    ...(step.body ? [`${step.body.kind}=${py(step.body.value, 4)}`] : []),
  ];
  const head = [`"${step.method}"`, py(`{{env:${step.base}}}${step.path}`), ...options];
  const line = `api(${head.join(', ')})`;
  return line.length < 130 && !line.includes('\n') ? line : `api(\n${head.map((part) => `    ${part},`).join('\n')}\n)`;
}

const VERBS: Record<string, string> = { POST: 'created', PUT: 'updated', PATCH: 'updated', DELETE: 'deleted' };

function body(item: SpecCase): string {
  const taken = new Set(item.steps.flatMap((step) => Object.keys(step.save).map(variableName)));
  const blocks = item.steps.map((step, i) => {
    const base = i === item.steps.length - 1 && item.kind !== 'flow' ? 'res' : VERBS[step.method] ?? 'found';
    const name = uniqueName(base, taken);
    taken.add(name);
    const [owner] = Object.keys(step.save);
    return [
      ...(item.kind === 'flow' ? [`# ${comment(step.title)}`] : []),
      `${name} = ${call(step)}`,
      ...Object.entries(step.save).map(([variable, path]) => `${variableName(variable)} = get(${name}.body${pathArguments(path)})`),
      ...(step.undo ? [`if ${variableName(owner)}:\n    on_cleanup(lambda: ${indentLines(call(step.undo), 4).trimStart()})`] : []),
      `expect_status(${name}, ${step.expect.status.map((rule) => py(rule)).join(', ')})`,
      ...(step.expect.schema ? [`expect_schema(${name}, SCHEMAS[${quote(step.expect.schema)}])`] : []),
      ...step.expect.assertions.map((assertion) => check(assertion, name)),
      ...(step.expect.maxMs ? [`assert ${name}.ms <= ${step.expect.maxMs}, f"{${name}.request} took {${name}.ms:.0f} ms"`] : []),
    ].join('\n');
  });
  return [...(usesUnique(item) ? ['unique = uuid.uuid4().hex[:12]'] : []), blocks.join('\n\n')].join('\n');
}

function renderCase(item: SpecCase, taken: Set<string>): string {
  const base = `test_${snake(item.kind === 'exploratory' ? `${item.endpoint} ${item.title}` : item.title)}`.slice(0, 90);
  const name = uniqueName(base, taken);
  taken.add(name);
  const conditions = [...(item.requires ?? []), ...(item.destructive ? ['RUN_DESTRUCTIVE'] : [])];
  const marks = [
    ...(conditions.length > 0 ? [`@pytest.mark.skipif(not (${conditions.join(' and ')}), reason="Set ${conditions.join(', ')}")`] : []),
    ...(item.kind === 'exploratory' ? ['@exploratory'] : []),
  ];
  const cleans = item.steps.some((step) => step.undo);
  const parameters = item.kind === 'exploratory' ? (cleans ? 'on_cleanup' : '') : cleans ? 'self, on_cleanup' : 'self';
  return [...marks, `def ${name}(${parameters}):`, indentLines(body(item), 4)].join('\n');
}

const CLEANUP = `

@pytest.fixture
def on_cleanup():
    """Runs after each test, pass or fail, so nothing a test creates is left behind."""
    tasks = []
    yield tasks.append
    for task in reversed(tasks):
        try:
            task()
        except Exception as error:  # noqa: BLE001 - a failed clean-up must not hide the test result
            print(f"Cleanup failed: {error}")
`;

export function renderPython(suite: SpecSuite, client: PythonClient): string {
  const { cases } = suite;
  const probes = cases.filter(({ kind }) => kind === 'exploratory');
  const constants = suite.env.map(({ name, defaultValue }) => `${name} = os.environ.get("${name}"${defaultValue === undefined ? '' : `, ${quote(defaultValue)}`})`);
  const flags = [
    ...(cases.some(({ destructive }) => destructive) ? ['RUN_DESTRUCTIVE = os.environ.get("RUN_DESTRUCTIVE") == "1"'] : []),
    ...(probes.length > 0 ? ['exploratory = pytest.mark.skipif(os.environ.get("RUN_EXPLORATORY") != "1", reason="Set RUN_EXPLORATORY=1")'] : []),
  ];
  const patterns = Object.entries(FORMAT_PATTERNS).map(([name, pattern]) => `    "${name}": r"${pattern.flags.includes('i') ? '(?i)' : ''}${pattern.source}",`);
  const classes = new Set<string>();
  const groups = byEndpoint(cases.filter(({ kind }) => kind !== 'exploratory')).map(([endpoint, items]) => {
    const name = uniqueName(`Test${snake(endpoint.replace(/\{id\}/g, 'by id')).split('_').map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join('')}`, classes);
    classes.add(name);
    const taken = new Set<string>();
    return `class ${name}:\n    """${comment(endpoint).replace(/["\\]/g, ' ')}"""\n\n${items.map((item) => indentLines(renderCase(item, taken), 4)).join('\n\n')}`;
  });
  const names = new Set<string>();
  const extra = probes.map((item) => renderCase(item, names));
  return `${headerLines(suite, 'python -m pytest').map((line) => `# ${line}`.trimEnd()).join('\n')}
import os
import re
import time
import uuid
from types import SimpleNamespace

import ${client === 'pytest' ? 'pytest\nimport requests' : 'httpx\nimport pytest'}

${[...constants, ...flags].join('\n')}

MISSING = object()

# Shapes seen in the recorded responses.
SCHEMAS = ${py(suite.schemas as unknown as Json)}

FORMATS = {
${patterns.join('\n')}
}
${HELPERS}${authCode(suite)}${transport(client)}${CLEANUP}

${groups.join('\n\n\n')}
${extra.length > 0 ? `\n\n# The recording did not show how the API answers these, so they run only with RUN_EXPLORATORY=1.\n\n${extra.join('\n\n\n')}\n` : ''}`;
}
