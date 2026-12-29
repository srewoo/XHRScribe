import { Json } from './types';

const OPERATION = /^\s*(query|mutation|subscription)\b\s*([A-Za-z_]\w*)?/;
const DOCUMENT = /^\s*(#[^\n]*\n\s*)*(query|mutation|subscription|fragment|\{)/;

export interface GraphqlOperation {
  type: 'query' | 'mutation' | 'subscription';
  name: string;
}

/** Stable name for documents that have none. */
function hash(text: string): string {
  let value = 0;
  for (let i = 0; i < text.length; i += 1) value = ((value << 5) - value + text.charCodeAt(i)) | 0;
  return Math.abs(value).toString(16).slice(0, 8);
}

/**
 * Reads the operation from a parsed body. A search endpoint that takes
 * `{ "query": "shoes" }` is not GraphQL, so the text has to look like a document.
 */
export function graphqlOperation(body: Json | undefined, pathname = ''): GraphqlOperation | undefined {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return undefined;
  const { query, operationName } = body;
  const isDocument = typeof query === 'string' && DOCUMENT.test(query);
  if (!isDocument && !/graphql|gql/i.test(pathname)) return undefined;
  const match = typeof query === 'string' ? query.replace(/^\s*(#[^\n]*\n\s*)*/, '').match(OPERATION) : null;
  const type = (match?.[1] ?? 'query') as GraphqlOperation['type'];
  const name = typeof operationName === 'string' && operationName ? operationName : match?.[2];
  return { type, name: name ?? `${type}_${hash(typeof query === 'string' ? query : JSON.stringify(body))}` };
}
