import { formPairs } from '../httpBody';
import { constant, uniqueName, camel } from '../names';
import { pathKeys } from '../placeholders';
import { Assertion, Json, SpecCase, SpecSuite, Step } from '../types';
import { headerLines, usesUnique } from './common';
import { invalidValue, loginVariables, missingLogin } from './jsHarness';
import { Syntax, comment, indentLines, stringOf } from './literal';
import { standardSchema } from './postman';

const quote = (text: string): string => JSON.stringify(text).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

const JAVA: Syntax = {
  text: quote,
  mixed: (items) => items.map((item) => ('text' in item ? quote(item.text) : JAVA.reference(item))).join(' + '),
  reference: (item) => ('variable' in item ? item.variable : 'env' in item ? item.env : 'unique'),
  key: quote,
  constants: { true: 'true', false: 'false', null: 'null' },
};

/** Maps and lists, which REST Assured turns into JSON. */
function java(value: Json): string {
  if (value === null || typeof value === 'boolean') return String(value);
  if (typeof value === 'number') return Number.isInteger(value) && Math.abs(value) > 2147483647 ? `${value}L` : String(value);
  if (typeof value === 'string') return stringOf(value, JAVA);
  if (Array.isArray(value)) return `list(${value.map(java).join(', ')})`;
  return `object(${Object.entries(value).map(([key, item]) => `${quote(key)}, ${java(item)}`).join(', ')})`;
}

const textBlock = (text: string): string => `"""\n${indentLines(text.replace(/\\/g, '\\\\').replace(/"""/g, '\\"""'), 6)}"""`;

/** GPath, as REST Assured reads it. */
const gpath = (path: string): string =>
  pathKeys(path).reduce<string>((text, key) => (typeof key === 'number' ? `${text}[${key}]` : `${text}${text ? '.' : ''}${/^\w+$/.test(key) ? key : `'${key}'`}`), '');

function check({ path, op, value = null }: Assertion, name: string): string {
  const at = quote(gpath(path));
  if (op === 'absent') return `assertNull(read(${name}, ${at}));`;
  if (op === 'notEmpty') return `assertTrue(sizeOf(${name}, ${at}) > 0, ${quote(`${path || 'body'} should not be empty`)});`;
  if (op === 'maxItems') return `assertTrue(sizeOf(${name}, ${at}) <= ${String(value)}, ${quote(`${path || 'body'} should hold at most ${String(value)} items`)});`;
  return `assertField(${name}, ${at}, ${java(value)});`;
}

function call(step: Step): string {
  const lines = [
    `as(${quote(step.auth)})`,
    ...Object.entries(step.query).map(([key, value]) => `.queryParam(${[quote(key), ...[value].flat().map((item) => stringOf(item, JAVA))].join(', ')})`),
    ...Object.entries(step.headers).map(([key, value]) => `.header(${quote(key)}, ${stringOf(value, JAVA)})`),
    ...(step.body?.kind === 'json' ? [`.contentType("application/json").body(${java(step.body.value)})`] : []),
    ...(step.body?.kind === 'form' ? [`.contentType("application/x-www-form-urlencoded")`, ...formPairs(step.body.value).map(([key, value]) => `.formParam(${quote(key)}, ${java(value)})`)] : []),
    ...(step.body?.kind === 'text' ? [`.body(${java(step.body.value)})`] : []),
    `.request(${quote(step.method)}, ${stringOf(`{{env:${step.base}}}${step.path}`, JAVA)})`,
  ];
  return lines.length <= 2 ? lines.join('') : lines.join('\n        ');
}

const VERBS: Record<string, string> = { POST: 'created', PUT: 'updated', PATCH: 'updated', DELETE: 'deleted' };

function body(item: SpecCase): string {
  const taken = new Set(item.steps.flatMap((step) => Object.keys(step.save)));
  const conditions = [...(item.requires ?? []).map((name) => `${name} != null`), ...(item.destructive ? ['flag("RUN_DESTRUCTIVE")'] : []), ...(item.kind === 'exploratory' ? ['flag("RUN_EXPLORATORY")'] : [])];
  const blocks = item.steps.map((step, i) => {
    const name = uniqueName(i === item.steps.length - 1 && item.kind !== 'flow' ? 'res' : VERBS[step.method] ?? 'found', taken);
    taken.add(name);
    const [owner] = Object.keys(step.save);
    return [
      ...(item.kind === 'flow' ? [`// ${comment(step.title)}`] : []),
      `Response ${name} = ${call(step)};`,
      ...Object.entries(step.save).map(([variable, path]) => `Object ${variable} = read(${name}, ${quote(gpath(path))});`),
      ...(step.undo ? [`if (${owner} != null) cleanups.push(() -> ${call(step.undo)});`] : []),
      `expectStatus(${name}, ${step.expect.status.map((rule) => quote(String(rule))).join(', ')});`,
      ...(step.expect.schema ? [`${name}.then().body(matchesJsonSchema(${constant(step.expect.schema)}));`] : []),
      ...step.expect.assertions.map((assertion) => check(assertion, name)),
      ...(step.expect.maxMs ? [`assertTrue(${name}.time() <= ${step.expect.maxMs}, "took " + ${name}.time() + " ms");`] : []),
    ].join('\n');
  });
  return [
    ...(conditions.length > 0 ? [`assumeTrue(${conditions.join(' && ')});`] : []),
    ...(usesUnique(item) ? ['String unique = UUID.randomUUID().toString().substring(0, 12);'] : []),
    blocks.join('\n\n'),
  ].join('\n');
}

