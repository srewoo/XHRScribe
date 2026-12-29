import { SmartAssertionBuilder } from '../SmartAssertionBuilder';
import { HAREntry } from '@/types';

describe('SmartAssertionBuilder', () => {
  let builder: SmartAssertionBuilder;

  beforeEach(() => {
    builder = SmartAssertionBuilder.getInstance();
  });

  const createEntry = (overrides: Partial<HAREntry> = {}): HAREntry => ({
    startedDateTime: new Date().toISOString(),
    time: 100,
    request: {
      method: 'GET',
      url: 'https://api.example.com/users',
      httpVersion: 'HTTP/1.1',
      cookies: [],
      headers: [],
      queryString: [],
      headersSize: 0,
      bodySize: 0,
    },
    response: {
      status: 200,
      statusText: 'OK',
      httpVersion: 'HTTP/1.1',
      cookies: [],
      headers: [{ name: 'content-type', value: 'application/json' }],
      content: { size: 0, mimeType: 'application/json', text: '{"id": 1, "name": "John"}' },
      redirectURL: '',
      headersSize: 0,
      bodySize: 0,
    },
    cache: {},
    timings: { blocked: 0, dns: 0, connect: 0, send: 0, wait: 50, receive: 50, ssl: 0 },
    ...overrides,
  });

  describe('analyzeAndSuggest', () => {
    it('should always include status code assertion', () => {
      const entry = createEntry();

      const suggestion = builder.analyzeAndSuggest(entry, 'jest');

      const statusAssertions = suggestion.assertions.filter(a => a.type === 'status');
      expect(statusAssertions.length).toBeGreaterThan(0);
      expect(statusAssertions[0].confidence).toBeGreaterThanOrEqual(90);
    });

    it('should detect content-type header', () => {
      const entry = createEntry();

      const suggestion = builder.analyzeAndSuggest(entry, 'jest');

      const headerAssertions = suggestion.assertions.filter(
        a => a.type === 'header' && a.field.includes('content-type')
      );
      expect(headerAssertions.length).toBeGreaterThan(0);
    });

    it('should detect security headers when present', () => {
      const entry = createEntry({
        response: {
          ...createEntry().response,
          headers: [
            { name: 'content-type', value: 'application/json' },
            { name: 'x-content-type-options', value: 'nosniff' },
            { name: 'strict-transport-security', value: 'max-age=31536000' },
          ],
        },
      });

      const suggestion = builder.analyzeAndSuggest(entry, 'jest');

      const securityAssertions = suggestion.assertions.filter(a => a.type === 'security');
      expect(securityAssertions.length).toBeGreaterThan(0);
    });

    it('should analyze JSON response body structure', () => {
      const entry = createEntry({
        response: {
          ...createEntry().response,
          content: {
            size: 100,
            mimeType: 'application/json',
            text: JSON.stringify({ id: 1, name: 'John', email: 'john@test.com' }),
          },
        },
      });

      const suggestion = builder.analyzeAndSuggest(entry, 'jest');

      const schemaAssertions = suggestion.assertions.filter(a => a.type === 'schema');
      expect(schemaAssertions.some(a => a.assertion.includes('id'))).toBe(true);
      expect(schemaAssertions.some(a => a.assertion.includes('name'))).toBe(true);
    });

    it('should detect ID fields with high confidence', () => {
      const entry = createEntry({
        response: {
          ...createEntry().response,
          content: {
            size: 50,
            mimeType: 'application/json',
            text: JSON.stringify({ id: 42, user_id: 'abc' }),
          },
        },
      });

      const suggestion = builder.analyzeAndSuggest(entry, 'jest');

      const idAssertions = suggestion.assertions.filter(a => a.category === 'Identifiers');
      expect(idAssertions.length).toBeGreaterThan(0);
    });

    it('should detect email field pattern', () => {
      const entry = createEntry({
        response: {
          ...createEntry().response,
          content: {
            size: 50,
            mimeType: 'application/json',
            text: JSON.stringify({ email: 'test@example.com' }),
          },
        },
      });

      const suggestion = builder.analyzeAndSuggest(entry, 'jest');

      const emailAssertions = suggestion.assertions.filter(a => a.category === 'Data Validation');
      expect(emailAssertions.some(a => a.description.includes('email'))).toBe(true);
    });

    it('should detect non-negative constraint on price/count fields', () => {
      const entry = createEntry({
        response: {
          ...createEntry().response,
          content: {
            size: 50,
            mimeType: 'application/json',
            text: JSON.stringify({ price: 29.99, count: 5 }),
          },
        },
      });

      const suggestion = builder.analyzeAndSuggest(entry, 'jest');

      const businessAssertions = suggestion.assertions.filter(a => a.category === 'Business Logic');
      expect(businessAssertions.some(a => a.description.includes('non-negative'))).toBe(true);
    });

    it('should detect login endpoint pattern', () => {
      const entry = createEntry({
        request: {
          ...createEntry().request,
          method: 'POST',
          url: 'https://api.example.com/auth/login',
        },
        response: {
          ...createEntry().response,
          content: {
            size: 50,
            mimeType: 'application/json',
            text: JSON.stringify({ token: 'abc123' }),
          },
        },
      });

      const suggestion = builder.analyzeAndSuggest(entry, 'jest');

      const authAssertions = suggestion.assertions.filter(a => a.category === 'Authentication');
      expect(authAssertions.length).toBeGreaterThan(0);
    });

    it('should detect list/collection endpoint pattern', () => {
      const entry = createEntry({
        request: {
          ...createEntry().request,
          url: 'https://api.example.com/users',
          method: 'GET',
        },
      });

      const suggestion = builder.analyzeAndSuggest(entry, 'jest');

      const apiPatternAssertions = suggestion.assertions.filter(a => a.category === 'API Pattern');
      expect(apiPatternAssertions.length).toBeGreaterThan(0);
    });

    it('should detect error response pattern', () => {
      const entry = createEntry({
        response: {
          ...createEntry().response,
          status: 400,
          content: {
            size: 50,
            mimeType: 'application/json',
            text: JSON.stringify({ error: 'Bad Request', message: 'Invalid input' }),
          },
        },
      });

      const suggestion = builder.analyzeAndSuggest(entry, 'jest');

      const errorAssertions = suggestion.assertions.filter(a => a.category === 'Error Handling');
      expect(errorAssertions.length).toBeGreaterThan(0);
    });

    it('should always include data security assertions', () => {
      const entry = createEntry();

      const suggestion = builder.analyzeAndSuggest(entry, 'jest');

      const securityAssertions = suggestion.assertions.filter(a => a.category === 'Data Security');
      expect(securityAssertions.length).toBeGreaterThan(0);
    });

    it('should sort assertions by confidence (descending)', () => {
      const entry = createEntry();

      const suggestion = builder.analyzeAndSuggest(entry, 'jest');

      for (let i = 1; i < suggestion.assertions.length; i++) {
        expect(suggestion.assertions[i - 1].confidence).toBeGreaterThanOrEqual(
          suggestion.assertions[i].confidence
        );
      }
    });

    it('should calculate summary correctly', () => {
      const entry = createEntry();

      const suggestion = builder.analyzeAndSuggest(entry, 'jest');

      expect(suggestion.summary.total).toBe(suggestion.assertions.length);
      expect(suggestion.summary.averageConfidence).toBeGreaterThan(0);
      expect(Object.keys(suggestion.summary.byType).length).toBeGreaterThan(0);
      expect(Object.keys(suggestion.summary.bySeverity).length).toBeGreaterThan(0);
    });
  });

  describe('framework-specific formatting', () => {
    it('should format assertions for jest', () => {
      const entry = createEntry();

      const suggestion = builder.analyzeAndSuggest(entry, 'jest');

      expect(suggestion.assertions[0].assertion).toContain('expect(');
      expect(suggestion.assertions[0].assertion).toContain(');');
    });

    it('should format assertions for playwright', () => {
      const entry = createEntry();

      const suggestion = builder.analyzeAndSuggest(entry, 'playwright');

      expect(suggestion.assertions[0].assertion).toContain('expect(');
    });

    it('should format assertions for cypress with chai syntax', () => {
      const entry = createEntry();

      const suggestion = builder.analyzeAndSuggest(entry, 'cypress');

      const statusAssertion = suggestion.assertions.find(a => a.assertion.includes('to.equal'));
      expect(statusAssertion).toBeDefined();
    });
  });

  describe('generateAssertionCode', () => {
    it('should generate code grouped by category', () => {
      const entry = createEntry();
      const suggestion = builder.analyzeAndSuggest(entry, 'jest');

      const code = builder.generateAssertionCode(suggestion, 'jest');

      expect(code).toContain('Smart Assertions for');
      expect(code).toContain('confidence');
    });
  });
});
