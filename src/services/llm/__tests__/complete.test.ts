import axios from 'axios';
import { CompletionError, complete } from '../complete';
import { costOf } from '../pricing';

jest.mock('@/services/rateLimit/RateLimiter', () => ({ RateLimiter: { getInstance: () => ({ waitForSlot: async () => undefined }) } }));

const post = jest.spyOn(axios, 'post');
const get = jest.spyOn(axios, 'get');
const ask = { system: 's', user: 'u', retries: 0 } as const;
const failure = (status: number, error?: string) => Object.assign(new Error('failed'), { isAxiosError: true, response: { status, data: { error }, headers: {} } });

beforeEach(() => { post.mockReset(); get.mockReset(); });

describe('a custom provider', () => {
  const custom = { ...ask, provider: 'custom', name: 'My gateway', model: 'm1' } as const;
  const answer = { data: { choices: [{ message: { content: '<think>{"a":1}</think>{"cases":[]}' } }] } };

  it('is called at its own address, with its key', async () => {
    post.mockResolvedValue(answer);
    await expect(complete({ ...custom, baseUrl: 'https://one.example/v1', apiKey: 'k' })).resolves.toMatchObject({ text: '{"cases":[]}' });
    expect(post.mock.calls[0][0]).toBe('https://one.example/v1/chat/completions');
    expect(post.mock.calls[0][2]).toMatchObject({ headers: { Authorization: 'Bearer k' } });
  });

  it('needs no key', async () => {
    post.mockResolvedValue(answer);
    await complete({ ...custom, baseUrl: 'http://localhost:1234/v1' });
    expect((post.mock.calls[0][2] as { headers: object }).headers).not.toHaveProperty('Authorization');
  });

  it('repeats the question without a setting the server refuses, and remembers it', async () => {
    post.mockRejectedValueOnce(failure(400, "'response_format.type' must be 'json_schema' or 'text'")).mockResolvedValue(answer);
    const request = { ...custom, baseUrl: 'https://strict.example/v1' };
    await complete(request);
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[1][1]).not.toHaveProperty('response_format');
    await complete(request);
    expect(post).toHaveBeenCalledTimes(3);
    expect(post.mock.calls[2][1]).not.toHaveProperty('response_format');
  });

  it('gives up on other bad requests, in the words of the server', async () => {
    post.mockRejectedValue(failure(400, 'model m1 does not exist'));
    await expect(complete({ ...custom, retries: 3, baseUrl: 'https://two.example/v1' })).rejects.toThrow(/My gateway.*m1 does not exist/);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('asks for an address or a model instead of calling without one', async () => {
    await expect(complete(custom)).rejects.toThrow(/address of your custom provider/);
    await expect(complete({ ...custom, model: '', baseUrl: 'https://one.example/v1' })).rejects.toThrow(/Choose an AI model/);
    expect(post).not.toHaveBeenCalled();
  });
});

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

  it('accepts the full Ollama tag the model list shows', async () => {
    get.mockResolvedValue({ data: { models: [{ name: 'qwen2.5-coder:7b' }, { name: 'qwen2.5-coder:14b' }] } });
    post.mockResolvedValue({ data: { message: { content: '{}' } } });
    await complete({ ...ask, provider: 'local', model: 'qwen2.5-coder:14b' });
    expect(post.mock.calls[0][1]).toMatchObject({ model: 'qwen2.5-coder:14b' });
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
  expect(costOf('local', 'qwen2.5-coder', 1e6, 1e6)).toBe(0);
  expect(costOf('openai', 'gpt-4.1-mini', 1e6, 1e6)).toBeGreaterThan(0);
});

it('does not call a model free because its price is unknown', () => {
  expect(costOf('openai', 'gpt-brand-new', 1e6, 1e6)).toBeUndefined();
  expect(costOf('custom', 'gpt-4.1-mini', 1e6, 1e6)).toBeUndefined();
});

it('prices a dated release like the model it is', () => {
  expect(costOf('openai', 'gpt-4.1-mini-2025-04-14', 1e6, 0)).toBe(costOf('openai', 'gpt-4.1-mini', 1e6, 0));
});
