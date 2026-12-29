import { TestFramework } from '@/types';
import { AssertStyle } from './jsSyntax';

export type JsFramework = Extract<TestFramework, 'jest' | 'vitest' | 'mocha' | 'mocha-chai' | 'supertest' | 'pactum' | 'puppeteer' | 'playwright' | 'cypress' | 'k6'>;

export interface JsDialect {
  /** How to run the file, shown at its top. */
  command: string;
  imports: string;
  test: string;
  describe: string;
  style: AssertStyle;
  /** Reads an environment variable. */
  env: (name: string) => string;
  /** `api()`: sends a request and returns `{ request, status, headers, body, ms }`. */
  transport: string;
  /** Set-up and clean-up hooks. */
  hooks: string;
  typescript?: boolean;
  /** Commands are queued, so each step nests in the one before it. */
  chained?: boolean;
  /** Calls block, so `async` and `await` are left out. */
  blocking?: boolean;
}

const nodeEnv = (name: string): string => `process.env.${name}`;
const JEST_HOOKS = 'afterEach(runCleanups);';

const send = (call: string): string => `async function api(method/*any*/, url/*any*/, options/*any*/ = {})/*Promise*/ {
  const sent = prepare(url, options, await credentialsFor(options.auth || 'session'));
  const started = Date.now();
${call}
}`;

const FETCH = send(`  const response = await fetch(sent.url, { method, headers: sent.headers, body: sent.body, redirect: 'manual' });
  const body = parse(await response.text());
  return { request: \`\${method} \${sent.url}\`, status: response.status, headers: Object.fromEntries(response.headers), body, ms: Date.now() - started };`);

const base: JsDialect = {
  command: 'npx jest', imports: '', test: 'test', describe: 'describe', style: 'jest', env: nodeEnv, transport: FETCH,
  hooks: `jest.setTimeout(30000);\n${JEST_HOOKS}`,
};

const SUPERTEST = send(`  const [, origin, path] = sent.url.match(/^(https?:\\/\\/[^/]+)(.*)$/);
  let call = request(origin)[method.toLowerCase()](path || '/').set(sent.headers).ok(() => true).redirects(0).buffer(true).parse((res, done) => {
    let text = '';
    res.setEncoding('utf8');
    res.on('data', (chunk) => { text += chunk; });
    res.on('end', () => done(null, text));
  });
  if (sent.body !== undefined) call = call.send(sent.body);
  const response = await call;
  return { request: \`\${method} \${sent.url}\`, status: response.status, headers: response.headers, body: parse(response.body), ms: Date.now() - started };`);

const PACTUM = send(`  const spec = pactum.spec();
  spec.withMethod(method).withPath(sent.url).withHeaders(sent.headers).withFollowRedirects(false);
  if (sent.body !== undefined) spec.withBody(sent.body);
  const response = await spec.toss();
  const text = Buffer.isBuffer(response.body) ? response.body.toString('utf8') : response.body;
  return { request: \`\${method} \${sent.url}\`, status: response.statusCode, headers: response.headers, body: typeof text === 'string' ? parse(text) : text, ms: Date.now() - started };`);

const PUPPETEER = send(`  // Requests run inside a page on the API's own origin, so CORS behaves as in a browser.
  const { origin } = new URL(sent.url);
  if (new URL(page.url() === 'about:blank' ? 'http://blank' : page.url()).origin !== origin) await page.goto(origin);
  // Pages can't read or send the Cookie header, so cookies go through the browser.
  const { cookie, ...headers } = sent.headers;
  await browser.deleteCookie(...await browser.cookies());
  const pairs = cookie ? cookie.split('; ').map((pair) => [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)]) : [];
  if (pairs.length > 0) await browser.setCookie(...pairs.map(([name, value]) => ({ name, value, domain: new URL(origin).hostname, path: '/', secure: origin.startsWith('https:') })));
  const response = await page.evaluate(async (input) => {
    const res = await fetch(input.url, { method: input.method, headers: input.headers, body: input.body });
    return { status: res.status, headers: Object.fromEntries(res.headers), text: await res.text() };
  }, { ...sent, headers, method });
  response.headers['set-cookie'] = (await browser.cookies()).map(({ name, value }) => \`\${name}=\${value}\`);
  return { request: \`\${method} \${sent.url}\`, status: response.status, headers: response.headers, body: parse(response.text), ms: Date.now() - started };`);

