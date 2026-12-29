import { DataMaskingService } from '../DataMaskingService';
import { NetworkRequest } from '@/types';

describe('DataMaskingService', () => {
  let masker: DataMaskingService;

  beforeEach(() => {
    masker = DataMaskingService.getInstance();
  });

  const createRequest = (overrides: Partial<NetworkRequest> = {}): NetworkRequest => ({
    id: 'r1',
    url: 'https://api.example.com/data',
    method: 'GET',
    type: 'Fetch',
    timestamp: Date.now(),
    ...overrides,
  });

  describe('maskRequest', () => {
    it('should mask email addresses in request body', () => {
      const request = createRequest({
        requestBody: { email: 'john@example.com', name: 'John' },
      });

      const masked = masker.maskRequest(request);

      expect(JSON.stringify(masked.requestBody)).toContain('***EMAIL***');
      expect(JSON.stringify(masked.requestBody)).not.toContain('john@example.com');
    });

    it('should mask authorization headers', () => {
      const request = createRequest({
        requestHeaders: {
          Authorization: 'Bearer secret-token-123',
          'Content-Type': 'application/json',
        },
      });

      const masked = masker.maskRequest(request);

      // The scheme isn't secret, and generated tests need it.
      expect(masked.requestHeaders!['Authorization']).toBe('Bearer ***MASKED***');
      expect(masked.requestHeaders!['Content-Type']).toBe('application/json');
    });

    it('should mask sensitive keys in body objects', () => {
      const request = createRequest({
        requestBody: { password: 'mySecret123', username: 'admin' },
      });

      const masked = masker.maskRequest(request);

      expect(masked.requestBody.password).toBe('***MASKED***');
    });

    it('should mask JWT tokens in response body', () => {
      const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U'; // gitleaks:allow (made-up value)
      const request = createRequest({
        responseBody: `Token: ${jwt}`,
      });

      const masked = masker.maskRequest(request);

      expect(masked.responseBody).toContain('***JWT***');
      expect(masked.responseBody).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    });

    it('should mask SSN patterns (with phone masking disabled)', () => {
      const request = createRequest({
        responseBody: 'SSN is 123-45-6789',
      });

      const masked = masker.maskRequest(request, { maskPhones: false });

      expect(masked.responseBody).toContain('***SSN***');
      expect(masked.responseBody).not.toContain('123-45-6789');
    });

    it('should mask credit card numbers (with phone masking disabled)', () => {
      const request = createRequest({
        responseBody: 'Card: 4111 1111 1111 1111',
      });

      const masked = masker.maskRequest(request, { maskPhones: false });

      expect(masked.responseBody).toContain('***CARD***');
    });

    it('should mask IP addresses but preserve localhost (with phone masking disabled)', () => {
      const request = createRequest({
        responseBody: 'Server: 192.168.1.100, localhost: 127.0.0.1',
      });

      const masked = masker.maskRequest(request, { maskPhones: false });

      expect(masked.responseBody).toContain('***IP***');
      expect(masked.responseBody).toContain('127.0.0.1');
    });

    it('should mask UUIDs (with phone masking disabled)', () => {
      const request = createRequest({
        responseBody: 'ID: a1b2c3d4-e5f6-7890-abcd-ef1234567890',
      });

      const masked = masker.maskRequest(request, { maskPhones: false });

      expect(masked.responseBody).toContain('***UUID***');
    });

    it('should mask sensitive URL query parameters', () => {
      const request = createRequest({
        url: 'https://api.example.com/data?api_key=secret123&page=1',
      });

      const masked = masker.maskRequest(request);

      expect(masked.url).toContain('***MASKED***');
      expect(masked.url).not.toContain('secret123');
    });

    it('should respect masking options when specific types are disabled', () => {
      const request = createRequest({
        responseBody: 'Email: john@example.com, SSN: 123-45-6789',
      });

      // Disable both email and phone masking to test SSN masking specifically
      const masked = masker.maskRequest(request, { maskEmails: false, maskPhones: false });

      expect(masked.responseBody).toContain('john@example.com');
      expect(masked.responseBody).toContain('***SSN***');
    });

    it('should handle nested objects in body', () => {
      const request = createRequest({
        requestBody: {
          user: {
            email: 'deep@nested.com',
            credentials: { password: 'secret' },
          },
        },
      });

      const masked = masker.maskRequest(request);

      expect(masked.requestBody.user.credentials.password).toBe('***MASKED***');
    });

    it('should handle arrays in body', () => {
      const request = createRequest({
        requestBody: [
          { token: 'abc123' },
          { token: 'def456' },
        ],
      });

      const masked = masker.maskRequest(request);

      expect(masked.requestBody[0].token).toBe('***MASKED***');
      expect(masked.requestBody[1].token).toBe('***MASKED***');
    });
  });

  describe('detectSensitiveData', () => {
    it('should detect emails in text', () => {
      const report = masker.detectSensitiveData('Contact us at admin@company.com');

      expect(report.hasSensitiveData).toBe(true);
      expect(report.types).toContain('email');
      expect(report.count).toBeGreaterThan(0);
    });

    it('should detect multiple types of sensitive data', () => {
      const text = 'Email: test@test.com, SSN: 123-45-6789, UUID: a1b2c3d4-e5f6-7890-abcd-ef1234567890';
      const report = masker.detectSensitiveData(text);

      expect(report.hasSensitiveData).toBe(true);
      expect(report.types).toContain('email');
      expect(report.types).toContain('ssn');
      expect(report.types).toContain('uuid');
    });

    it('should return empty report for clean text', () => {
      const report = masker.detectSensitiveData('Hello world, this is normal text.');

      expect(report.hasSensitiveData).toBe(false);
      expect(report.count).toBe(0);
    });

    it('should include location information', () => {
      const report = masker.detectSensitiveData('Email is test@example.com here');

      expect(report.locations.length).toBeGreaterThan(0);
      expect(report.locations[0]).toHaveProperty('type');
      expect(report.locations[0]).toHaveProperty('start');
      expect(report.locations[0]).toHaveProperty('end');
      expect(report.locations[0]).toHaveProperty('preview');
    });
  });

  describe('JSON and form text', () => {
    const mask = (requestBody: string) => DataMaskingService.getInstance().maskRequest({
      id: '1', url: 'https://api.example.test/x', method: 'POST', type: 'Fetch', timestamp: 0, requestBody,
    } as any).requestBody as string;

    it('hides secrets by field name and keeps the JSON valid', () => {
      const body = JSON.parse(mask('{"email":"a@b.test","password":"hunter2","quantity":3,"active":true}'));
      expect(body.password).toBe('***MASKED***');
      expect(body).toMatchObject({ quantity: 3, active: true });
    });
    it('hides secrets in form text', () => expect(mask('user=ann&password=hunter2')).not.toContain('hunter2'));
    it.each(['token_type', 'author', 'tokens_limit'])('leaves %s alone', (key) => expect(JSON.parse(mask(JSON.stringify({ [key]: 'plain' })))[key]).toBe('plain'));
  });
});
