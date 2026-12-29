import { NetworkRequest } from '@/types';

export interface ImportData {
  name?: string;
  url?: string;
  requests: NetworkRequest[];
  metadata?: Record<string, unknown>;
}

export type Node = Record<string, unknown>;

export const isNode = (value: unknown): value is Node => typeof value === 'object' && value !== null && !Array.isArray(value);
export const nodes = (value: unknown): Node[] => (Array.isArray(value) ? value.filter(isNode) : []);
export const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

/** A value the file doesn't hold. The generated tests read it from a variable. */
export const UNKNOWN = '***';

/** Stands in for a server address the file leaves out. */
export const EXAMPLE_ORIGIN = 'https://api.example.com';

export const imported = (source: string, name: string, requests: NetworkRequest[]): ImportData => ({
  name: `${name} - ${new Date().toLocaleString()}`,
  requests,
  metadata: { source: `${source}_import`, importedAt: Date.now() },
});
