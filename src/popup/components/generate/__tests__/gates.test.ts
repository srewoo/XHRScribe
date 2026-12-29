import { RecordingSession, Settings } from '@/types';
import { DEFAULT_FORM } from '../form';
import { confirmGates, recipients } from '../gates';

const session = (body: unknown) => ({
  id: 's', name: 's', url: 'https://a.com', startTime: 0,
  requests: [{ id: 'r', method: 'POST', url: 'https://a.com/users', status: 200, type: 'XHR', timestamp: 0, requestBody: body }],
} as unknown as RecordingSession);
const withCap = (maxGenerationCost: number) => ({ apiKeys: { openai: 'k' }, advanced: { maxGenerationCost } } as unknown as Settings);
const run = (askConfirm: jest.Mock, over: Partial<Parameters<typeof confirmGates>[0]> = {}) =>
  confirmGates({ session: session({ a: 1 }), form: DEFAULT_FORM, excluded: new Set(), settings: withCap(5), askConfirm, ...over });

describe.each(['tests', 'bundle'] as const)('confirmGates in %s mode', (mode) => {
  const form = { ...DEFAULT_FORM, mode };

  it('asks nothing for clean data within the limit', async () => {
    const ask = jest.fn();
    expect(await run(ask, { form })).toBe(true);
    expect(ask).not.toHaveBeenCalled();
  });

  it('stops when the person declines to send sensitive data', async () => {
    const ask = jest.fn().mockResolvedValue(false);
    expect(await run(ask, { form, session: session({ email: 'jane.roe@example.com' }) })).toBe(false);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(ask.mock.calls[0][0].title).toMatch(/sensitive/);
  });

  it('asks before going over the cost limit', async () => {
    const ask = jest.fn().mockResolvedValue(true);
    expect(await run(ask, { form, settings: withCap(0) })).toBe(true);
    expect(ask.mock.calls[0][0].message).toMatch(/\$0\.00 limit/);
  });

  it('skips both questions for a local model', async () => {
    const ask = jest.fn();
    const local = { ...form, provider: 'local', model: 'llama-3.2' } as typeof form;
    expect(await run(ask, { form: local, session: session({ email: 'jane.roe@example.com' }), settings: withCap(0) })).toBe(true);
    expect(ask).not.toHaveBeenCalled();
  });
});

describe('who receives the data', () => {
  const settings = (apiKeys: Settings['apiKeys']) => ({ ...withCap(0), apiKeys }) as Settings;
  const personal = session({ email: 'jane.roe@example.com' });

  it('asks nothing without a key, because nothing is sent', async () => {
    const ask = jest.fn();
    expect(await run(ask, { session: personal, settings: settings({}) })).toBe(true);
    expect(ask).not.toHaveBeenCalled();
  });

  it('names the provider the run falls back to', async () => {
    const ask = jest.fn().mockResolvedValue(false);
    await run(ask, { form: { ...DEFAULT_FORM, provider: 'openai' }, session: personal, settings: settings({ anthropic: 'k' }) });
    expect(ask.mock.calls[0][0].message).toMatch(/Anthropic|Claude/);
    expect(ask.mock.calls[0][0].message).not.toMatch(/OpenAI/);
  });

  it('names a custom provider, and nobody else', async () => {
    const ask = jest.fn().mockResolvedValue(false);
    const own = { ...settings({ openai: 'k' }), customProvider: { name: 'My gateway', baseUrl: 'https://llm.example.com/v1' } } as Settings;
    await run(ask, { form: { ...DEFAULT_FORM, provider: 'custom', model: 'm' }, session: personal, settings: own });
    expect(ask.mock.calls[0][0].message).toMatch(/My gateway/);
    expect(recipients('custom', own)).toEqual(['custom']);
    expect(recipients('openai', own)).toEqual(['openai']);
    expect(recipients('custom', settings({ openai: 'k' }))).toEqual([]);
  });

  it('asks before a run whose price is unknown and could pass the limit', async () => {
    const ask = jest.fn().mockResolvedValue(true);
    await run(ask, { form: { ...DEFAULT_FORM, model: 'gpt-brand-new' }, settings: withCap(0) });
    expect(ask.mock.calls[0][0].title).toMatch(/without a known price/);
  });

  it('lists the chosen provider first', () => {
    expect(recipients('gemini', settings({ openai: 'k', gemini: 'k' }))).toEqual(['gemini', 'openai']);
  });
});
