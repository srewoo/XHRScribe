import { NetworkRequest } from '@/types';
import { headerRecord } from '@/services/spec/httpBody';
import { EXAMPLE_ORIGIN, ImportData, Node, UNKNOWN, imported, isNode, nodes, text } from './importTypes';

const MAX_DEPTH = 20;
const VARIABLE = /\{\{([^{}]+)\}\}/g;

type Variables = ReadonlyMap<string, string>;
interface Folder { variables: Variables; auth: unknown; depth: number }

const variablesOf = (value: unknown): Map<string, string> =>
  new Map(nodes(value).filter((item) => item.value !== undefined && item.value !== '' && !item.disabled).map((item) => [String(item.key ?? item.id), String(item.value)]));

/** Fills in the variables the collection defines, following ones that use others. */
function resolve(value: string, variables: Variables, missing: (name: string) => string, depth = 0): string {
  return value.replace(VARIABLE, (_, name: string) => {
    const found = variables.get(name.trim());
    return found === undefined || depth > 5 ? missing(name.trim()) : resolve(found, variables, missing, depth + 1);
  });
}

const enabled = (items: unknown): Node[] => nodes(items).filter((item) => !item.disabled);

function rawUrl(url: unknown): string {
  if (typeof url === 'string') return url;
  if (!isNode(url)) return '';
  if (text(url.raw)) return String(url.raw);
  const join = (part: unknown, by: string) => (Array.isArray(part) ? part.map((item) => (isNode(item) ? item.value : item)).join(by) : String(part ?? ''));
  return url.host ? `${url.protocol ?? 'https'}://${join(url.host, '.')}/${join(url.path, '/')}` : '';
}

function urlOf(url: unknown, variables: Variables): string | undefined {
  const pathValues = isNode(url) ? variablesOf(url.variable) : new Map<string, string>();
  const raw = rawUrl(url).trim();
  if (!raw) return undefined;
  const [address, query = ''] = raw.split('#')[0].split(/\?(.*)/s);
  const path = resolve(address, variables, (name) => (address.startsWith(`{{${name}`) ? EXAMPLE_ORIGIN : `{${name}}`))
    .replace(/\/:([\w-]+)/g, (_, name: string) => `/${resolve(pathValues.get(name) ?? `{${name}}`, variables, () => `{${name}}`)}`);
  const off = new Set(isNode(url) ? nodes(url.query).filter((item) => item.disabled).map((item) => String(item.key)) : []);
  // Split by hand: URLSearchParams would escape the braces before they are filled in.
  const kept = query.split('&').filter((pair) => pair && !off.has(pair.split('=')[0]));
  const search = kept.map((pair) => resolve(pair, variables, () => UNKNOWN)).join('&');
  const full = `${/^[a-z]+:\/\//i.test(path) ? path : `https://${path}`}${search ? `?${search}` : ''}`;
  return URL.canParse(full) ? full : undefined;
}

/** JSON may hold an unquoted `{{price}}`, which only becomes valid once replaced. */
function rawBody(raw: string, variables: Variables): string {
  const filled = resolve(raw, variables, () => UNKNOWN);
  try {
    JSON.parse(filled);
    return filled;
  } catch {
    const quoted = filled.replace(/([:[,]\s*)\*\*\*(?=\s*[,}\]])/g, `$1"${UNKNOWN}"`);
    try { JSON.parse(quoted); return quoted; } catch { return filled; }
  }
}

