import { RecordingSession } from '@/types';
import { clientHeaders } from '../httpBody';
import { inferSchema, mergeSchemas } from '../jsonSchema';
import { camel, resourceOf, uniqueName } from '../names';
import { DEFAULT_PLAN, Plan, buildPlan } from '../planner';
import { isCredentialHeader } from '../contracts';
import { isSecretKey, redact, redactRequest } from '../redact';
import { EndpointContract, Json, JsonSchema, Sample } from '../types';

const REASONS: Record<number, string> = {
  200: 'OK', 201: 'Created', 202: 'Accepted', 204: 'No content', 400: 'Bad request', 401: 'Not signed in', 403: 'Not allowed',
  404: 'Not found', 409: 'Conflict', 410: 'Gone', 415: 'Unsupported media type', 422: 'Failed validation',
};
const MEDIA: Record<string, string> = { json: 'application/json', form: 'application/x-www-form-urlencoded', text: 'text/plain' };

type Node = Record<string, unknown>;

/** `/users/{id}/posts/{id}` needs two names: OpenAPI allows each only once. */
function namedPath(contract: EndpointContract): { path: string; params: string[] } {
  const taken = new Set<string>();
  const segments = contract.path.split('/');
  const params = contract.params.map((i) => {
    const name = uniqueName(camel(`${resourceOf(segments.slice(0, i).join('/'))} id`), taken);
    taken.add(name);
    segments[i] = `{${name}}`;
    return name;
  });
  return { path: segments.join('/'), params };
}

function valueSchema(values: string[]): JsonSchema {
  if (values.every((value) => /^-?\d+(\.\d+)?$/.test(value))) return { type: 'number' };
  return values.every((value) => value === 'true' || value === 'false') ? { type: 'boolean' } : { type: 'string' };
}

function parameters(contract: EndpointContract, params: string[]): Node[] {
  const { samples } = contract;
  const accepted = samples.filter(({ status }) => status < 400);
  const relevant = accepted.length > 0 ? accepted : samples;
  const group = (entries: (sample: Sample) => Array<[string, string]>) => {
    const values = new Map<string, string[]>();
    relevant.forEach((sample) => entries(sample).forEach(([key, value]) => values.set(key, [...(values.get(key) ?? []), value])));
    return [...values];
  };
  const optional = (place: string, entries: (sample: Sample) => Array<[string, string]>): Node[] => group(entries).map(([name, values]) => ({
    name, in: place,
    required: relevant.length > 1 && relevant.every((sample) => entries(sample).some(([key]) => key === name)),
    schema: valueSchema(values),
    ...(isSecretKey(name) || values[0].includes('***') ? {} : { example: values[0] }),
  }));
  return [
    ...params.map((name, i) => ({
      name, in: 'path', required: true,
      schema: mergeSchemas(samples.map(({ url }) => { const value = url.pathname.split('/')[contract.params[i]]; return /^\d+$/.test(value) ? { type: 'number' as const } : inferSchema(value); })),
    })),
    ...optional('query', ({ url }) => [...url.searchParams]),
    ...optional('header', ({ requestHeaders }) => Object.entries(clientHeaders(requestHeaders)).filter(([name]) => name !== 'accept' && !isCredentialHeader(name))),
  ];
}

function requestBody({ samples }: EndpointContract): Node | undefined {
  const good = samples.filter(({ status, requestBody: body }) => status < 400 && body);
  const used = good.length > 0 ? good : samples.filter(({ requestBody: body }) => body);
  if (used.length === 0) return undefined;
  const { kind, value } = used[0].requestBody!;
  const schema = kind === 'text' ? { type: 'string' } : mergeSchemas(used.filter(({ requestBody: body }) => body!.kind === kind).map(({ requestBody: body }) => inferSchema(body!.value)));
  return { required: true, content: { [MEDIA[kind]]: { schema, example: redactRequest(value) } } };
}

