import { AIModel, AIProvider, GenerationOptions, Settings } from '@/types';
import { Logger } from '@/services/logging/Logger';
import { Completion, CompletionError, complete } from './llm/complete';
import { connectionFor } from './llm/providers';
import type { Ask } from './spec/enrich';
import { PlanOptions } from './spec/types';

/** Tried in this order when the chosen provider fails. Only those with a key. */
const FALLBACKS: ReadonlyArray<{ provider: 'openai' | 'anthropic' | 'gemini'; model: AIModel }> = [
  { provider: 'gemini', model: 'gemini-2.5-flash' },
  { provider: 'openai', model: 'gpt-4.1-mini' },
  { provider: 'anthropic', model: 'claude-haiku-4-5-20251001' },
];
/** One failure can be bad luck. After two in a row a provider is not asked again. */
const MAX_FAILURES = 2;

export function planOptions(options: GenerationOptions): PlanOptions {
  return {
    coverage: options.testCoverage ?? 'standard',
    auth: options.includeAuth,
    errors: options.includeErrorScenarios,
    edge: options.includeEdgeCases ?? true,
    security: options.includeSecurityTests,
    performance: options.includePerformanceTests,
    uniqueData: options.generateMockData,
  };
}

interface Candidate { provider: AIProvider; model: AIModel; apiKey?: string; baseUrl?: string; name?: string; failures: number }

function candidatesFor({ provider, model }: GenerationOptions, settings: Settings | undefined): Candidate[] {
  const keys = settings?.apiKeys ?? {};
  const chosen: Candidate = { ...connectionFor(provider, settings), provider, model, failures: 0 };
  // Someone who picked a local model or their own server chose where the traffic goes.
  if (provider === 'local' || provider === 'custom') return [chosen];
  return [
    chosen,
    ...FALLBACKS.filter((other) => other.provider !== provider && keys[other.provider]).map((other) => ({ ...other, apiKey: keys[other.provider], failures: 0 })),
  ];
}

export interface Asker {
  ask: Ask;
  /** Providers that answered, first choice or not. */
  answeredBy: Set<AIProvider>;
}

/** Asks the chosen model, and the next provider when it can't answer. */
export function createAsker(options: GenerationOptions, settings: Settings | undefined, signal?: AbortSignal): Asker {
  const candidates = candidatesFor(options, settings);
  const answeredBy = new Set<AIProvider>();
  let lastError: Error = new Error('No AI provider is set up.');
  const ask: Ask = async (question): Promise<Completion> => {
    for (const candidate of candidates) {
      if (candidate.failures >= MAX_FAILURES) continue;
      const { provider, model, apiKey, baseUrl, name } = candidate;
      try {
        const answer = await complete({ provider, model, apiKey, baseUrl, name, ...question, signal });
        candidate.failures = 0;
        answeredBy.add(provider);
        return answer;
      } catch (error) {
        if (signal?.aborted) throw error;
        // The first choice explains the most, so its reason is the one reported.
        const reason = error instanceof Error ? error : new Error(String(error));
        if (candidate === candidates[0]) lastError = reason;
        candidate.failures = reason instanceof CompletionError ? MAX_FAILURES : candidate.failures + 1;
        Logger.getInstance().warn(`${provider} did not answer: ${reason.message}`, null, 'generation');
      }
    }
    throw lastError;
  };
  return { ask, answeredBy };
}
