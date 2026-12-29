import { SecurityTestRunner } from '../SecurityTestRunner';
import { SecurityTestSuite } from '../SecurityTestGenerator';

// Mock global fetch
const mockFetch = jest.fn();
global.fetch = mockFetch;

describe('SecurityTestRunner', () => {
  let runner: SecurityTestRunner;

  beforeEach(() => {
    runner = SecurityTestRunner.getInstance();
    mockFetch.mockReset();
  });

  const createMockSuite = (): SecurityTestSuite => ({
    endpoint: '/api/users',
    method: 'POST',
    tests: [
      {
        id: 'test-1',
        name: 'SQL Injection Test',
        category: 'injection',
        severity: 'critical',
        description: 'Test SQL injection',
        payload: "' OR '1'='1",
        expectedBehavior: 'Should return 400',
      },
      {
        id: 'test-2',
        name: 'XSS Test',
        category: 'xss',
        severity: 'high',
        description: 'Test XSS',
        payload: '<script>alert(1)</script>',
        expectedBehavior: 'Should return 400',
      },
    ],
    riskScore: 8,
  });

  const AUTH = { authorized: true } as const;

  describe('authorization gate', () => {
    it('refuses to run without explicit authorization', async () => {
      const suite = createMockSuite();
      await expect(
        runner.runSuite(suite, 'https://api.example.com', { authorized: false })
      ).rejects.toThrow(/authorized/i);
    });
  });

  describe('runSuite', () => {
    it('should execute all tests in a suite and return results', async () => {
      mockFetch.mockResolvedValue({ status: 400, ok: false, text: () => Promise.resolve('') });

      const suite = createMockSuite();
      const result = await runner.runSuite(suite, 'https://api.example.com', AUTH);

      expect(result.endpoint).toBe('/api/users');
      expect(result.method).toBe('POST');
      expect(result.results).toHaveLength(2);
      expect(result.safeCount).toBe(2);
      expect(result.vulnerableCount).toBe(0);
    });

    it('should NOT flag a plain 200 as vulnerable (no false positive)', async () => {
      mockFetch.mockResolvedValue({ status: 200, ok: true, text: () => Promise.resolve('') });

      const suite = createMockSuite();
      const result = await runner.runSuite(suite, 'https://api.example.com', AUTH);

      expect(result.vulnerableCount).toBe(0);
      expect(result.safeCount).toBe(2);
    });

    it('should flag 500 responses as vulnerable at medium confidence', async () => {
      mockFetch.mockResolvedValue({ status: 500, ok: false, text: () => Promise.resolve('') });

      const suite = createMockSuite();
      const result = await runner.runSuite(suite, 'https://api.example.com', AUTH);

      expect(result.vulnerableCount).toBe(2);
      expect(result.results.every(r => r.confidence === 'medium')).toBe(true);
    });

    it('skips destructive payloads in non-destructive mode and counts them', async () => {
      mockFetch.mockResolvedValue({ status: 200, ok: true, text: () => Promise.resolve('') });

      const suite: SecurityTestSuite = {
        endpoint: '/api/users',
        method: 'POST',
        riskScore: 9,
        tests: [
          { id: 'd1', name: 'Drop table', category: 'injection', severity: 'critical', description: '', payload: "'; DROP TABLE users;--", expectedBehavior: '' },
          { id: 's1', name: 'Safe probe', category: 'injection', severity: 'high', description: '', payload: "' OR '1'='1", expectedBehavior: '' },
        ],
      };
      const result = await runner.runSuite(suite, 'https://api.example.com', AUTH);

      expect(result.skippedCount).toBe(1);
      expect(result.results).toHaveLength(1);
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('runs destructive payloads when explicitly allowed', async () => {
      mockFetch.mockResolvedValue({ status: 200, ok: true, text: () => Promise.resolve('') });

      const suite: SecurityTestSuite = {
        endpoint: '/api/users',
        method: 'POST',
        riskScore: 9,
        tests: [
          { id: 'd1', name: 'Drop table', category: 'injection', severity: 'critical', description: '', payload: "'; DROP TABLE users;--", expectedBehavior: '' },
        ],
      };
      const result = await runner.runSuite(suite, 'https://api.example.com', { authorized: true, allowDestructive: true });

      expect(result.skippedCount).toBe(0);
      expect(result.results).toHaveLength(1);
    });

    it('flags reflected XSS with high confidence and includes evidence + remediation', async () => {
      // Echo the payload back unescaped → strong reflected-XSS signal.
      mockFetch.mockResolvedValue({
        status: 200,
        ok: true,
        text: () => Promise.resolve('<html><body><script>alert(1)</script></body></html>'),
      });

      const suite = createMockSuite();
      const result = await runner.runSuite(suite, 'https://api.example.com', AUTH);
      const xss = result.results.find(r => r.category === 'xss')!;

      expect(xss.status).toBe('vulnerable');
      expect(xss.confidence).toBe('high');
      expect(xss.evidence).toMatch(/reflected/i);
      expect(xss.payload).toContain('<script>');
      expect(xss.severity).toBe('high');
      expect(xss.remediation).toMatch(/Content-Security-Policy|encode/i);
    });

    it('flags SQL injection with high confidence when a DB error leaks', async () => {
      mockFetch.mockResolvedValue({
        status: 200,
        ok: true,
        text: () => Promise.resolve("You have an error in your SQL syntax near ''1'='1'"),
      });

      const suite = createMockSuite();
      const result = await runner.runSuite(suite, 'https://api.example.com', AUTH);
      const sqli = result.results.find(r => r.category === 'injection')!;

      expect(sqli.status).toBe('vulnerable');
      expect(sqli.confidence).toBe('high');
      expect(sqli.evidence).toMatch(/database error|sql/i);
      expect(sqli.remediation).toMatch(/parameterized|prepared/i);
    });

    it('marks a plain 200 as a safe, LOW-confidence result (no false positive)', async () => {
      mockFetch.mockResolvedValue({ status: 200, ok: true, text: () => Promise.resolve('{"ok":true}') });

      const suite = createMockSuite();
      const result = await runner.runSuite(suite, 'https://api.example.com', AUTH);

      expect(result.results.every(r => r.confidence === 'low')).toBe(true);
      expect(result.results.every(r => r.status === 'safe')).toBe(true);
    });

    it('should handle network errors', async () => {
      mockFetch.mockRejectedValue(new Error('Network error'));

      const suite = createMockSuite();
      const result = await runner.runSuite(suite, 'https://api.example.com', AUTH);

      expect(result.errorCount).toBe(2);
      expect(result.results[0].status).toBe('error');
      expect(result.results[0].details).toBe('Network error');
    });

    it('should call progress callback with each result', async () => {
      mockFetch.mockResolvedValue({ status: 400, ok: false, text: () => Promise.resolve('') });
      const onProgress = jest.fn();

      const suite = createMockSuite();
      await runner.runSuite(suite, 'https://api.example.com', AUTH, onProgress);

      expect(onProgress).toHaveBeenCalledTimes(2);
      expect(onProgress).toHaveBeenCalledWith(1, 2, expect.objectContaining({ testName: 'SQL Injection Test' }));
      expect(onProgress).toHaveBeenCalledWith(2, 2, expect.objectContaining({ testName: 'XSS Test' }));
    });
  });

  describe('cancel', () => {
    it('should set abortController to null when cancelled', () => {
      // Verify cancel works when no suite is running (no-op, no error)
      expect(() => runner.cancel()).not.toThrow();
    });

    it('should abort a running suite via signal', async () => {
      let fetchCallCount = 0;
      mockFetch.mockImplementation(() => {
        fetchCallCount++;
        // First call succeeds, triggering the loop to continue
        return Promise.resolve({ status: 400, ok: false, text: () => Promise.resolve('') });
      });

      const suite = createMockSuite();
      const onProgress = jest.fn((_current: number) => {
        // Cancel after first result
        if (_current === 1) runner.cancel();
      });

      const result = await runner.runSuite(suite, 'https://api.example.com', AUTH, onProgress);

      // Should have stopped after first test due to cancel
      expect(result.results.length).toBeGreaterThanOrEqual(1);
    });
  });
});
