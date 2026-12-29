import { NetworkRequest, RecordingSession } from '@/types';
import { Json, RequestBody } from './types';

/** Added by the browser or a proxy; replaying them breaks requests or pins noise. */
const TRANSPORT_HEADERS = new Set([
  'accept-encoding', 'accept-language', 'age', 'authorization', 'baggage', 'cache-control', 'connection', 'content-length',
  'content-type', 'cookie', 'dnt', 'host', 'if-modified-since', 'if-none-match', 'keep-alive', 'newrelic', 'origin', 'pragma',
  'priority', 'referer', 'sentry-trace', 'te', 'traceparent', 'tracestate', 'transfer-encoding', 'upgrade-insecure-requests',
  'user-agent', 'x-amzn-trace-id', 'x-correlation-id', 'x-request-id',
]);

export const isMasked = (value: unknown): boolean => typeof value === 'string' && value.includes('***');

/** Captured bodies are strings; imported ones may already be objects. */
export function parseJsonBody(body: unknown): Json | undefined {
  if (body === undefined || body === null || body === '') return undefined;
  if (typeof body !== 'string') return body as Json;
  try { return JSON.parse(body) as Json; } catch { return undefined; }
}

/** Imports keep headers as HAR name/value (or Postman key/value) lists. */
export function headerRecord(headers: unknown): Record<string, string> {
  const pairs: Array<[string, unknown]> = Array.isArray(headers)
    ? headers.map((h: { name?: string; key?: string; value?: unknown }) => [h.name ?? h.key ?? '', h.value])
    : Object.entries((headers ?? {}) as Record<string, unknown>);
  return Object.fromEntries(pairs.filter(([name]) => name && !name.startsWith(':')).map(([name, value]) => [name.toLowerCase(), String(value ?? '')]));
}

/** The headers an API client would have to send itself. */
export function clientHeaders(headers: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(headers).filter(([name, value]) =>
    !TRANSPORT_HEADERS.has(name) && !/^(sec-|x-b3-|x-datadog-|x-forwarded-|cf-)/.test(name) && !(name === 'accept' && value.includes('*/*'))));
}

/** A repeated key becomes a list: `tag=a&tag=b`. */
function formFields(pairs: Iterable<[string, string]>): Json {
  const fields = new Map<string, string[]>();
  for (const [key, value] of pairs) fields.set(key, [...(fields.get(key) ?? []), value]);
  return Object.fromEntries([...fields].map(([key, values]) => [key, values.length === 1 ? values[0] : values]));
}

/** The reverse: one pair for every value a form sends. */
export const formPairs = (value: Json): Array<[string, string]> =>
  Object.entries(value as Record<string, Json>).flatMap(([key, item]) => [item].flat().map((one): [string, string] => [key, String(one)]));

/** Postman stores forms as `[{ key, value }]`. */
const isPairList = (body: unknown): body is Array<{ key: string; value?: unknown }> =>
  Array.isArray(body) && body.length > 0 && body.every((item) => item && typeof item === 'object' && 'key' in item);

export function requestBodyOf(request: NetworkRequest, headers: Record<string, string>): RequestBody | undefined {
  const { requestBody: raw } = request;
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (isPairList(raw)) return { kind: 'form', value: formFields(raw.map(({ key, value }) => [key, String(value ?? '')])) };
  const type = headers['content-type'] ?? '';
  if (type.includes('x-www-form-urlencoded') && typeof raw === 'string') return { kind: 'form', value: formFields(new URLSearchParams(raw)) };
  const json = parseJsonBody(raw);
  return json !== undefined ? { kind: 'json', value: json } : { kind: 'text', value: String(raw) };
}

/**
 * A copy with JSON bodies parsed and headers as records. The inference services
 * read objects; without this they see each captured body as one long string.
 */
export function normalizeSession(session: RecordingSession): RecordingSession {
  return {
    ...session,
    requests: session.requests.map((request) => ({
      ...request,
      requestHeaders: headerRecord(request.requestHeaders),
      responseHeaders: headerRecord(request.responseHeaders),
      requestBody: parseJsonBody(request.requestBody) ?? request.requestBody,
      responseBody: parseJsonBody(request.responseBody) ?? request.responseBody,
    })),
  };
}
