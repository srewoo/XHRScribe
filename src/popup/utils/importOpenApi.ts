import { NetworkRequest } from '@/types';
import { Json, JsonSchema } from '@/services/spec/types';
import { EXAMPLE_ORIGIN, ImportData, Node, UNKNOWN, imported, isNode, nodes, text } from './importTypes';
import { Resolve, resolver, sampleOf, toSchema } from './openApiSchema';

/** Creating first lets the tests make the records they read, change and delete. */
const METHODS = ['post', 'get', 'put', 'patch', 'delete'];
const FIRST_ID = 1001;

function serverOf(spec: Node): string {
  const [server] = nodes(spec.servers);
  let url = text(server?.url) ?? (text(spec.host) ? `${nodes([spec]).flatMap((s) => (s.schemes as string[]) ?? [])[0] ?? 'https'}://${spec.host}${text(spec.basePath) ?? ''}` : text(spec.basePath) ?? '');
  const variables = isNode(server?.variables) ? server.variables : {};
  url = url.replace(/\{(\w+)\}/g, (_, name: string) => { const known = variables[name]; return isNode(known) ? String(known.default ?? name) : name; });
  const full = /^https?:\/\//.test(url) ? url : `${EXAMPLE_ORIGIN}/${url.replace(/^\/+/, '')}`;
  return full.replace(/\/+$/, '');
}

const jsonContent = (content: unknown): { type: string; media: Node } | undefined => {
  if (!isNode(content)) return undefined;
  const type = Object.keys(content).find((key) => /json/.test(key)) ?? Object.keys(content)[0];
  return type && isNode(content[type]) ? { type, media: content[type] as Node } : undefined;
};

/** A copy, because linking ids changes it and `$ref`s share one example. */
function exampleOf(media: Node, resolve: Resolve, skip: 'readOnly' | 'writeOnly'): Json {
  const named = isNode(media.examples) ? resolve(Object.values(media.examples)[0]).value : undefined;
  return JSON.parse(JSON.stringify(media.example ?? named ?? sampleOf(media.schema, resolve, skip))) as Json;
}

interface Answer { status?: number; body?: Json; schema?: JsonSchema; type?: string }

/** The documented success. Errors need input the document rarely describes. */
function answerOf(operation: Node, resolve: Resolve): Answer {
  const responses = isNode(operation.responses) ? operation.responses : {};
  const status = Object.keys(responses).filter((key) => /^2\d\d$/.test(key)).sort()[0];
  if (!status) return {};
  const response = resolve(responses[status]);
  // Swagger 2 puts the schema on the response itself.
  const found = jsonContent(response.content) ?? (response.schema ? { type: 'application/json', media: { schema: response.schema } } : undefined);
  if (!found || !/json/.test(found.type) || !found.media.schema) return { status: Number(status) };
  return { status: Number(status), type: found.type, schema: toSchema(found.media.schema, resolve), body: exampleOf(found.media, resolve, 'writeOnly') };
}

function sentBody(operation: Node, parameters: Node[], resolve: Resolve): { body?: string; type?: string } {
  const inBody = parameters.find((parameter) => parameter.in === 'body');
  const fields = parameters.filter((parameter) => parameter.in === 'formData' && parameter.type !== 'file');
  const found = jsonContent(resolve(operation.requestBody).content) ?? (inBody ? { type: 'application/json', media: { schema: inBody.schema } } : undefined);
  const encode = (value: Json) => new URLSearchParams(Object.entries(isNode(value) ? value : {}).map(([key, item]): [string, string] => [key, String(item)])).toString();
  if (!found) return fields.length > 0 ? { type: 'application/x-www-form-urlencoded', body: encode(Object.fromEntries(fields.map((field) => [String(field.name), sampleOf(field, resolve, 'readOnly')]))) } : {};
  const value = exampleOf(found.media, resolve, 'readOnly');
  return { type: found.type, body: /urlencoded|form-data/.test(found.type) ? encode(value) : typeof value === 'string' ? value : JSON.stringify(value) };
}

function credentials(spec: Node, operation: Node, resolve: Resolve): Record<string, string> {
  const [needed] = nodes(operation.security ?? spec.security);
  const components = isNode(spec.components) ? spec.components : {};
  const schemes = (components.securitySchemes ?? spec.securityDefinitions ?? {}) as Node;
  return Object.assign({}, ...Object.keys(needed ?? {}).map((name) => {
    const scheme = resolve(schemes[name]);
    if (scheme.type === 'apiKey') return scheme.in === 'header' ? { [String(scheme.name).toLowerCase()]: UNKNOWN } : scheme.in === 'cookie' ? { cookie: `${scheme.name}=${UNKNOWN}` } : {};
    return { authorization: `${scheme.type === 'basic' || scheme.scheme === 'basic' ? 'Basic' : 'Bearer'} ${UNKNOWN}` };
  }));
}

