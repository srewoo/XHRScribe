import axios from 'axios';

export type KeyProvider = 'openai' | 'anthropic' | 'gemini';
export type KeyStatus = 'idle' | 'checking' | 'valid' | 'rejected' | 'unreachable';

const TIMEOUT_MS = 10000;
const REJECTED_CODES = [400, 401, 403];

const requests: Record<KeyProvider, (key: string) => Promise<unknown>> = {
  openai: (key) => axios.get('https://api.openai.com/v1/models', {
    headers: { Authorization: `Bearer ${key}` }, timeout: TIMEOUT_MS,
  }),
  anthropic: (key) => axios.post('https://api.anthropic.com/v1/messages', {
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 1,
    messages: [{ role: 'user', content: 'hi' }],
  }, {
    headers: {
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    timeout: TIMEOUT_MS,
  }),
  gemini: (key) => axios.get('https://generativelanguage.googleapis.com/v1/models', {
    headers: { 'x-goog-api-key': key }, timeout: TIMEOUT_MS,
  }),
};

/** A refused key and a failed connection need different fixes, so tell them apart. */
export async function verifyApiKey(provider: KeyProvider, key: string): Promise<KeyStatus> {
  try {
    await requests[provider](key);
    return 'valid';
  } catch (error) {
    const status = (error as { response?: { status?: number } } | null)?.response?.status;
    return status !== undefined && REJECTED_CODES.includes(status) ? 'rejected' : 'unreachable';
  }
}
