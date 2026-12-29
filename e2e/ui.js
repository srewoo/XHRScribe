#!/usr/bin/env node
/**
 * Drives the panel the way a person does: import a file, generate, download the
 * project, then run what was downloaded.
 *
 *   har      the shop journey, saved by the browser's own HAR recorder
 *   openapi  a hand-written description of the shop API
 *   postman  a hand-written collection without saved responses
 *
 * node e2e/ui.js [--dist dist] [--work dir]
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const playwright = require('playwright');
const shop = require('./fixture-server');
const { launch } = require('./record');
const { sh } = require('./toolbox');
const { collection, openapi } = require('./import-samples');

const argument = (name, fallback) => { const at = process.argv.indexOf(name); return at < 0 ? fallback : process.argv[at + 1]; };
const work = path.resolve(argument('--work', path.join(os.tmpdir(), 'xhrscribe-ui')));
/** Changes an import-made suite has to notice. Values were never recorded from a description, so only structure and status count. */
const NOTICED = { har: Object.keys(shop.FAULTS), openapi: ['missing-field', 'wrong-type', 'wrong-status', 'envelope-change'], postman: [] };

async function listen(fault = '') {
  const server = shop.createServer(fault);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections(); server.close(); } };
}

async function recordHar(url, file) {
  const browser = await playwright.chromium.launch({ channel: 'chromium' });
  const context = await browser.newContext({ recordHar: { path: file, content: 'embed' } });
  const page = await context.newPage();
  await page.goto(url);
  await page.evaluate(shop.journey, shop.CREDENTIALS);
  await context.close();
  await browser.close();
}

async function downloadFrom(page, name, dir) {
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name, exact: true }).click()]);
  const file = path.join(dir, download.suggestedFilename());
  await download.saveAs(file);
  return file;
}

async function generateFrom(extension, name, file) {
  const dir = path.join(work, name);
  fs.mkdirSync(dir, { recursive: true });
  const page = await extension.context.newPage();
  const problems = [];
  page.on('pageerror', (error) => problems.push(error.message));
  await page.setViewportSize({ width: 440, height: 900 });
  await page.goto(`chrome-extension://${extension.extensionId}/popup.html`);
  await page.getByRole('tab', { name: 'Import' }).click();
  await page.locator('input[type=file]').setInputFiles(file);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page.getByRole('button', { name: 'Generate tests' }).click();
  await page.getByText(/^Estimate for/).waitFor();
  await page.screenshot({ path: path.join(dir, 'generate.png') });
  await page.getByRole('button', { name: 'Generate tests' }).click();
  await page.getByText('Your tests are ready').waitFor({ timeout: 20_000 }).catch(async (error) => {
    await page.screenshot({ path: path.join(dir, 'stuck.png') });
    throw new Error(`${error.message}\nOn screen: ${path.join(dir, 'stuck.png')}`);
  });
  await page.screenshot({ path: path.join(dir, 'results.png') });
  const archive = await downloadFrom(page, 'Download as a project', dir);
  if (name === 'har') {
    assert.ok(JSON.parse(fs.readFileSync(await downloadFrom(page, 'Pact contract', dir), 'utf8')).interactions.length > 0);
    assert.ok(JSON.parse(fs.readFileSync(await downloadFrom(page, 'OpenAPI spec', dir), 'utf8')).paths);
    assert.match(fs.readFileSync(await downloadFrom(page, 'Environment file', dir), 'utf8'), /API_BASE_URL/);
  }
  assert.deepStrictEqual(problems, [], 'the panel threw errors');
  await page.close();
  return { dir, archive };
}

async function check(name, { dir, archive }) {
  const project = path.join(dir, 'project');
  fs.mkdirSync(project, { recursive: true });
  const setup = await sh(`unzip -qo "${archive}" -d project && cd project && npm install --no-audit --no-fund`, dir);
  assert.ok(setup.ok, setup.output);
  const attempt = async (fault) => {
    const server = await listen(fault);
    const token = await fetch(`${server.url}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(shop.CREDENTIALS) }).then((r) => r.json());
    const env = { API_BASE_URL: server.url, TEST_EMAIL: shop.CREDENTIALS.email, TEST_PASSWORD: shop.CREDENTIALS.password, ...(name === 'har' ? {} : { AUTH_TOKEN: token.data.accessToken }) };
    const result = await sh('npm test', project, env);
    server.close();
    fs.writeFileSync(path.join(dir, `${fault || 'healthy'}.log`), result.output);
    return result;
  };
  const healthy = await attempt('');
  const missed = (await Promise.all(NOTICED[name].map(async (fault) => ((await attempt(fault)).ok ? [fault] : [])))).flat();
  const counts = healthy.output.match(/^Tests:.*$/m)?.[0] ?? '';
  process.stdout.write(`${name.padEnd(8)} healthy ${healthy.ok ? 'pass' : 'FAIL'}  faults ${NOTICED[name].length - missed.length}/${NOTICED[name].length} ${missed.join(', ')}  ${counts}\n`);
  if (!healthy.ok || missed.length > 0) process.exitCode = 1;
}

async function main() {
  fs.mkdirSync(work, { recursive: true });
  const server = await listen();
  const files = { har: path.join(work, 'shop.har'), openapi: path.join(work, 'shop.openapi.json'), postman: path.join(work, 'shop.postman_collection.json') };
  await recordHar(server.url, files.har);
  fs.writeFileSync(files.openapi, JSON.stringify(openapi));
  fs.writeFileSync(files.postman, JSON.stringify(collection));
  server.close();
  const extension = await launch(playwright, path.resolve(argument('--dist', path.join(__dirname, '../dist'))));
  const made = [];
  try {
    for (const [name, file] of Object.entries(files)) made.push([name, await generateFrom(extension, name, file)]);
  } finally {
    await extension.close();
  }
  await Promise.all(made.map(([name, item]) => check(name, item)));
  process.stdout.write(`Screenshots and logs: ${work}\n`);
}

main().catch((error) => { process.stderr.write(`${error.stack}\n`); process.exitCode = 1; });
