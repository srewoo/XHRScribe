import { StorageService } from '../StorageService';
import { RecordingSession, Settings } from '@/types';

// In-memory backing stores for chrome.storage.local / .sync so encrypt/decrypt
// round-trips behave like the real storage layer. setupTests provides the
// jest.fn() mocks; here we give them working implementations.
describe('StorageService', () => {
  let service: StorageService;
  let localStore: Record<string, any>;
  let syncStore: Record<string, any>;
  let bytesInUse: number;

  const TOTAL_BYTES = 10 * 1024 * 1024;

  const pick = (store: Record<string, any>, keys: unknown): Record<string, any> => {
    if (keys == null) return { ...store };
    const arr = Array.isArray(keys) ? keys : [keys as string];
    const out: Record<string, any> = {};
    for (const k of arr) {
      if (k in store) out[k] = store[k];
    }
    return out;
  };

  const removeKeys = (store: Record<string, any>, keys: unknown): void => {
    const arr = Array.isArray(keys) ? keys : [keys as string];
    for (const k of arr) delete store[k];
  };

  const createSession = (overrides: Partial<RecordingSession> = {}): RecordingSession => ({
    id: 'session-1',
    name: 'Session 1',
    startTime: Date.now(),
    endTime: Date.now(),
    requests: [],
    tabId: 1,
    url: 'https://example.com',
    status: 'stopped',
    ...overrides,
  });

  beforeEach(() => {
    localStore = {};
    syncStore = {};
    bytesInUse = 1000;

    const local = chrome.storage.local as any;
    const sync = chrome.storage.sync as any;

    local.get.mockImplementation((keys: unknown) => Promise.resolve(pick(localStore, keys)));
    local.set.mockImplementation((obj: Record<string, any>) => {
      Object.assign(localStore, obj);
      return Promise.resolve();
    });
    local.remove = jest.fn((keys: unknown) => {
      removeKeys(localStore, keys);
      return Promise.resolve();
    });
    local.clear.mockImplementation(() => {
      Object.keys(localStore).forEach((k) => delete localStore[k]);
      return Promise.resolve();
    });
    local.getBytesInUse.mockImplementation((_keys: unknown, cb: (n: number) => void) => cb(bytesInUse));

    sync.get.mockImplementation((keys: unknown) => Promise.resolve(pick(syncStore, keys)));
    sync.set.mockImplementation((obj: Record<string, any>) => {
      Object.assign(syncStore, obj);
      return Promise.resolve();
    });
    sync.remove = jest.fn((keys: unknown) => {
      removeKeys(syncStore, keys);
      return Promise.resolve();
    });
    sync.clear.mockImplementation(() => {
      Object.keys(syncStore).forEach((k) => delete syncStore[k]);
      return Promise.resolve();
    });

    service = StorageService.getInstance();
  });

  describe('saveSettings', () => {
    it('should store encrypted API keys in local storage, never in sync', async () => {
      const settings = { ...service.getDefaultSettings(), apiKeys: { openai: 'sk-secret-123' } } as Settings;

      await service.saveSettings(settings);

      // API keys encrypted and kept in LOCAL storage only.
      expect(typeof localStore.encryptedApiKeys).toBe('string');
      expect(localStore.encryptedApiKeys).not.toContain('sk-secret-123');
      // Sync holds settings but with API keys stripped out.
      expect(syncStore.settings).toBeDefined();
      expect(syncStore.settings.apiKeys).toBeUndefined();
      expect(syncStore.encryptedApiKeys).toBeUndefined();
    });

    it('should proactively remove any encryptedApiKeys left behind in sync storage', async () => {
      const settings = { ...service.getDefaultSettings(), apiKeys: { openai: 'sk-1' } } as Settings;

      await service.saveSettings(settings);

      expect(chrome.storage.sync.remove).toHaveBeenCalledWith('encryptedApiKeys');
    });
  });

  describe('getSettings', () => {
    it('should decrypt API keys on a save then get round-trip', async () => {
      const settings = {
        ...service.getDefaultSettings(),
        aiProvider: 'anthropic',
        apiKeys: { anthropic: 'sk-ant-round-trip' },
      } as Settings;

      await service.saveSettings(settings);
      const loaded = await service.getSettings();

      expect(loaded).not.toBeNull();
      expect(loaded!.aiProvider).toBe('anthropic');
      expect(loaded!.apiKeys.anthropic).toBe('sk-ant-round-trip');
    });

    it('should return null when no settings have been persisted', async () => {
      const loaded = await service.getSettings();
      expect(loaded).toBeNull();
    });

    it('should migrate legacy encrypted API keys from sync to local storage', async () => {
      // Produce a genuine encrypted blob via the public API, then relocate it to
      // sync storage to simulate data written by an older build.
      await service.saveSettings({
        ...service.getDefaultSettings(),
        apiKeys: { openai: 'sk-legacy-key' },
      } as Settings);
      const legacyBlob = localStore.encryptedApiKeys;
      delete localStore.encryptedApiKeys;
      syncStore.encryptedApiKeys = legacyBlob;

      const loaded = await service.getSettings();

      // Keys decrypted correctly and moved into local, purged from sync.
      expect(loaded!.apiKeys.openai).toBe('sk-legacy-key');
      expect(localStore.encryptedApiKeys).toBe(legacyBlob);
      expect(syncStore.encryptedApiKeys).toBeUndefined();
      expect(chrome.storage.sync.remove).toHaveBeenCalledWith('encryptedApiKeys');
    });
  });

  describe('saveSession / getSessions', () => {
    it('should persist sessions as encrypted ciphertext and decrypt on read', async () => {
      const session = createSession({ id: 'abc-123', name: 'My Recording' });

      await service.saveSession(session);

      // Stored value is encrypted, not plaintext JSON.
      expect(typeof localStore.sessions).toBe('string');
      expect(localStore.sessions).not.toContain('My Recording');
      expect(localStore.sessions).not.toContain('abc-123');

      const sessions = await service.getSessions();
      expect(sessions).toHaveLength(1);
      expect(sessions[0].id).toBe('abc-123');
      expect(sessions[0].name).toBe('My Recording');
    });

    it('should return an empty array when no sessions exist', async () => {
      const sessions = await service.getSessions();
      expect(sessions).toEqual([]);
    });

    it('should auto-prune the oldest sessions when storage quota is critically full', async () => {
      // Seed 6 sessions under a healthy quota.
      for (let i = 0; i < 6; i++) {
        await service.saveSession(createSession({ id: `s-${i}`, name: `Session ${i}` }));
      }

      // Push usage above the 95% fail threshold, then save one more.
      bytesInUse = Math.floor(TOTAL_BYTES * 0.96);
      await service.saveSession(createSession({ id: 's-new', name: 'Newest' }));

      const sessions = await service.getSessions();
      // slice(floor(6/2)=3) => 3 kept + 1 new = 4 sessions retained.
      expect(sessions).toHaveLength(4);
      expect(sessions.map((s) => s.id)).toContain('s-new');
      expect(sessions.map((s) => s.id)).not.toContain('s-0');
    });
  });

  describe('deleteSession', () => {
    it('should remove only the targeted session', async () => {
      await service.saveSession(createSession({ id: 'keep' }));
      await service.saveSession(createSession({ id: 'drop' }));

      await service.deleteSession('drop');

      const sessions = await service.getSessions();
      expect(sessions).toHaveLength(1);
      expect(sessions[0].id).toBe('keep');
    });
  });

  describe('renameSession', () => {
    it('should update the name of the matching session only', async () => {
      await service.saveSession(createSession({ id: 'a', name: 'Old A' }));
      await service.saveSession(createSession({ id: 'b', name: 'Old B' }));

      await service.renameSession('a', 'Renamed A');

      const sessions = await service.getSessions();
      const a = sessions.find((s) => s.id === 'a');
      const b = sessions.find((s) => s.id === 'b');
      expect(a!.name).toBe('Renamed A');
      expect(b!.name).toBe('Old B');
    });
  });

  describe('getDefaultSettings', () => {
    it('should return a well-formed default settings object', () => {
      const defaults = service.getDefaultSettings();

      expect(defaults.aiProvider).toBe('openai');
      expect(defaults.aiModel).toBe('gpt-4.1-mini');
      expect(defaults.apiKeys).toEqual({});
      expect(defaults.privacyMode).toBe('cloud');
      expect(defaults.dataMasking.enabled).toBe(true);
      expect(defaults.dataMasking.maskPII).toBe(true);
      expect(defaults.filtering.includeTypes).toContain('XHR');
      expect(defaults.advanced.temperature).toBe(0.7);
      expect(defaults.advanced.retryAttempts).toBe(3);
    });
  });
});
