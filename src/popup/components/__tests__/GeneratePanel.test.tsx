import React from 'react';
import { render, screen, fireEvent, within, act } from '@testing-library/react';
import GeneratePanel from '../GeneratePanel';
import type { RecordingSession } from '@/types';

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

describe('GeneratePanel', () => {
  beforeEach(() => {
    (chrome.storage.local.get as jest.Mock).mockResolvedValue({});
    (chrome.storage.sync.get as jest.Mock).mockResolvedValue({});
    (chrome.runtime.sendMessage as jest.Mock).mockResolvedValue({});
  });

  // Find the MUI Select whose displayed value matches text (its accessible
  // name doesn't reliably resolve in jsdom, so we match on rendered content).
  const findComboboxByValue = (re: RegExp): HTMLElement => {
    const combo = screen
      .getAllByRole('combobox')
      .find((el) => re.test(el.textContent || ''));
    if (!combo) throw new Error(`No combobox matching ${re}`);
    return combo as HTMLElement;
  };

  it('renders the generation controls for a session', async () => {
    await act(async () => { render(<GeneratePanel sessions={[session]} />); });
    // Default model + framework are shown as the selects' values.
    expect(findComboboxByValue(/GPT-4\.1 Mini/)).toBeInTheDocument();
    expect(findComboboxByValue(/Jest/i)).toBeInTheDocument();
  });

  it('offers only real model IDs (no fabricated gpt-5.x / gemini-3.x)', async () => {
    await act(async () => { render(<GeneratePanel sessions={[session]} />); });

    // Open the Model select (its value shows the default GPT-4.1 Mini).
    const combobox = findComboboxByValue(/GPT-4\.1 Mini/);
    fireEvent.mouseDown(combobox);

    const listbox = screen.getByRole('listbox');
    expect(within(listbox).getByText('GPT-4o (Most Capable)')).toBeInTheDocument();
    expect(within(listbox).getByText('Gemini 2.5 Flash (Latest)')).toBeInTheDocument();

    // The fabricated IDs the hardening pass removed must not reappear.
    expect(within(listbox).queryByText(/GPT-5\.5/)).not.toBeInTheDocument();
    expect(within(listbox).queryByText(/Gemini 3\.5/)).not.toBeInTheDocument();
  });

  it('shows an empty state when no session is available', async () => {
    await act(async () => { render(<GeneratePanel sessions={[]} />); });
    expect(screen.getByText(/No session selected/i)).toBeInTheDocument();
  });
});
