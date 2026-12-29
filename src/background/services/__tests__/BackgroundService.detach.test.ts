/**
 * Regression tests for debugger-detach handling. A login flow that
 * redirects/reloads can make Chrome swap the renderer target and fire
 * onDetach even though the tab is still open — capture must survive that by
 * re-attaching, and only truly stop when the tab closes or DevTools takes over.
 */
import { BackgroundService } from '../BackgroundService';
import { RecordingSession } from '@/types';

function makeSession(tabId: number): RecordingSession {
  return {
    id: `s-${tabId}`,
    name: 'Test',
    startTime: Date.now(),
    tabId,
    url: 'https://app.example.com',
    status: 'recording',
    requests: [],
  };
}

describe('BackgroundService.handleDebuggerDetach', () => {
  const bs = BackgroundService.getInstance();

  beforeEach(() => {
    jest.clearAllMocks();
    (chrome.debugger.attach as jest.Mock).mockResolvedValue(undefined);
    (chrome.debugger.detach as jest.Mock).mockResolvedValue(undefined);
    (chrome.debugger.sendCommand as jest.Mock).mockResolvedValue(undefined);
    (chrome.action.setIcon as jest.Mock) = jest.fn().mockResolvedValue(undefined);
    (chrome.action.setTitle as jest.Mock) = jest.fn().mockResolvedValue(undefined);
    // Settings stub so stopRecording's masking pass is a no-op.
    (bs as any).storageService = {
      saveSession: jest.fn().mockResolvedValue(undefined),
      getSettings: jest.fn().mockResolvedValue({ dataMasking: { enabled: false, customPatterns: [] } }),
    };
  });

  it('re-attaches and keeps the session alive on a navigation detach (tab still open)', async () => {
    (chrome.tabs.get as jest.Mock).mockResolvedValue({ id: 10, url: 'https://app.example.com/dashboard' });
    (bs as any).recordingSessions.set(10, makeSession(10));

    await bs.handleDebuggerDetach(10, 'target_closed');

    expect((bs as any).recordingSessions.has(10)).toBe(true); // survived the navigation
    expect(chrome.debugger.attach).toHaveBeenCalled();        // re-attached
    expect(chrome.debugger.sendCommand).toHaveBeenCalledWith(
      { tabId: 10 }, 'Network.enable', expect.any(Object)
    );
  });

  it('stops recording when DevTools takes over the debugger (canceled_by_user)', async () => {
    (chrome.tabs.get as jest.Mock).mockResolvedValue({ id: 11, url: 'https://app.example.com' });
    (bs as any).recordingSessions.set(11, makeSession(11));

    await bs.handleDebuggerDetach(11, 'canceled_by_user');

    expect((bs as any).recordingSessions.has(11)).toBe(false); // finalized
    expect(chrome.debugger.attach).not.toHaveBeenCalled();     // did NOT re-attach
  });

  it('stops recording when the tab is actually gone', async () => {
    (chrome.tabs.get as jest.Mock).mockRejectedValue(new Error('No tab with id'));
    (bs as any).recordingSessions.set(12, makeSession(12));

    await bs.handleDebuggerDetach(12, 'target_closed');

    expect((bs as any).recordingSessions.has(12)).toBe(false);
    expect(chrome.debugger.attach).not.toHaveBeenCalled();
  });

  it('ignores detach for a tab that is not being recorded', async () => {
    await bs.handleDebuggerDetach(999, 'target_closed');
    expect(chrome.debugger.attach).not.toHaveBeenCalled();
  });
});
