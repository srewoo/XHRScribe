/**
 * Loads the built extension in Chromium, records a user journey against the
 * fixture API through chrome.debugger, and returns the stored session.
 */
const os = require('os');
const fs = require('fs');
const path = require('path');

/** `ollama` is another address to use for localhost:11434, so a test server can stand in for the user's. */
async function launch(playwright, dist, { ollama } = {}) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'xhrscribe-e2e-'));
  const context = await playwright.chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    headless: true,
    args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`, ...(ollama ? [`--host-resolver-rules=MAP localhost:11434 ${ollama}`] : [])],
  });
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker', { timeout: 15000 });
  return { context, worker, extensionId: worker.url().split('/')[2], close: async () => { await context.close(); fs.rmSync(profile, { recursive: true, force: true }); } };
}

/** Records the journey and resolves to the session as the extension stored it. */
async function recordSession({ context, extensionId }, baseUrl, { journey, CREDENTIALS }) {
  const control = await context.newPage();
  await control.goto(`chrome-extension://${extensionId}/options.html`);
  const send = (message) => control.evaluate((m) => chrome.runtime.sendMessage(m), message);
  const page = await context.newPage();
  await page.goto(baseUrl);
  const tabId = await control.evaluate(async (url) => (await chrome.tabs.query({})).find((t) => t.url && t.url.startsWith(url)).id, baseUrl);

  const started = await send({ type: 'START_RECORDING', payload: { tabId }, tabId });
  if (!started?.success) throw new Error(`Recording did not start: ${started?.error}`);
  await page.evaluate(journey, CREDENTIALS);
  await page.waitForTimeout(500);
  const stopped = await send({ type: 'STOP_RECORDING', payload: { tabId }, tabId });
  if (!stopped?.success) throw new Error(`Recording did not stop: ${stopped?.error}`);
  const { sessions } = await send({ type: 'GET_SESSIONS' });
  return { session: sessions[sessions.length - 1], send, control, page };
}

module.exports = { launch, recordSession };
