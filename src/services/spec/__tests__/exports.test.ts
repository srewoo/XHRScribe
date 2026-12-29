import { recording, request, sessionOf } from '../__fixtures__/sessions';
import { openApiSpec } from '../export/openapi';
import { pactContract } from '../export/pact';

interface Interaction { description: string; request: { path: string; query?: Record<string, string[]>; headers: Record<string, string[]> }; response: { status: number; body?: { content: any }; matchingRules?: { body: Record<string, any> } } }
const interactions = (session = recording('tracker')) => pactContract(session).interactions as Interaction[];

describe('OpenAPI export', () => {
  const spec = openApiSpec(recording('tracker')) as any;

  it('describes each path once, with named parameters', () => {
    expect(Object.keys(spec.paths)).toContain('/projects/{projectId}/tasks/{taskId}');
    expect(spec.openapi).toMatch(/^3\.1/);
  });
  it('lists every recorded status', () => expect(Object.keys(spec.paths['/projects/{projectId}/tasks/{taskId}/complete'].post.responses).sort()).toEqual(['200', '409']));
  it('describes JSON bodies as objects, not text', () => {
    expect(JSON.stringify(spec.paths['/projects/{projectId}/tasks'].post.requestBody)).toContain('"object"');
  });
});

describe('Pact export', () => {
  it('writes one interaction per endpoint and status', () => {
    const all = interactions();
    expect(new Set(all.map(({ description }) => description)).size).toBe(all.length);
    expect(all).toHaveLength(16);
  });
  it('holds no credentials', () => expect(JSON.stringify(pactContract(recording('shop')))).not.toMatch(/MASKED|qa@example/));
  it('keeps repeated query keys', () => expect(interactions().find(({ request: { query } }) => query)!.request.query).toEqual({ status: ['open', 'blocked'], sort: ['due'] }));

  it('accepts null and missing values the recording showed', () => {
    const [{ response }] = interactions(sessionOf(request('GET', '/tasks', 200, { json: [{ id: 1, owner: 7, note: 'a' }, { id: 2, owner: null }] })));
    expect(response.body!.content).toEqual([{ id: 1, owner: 7 }]);
    expect(response.matchingRules!.body['$[*].owner']).toEqual({ matchers: [{ match: 'type' }, { match: 'null' }], combine: 'OR' });
  });
  it('writes date patterns that match the whole value', () => {
    const [{ response }] = interactions(sessionOf(request('GET', '/me', 200, { json: { seen: '2026-12-29T09:48:08.164Z' } })));
    const { regex } = response.matchingRules!.body['$.seen'].matchers[0];
    expect('2026-12-29T09:48:08.164Z'.match(new RegExp(regex))![0]).toBe('2026-12-29T09:48:08.164Z');
  });
});
