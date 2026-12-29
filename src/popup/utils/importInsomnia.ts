import { NetworkRequest } from '@/types';
import { headerRecord } from '@/services/spec/httpBody';
import { EXAMPLE_ORIGIN, ImportData, Node, UNKNOWN, imported, isNode, nodes, text } from './importTypes';

/** Insomnia writes variables as `{{ base_url }}` or `{{ _.base_url }}`. */
const VARIABLE = /\{\{\s*(?:_\.)?([\w.-]+)\s*\}\}|\{%.*?%\}/g;

const fill = (value: unknown, environment: Node, missing: string): string =>
  String(value ?? '').replace(VARIABLE, (_, name?: string) => (name && ['string', 'number'].includes(typeof environment[name]) ? String(environment[name]) : missing));

function toRequest(resource: Node, environment: Node, position: number): NetworkRequest | undefined {
  const raw = String(resource.url ?? '');
  const address = raw.replace(/^\{\{\s*(?:_\.)?([\w.-]+)\s*\}\}/, (_, name: string) => text(environment[name]) ?? EXAMPLE_ORIGIN);
  const filled = fill(address, environment, '{id}');
  const query = nodes(resource.parameters).filter((item) => !item.disabled && item.name).map((item): [string, string] => [String(item.name), fill(item.value, environment, UNKNOWN)]);
  if (!URL.canParse(filled)) return undefined;
  const url = new URL(filled);
  query.forEach(([key, value]) => url.searchParams.append(key, value));
  const body = isNode(resource.body) ? resource.body : {};
  const auth = isNode(resource.authentication) && !resource.authentication.disabled ? resource.authentication.type : undefined;
  const form = nodes(body.params).filter((item) => !item.disabled && item.type !== 'file').map((item) => ({ key: String(item.name), value: fill(item.value, environment, UNKNOWN) }));
  return {
    id: String(resource._id ?? `insomnia-${position}`), url: url.toString(), method: String(resource.method ?? 'GET').toUpperCase(),
    type: 'XHR', timestamp: Date.now() + position, duration: 0,
    requestHeaders: {
      ...(text(body.mimeType) ? { 'content-type': String(body.mimeType) } : {}),
      ...(auth === 'bearer' || auth === 'oauth2' ? { authorization: `Bearer ${UNKNOWN}` } : auth === 'basic' ? { authorization: `Basic ${UNKNOWN}` } : {}),
      ...headerRecord(nodes(resource.headers).filter((item) => !item.disabled).map((item) => ({ ...item, value: fill(item.value, environment, UNKNOWN) }))),
    },
    responseHeaders: {},
    requestBody: form.length > 0 ? form : body.text ? fill(body.text, environment, UNKNOWN) : undefined,
    // Exports hold requests only.
    metadata: { name: resource.name, basis: 'assumed' },
  };
}

export function parseInsomnia(json: unknown): ImportData {
  const resources = isNode(json) ? nodes(json.resources) : [];
  const environment = Object.assign({}, ...resources.filter(({ _type }) => _type === 'environment').map(({ data }) => data)) as Node;
  const requests = resources.filter(({ _type }) => _type === 'request').flatMap((resource, i) => toRequest(resource, environment, i) ?? []);
  if (requests.length === 0) throw new Error('This Insomnia export has no requests in it.');
  return imported('insomnia', 'Imported Insomnia', requests);
}
