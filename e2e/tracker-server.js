/**
 * The held-out API: nothing in the generator was written against it. It differs
 * from the shop on purpose: cookie sessions, numeric nested ids, snake_case,
 * array roots, repeated query keys, PUT, an action endpoint and CSV.
 */
const http = require('http');
const { randomUUID } = require('crypto');

const FAULTS = {
  'missing-field': 'tasks drop "state"',
  'wrong-type': 'task ids become strings',
  'wrong-status': 'creating a comment returns 200, not 201',
  'auth-open': 'the API stops checking the session',
  'delete-noop': 'deleting a task leaves it readable',
  'wrong-record': 'reading a task returns a different one',
  'conflict-accepted': 'finishing a finished task succeeds',
  'put-ignored': 'task updates are ignored',
  'comment-lost': 'comments are accepted but not stored',
  'report-broken': 'the CSV report fails with 500',
};
const CREDENTIALS = { username: 'qa.lead', password: 'Tr4cker-Pass!' };

function seedData() {
  const projects = [{ id: 1, key: 'OPS', title: 'Operations', archived: false }, { id: 2, key: 'WEB', title: 'Website', archived: true }];
  const tasks = new Map();
  [['Rotate keys', 'open', 7], ['Patch hosts', 'blocked', null], ['Old audit', 'done', 7]].forEach(([title, state, assignee], index) => {
    tasks.set(101 + index, { id: 101 + index, project_id: 1, title, state, assignee_id: assignee, due: '2031-03-0' + (index + 1), created_at: new Date().toISOString() });
  });
  return { projects, tasks, comments: new Map(), nextId: 104 };
}

