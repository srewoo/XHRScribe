#!/usr/bin/env node
/**
 * A small but realistic API used to check generated specs end to end.
 *
 * FAULT=<name> breaks one behaviour. A useful spec passes with no fault and
 * fails with each fault below, so both false alarms and missed regressions show up.
 */
const http = require('http');
const { randomUUID } = require('crypto');

const FAULTS = {
  'missing-field': 'product responses drop "price"',
  'wrong-type': 'product "price" becomes a string',
  'wrong-status': 'creating a product returns 200, not 201',
  'auth-open': 'protected routes stop checking the token',
  'delete-noop': 'deleting a product leaves it readable',
  'not-found-200': 'unknown products return 200 with an empty object',
  'envelope-change': 'the product list loses its "data" envelope',
  'graphql-error': 'GraphQL returns errors with status 200',
  'validation-off': 'invalid products are accepted',
  'stale-update': 'product updates are ignored',
};

const USERS = [
  { username: 'john-doe', name: 'John Doe', email: 'john@example.com', manager: null, active: true },
  { username: 'jane-roe', name: 'Jane Roe', email: 'jane@example.com', manager: 'john-doe', active: true },
];
const CREDENTIALS = { email: 'qa@example.com', password: 'Sup3rSecret!' };

function createServer(fault = process.env.FAULT || '') {
  if (fault && !FAULTS[fault]) throw new Error(`Unknown FAULT "${fault}". Use one of: ${Object.keys(FAULTS).join(', ')}`);
  const tokens = new Set();
  const products = new Map();
  const seed = (name, price, tags) => {
    const id = randomUUID();
    products.set(id, { id, name, price, tags, discount: null, createdAt: new Date().toISOString() });
  };
  seed('Desk lamp', 39.5, ['home', 'light']);
  seed('Notebook', 4, []);
  products.values().next().value.discount = 0.1;

  const present = (product) => {
    const copy = { ...product };
    if (fault === 'missing-field') delete copy.price;
    if (fault === 'wrong-type') copy.price = String(copy.price);
    return copy;
  };

  const send = (res, status, body, headers = {}) => {
    const text = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
    const type = typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8';
    res.writeHead(status, { ...(text ? { 'Content-Type': type } : {}), ...headers });
    res.end(text);
  };
  const problem = (res, status, code, message, details) => send(res, status, { error: { code, message, ...(details ? { details } : {}) } });

  const authorised = (req) => fault === 'auth-open' || tokens.has((req.headers.authorization || '').replace(/^Bearer /, ''));

  const validate = (input) => {
    if (fault === 'validation-off') return [];
    const details = [];
    if (typeof input.name !== 'string' || !input.name.trim()) details.push({ field: 'name', issue: 'required' });
    if (typeof input.price !== 'number' || input.price < 0) details.push({ field: 'price', issue: 'must be a number of 0 or more' });
    return details;
  };

  function productsCollection(req, res, url, body) {
    if (req.method === 'GET') {
      const page = Number(url.searchParams.get('page') || 1);
      const limit = Number(url.searchParams.get('limit') || 10);
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) return problem(res, 400, 'bad_query', 'limit must be 1 to 100');
      const all = [...products.values()].map(present);
      const data = all.slice((page - 1) * limit, page * limit);
      return send(res, 200, fault === 'envelope-change' ? data : { data, meta: { page, limit, total: all.length } });
    }
    if (req.method !== 'POST') return problem(res, 405, 'method_not_allowed', 'Use GET or POST');
    const details = validate(body);
    if (details.length) return problem(res, 422, 'validation_failed', 'Check the product', details);
    const product = { id: randomUUID(), name: body.name, price: body.price ?? 0, tags: body.tags || [], discount: null, createdAt: new Date().toISOString() };
    products.set(product.id, product);
    return send(res, fault === 'wrong-status' ? 200 : 201, present(product), { Location: `/api/v1/products/${product.id}` });
  }

  function productItem(req, res, id, body) {
    const product = products.get(id);
    if (!product) return fault === 'not-found-200' ? send(res, 200, {}) : problem(res, 404, 'not_found', 'No such product');
    if (req.method === 'GET') return send(res, 200, present(product));
    if (req.method === 'PATCH') {
      const next = { ...product, ...body, id };
      const details = validate(next);
      if (details.length) return problem(res, 422, 'validation_failed', 'Check the product', details);
      if (fault !== 'stale-update') products.set(id, next);
      return send(res, 200, present(fault === 'stale-update' ? product : next));
    }
    if (req.method === 'DELETE') {
      if (fault !== 'delete-noop') products.delete(id);
      return send(res, 204);
    }
    return problem(res, 405, 'method_not_allowed', 'Use GET, PATCH or DELETE');
  }

  function graphql(res, body) {
    if (fault === 'graphql-error') return send(res, 200, { data: null, errors: [{ message: 'resolver failed' }] });
    if (/query\s+GetUser\b/.test(body.query || '')) {
      const user = USERS.find((u) => u.username === body.variables?.username) || null;
      return send(res, 200, { data: { user: user && { username: user.username, name: user.name, active: user.active } } });
    }
    if (/query\s+ListTags\b/.test(body.query || '')) {
      return send(res, 200, { data: { tags: [...new Set([...products.values()].flatMap((p) => p.tags))] } });
    }
    return send(res, 200, { data: null, errors: [{ message: 'Unknown operation' }] });
  }

  function route(req, res, url, raw) {
    const path = url.pathname;
    const type = req.headers['content-type'] || '';
    let body = {};
    if (type.includes('json') && raw) {
      try { body = JSON.parse(raw); } catch { return problem(res, 400, 'bad_json', 'Body is not valid JSON'); }
      if (body === null || typeof body !== 'object') return problem(res, 400, 'bad_json', 'Body must be an object');
    }
    if (type.includes('x-www-form-urlencoded')) body = Object.fromEntries(new URLSearchParams(raw));

    if (path === '/api/v1/health') return send(res, 200, 'ok');
    if (path === '/api/v1/auth/login' && req.method === 'POST') {
      if (body.email !== CREDENTIALS.email || body.password !== CREDENTIALS.password) return problem(res, 401, 'bad_credentials', 'Wrong email or password');
      const token = `${randomUUID()}${randomUUID()}`.replace(/-/g, '');
      tokens.add(token);
      return send(res, 200, { data: { accessToken: token, expiresIn: 3600, user: { email: body.email, role: 'admin' } } });
    }
    if (path === '/api/v1/contact' && req.method === 'POST') {
      if (!type.includes('x-www-form-urlencoded')) return problem(res, 415, 'unsupported_type', 'Send a form');
      if (!body.message) return problem(res, 400, 'bad_request', 'message is required');
      return send(res, 202, { accepted: true, topic: body.topic || 'general' });
    }
    if (!authorised(req)) return problem(res, 401, 'unauthorised', 'Sign in first');
    if (path === '/graphql') return graphql(res, body);
    if (path === '/api/v1/products') return productsCollection(req, res, url, body);
    const item = path.match(/^\/api\/v1\/products\/([^/]+)$/);
    if (item) return productItem(req, res, item[1], body);
    if (path === '/api/v1/users') return send(res, 200, USERS);
    const user = path.match(/^\/api\/v1\/users\/([^/]+)$/);
    if (user) {
      const found = USERS.find((u) => u.username === decodeURIComponent(user[1]));
      return found ? send(res, 200, found) : problem(res, 404, 'not_found', 'No such user');
    }
    return problem(res, 404, 'not_found', 'No such route');
  }

  return http.createServer((req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname === '/' || url.pathname === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end('<!doctype html><title>Fixture shop</title><h1>Fixture shop</h1>');
    }
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      try { route(req, res, url, Buffer.concat(chunks).toString('utf8')); } catch (error) { problem(res, 500, 'internal', error.message); }
    });
    return undefined;
  });
}

