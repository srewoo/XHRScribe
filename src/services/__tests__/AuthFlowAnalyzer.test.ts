import { AuthFlowAnalyzer } from '../AuthFlowAnalyzer';
import { NetworkRequest } from '@/types';

describe('AuthFlowAnalyzer', () => {
  let analyzer: AuthFlowAnalyzer;

  beforeEach(() => {
    analyzer = AuthFlowAnalyzer.getInstance();
  });

  const createRequest = (overrides: Partial<NetworkRequest> = {}): NetworkRequest => ({
    id: 'r1',
    url: 'https://api.example.com/data',
    method: 'GET',
    type: 'Fetch',
    timestamp: Date.now(),
    ...overrides,
  });

  describe('analyzeAuthFlow', () => {
    it('should detect a login endpoint from URL pattern', () => {
      const requests: NetworkRequest[] = [
        createRequest({
          url: 'https://api.example.com/auth/login',
          method: 'POST',
          requestBody: JSON.stringify({ username: 'user', password: 'pass' }),
          responseBody: JSON.stringify({ access_token: 'abc123' }),
        }),
        createRequest({
          url: 'https://api.example.com/users',
          requestHeaders: { Authorization: 'Bearer abc123' },
        }),
      ];

      const flow = analyzer.analyzeAuthFlow(requests);

      expect(flow.loginEndpoint).toBeDefined();
      expect(flow.loginEndpoint?.url).toContain('login');
    });

    it('should detect token_based auth pattern', () => {
      const requests: NetworkRequest[] = [
        createRequest({
          url: 'https://api.example.com/users',
          requestHeaders: { Authorization: 'Bearer token123' },
        }),
      ];

      const flow = analyzer.analyzeAuthFlow(requests);

      expect(flow.authTokens.length).toBeGreaterThan(0);
      expect(flow.authTokens[0].type).toBe('bearer');
      expect(flow.authPattern).toBe('token_based');
    });

    it('should detect api_key auth pattern', () => {
      const requests: NetworkRequest[] = [
        createRequest({
          url: 'https://api.example.com/data',
          requestHeaders: { 'X-Api-Key': 'my-api-key-12345' }, // gitleaks:allow (made-up value)
        }),
      ];

      const flow = analyzer.analyzeAuthFlow(requests);

      expect(flow.authTokens.some(t => t.type === 'api_key')).toBe(true);
      expect(flow.authPattern).toBe('api_key');
    });

    it('should detect cookie_based auth pattern', () => {
      const requests: NetworkRequest[] = [
        createRequest({
          url: 'https://api.example.com/data',
          responseHeaders: { 'set-cookie': 'session_id=abc123; Path=/; HttpOnly' },
        }),
      ];

      const flow = analyzer.analyzeAuthFlow(requests);

      expect(flow.sessionCookies.length).toBeGreaterThan(0);
      expect(flow.authPattern).toBe('cookie_based');
    });

    it('should detect protected endpoints via Authorization header', () => {
      const requests: NetworkRequest[] = [
        createRequest({
          url: 'https://api.example.com/api/v1/user/profile',
          requestHeaders: { Authorization: 'Bearer token123' },
        }),
        createRequest({
          url: 'https://api.example.com/public',
        }),
      ];

      const flow = analyzer.analyzeAuthFlow(requests);

      expect(flow.protectedEndpoints.length).toBe(1);
      expect(flow.protectedEndpoints[0].url).toContain('profile');
    });

    it('should detect protected endpoints via 401/403 status', () => {
      const requests: NetworkRequest[] = [
        createRequest({ url: 'https://api.example.com/secret', status: 401 }),
        createRequest({ url: 'https://api.example.com/admin', status: 403 }),
      ];

      const flow = analyzer.analyzeAuthFlow(requests);

      expect(flow.protectedEndpoints.length).toBe(2);
    });

    it('should extract tokens from login response body', () => {
      const requests: NetworkRequest[] = [
        createRequest({
          url: 'https://api.example.com/auth/login',
          method: 'POST',
          requestBody: JSON.stringify({ email: 'test@test.com', password: 'pass' }),
          responseBody: JSON.stringify({ access_token: 'my-bearer-token', refresh_token: 'my-refresh' }),
        }),
      ];

      const flow = analyzer.analyzeAuthFlow(requests);

      expect(flow.authTokens.some(t => t.field === 'access_token')).toBe(true);
    });

    it('should detect MFA requirement', () => {
      const requests: NetworkRequest[] = [
        createRequest({ url: 'https://api.example.com/auth/mfa/verify', method: 'POST' }),
      ];

      const flow = analyzer.analyzeAuthFlow(requests);

      expect(flow.mfaRequired).toBe(true);
    });

    it('should detect CSRF protection via headers', () => {
      const requests: NetworkRequest[] = [
        createRequest({
          requestHeaders: { 'X-CSRF-Token': 'csrf-abc123' },
        }),
      ];

      const flow = analyzer.analyzeAuthFlow(requests);

      expect(flow.csrfProtection).toBeDefined();
      expect(flow.csrfProtection?.headerName).toBe('X-CSRF-Token');
    });

    it('should detect refresh token flow', () => {
      const requests: NetworkRequest[] = [
        createRequest({
          url: 'https://api.example.com/auth/refresh',
          method: 'POST',
          requestBody: 'refresh_token=my-refresh-token',
        }),
      ];

      const flow = analyzer.analyzeAuthFlow(requests);

      expect(flow.refreshToken).toBeDefined();
      expect(flow.refreshToken?.endpoint).toContain('refresh');
    });

    it('should detect OAuth flow', () => {
      const requests: NetworkRequest[] = [
        createRequest({
          url: 'https://api.example.com/oauth/authorize?scope=read+write&client_id=my-app',
          method: 'GET',
        }),
        createRequest({
          url: 'https://api.example.com/oauth/token',
          method: 'POST',
          requestBody: 'grant_type=authorization_code&code=abc',
        }),
      ];

      const flow = analyzer.analyzeAuthFlow(requests);

      expect(flow.oauthFlow).toBeDefined();
      expect(flow.oauthFlow?.scopes).toContain('read');
      expect(flow.oauthFlow?.clientId).toBe('my-app');
      expect(flow.authPattern).toBe('oauth2');
    });

    it('should extract JWT claims from bearer tokens', () => {
      // Create a fake JWT (header.payload.signature) with base64 payload
      const payload = btoa(JSON.stringify({ sub: '1234', exp: 9999999999, role: 'admin' }));
      const fakeJwt = `eyJhbGciOiJIUzI1NiJ9.${payload}.signature`;

      const requests: NetworkRequest[] = [
        createRequest({
          requestHeaders: { Authorization: `Bearer ${fakeJwt}` },
        }),
      ];

      const flow = analyzer.analyzeAuthFlow(requests);

      expect(flow.jwtClaims).toBeDefined();
      expect(flow.jwtClaims?.sub).toBe('1234');
      expect(flow.authPattern).toBe('jwt');
    });

    it('should determine session management type', () => {
      const requests: NetworkRequest[] = [
        createRequest({
          requestHeaders: { Authorization: 'Bearer token123' },
          responseHeaders: { 'set-cookie': 'auth_session=abc; Path=/' },
        }),
      ];

      const flow = analyzer.analyzeAuthFlow(requests);

      expect(flow.sessionManagement).toBe('hybrid');
    });
  });

  describe('generateAuthSetup', () => {
    it('should generate supertest auth setup for token-based auth', () => {
      const flow = analyzer.analyzeAuthFlow([
        createRequest({
          url: 'https://api.example.com/login',
          method: 'POST',
          requestBody: JSON.stringify({ username: 'user', password: 'pass' }),
          responseBody: JSON.stringify({ token: 'abc123' }),
        }),
      ]);

      const setup = analyzer.generateAuthSetup(flow, 'jest');

      expect(setup).toContain('authToken');
      expect(setup).toContain('beforeAll');
    });

    it('should return empty string when no login endpoint', () => {
      const flow = analyzer.analyzeAuthFlow([
        createRequest({ url: 'https://api.example.com/data' }),
      ]);

      const setup = analyzer.generateAuthSetup(flow, 'jest');

      expect(setup).toBe('');
    });
  });
});
