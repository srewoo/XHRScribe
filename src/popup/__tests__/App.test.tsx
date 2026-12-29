import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axios from 'axios';
import { ThemedProvider } from '@/components/ThemedProvider';
import type { RecordingSession } from '@/types';
import { defaultSettings } from '@/options/defaultSettings';
import App from '../App';

const request = (id: string, path: string) => ({
  id, method: 'GET', url: `https://api.example.com${path}`, status: 200, duration: 20, type: 'XHR', timestamp: 0, requestHeaders: {}, responseHeaders: {},
});
const sessions = [
  { id: 'imported_1', name: 'Imported collection', url: 'imported', startTime: 1, requests: [request('a', '/users')], metadata: { source: 'postman_import' } },
] as unknown as RecordingSession[];

let replies: Record<string, unknown>;
const sent = (type: string) => (chrome.runtime.sendMessage as jest.Mock).mock.calls.filter(([m]) => m.type === type);
const openTab = (name: string) => fireEvent.click(screen.getByRole('tab', { name }));
const renderApp = async () => { await act(async () => { render(<ThemedProvider><App /></ThemedProvider>); }); };

beforeEach(() => {
  jest.spyOn(axios, 'get').mockRejectedValue(new Error('offline'));
  replies = {
    GET_SESSIONS: { success: true, sessions },
    GET_STATUS: { success: true, status: { recording: false } },
    GET_SETTINGS: { success: true, settings: { ...defaultSettings(), apiKeys: { openai: 'test-key' } } },
  };
  (chrome.runtime.sendMessage as jest.Mock).mockReset().mockImplementation(async (m) => replies[m.type] ?? { success: true });
  [chrome.storage.local, chrome.storage.sync, chrome.storage.session].forEach((area) => (area.get as jest.Mock).mockResolvedValue({}));
  (chrome.tabs.query as jest.Mock).mockResolvedValue([{ id: 7, url: 'https://shop.example.com' }]);
});

describe('panel', () => {
  it('lists imported sessions, whose URL is not a real URL', async () => {
    await renderApp();
    openTab('Sessions');
    expect(await screen.findByText('Imported collection')).toBeInTheDocument();
    expect(screen.getByText(/Postman import, 1 request/)).toBeInTheDocument();
  });

  it('opens a session in the Generate tab', async () => {
    await renderApp();
    openTab('Sessions');
    fireEvent.click(await screen.findByTitle('Imported collection'));
    expect(screen.getByRole('tab', { name: 'Generate' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText('/users')).toBeInTheDocument();
  });

  it('deletes a session only after confirmation', async () => {
    await renderApp();
    openTab('Sessions');
    fireEvent.click(await screen.findByRole('button', { name: /more actions/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog');
    expect(sent('DELETE_SESSION')).toHaveLength(0);
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Delete session' })); });
    await waitFor(() => expect(sent('DELETE_SESSION')).toHaveLength(1));
  });

  it('shows why recording failed and does not minimise the panel', async () => {
    replies.START_RECORDING = { success: false, error: 'Another debugger is already attached.' };
    const post = jest.spyOn(window.parent, 'postMessage').mockImplementation(() => undefined);
    await renderApp();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /start recording/i })); });
    expect(await screen.findByText(/Another debugger is already attached/)).toBeInTheDocument();
    expect(post).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'XHRSCRIBE_MINIMIZE' }), expect.anything());
    post.mockRestore();
  });

  it('keeps a generation error on screen', async () => {
    replies.GENERATE_TESTS = { success: false, error: 'incorrect API key provided' };
    await renderApp();
    openTab('Generate');
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: /^generate/i })); });
    expect(await screen.findByText(/incorrect API key provided/)).toBeInTheDocument();
  });
});
