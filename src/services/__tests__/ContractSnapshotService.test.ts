import { ContractSnapshotService } from '../ContractSnapshotService';
import { RecordingSession } from '@/types';

describe('ContractSnapshotService', () => {
  let service: ContractSnapshotService;

  beforeEach(() => {
    service = ContractSnapshotService.getInstance();
    (chrome.storage.local.get as jest.Mock).mockResolvedValue({});
    (chrome.storage.local.set as jest.Mock).mockResolvedValue(undefined);
  });

  describe('extractSchema', () => {
    it('should extract types from a flat object', () => {
      const schema = service.extractSchema({ name: 'John', age: 30, active: true });
      expect(schema.name).toEqual({ type: 'string' });
      expect(schema.age).toEqual({ type: 'number' });
      expect(schema.active).toEqual({ type: 'boolean' });
    });

    it('should handle nested objects', () => {
      const schema = service.extractSchema({ user: { name: 'John' } });
      expect(schema.user.type).toBe('object');
      expect(schema.user.children).toEqual({ name: { type: 'string' } });
    });

    it('should handle arrays with element schemas', () => {
      const schema = service.extractSchema({ items: [{ id: 1 }] });
      expect(schema.items.type).toBe('array');
      expect(schema.items.children).toEqual({ id: { type: 'number' } });
    });

    it('should handle null values', () => {
      const schema = service.extractSchema({ value: null });
      expect(schema.value).toEqual({ type: 'null' });
    });

    it('should return empty schema for non-object input', () => {
      expect(service.extractSchema(null)).toEqual({});
      expect(service.extractSchema(undefined)).toEqual({});
      expect(service.extractSchema('string')).toEqual({});
    });

    it('should handle empty arrays', () => {
      const schema = service.extractSchema({ items: [] });
      expect(schema.items.type).toBe('array');
      expect(schema.items.children).toBeUndefined();
    });
  });

  describe('saveSnapshots', () => {
    it('should save snapshots from session requests', async () => {
      const session = {
        id: 'test-session',
        requests: [
          {
            id: 'r1',
            url: 'https://api.example.com/users',
            method: 'GET',
            status: 200,
            responseBody: JSON.stringify({ name: 'John', age: 30 }),
          },
        ],
      } as RecordingSession;

      await service.saveSnapshots(session);

      expect(chrome.storage.local.set).toHaveBeenCalledWith(
        expect.objectContaining({
          _contract_snapshots: expect.arrayContaining([
            expect.objectContaining({
              signature: 'GET:/users',
              schema: { name: { type: 'string' }, age: { type: 'number' } },
            }),
          ]),
        })
      );
    });
  });

  describe('compareWithStored', () => {
    it('should detect added fields', async () => {
      const storedSnapshots = [{
        signature: 'GET:/users',
        schema: { name: { type: 'string' } },
        capturedAt: 1000,
        sessionId: 'old',
      }];
      (chrome.storage.local.get as jest.Mock).mockResolvedValue({ _contract_snapshots: storedSnapshots });

      const session = {
        id: 'new-session',
        requests: [{
          id: 'r1',
          url: 'https://api.example.com/users',
          method: 'GET',
          status: 200,
          responseBody: JSON.stringify({ name: 'John', email: 'john@test.com' }),
        }],
      } as RecordingSession;

      const breaks = await service.compareWithStored(session);
      expect(breaks).toContainEqual(expect.objectContaining({ type: 'added', field: 'email' }));
    });

    it('should detect removed fields', async () => {
      const storedSnapshots = [{
        signature: 'GET:/users',
        schema: { name: { type: 'string' }, age: { type: 'number' } },
        capturedAt: 1000,
        sessionId: 'old',
      }];
      (chrome.storage.local.get as jest.Mock).mockResolvedValue({ _contract_snapshots: storedSnapshots });

      const session = {
        id: 'new-session',
        requests: [{
          id: 'r1',
          url: 'https://api.example.com/users',
          method: 'GET',
          status: 200,
          responseBody: JSON.stringify({ name: 'John' }),
        }],
      } as RecordingSession;

      const breaks = await service.compareWithStored(session);
      expect(breaks).toContainEqual(expect.objectContaining({ type: 'removed', field: 'age' }));
    });

    it('should detect type changes', async () => {
      const storedSnapshots = [{
        signature: 'GET:/users',
        schema: { age: { type: 'number' } },
        capturedAt: 1000,
        sessionId: 'old',
      }];
      (chrome.storage.local.get as jest.Mock).mockResolvedValue({ _contract_snapshots: storedSnapshots });

      const session = {
        id: 'new-session',
        requests: [{
          id: 'r1',
          url: 'https://api.example.com/users',
          method: 'GET',
          status: 200,
          responseBody: JSON.stringify({ age: 'thirty' }),
        }],
      } as RecordingSession;

      const breaks = await service.compareWithStored(session);
      expect(breaks).toContainEqual(expect.objectContaining({
        type: 'type_changed',
        field: 'age',
      }));
    });
  });

  describe('getMaintenanceHints', () => {
    it('should identify new endpoints', async () => {
      const storedSnapshots = [{
        signature: 'GET:/users',
        schema: {},
        capturedAt: 1000,
        sessionId: 'old',
      }];
      (chrome.storage.local.get as jest.Mock).mockResolvedValue({ _contract_snapshots: storedSnapshots });

      const session = {
        id: 'new-session',
        requests: [
          { id: 'r1', url: 'https://api.example.com/users', method: 'GET', status: 200 },
          { id: 'r2', url: 'https://api.example.com/orders', method: 'POST', status: 201 },
        ],
      } as RecordingSession;

      const hints = await service.getMaintenanceHints(session);
      expect(hints.newEndpoints).toContain('POST:/orders');
    });

    it('should identify removed endpoints', async () => {
      const storedSnapshots = [
        { signature: 'GET:/users', schema: {}, capturedAt: 1000, sessionId: 'old' },
        { signature: 'DELETE:/users', schema: {}, capturedAt: 1000, sessionId: 'old' },
      ];
      (chrome.storage.local.get as jest.Mock).mockResolvedValue({ _contract_snapshots: storedSnapshots });

      const session = {
        id: 'new-session',
        requests: [
          { id: 'r1', url: 'https://api.example.com/users', method: 'GET', status: 200 },
        ],
      } as RecordingSession;

      const hints = await service.getMaintenanceHints(session);
      expect(hints.removedEndpoints).toContain('DELETE:/users');
    });

    it('should return empty hints when no stored snapshots', async () => {
      const session = {
        id: 'new-session',
        requests: [{ id: 'r1', url: 'https://api.example.com/users', method: 'GET', status: 200 }],
      } as RecordingSession;

      const hints = await service.getMaintenanceHints(session);
      expect(hints.newEndpoints).toEqual([]);
      expect(hints.changedSchemas).toEqual([]);
      expect(hints.removedEndpoints).toEqual([]);
    });
  });
});