function responses(contract: EndpointContract, plan: Plan): Node {
  return Object.fromEntries([...new Set(contract.samples.map(({ status }) => status))].sort().map((status) => {
    const sample = contract.samples.find((candidate) => candidate.status === status && candidate.responseBody !== undefined);
    const name = plan.schemaName(contract, status);
    const type = sample?.responseHeaders['content-type']?.split(';')[0].trim() || (sample?.responseIsJson ? MEDIA.json : MEDIA.text);
    const schema = name ? { $ref: `#/components/schemas/${name}` } : { type: 'string' };
    const assumed = contract.samples.some((candidate) => candidate.status === status && candidate.basis === 'assumed');
    return [assumed ? '2XX' : String(status), {
      description: assumed ? 'Success. No response was recorded.' : REASONS[status] ?? `Status ${status}`,
      ...(sample ? { content: { [type]: { schema, ...(sample.responseIsJson ? { example: redact(sample.responseBody!) } : {}) } } } : {}),
    }];
  }));
}

function securityScheme({ suite: { auth } }: Plan): Node | undefined {
  if (auth.kind === 'none') return undefined;
  if (auth.headerName === 'authorization' && /^(bearer|basic) $/i.test(auth.prefix)) return { type: 'http', scheme: auth.prefix.trim().toLowerCase() };
  return { type: 'apiKey', in: auth.kind === 'cookie' ? 'cookie' : 'header', name: auth.kind === 'cookie' ? 'session' : auth.headerName };
}

function usedSchemas(paths: Node, schemas: Record<string, JsonSchema>): Node {
  const names = new Set([...JSON.stringify(paths).matchAll(/#\/components\/schemas\/([\w$]+)/g)].map((match) => match[1]));
  return Object.fromEntries(Object.entries(schemas).filter(([name]) => names.has(name)));
}

/** An OpenAPI 3.1 description of what was recorded, with secrets left out of the examples. */
export function openApiSpec(session: RecordingSession, excluded?: ReadonlySet<string>): Node {
  const plan = buildPlan(session, DEFAULT_PLAN, excluded);
  const scheme = securityScheme(plan);
  const paths: Record<string, Node> = {};
  const operationIds = new Set<string>();
  for (const contract of plan.contracts) {
    const { path, params } = namedPath(contract);
    const method = contract.method.toLowerCase();
    // GraphQL operations share one path and method; OpenAPI can hold only the first.
    if (paths[path]?.[method]) continue;
    const operationId = uniqueName(camel(`${method} ${contract.path.replace(/^\/(api\/)?(v\d+\/)?/, '').replace(/\{id\}/g, 'by id')}`), operationIds);
    operationIds.add(operationId);
    const body = requestBody(contract);
    const signedIn = contract.samples.some(({ hasAuth, status }) => hasAuth && status < 400);
    paths[path] = {
      ...paths[path],
      [method]: {
        operationId, summary: contract.label, tags: [resourceOf(contract.path)],
        parameters: parameters(contract, params),
        ...(body && !/^(get|head)$/.test(method) ? { requestBody: body } : {}),
        responses: responses(contract, plan),
        ...(scheme && signedIn ? { security: [{ auth: [] }] } : {}),
        ...(plan.suite.bases[contract.base] !== Object.values(plan.suite.bases)[0] ? { servers: [{ url: plan.suite.bases[contract.base] }] } : {}),
      },
    };
  }
  return {
    openapi: '3.1.0',
    info: { title: session.name || 'Recorded API', version: '1.0.0', description: 'Inferred from recorded traffic by XHRScribe. It describes what was seen, not everything the API can do.' },
    servers: Object.values(plan.suite.bases).slice(0, 1).map((url) => ({ url })),
    paths,
    components: { schemas: usedSchemas(paths, plan.allSchemas), ...(scheme ? { securitySchemes: { auth: scheme } } : {}) },
  } satisfies Record<string, Json | unknown>;
}
