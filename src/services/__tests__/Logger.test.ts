import { Logger } from '../logging/Logger';

describe('Logger', () => {
  let logger: Logger;

  beforeEach(() => {
    logger = Logger.getInstance();
    logger.clearLogs();
    // Reset mocks
    (chrome.storage.local.get as jest.Mock).mockReset();
    (chrome.storage.local.set as jest.Mock).mockReset();
    (chrome.storage.local.get as jest.Mock).mockResolvedValue({});
    (chrome.storage.local.set as jest.Mock).mockResolvedValue(undefined);
  });

  describe('singleton', () => {
    it('should return the same instance', () => {
      const instance1 = Logger.getInstance();
      const instance2 = Logger.getInstance();

      expect(instance1).toBe(instance2);
    });
  });

  describe('log levels', () => {
    it('should log info messages', () => {
      logger.info('Test info message', null, 'TestSource');

      const logs = logger.getLogs();
      expect(logs.length).toBeGreaterThan(0);
      expect(logs[logs.length - 1].level).toBe('info');
      expect(logs[logs.length - 1].message).toBe('Test info message');
      expect(logs[logs.length - 1].source).toBe('TestSource');
    });

    it('should log warn messages', () => {
      logger.warn('Test warning', { detail: 'something' }, 'TestSource');

      const logs = logger.getLogs('warn');
      expect(logs.length).toBeGreaterThan(0);
      expect(logs[logs.length - 1].level).toBe('warn');
    });

    it('should log error messages with Error objects', () => {
      const error = new Error('Test error');
      logger.error('Something failed', error, 'TestSource');

      const logs = logger.getLogs('error');
      expect(logs.length).toBeGreaterThan(0);
      expect(logs[logs.length - 1].data?.message).toBe('Test error');
    });

    it('should log debug messages', () => {
      logger.setLogLevel('debug');
      logger.debug('Debug info', { key: 'value' }, 'TestSource');

      const logs = logger.getLogs('debug');
      expect(logs.length).toBeGreaterThan(0);
    });

    it('should respect log level filtering', () => {
      logger.setLogLevel('error');
      logger.clearLogs();
      logger.info('Should be filtered');
      logger.warn('Should be filtered');
      logger.error('Should appear');

      const allLogs = logger.getLogs();
      expect(allLogs.length).toBe(1);
      expect(allLogs[0].level).toBe('error');

      // Reset to default
      logger.setLogLevel('info');
    });
  });

  describe('getLogs', () => {
    it('should return all logs when no level specified', () => {
      logger.setLogLevel('debug');
      logger.clearLogs();
      logger.debug('debug msg');
      logger.info('info msg');
      logger.warn('warn msg');

      const allLogs = logger.getLogs();
      expect(allLogs.length).toBe(3);

      logger.setLogLevel('info');
    });

    it('should filter by level when specified', () => {
      logger.clearLogs();
      logger.info('info msg');
      logger.warn('warn msg');

      const warnOnly = logger.getLogs('warn');
      expect(warnOnly.length).toBe(1);
      expect(warnOnly[0].level).toBe('warn');
    });
  });

  describe('clearLogs', () => {
    it('should remove all in-memory logs', () => {
      logger.info('msg 1');
      logger.info('msg 2');
      logger.clearLogs();

      expect(logger.getLogs().length).toBe(0);
    });
  });

  describe('sanitizeData', () => {
    it('should redact sensitive keys from logged data', () => {
      logger.clearLogs();
      logger.info('Sensitive data', {
        api_key: 'secret-key-123',
        token: 'bearer-abc',
        password: 'myPassword',
        normalField: 'visible',
      });

      const logs = logger.getLogs();
      const data = logs[logs.length - 1].data;

      expect(data.api_key).toBe('***REDACTED***');
      expect(data.token).toBe('***REDACTED***');
      expect(data.password).toBe('***REDACTED***');
      expect(data.normalField).toBe('visible');
    });
  });

  describe('log persistence', () => {
    it('should persist warn and error logs to chrome storage', () => {
      (chrome.storage.local.get as jest.Mock).mockResolvedValue({ persistedLogs: [] });

      logger.warn('Warning message');

      expect(chrome.storage.local.get).toHaveBeenCalledWith(['persistedLogs']);
    });

    it('should persist error logs to chrome storage', () => {
      (chrome.storage.local.get as jest.Mock).mockResolvedValue({ persistedLogs: [] });

      logger.error('Error message');

      expect(chrome.storage.local.get).toHaveBeenCalledWith(['persistedLogs']);
    });
  });

  describe('setEnabled', () => {
    it('should disable logging when set to false', () => {
      logger.clearLogs();
      logger.setEnabled(false);
      logger.info('Should not appear');

      expect(logger.getLogs().length).toBe(0);

      // Re-enable
      logger.setEnabled(true);
    });

    it('should persist enabled state to storage', () => {
      logger.setEnabled(false);

      expect(chrome.storage.local.set).toHaveBeenCalledWith({ loggingEnabled: false });

      logger.setEnabled(true);
    });
  });

  describe('setLogLevel', () => {
    it('should persist log level to storage', () => {
      logger.setLogLevel('debug');

      expect(chrome.storage.local.set).toHaveBeenCalledWith({ logLevel: 'debug' });

      logger.setLogLevel('info');
    });
  });

  describe('exportLogs', () => {
    it('should return JSON string of all logs', async () => {
      (chrome.storage.local.get as jest.Mock).mockResolvedValue({ persistedLogs: [] });
      logger.clearLogs();
      logger.info('Export test');

      const exported = await logger.exportLogs();
      const parsed = JSON.parse(exported);

      expect(Array.isArray(parsed)).toBe(true);
      expect(parsed.some((l: any) => l.message === 'Export test')).toBe(true);
    });
  });

  describe('log entry structure', () => {
    it('should include timestamp, level, message, and source', () => {
      logger.clearLogs();
      logger.info('Structure test', null, 'MyComponent');

      const log = logger.getLogs()[0];

      expect(log.timestamp).toBeDefined();
      expect(log.level).toBe('info');
      expect(log.message).toBe('Structure test');
      expect(log.source).toBe('MyComponent');
    });

    it('should include stack trace for error level', () => {
      logger.clearLogs();
      logger.error('Error with stack');

      const log = logger.getLogs('error')[0];

      expect(log.stack).toBeDefined();
    });

    it('should not include stack trace for non-error levels', () => {
      logger.clearLogs();
      logger.info('No stack');

      const log = logger.getLogs()[0];

      expect(log.stack).toBeUndefined();
    });
  });

  describe('max logs limit', () => {
    it('should trim logs when exceeding MAX_LOGS', () => {
      logger.clearLogs();

      // Log more than MAX_LOGS (1000)
      for (let i = 0; i < 1005; i++) {
        logger.info(`Log ${i}`);
      }

      const logs = logger.getLogs();
      expect(logs.length).toBeLessThanOrEqual(1000);
    });
  });
});