const PLAYWRIGHT = send(`  // A context of its own per request, so cookies from one don't leak into the next.
  const context = await request.newContext();
  const response = await context.fetch(sent.url, { method, headers: sent.headers, data: sent.body, maxRedirects: 0 });
  const headers/*any*/ = {};
  for (const { name, value } of response.headersArray()) headers[name.toLowerCase()] = headers[name.toLowerCase()] ? [headers[name.toLowerCase()], value].flat() : value;
  const body = parse(await response.text());
  await context.dispose();
  return { request: \`\${method} \${sent.url}\`, status: response.status(), headers, body, ms: Date.now() - started };`);

const K6 = send(`  // An empty jar, so cookies from one request don't leak into the next.
  const response = http.request(method, sent.url, sent.body === undefined ? null : sent.body, { headers: sent.headers, redirects: 0, responseType: 'text', jar: new http.CookieJar() });
  const headers = {};
  for (const name of Object.keys(response.headers)) headers[name.toLowerCase()] = response.headers[name];
  return { request: \`\${method} \${sent.url}\`, status: response.status, headers, body: parse(response.body), ms: Date.now() - started };`);

const CYPRESS = `function api(method, url, options = {}) {
  return credentialsFor(options.auth || 'session').then((credentials) => {
    const sent = prepare(url, options, credentials);
    return cy.request({ method, url: sent.url, headers: sent.headers, body: sent.body, failOnStatusCode: false, followRedirect: false }).then((response) => ({
      request: \`\${method} \${sent.url}\`, status: response.status, headers: response.headers, body: typeof response.body === 'string' ? parse(response.body) : response.body, ms: response.duration,
    }));
  });
}`;

export const JS_DIALECTS: Record<JsFramework, JsDialect> = {
  jest: base,
  vitest: { ...base, command: 'npx vitest run', imports: "import { afterEach, describe, expect, test } from 'vitest';", hooks: JEST_HOOKS, typescript: true },
  mocha: { ...base, command: 'npx mocha --timeout 30000', imports: "const assert = require('node:assert');", test: 'it', style: 'node', hooks: JEST_HOOKS },
  'mocha-chai': { ...base, command: 'npx mocha --timeout 30000', imports: "const { expect } = require('chai');", test: 'it', style: 'chai', hooks: JEST_HOOKS },
  supertest: { ...base, imports: "const request = require('supertest');", transport: SUPERTEST },
  pactum: { ...base, imports: "const pactum = require('pactum');", transport: PACTUM },
  puppeteer: {
    ...base,
    command: 'npx mocha --timeout 60000',
    imports: "const assert = require('node:assert');\nconst { default: puppeteer } = require('puppeteer');",
    test: 'it',
    style: 'node',
    transport: PUPPETEER,
    hooks: `let browser;
let page;
before(async () => {
  browser = await puppeteer.launch({ headless: true });
  page = await browser.newPage();
});
after(async () => { if (browser) await browser.close(); });
${JEST_HOOKS}`,
  },
  playwright: {
    command: 'npx playwright test',
    imports: "import { expect, request, test } from '@playwright/test';",
    test: 'test', describe: 'test.describe', style: 'jest', env: nodeEnv, transport: PLAYWRIGHT, typescript: true,
    hooks: 'test.afterEach(runCleanups);',
  },
  cypress: {
    command: 'npx cypress run --spec', imports: '', test: 'it', describe: 'describe', style: 'chai', env: (name) => `Cypress.env('${name}')`, transport: CYPRESS,
    hooks: 'afterEach(() => { cleanups.splice(0).reverse().forEach((task) => task()); });', chained: true,
  },
  k6: {
    command: 'k6 run', imports: "import http from 'k6/http';\nimport { check, group } from 'k6';", test: 'test', describe: 'group', style: 'plain', env: (name) => `__ENV.${name}`, transport: K6,
    hooks: `// One pass by default. Raise vus and iterations to turn the checks into a load test.
export const options = {
  vus: Number(__ENV.VUS || 1),
  iterations: Number(__ENV.ITERATIONS || 1),
  thresholds: { checks: ['rate==1'] },
};

function expectEqual(actual, expected, what) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(\`\${what} is \${JSON.stringify(actual)}, expected \${JSON.stringify(expected)}\`);
}

function test(name, run) {
  let failure = '';
  try { run(); } catch (error) { failure = error.message; }
  runCleanups();
  if (failure) console.error(\`\${name}: \${failure}\`);
  check(failure, { [name]: (message) => message === '' });
}`,
    blocking: true,
  },
};
