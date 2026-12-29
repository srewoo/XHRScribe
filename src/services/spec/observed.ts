import { isMasked } from './httpBody';
import { leaves, pathKeys, valueAt } from './placeholders';
import { paramKey } from './steps';
import { Assertion, EndpointContract, Json, Sample } from './types';

const LIMIT_KEY = /^(limit|per_?page|page_?size|size|take|count|first|top)$/i;
const ERROR_CODE_KEY = /^(code|type|error|error_?code|reason)$/i;
/** `not_found`, `VALIDATION_FAILED`: written for programs, so safe to pin. */
const MACHINE_CODE = /^[A-Za-z][A-Za-z0-9]*([_.-][A-Za-z0-9]+)*$/;
const MAX_ECHOES = 8;

const same = (a: Json | undefined, b: Json | undefined): boolean => JSON.stringify(a) === JSON.stringify(b);
export const lastKey = (path: string): string => String(pathKeys(path).filter((k) => typeof k === 'string').pop() ?? '');

/** Scalars, and whole arrays of scalars, by field name. */
function fields(value: Json | undefined): Array<{ path: string; value: Json }> {
  const found = new Map<string, Json>();
  for (const leaf of leaves(value)) {
    const array = leaf.path.match(/^(.*[^\]])\[\d+\]$/)?.[1];
    if (array === undefined) found.set(leaf.path, leaf.value);
    else if (!/\[\d+\]/.test(array)) found.set(array, valueAt(value, array)!);
  }
  return [...found].map(([path, item]) => ({ path, value: item }));
}

/** Checks that what was sent comes back, where the recording showed it does. */
function echoes(sent: Json | undefined, filled: Json | undefined, response: Json): Assertion[] {
  const returned = fields(response).filter(({ path }) => !path.includes('['));
  return fields(sent).flatMap(({ path, value }) => {
    if (isMasked(value)) return [];
    const match = returned.filter((field) => lastKey(field.path) === lastKey(path) && same(field.value, value));
    const expected = valueAt(filled, path);
    return match.length === 1 && expected !== undefined ? [{ path: match[0].path, op: 'equals' as const, value: expected }] : [];
  }).slice(0, MAX_ECHOES);
}

/** Page sizes: the response reports the limit it was given and stays within it. */
function queryChecks(sample: Sample, response: Json): Assertion[] {
  const returned = fields(response).filter(({ path }) => !path.includes('['));
  const lists = arraysOf(response);
  return [...sample.url.searchParams].flatMap(([key, text]) => {
    const value = Number(text);
    if (text.trim() === '' || !Number.isInteger(value)) return [];
    const echoed = returned.filter((field) => lastKey(field.path).toLowerCase() === key.toLowerCase() && field.value === value);
    const checks: Assertion[] = echoed.length === 1 ? [{ path: echoed[0].path, op: 'equals', value }] : [];
    if (LIMIT_KEY.test(key) && lists.length === 1 && lists[0].size <= value) checks.push({ path: lists[0].path, op: 'maxItems', value });
    return checks;
  });
}

/** Arrays outside other arrays, with their sizes. */
export function arraysOf(value: Json, path = ''): Array<{ path: string; size: number }> {
  if (Array.isArray(value)) return [{ path, size: value.length }];
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).filter(([key]) => /^[\w$-]+$/.test(key)).flatMap(([key, item]) => arraysOf(item, path ? `${path}.${key}` : key));
}

/** The error code clients branch on. Its message is prose and may be reworded. */
function errorCode(sample: Sample, response: Json): Assertion[] {
  if (sample.status < 400) return [];
  const code = fields(response).find(({ path, value }) => !path.includes('[') && ERROR_CODE_KEY.test(lastKey(path)) && typeof value === 'string' && MACHINE_CODE.test(value));
  return code ? [{ path: code.path, op: 'equals', value: code.value }] : [];
}

export interface FilledRequest {
  body?: Json;
  /** Recorded value, as `bindingKey` writes it, to placeholder, for ids taken from earlier responses. */
  bindings: ReadonlyMap<string, string>;
}

/** Ids in the path that the response repeats: asking for A must not return B. */
function pathEchoes(contract: EndpointContract, sample: Sample, response: Json, filled: FilledRequest): Assertion[] {
  const segments = sample.url.pathname.split('/').map((part) => { try { return decodeURIComponent(part); } catch { return part; } });
  const last = contract.params[contract.params.length - 1];
  if (last === undefined || sample.status >= 300) return [];
  const id = segments[last];
  const field = fields(response).find(({ path, value }) => pathKeys(path).length <= 2 && !path.includes('[') && String(value) === id);
  if (!field) return [];
  // An id the user may override has no known type, so only saved ids are compared.
  const saved = filled.bindings.get(paramKey(contract, last, id));
  return saved ? [{ path: field.path, op: 'equals', value: saved }] : [];
}

/** Everything the recording proves about this response beyond its shape. */
export function observedAssertions(contract: EndpointContract, sample: Sample, filled: FilledRequest): Assertion[] {
  const { responseBody: response } = sample;
  // Example values in an API description are not promises.
  if (response === undefined || sample.basis) return [];
  if (!sample.responseIsJson) return [{ path: '', op: 'notEmpty' }];
  const checks = [
    ...(contract.graphql && valueAt(response, 'errors') === undefined ? [{ path: 'errors', op: 'absent' as const }] : []),
    ...pathEchoes(contract, sample, response, filled),
    ...(sample.status < 300 && !contract.graphql ? echoes(sample.requestBody?.value, filled.body, response) : []),
    ...queryChecks(sample, response),
    ...errorCode(sample, response),
  ];
  return checks.filter((check, i) => checks.findIndex((other) => other.path === check.path && other.op === check.op) === i);
}