interface Operation { path: string; method: string; node: Node; parameters: Node[]; answer: Answer }

function operationsIn(spec: Node, resolve: Resolve): Operation[] {
  return Object.entries(isNode(spec.paths) ? spec.paths : {}).flatMap(([path, value]) => {
    const item = resolve(value);
    return METHODS.filter((method) => isNode(item[method])).map((method) => {
      const node = item[method] as Node;
      const parameters = new Map([...nodes(item.parameters), ...nodes(node.parameters)].map(resolve).map((parameter) => [`${parameter.in} ${parameter.name}`, parameter]));
      return { path, method, node, parameters: [...parameters.values()], answer: answerOf(node, resolve) };
    });
  }).sort((a, b) => METHODS.indexOf(a.method) - METHODS.indexOf(b.method) || a.path.split('/').length - b.path.split('/').length);
}

/** An id per record, so `/pets/{petId}` asks for the pet that `POST /pets` returned. */
function linkIds(operations: Operation[]): Map<string, string> {
  const ids = new Map<string, string>();
  const collections = new Set(operations.map(({ path }) => path.match(/^(.*)\/\{[^/{}]+\}/)?.[1]).filter((path) => path !== undefined));
  for (const { path, answer } of operations) {
    const holder = Array.isArray(answer.body) ? answer.body[0] : answer.body;
    if (!collections.has(path) || ids.has(path) || !isNode(holder) || !['number', 'string'].includes(typeof holder.id)) continue;
    const next = FIRST_ID + ids.size;
    const id = typeof holder.id === 'number' ? next : /^[0-9a-f-]{36}$/i.test(String(holder.id)) ? `${String(holder.id).slice(0, -4)}${next}` : `id-${next}`;
    holder.id = id;
    ids.set(path, String(id));
  }
  return ids;
}

function urlOf(base: string, { path, parameters }: Operation, ids: ReadonlyMap<string, string>, resolve: Resolve): string {
  const filled = path.replace(/\{([^/{}]+)\}/g, (whole, _name, at: number) => ids.get(path.slice(0, at).replace(/\/$/, '')) ?? whole);
  const url = new URL(`${base}${filled}`);
  for (const parameter of parameters.filter((item) => item.in === 'query' && item.required)) {
    const value = parameter.example ?? sampleOf(parameter.schema ?? parameter, resolve, 'readOnly');
    [value].flat().forEach((item) => url.searchParams.append(String(parameter.name), String(item)));
  }
  return url.toString();
}

export function parseOpenApi(json: unknown): ImportData {
  const spec = isNode(json) ? json : {};
  const resolve = resolver(spec);
  const base = serverOf(spec);
  const operations = operationsIn(spec, resolve);
  if (operations.length === 0) throw new Error('This spec describes no operations.');
  const ids = linkIds(operations);
  const requests = operations.map((operation, i): NetworkRequest => {
    const { answer, node, parameters } = operation;
    const { body, type } = sentBody(node, parameters, resolve);
    const headers = parameters.filter((item) => item.in === 'header' && item.required && !/^(authorization|content-type|accept)$/i.test(String(item.name)));
    return {
      id: `openapi-${i}`, method: operation.method.toUpperCase(), url: urlOf(base, operation, ids, resolve), type: 'XHR', timestamp: Date.now() + i, duration: 0,
      status: answer.status,
      requestHeaders: {
        ...(type ? { 'content-type': type } : {}), ...credentials(spec, node, resolve),
        ...Object.fromEntries(headers.map((item) => [String(item.name).toLowerCase(), String(item.example ?? sampleOf(item.schema ?? item, resolve, 'readOnly'))])),
      },
      responseHeaders: answer.type ? { 'content-type': answer.type } : {},
      requestBody: body, responseBody: answer.body === undefined ? undefined : JSON.stringify(answer.body),
      metadata: { name: node.summary ?? node.operationId, basis: answer.status ? 'documented' : 'assumed', ...(answer.schema ? { responseSchema: answer.schema } : {}) },
    };
  });
  const info = isNode(spec.info) ? spec.info : {};
  return imported('openapi', text(info.title) ?? 'Imported OpenAPI spec', requests);
}
