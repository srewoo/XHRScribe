import { Assertion, Json, StatusRule } from '../types';
import { pathKeys } from '../placeholders';
import { Syntax, literal } from './literal';

const escapeTemplate = (text: string): string => text.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${').replace(/\r/g, '\\r');

/** Single quotes, or a template literal for text that spans lines. */
export function quote(text: string): string {
  if (text.includes('\n')) return `\`${escapeTemplate(text)}\``;
  if (text.includes("'") && !text.includes('"')) return JSON.stringify(text);
  return `'${JSON.stringify(text).slice(1, -1).replace(/\\"/g, '"').replace(/'/g, "\\'").replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')}'`;
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

export const JS: Syntax = {
  text: quote,
  mixed: (items) => `\`${items.map((item) => ('text' in item ? escapeTemplate(item.text) : `\${${JS.reference(item)}}`)).join('')}\``,
  reference: (item) => ('variable' in item ? item.variable : 'env' in item ? item.env : 'unique'),
  key: (name) => (IDENTIFIER.test(name) ? name : quote(name)),
  constants: { true: 'true', false: 'false', null: 'null' },
};

export const js = (value: Json, indent = 0): string => literal(value, JS, indent);

/** `res.body?.data?.[0]?.id`, which is undefined rather than a crash when part is missing. */
export const access = (root: string, path: string): string =>
  pathKeys(path).reduce<string>((expression, key) => {
    if (typeof key === 'number') return `${expression}?.[${key}]`;
    return IDENTIFIER.test(key) ? `${expression}?.${key}` : `${expression}?.[${quote(key)}]`;
  }, root);

export const statusArgument = (rules: StatusRule[]): string => (rules.length === 1 ? js(rules[0]) : js(rules));

export type AssertStyle = 'jest' | 'chai' | 'node' | 'plain';

/** One check in the framework's own words. */
export function assertion({ path, op, value = null }: Assertion, response: string, style: AssertStyle, indent: number): string {
  const actual = access(`${response}.body`, path);
  const expected = js(value, indent);
  const scalar = value === null || typeof value !== 'object';
  switch (`${style}:${op}`) {
    case 'jest:equals': return `expect(${actual}).${scalar ? 'toBe' : 'toEqual'}(${expected});`;
    case 'jest:absent': return `expect(${actual} ?? null).toBeNull();`;
    case 'jest:notEmpty': return `expect(${actual}?.length).toBeGreaterThan(0);`;
    case 'jest:maxItems': return `expect(${actual}?.length).toBeLessThanOrEqual(${expected});`;
    case 'chai:equals': return `expect(${actual}).to.${scalar ? '' : 'deep.'}equal(${expected});`;
    case 'chai:absent': return `expect(${actual} ?? null).to.equal(null);`;
    case 'chai:notEmpty': return `expect(${actual}?.length).to.be.above(0);`;
    case 'chai:maxItems': return `expect(${actual}?.length).to.be.at.most(${expected});`;
    case 'node:equals': return `assert.${scalar ? 'strictEqual' : 'deepStrictEqual'}(${actual}, ${expected});`;
    case 'node:absent': return `assert.strictEqual(${actual} ?? null, null);`;
    case 'node:notEmpty': return `assert.ok(${actual}?.length > 0, ${quote(`${path || 'body'} should not be empty`)});`;
    case 'node:maxItems': return `assert.ok(${actual}?.length <= ${expected}, ${quote(`${path || 'body'} should hold at most ${String(value)} items`)});`;
    case 'plain:equals': return `expectEqual(${actual}, ${expected}, ${quote(path || 'body')});`;
    case 'plain:absent': return `expectEqual(${actual} ?? null, null, ${quote(path)});`;
    case 'plain:notEmpty': return `expectEqual(${actual}?.length > 0, true, ${quote(`${path || 'body'} has content`)});`;
    default: return `expectEqual(${actual}?.length <= ${expected}, true, ${quote(`${path || 'body'} holds at most ${String(value)} items`)});`;
  }
}
