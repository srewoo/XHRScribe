import { HARProcessor } from '../HARProcessor';
import { NetworkRequest, RecordingSession } from '@/types';

const makeRequest = (overrides: Partial<NetworkRequest> = {}): NetworkRequest => ({
  id: 'req-1',
  url: 'https://api.example.com/v1/users?page=2',
  method: 'GET',
  type: 'XHR',
  timestamp: 1700000000000,
  duration: 120,
  requestHeaders: { 'content-type': 'application/json', cookie: 'sid=abc; theme=dark' },
  ...overrides,
});

const makeSession = (requests: NetworkRequest[]): RecordingSession => ({
  id: 'session-1',
  name: 'Test Session',
  startTime: 1700000000000,
  requests,
  tabId: 1,
  url: 'https://example.com',
  status: 'stopped',
});

describe('HARProcessor', () => {
  let processor: HARProcessor;

  beforeEach(() => {
    processor = new HARProcessor();
  });

  it('adds a request to a started session and finalizes it into a HAR entry', () => {
    const request = makeRequest({ status: 200, responseSize: 512 });
    processor.startSession('session-1');
    processor.addRequest('session-1', request);

    const har = processor.finalize(makeSession([request]));

    expect(har.version).toBe('1.2');
    expect(har.creator).toEqual({ name: 'XHRScribe', version: '1.0.0' });
    expect(har.entries).toHaveLength(1);

    const entry = har.entries[0];
    expect(entry.request.method).toBe('GET');
    expect(entry.request.url).toBe('https://api.example.com/v1/users?page=2');
    expect(entry.request.queryString).toEqual([{ name: 'page', value: '2' }]);
    expect(entry.response.status).toBe(200);
    expect(entry.response.statusText).toBe('OK');
    expect(entry.response.bodySize).toBe(512);
    expect(entry.startedDateTime).toBe(new Date(1700000000000).toISOString());
    expect(entry.time).toBe(120);
  });

  it('merges updateResponse onto the matching request before finalize', () => {
    const request = makeRequest();
    processor.startSession('session-1');
    processor.addRequest('session-1', request);

    processor.updateResponse('session-1', 'req-1', {
      status: 404,
      headers: { 'content-type': 'application/json' },
    });

    const entry = processor.finalize(makeSession([request])).entries[0];
    expect(entry.response.status).toBe(404);
    expect(entry.response.statusText).toBe('Not Found');
    expect(entry.response.headers).toContainEqual({
      name: 'content-type',
      value: 'application/json',
    });
  });

  it('merges updateResponseBody onto the matching request before finalize', () => {
    const request = makeRequest({ status: 200 });
    processor.startSession('session-1');
    processor.addRequest('session-1', request);

    processor.updateResponseBody('session-1', 'req-1', '{"ok":true}');

    const entry = processor.finalize(makeSession([request])).entries[0];
    expect(entry.response.content.text).toBe('{"ok":true}');
  });

  it('updates only the targeted request when multiple are recorded', () => {
    const first = makeRequest({ id: 'req-1', status: 200 });
    const second = makeRequest({
      id: 'req-2',
      url: 'https://api.example.com/v1/orders',
      status: 200,
    });
    processor.startSession('session-1');
    processor.addRequest('session-1', first);
    processor.addRequest('session-1', second);

    processor.updateResponseBody('session-1', 'req-2', 'order-body');

    expect(first.responseBody).toBeUndefined();
    expect(second.responseBody).toBe('order-body');
  });

  it('ignores addRequest and updateResponse for an unknown session id', () => {
    const request = makeRequest({ status: 200 });
    processor.startSession('session-1');

    processor.addRequest('does-not-exist', request);
    processor.updateResponse('does-not-exist', 'req-1', { status: 500, headers: {} });

    expect(request.status).toBe(200);
    expect(request.responseHeaders).toBeUndefined();
  });

  it('ignores updateResponse and updateResponseBody for an unknown request id', () => {
    const request = makeRequest({ status: 200 });
    processor.startSession('session-1');
    processor.addRequest('session-1', request);

    processor.updateResponse('session-1', 'missing-req', { status: 500, headers: {} });
    processor.updateResponseBody('session-1', 'missing-req', 'nope');

    expect(request.status).toBe(200);
    expect(request.responseBody).toBeUndefined();
  });

  it('excludes requests without a completed response from the HAR', () => {
    const completed = makeRequest({ id: 'req-1', status: 200 });
    const pending = makeRequest({ id: 'req-2', url: 'https://api.example.com/v1/pending' });

    const har = processor.finalize(makeSession([completed, pending]));

    expect(har.entries).toHaveLength(1);
    expect(har.entries[0].request.url).toBe('https://api.example.com/v1/users?page=2');
  });

  it('deduplicates requests that share a method and path signature', () => {
    const firstHit = makeRequest({
      id: 'req-1',
      url: 'https://api.example.com/v1/users?page=1',
      status: 200,
    });
    const secondHit = makeRequest({
      id: 'req-2',
      url: 'https://api.example.com/v1/users?page=2',
      status: 200,
    });

    const har = processor.finalize(makeSession([firstHit, secondHit]));

    expect(har.entries).toHaveLength(1);
    expect(har.entries[0].request.queryString).toEqual([{ name: 'page', value: '1' }]);
  });

  it('keeps GraphQL operations with distinct names as separate entries', () => {
    const query = makeRequest({
      id: 'req-1',
      url: 'https://api.example.com/graphql',
      method: 'POST',
      status: 200,
      requestBody: { operationName: 'GetUser', query: 'query GetUser { user { id } }' },
    });
    const mutation = makeRequest({
      id: 'req-2',
      url: 'https://api.example.com/graphql',
      method: 'POST',
      status: 200,
      requestBody: { operationName: 'CreateUser', query: 'mutation CreateUser { addUser { id } }' },
    });

    const har = processor.finalize(makeSession([query, mutation]));

    expect(har.entries).toHaveLength(2);
  });
});
