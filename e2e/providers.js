#!/usr/bin/env node
/**
 * Sets up a custom AI provider in the built extension the way a person does, and
 * generates with it. The provider is a small local server with the habits of real
 * ones: it wants a key and refuses `response_format`.
 *
 * node e2e/providers.js [--dist dist] [--work dir]
 */
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const assert = require('assert');
const playwright = require('playwright');
const { launch } = require('./record');
const { openapi } = require('./import-samples');

const argument = (name, fallback) => { const at = process.argv.indexOf(name); return at < 0 ? fallback : process.argv[at + 1]; };
const work = path.resolve(argument('--work', path.join(os.tmpdir(), 'xhrscribe-providers')));
const KEY = 'local-test-key';
const SUGGESTION = JSON.stringify({ cases: [{ name: 'suggested by the test server', category: 'edge', query: { probe: 'x' } }], rules: [] });
const OPENAI_MODELS = { object: 'list', data: ['gpt-next', 'gpt-4.1-mini', 'text-embedding-3-small'].map((id, i) => ({ id, created: 9 - i })) };

async function startProvider() {
  const asked = [];
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const reply = (status, data) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
    if (req.headers.authorization !== `Bearer ${KEY}`) return reply(401, { error: { message: 'bad key' } });
    if (req.url === '/v1/models') return reply(200, { data: [{ id: 'coder-large' }, { id: 'coder-small' }, { id: 'nomic-embed-text' }] });
    const question = JSON.parse(body || '{}');
    asked.push(question);
    if (question.response_format) return reply(400, { error: "'response_format.type' must be 'json_schema' or 'text'" });
    return reply(200, { choices: [{ message: { content: `Here you go:\n\`\`\`json\n${SUGGESTION}\n\`\`\`` } }], usage: { prompt_tokens: 10, completion_tokens: 5 } });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}/v1`, asked, close: () => { server.closeAllConnections(); server.close(); } };
}

/** Stands in for OpenAI's model list, so no real key or request is needed. */
const fakeOpenAI = (page) => page.route('https://api.openai.com/v1/models', (route) => route.fulfill({ json: OPENAI_MODELS }));

async function openPage(extension, file, size, problems) {
  const page = await extension.context.newPage();
  page.on('pageerror', (error) => problems.push(error.message));
  await fakeOpenAI(page);
  await page.setViewportSize(size);
  await page.goto(`chrome-extension://${extension.extensionId}/${file}`);
  return page;
}
const shot = (page, name) => page.screenshot({ path: path.join(work, `${name}.png`), fullPage: true });
const optionsOf = async (page, name) => { await page.getByRole('combobox', { name }).click(); return page.getByRole('listbox').getByRole('option').allInnerTexts(); };

async function setUp(extension, provider, problems) {
  const page = await openPage(extension, 'options.html', { width: 900, height: 1100 }, problems);
  await page.getByLabel('OpenAI API key').fill('sk-not-real');
  await page.getByText('2 models available to this key').waitFor();
  assert.deepStrictEqual(await optionsOf(page, 'Model'), ['gpt-next', 'gpt-4.1-mini']);
  await shot(page, 'settings-openai');
  await page.keyboard.press('Escape');

  await page.getByLabel('Name (optional)').fill('Team gateway');
  await page.getByLabel('Base URL').fill(provider.url);
  await page.getByLabel('Custom provider API key (optional)').fill('wrong');
  await page.getByRole('button', { name: 'Check connection' }).click();
  await page.getByText(/Team gateway refused the API key/).waitFor();
  await page.getByLabel('Custom provider API key (optional)').fill(KEY);
  await page.getByRole('button', { name: 'Check connection' }).click();
  await page.getByText('Team gateway answered with 2 models').waitFor();
  await page.getByRole('combobox', { name: 'Provider' }).click();
  await page.getByRole('option', { name: 'Team gateway' }).click();
  await page.getByText('2 models available', { exact: true }).waitFor();
  await page.getByRole('combobox', { name: 'Model' }).fill('coder-small');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByText('Settings saved').waitFor();
  await shot(page, 'settings-custom');
  await page.setViewportSize({ width: 320, height: 900 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'settings scroll sideways at 320px');
  await shot(page, 'settings-320');
  const synced = await page.evaluate(() => chrome.storage.sync.get(null));
  const local = await page.evaluate(() => chrome.storage.local.get(null));
  assert.ok(!JSON.stringify([synced, local]).includes(KEY), 'the key is stored in clear text');
  await page.close();
}

async function generate(extension, provider, file, problems) {
  const page = await openPage(extension, 'popup.html', { width: 440, height: 900 }, problems);
  await page.getByRole('tab', { name: 'Import' }).click();
  await page.locator('input[type=file]').setInputFiles(file);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page.getByRole('button', { name: 'Generate tests' }).click();
  await page.getByText(/^Estimate for/).waitFor();
  const picker = page.getByRole('combobox', { name: 'AI model' });
  await page.waitForFunction(() => [...document.querySelectorAll('[role=combobox]')].some((node) => node.value === 'coder-small'));
  await picker.click();
  // The lists arrive while the menu is open. Waiting here checks that it fills in place.
  for (const name of ['gpt-next', 'gpt-4.1-mini', 'coder-large', 'coder-small']) await page.getByRole('option', { name }).waitFor();
  await shot(page, 'generate-models');
  await page.getByRole('option', { name: 'coder-large' }).click();
  assert.strictEqual(await picker.inputValue(), 'coder-large');
  await page.getByRole('button', { name: 'Generate tests' }).click();
  await page.getByText('Your tests are ready').or(page.getByRole('button', { name: 'Send anyway' })).first().waitFor({ timeout: 20_000 });
  const consent = page.getByRole('button', { name: 'Send anyway' });
  if (await consent.isVisible()) { await shot(page, 'consent'); await consent.click(); }
  await page.getByText('Your tests are ready').waitFor({ timeout: 20_000 });
  await shot(page, 'generate-result');
  await page.close();
  assert.ok(provider.asked.length > 0 && provider.asked.every(({ model }) => model === 'coder-large'), 'the chosen model was not the one asked');
  const refused = provider.asked.filter((question) => question.response_format).length;
  const answered = provider.asked.length - refused;
  assert.ok(answered > 0 && refused <= 5, `${refused} questions were sent with a refused setting`);
  return { refused, answered };
}

async function main() {
  fs.mkdirSync(work, { recursive: true });
  const file = path.join(work, 'shop.openapi.json');
  fs.writeFileSync(file, JSON.stringify(openapi));
  const provider = await startProvider();
  const extension = await launch(playwright, path.resolve(argument('--dist', path.join(__dirname, '../dist'))));
  const problems = [];
  try {
    await setUp(extension, provider, problems);
    const { refused, answered } = await generate(extension, provider, file, problems);
    assert.deepStrictEqual(problems, [], 'a page threw errors');
    process.stdout.write(`custom provider pass  ${answered} answered, ${refused} repeated without the refused setting\nScreenshots: ${work}\n`);
  } finally {
    await extension.close();
    provider.close();
  }
}

main().catch((error) => { process.stderr.write(`${error.stack}\n`); process.exitCode = 1; });
