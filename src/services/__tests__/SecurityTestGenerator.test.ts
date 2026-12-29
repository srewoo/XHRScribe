import { SecurityTestGenerator } from '../SecurityTestGenerator';
import { RecordingSession, NetworkRequest } from '@/types';

describe('SecurityTestGenerator', () => {
  let generator: SecurityTestGenerator;

  beforeEach(() => {
    generator = SecurityTestGenerator.getInstance();
  });

  const createRequest = (overrides: Partial<NetworkRequest> = {}): NetworkRequest => ({
    id: 'r1',
    url: 'https://api.example.com/data',
    method: 'GET',
    type: 'Fetch',
    timestamp: Date.now(),
    ...overrides,
  });

  const createSession = (requests: Partial<NetworkRequest>[]): RecordingSession => ({
    id: 'test-session',
    name: 'Test Session',
    startTime: Date.now(),
    requests: requests.map((r, i) => createRequest({ id: `r${i}`, ...r })),
    tabId: 1,
    url: 'https://api.example.com',
    status: 'stopped',
  });

  describe('generateSecurityTests', () => {
    it('should generate SQL injection tests for POST requests with body', () => {
      const session = createSession([
        {
          url: 'https://api.example.com/users',
          method: 'POST',
          requestBody: { name: 'John', email: 'john@test.com' },
        },
      ]);

      const suites = generator.generateSecurityTests(session);

      expect(suites.length).toBe(1);
      const injectionTests = suites[0].tests.filter(t => t.category === 'injection');
      expect(injectionTests.length).toBeGreaterThan(0);
      expect(injectionTests[0].severity).toBe('critical');
    });

    it('should generate XSS tests for POST requests', () => {
      const session = createSession([
        {
          url: 'https://api.example.com/comments',
          method: 'POST',
          requestBody: { comment: 'Hello world' },
        },
      ]);

      const suites = generator.generateSecurityTests(session);
      const xssTests = suites[0].tests.filter(t => t.category === 'xss');

      expect(xssTests.length).toBeGreaterThan(0);
      expect(xssTests.some(t => t.name.includes('Script tag'))).toBe(true);
    });

    it('should generate auth tests for login endpoints', () => {
      const session = createSession([
        {
          url: 'https://api.example.com/auth/login',
          method: 'POST',
          requestBody: { username: 'user', password: 'pass' },
        },
      ]);

      const suites = generator.generateSecurityTests(session);
      const authTests = suites[0].tests.filter(t => t.category === 'broken_auth');

      expect(authTests.length).toBeGreaterThan(0);
      expect(authTests.some(t => t.name.includes('Brute Force'))).toBe(true);
    });

    it('should generate JWT auth tests when Bearer token present', () => {
      const session = createSession([
        {
          url: 'https://api.example.com/protected',
          method: 'GET',
          requestHeaders: { authorization: 'Bearer jwt-token-here' },
        },
      ]);

      const suites = generator.generateSecurityTests(session);
      const authTests = suites[0].tests.filter(t => t.category === 'broken_auth');

      expect(authTests.some(t => t.name.includes('Expired Token'))).toBe(true);
      expect(authTests.some(t => t.name.includes('Missing Token'))).toBe(true);
    });

    it('should generate IDOR tests for endpoints with resource IDs', () => {
      const session = createSession([
        {
          url: 'https://api.example.com/users/12345',
          method: 'GET',
        },
      ]);

      const suites = generator.generateSecurityTests(session);
      const accessTests = suites[0].tests.filter(t => t.category === 'broken_access');

      expect(accessTests.some(t => t.name.includes('IDOR'))).toBe(true);
    });

    it('should generate sensitive data tests', () => {
      const session = createSession([
        {
          url: 'https://api.example.com/users',
          method: 'GET',
        },
      ]);

      const suites = generator.generateSecurityTests(session);
      const sensitiveTests = suites[0].tests.filter(t => t.category === 'sensitive_data');

      expect(sensitiveTests.length).toBeGreaterThan(0);
    });

    it('should detect sensitive data in response body', () => {
      const session = createSession([
        {
          url: 'https://api.example.com/users',
          method: 'GET',
          responseBody: { name: 'John', password: 'secret' },
        },
      ]);

      const suites = generator.generateSecurityTests(session);
      const sensitiveTests = suites[0].tests.filter(t => t.category === 'sensitive_data');

      expect(sensitiveTests.some(t => t.name.includes('Sensitive Data in Response'))).toBe(true);
    });

    it('should generate rate limiting tests', () => {
      const session = createSession([
        { url: 'https://api.example.com/api/data', method: 'GET' },
      ]);

      const suites = generator.generateSecurityTests(session);
      const rateLimitTests = suites[0].tests.filter(
        t => t.category === 'security_misconfig' && t.name.includes('Rate Limit')
      );

      expect(rateLimitTests.length).toBeGreaterThan(0);
    });

    it('should generate CORS tests', () => {
      const session = createSession([
        { url: 'https://api.example.com/api/data', method: 'GET' },
      ]);

      const suites = generator.generateSecurityTests(session);
      const corsTests = suites[0].tests.filter(t => t.name.includes('CORS'));

      expect(corsTests.length).toBeGreaterThan(0);
    });

    it('should generate input validation tests for requests with body', () => {
      const session = createSession([
        {
          url: 'https://api.example.com/data',
          method: 'POST',
          requestBody: { field: 'value' },
        },
      ]);

      const suites = generator.generateSecurityTests(session);
      const inputTests = suites[0].tests.filter(t => t.name.includes('Large Payload'));

      expect(inputTests.length).toBe(1);
    });

    it('should calculate risk score for a suite', () => {
      const session = createSession([
        {
          url: 'https://api.example.com/auth/login',
          method: 'POST',
          requestBody: { username: 'user', password: 'pass' },
        },
      ]);

      const suites = generator.generateSecurityTests(session);

      expect(suites[0].riskScore).toBeGreaterThan(0);
      expect(suites[0].riskScore).toBeLessThanOrEqual(100);
    });

    it('should generate recommendations based on test categories', () => {
      const session = createSession([
        {
          url: 'https://api.example.com/users',
          method: 'POST',
          requestBody: { name: 'test' },
        },
      ]);

      const suites = generator.generateSecurityTests(session);

      expect(suites[0].recommendations.length).toBeGreaterThan(0);
    });

    it('should include OWASP references', () => {
      const session = createSession([
        {
          url: 'https://api.example.com/data',
          method: 'POST',
          requestBody: { input: 'test' },
        },
      ]);

      const suites = generator.generateSecurityTests(session);
      const testsWithOwasp = suites[0].tests.filter(t => t.owaspReference);

      expect(testsWithOwasp.length).toBeGreaterThan(0);
    });
  });

  describe('generateSecurityTestCode', () => {
    it('should generate valid jest test code', () => {
      const session = createSession([
        {
          url: 'https://api.example.com/users',
          method: 'POST',
          requestBody: { name: 'test' },
        },
      ]);

      const suites = generator.generateSecurityTests(session);
      const code = generator.generateSecurityTestCode(suites[0], 'jest');

      expect(code).toContain('describe(');
      expect(code).toContain('test(');
      expect(code).toContain('expect(');
      expect(code).toContain('Security Tests');
    });

    it('should generate playwright test code', () => {
      const session = createSession([
        {
          url: 'https://api.example.com/users',
          method: 'POST',
          requestBody: { name: 'test' },
        },
      ]);

      const suites = generator.generateSecurityTests(session);
      const code = generator.generateSecurityTestCode(suites[0], 'playwright');

      expect(code).toContain("import { test, expect } from '@playwright/test'");
    });

    it('should include recommendations as comments', () => {
      const session = createSession([
        {
          url: 'https://api.example.com/users',
          method: 'POST',
          requestBody: { name: 'test' },
        },
      ]);

      const suites = generator.generateSecurityTests(session);
      const code = generator.generateSecurityTestCode(suites[0], 'jest');

      expect(code).toContain('Security Recommendations');
    });
  });
});
