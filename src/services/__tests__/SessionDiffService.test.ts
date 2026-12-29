import { SessionDiffService } from '../SessionDiffService';
import { RecordingSession } from '@/types';

describe('SessionDiffService', () => {
  let differ: SessionDiffService;

  beforeEach(() => {
    differ = SessionDiffService.getInstance();
  });

  const createSession = (id: string, requests: any[]): RecordingSession => ({
    id,
    name: `Session ${id}`,
    startTime: Date.now(),
    requests: requests.map((r, i) => ({
      id: `r${i}`,
      type: 'Fetch' as const,
      timestamp: Date.now(),
      ...r,
    })),
    tabId: 1,
    url: 'https://api.example.com',
    status: 'stopped' as const,
  });

  describe('diff', () => {
    it('should detect added endpoints', () => {
      const sessionA = createSession('a', [
        { url: 'https://api.example.com/users', method: 'GET', status: 200 },
      ]);
      const sessionB = createSession('b', [
        { url: 'https://api.example.com/users', method: 'GET', status: 200 },
        { url: 'https://api.example.com/orders', method: 'GET', status: 200 },
      ]);

      const result = differ.diff(sessionA, sessionB);

      expect(result.added.length).toBe(1);
      expect(result.added[0].path).toContain('orders');
      expect(result.summary.added).toBe(1);
    });

    it('should detect removed endpoints', () => {
      const sessionA = createSession('a', [
        { url: 'https://api.example.com/users', method: 'GET', status: 200 },
        { url: 'https://api.example.com/orders', method: 'GET', status: 200 },
      ]);
      const sessionB = createSession('b', [
        { url: 'https://api.example.com/users', method: 'GET', status: 200 },
      ]);

      const result = differ.diff(sessionA, sessionB);

      expect(result.removed.length).toBe(1);
      expect(result.removed[0].path).toContain('orders');
    });

    it('should detect modified endpoints with status code changes', () => {
      const sessionA = createSession('a', [
        { url: 'https://api.example.com/users', method: 'GET', status: 200 },
      ]);
      const sessionB = createSession('b', [
        { url: 'https://api.example.com/users', method: 'GET', status: 404 },
      ]);

      const result = differ.diff(sessionA, sessionB);

      expect(result.modified.length).toBe(1);
      expect(result.modified[0].changes?.statusCodeChanged).toBeDefined();
    });

    it('should detect modified endpoints with response schema changes', () => {
      const sessionA = createSession('a', [
        {
          url: 'https://api.example.com/users',
          method: 'GET',
          status: 200,
          responseBody: JSON.stringify({ id: 1, name: 'John' }),
        },
      ]);
      const sessionB = createSession('b', [
        {
          url: 'https://api.example.com/users',
          method: 'GET',
          status: 200,
          responseBody: JSON.stringify({ id: 1, name: 'John', email: 'j@test.com' }),
        },
      ]);

      const result = differ.diff(sessionA, sessionB);

      expect(result.modified.length).toBe(1);
      expect(result.modified[0].changes?.responseSchemaChanged?.addedKeys).toContain('email');
    });

    it('should detect unchanged endpoints', () => {
      const sessionA = createSession('a', [
        { url: 'https://api.example.com/users', method: 'GET', status: 200 },
      ]);
      const sessionB = createSession('b', [
        { url: 'https://api.example.com/users', method: 'GET', status: 200 },
      ]);

      const result = differ.diff(sessionA, sessionB);

      expect(result.unchanged.length).toBe(1);
    });

    it('should normalize numeric IDs in paths', () => {
      const sessionA = createSession('a', [
        { url: 'https://api.example.com/users/123', method: 'GET', status: 200 },
      ]);
      const sessionB = createSession('b', [
        { url: 'https://api.example.com/users/456', method: 'GET', status: 200 },
      ]);

      const result = differ.diff(sessionA, sessionB);

      // Both should normalize to /users/{id} and be "unchanged"
      expect(result.unchanged.length).toBe(1);
      expect(result.added.length).toBe(0);
    });

    it('should normalize UUIDs in paths', () => {
      const sessionA = createSession('a', [
        { url: 'https://api.example.com/items/a1b2c3d4-e5f6-7890-abcd-ef1234567890', method: 'GET', status: 200 },
      ]);
      const sessionB = createSession('b', [
        { url: 'https://api.example.com/items/99887766-5544-3322-1100-aabbccddeeff', method: 'GET', status: 200 },
      ]);

      const result = differ.diff(sessionA, sessionB);

      expect(result.unchanged.length).toBe(1);
    });

    it('should provide correct summary counts', () => {
      const sessionA = createSession('a', [
        { url: 'https://api.example.com/users', method: 'GET', status: 200 },
        { url: 'https://api.example.com/old', method: 'GET', status: 200 },
      ]);
      const sessionB = createSession('b', [
        { url: 'https://api.example.com/users', method: 'GET', status: 200 },
        { url: 'https://api.example.com/new', method: 'GET', status: 200 },
      ]);

      const result = differ.diff(sessionA, sessionB);

      expect(result.summary.total).toBe(3);
      expect(result.summary.added).toBe(1);
      expect(result.summary.removed).toBe(1);
      expect(result.summary.unchanged).toBe(1);
    });

    it('should handle empty sessions', () => {
      const sessionA = createSession('a', []);
      const sessionB = createSession('b', []);

      const result = differ.diff(sessionA, sessionB);

      expect(result.summary.total).toBe(0);
      expect(result.added.length).toBe(0);
      expect(result.removed.length).toBe(0);
    });

    it('should include session metadata in result', () => {
      const sessionA = createSession('a', []);
      const sessionB = createSession('b', []);

      const result = differ.diff(sessionA, sessionB);

      expect(result.sessionA.id).toBe('a');
      expect(result.sessionB.id).toBe('b');
    });
  });
});
