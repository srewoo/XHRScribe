import { Settings } from '@/types';

export const defaultSettings = (): Settings => ({
  aiProvider: 'openai',
  aiModel: 'gpt-4.1-mini',
  apiKeys: {},
  privacyMode: 'cloud',
  dataMasking: { enabled: true, maskPII: true, maskTokens: true, maskEmails: true, customPatterns: [] },
  filtering: {
    includeDomains: [],
    excludeDomains: [],
    includeTypes: ['XHR', 'Fetch', 'GraphQL'],
    minDuration: 0,
    maxRequestSize: 10485760,
  },
  advanced: { temperature: 0.7, retryAttempts: 3, timeout: 30000, cacheResponses: true },
});