function authCode({ auth }: SpecSuite): string {
  if (auth.kind === 'none') return 'private RequestSpecification as(String who) {\n  return given().redirects().follow(false);\n}';
  const names = loginVariables(auth);
  const { login } = auth;
  const missing = `fail(${quote(missingLogin(auth))});`;
  const signIn = login ? `${names.length > 0 ? `if (${names.map((name) => `${name} == null`).join(' || ')}) ${missing}\n    ` : ''}Response res = as("none")${login.body.kind === 'form' ? `.contentType("application/x-www-form-urlencoded")${Object.entries(login.body.value as Record<string, Json>).map(([key, value]) => `.formParam(${quote(key)}, ${java(value)})`).join('')}` : `.contentType("application/json").body(${java(login.body.value)})`}
        .request(${quote(login.method)}, ${stringOf(`{{env:${login.base}}}${login.path}`, JAVA)});
    expectStatus(res, "2xx");
    credential = ${auth.kind === 'cookie' ? 'res.cookies().entrySet().stream().map(e -> e.getKey() + "=" + e.getValue()).collect(java.util.stream.Collectors.joining("; "))' : `String.valueOf(read(res, ${quote(gpath(login.tokenPath!))}))`};` : missing;
  const prefix = auth.prefix ? `${quote(auth.prefix)} + ` : '';
  return `private static String credential = ${auth.env};

// Signs in once, on first use, and shares the result.
private RequestSpecification as(String who) {
  RequestSpecification spec = given().redirects().follow(false);
  if (who.equals("none")) return spec;
  if (who.equals("invalid")) return spec.header(${quote(auth.headerName)}, ${quote(invalidValue(auth))});
  if (credential == null) {
    ${signIn}
  }
  return spec.header(${quote(auth.headerName)}, ${prefix}credential);
}`;
}

const HELPERS = `private final Deque<Runnable> cleanups = new ArrayDeque<>();

// Runs after each test, pass or fail, so nothing a test creates is left behind.
@AfterEach
void runCleanups() {
  while (!cleanups.isEmpty()) {
    try {
      cleanups.pop().run();
    } catch (RuntimeException error) {
      System.err.println("Cleanup failed: " + error.getMessage());
    }
  }
}

private static String env(String name, String fallback) {
  String value = System.getenv(name);
  return value == null || value.isEmpty() ? fallback : value;
}

private static boolean flag(String name) {
  return "1".equals(System.getenv(name));
}

private static Map<String, Object> object(Object... pairs) {
  Map<String, Object> map = new LinkedHashMap<>();
  for (int i = 0; i < pairs.length; i += 2) map.put((String) pairs[i], pairs[i + 1]);
  return map;
}

private static List<Object> list(Object... items) {
  return new ArrayList<>(Arrays.asList(items));
}

private static void expectStatus(Response res, String... rules) {
  String status = String.valueOf(res.statusCode());
  for (String rule : rules) if (rule.equals(status) || rule.equals(status.charAt(0) + "xx")) return;
  fail("returned " + status + ", expected " + String.join(" or ", rules) + ": " + res.asString());
}

private static Object read(Response res, String path) {
  if (path.isEmpty()) return res.asString();
  try {
    return res.jsonPath().get(path);
  } catch (IllegalArgumentException | JsonPathException error) {
    return null;
  }
}

private static int sizeOf(Response res, String path) {
  Object value = path.isEmpty() && res.contentType().contains("json") ? res.jsonPath().get("$") : read(res, path);
  if (value instanceof Collection) return ((Collection<?>) value).size();
  return value == null ? 0 : String.valueOf(value).length();
}

private static void assertField(Response res, String path, Object expected) {
  Object actual = read(res, path);
  if (actual instanceof Number && expected instanceof Number) {
    assertEquals(0, new BigDecimal(actual.toString()).compareTo(new BigDecimal(expected.toString())), path + " is " + actual + ", expected " + expected);
  } else {
    assertEquals(String.valueOf(expected), String.valueOf(actual), path);
  }
}`;

function renderCase(item: SpecCase, taken: Set<string>): string {
  const name = uniqueName(camel(`${item.endpoint.replace(/\{id\}/g, 'by id')} ${item.title}`).slice(0, 90), taken);
  taken.add(name);
  return `@Test\n@DisplayName(${quote(`${item.endpoint}: ${item.title}`)})\nvoid ${name}() {\n${indentLines(body(item), 2)}\n}`;
}

export function renderRestAssured(suite: SpecSuite): string {
  const taken = new Set<string>();
  const constants = suite.env.map(({ name, defaultValue }) => `private static final String ${name} = env("${name}", ${defaultValue === undefined ? 'null' : quote(defaultValue)});`);
  const schemas = Object.entries(suite.schemas).map(([name, schema]) => `private static final String ${constant(name)} = ${textBlock(JSON.stringify(standardSchema(schema), null, 2))};`);
  const members = [
    constants.join('\n'),
    `// Shapes seen in the recorded responses.\n${schemas.join('\n\n')}`,
    ...suite.cases.map((item) => renderCase(item, taken)),
    authCode(suite),
    HELPERS,
  ];
  return `${headerLines(suite, 'mvn test, with').map((line) => `// ${line}`.trimEnd()).join('\n')}
import static io.restassured.RestAssured.given;
import static io.restassured.module.jsv.JsonSchemaValidator.matchesJsonSchema;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.fail;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import io.restassured.path.json.exception.JsonPathException;
import io.restassured.response.Response;
import io.restassured.specification.RequestSpecification;
import java.math.BigDecimal;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

class ApiTest {
${indentLines(members.join('\n\n'), 2)}
}
`;
}
