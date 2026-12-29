import { AIModel, AIProvider, RecordingSession } from '@/types';
import { getEndpointSignature } from '@/services/EndpointGrouper';
import { costOf, highestCost } from '@/services/llm/pricing';
import { templatesFor } from '@/services/spec/pathTemplates';
import { GenerateChecks } from './form';

/**
 * Default ceiling for a single generation run. Overridable via
 * settings.advanced.maxGenerationCost. (plan.md 3.3)
 */
export const DEFAULT_COST_CAP_USD = 0.5;

// The benchmark APIs, whose bodies are small, used 630 to 770 tokens per endpoint in all.
// These allow for larger bodies, which the prompt cuts at 2,000 characters.
const INPUT_TOKENS_PER_ENDPOINT = 900;
const OUTPUT_TOKENS_PER_ENDPOINT: Record<GenerateChecks['testCoverage'], number> = { minimal: 170, standard: 300, exhaustive: 570 };

export interface CostEstimate {
  /** Undefined when the model's price isn't known. */
  cost: number | undefined;
  /** The cost, or what the dearest known model would charge. */
  upperCost: number;
  endpointCount: number;
  estimatedTokens: number;
}

export function costLabel({ cost, estimatedTokens }: CostEstimate, { local, noModel }: { local: boolean; noModel: boolean }): string {
  if (local) return 'Free, runs locally';
  if (noModel || cost === 0) return 'Free, no model needed';
  if (cost === undefined) return `About ${estimatedTokens.toLocaleString('en-US')} tokens, price not known`;
  return cost < 0.01 ? 'Under $0.01' : `About $${cost.toFixed(2)}`;
}

export function estimateCost(
  session: RecordingSession,
  provider: AIProvider,
  model: AIModel,
  options: GenerateChecks,
  excludedEndpoints: Set<string>,
): CostEstimate {
  const uniqueEndpoints = new Set<string>();
  const templates = templatesFor(session.requests);
  session.requests.forEach(request => {
    const sig = getEndpointSignature(request, templates);
    if (!excludedEndpoints.has(sig)) {
      uniqueEndpoints.add(sig);
    }
  });

  const endpointCount = uniqueEndpoints.size;
  if (endpointCount === 0) return { cost: 0, upperCost: 0, endpointCount: 0, estimatedTokens: 0 };

  // Only suggestions for extra cases use the model. The rest comes from the recording.
  if (!options.includeErrorScenarios && !options.includeEdgeCases && !options.includeSecurityTests) return { cost: 0, upperCost: 0, endpointCount, estimatedTokens: 0 };
  const input = endpointCount * INPUT_TOKENS_PER_ENDPOINT;
  const output = endpointCount * OUTPUT_TOKENS_PER_ENDPOINT[options.testCoverage];
  const cost = costOf(provider, model, input, output);
  return { cost, upperCost: cost ?? highestCost(input, output), endpointCount, estimatedTokens: input + output };
}
