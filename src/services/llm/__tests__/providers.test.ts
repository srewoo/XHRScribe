import { Settings } from '@/types';
import { checkBaseUrl, connectionFor, labelOf } from '../providers';

const settings = (over: Partial<Settings>) => ({ apiKeys: {}, ...over }) as Settings;

describe('checkBaseUrl', () => {
  it.each([
    ['https://openrouter.ai/api/v1/', 'https://openrouter.ai/api/v1'],
    [' https://a.example/v1/chat/completions ', 'https://a.example/v1'],
    ['https://a.example/v1/models', 'https://a.example/v1'],
    ['http://localhost:1234/v1', 'http://localhost:1234/v1'],
    ['http://192.168.1.20:8000/v1', 'http://192.168.1.20:8000/v1'],
    ['http://gpu-box:8000', 'http://gpu-box:8000'],
  ])('accepts %s', (input, url) => expect(checkBaseUrl(input)).toEqual({ url }));

  it.each([
    ['', /full address/], ['openrouter.ai/api', /full address/], ['ftp://a.example', /https/], ['javascript:alert(1)', /https/],
    ['http://api.example.com/v1', /Use https/], ['http://10.evil.example/v1', /Use https/], ['http://127.0.0.1.evil.example', /Use https/],
    ['https://user:pass@a.example/v1', /sign-in details/], ['https://a.example/v1?key=1', /\? or #/],
  ])('refuses %s', (input, reason) => expect(checkBaseUrl(input).error).toMatch(reason));
});

describe('connectionFor', () => {
  it('needs a key for a hosted provider, an address for a custom one, and nothing for Ollama', () => {
    expect(connectionFor('openai', settings({ apiKeys: { openai: '  ' } }))).toBeUndefined();
    expect(connectionFor('openai', settings({ apiKeys: { openai: ' k ' } }))).toMatchObject({ apiKey: 'k' });
    expect(connectionFor('custom', settings({ apiKeys: { custom: 'k' } }))).toBeUndefined();
    expect(connectionFor('custom', settings({ customProvider: { name: '', baseUrl: 'https://a.example/v1' } }))).toMatchObject({ baseUrl: 'https://a.example/v1', name: 'Custom provider' });
    expect(connectionFor('local')).toBeDefined();
  });

  it('uses the name the user gave', () => {
    expect(labelOf('custom', settings({ customProvider: { name: ' Groq ', baseUrl: '' } }))).toBe('Groq');
  });
});
