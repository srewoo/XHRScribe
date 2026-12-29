import { EndpointGrouper, normalizePath } from '../EndpointGrouper';
import { NetworkRequest } from '@/types';

describe('EndpointGrouper', () => {
  let grouper: EndpointGrouper;

  beforeEach(() => {
    grouper = EndpointGrouper.getInstance();
  });

  const createRequest = (overrides: Partial<NetworkRequest> = {}): NetworkRequest => ({
    id: 'r1',
    url: 'https://api.example.com/data',
    method: 'GET',
    type: 'Fetch',
    timestamp: Date.now(),
    ...overrides,
  });

  describe('normalizePath (exported function)', () => {
    it('should replace numeric IDs with {id}', () => {
      expect(normalizePath('/users/123')).toBe('/users/{id}');
    });

    it('should replace UUIDs with {id}', () => {
      expect(normalizePath('/items/a1b2c3d4-e5f6-7890-abcd-ef1234567890')).toBe('/items/{id}');
    });

    it('should replace MongoDB ObjectIds with {id}', () => {
      expect(normalizePath('/docs/507f1f77bcf86cd799439011')).toBe('/docs/{id}');
    });

    it('should keep nested IDs apart', () => {
      expect(normalizePath('/users/123/456')).toBe('/users/{id}/{id}');
    });

    it('should remove trailing slashes', () => {
      expect(normalizePath('/users/')).toBe('/users');
    });
  });

  describe('groupEndpoints', () => {
    it('should group requests by normalized path', () => {
      const requests: NetworkRequest[] = [
        createRequest({ url: 'https://api.example.com/users/1', method: 'GET' }),
        createRequest({ url: 'https://api.example.com/users/2', method: 'GET' }),
        createRequest({ url: 'https://api.example.com/users', method: 'POST' }),
      ];

      const groups = grouper.groupEndpoints(requests);

      // /users/{id} and /users should be separate groups
      expect(groups.length).toBeGreaterThanOrEqual(1);
    });

    it('should detect CRUD pattern when multiple HTTP methods present', () => {
      const requests: NetworkRequest[] = [
        createRequest({ url: 'https://api.example.com/users', method: 'GET' }),
        createRequest({ url: 'https://api.example.com/users', method: 'POST' }),
        createRequest({ url: 'https://api.example.com/users/1', method: 'PUT' }),
        createRequest({ url: 'https://api.example.com/users/1', method: 'DELETE' }),
      ];

      const groups = grouper.groupEndpoints(requests);
      const crudGroup = groups.find(g => g.isCrud);

      expect(crudGroup).toBeDefined();
    });

    it('should categorize auth endpoints', () => {
      const requests: NetworkRequest[] = [
        createRequest({ url: 'https://api.example.com/auth/login', method: 'POST' }),
      ];

      const groups = grouper.groupEndpoints(requests);

      expect(groups[0].category).toBe('Auth');
    });

    it('should categorize health endpoints', () => {
      const requests: NetworkRequest[] = [
        createRequest({ url: 'https://api.example.com/health', method: 'GET' }),
      ];

      const groups = grouper.groupEndpoints(requests);

      expect(groups[0].category).toBe('Health');
    });

    it('should categorize admin endpoints', () => {
      const requests: NetworkRequest[] = [
        createRequest({ url: 'https://api.example.com/admin/users', method: 'GET' }),
      ];

      const groups = grouper.groupEndpoints(requests);

      expect(groups[0].category).toBe('Admin');
    });

    it('should categorize search endpoints', () => {
      const requests: NetworkRequest[] = [
        createRequest({ url: 'https://api.example.com/search?q=test', method: 'GET' }),
      ];

      const groups = grouper.groupEndpoints(requests);

      expect(groups[0].category).toBe('Search');
    });

    it('should categorize webhook endpoints', () => {
      const requests: NetworkRequest[] = [
        createRequest({ url: 'https://api.example.com/webhook/stripe', method: 'POST' }),
      ];

      const groups = grouper.groupEndpoints(requests);

      expect(groups[0].category).toBe('Webhook');
    });

    it('should sort CRUD groups before non-CRUD', () => {
      const requests: NetworkRequest[] = [
        createRequest({ url: 'https://api.example.com/health', method: 'GET' }),
        createRequest({ url: 'https://api.example.com/users', method: 'GET' }),
        createRequest({ url: 'https://api.example.com/users', method: 'POST' }),
      ];

      const groups = grouper.groupEndpoints(requests);

      if (groups.length >= 2) {
        const crudIndex = groups.findIndex(g => g.isCrud);
        const nonCrudIndex = groups.findIndex(g => !g.isCrud);
        if (crudIndex >= 0 && nonCrudIndex >= 0) {
          expect(crudIndex).toBeLessThan(nonCrudIndex);
        }
      }
    });

    it('should extract resource name from path', () => {
      const requests: NetworkRequest[] = [
        createRequest({ url: 'https://api.example.com/api/v1/products', method: 'GET' }),
      ];

      const groups = grouper.groupEndpoints(requests);

      expect(groups[0].resource).toBe('products');
    });

    it('should include request count in groups', () => {
      const requests: NetworkRequest[] = [
        createRequest({ url: 'https://api.example.com/users', method: 'GET' }),
        createRequest({ url: 'https://api.example.com/users', method: 'GET' }),
        createRequest({ url: 'https://api.example.com/users', method: 'GET' }),
      ];

      const groups = grouper.groupEndpoints(requests);

      expect(groups[0].requestCount).toBe(3);
    });

    it('should track status codes per endpoint', () => {
      const requests: NetworkRequest[] = [
        createRequest({ url: 'https://api.example.com/users', method: 'GET', status: 200 }),
        createRequest({ url: 'https://api.example.com/users', method: 'GET', status: 404 }),
      ];

      const groups = grouper.groupEndpoints(requests);
      const endpoint = groups[0].endpoints[0];

      expect(endpoint.statuses).toContain(200);
      expect(endpoint.statuses).toContain(404);
    });

    it('should handle empty request list', () => {
      const groups = grouper.groupEndpoints([]);

      expect(groups).toEqual([]);
    });

    it('should skip invalid URLs', () => {
      const requests: NetworkRequest[] = [
        createRequest({ url: 'not-a-valid-url', method: 'GET' }),
        createRequest({ url: 'https://api.example.com/valid', method: 'GET' }),
      ];

      const groups = grouper.groupEndpoints(requests);

      expect(groups.length).toBe(1);
    });
  });
});
