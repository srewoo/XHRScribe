import { Json, JsonSchema, SchemaType } from '@/services/spec/types';
import { Node, isNode, nodes } from './importTypes';

const MAX_DEPTH = 8;
const TYPES: Record<string, SchemaType> = { integer: 'number', number: 'number', string: 'string', boolean: 'boolean', object: 'object', array: 'array', null: 'null' };

export type Resolve = (value: unknown) => Node;

/** Follows local `$ref`s. Other files can't be read from here. */
export const resolver = (spec: Node): Resolve => (value) => {
  let current = value;
  for (let i = 0; i < 20 && isNode(current) && typeof current.$ref === 'string'; i += 1) {
    const { $ref } = current;
    if (!$ref.startsWith('#/')) throw new Error(`This spec refers to another file (${$ref}). Bundle it into one file and import that.`);
    current = $ref.slice(2).split('/').map((part) => decodeURIComponent(part).replace(/~1/g, '/').replace(/~0/g, '~'))
      .reduce<unknown>((at, key) => (isNode(at) ? at[key] : undefined), spec);
  }
  return isNode(current) ? current : {};
};

/** `allOf` joined into one object. */
function flatten(value: unknown, resolve: Resolve, depth: number): Node {
  const node = resolve(value);
  const all = nodes(node.allOf);
  if (all.length === 0 || depth > MAX_DEPTH) return node;
  const merged = [...all.map((part) => flatten(part, resolve, depth + 1)), { ...node, allOf: undefined }];
  return merged.reduce<Node>((sum, part) => ({
    ...sum, ...Object.fromEntries(Object.entries(part).filter(([, item]) => item !== undefined)),
    ...(sum.properties || part.properties ? { properties: { ...(sum.properties as Node), ...(part.properties as Node) } } : {}),
    required: [...((sum.required as string[]) ?? []), ...((part.required as string[]) ?? [])],
  }), {});
}

function typesOf(node: Node): SchemaType[] {
  const listed = [node.type].flat().flatMap((type) => (typeof type === 'string' && TYPES[type] ? [TYPES[type]] : []));
  if (listed.length === 0 && node.properties) listed.push('object');
  if (listed.length > 0 && node.nullable === true) listed.push('null');
  return [...new Set(listed)];
}

/** The part of a documented schema the generated checks understand. The rest is left unchecked. */
export function toSchema(value: unknown, resolve: Resolve, depth = 0): JsonSchema {
  const node = flatten(value, resolve, depth);
  const types = typesOf(node);
  if (depth > MAX_DEPTH || node.oneOf || node.anyOf || node.not || types.length === 0) return {};
  const format = node.format === 'uuid' || node.format === 'date-time' || node.format === 'email' ? node.format : undefined;
  // Fields only sent to the API never come back.
  const properties = Object.entries(isNode(node.properties) ? node.properties : {}).filter(([, item]) => resolve(item).writeOnly !== true);
  const names = new Set(properties.map(([key]) => key));
  return {
    type: types.length === 1 ? types[0] : types,
    ...(format ? { format } : {}),
    ...(typeof node.minimum === 'number' && !node.exclusiveMinimum ? { minimum: node.minimum } : {}),
    ...(typeof node.minLength === 'number' && node.minLength > 0 ? { minLength: 1 } : {}),
    ...(types.includes('object') && properties.length > 0 ? {
      properties: Object.fromEntries(properties.map(([key, item]) => [key, toSchema(item, resolve, depth + 1)])),
      required: ((node.required as string[] | undefined) ?? []).filter((key, i, all) => names.has(key) && all.indexOf(key) === i),
    } : {}),
    ...(types.includes('object') && properties.length === 0 && isNode(node.additionalProperties) ? { additionalProperties: toSchema(node.additionalProperties, resolve, depth + 1) } : {}),
    ...(types.includes('array') && node.items ? { items: toSchema(node.items, resolve, depth + 1) } : {}),
  };
}

const STRINGS: Record<string, string> = {
  uuid: '3fa85f64-5717-4562-b3fc-2c963f66afa6', 'date-time': '2025-01-15T09:30:00Z', date: '2025-01-15', email: 'user@example.com', uri: 'https://example.com', url: 'https://example.com',
};

function text(node: Node): string {
  const known = STRINGS[String(node.format)];
  if (known) return known;
  const length = Math.max(Number(node.minLength) || 0, 0);
  const sample = 'example'.padEnd(length, 'x');
  return typeof node.maxLength === 'number' ? sample.slice(0, node.maxLength) : sample;
}

function amount(node: Node): number {
  const step = typeof node.multipleOf === 'number' ? node.multipleOf : 1;
  const low = typeof node.minimum === 'number' ? node.minimum : typeof node.exclusiveMinimum === 'number' ? node.exclusiveMinimum + step : undefined;
  const high = typeof node.maximum === 'number' ? node.maximum : undefined;
  if (low !== undefined) return node.exclusiveMinimum === true ? low + step : Math.ceil(low / step) * step;
  return high !== undefined && high < step ? high : step;
}

/** A valid value: the documented example, or the simplest one the schema allows. */
export function sampleOf(value: unknown, resolve: Resolve, skip: 'readOnly' | 'writeOnly', depth = 0): Json {
  const node = flatten(value, resolve, depth);
  const examples = Array.isArray(node.examples) ? node.examples : [];
  const given = [node.example, node.const, examples[0], node.default, Array.isArray(node.enum) ? node.enum[0] : undefined].find((item) => item !== undefined);
  if (given !== undefined) return given as Json;
  const variant = nodes(node.oneOf)[0] ?? nodes(node.anyOf)[0];
  if (depth > MAX_DEPTH) return null;
  if (variant) return sampleOf(variant, resolve, skip, depth + 1);
  switch (typesOf(node)[0]) {
    case 'object': {
      const required = new Set((node.required as string[] | undefined) ?? []);
      return Object.fromEntries(Object.entries(isNode(node.properties) ? node.properties : {})
        .filter(([key, item]) => { const child = resolve(item); return child[skip] !== true && (required.has(key) || child.example !== undefined || (skip === 'writeOnly' && key === 'id')); })
        .map(([key, item]) => [key, sampleOf(item, resolve, skip, depth + 1)]));
    }
    case 'array': return node.items ? [sampleOf(node.items, resolve, skip, depth + 1)] : [];
    case 'number': return amount(node);
    case 'boolean': return true;
    case 'string': return text(node);
    default: return null;
  }
}
