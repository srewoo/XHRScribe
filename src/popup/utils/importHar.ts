import { NetworkRequest } from '@/types';
import { headerRecord } from '@/services/spec/httpBody';
import { ImportData, Node, imported, isNode, nodes, text } from './importTypes';

const PAGE_ASSET = /^(document|stylesheet|script|image|font|media|manifest|texttrack|ping|preflight)$/i;
const ASSET_TYPE = /^(text\/(html|css|javascript)|application\/(x-)?javascript|image\/|font\/|audio\/|video\/|application\/(font|wasm))/i;

/** Pages, scripts and pictures fill most HAR files; only API calls make tests. */
function isAsset(entry: Node, mimeType: string): boolean {
  const kind = text(entry._resourceType);
  return kind ? PAGE_ASSET.test(kind) : ASSET_TYPE.test(mimeType);
}

function bodyOf(content: Node): string | undefined {
  const body = text(content.text);
  if (body === undefined || content.encoding !== 'base64') return body;
  try {
    return new TextDecoder().decode(Uint8Array.from(atob(body), (char) => char.charCodeAt(0)));
  } catch {
    return undefined;
  }
}

function sentBody(postData: unknown): string | undefined {
  if (!isNode(postData)) return undefined;
  const params = nodes(postData.params);
  if (text(postData.text) || params.length === 0) return text(postData.text);
  return new URLSearchParams(params.map((param): [string, string] => [String(param.name ?? ''), String(param.value ?? '')])).toString();
}

function toRequest(entry: Node, index: number): NetworkRequest | undefined {
  const { request, response } = entry;
  if (!isNode(request) || !isNode(response) || !text(request.method) || !text(request.url)) return undefined;
  const content = isNode(response.content) ? response.content : {};
  if (isAsset(entry, text(content.mimeType) ?? '')) return undefined;
  return {
    id: `har-${index}`,
    method: String(request.method).toUpperCase(),
    url: String(request.url),
    // 0 means the browser never got an answer.
    status: Number(response.status) || undefined,
    type: entry._resourceType === 'websocket' ? 'WebSocket' : 'XHR',
    requestHeaders: headerRecord(request.headers),
    responseHeaders: headerRecord(response.headers),
    requestBody: sentBody(request.postData),
    responseBody: bodyOf(content),
    responseSize: Math.max(0, Number(content.size) || Number(response.bodySize) || 0),
    timestamp: Date.parse(String(entry.startedDateTime)) || Date.now(),
    duration: Number(entry.time) || 0,
  };
}

export function parseHar(json: unknown): ImportData {
  const entries = isNode(json) && isNode(json.log) ? nodes(json.log.entries) : [];
  if (entries.length === 0) throw new Error('This HAR file has no requests in it.');
  const requests = entries.flatMap((entry, index) => toRequest(entry, index) ?? []);
  if (requests.length === 0) throw new Error('This HAR file has no API requests in it, only pages, scripts and images.');
  return imported('har', 'Imported HAR', requests);
}
