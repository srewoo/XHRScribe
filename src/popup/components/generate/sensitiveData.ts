import { DataMaskingService } from '@/services/DataMaskingService';
import { getEndpointSignature } from '@/services/EndpointGrouper';
import { templatesFor } from '@/services/spec/pathTemplates';
import { NetworkRequest } from '@/types';

const serialise = (value: unknown): string => (typeof value === 'string' ? value : JSON.stringify(value ?? ''));

/**
 * Scans the requests that WILL be sent to the AI provider (respecting excluded
 * endpoints) for sensitive data that survived masking, which is best-effort.
 */
export function scanForSensitiveData(requests: NetworkRequest[], excluded: Set<string>): { types: string[]; count: number } | null {
  const masking = DataMaskingService.getInstance();
  const types = new Set<string>();
  const templates = templatesFor(requests);
  let count = 0;
  for (const request of requests) {
    if (excluded.has(getEndpointSignature(request, templates))) continue;
    const parts = [request.url, request.requestHeaders, request.responseHeaders, request.requestBody, request.responseBody];
    for (const part of parts) {
      if (!part) continue;
      const report = masking.detectSensitiveData(serialise(part));
      if (!report.hasSensitiveData) continue;
      report.types.forEach((type) => types.add(type));
      count += report.count;
    }
  }
  return count > 0 ? { types: [...types], count } : null;
}
