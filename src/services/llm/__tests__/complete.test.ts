import axios from 'axios';
import { CompletionError, complete } from '../complete';
import { costOf } from '../pricing';

jest.mock('@/services/rateLimit/RateLimiter', () => ({ RateLimiter: { getInstance: () => ({ waitForSlot: async () => undefined }) } }));

const post = jest.spyOn(axios, 'post');
const get = jest.spyOn(axios, 'get');
const ask = { system: 's', user: 'u', retries: 0 } as const;
const failure = (status: number, error?: string) => Object.assign(new Error('failed'), { isAxiosError: true, response: { status, data: { error }, headers: {} } });

beforeEach(() => { post.mockReset(); get.mockReset(); });

describe('complete', () => {
  it('reads an OpenAI answer and its usage', async () => {
    post.mockResolvedValue({ data: { choices: [{ message: { content: '{}' } }], usage: { prompt_tokens: 3, completion_tokens: 2 } } });
    await expect(complete({ ...ask, provider: 'openai', model: 'gpt-4.1-mini', apiKey: 'k' })).resolves.toEqual({ text: '{}', inputTokens: 3, outputTokens: 2 });
  });

  it('sends Claude no temperature, which current models refuse', async () => {
    post.mockResolvedValue({ data: { content: [{ type: 'text', text: '{}' }], usage: { input_tokens: 1, output_tokens: 1 } } });
    await complete({ ...ask, provider: 'anthropic', model: 'claude-haiku-4-5-20251001', apiKey: 'k' });
    expect(post.mock.calls[0][1]).not.toHaveProperty('temperature');
  });

  it('keeps the Gemini key out of the address', async () => {
    post.mockResolvedValue({ data: { candidates: [{ content: { parts: [{ text: '{}' }] } }] } });
    await complete({ ...ask, provider: 'gemini', model: 'gemini-2.5-flash', apiKey: 'secret-key' });
    expect(post.mock.calls[0][0]).not.toContain('secret-key');
  });

  it('uses the installed Ollama tag', async () => {
    get.mockResolvedValue({ data: { models: [{ name: 'qwen2.5-coder:7b' }] } });
    post.mockResolvedValue({ data: { message: { content: '{}' } } });
    await complete({ ...ask, provider: 'local', model: 'qwen2.5-coder' });
    expect(post.mock.calls[0][1]).toMatchObject({ model: 'qwen2.5-coder:7b' });
  });

  it('names the models that are installed when the chosen one is not', async () => {
    get.mockResolvedValue({ data: { models: [{ name: 'phi3:latest' }] } });
    await expect(complete({ ...ask, provider: 'local', model: 'qwen2.5-coder' })).rejects.toThrow(/phi3:latest/);
  });

  it('asks for a key instead of calling without one', async () => {
    await expect(complete({ ...ask, provider: 'openai', model: 'gpt-4.1-mini' })).rejects.toThrow(/API key in Settings/);
    expect(post).not.toHaveBeenCalled();
  });

  it('does not retry a rejected key', async () => {
    post.mockRejectedValue(failure(401));
    await expect(complete({ ...ask, retries: 3, provider: 'openai', model: 'gpt-4.1-mini', apiKey: 'k' })).rejects.toBeInstanceOf(CompletionError);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('explains how to let the extension reach Ollama', async () => {
    get.mockRejectedValue(failure(403));
    await expect(complete({ ...ask, provider: 'local', model: 'qwen2.5-coder' })).rejects.toThrow(/OLLAMA_ORIGINS/);
  });

  it('retries a failure that may pass', async () => {
    jest.useFakeTimers();
    post.mockRejectedValueOnce(failure(503)).mockResolvedValue({ data: { choices: [{ message: { content: 'ok' } }] } });
    const answer = complete({ ...ask, retries: 1, provider: 'openai', model: 'gpt-4.1-mini', apiKey: 'k' });
    await jest.advanceTimersByTimeAsync(5000);
    await expect(answer).resolves.toMatchObject({ text: 'ok' });
    jest.useRealTimers();
  });

  it('stops when cancelled', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(complete({ ...ask, provider: 'openai', model: 'gpt-4.1-mini', apiKey: 'k', signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
  });
});

it('charges nothing for a local model and something for a hosted one', () => {
  expect(costOf('qwen2.5-coder', 1e6, 1e6)).toBe(0);
  expect(costOf('gpt-4.1-mini', 1e6, 1e6)).toBeGreaterThan(0);
});
