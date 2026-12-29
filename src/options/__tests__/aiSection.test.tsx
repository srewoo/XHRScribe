import React, { useState } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import axios from 'axios';
import { Settings } from '@/types';
import { defaultSettings } from '../defaultSettings';
import AiSection from '../sections/AiSection';

const get = jest.spyOn(axios, 'get');
let latest: Settings;

function Page({ initial }: { initial: Partial<Settings> }) {
  const [settings, setSettings] = useState<Settings>({ ...defaultSettings(), ...initial });
  latest = settings;
  return <AiSection settings={settings} onChange={(changes) => setSettings((prev) => ({ ...prev, ...changes }))} />;
}

const show = async (initial: Partial<Settings> = {}) => { await act(async () => { render(<Page initial={initial} />); }); };
const settle = () => act(async () => { await jest.advanceTimersByTimeAsync(1000); });
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const openModels = () => { fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Model' })); return within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent); };
const chooseProvider = (name: string) => {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Provider' }));
  fireEvent.click(screen.getByRole('option', { name }));
};

beforeEach(() => {
  jest.useFakeTimers();
  get.mockReset();
  (chrome.storage.session.get as jest.Mock).mockResolvedValue({});
});
afterEach(() => jest.useRealTimers());

describe('models for a key', () => {
  it('lists what a newly typed key can use, once typing stops', async () => {
    get.mockResolvedValue({ data: { data: [{ id: 'gpt-4.1-mini', created: 1 }, { id: 'gpt-next', created: 2 }] } });
    await show();
    type('OpenAI API key', 'sk-a');
    type('OpenAI API key', 'sk-ab');
    await settle();
    expect(get).toHaveBeenCalledTimes(1);
    expect(screen.getByText('2 models available to this key')).toBeInTheDocument();
    expect(openModels()).toEqual(['gpt-next', 'gpt-4.1-mini']);
  });

  it('says when the chosen model is not one of them, and lets it be typed anyway', async () => {
    get.mockResolvedValue({ data: { data: [{ id: 'gpt-next' }] } });
    await show({ apiKeys: { openai: 'sk' } });
    await settle();
    expect(screen.getByText(/gpt-4\.1-mini isn't in the list from OpenAI/)).toBeInTheDocument();
    type('Model', 'my-fine-tune');
    expect(latest.aiModel).toBe('my-fine-tune');
  });

  it('explains a refused key at its field', async () => {
    get.mockRejectedValue(Object.assign(new Error(), { isAxiosError: true, response: { status: 401 } }));
    await show({ aiProvider: 'local', aiModel: '', apiKeys: { openai: 'bad' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Verify' })); });
    expect(screen.getByText(/OpenAI refused this key/)).toBeInTheDocument();
  });
});

describe('custom provider', () => {
  it('contacts the address only when asked, then offers its models', async () => {
    get.mockResolvedValue({ data: { data: [{ id: 'llama-big' }, { id: 'mistral' }] } });
    await show();
    chooseProvider('Custom provider');
    type('Name (optional)', 'My gateway');
    type('Base URL', 'https://llm.example.com/v1');
    type(/Custom provider API key/, 'gw-key');
    await settle();
    expect(get).not.toHaveBeenCalled();
    expect(screen.getByText('Check the connection above to list its models')).toBeInTheDocument();

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Check connection' })); });
    expect(get).toHaveBeenCalledWith('https://llm.example.com/v1/models', expect.objectContaining({ headers: { Authorization: 'Bearer gw-key' } }));
    expect(screen.getByText(/My gateway answered with 2 models/)).toBeInTheDocument();
    expect(latest).toMatchObject({ aiProvider: 'custom', aiModel: 'llama-big', customProvider: { name: 'My gateway' }, apiKeys: { custom: 'gw-key' } });
  });

  it('explains a bad address under the field', async () => {
    await show();
    type('Base URL', 'http://api.example.com/v1');
    fireEvent.blur(screen.getByLabelText('Base URL'));
    expect(screen.getByText(/Use https/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Check connection' })).toBeDisabled();
  });
});
