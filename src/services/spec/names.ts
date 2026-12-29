/** Names used in generated code. Every renderer's language accepts what these return. */

const words = (text: string): string[] => text.replace(/([a-z\d])([A-Z])/g, '$1 $2').split(/[^A-Za-z0-9]+/).filter(Boolean);

export const camel = (text: string): string => {
  const name = words(text).map((w, i) => (i === 0 ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1).toLowerCase())).join('');
  return /^\d/.test(name) || !name ? `v${name}` : name;
};

export const constant = (text: string): string => words(text).join('_').toUpperCase() || 'VALUE';

export const singular = (word: string): string =>
  word.replace(/ies$/i, 'y').replace(/(ss|sh|ch|x)es$/i, '$1').replace(/([^s])s$/i, '$1');

/** `/api/v1/products/{id}` is about `product`. */
export function resourceOf(path: string): string {
  const fixed = path.split('/').filter((part) => part && !part.startsWith('{') && !/^(api|v\d+)$/i.test(part));
  return singular(fixed[fixed.length - 1] ?? 'item');
}

export function uniqueName(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}${n}`)) n += 1;
  return `${base}${n}`;
}

/** What an id field points at: `project_id` is a `project`, plain `id` says nothing. */
export const pointsAt = (key: string): string =>
  singular(words(key).join('').toLowerCase().replace(/(id|uuid|key|code)$/, ''));

/**
 * How a recorded id is looked up. Small numbers repeat across resources, so
 * `/projects/1/tasks/1` holds two different ids; longer ones speak for themselves.
 */
export const isSmallNumber = (value: string): boolean => /^\d{1,9}$/.test(value);
export const bindingKey = (value: string, resource: string): string => (isSmallNumber(value) ? `${resource.toLowerCase()}#${value}` : value);
