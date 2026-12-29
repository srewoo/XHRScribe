import React from 'react';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import axios from 'axios';
import { defaultSettings } from '@/options/defaultSettings';
import type { RecordingSession, Settings } from '@/types';
import GeneratePanel from '../GeneratePanel';

const session: RecordingSession = {
  id: 's1',
  name: 'Test session',
  url: 'https://api.example.com',
  startTime: 0,
  endTime: 1,
  requests: [
    {
      id: 'r1',
      url: 'https://api.example.com/v1/users',
      method: 'GET',
      type: 'XHR',
      timestamp: 0,
      status: 200,
      duration: 12,
      requestHeaders: {},
      responseHeaders: {},
    } as any,
  ],
} as any;

const get = jest.spyOn(axios, 'get');
const LISTS: Record<string, unknown> = {
  'https://api.openai.com/v1/models': { data: [{ id: 'gpt-next', created: 2 }, { id: 'gpt-4.1-mini', created: 1 }] },
  'https://llm.example.com/v1/models': { data: [{ id: 'gpt-next' }] },
};
let settings: Settings;

describe('GeneratePanel', () => {
  beforeEach(() => {
    settings = { ...defaultSettings(), apiKeys: { openai: 'k' } };
    (chrome.storage.local.get as jest.Mock).mockResolvedValue({});
    (chrome.storage.sync.get as jest.Mock).mockResolvedValue({});
    (chrome.runtime.sendMessage as jest.Mock).mockReset().mockImplementation(async ({ type }) => (type === 'GET_SETTINGS' ? { success: true, settings } : {}));
    get.mockReset().mockImplementation(async (url) => {
      if (!LISTS[url]) throw new Error('offline');
      return { data: LISTS[url] };
    });
  });

  const show = async () => {
    await act(async () => { render(<GeneratePanel sessions={[session]} />); });
    return screen.findByRole('combobox', { name: 'AI model' });
  };
  const optionsOf = (picker: HTMLElement) => { fireEvent.mouseDown(picker); return within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent); };

  it('offers the models the saved key can use, and nothing else', async () => {
    const picker = await show();
    await waitFor(() => expect(get).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText('Loading models…')).not.toBeInTheDocument());
    expect(picker).toHaveValue('gpt-4.1-mini');
    expect(optionsOf(picker)).toEqual(['gpt-next', 'gpt-4.1-mini']);
  });

  it('starts with the saved custom provider, even when its model has a familiar name', async () => {
    settings = { ...settings, aiProvider: 'custom', aiModel: 'gpt-next', customProvider: { name: 'My gateway', baseUrl: 'https://llm.example.com/v1' } };
    const picker = await show();
    await waitFor(() => expect(picker).toHaveValue('gpt-next'));
    expect(screen.getByText(/tokens, price not known/)).toBeInTheDocument();
    (chrome.runtime.sendMessage as jest.Mock).mockClear();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Generate tests' })); });
    expect(JSON.stringify((chrome.runtime.sendMessage as jest.Mock).mock.calls)).toContain('"provider":"custom"');
  });

  it('offers no model when nothing is set up', async () => {
    settings = defaultSettings();
    const picker = await show();
    await waitFor(() => expect(picker).toBeDisabled());
    expect(await screen.findByText('Set up a provider in Settings to choose a model')).toBeInTheDocument();
    expect(screen.getByText(/tests come from the recording alone/)).toBeInTheDocument();
  });

  it('shows an empty state when no session is available', async () => {
    await act(async () => { render(<GeneratePanel sessions={[]} />); });
    expect(screen.getByText(/No session selected/i)).toBeInTheDocument();
  });
});
