import { NetworkRequest, RecordingSession } from '@/types';
import { getEndpointSignature } from '../EndpointGrouper';
import { graphqlOperation } from './graphql';
import { headerRecord, parseJsonBody, requestBodyOf } from './httpBody';
import { templatesFor } from './pathTemplates';
import { constant } from './names';
import { EndpointContract, Sample } from './types';

/** Only marks an assumed success. Tests accept any 2xx for it. */
const ASSUMED_STATUS = 200;
const CREDENTIAL_HEADER = /^(authorization|cookie|(x-)?([a-z0-9]+-)*(api-?key|auth-?(token|key)|access-?token|session-?(id|token)))$/;

/** Why a request can't become a test, or nothing when it can. */
function skipReason(request: NetworkRequest, headers: Record<string, string>): string | undefined {
  if (request.type === 'WebSocket') return 'WebSocket traffic';
  if (request.type === 'gRPC') return 'gRPC traffic';
  if (headers['content-type']?.includes('event-stream')) return 'streaming responses';
  if (/^(OPTIONS|HEAD|CONNECT|TRACE)$/.test(request.method)) return 'preflight requests';
  if (!request.status && request.metadata?.basis !== 'assumed') return 'requests that never got a response';
  if (request.status === 304) return 'cached (304) responses';
  const status = request.status ?? 0;
  if (status >= 300 && status < 400) return 'redirects';
  if (status >= 500) return 'server errors (5xx), which are not behaviour to lock in';
  if (request.status === 429) return 'rate-limited (429) responses';
  return undefined;
}

export const isCredentialHeader = (name: string): boolean => CREDENTIAL_HEADER.test(name);

function toSample(request: NetworkRequest, index: number, url: URL): Sample {
  const requestHeaders = headerRecord(request.requestHeaders);
  const responseHeaders = headerRecord(request.responseHeaders);
  const type = responseHeaders['content-type'] ?? '';
  const json = parseJsonBody(request.responseBody);
  const responseIsJson = json !== undefined && (type.includes('json') || !type || typeof json === 'object');
  const text = typeof request.responseBody === 'string' && request.responseBody ? request.responseBody : undefined;
  const { basis, responseSchema } = (request.metadata ?? {}) as { basis?: Sample['basis']; responseSchema?: Sample['schema'] };
  return {
    index,
    ...(basis ? { basis } : {}),
    ...(responseSchema ? { schema: responseSchema } : {}),
    status: request.status || ASSUMED_STATUS,
    url,
    requestHeaders,
    responseHeaders,
    requestBody: requestBodyOf(request, requestHeaders),
    responseBody: responseIsJson ? json : text,
    responseIsJson,
    duration: request.duration ?? 0,
    hasAuth: Object.entries(requestHeaders).some(([name, value]) => isCredentialHeader(name) && value !== ''),
  };
}

/** The main host is API_BASE_URL (Vite reserves BASE_URL); others get a name of their own. */
function baseNames(origins: string[]): Map<string, string> {
  const names = new Map<string, string>();
  origins.forEach((origin) => {
    if (names.has(origin)) return;
    names.set(origin, names.size === 0 ? 'API_BASE_URL' : `${constant(new URL(origin).host)}_URL`);
  });
  return names;
}

export interface Contracts {
  contracts: EndpointContract[];
  bases: Record<string, string>;
  notes: string[];
}

/** Groups a recording into endpoints, keeping every usable sample of each. */
export function buildContracts(session: RecordingSession, excluded: ReadonlySet<string> = new Set()): Contracts {
  const templates = templatesFor(session.requests);
  const skipped = new Map<string, number>();
  const usable: Array<{ request: NetworkRequest; sample: Sample; signature: string }> = [];

  session.requests.forEach((request, index) => {
    const signature = getEndpointSignature(request, templates);
    if (excluded.has(signature)) return;
    let reason = skipReason(request, headerRecord(request.responseHeaders));
    let url: URL | undefined;
    try { url = new URL(request.url); } catch { reason = 'unreadable URLs'; }
    if (reason || !url) skipped.set(reason!, (skipped.get(reason!) ?? 0) + 1);
    else usable.push({ request, sample: toSample(request, index, url), signature });
  });

  const names = baseNames(mostUsedFirst(usable.map(({ sample }) => sample.url.origin)));
  const contracts = new Map<string, EndpointContract>();
  for (const { request, sample, signature } of usable) {
    const key = `${sample.url.origin} ${signature}`;
    const known = contracts.get(key);
    if (known) { known.samples.push(sample); continue; }
    const path = templates.normalize(sample.url.pathname) || '/';
    const operation = graphqlOperation(sample.requestBody?.value, sample.url.pathname);
    contracts.set(key, {
      signature,
      method: request.method,
      path,
      base: names.get(sample.url.origin)!,
      label: operation ? `${operation.type} ${operation.name}` : `${request.method} ${path}`,
      params: path.split('/').flatMap((part, i) => (part === '{id}' ? [i] : [])),
      ...(operation ? { graphql: operation.type } : {}),
      samples: [sample],
    });
  }
  const found = [...contracts.values()];
  found.forEach(preferReal);
  return {
    contracts: found,
    bases: Object.fromEntries([...names].map(([origin, name]) => [name, origin])),
    notes: [...[...skipped].map(([reason, count]) => `Skipped ${count} recorded ${count === 1 ? 'request' : 'requests'}: ${reason}.`), ...basisNotes(found)],
  };
}

/** A real answer beats an assumed one. */
function preferReal(contract: EndpointContract): void {
  if (contract.samples.some(({ basis, status }) => basis !== 'assumed' && status < 400)) contract.samples = contract.samples.filter(({ basis }) => basis !== 'assumed');
}

function basisNotes(contracts: EndpointContract[]): string[] {
  const count = (wanted: Sample['basis']) => contracts.filter(({ samples }) => samples.some(({ basis }) => basis === wanted)).length;
  const endpoints = (n: number) => `${n} ${n === 1 ? 'endpoint' : 'endpoints'}`;
  const [assumed, documented] = [count('assumed'), count('documented')];
  return [
    ...(assumed > 0 ? [`${endpoints(assumed)} came without a response, so the tests only check for a success status. Record the API to check more.`] : []),
    ...(documented > 0 ? [`${endpoints(documented)} came from an API description, so the tests check the documented status and structure, not recorded values.`] : []),
  ];
}

function mostUsedFirst(origins: string[]): string[] {
  const counts = new Map<string, number>();
  origins.forEach((origin) => counts.set(origin, (counts.get(origin) ?? 0) + 1));
  return [...counts].sort((a, b) => b[1] - a[1]).map(([origin]) => origin);
}
