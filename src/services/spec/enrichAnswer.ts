import { NOT_A_SERVER_ERROR, Variation, isSettable } from './exploratory';
import { isTemplated, valueAt } from './placeholders';
import { CaseCategory, EndpointContract, Json, StatusRule } from './types';

const CATEGORIES: ReadonlySet<string> = new Set(['validation', 'edge', 'security']);
const MAX_TITLE = 100;
const MAX_VALUE_CHARS = 1000;

export interface FieldRule { path: string; minimum?: number; minLength?: number; format?: 'email' }

export interface Answer {
  variations: Variation[];
  rules: FieldRule[];
  /** Suggestions that didn't fit this endpoint. */
  dropped: number;
}

type Fields = Record<string, unknown>;
const isObject = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);
const list = (value: unknown): Fields[] => (Array.isArray(value) ? value.filter(isObject) : []);

/** Reads the JSON object in an answer, with or without a code fence around it. */
export function parseAnswer(text: string): Fields {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('The answer holds no JSON object.');
  const parsed: unknown = JSON.parse(text.slice(start, end + 1));
  if (!isObject(parsed)) throw new Error('The answer is not a JSON object.');
  if (parsed.cases !== undefined && !Array.isArray(parsed.cases)) throw new Error('"cases" must be a list.');
  return parsed;
}

function statusOf(value: unknown, category: CaseCategory): StatusRule[] | undefined {
  // Whether odd input is refused or accepted is the API's choice. Crashing isn't.
  if (category === 'security' || category === 'edge') return NOT_A_SERVER_ERROR;
  if (value === '2xx' || value === '4xx') return [value];
  const status = Number(value);
  return Number.isInteger(status) && status >= 200 && status < 500 ? [status] : undefined;
}

const isScalar = (value: unknown): value is Json => value === null || ['string', 'number', 'boolean'].includes(typeof value);

/** Input no field like the recorded one should take: another type, nothing at all, or below zero. */
function breaksField(recorded: Json | undefined, value: Json): boolean {
  if (recorded === undefined || recorded === null || value === null) return false;
  if (typeof value !== typeof recorded) return true;
  if (typeof value === 'string') return value.trim() === '' && recorded !== '';
  return typeof value === 'number' && typeof recorded === 'number' && value < 0 && recorded >= 0;
}

const shown = (value: Json | string): string => {
  const text = JSON.stringify(value);
  return text.length > 30 ? 'a long value' : text;
};

/** Says exactly what is sent when all the case checks is that the API copes. */
const plainTitle = ({ set, remove, query }: { set: Record<string, Json>; remove: string[]; query: Record<string, string> }): string => {
  const changes = [...Object.entries({ ...set, ...query }).map(([path, value]) => `${path} = ${shown(value)}`), ...remove.map((path) => `no ${path}`)];
  return `handles ${changes.join(' and ')} without a server error`;
};

function toVariation(item: Fields, contract: EndpointContract): Variation | undefined {
  const { title } = item;
  const category = String(item.category);
  if (typeof title !== 'string' || title.trim().length < 4 || title.length > MAX_TITLE || !CATEGORIES.has(category)) return undefined;
  const status = statusOf(item.status, category as CaseCategory);
  const changes = list(item.changes);
  if (!status || changes.length === 0) return undefined;

  const success = contract.samples.find((sample) => sample.status < 300);
  const body = success?.requestBody?.value;
  const recorded = success?.url.searchParams ?? new URLSearchParams();
  let clear = true;
  const variation = { set: {} as Record<string, Json>, remove: [] as string[], query: {} as Record<string, string> };
  for (const { in: place, action, path, value } of changes) {
    if (typeof path !== 'string' || !path) return undefined;
    if (place === 'query') {
      // Unknown parameters are ignored by most APIs, so a case about one tests nothing.
      if (action === 'remove' || !isScalar(value) || isTemplated(value) || !recorded.has(path) || recorded.get(path) === String(value ?? '')) return undefined;
      variation.query[path] = String(value ?? '');
      clear &&= /^-?\d+$/.test(recorded.get(path)!) && !/^\d+$/.test(variation.query[path]);
    } else if (body === undefined || typeof body !== 'object' || contract.method === 'GET') return undefined;
    else if (action === 'remove') {
      if (valueAt(body, path) === undefined) return undefined;
      variation.remove.push(path);
      clear = false;
    } else {
      if (!isScalar(value) || isTemplated(value) || JSON.stringify(value).length > MAX_VALUE_CHARS || !isSettable(body, path) || valueAt(body, path) === value) return undefined;
      variation.set[path] = value;
      clear &&= breaksField(valueAt(body, path), value);
    }
  }
  // The model can't know that this API refuses a merely unusual value.
  const copes = status === NOT_A_SERVER_ERROR || !clear;
  return {
    title: copes ? plainTitle(variation) : title.trim().replace(/\.$/, ''),
    category: category as CaseCategory,
    status: copes ? NOT_A_SERVER_ERROR : status,
    source: 'model',
    ...(Object.keys(variation.set).length > 0 ? { set: variation.set } : {}),
    ...(variation.remove.length > 0 ? { remove: variation.remove } : {}),
    ...(Object.keys(variation.query).length > 0 ? { query: variation.query } : {}),
  };
}

function toRule({ path, minimum, minLength, format }: Fields): FieldRule | undefined {
  if (typeof path !== 'string' || !path) return undefined;
  const rule: FieldRule = {
    path,
    ...(minimum === 0 || minimum === 1 ? { minimum } : {}),
    ...(typeof minLength === 'number' && minLength >= 1 ? { minLength: 1 } : {}),
    ...(format === 'email' ? { format } : {}),
  };
  return Object.keys(rule).length > 1 ? rule : undefined;
}

/** Keeps the suggestions that make sense for this endpoint. The model is not trusted further than that. */
export function readAnswer(text: string, contract: EndpointContract): Answer {
  const answer = parseAnswer(text);
  const cases = list(answer.cases);
  const seen = new Set<string>();
  const variations = cases.flatMap((item) => {
    const variation = toVariation(item, contract);
    const key = variation && JSON.stringify([variation.set, variation.remove, variation.query]);
    if (!variation || seen.has(key!)) return [];
    seen.add(key!);
    return [variation];
  });
  return { variations, rules: list(answer.rules).flatMap((item) => toRule(item) ?? []), dropped: cases.length - variations.length };
}
