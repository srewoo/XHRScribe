import { NetworkRequest } from '@/types';
import { hostOf } from '@/utils/format';
import { parseHar, parseInsomnia, parseOpenApi, parsePostman } from './importParsers';
import { ImportData } from './importTypes';

export type { ImportData } from './importTypes';

export type ImportFormat = 'har' | 'postman' | 'openapi' | 'insomnia' | 'xhrscribe';

export const FORMAT_LABELS: Record<ImportFormat, string> = {
  har: 'HAR',
  postman: 'Postman collection',
  openapi: 'OpenAPI spec',
  insomnia: 'Insomnia export',
  xhrscribe: 'Shared XHRScribe session',
};

export interface ParsedImport {
  fileName: string;
  size: number;
  format: ImportFormat;
  data: ImportData;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** Content decides; most tools export plain .json, so the name alone misleads. */
export function detectFormat(fileName: string, json: unknown): ImportFormat {
  if (isRecord(json)) {
    if (isRecord(json.log)) return 'har';
    if (isRecord(json.session)) return 'xhrscribe';
    if (json.openapi || json.swagger || json.paths) return 'openapi';
    if (Array.isArray(json.resources)) return 'insomnia';
    if (Array.isArray(json.item)) return 'postman';
  }
  if (fileName.toLowerCase().endsWith('.har')) return 'har';
  throw new Error("This isn't a HAR, Postman, OpenAPI, Insomnia or .xhrscribe file.");
}

function parseBundle(json: unknown): ImportData {
  const bundle = json as { version?: string; session?: ImportData };
  const session = bundle.session;
  if (!session || !Array.isArray(session.requests)) throw new Error('This shared session has no requests in it.');
  return {
    name: session.name || `Shared session ${new Date().toLocaleDateString()}`,
    url: session.url,
    requests: session.requests,
    metadata: { ...session.metadata, source: 'xhrscribe_import', type: 'imported', bundleVersion: bundle.version },
  };
}

function parseContent(format: ImportFormat, json: unknown): ImportData {
  switch (format) {
    case 'har': return parseHar(json);
    case 'postman': return parsePostman(json);
    case 'openapi': return parseOpenApi(json);
    case 'insomnia': return parseInsomnia(json);
    case 'xhrscribe': return parseBundle(json);
  }
}

export async function parseImportText(fileName: string, size: number, content: string): Promise<ParsedImport> {
  if (/\.ya?ml$/i.test(fileName)) throw new Error("YAML can't be read yet. Convert the spec to JSON and import that.");
  let json: unknown;
  try {
    json = JSON.parse(content);
  } catch {
    throw new Error("This file isn't valid JSON. Export it again and retry.");
  }
  const format = detectFormat(fileName, json);
  const data = parseContent(format, json);
  if (data.requests.length === 0) throw new Error('This file has no requests in it.');
  return { fileName, size, format, data };
}

function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error("The file couldn't be read."));
    reader.readAsText(file);
  });
}

export async function parseImportFile(file: File): Promise<ParsedImport> {
  return parseImportText(file.name, file.size, await readFile(file));
}

export function methodCounts(requests: NetworkRequest[]): Array<[string, number]> {
  const counts = new Map<string, number>();
  requests.forEach(({ method }) => counts.set(method, (counts.get(method) ?? 0) + 1));
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

export function hostsIn(requests: NetworkRequest[]): string[] {
  return [...new Set(requests.map(({ url }) => hostOf(url)).filter((host): host is string => Boolean(host)))];
}
