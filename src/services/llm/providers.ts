import { AIProvider, Settings } from '@/types';

export const PROVIDER_LABELS: Record<AIProvider, string> = {
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  gemini: 'Google Gemini',
  custom: 'Custom provider',
  local: 'Local (Ollama)',
};

export const PROVIDERS = Object.keys(PROVIDER_LABELS) as AIProvider[];

/** Everything needed to reach one provider. Holds a decrypted key: never log it. */
export interface Connection {
  provider: AIProvider;
  name: string;
  apiKey?: string;
  /** Only for a custom provider. */
  baseUrl?: string;
}

type ProviderSettings = Pick<Settings, 'apiKeys' | 'customProvider'>;

export const labelOf = (provider: AIProvider, settings?: ProviderSettings): string =>
  (provider === 'custom' && settings?.customProvider?.name.trim()) || PROVIDER_LABELS[provider];

/** Addresses on this machine or a private network, where plain HTTP is normal. */
function isPrivateHost(host: string): boolean {
  return host === '[::1]' || !/[.:]/.test(host) || /\.(local|localhost|internal|lan)$/.test(host)
    || /^(127|10)(\.\d{1,3}){3}$/.test(host) || /^192\.168(\.\d{1,3}){2}$/.test(host) || /^172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2}$/.test(host);
}

export type BaseUrl = { url: string; error?: undefined } | { url?: undefined; error: string };

/** Checks the address of an OpenAI-compatible API, and trims the endpoint people paste with it. */
export function checkBaseUrl(input: string): BaseUrl {
  let url: URL;
  try { url = new URL(input.trim()); } catch { return { error: 'Enter a full address, such as https://openrouter.ai/api/v1' }; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return { error: 'The address has to start with https:// or http://' };
  if (url.username || url.password) return { error: 'Leave the sign-in details out of the address and use the API key field' };
  if (url.search || url.hash) return { error: 'Remove everything from the ? or # onwards' };
  if (url.protocol === 'http:' && !isPrivateHost(url.hostname)) return { error: 'Use https:// here. Plain http:// is only for servers on your own network' };
  return { url: `${url.origin}${url.pathname}`.replace(/\/+$/, '').replace(/\/(chat\/completions|models)$/, '') };
}

/** How to reach a provider, or undefined while it isn't set up. */
export function connectionFor(provider: AIProvider, settings?: ProviderSettings): Connection | undefined {
  const name = labelOf(provider, settings);
  if (provider === 'local') return { provider, name };
  const apiKey = settings?.apiKeys?.[provider]?.trim() || undefined;
  if (provider !== 'custom') return apiKey ? { provider, name, apiKey } : undefined;
  const { url } = checkBaseUrl(settings?.customProvider?.baseUrl ?? '');
  return url ? { provider, name, apiKey, baseUrl: url } : undefined;
}