function createServer(fault = '') {
  if (fault && !FAULTS[fault]) throw new Error(`Unknown fault "${fault}"`);
  const db = seedData();
  const sessions = new Set();
  const send = (res, status, body, headers = {}) => {
    const text = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
    res.writeHead(status, { ...(text ? { 'content-type': typeof body === 'string' ? 'text/csv' : 'application/json' } : {}), ...headers });
    res.end(text);
  };
  const fail = (res, status, message, fields) => send(res, status, { message, ...(fields ? { fields } : {}) });
  const present = (task) => {
    const copy = { ...task };
    if (fault === 'missing-field') delete copy.state;
    if (fault === 'wrong-type') copy.id = String(copy.id);
    return copy;
  };
  const problems = (body) => ({
    ...(typeof body.title === 'string' && body.title.trim() ? {} : { title: 'is required' }),
    ...(body.due === undefined || /^\d{4}-\d\d-\d\d$/.test(body.due) ? {} : { due: 'must be a date' }),
  });

  function comments(req, res, task, body) {
    const list = db.comments.get(task.id) || [];
    if (req.method === 'GET') return send(res, 200, list);
    if (!body.text) return fail(res, 400, 'Invalid comment', { text: 'is required' });
    const comment = { id: db.nextId++, text: body.text, author: CREDENTIALS.username };
    if (fault !== 'comment-lost') db.comments.set(task.id, [...list, comment]);
    return send(res, fault === 'wrong-status' ? 200 : 201, comment);
  }

  function taskRoutes(req, res, projectId, rest, url, body) {
    if (rest.length === 0) {
      if (req.method === 'GET') {
        const states = url.searchParams.getAll('status');
        const items = [...db.tasks.values()].filter((t) => t.project_id === projectId && (states.length === 0 || states.includes(t.state)));
        return send(res, 200, { items: items.map(present), next_cursor: null });
      }
      const fields = problems(body);
      if (Object.keys(fields).length) return fail(res, 400, 'Invalid task', fields);
      const task = { id: db.nextId++, project_id: projectId, title: body.title, state: 'open', assignee_id: body.assignee_id ?? null, due: body.due ?? null, created_at: new Date().toISOString() };
      db.tasks.set(task.id, task);
      return send(res, 201, present(task));
    }
    const task = db.tasks.get(Number(rest[0]));
    if (!task || task.project_id !== projectId) return fail(res, 404, 'Task not found');
    if (rest[1] === 'comments') return comments(req, res, task, body);
    if (rest[1] === 'complete' && req.method === 'POST') {
      if (task.state === 'done' && fault !== 'conflict-accepted') return fail(res, 409, 'Task is already done');
      task.state = 'done';
      return send(res, 200, present(task));
    }
    if (req.method === 'GET') return send(res, 200, present(fault === 'wrong-record' ? db.tasks.get(101) : task));
    if (req.method === 'PUT') {
      const fields = problems(body);
      if (Object.keys(fields).length) return fail(res, 400, 'Invalid task', fields);
      if (fault !== 'put-ignored') Object.assign(task, { title: body.title, assignee_id: body.assignee_id ?? null, due: body.due ?? null });
      return send(res, 200, present(task));
    }
    if (req.method === 'DELETE') {
      if (fault !== 'delete-noop') db.tasks.delete(task.id);
      return send(res, 200, { deleted: true });
    }
    return fail(res, 405, 'Method not allowed');
  }

  function route(req, res, url, raw) {
    let body = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch { return fail(res, 400, 'Malformed JSON'); }
    if (body === null || typeof body !== 'object') return fail(res, 400, 'Malformed JSON');
    if (url.pathname === '/session' && req.method === 'POST') {
      if (body.username !== CREDENTIALS.username || body.password !== CREDENTIALS.password) return fail(res, 401, 'Bad login');
      const id = randomUUID();
      sessions.add(id);
      return send(res, 204, undefined, { 'set-cookie': `sid=${id}; Path=/; HttpOnly; SameSite=Lax` });
    }
    const sid = /(?:^|;\s*)sid=([^;]+)/.exec(req.headers.cookie || '')?.[1];
    if (fault !== 'auth-open' && !sessions.has(sid)) return fail(res, 401, 'Login required');
    if (url.pathname === '/me') return send(res, 200, { id: 7, username: CREDENTIALS.username, display_name: 'QA Lead', roles: ['editor'], manager_id: null });
    if (url.pathname === '/projects') return send(res, 200, db.projects);
    const [, projectId, section, ...rest] = /^\/projects\/\d+/.test(url.pathname) ? url.pathname.split('/').slice(1) : [];
    if (!projectId || !db.projects.some((p) => p.id === Number(projectId))) return fail(res, 404, 'Not found');
    if (section === 'report.csv') return fault === 'report-broken' ? fail(res, 500, 'Report failed') : send(res, 200, `id,title\n${[...db.tasks.values()].map((t) => `${t.id},${t.title}`).join('\n')}\n`);
    if (section === 'tasks') return taskRoutes(req, res, Number(projectId), rest, url, body);
    return fail(res, 404, 'Not found');
  }

  return http.createServer((req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname === '/') {
      res.writeHead(200, { 'content-type': 'text/html' });
      return res.end('<!doctype html><title>Tracker</title><h1>Tracker</h1>');
    }
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => { try { route(req, res, url, raw); } catch (error) { fail(res, 500, error.message); } });
    return undefined;
  });
}

/** Runs inside the page. */
async function journey(credentials) {
  const call = async (method, url, body) => {
    const response = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) });
    const text = await response.text();
    try { return JSON.parse(text); } catch { return text; }
  };
  await call('GET', '/me');
  await call('POST', '/session', credentials);
  await call('GET', '/me');
  await call('GET', '/projects');
  await call('GET', '/projects/1/tasks?status=open&status=blocked&sort=due');
  const task = await call('POST', '/projects/1/tasks', { title: 'Renew certificate', assignee_id: 7, due: '2031-06-01' });
  const at = `/projects/1/tasks/${task.id}`;
  await call('GET', at);
  await call('PUT', at, { title: 'Renew all certificates', assignee_id: null, due: '2031-07-01' });
  await call('POST', `${at}/comments`, { text: 'Ordered the new one' });
  await call('GET', `${at}/comments`);
  await call('POST', `${at}/complete`);
  await call('POST', `${at}/complete`);
  await call('DELETE', at);
  await call('GET', at);
  await call('POST', '/projects/1/tasks', { title: '', due: 'soon' });
  await call('GET', '/projects/1/report.csv');
}

module.exports = { createServer, FAULTS, CREDENTIALS, journey };
