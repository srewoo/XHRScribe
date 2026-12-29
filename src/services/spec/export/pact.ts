import { RecordingSession } from '@/types';
import { buildContracts } from '../contracts';
import { clientHeaders, formPairs } from '../httpBody';
import { isCredentialHeader } from '../contracts';
import { FORMAT_PATTERNS, inferSchema, mergeSchemas } from '../jsonSchema';
import { HIDDEN, redact, redactRequest } from '../redact';
import { EndpointContract, Json, JsonSchema, Sample } from '../types';

type Rules = Record<string, { matchers: Array<Record<string, Json>>; combine: 'AND' | 'OR' }>;
type Node = Record<string, unknown>;

const isObject = (value: Json): value is { [key: string]: Json } => value !== null && typeof value === 'object' && !Array.isArray(value);
const step = (key: string): string => (/^[A-Za-z_]\w*$/.test(key) ? `.${key}` : `['${key.replace(/'/g, "\\'")}']`);

/** Pact matches a pattern against the whole value. */
const wholeValue = (pattern: RegExp): string => {
  const source = pattern.source.replace(/a-f/g, 'a-fA-F');
  return source.endsWith('$') ? source : `${source}.*$`;
};

/** Type rules for a response, so a provider may return other values of the same shape. */
function rulesFor(value: Json, schema: JsonSchema | undefined, at = '$', rules: Rules = {}): Rules {
  const rule = (matcher: Record<string, Json>) => {
    const nullable = [schema?.type].flat().includes('null');
    rules[at] = nullable ? { matchers: [matcher, { match: 'null' }], combine: 'OR' } : { matchers: [matcher], combine: 'AND' };
  };
  if (Array.isArray(value)) {
    // Lists inside list items may be empty in some of them.
    rule({ match: 'type', ...(value.length > 0 && !at.includes('[*]') ? { min: 1 } : {}) });
    if (value.length > 0) rulesFor(value[0], schema?.items, `${at}[*]`, rules);
  } else if (isObject(value)) Object.entries(value).forEach(([key, item]) => rulesFor(item, schema?.properties?.[key], `${at}${step(key)}`, rules));
  else if (schema?.format) rule({ match: 'regex', regex: wholeValue(FORMAT_PATTERNS[schema.format]) });
  else if (value !== null) rule({ match: 'type' });
  return rules;
}

/**
 * The part of a response every recorded one had. One list item is enough, as
 * the rules cover the rest. A null says nothing about the field's type, and
 * Pact would insist on it, so null fields are left out.
 */
function example(value: Json, schema: JsonSchema | undefined): Json {
  if (Array.isArray(value)) return value.slice(0, 1).map((item) => example(item, schema?.items));
  if (!isObject(value)) return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key, item]) => item !== null && (!schema?.required || schema.required.includes(key)))
    .map(([key, item]) => [key, example(item, schema?.properties?.[key])]));
}

const multi = (entries: Array<[string, string]>): Record<string, string[]> => {
  const result: Record<string, string[]> = {};
  entries.forEach(([key, value]) => { result[key] = [...(result[key] ?? []), value]; });
  return result;
};

function interaction(contract: EndpointContract, sample: Sample, position: number): Node {
  const { requestBody: body, responseBody } = sample;
  const headers = Object.entries(clientHeaders(sample.requestHeaders)).filter(([name]) => !isCredentialHeader(name));
  const credential = Object.entries(sample.requestHeaders).find(([name]) => isCredentialHeader(name));
  const type = { json: 'application/json', form: 'application/x-www-form-urlencoded', text: 'text/plain' };
  const alike = contract.samples.filter(({ status, responseIsJson, responseBody: other }) => status === sample.status && responseIsJson && other !== undefined);
  const schema = mergeSchemas(alike.map((other) => inferSchema(redact(other.responseBody!))));
  const response = sample.responseIsJson && responseBody !== undefined ? example(redact(responseBody), schema) : undefined;
  const query = [...sample.url.searchParams];
  const sent = body && redactRequest(body.value);
  return {
    type: 'Synchronous/HTTP',
    key: `xhrscribe-${position}`,
    description: `${contract.label} returns ${sample.status}`,
    providerStates: [{ name: `the state recorded for ${contract.label} ${sample.status}` }],
    request: {
      method: contract.method,
      path: sample.url.pathname,
      ...(query.length > 0 ? { query: multi(query) } : {}),
      headers: multi([...headers, ...(body ? [['content-type', type[body.kind]] as [string, string]] : []), ...(credential ? [[credential[0], HIDDEN] as [string, string]] : [])]),
      ...(sent !== undefined && body ? { body: { content: body.kind === 'form' ? new URLSearchParams(formPairs(sent)).toString() : sent, contentType: type[body.kind], encoded: false } } : {}),
      ...(credential ? { matchingRules: { header: { [credential[0]]: { matchers: [{ match: 'type' }], combine: 'AND' } } } } : {}),
    },
    response: {
      status: sample.status,
      ...(response !== undefined ? {
        headers: { 'content-type': ['application/json'] },
        body: { content: response, contentType: 'application/json', encoded: false },
        matchingRules: { header: { 'content-type': { matchers: [{ match: 'regex', regex: 'application/.*json.*' }], combine: 'AND' } }, body: rulesFor(response, schema) },
      } : {}),
    },
  };
}

/** A Pact V4 contract for the recorded traffic, one interaction per endpoint and status. */
export function pactContract(session: RecordingSession, excluded?: ReadonlySet<string>): Node {
  const { contracts, bases } = buildContracts(session, excluded);
  const provider = Object.values(bases)[0] ? new URL(Object.values(bases)[0]).host : 'api';
  // A contract states what the provider did, so only recorded answers count.
  const recorded = contracts.map((contract) => ({ ...contract, samples: contract.samples.filter(({ basis }) => !basis) }));
  const interactions = recorded.flatMap((contract) =>
    [...new Set(contract.samples.map(({ status }) => status))].map((status) => ({ contract, sample: contract.samples.find((sample) => sample.status === status)! })));
  return {
    consumer: { name: session.name || 'recorded-client' },
    provider: { name: provider },
    interactions: interactions.map(({ contract, sample }, i) => interaction(contract, sample, i + 1)),
    metadata: { pactSpecification: { version: '4.0' }, generator: { name: 'XHRScribe' } },
  };
}