function bodyOf(body: unknown, variables: Variables): { body?: unknown; type?: string } {
  if (!isNode(body) || body.disabled) return {};
  const fill = (value: unknown) => resolve(String(value ?? ''), variables, () => UNKNOWN);
  if (body.mode === 'graphql' && isNode(body.graphql)) {
    let variablesSent: unknown = {};
    try { variablesSent = JSON.parse(rawBody(String(body.graphql.variables || '{}'), variables)); } catch { /* left empty: the query still works without them */ }
    return { body: JSON.stringify({ query: fill(body.graphql.query), variables: variablesSent }), type: 'application/json' };
  }
  if (body.mode === 'urlencoded') {
    const pairs = enabled(body.urlencoded).map((item): [string, string] => [String(item.key), fill(item.value)]);
    return { body: new URLSearchParams(pairs).toString(), type: 'application/x-www-form-urlencoded' };
  }
  if (body.mode === 'formdata') return { body: enabled(body.formdata).filter((item) => item.type !== 'file').map((item) => ({ key: String(item.key), value: fill(item.value) })) };
  if (!text(body.raw)) return {};
  const raw = rawBody(String(body.raw), variables);
  return { body: raw, type: /^\s*[[{]/.test(raw) ? 'application/json' : undefined };
}

/** The header a request's auth settings add. Its value stays out of the import. */
function authHeader(auth: unknown): Record<string, string> {
  if (!isNode(auth)) return {};
  if (auth.type === 'bearer' || auth.type === 'oauth2') return { authorization: `Bearer ${UNKNOWN}` };
  if (auth.type === 'basic') return { authorization: `Basic ${UNKNOWN}` };
  if (auth.type !== 'apikey') return {};
  const settings = variablesOf(auth.apikey);
  return settings.get('in') === 'query' ? {} : { [(settings.get('key') ?? 'x-api-key').toLowerCase()]: UNKNOWN };
}

function toRequests(item: Node, folder: Folder, position: number): NetworkRequest[] {
  const request = typeof item.request === 'string' ? { method: 'GET', url: item.request } : item.request as Node;
  const base = (from: Node, id: string): NetworkRequest | undefined => {
    const url = urlOf(from.url ?? request.url, folder.variables);
    if (!url) return undefined;
    const { body, type } = bodyOf(from.body ?? request.body, folder.variables);
    const headers = headerRecord(enabled(from.header ?? request.header).map((header) => ({ ...header, value: resolve(String(header.value ?? ''), folder.variables, () => UNKNOWN) })));
    return {
      id, url, method: String(from.method ?? request.method ?? 'GET').toUpperCase(), type: 'XHR', timestamp: Date.now() + position, duration: 0,
      requestHeaders: { ...(type ? { 'content-type': type } : {}), ...authHeader(request.auth ?? folder.auth), ...headers },
      responseHeaders: {}, requestBody: body, responseSize: 0,
      metadata: { name: item.name },
    };
  };
  const id = `postman-${position}`;
  // Saved examples are real answers, so they beat guessing.
  const examples = nodes(item.response).filter((example) => Number(example.code) > 0).flatMap((example, i): NetworkRequest[] => {
    const known = base(isNode(example.originalRequest) ? example.originalRequest : request, `${id}-${i}`);
    return known ? [{ ...known, status: Number(example.code), responseHeaders: headerRecord(example.header), responseBody: text(example.body) || undefined }] : [];
  });
  if (examples.length > 0) return examples;
  const only = base(request, id);
  return only ? [{ ...only, metadata: { ...only.metadata, basis: 'assumed' } }] : [];
}

function collect(items: Node[], folder: Folder, found: NetworkRequest[]): NetworkRequest[] {
  for (const item of items) {
    const inner = { variables: new Map([...folder.variables, ...variablesOf(item.variable)]), auth: item.auth ?? folder.auth, depth: folder.depth + 1 };
    if (Array.isArray(item.item)) {
      if (inner.depth > MAX_DEPTH) throw new Error('The folders in this collection are nested too deeply to read.');
      collect(nodes(item.item), inner, found);
    } else if (item.request) found.push(...toRequests(item, folder, found.length));
  }
  return found;
}

export function parsePostman(json: unknown): ImportData {
  const collection = isNode(json) ? json : {};
  const requests = collect(nodes(collection.item), { variables: variablesOf(collection.variable), auth: collection.auth, depth: 0 }, []);
  if (requests.length === 0) throw new Error('This Postman collection has no requests in it.');
  const info = isNode(collection.info) ? collection.info : {};
  return imported('postman', text(info.name) ?? 'Imported Postman collection', requests);
}
