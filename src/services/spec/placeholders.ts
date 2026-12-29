import { Json } from './types';

export type Part = { text: string } | { variable: string } | { env: string } | { unique: true };

const PLACEHOLDER = /\{\{([^{}]+)\}\}/g;

export const variable = (name: string): string => `{{${name}}}`;
export const envValue = (name: string): string => `{{env:${name}}}`;
export const UNIQUE = '{{unique}}';

/** Splits `/users/{{userId}}/posts` into text and references, for renderers. */
export function parts(template: string): Part[] {
  const found: Part[] = [];
  let last = 0;
  for (const match of template.matchAll(PLACEHOLDER)) {
    if (match.index > last) found.push({ text: template.slice(last, match.index) });
    const name = match[1];
    if (name === 'unique') found.push({ unique: true });
    else found.push(name.startsWith('env:') ? { env: name.slice(4) } : { variable: name });
    last = match.index + match[0].length;
  }
  if (last < template.length) found.push({ text: template.slice(last) });
  return found;
}

/**
 * Traffic can hold text that looks like a placeholder, such as a stored
 * Handlebars template. Breaking the braces keeps it from being read as one.
 */
export const isTemplated = (value: Json): boolean => JSON.stringify(value).includes('{{');

/** Rebuilds a value, replacing leaves for which `replace` returns something. */
export function mapLeaves(value: Json, replace: (leaf: Json, key: string, path: string) => Json, key = '', path = ''): Json {
  if (Array.isArray(value)) return value.map((item, i) => mapLeaves(item, replace, key, `${path}[${i}]`));
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, item]) => [k, mapLeaves(item, replace, k, path ? `${path}.${k}` : k)]));
  }
  return replace(value, key, path);
}

const SEGMENT = /[^.[\]]+|\[(\d+)\]/g;

export const pathKeys = (path: string): Array<string | number> =>
  [...path.matchAll(SEGMENT)].map((m) => (m[1] === undefined ? m[0] : Number(m[1])));

export function valueAt(value: Json | undefined, path: string): Json | undefined {
  return pathKeys(path).reduce<Json | undefined>((current, key) => {
    if (current === null || current === undefined || typeof current !== 'object') return undefined;
    return (current as Record<string | number, Json>)[key];
  }, value);
}

/** Every leaf with its path. Keys holding dots or brackets are skipped: a path can't name them. */
export function leaves(value: Json | undefined, limit = 2000): Array<{ path: string; key: string; value: Json }> {
  const found: Array<{ path: string; key: string; value: Json }> = [];
  const visit = (item: Json, path: string, key: string): void => {
    if (found.length >= limit) return;
    if (Array.isArray(item)) item.forEach((child, i) => visit(child, `${path}[${i}]`, key));
    else if (item !== null && typeof item === 'object') {
      Object.entries(item).forEach(([k, child]) => {
        if (/^[A-Za-z_$][\w$-]*$/.test(k)) visit(child, path ? `${path}.${k}` : k, k);
      });
    } else found.push({ path, key, value: item });
  };
  if (value !== undefined) visit(value, '', '');
  return found;
}
