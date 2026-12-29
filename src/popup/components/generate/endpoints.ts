import { getEndpointSignature } from '@/services/EndpointGrouper';
import { templatesFor } from '@/services/spec/pathTemplates';
import { NetworkRequest } from '@/types';
import { hostOf } from '@/utils/format';

export interface EndpointSummary {
  signature: string;
  method: string;
  path: string;
  host?: string;
  count: number;
}

/** One row per endpoint, keyed the same way generation excludes them. */
export function summariseEndpoints(requests: NetworkRequest[]): EndpointSummary[] {
  const endpoints = new Map<string, EndpointSummary>();
  const templates = templatesFor(requests);
  for (const request of requests) {
    const signature = getEndpointSignature(request, templates);
    const existing = endpoints.get(signature);
    if (existing) existing.count += 1;
    else {
      const path = signature.slice(request.method.length + 1) || '/';
      endpoints.set(signature, { signature, method: request.method, path, host: hostOf(request.url), count: 1 });
    }
  }
  return [...endpoints.values()].sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
}

/** The host most endpoints share. Rows name only the hosts that differ from it. */
export function mainHostOf(endpoints: EndpointSummary[]): string | undefined {
  const counts = new Map<string, number>();
  endpoints.forEach(({ host }) => { if (host) counts.set(host, (counts.get(host) ?? 0) + 1); });
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/** First segment that names a resource, skipping /api and version prefixes. */
export function resourceOf(path: string): string {
  const segments = path.split(/[/:]/).filter((s) => s && !/^(api|v\d+|rest|\{id\})$/i.test(s));
  return segments[0] ?? 'other';
}
