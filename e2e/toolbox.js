/** Turns generated code into a runnable project and runs it the way its README says. */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

require('./ts-register');
const { projectFiles } = require('../src/services/project/projectFiles.ts');
const { TOOLCHAINS } = require('../src/services/project/toolchains.ts');
const { zip } = require('../src/utils/zip.ts');

const FRAMEWORKS = Object.keys(TOOLCHAINS);
/** These bring a browser or a JVM, so they get fewer slots. */
const HEAVY = new Set(['cypress', 'puppeteer', 'playwright', 'restassured', 'karate', 'artillery']);
const RUN_TIMEOUT_MS = 240_000;

function sh(command, cwd, env = {}) {
  return new Promise((resolve) => {
    let output = '';
    const child = spawn('sh', ['-c', command], { cwd, env: { ...process.env, NO_COLOR: '1', ...env }, detached: true });
    const collect = (data) => { output += data; };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    const timer = setTimeout(() => { output += '\n[timed out]'; process.kill(-child.pid, 'SIGKILL'); }, RUN_TIMEOUT_MS);
    child.on('error', collect);
    child.on('close', (code) => { clearTimeout(timer); resolve({ ok: code === 0, output }); });
  });
}

/** Unpacks the same zip the Generate tab offers. */
async function unpack(dir, framework, title, code, metadata) {
  fs.mkdirSync(dir, { recursive: true });
  const files = projectFiles({ title, framework, frameworkLabel: framework, code, env: metadata.env, notes: metadata.notes });
  const archive = path.join(dir, 'project.zip');
  fs.writeFileSync(archive, zip(files));
  const unzipped = await sh('unzip -qo project.zip', dir);
  if (!unzipped.ok) throw new Error(`The project zip can't be opened: ${unzipped.output}`);
}

const python = (dir) => path.join(dir, '.venv/bin/python');

/** Installs once per framework; both APIs use the same dependencies. */
async function install(dir, framework) {
  const { runtime, install: command } = TOOLCHAINS[framework];
  if (!command) return { ok: true, output: '' };
  if (runtime !== 'python') return sh(command, dir);
  return sh(`python3 -m venv .venv && .venv/bin/${command}`, dir);
}

async function run(dir, framework, baseUrl, credentials, flags = {}) {
  const { run: command, envPrefix = '', runtime } = TOOLCHAINS[framework];
  const settings = { API_BASE_URL: baseUrl, TEST_EMAIL: credentials.email, TEST_USERNAME: credentials.username, TEST_PASSWORD: credentials.password, ...flags };
  const env = Object.fromEntries(Object.entries(settings).filter(([, value]) => value).map(([name, value]) => [envPrefix + name, value]));
  return sh(runtime === 'python' ? command.replace('python', python(dir)) : command, dir, env);
}

module.exports = { FRAMEWORKS, HEAVY, install, run, sh, unpack };
