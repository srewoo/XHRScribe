import { GeneratedTest, GenerationOptions, GenerationProgressCallback, RecordingSession, Settings } from '@/types';
import { CacheService } from '@/services/cache/CacheService';
import { Logger } from '@/services/logging/Logger';
import { CorrectionTracker } from './CorrectionTracker';
import { StorageService } from './StorageService';
import { createAsker, planOptions } from './generation';
import { costOf } from './llm/pricing';
import { applyAuthGuide } from './spec/authGuide';
import { Ask, Enrichment, enrichPlan } from './spec/enrich';
import { coverageScore, suiteFacts, syntaxError } from './spec/facts';
import { Plan, buildPlan, finishSuite } from './spec/planner';
import { renderSuite } from './spec/render';

const SOURCE = 'AIService';
const CLOUD_CONCURRENCY = 5;

const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** What the user should know about the suggestions they didn't get. */
function enrichmentWarnings({ failures, asked }: Enrichment): string[] {
  if (failures.length === 0) return [];
  const reasons = [...new Set(failures.map(({ reason }) => reason))];
  const scope = failures.length === asked ? 'No AI suggestions were added' : `AI suggestions are missing for ${failures.map(({ endpoint }) => endpoint).join(', ')}`;
  return [`${scope}. ${reasons.join(' ')} The tests from your recording are complete.`];
}

/**
 * Turns a recording into a test file. The recording alone decides the tests
 * that run by default; the model only suggests opt-in cases on top.
 */
export class AIService {
  private static instance: AIService;
  private readonly storageService = StorageService.getInstance();
  private abortController: AbortController | null = null;

  static getInstance(): AIService {
    AIService.instance ??= new AIService();
    return AIService.instance;
  }

  cancel(): void {
    this.abortController?.abort();
    this.abortController = null;
  }

  async generateTests(session: RecordingSession, options: GenerationOptions, excludedEndpoints: ReadonlySet<string> = new Set(), onProgress?: GenerationProgressCallback): Promise<GeneratedTest> {
    const controller = new AbortController();
    this.abortController = controller;
    try {
      const settings = (await this.storageService.getSettings()) ?? undefined;
      const cacheKey = settings?.advanced?.cacheResponses === false ? undefined : CacheService.generateKey(session.id, {
        options, excluded: [...excludedEndpoints].sort(), requests: session.requests.map(({ id }) => id), authGuide: settings?.authGuide ?? '',
      });
      const cached = cacheKey ? await this.fromCache(cacheKey) : undefined;
      if (cached) return await this.withCorrections({ ...cached, warnings: [...(cached.warnings ?? []), 'This is a saved result for the same recording and options.'] });

      const { test, complete } = await this.build(session, options, settings, excludedEndpoints, controller.signal, onProgress);
      // A run the model only half finished should be tried again, not repeated from memory.
      if (cacheKey && complete) CacheService.getInstance().set(cacheKey, test);
      return await this.withCorrections(test);
    } catch (error) {
      if (controller.signal.aborted) throw new DOMException('Generation cancelled', 'AbortError');
      Logger.getInstance().error('Test generation failed', error, SOURCE);
      throw error;
    } finally {
      if (this.abortController === controller) this.abortController = null;
    }
  }

  private async fromCache(key: string): Promise<GeneratedTest | undefined> {
    try {
      const cache = CacheService.getInstance();
      await cache.hydrate();
      return (cache.get(key) as GeneratedTest | null) ?? undefined;
    } catch (error) {
      Logger.getInstance().warn('Could not read saved results', { error: reasonOf(error) }, SOURCE);
      return undefined;
    }
  }

  private async build(session: RecordingSession, options: GenerationOptions, settings: Settings | undefined, excluded: ReadonlySet<string>, signal: AbortSignal, onProgress?: GenerationProgressCallback): Promise<{ test: GeneratedTest; complete: boolean }> {
    const wanted = planOptions(options);
    const plan = buildPlan(session, wanted, excluded);
    if (plan.suite.cases.length === 0) {
      throw new Error(['There is nothing to test in this selection.', ...plan.suite.notes].join(' '));
    }
    const { ask, answeredBy } = createAsker(options, settings, signal);
    const guideWarnings = await this.readGuide(plan, settings?.authGuide, ask);
    const enrichment = await enrichPlan({
      plan, options: wanted, ask, signal,
      concurrency: options.provider === 'local' ? 1 : CLOUD_CONCURRENCY,
      instructions: options.customPrompt,
      onProgress: (done, total, endpoint) => onProgress?.(done, total, 'Asking for extra cases', endpoint),
    });
    if (signal.aborted) throw new DOMException('Generation cancelled', 'AbortError');
    finishSuite(plan.suite);

    const code = renderSuite(plan.suite, options.framework);
    const facts = suiteFacts(plan.suite, plan.contracts, code, options.framework);
    const others = [...answeredBy].filter((provider) => provider !== options.provider);
    const test: GeneratedTest = {
      id: `test-${Date.now()}`,
      framework: options.framework,
      code,
      qualityScore: coverageScore(facts),
      estimatedTokens: enrichment.inputTokens + enrichment.outputTokens,
      estimatedCost: costOf(options.provider, options.model, enrichment.inputTokens, enrichment.outputTokens),
      warnings: [
        ...(facts.syntaxError ? [`This file has a syntax error: ${facts.syntaxError}. Please report it.`] : []),
        ...guideWarnings,
        ...enrichmentWarnings(enrichment),
        ...(others.length > 0 ? [`${options.provider} didn't answer some questions, so ${others.join(' and ')} did.`] : []),
        ...plan.suite.notes,
      ],
      validation: facts,
      metadata: { modelCases: enrichment.added, env: plan.suite.env, notes: plan.suite.notes },
    };
    return { test, complete: enrichment.failures.length === 0 && guideWarnings.length === 0 };
  }

  private async readGuide(plan: Plan, guide: string | undefined, ask: Ask): Promise<string[]> {
    if (!guide?.trim()) return [];
    try {
      await applyAuthGuide(plan, guide.trim(), ask);
      return [];
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw error;
      return [`Your authentication notes were not applied. ${reasonOf(error)}`];
    }
  }

  /** Repeats the edits the user made to earlier files, unless they would break this one. */
  private async withCorrections(test: GeneratedTest): Promise<GeneratedTest> {
    try {
      const { code, count } = await CorrectionTracker.getInstance().apply(test.code, test.framework);
      if (count === 0) return test;
      const usable = !syntaxError(code, test.framework);
      const note = usable
        ? `Applied ${count} saved ${count === 1 ? 'correction' : 'corrections'} from your earlier edits.`
        : 'Your saved corrections would break this file, so they were left out.';
      return { ...test, code: usable ? code : test.code, warnings: [...(test.warnings ?? []), note] };
    } catch (error) {
      Logger.getInstance().warn('Could not apply corrections', { error: reasonOf(error) }, SOURCE);
      return test;
    }
  }
}
