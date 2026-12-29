import { SchemaExtractor } from '../SchemaExtractor';
import { RecordingSession, NetworkRequest } from '@/types';

describe('SchemaExtractor', () => {
  let extractor: SchemaExtractor;

  beforeEach(() => {
    extractor = SchemaExtractor.getInstance();
  });

  const createRequest = (overrides: Partial<NetworkRequest> = {}): NetworkRequest => ({
    id: 'r1',
    url: 'https://api.example.com/users',
    method: 'GET',
    type: 'Fetch',
    timestamp: Date.now(),
    status: 200,
    ...overrides,
  });

  const createSession = (requests: Partial<NetworkRequest>[]): RecordingSession => ({
    id: 'test-session',
    name: 'Test API',
    startTime: Date.now(),
    requests: requests.map((r, i) => createRequest({ id: `r${i}`, ...r })),
    tabId: 1,
    url: 'https://api.example.com',
    status: 'stopped',
  });

  describe('inferSchema', () => {
    it('should infer string schema', () => {
      const schema = extractor.inferSchema('hello');

      expect(schema.type).toBe('string');
    });

    it('should infer integer schema', () => {
      const schema = extractor.inferSchema(42);

      expect(schema.type).toBe('integer');
    });

    it('should infer number (float) schema', () => {
      const schema = extractor.inferSchema(3.14);

      expect(schema.type).toBe('number');
    });

    it('should infer boolean schema', () => {
      const schema = extractor.inferSchema(true);

      expect(schema.type).toBe('boolean');
    });

    it('should infer null schema', () => {
      const schema = extractor.inferSchema(null);

      expect(schema.type).toBe('null');
      expect(schema.nullable).toBe(true);
    });

    it('should infer object schema with properties', () => {
      const schema = extractor.inferSchema({ name: 'John', age: 30 });

      expect(schema.type).toBe('object');
      expect(schema.properties).toHaveProperty('name');
      expect(schema.properties).toHaveProperty('age');
      expect(schema.properties!.name.type).toBe('string');
      expect(schema.properties!.age.type).toBe('integer');
    });

    it('should infer array schema with item type', () => {
      const schema = extractor.inferSchema([{ id: 1 }, { id: 2 }]);

      expect(schema.type).toBe('array');
      expect(schema.items?.type).toBe('object');
    });

    it('should infer empty array schema', () => {
      const schema = extractor.inferSchema([]);

      expect(schema.type).toBe('array');
      expect(schema.items?.type).toBe('object');
    });

    it('should detect email format in strings', () => {
      const schema = extractor.inferSchema('user@example.com');

      expect(schema.format).toBe('email');
    });

    it('should detect UUID format', () => {
      const schema = extractor.inferSchema('a1b2c3d4-e5f6-7890-abcd-ef1234567890');

      expect(schema.format).toBe('uuid');
    });

    it('should detect date-time format', () => {
      const schema = extractor.inferSchema('2024-01-15T10:30:00Z');

      expect(schema.format).toBe('date-time');
    });

    it('should detect date format', () => {
      const schema = extractor.inferSchema('2024-01-15');

      expect(schema.format).toBe('date');
    });

    it('should detect URI format', () => {
      const schema = extractor.inferSchema('https://example.com/path');

      expect(schema.format).toBe('uri');
    });

    it('should mark required fields (non-null values)', () => {
      const schema = extractor.inferSchema({ name: 'John', optional: null });

      expect(schema.required).toContain('name');
      expect(schema.required).not.toContain('optional');
    });
  });

  describe('extractOpenAPISpec', () => {
    it('should generate valid OpenAPI 3.1 structure', () => {
      const session = createSession([
        { url: 'https://api.example.com/users', method: 'GET', status: 200 },
      ]);

      const spec = extractor.extractOpenAPISpec(session);

      expect(spec.openapi).toBe('3.1.0');
      expect(spec.info.title).toBe('Test API');
      expect(spec.info.version).toBe('1.0.0');
    });

    it('should group requests by normalized path', () => {
      const session = createSession([
        { url: 'https://api.example.com/users/1', method: 'GET', status: 200 },
        { url: 'https://api.example.com/users/2', method: 'GET', status: 200 },
      ]);

      const spec = extractor.extractOpenAPISpec(session);

      // Both /users/1 and /users/2 should normalize to /users/{id}
      expect(spec.paths['/users/{id}']).toBeDefined();
    });

    it('should detect path parameters', () => {
      const session = createSession([
        { url: 'https://api.example.com/users/123', method: 'GET', status: 200 },
      ]);

      const spec = extractor.extractOpenAPISpec(session);
      const operation = spec.paths['/users/{id}']?.get;

      const pathParams = operation?.parameters?.filter(p => p.in === 'path');
      expect(pathParams?.length).toBeGreaterThan(0);
    });

    it('should extract query parameters', () => {
      const session = createSession([
        { url: 'https://api.example.com/search?q=test&page=1', method: 'GET', status: 200 },
      ]);

      const spec = extractor.extractOpenAPISpec(session);
      const operation = spec.paths['/search']?.get;

      const queryParams = operation?.parameters?.filter(p => p.in === 'query');
      expect(queryParams?.some(p => p.name === 'q')).toBe(true);
      expect(queryParams?.some(p => p.name === 'page')).toBe(true);
    });

    it('should extract request body schema for POST requests', () => {
      const session = createSession([
        {
          url: 'https://api.example.com/users',
          method: 'POST',
          status: 201,
          requestBody: { name: 'John', email: 'john@test.com' },
        },
      ]);

      const spec = extractor.extractOpenAPISpec(session);
      const operation = spec.paths['/users']?.post;

      expect(operation?.requestBody).toBeDefined();
      expect(operation?.requestBody?.content['application/json']).toBeDefined();
    });

    it('should extract response schemas per status code', () => {
      const session = createSession([
        {
          url: 'https://api.example.com/users',
          method: 'GET',
          status: 200,
          responseBody: { users: [] },
        },
      ]);

      const spec = extractor.extractOpenAPISpec(session);
      const operation = spec.paths['/users']?.get;

      expect(operation?.responses['200']).toBeDefined();
      expect(operation?.responses['200'].description).toBe('Successful response');
    });

    it('should detect bearer auth security scheme', () => {
      const session = createSession([
        {
          url: 'https://api.example.com/users',
          method: 'GET',
          status: 200,
          requestHeaders: { Authorization: 'Bearer jwt-token-123' },
        },
      ]);

      const spec = extractor.extractOpenAPISpec(session);

      expect(spec.components.securitySchemes?.bearerAuth).toBeDefined();
      expect(spec.components.securitySchemes?.bearerAuth.scheme).toBe('bearer');
    });

    it('should detect API key auth security scheme', () => {
      const session = createSession([
        {
          url: 'https://api.example.com/data',
          method: 'GET',
          status: 200,
          requestHeaders: { 'X-Api-Key': 'my-api-key' },
        },
      ]);

      const spec = extractor.extractOpenAPISpec(session);

      expect(spec.components.securitySchemes?.apiKeyAuth).toBeDefined();
    });

    it('should extract server URLs', () => {
      const session = createSession([
        { url: 'https://api.example.com/users', method: 'GET', status: 200 },
      ]);

      const spec = extractor.extractOpenAPISpec(session);

      expect(spec.servers.some(s => s.url === 'https://api.example.com')).toBe(true);
    });

    it('should generate tags from path segments', () => {
      const session = createSession([
        { url: 'https://api.example.com/users', method: 'GET', status: 200 },
        { url: 'https://api.example.com/orders', method: 'GET', status: 200 },
      ]);

      const spec = extractor.extractOpenAPISpec(session);

      expect(spec.tags?.some(t => t.name === 'users')).toBe(true);
      expect(spec.tags?.some(t => t.name === 'orders')).toBe(true);
    });

    it('should generate operation IDs', () => {
      const session = createSession([
        { url: 'https://api.example.com/users', method: 'GET', status: 200 },
      ]);

      const spec = extractor.extractOpenAPISpec(session);

      expect(spec.paths['/users']?.get?.operationId).toBe('getUsers');
    });
  });

  describe('exportAsJSON', () => {
    it('should return valid JSON string', () => {
      const session = createSession([
        { url: 'https://api.example.com/users', method: 'GET', status: 200 },
      ]);
      const spec = extractor.extractOpenAPISpec(session);

      const json = extractor.exportAsJSON(spec);
      const parsed = JSON.parse(json);

      expect(parsed.openapi).toBe('3.1.0');
    });
  });
});
