import { Json, JsonSchema, SchemaType } from './types';
import { isIdLike } from './pathTemplates';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;
const EMAIL = /^[^@\s]+@[^@\s]+$/;
/** Shared with the renderers, so generated files apply the same rules. */
export const FORMAT_PATTERNS: Record<NonNullable<JsonSchema['format']>, RegExp> = { uuid: UUID, 'date-time': DATE_TIME, email: EMAIL };
const MAX_ITEMS = 50;
/** Objects keyed by id are maps; listing their keys would pin one day's data. */
const MIN_MAP_KEYS = 2;

export const typeOf = (value: Json): SchemaType => {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value as SchemaType;
};

const typesOf = (schema: JsonSchema): SchemaType[] => (schema.type === undefined ? [] : [schema.type].flat());

function formatOf(value: string): JsonSchema['format'] {
  if (UUID.test(value)) return 'uuid';
  return DATE_TIME.test(value) ? 'date-time' : undefined;
}

export function inferSchema(value: Json): JsonSchema {
  if (Array.isArray(value)) {
    const items = value.slice(0, MAX_ITEMS).map(inferSchema);
    return { type: 'array', ...(items.length > 0 ? { items: mergeSchemas(items) } : {}) };
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value);
    if (entries.length >= MIN_MAP_KEYS && entries.every(([key]) => isIdLike(key))) {
      return { type: 'object', additionalProperties: mergeSchemas(entries.map(([, item]) => inferSchema(item))) };
    }
    return {
      type: 'object',
      properties: Object.fromEntries(entries.map(([key, item]) => [key, inferSchema(item)])),
      required: entries.map(([key]) => key),
    };
  }
  if (typeof value === 'string') {
    const format = formatOf(value);
    return { type: 'string', ...(format ? { format } : {}) };
  }
  return { type: typeOf(value) };
}

function mergeProperties(objects: JsonSchema[]): Pick<JsonSchema, 'properties' | 'required'> {
  const names = [...new Set(objects.flatMap((s) => Object.keys(s.properties ?? {})))];
  return {
    properties: Object.fromEntries(names.map((name) => [
      name,
      mergeSchemas(objects.flatMap((s) => (s.properties?.[name] ? [s.properties[name]] : []))),
    ])),
    required: names.filter((name) => objects.every((s) => s.required?.includes(name))),
  };
}

/** The narrowest schema that accepts everything its inputs accept. */
export function mergeSchemas(schemas: JsonSchema[]): JsonSchema {
  if (schemas.length === 0 || schemas.some((s) => s.type === undefined)) return {};
  if (schemas.length === 1) return schemas[0];
  const types = [...new Set(schemas.flatMap(typesOf))];
  const merged: JsonSchema = { type: types.length === 1 ? types[0] : types };

  const objects = schemas.filter((s) => typesOf(s).includes('object'));
  if (objects.length > 0) {
    const maps = objects.filter((s) => s.additionalProperties);
    if (maps.length === objects.length) merged.additionalProperties = mergeSchemas(maps.map((s) => s.additionalProperties!));
    else if (maps.length === 0) Object.assign(merged, mergeProperties(objects));
  }
  const items = schemas.flatMap((s) => (s.items ? [s.items] : []));
  if (items.length > 0) merged.items = mergeSchemas(items);

  const strings = schemas.filter((s) => typesOf(s).includes('string'));
  if (strings.length > 0 && strings.every((s) => s.format && s.format === strings[0].format)) merged.format = strings[0].format;
  return merged;
}

/**
 * Drops what one recording can't prove. A field that was only ever null may
 * hold anything next time, so only its presence is kept.
 */
export function relaxSchema(schema: JsonSchema): JsonSchema {
  const { type, properties, items, additionalProperties, ...rest } = schema;
  if (type === 'null') return {};
  return {
    ...(type ? { type } : {}),
    ...rest,
    ...(properties ? { properties: Object.fromEntries(Object.entries(properties).map(([k, v]) => [k, relaxSchema(v)])) } : {}),
    ...(items ? { items: relaxSchema(items) } : {}),
    ...(additionalProperties ? { additionalProperties: relaxSchema(additionalProperties) } : {}),
  };
}

/** The same rules the generated files use. Returns one message per mismatch. */
export function schemaErrors(value: Json | undefined, schema: JsonSchema, at = 'body'): string[] {
  if (value === undefined) return [`${at} is missing`];
  const types = typesOf(schema);
  if (types.length > 0 && !types.includes(typeOf(value))) return [`${at} should be ${types.join(' or ')} but is ${typeOf(value)}`];
  if (Array.isArray(value)) {
    return schema.items ? value.flatMap((item, i) => schemaErrors(item, schema.items!, `${at}[${i}]`)) : [];
  }
  if (value !== null && typeof value === 'object') {
    const missing = (schema.required ?? []).filter((key) => !(key in value)).map((key) => `${at}.${key} is missing`);
    const nested = Object.entries(value).flatMap(([key, item]) => {
      const child = schema.properties?.[key] ?? schema.additionalProperties;
      return child ? schemaErrors(item, child, `${at}.${key}`) : [];
    });
    return [...missing, ...nested];
  }
  if (typeof value === 'number' && schema.minimum !== undefined && value < schema.minimum) return [`${at} should be at least ${schema.minimum}`];
  // A masked value says nothing about the real one.
  if (typeof value !== 'string' || value.includes('***')) return [];
  if (schema.minLength !== undefined && value.length < schema.minLength) return [`${at} should not be empty`];
  if (schema.format && !FORMAT_PATTERNS[schema.format].test(value)) return [`${at} should be a ${schema.format}`];
  return [];
}

/** Visits every object schema, so callers can compare or replace them. */
function eachObject(schema: JsonSchema, visit: (schema: JsonSchema) => void): void {
  if (schema.properties) {
    visit(schema);
    Object.values(schema.properties).forEach((child) => eachObject(child, visit));
  }
  if (schema.items) eachObject(schema.items, visit);
  if (schema.additionalProperties) eachObject(schema.additionalProperties, visit);
}

const MIN_SHARED_KEYS = 3;

/**
 * The same record shows up in lists, single reads and create responses. Pooling
 * what each one taught us (a field that is sometimes null, say) avoids false
 * alarms on records the recording didn't fetch one by one.
 */
export function shareKnowledge(schemas: JsonSchema[]): void {
  const alike = new Map<string, JsonSchema[]>();
  const collect = (schema: JsonSchema) => {
    const names = Object.keys(schema.properties ?? {}).sort();
    if (names.length < MIN_SHARED_KEYS) return;
    const key = names.join('|');
    alike.set(key, [...(alike.get(key) ?? []), schema]);
  };
  schemas.forEach((schema) => eachObject(schema, collect));
  for (const group of alike.values()) {
    if (group.length < 2) continue;
    const { properties, required } = mergeSchemas(group);
    group.forEach((schema) => Object.assign(schema, { properties, required }));
  }
}
