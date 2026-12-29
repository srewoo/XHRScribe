import { RecordingSession } from '@/types';
import { headerRecord } from '@/services/spec/httpBody';
import { buildPlan } from '@/services/spec/planner';
import { pactContract } from '@/services/spec/export/pact';
import { openApiSpec } from '@/services/spec/export/openapi';
import { parseHar, parseInsomnia, parseOpenApi, parsePostman } from '../importParsers';
import { ImportData } from '../importTypes';

const planOf = (data: ImportData) => buildPlan(sessionOf(data)).suite;
const sessionOf = ({ name, requests }: ImportData): RecordingSession => ({ id: 's', name: name!, url: 'imported', startTime: 0, tabId: -1, status: 'stopped', requests });
const defaults = (data: ImportData) => planOf(data).cases.filter(({ kind }) => kind !== 'exploratory');

describe('HAR', () => {
  const entry = (url: string, more: object = {}, request: object = {}) => ({
    time: 12, startedDateTime: '2025-01-01T00:00:00Z', _resourceType: 'fetch',
    request: { method: 'GET', url, headers: [{ name: 'Accept', value: 'application/json' }], ...request },
    response: { status: 200, headers: [{ name: 'Content-Type', value: 'application/json' }], content: { mimeType: 'application/json', text: '{"id":1}' } },
    ...more,
  });
  const har = (...entries: object[]) => ({ log: { entries } });

  it('keeps API calls and drops page assets', () => {
    const { requests } = parseHar(har(entry('https://a.test/app.js', { _resourceType: 'script' }), entry('https://a.test/api/users/1')));
    expect(requests.map(({ url }) => url)).toEqual(['https://a.test/api/users/1']);
    expect(requests[0].requestHeaders).toEqual({ accept: 'application/json' });
  });

  it('tells assets by content type when the file has no resource types', () => {
    const page = { _resourceType: undefined, response: { status: 200, headers: [], content: { mimeType: 'text/html; charset=utf-8', text: '<html>' } } };
    expect(() => parseHar(har(entry('https://a.test/', page)))).toThrow(/only pages, scripts and images/);
  });

  it('decodes base64 bodies, including text beyond ASCII', () => {
    const text = Buffer.from('{"name":"Zoë"}').toString('base64');
    const { requests } = parseHar(har(entry('https://a.test/u', { response: { status: 200, headers: [], content: { encoding: 'base64', text } } })));
    expect(requests[0].responseBody).toBe('{"name":"Zoë"}');
  });

  it('never invents a status for a request that failed', () => {
    const { requests } = parseHar(har(entry('https://a.test/u', { response: { status: 0, headers: [], content: {} } })));
    expect(requests[0].status).toBeUndefined();
    expect(buildPlan(sessionOf({ requests, name: 'x' })).suite.cases).toEqual([]);
  });

  it('rebuilds a form body from its parameters', () => {
    const postData = { mimeType: 'application/x-www-form-urlencoded', params: [{ name: 'tag', value: 'a' }, { name: 'tag', value: 'b' }] };
    expect(parseHar(har(entry('https://a.test/u', {}, { method: 'POST', postData }))).requests[0].requestBody).toBe('tag=a&tag=b');
  });
});