/** What a person clicking through the shop would trigger. Runs inside the page. */
async function journey(credentials) {
  const json = { 'Content-Type': 'application/json' };
  const call = async (method, url, body, headers = {}) => {
    const response = await fetch(url, { method, headers: { ...(body ? json : {}), ...headers }, body: body && JSON.stringify(body) });
    const text = await response.text();
    try { return JSON.parse(text); } catch { return text; }
  };
  await call('GET', '/api/v1/health');
  const login = await call('POST', '/api/v1/auth/login', credentials);
  const auth = { Authorization: `Bearer ${login.data.accessToken}` };
  const list = await call('GET', '/api/v1/products?page=1&limit=10', undefined, auth);
  await call('GET', `/api/v1/products/${list.data[0].id}`, undefined, auth);
  const made = await call('POST', '/api/v1/products', { name: 'Desk plant', price: 12.75, tags: ['home', 'green'] }, auth);
  await call('GET', `/api/v1/products/${made.id}`, undefined, auth);
  await call('PATCH', `/api/v1/products/${made.id}`, { price: 14.25 }, auth);
  await call('DELETE', `/api/v1/products/${made.id}`, undefined, auth);
  await call('GET', `/api/v1/products/${made.id}`, undefined, auth);
  await call('POST', '/api/v1/products', { name: '', price: -1 }, auth);
  await call('GET', '/api/v1/users', undefined, auth);
  await call('GET', '/api/v1/users/john-doe', undefined, auth);
  await call('GET', '/api/v1/users/jane-roe', undefined, auth);
  await call('GET', '/api/v1/products');
  await call('POST', '/graphql', { operationName: 'GetUser', query: 'query GetUser($username: String!) { user(username: $username) { username name active } }', variables: { username: 'john-doe' } }, auth);
  await call('POST', '/graphql', { operationName: 'ListTags', query: 'query ListTags { tags }', variables: {} }, auth);
  await fetch('/api/v1/contact', { method: 'POST', body: new URLSearchParams({ topic: 'sales', message: 'Call me back' }) });
}

module.exports = { createServer, FAULTS, CREDENTIALS, journey };

if (require.main === module) {
  const port = Number(process.env.PORT || 4010);
  createServer().listen(port, '127.0.0.1', () => process.stdout.write(`fixture on http://127.0.0.1:${port} fault=${process.env.FAULT || 'none'}\n`));
}
