import { AIService } from '../AIService';
import { GenerationOptions, GenerationProgress, ParallelGenerationOrchestrator } from '../ParallelGenerationOrchestrator';
import { recording } from '../spec/__fixtures__/sessions';

const orchestrator = ParallelGenerationOrchestrator.getInstance();
const shop = recording('shop');
const off: GenerationOptions = {
  enableAssertions: false, enablePerformance: false, enableOpenAPI: false, enableGraphQL: false, enableScenarios: false, enableDataDriven: false,
  enableSecurity: false, enableAutoHealing: false, enableEnvironment: false, enableAITests: false, framework: 'jest', maxConcurrency: 3,
};

describe('ParallelGenerationOrchestrator', () => {
  afterEach(() => jest.restoreAllMocks());

  it('gives the test task the whole recording and names what was excluded', async () => {
    const generate = jest.spyOn(AIService.getInstance(), 'generateTests').mockResolvedValue({ code: 'x' } as never);
    const result = await orchestrator.generateAll(shop, { ...off, enableAITests: true, excludedEndpoints: ['GET:/api/health'] });
    expect(generate.mock.calls[0][0]).toBe(shop);
    expect([...generate.mock.calls[0][2]!]).toEqual(['GET:/api/health']);
    expect(orchestrator.testCodeOf(result)).toBe('x');
  });

  it('reports the reason when tests could not be made, and still delivers the rest', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest.spyOn(AIService.getInstance(), 'generateTests').mockRejectedValue(new Error('No API requests selected'));
    const result = await orchestrator.generateAll(shop, { ...off, enableAITests: true, enableOpenAPI: true });
    expect(result.openapi).toHaveProperty('paths');
    expect(() => orchestrator.testCodeOf(result)).toThrow('No API requests selected');
  });

  it('runs every other task on a real recording without errors', async () => {
    const all = Object.fromEntries(Object.entries(off).map(([key, value]) => [key, key.startsWith('enable') ? key !== 'enableAITests' : value])) as unknown as GenerationOptions;
    expect((await orchestrator.generateAll(shop, all)).errors).toEqual([]);
  });

  it('reports progress as a percentage that ends at 100', async () => {
    const seen: GenerationProgress[] = [];
    await orchestrator.generateAll(shop, { ...off, enableOpenAPI: true, enableEnvironment: true }, (progress) => seen.push({ ...progress }));
    expect(seen.every(({ overall }) => overall >= 0 && overall <= 100)).toBe(true);
    expect(seen[seen.length - 1].overall).toBe(100);
  });
});