describe('Postman', () => {
  const collection = {
    info: { name: 'Shop' }, variable: [{ key: 'baseUrl', value: 'https://{{host}}/v1' }, { key: 'host', value: 'shop.test' }],
    auth: { type: 'bearer', bearer: [{ key: 'token', value: 'sk-live-secret' }] },
    item: [{ name: 'Orders', item: [
      { name: 'Get', request: { method: 'GET', url: { raw: '{{baseUrl}}/orders/:orderId?expand={{expand}}&off=1', variable: [{ key: 'orderId', value: '' }], query: [{ key: 'off', disabled: true }] }, header: [{ key: 'X-Off', value: '1', disabled: true }] } },
      { name: 'Create', request: { method: 'POST', url: '{{baseUrl}}/orders', body: { mode: 'raw', raw: '{"price": {{price}}, "sku": "{{sku}}"}' } } },
      { name: 'Ping', request: { method: 'GET', url: '{{unknown}}/ping', auth: { type: 'noauth' } } },
    ] }],
  };
  const { requests } = parsePostman(collection);

  it('fills in variables, path parameters and inherited auth', () => {
    expect(new URL(requests[0].url).host).toBe('shop.test');
    expect(decodeURIComponent(requests[0].url)).toBe('https://shop.test/v1/orders/{orderId}?expand=***');
    expect(requests[0].requestHeaders).toEqual({ authorization: 'Bearer ***' });
    expect(requests[2].requestHeaders).toEqual({});
    expect(requests[2].url).toBe('https://api.example.com/ping');
  });

  it('keeps secrets in the auth settings out of the session', () => {
    expect(JSON.stringify(requests)).not.toContain('sk-live-secret');
  });

  it('makes a body with unquoted variables valid JSON', () => {
    expect(JSON.parse(requests[1].requestBody)).toEqual({ price: '***', sku: '***' });
  });

  it('claims no status or structure it never saw', () => {
    expect(requests.every(({ status }) => status === undefined)).toBe(true);
    const suite = planOf({ requests, name: 'x' });
    const steps = suite.cases.filter(({ kind }) => kind === 'recorded').flatMap(({ steps: all }) => all);
    expect(steps.length).toBeGreaterThan(0);
    steps.forEach(({ expect: check }) => expect(check).toEqual({ status: ['2xx'], schema: undefined, assertions: [] }));
    expect(suite.notes.join(' ')).toMatch(/3 endpoints came without a response/);
    expect(pactContract(sessionOf({ requests, name: 'x' })).interactions).toEqual([]);
    expect(JSON.stringify(openApiSpec(sessionOf({ requests, name: 'x' })))).toContain('"2XX"');
  });

  it('asks for an id it does not know instead of sending the parameter name', () => {
    const get = planOf({ requests, name: 'x' }).cases.find(({ endpoint, kind }) => kind === 'recorded' && endpoint.includes('orders/{id}'))!;
    expect(get.steps[0].path).toBe('/v1/orders/{{env:ORDER_ID}}');
    expect(get.requires).toContain('ORDER_ID');
  });

  it('uses saved examples as real answers', () => {
    const item = { name: 'Get', request: { method: 'GET', url: 'https://shop.test/orders' }, response: [
      { code: 200, header: [{ key: 'Content-Type', value: 'application/json' }], body: '[{"id":1}]' },
      { code: 401, header: [], body: '{"error":"no_token"}' },
    ] };
    const { requests: found } = parsePostman({ item: [item] });
    expect(found.map(({ status }) => status)).toEqual([200, 401]);
    expect(planOf({ requests: found, name: 'x' }).notes).toEqual([]);
  });

  it('reads urlencoded and GraphQL bodies', () => {
    const form = { mode: 'urlencoded', urlencoded: [{ key: 'a', value: '1' }, { key: 'b', value: '2', disabled: true }] };
    const graphql = { mode: 'graphql', graphql: { query: 'query Me { me { id } }', variables: '' } };
    const { requests: found } = parsePostman({ item: [form, graphql].map((body) => ({ request: { method: 'POST', url: 'https://a.test/x', body } })) });
    expect(found[0].requestBody).toBe('a=1');
    expect(JSON.parse(found[1].requestBody)).toEqual({ query: 'query Me { me { id } }', variables: {} });
  });
});

describe('Insomnia', () => {
  it('resolves the environment and marks every answer as unknown', () => {
    const { requests } = parseInsomnia({ resources: [
      { _type: 'environment', data: { base_url: 'https://a.test' } },
      { _type: 'request', _id: 'r1', method: 'get', url: '{{ _.base_url }}/users/{{ _.user_id }}', parameters: [{ name: 'q', value: '1' }], headers: [{ name: 'X-A', value: 'b' }], authentication: { type: 'bearer', token: 'secret-token' } },
    ] });
    expect(decodeURIComponent(requests[0].url)).toBe('https://a.test/users/{id}?q=1');
    expect(requests[0]).toMatchObject({ method: 'GET', requestHeaders: { authorization: 'Bearer ***', 'x-a': 'b' }, metadata: { basis: 'assumed' } });
    expect(JSON.stringify(requests)).not.toContain('secret-token');
  });
});

