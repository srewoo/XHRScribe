#!/usr/bin/env node
/**
 * Measures whether generated specs are right.
 *
 *   record two APIs through the built extension
 *   generate every framework in its service worker
 *   unpack the project zip, install it, and run it against
 *     the healthy API             must pass
 *     the healthy API + opt-ins   must pass
 *     the API with one fault      must fail, once per fault
 *
 * node e2e/benchmark.js [--only jest,k6] [--api shop] [--model [--ollama 127.0.0.1:11999]] [--no-faults] [--work dir]
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { launch, recordSession } = require('./record');
const { FRAMEWORKS, HEAVY, install, run, unpack } = require('./toolbox');

const APIS = { shop: require('./fixture-server'), tracker: require('./tracker-server') };
const argument = (name) => { const at = process.argv.indexOf(name); return at < 0 ? undefined : process.argv[at + 1]; };
const has = (name) => process.argv.includes(name);
const list = (name, all) => argument(name)?.split(',') ?? all;

const work = path.resolve(argument('--work') ?? path.join(os.tmpdir(), 'xhrscribe-benchmark'));
const frameworks = list('--only', FRAMEWORKS);
const apis = list('--api', Object.keys(APIS));

async function listen(api, fault) {
  const server = api.createServer(fault);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections(); server.close(); } };
}

/** Runs jobs a few at a time so timing-sensitive runners aren't starved. */
async function pool(jobs, size) {
  const queue = [...jobs];
  await Promise.all(Array.from({ length: size }, async () => { while (queue.length > 0) await queue.shift()(); }));
}

/** `--model` asks Ollama for extra cases. Without it the recording alone decides. */
const optionsFor = (framework) => ({
  framework, ...(has('--model') ? { provider: 'local', model: 'qwen2.5-coder' } : { provider: 'openai', model: 'gpt-4.1-mini' }),
  includeAuth: true, includeErrorScenarios: true, includeEdgeCases: true, includeSecurityTests: true, includePerformanceTests: false,
  generateMockData: true, testCoverage: 'standard', complexity: 'intermediate',
});

async function generateAll() {
  const extension = await launch(require('playwright'), path.resolve(__dirname, '../dist'), { ollama: argument('--ollama') });
  const generated = [];
  try {
    for (const name of apis) {
      const server = await listen(APIS[name]);
      const { session, send } = await recordSession(extension, server.url, APIS[name]);
      server.close();
      fs.mkdirSync(work, { recursive: true });
      fs.writeFileSync(path.join(work, `${name}.session.json`), JSON.stringify(session, null, 2));
      for (const framework of frameworks) {
        const answer = await send({ type: 'GENERATE_TESTS', payload: { sessionId: session.id, options: optionsFor(framework) } });
        const test = answer?.tests ?? answer?.result ?? answer?.test;
        if (!test?.code) throw new Error(`${name}/${framework} was not generated: ${JSON.stringify(answer).slice(0, 300)}`);
        const dir = path.join(work, name, framework);
        await unpack(dir, framework, `${name} tests`, test.code, test.metadata);
        fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify(test, null, 2));
        generated.push({ name, framework, dir, facts: test.validation, warnings: test.warnings });
      }
    }
  } finally {
    await extension.close();
  }
  return generated;
}

async function check({ name, framework, dir }) {
  const api = APIS[name];
  const attempt = async (label, fault, flags) => {
    const server = await listen(api, fault);
    const result = await run(dir, framework, server.url, api.CREDENTIALS, flags);
    server.close();
    fs.writeFileSync(path.join(dir, `${label}.log`), result.output);
    return result.ok;
  };
  const setup = await install(dir, framework);
  fs.writeFileSync(path.join(dir, 'install.log'), setup.output);
  if (!setup.ok) return { api: name, framework, healthy: false, optIn: false, missed: ['install failed'], caught: 0, faults: 0 };
  const healthy = await attempt('healthy', '');
  const optIn = await attempt('opt-in', '', { RUN_EXPLORATORY: '1' });
  const missed = [];
  // A suite that fails anyway would "catch" everything, so its faults mean nothing.
  const faults = healthy && !has('--no-faults') ? Object.keys(api.FAULTS) : [];
  // Maven, Karate and the browsers keep state in the project folder, so those go one at a time.
  await pool(faults.map((fault) => async () => { if (await attempt(`fault-${fault}`, fault)) missed.push(fault); }), HEAVY.has(framework) ? 1 : 5);
  return { api: name, framework, healthy, optIn, missed, caught: faults.length - missed.length, faults: faults.length };
}

async function main() {
  const generated = await generateAll();
  const results = [];
  const jobs = (heavy) => generated.filter(({ framework }) => HEAVY.has(framework) === heavy).map((item) => async () => {
    const result = await check(item);
    results.push(result);
    const { api, framework, healthy, optIn, caught, faults, missed } = result;
    process.stdout.write(`${api.padEnd(8)} ${framework.padEnd(12)} healthy ${healthy ? 'pass' : 'FAIL'}  opt-in ${optIn ? 'pass' : 'FAIL'}  faults ${caught}/${faults}${missed.length ? `  missed: ${missed.join(', ')}` : ''}\n`);
  });
  await Promise.all([pool(jobs(false), 2), pool(jobs(true), 2)]);
  const sum = (pick) => results.reduce((total, item) => total + Number(pick(item)), 0);
  process.stdout.write(`\nhealthy ${sum((r) => r.healthy)}/${results.length}, opt-in ${sum((r) => r.optIn)}/${results.length}, faults ${sum((r) => r.caught)}/${sum((r) => r.faults)}\nLogs: ${work}\n`);
  fs.writeFileSync(path.join(work, 'results.json'), JSON.stringify(results, null, 2));
  if (results.some(({ healthy, optIn }) => !healthy || !optIn)) process.exitCode = 1;
}

main().catch((error) => { process.stderr.write(`${error.stack}\n`); process.exitCode = 1; });
