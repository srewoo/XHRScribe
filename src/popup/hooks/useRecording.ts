import { useCallback, useEffect } from 'react';
import { useStore } from '@/store/useStore';
import { Logger } from '@/services/logging/Logger';

const CONNECT_ATTEMPTS = 3;
const RETRY_STEP_MS = 300;
const REFRESH_MS = 1500;

/** Panel window commands are handled by the content script that hosts us. */
export function sendPanelMessage(type: string, data?: Record<string, unknown>): void {
  window.parent.postMessage({ type, ...data }, '*');
}

async function activeTabId(): Promise<number | undefined> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab?.id;
}

async function syncStatus(tabId: number): Promise<void> {
  const response = await chrome.runtime.sendMessage({ type: 'GET_STATUS', tabId });
  if (response?.success && response.status?.recording) {
    useStore.setState({ recording: true, currentSession: response.status.session });
  }
}

/** The service worker may still be waking up, so retry with a short backoff. */
async function restoreRecording(): Promise<void> {
  const tabId = await activeTabId();
  if (!tabId) return;
  for (let attempt = 1; attempt <= CONNECT_ATTEMPTS; attempt++) {
    try {
      const ping = await chrome.runtime.sendMessage({ type: 'PING' });
      if (ping?.success) await syncStatus(tabId);
      return;
    } catch (error) {
      if (attempt === CONNECT_ATTEMPTS) {
        Logger.getInstance().warn('Background did not respond', { error }, 'useRecording');
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, attempt * RETRY_STEP_MS));
    }
  }
}

export function useRecording(onStopped: () => void) {
  const { recording, currentSession, startRecording, stopRecording } = useStore();

  useEffect(() => {
    restoreRecording().catch((error: unknown) =>
      Logger.getInstance().warn('Failed to check recording status', { error }, 'useRecording'));
  }, []);

  // Keep the captured request list live. A minimised panel has zero width, so
  // skip the work until it is visible again.
  useEffect(() => {
    if (!recording) return;
    let cancelled = false;
    const refresh = async () => {
      if (window.innerWidth === 0) return;
      try {
        const tabId = await activeTabId();
        if (tabId && !cancelled) await syncStatus(tabId);
      } catch (error) {
        Logger.getInstance().debug('Recording refresh skipped', { error }, 'useRecording');
      }
    };
    const timer = setInterval(refresh, REFRESH_MS);
    window.addEventListener('resize', refresh);
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener('resize', refresh);
    };
  }, [recording]);

  const start = useCallback(async () => {
    const tabId = await activeTabId();
    if (!tabId) return;
    await startRecording(tabId);
    // Only tuck the panel away once capture is running; a failure must stay visible.
    if (useStore.getState().recording) sendPanelMessage('XHRSCRIBE_RECORDING', { recording: true });
  }, [startRecording]);

  const stop = useCallback(async () => {
    const tabId = await activeTabId();
    if (!tabId) return;
    await stopRecording(tabId);
    if (useStore.getState().recording) return;
    sendPanelMessage('XHRSCRIBE_RECORDING', { recording: false });
    onStopped();
  }, [stopRecording, onStopped]);

  return { recording, currentSession, start, stop };
}