describe('OpenAPI', () => {
  const spec = {
    openapi: '3.0.3', info: { title: 'Pets' }, servers: [{ url: 'https://{region}.pets.test/v1', variables: { region: { default: 'eu' } } }],
    security: [{ bearer: [] }],
    components: {
      securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } },
      parameters: { PetId: { name: 'petId', in: 'path', required: true, schema: { type: 'integer' } } },
      schemas: {
        Base: { type: 'object', required: ['id'], properties: { id: { type: 'integer', readOnly: true } } },
        Pet: { allOf: [{ $ref: '#/components/schemas/Base' }, { type: 'object', required: ['name', 'owner'], properties: { name: { type: 'string', minLength: 1 }, owner: { type: 'string', nullable: true }, nickname: { type: 'string' }, secret: { type: 'string', writeOnly: true } } }] },
      },
    },
    paths: {
      '/pets/{petId}': {
        parameters: [{ $ref: '#/components/parameters/PetId' }],
        get: { responses: { 200: { description: 'ok', content: { 'application/json': { schema: { $ref: '#/components/schemas/Pet' } } } }, 404: { description: 'no' } } },
        delete: { responses: { 204: { description: 'gone' } } },
      },
      '/pets': {
        post: { requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Pet' } } } }, responses: { 201: { description: 'made', content: { 'application/json': { schema: { $ref: '#/components/schemas/Pet' } } } } } },
        get: { parameters: [{ name: 'limit', in: 'query', required: true, schema: { type: 'integer', maximum: 50 } }], responses: { 200: { description: 'ok', content: { 'application/json': { schema: { type: 'array', items: { $ref: '#/components/schemas/Pet' } } } } } } },
      },
      '/health': { get: { security: [], responses: { default: { description: 'any' } } } },
    },
  };
  const data = parseOpenApi(spec);
  const suite = planOf(data);
  const of = (label: string) => suite.cases.find(({ endpoint, kind }) => kind === 'recorded' && endpoint === label)!;

  it('sends the required fields and leaves read-only ones out', () => {
    const create = data.requests.find(({ method }) => method === 'POST')!;
    expect(create.url).toBe('https://eu.pets.test/v1/pets');
    expect(JSON.parse(create.requestBody)).toEqual({ name: 'example', owner: 'example' });
    expect(create.status).toBe(201);
  });

  it('makes the record it reads and deletes', () => {
    const steps = of('GET /v1/pets/{id}').steps;
    expect(steps.map(({ method }) => method)).toEqual(['POST', 'GET']);
    expect(steps[1].path).toMatch(/^\/v1\/pets\/\{\{\w+\}\}$/);
    expect(of('DELETE /v1/pets/{id}').destructive).toBeUndefined();
  });

  it('checks the documented structure, with optional and nullable fields respected', () => {
    const name = of('GET /v1/pets/{id}').steps[1].expect.schema!;
    expect(suite.schemas[name].required?.sort()).toEqual(['id', 'name', 'owner']);
    expect(suite.schemas[name].properties).toMatchObject({ owner: { type: ['string', 'null'] }, nickname: { type: 'string' } });
    expect(suite.schemas[name].properties).not.toHaveProperty('secret');
  });

  it('asserts no example value as if it had been recorded', () => {
    const checks = defaults(data).flatMap(({ steps }) => steps.flatMap(({ expect: { assertions } }) => assertions));
    expect(checks.filter(({ op }) => op === 'equals')).toEqual([]);
    expect(suite.cases.some(({ kind }) => kind === 'flow')).toBe(false);
  });

  it('expects any success where only a default answer is documented', () => {
    expect(of('GET /v1/health').steps[0]).toMatchObject({ auth: 'none', expect: { status: ['2xx'] } });
    expect(suite.notes.join(' ')).toMatch(/API description/);
  });

  it('reads Swagger 2', () => {
    const { requests } = parseOpenApi({
      swagger: '2.0', host: 'old.test', basePath: '/api', schemes: ['http'], securityDefinitions: { key: { type: 'apiKey', in: 'header', name: 'X-Key' } }, security: [{ key: [] }],
      definitions: { A: { type: 'object', required: ['n'], properties: { n: { type: 'number', minimum: 3 } } } },
      paths: { '/a': { post: { parameters: [{ name: 'body', in: 'body', schema: { $ref: '#/definitions/A' } }], responses: { 200: { schema: { $ref: '#/definitions/A' } } } } } },
    });
    expect(requests[0]).toMatchObject({ url: 'http://old.test/api/a', requestBody: '{"n":3}', requestHeaders: { 'x-key': '***' }, status: 200 });
  });

  it('survives schemas that contain themselves', () => {
    const Node = { type: 'object', required: ['child'], properties: { child: { $ref: '#/components/schemas/Node' } } };
    const { requests } = parseOpenApi({ openapi: '3.0.0', components: { schemas: { Node } }, paths: { '/n': { get: { responses: { 200: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Node' } } } } } } } } });
    expect(requests).toHaveLength(1);
  });

  it('explains specs split over several files', () => {
    expect(() => parseOpenApi({ openapi: '3.0.0', paths: { '/n': { $ref: './n.json' } } })).toThrow(/another file/);
  });
});

it('reads header lists and records alike', () => {
  expect(headerRecord([{ key: 'A', value: '1' }])).toEqual(headerRecord({ a: '1' }));
});
