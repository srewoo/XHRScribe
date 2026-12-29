import { GenerationOptions, Settings } from '@/types';
import { recording, sessionOf } from '../spec/__fixtures__/sessions';
import { AIService } from '../AIService';
import { CacheService } from '../cache/CacheService';
import { complete } from '../llm/complete';

jest.mock('../llm/complete', () => ({ ...jest.requireActual('../llm/complete'), complete: jest.fn() }));

const ask = complete as jest.Mock;
const service = AIService.getInstance();
const options = {
  framework: 'jest', provider: 'openai', model: 'gpt-4.1-mini', includeAuth: true, includeErrorScenarios: true, includeSecurityTests: true,
  includePerformanceTests: false, generateMockData: true, complexity: 'intermediate',
} as GenerationOptions;
const use = (settings: object) => { (service as unknown as { storageService: object }).storageService = { getSettings: async () => settings as Settings }; };

beforeEach(() => {
  (chrome.storage.local.get as jest.Mock).mockResolvedValue({});
  (chrome.storage.local.set as jest.Mock).mockResolvedValue(undefined);
  CacheService.getInstance().clear();
  use({ apiKeys: { openai: 'k' }, advanced: { cacheResponses: true } });
  ask.mockReset().mockResolvedValue({ text: '{"cases":[],"rules":[]}', inputTokens: 100, outputTokens: 10 });
});

it('returns a file that covers the whole recording', async () => {
  const test = await service.generateTests(recording('shop'), options);
  expect(test.validation).toMatchObject({ syntaxOk: true, endpoints: { covered: 12, total: 12 }, responses: { covered: 15, total: 15 } });
  expect(test.estimatedTokens).toBeGreaterThan(0);
});

it('still returns the recorded tests when the model fails, and says so', async () => {
  ask.mockRejectedValue(new Error('OpenAI is having problems (503).'));
  const test = await service.generateTests(recording('shop'), options);
  expect(test.validation!.endpoints.covered).toBe(12);
  expect(test.warnings!.join(' ')).toMatch(/No AI suggestions were added.*503/);
});

it('repeats a saved result, but not for another framework', async () => {
  const first = await service.generateTests(recording('shop'), options);
  const calls = ask.mock.calls.length;
  const again = await service.generateTests(recording('shop'), options);
  expect(again.code).toBe(first.code);
  expect(ask).toHaveBeenCalledTimes(calls);
  const other = await service.generateTests(recording('shop'), { ...options, framework: 'playwright' });
  expect(other.code).toContain('@playwright/test');
});

it('does not send a local user to a cloud provider', async () => {
  ask.mockRejectedValue(new Error('Ollama is not running.'));
  await service.generateTests(recording('shop'), { ...options, provider: 'local', model: 'qwen2.5-coder' });
  expect(new Set(ask.mock.calls.map(([{ provider }]) => provider))).toEqual(new Set(['local']));
});

it('refuses a recording with nothing to test', async () => {
  await expect(service.generateTests(sessionOf(), options)).rejects.toThrow('There is nothing to test');
});

it('stops when cancelled', async () => {
  ask.mockImplementation(async () => { service.cancel(); throw new DOMException('Generation cancelled', 'AbortError'); });
  await expect(service.generateTests(recording('shop'), options)).rejects.toMatchObject({ name: 'AbortError' });
});
