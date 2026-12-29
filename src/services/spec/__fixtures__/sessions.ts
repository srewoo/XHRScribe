import { readFileSync } from 'fs';
import { join } from 'path';
import { NetworkRequest, RecordingSession } from '@/types';

/** Recorded with the built extension against the APIs in `e2e/`. */
export const recording = (name: 'shop' | 'tracker'): RecordingSession =>
  JSON.parse(readFileSync(join(__dirname, `${name}.session.json`), 'utf8')) as RecordingSession;

export const request = (method: string, path: string, status: number, more: Partial<NetworkRequest> & { json?: unknown; body?: unknown } = {}): NetworkRequest => {
  const { json, body, ...rest } = more;
  return {
    id: `${method} ${path} ${Math.random()}`, url: `https://api.example.test${path}`, method, status, type: 'Fetch', timestamp: 1, duration: 5,
    requestHeaders: body === undefined ? {} : { 'Content-Type': 'application/json' },
    responseHeaders: json === undefined ? {} : { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { requestBody: JSON.stringify(body) }),
    ...(json === undefined ? {} : { responseBody: JSON.stringify(json) }),
    ...rest,
  } as NetworkRequest;
};

export const sessionOf = (...requests: NetworkRequest[]): RecordingSession => ({
  id: 's1', name: 'Recording', url: 'https://app.example.test', startTime: 0, tabId: 1, status: 'stopped', requests,
} as RecordingSession);
