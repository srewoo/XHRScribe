import { Json } from '../types';
import { Part, parts } from '../placeholders';

/** How one language writes values. */
export interface Syntax {
  text: (value: string) => string;
  /** A string that mixes text with variables. */
  mixed: (items: Part[]) => string;
  reference: (item: Exclude<Part, { text: string }>) => string;
  key: (name: string) => string;
  constants: { true: string; false: string; null: string };
  object?: (entries: string[], multiline: boolean, pad: string) => string;
}

const WIDTH = 96;

export function stringOf(value: string, syntax: Syntax): string {
  const items = parts(value);
  if (items.length === 1 && !('text' in items[0])) return syntax.reference(items[0]);
  return items.some((item) => !('text' in item)) ? syntax.mixed(items) : syntax.text(value);
}

/** Writes a value on one line when it fits, and one entry per line when it doesn't. */
export function literal(value: Json, syntax: Syntax, indent = 0): string {
  if (value === null) return syntax.constants.null;
  if (typeof value === 'boolean') return syntax.constants[value ? 'true' : 'false'];
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return stringOf(value, syntax);

  const isList = Array.isArray(value);
  const inner = ' '.repeat(indent + 2);
  const entries = isList
    ? value.map((item) => literal(item, syntax, indent + 2))
    : Object.entries(value).map(([key, item]) => `${syntax.key(key)}: ${literal(item, syntax, indent + 2)}`);
  const [open, close] = isList ? ['[', ']'] : ['{', '}'];
  if (entries.length === 0) return open + close;
  const line = entries.join(', ');
  if (!line.includes('\n') && line.length + indent < WIDTH) return isList ? `[${line}]` : `{ ${line} }`;
  return `${open}\n${entries.map((entry) => `${inner}${entry},`).join('\n')}\n${' '.repeat(indent)}${close}`;
}

export const indentLines = (text: string, by: number): string =>
  text.split('\n').map((line) => (line ? ' '.repeat(by) + line : line)).join('\n');

/** Text from traffic goes into comments, so it must not be able to end one. */
export const comment = (text: string): string => text.replace(/[\r\n\u2028\u2029]+/g, ' ').replace(/\*\//g, '* /').trim();
