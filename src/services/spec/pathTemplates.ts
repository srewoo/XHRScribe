import { NetworkRequest } from '@/types';
import { parseJsonBody } from './httpBody';
import { Json } from './types';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID_KEY = /(^|[a-z_-])(id|uuid|guid|slug|username|handle|sku|key|code|number|login|name)$/i;
const VERSION = /^v\d+(\.\d+)*$/i;
const MIN_MIXED_LENGTH = 6;
const MAX_NODES = 5000;

/** True for values that identify one record: numbers, UUIDs, hashes, `cus_9f3k2L`. */
export function isIdLike(value: string): boolean {
  if (/^\d+$/.test(value) || UUID.test(value)) return true;
  if (/^[0-9a-f]{16,}$/i.test(value) || value.includes('***')) return true;
  if (VERSION.test(value) || !/^[A-Za-z0-9_-]+$/.test(value) || value.length < MIN_MIXED_LENGTH) return false;
  const digits = value.replace(/\D/g, '').length;
  return digits >= 2 && /[A-Za-z]/.test(value);
}

const decode = (segment: string): string => {
  try { return decodeURIComponent(segment); } catch { return segment; }
};

/** Every value stored under a key that names a record, such as `id` or `slug`. */
function identifiersIn(body: Json | undefined, found: Set<string>): void {
  let budget = MAX_NODES;
  const visit = (value: Json, key: string): void => {
    budget -= 1;
    if (budget < 0 || value === null) return;
    if (Array.isArray(value)) value.forEach((item) => visit(item, ''));
    else if (typeof value === 'object') Object.entries(value).forEach(([k, item]) => visit(item, k));
    else if (ID_KEY.test(key) && typeof value !== 'boolean') found.add(String(value));
  };
  if (body !== undefined) visit(body, '');
}

/**
 * Turns concrete paths into templates. Beyond the id formats it knows, it learns
 * from the recording: in `/users/john-doe`, `john-doe` is a parameter when the
 * response of `/users` listed it as an identifier.
 */
export class PathTemplates {
  /** Collection template to the identifiers its responses listed. */
  private readonly listed = new Map<string, Set<string>>();

  constructor(requests: readonly NetworkRequest[] = []) {
    // Shorter paths first, so parents are known before their children.
    const parsed = requests.flatMap((request) => {
      try { return [{ request, segments: this.split(new URL(request.url).pathname) }]; } catch { return []; }
    }).sort((a, b) => a.segments.length - b.segments.length);
    for (const { request, segments } of parsed) {
      const template = this.fromSegments(segments);
      const identifiers = this.listed.get(template) ?? new Set<string>();
      identifiersIn(parseJsonBody(request.responseBody), identifiers);
      this.listed.set(template, identifiers);
    }
  }

  private split(pathname: string): string[] {
    return pathname.split('/').filter(Boolean).map(decode);
  }

  private fromSegments(segments: string[]): string {
    return segments.reduce((parent, segment) => {
      const isParam = isIdLike(segment) || /^\{.+\}$/.test(segment) || this.listed.get(parent)?.has(segment);
      return `${parent}/${isParam ? '{id}' : segment}`;
    }, '');
  }

  normalize(pathname: string): string {
    return this.fromSegments(this.split(pathname));
  }
}

const cache = new WeakMap<readonly NetworkRequest[], { size: number; templates: PathTemplates }>();

/** Templates for one session, reused until requests are added or removed. */
export function templatesFor(requests: readonly NetworkRequest[]): PathTemplates {
  const known = cache.get(requests);
  if (known && known.size === requests.length) return known.templates;
  const templates = new PathTemplates(requests);
  cache.set(requests, { size: requests.length, templates });
  return templates;
}
