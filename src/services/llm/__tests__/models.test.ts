import axios from 'axios';
import { connectionKey, fetchModels, listProblem } from '../models';
import { Connection } from '../providers';

const get = jest.spyOn(axios, 'get');
const session = chrome.storage.session as unknown as { get: jest.Mock; set: jest.Mock };
const failure = (status?: number) => Object.assign(new Error('failed'), { isAxiosError: true, response: status && { status } });
const ids = async (connection: Connection) => (await fetchModels(connection)).models.map(({ id }) => id);
const openai: Connection = { provider: 'openai', name: 'OpenAI', apiKey: 'secret-key' };
const custom: Connection = { provider: 'custom', name: 'Mine', baseUrl: 'https://a.example/v1' };

beforeEach(() => {
  get.mockReset();
  session.get.mockReset().mockResolvedValue({});
  session.set.mockReset().mockResolvedValue(undefined);
});

describe('fetchModels', () => {
  it('lists OpenAI chat models, newest first', async () => {
    get.mockResolvedValue({ data: { data: [
      { id: 'gpt-4.1-mini', created: 1 }, { id: 'gpt-next', created: 3 }, { id: 'ft:gpt-4.1:acme', created: 2 }, { id: 'gpt-old', created: 4, shutdown_date: '2020-01-01' },
      ...['text-embedding-3-small', 'whisper-1', 'gpt-4o-realtime-preview', 'gpt-image-1', 'gpt-5-pro', 'o1-pro-2025-03-19', 'gpt-5-codex', 'tts-1'].map((id) => ({ id, created: 9 })),
    ] } });
    expect(await ids(openai)).toEqual(['gpt-next', 'ft:gpt-4.1:acme', 'gpt-4.1-mini']);
  });

  it('reads every page from Anthropic', async () => {
    get.mockResolvedValueOnce({ data: { data: [{ id: 'claude-a', display_name: 'Claude A' }], has_more: true, last_id: 'claude-a' } })
      .mockResolvedValueOnce({ data: { data: [{ id: 'claude-b', display_name: 'Claude B' }], has_more: false, last_id: 'claude-b' } });
    await expect(fetchModels({ provider: 'anthropic', name: 'Anthropic', apiKey: 'k' })).resolves.toEqual({
      status: 'ready', models: [{ id: 'claude-a', label: 'Claude A' }, { id: 'claude-b', label: 'Claude B' }],
    });
    expect(get.mock.calls[1][1]).toMatchObject({ params: { after_id: 'claude-a' } });
  });

  it('lists Gemini models that write text, and keeps the key out of the address', async () => {
    const generate = ['generateContent'];
    get.mockResolvedValue({ data: { models: [
      { name: 'models/gemini-x-flash', displayName: 'Gemini X Flash', supportedGenerationMethods: generate },
      { name: 'models/gemini-x-flash-image', supportedGenerationMethods: generate },
      { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
    ] } });
    expect(await ids({ provider: 'gemini', name: 'Gemini', apiKey: 'secret-key' })).toEqual(['gemini-x-flash']);
    expect(JSON.stringify([get.mock.calls[0][0], get.mock.calls[0][1]?.params])).not.toContain('secret-key');
  });

  it.each([['wrapped', { data: [{ id: 'b' }, { id: 'a' }, { id: 'nomic-embed-text' }] }], ['bare', [{ id: 'b' }, { id: 'a' }]]])('reads a %s list from a custom provider', async (_, data) => {
    get.mockResolvedValue({ data });
    expect(await ids(custom)).toEqual(['a', 'b']);
    expect(get.mock.calls[0][0]).toBe('https://a.example/v1/models');
  });

  it('lists what is installed in Ollama, without remembering it', async () => {
    get.mockResolvedValue({ data: { models: [{ name: 'qwen2.5-coder:7b' }, { name: 'nomic-embed-text:latest' }] } });
    expect(await ids({ provider: 'local', name: 'Ollama' })).toEqual(['qwen2.5-coder:7b']);
    expect(session.set).not.toHaveBeenCalled();
  });

  it.each([[401, 'rejected'], [403, 'forbidden'], [404, 'unsupported'], [429, 'unreachable'], [500, 'unreachable'], [undefined, 'unreachable']])('turns status %s into %s', async (status, expected) => {
    get.mockRejectedValue(failure(status));
    await expect(fetchModels(custom)).resolves.toEqual({ status: expected, models: [] });
  });

  it('says so when the answer is a web page', async () => {
    get.mockResolvedValue({ data: '<html></html>' });
    await expect(fetchModels(custom)).resolves.toMatchObject({ status: 'unsupported' });
  });

  it('remembers a list for an hour, under a name that does not reveal the key', async () => {
    get.mockResolvedValue({ data: { data: [{ id: 'gpt-next' }] } });
    await fetchModels(openai);
    const [saved] = session.set.mock.calls[0];
    expect(JSON.stringify(saved)).not.toContain('secret-key');
    session.get.mockResolvedValue(saved);
    await fetchModels(openai);
    expect(get).toHaveBeenCalledTimes(1);
    await fetchModels(openai, { fresh: true });
    expect(get).toHaveBeenCalledTimes(2);
    session.get.mockResolvedValue({ [connectionKey(openai)]: { at: Date.now() - 61 * 60 * 1000, models: [] } });
    await fetchModels(openai);
    expect(get).toHaveBeenCalledTimes(3);
  });
});

it('tells the person how to fix each problem', () => {
  expect(listProblem('forbidden', { provider: 'local', name: 'Ollama' })).toMatch(/OLLAMA_ORIGINS/);
  expect(listProblem('unsupported', custom)).toMatch(/\/v1/);
  expect(listProblem('rejected', openai)).toMatch(/OpenAI refused/);
});
