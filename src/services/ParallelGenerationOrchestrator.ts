import { RecordingSession, TestFramework, GeneratedTest, GenerationOptions as AIGenerationOptions } from '@/types';
import { getEndpointSignature } from './EndpointGrouper';
import { SmartAssertionBuilder, AssertionSuggestion } from './SmartAssertionBuilder';
import { PerformanceAssertionGenerator, EndpointPerformanceProfile } from './PerformanceAssertionGenerator';
import { normalizeSession } from './spec/httpBody';
import { openApiSpec } from './spec/export/openapi';
import { templatesFor } from './spec/pathTemplates';
import { GraphQLSchemaInference, InferredGraphQLSchema } from './GraphQLSchemaInference';
import { ScenarioBuilder, ScenarioAnalysis } from './ScenarioBuilder';
import { DataDrivenGenerator, ParameterizedTest, DataDrivenConfig } from './DataDrivenGenerator';
import { SecurityTestGenerator, SecurityTestSuite } from './SecurityTestGenerator';
import { AutoHealingService, EndpointDiff } from './AutoHealingService';
import { EnvironmentExtractor, ExtractionResult } from './EnvironmentExtractor';
import { AIService } from './AIService';

export interface GenerationTask {
  id: string;
  type: GenerationType;
  status: 'pending' | 'running' | 'completed' | 'failed';
  progress: number;
  result?: any;
  error?: string;
  startTime?: number;
  endTime?: number;
}

export type GenerationType =
  | 'assertions'
  | 'performance'
  | 'openapi'
  | 'graphql'
  | 'scenarios'
  | 'dataDriven'
  | 'security'
  | 'autoHealing'
  | 'environment'
  | 'tests';

export interface ParallelGenerationResult {
  assertions?: AssertionSuggestion[];
  performance?: EndpointPerformanceProfile[];
  openapi?: Record<string, unknown>;
  graphql?: InferredGraphQLSchema;
  scenarios?: ScenarioAnalysis;
  dataDriven?: ParameterizedTest[];
  security?: SecurityTestSuite[];
  autoHealing?: EndpointDiff[];
  environment?: ExtractionResult;
  tests?: GeneratedTest[];
  timing: {
    total: number;
    byTask: Record<string, number>;
  };
  errors: Array<{ task: string; error: string }>;
}

export interface GenerationOptions {
  enableAssertions: boolean;
  enablePerformance: boolean;
  enableOpenAPI: boolean;
  enableGraphQL: boolean;
  enableScenarios: boolean;
  enableDataDriven: boolean;
  enableSecurity: boolean;
  enableAutoHealing: boolean;
  enableEnvironment: boolean;
  enableAITests?: boolean; // Generate AI-powered test scripts
  framework: TestFramework;
  maxConcurrency: number;
  excludedEndpoints?: string[]; // Endpoint signatures to exclude (e.g., "GET:/api/users")
  dataDrivenConfig?: DataDrivenConfig;
  // AI-specific options (only used when enableAITests is true)
  aiProvider?: 'openai' | 'anthropic' | 'gemini' | 'local';
  aiModel?: string;
  includeAuth?: boolean;
  includeErrorScenarios?: boolean;
  includePerformanceTests?: boolean;
  includeSecurityTests?: boolean;
  generateMockData?: boolean;
  includeEdgeCases?: boolean;
  testCoverage?: AIGenerationOptions['testCoverage'];
}

export type ProgressCallback = (progress: GenerationProgress) => void;

export interface GenerationProgress {
  overall: number;
  currentTask: string;
  completedTasks: string[];
  runningTasks: string[];
  pendingTasks: string[];
}

export class ParallelGenerationOrchestrator {
  private static instance: ParallelGenerationOrchestrator;
  private tasks: Map<string, GenerationTask> = new Map();
  private abortController: AbortController | null = null;

  private constructor() {}

  static getInstance(): ParallelGenerationOrchestrator {
    if (!ParallelGenerationOrchestrator.instance) {
      ParallelGenerationOrchestrator.instance = new ParallelGenerationOrchestrator();
    }
    return ParallelGenerationOrchestrator.instance;
  }

  async generateAll(
    session: RecordingSession,
    options: GenerationOptions,
    onProgress?: ProgressCallback
  ): Promise<ParallelGenerationResult> {
    const startTime = Date.now();
    this.abortController = new AbortController();
    this.tasks.clear();

    // The test task gets the whole recording: excluded requests still teach it
    // which path segments are ids. The others see only what was selected, parsed.
    const excluded = new Set(options.excludedEndpoints ?? []);
    const recording = session;
    const templates = templatesFor(recording.requests);
    session = normalizeSession({ ...recording, requests: recording.requests.filter((req) => !excluded.has(getEndpointSignature(req, templates))) });

    const result: ParallelGenerationResult = {
      timing: { total: 0, byTask: {} },
      errors: []
    };

    // Build task list based on options
    const taskConfigs: Array<{ type: GenerationType; enabled: boolean }> = [
      { type: 'tests', enabled: options.enableAITests ?? true }, // AI test generation (default: enabled)
      { type: 'environment', enabled: options.enableEnvironment },
      { type: 'assertions', enabled: options.enableAssertions },
      { type: 'performance', enabled: options.enablePerformance },
      { type: 'openapi', enabled: options.enableOpenAPI },
      { type: 'graphql', enabled: options.enableGraphQL },
      { type: 'scenarios', enabled: options.enableScenarios },
      { type: 'dataDriven', enabled: options.enableDataDriven },
      { type: 'security', enabled: options.enableSecurity },
      { type: 'autoHealing', enabled: options.enableAutoHealing }
    ];

    const enabledTasks = taskConfigs.filter(t => t.enabled).map(t => t.type);

    // Initialize tasks
    enabledTasks.forEach(type => {
      this.tasks.set(type, {
        id: type,
        type,
        status: 'pending',
        progress: 0
      });
    });

    // Report initial progress
    this.reportProgress(onProgress);

    // Process tasks in parallel batches
    const batches = this.createBatches(enabledTasks, options.maxConcurrency);

    for (const batch of batches) {
      if (this.abortController.signal.aborted) break;

      const batchPromises = batch.map(taskType =>
        this.executeTask(taskType, taskType === 'tests' || taskType === 'openapi' ? recording : session, options, result, onProgress)
      );

      await Promise.allSettled(batchPromises);
    }

    // Calculate timing
    result.timing.total = Date.now() - startTime;

    return result;
  }

  private createBatches(tasks: GenerationType[], maxConcurrency: number): GenerationType[][] {
    const batches: GenerationType[][] = [];
    for (let i = 0; i < tasks.length; i += maxConcurrency) {
      batches.push(tasks.slice(i, i + maxConcurrency));
    }
    return batches;
  }

  private async executeTask(
    type: GenerationType,
    session: RecordingSession,
    options: GenerationOptions,
    result: ParallelGenerationResult,
    onProgress?: ProgressCallback
  ): Promise<void> {
    const task = this.tasks.get(type)!;
    task.status = 'running';
    task.startTime = Date.now();
    this.reportProgress(onProgress);

    try {
      switch (type) {
        case 'tests':
          result.tests = await this.runAITestGeneration(session, options, task, onProgress);
          break;

        case 'environment':
          result.environment = await this.runEnvironmentExtraction(session, task, onProgress);
          break;

        case 'assertions':
          result.assertions = await this.runAssertionGeneration(session, options.framework, task, onProgress);
          break;

        case 'performance':
          result.performance = await this.runPerformanceAnalysis(session, task, onProgress);
          break;

        case 'openapi':
          result.openapi = openApiSpec(session, new Set(options.excludedEndpoints ?? []));
          break;

        case 'graphql':
          result.graphql = await this.runGraphQLInference(session, task, onProgress);
          break;

        case 'scenarios':
          result.scenarios = await this.runScenarioBuilding(session, task, onProgress);
          break;

        case 'dataDriven':
          result.dataDriven = await this.runDataDrivenGeneration(
            session,
            options.dataDrivenConfig || this.getDefaultDataDrivenConfig(),
            task,
            onProgress
          );
          break;

        case 'security':
          result.security = await this.runSecurityGeneration(session, task, onProgress);
          break;

        case 'autoHealing':
          result.autoHealing = await this.runAutoHealingAnalysis(session, task, onProgress);
          break;
      }

      task.status = 'completed';
      task.progress = 100;
      task.endTime = Date.now();
      result.timing.byTask[type] = task.endTime - task.startTime!;

    } catch (error) {
      task.status = 'failed';
      task.error = error instanceof Error ? error.message : 'Unknown error';
      task.endTime = Date.now();
      result.errors.push({ task: type, error: task.error });
    }

    this.reportProgress(onProgress);
  }

  private async runAITestGeneration(
    session: RecordingSession,
    options: GenerationOptions,
    task: GenerationTask,
    onProgress?: ProgressCallback
  ): Promise<GeneratedTest[]> {
    task.progress = 10;
    this.reportProgress(onProgress);

    const aiService = AIService.getInstance();

    // Build AI generation options from parallel options
    const aiOptions: AIGenerationOptions = {
      framework: options.framework,
      provider: options.aiProvider || 'openai',
      model: options.aiModel as any || 'gpt-4.1-mini',
      includeAuth: options.includeAuth ?? true,
      includeErrorScenarios: options.includeErrorScenarios ?? true,
      includePerformanceTests: options.includePerformanceTests ?? true,
      includeSecurityTests: options.includeSecurityTests ?? true,
      generateMockData: options.generateMockData ?? true,
      includeEdgeCases: options.includeEdgeCases,
      testCoverage: options.testCoverage,
      complexity: 'intermediate' as const
    };

    task.progress = 30;
    this.reportProgress(onProgress);

    try {
      // Generate tests using AIService
      const generatedTest = await aiService.generateTests(session, aiOptions, new Set(options.excludedEndpoints ?? []), (current, total, _stage) => {
        // Map AI progress (0-100%) to task progress (30-90%)
        const aiProgress = total > 0 ? (current / total) * 100 : 0;
        task.progress = 30 + (aiProgress * 0.6); // 30% to 90%
        this.reportProgress(onProgress);
      });

      task.progress = 100;
      this.reportProgress(onProgress);

      // Return as array for consistency
      return [generatedTest];
    } catch (error) {
      console.error('AI test generation failed:', error);
      throw error;
    }
  }

  private async runEnvironmentExtraction(
    session: RecordingSession,
    task: GenerationTask,
    onProgress?: ProgressCallback
  ): Promise<ExtractionResult> {
    task.progress = 50;
    this.reportProgress(onProgress);

    const extractor = EnvironmentExtractor.getInstance();
    const result = extractor.extractVariables(session);

    task.progress = 100;
    return result;
  }

  private async runAssertionGeneration(
    session: RecordingSession,
    framework: TestFramework,
    task: GenerationTask,
    onProgress?: ProgressCallback
  ): Promise<AssertionSuggestion[]> {
    const builder = SmartAssertionBuilder.getInstance();
    const suggestions: AssertionSuggestion[] = [];
    const total = session.requests.length;

    // Process endpoints in parallel batches
    const batchSize = 5;
    for (let i = 0; i < session.requests.length; i += batchSize) {
      const batch = session.requests.slice(i, i + batchSize);

      const batchResults = await Promise.all(
        batch.map(request => {
          // Convert to HAR entry format
          const entry = this.requestToHAREntry(request);
          return builder.analyzeAndSuggest(entry, framework);
        })
      );

      suggestions.push(...batchResults);
      task.progress = Math.round(((i + batch.length) / total) * 100);
      this.reportProgress(onProgress);
    }

    return suggestions;
  }

  private async runPerformanceAnalysis(
    session: RecordingSession,
    task: GenerationTask,
    onProgress?: ProgressCallback
  ): Promise<EndpointPerformanceProfile[]> {
    task.progress = 30;
    this.reportProgress(onProgress);

    const generator = PerformanceAssertionGenerator.getInstance();
    const profiles = generator.analyzeSession(session);

    task.progress = 100;
    return profiles;
  }

  private async runGraphQLInference(
    session: RecordingSession,
    task: GenerationTask,
    onProgress?: ProgressCallback
  ): Promise<InferredGraphQLSchema> {
    task.progress = 50;
    this.reportProgress(onProgress);

    const inferrer = GraphQLSchemaInference.getInstance();
    const schema = inferrer.inferSchema(session);

    task.progress = 100;
    return schema;
  }

  private async runScenarioBuilding(
    session: RecordingSession,
    task: GenerationTask,
    onProgress?: ProgressCallback
  ): Promise<ScenarioAnalysis> {
    task.progress = 50;
    this.reportProgress(onProgress);

    const builder = ScenarioBuilder.getInstance();
    const analysis = builder.analyzeSession(session);

    task.progress = 100;
    return analysis;
  }

  private async runDataDrivenGeneration(
    session: RecordingSession,
    config: DataDrivenConfig,
    task: GenerationTask,
    onProgress?: ProgressCallback
  ): Promise<ParameterizedTest[]> {
    const generator = DataDrivenGenerator.getInstance();
    const tests: ParameterizedTest[] = [];
    const _total = session.requests.length;

    // Filter requests with body (candidates for data-driven tests)
    const candidates = session.requests.filter(r => r.requestBody);

    for (let i = 0; i < candidates.length; i++) {
      const request = candidates[i];
      const test = generator.generateDataSets(request, config);
      tests.push(test);

      task.progress = Math.round(((i + 1) / candidates.length) * 100);
      this.reportProgress(onProgress);
    }

    return tests;
  }

  private async runSecurityGeneration(
    session: RecordingSession,
    task: GenerationTask,
    onProgress?: ProgressCallback
  ): Promise<SecurityTestSuite[]> {
    task.progress = 50;
    this.reportProgress(onProgress);

    const generator = SecurityTestGenerator.getInstance();
    const suites = generator.generateSecurityTests(session);

    task.progress = 100;
    return suites;
  }

  private async runAutoHealingAnalysis(
    session: RecordingSession,
    task: GenerationTask,
    onProgress?: ProgressCallback
  ): Promise<EndpointDiff[]> {
    task.progress = 30;
    this.reportProgress(onProgress);

    const service = AutoHealingService.getInstance();

    // Compare first: capturing first would compare the session with itself.
    const diffs = service.detectChanges(session);
    task.progress = 60;
    this.reportProgress(onProgress);
    service.captureSignatures(session);
    task.progress = 100;

    return diffs;
  }

  private requestToHAREntry(request: any): any {
    return {
      startedDateTime: new Date(request.timestamp || Date.now()).toISOString(),
      time: request.duration || 0,
      request: {
        method: request.method,
        url: request.url,
        httpVersion: 'HTTP/1.1',
        cookies: [],
        headers: Object.entries(request.requestHeaders || {}).map(([name, value]) => ({
          name,
          value: String(value)
        })),
        queryString: [],
        headersSize: -1,
        bodySize: -1
      },
      response: {
        status: request.status || 200,
        statusText: '',
        httpVersion: 'HTTP/1.1',
        cookies: [],
        headers: Object.entries(request.responseHeaders || {}).map(([name, value]) => ({
          name,
          value: String(value)
        })),
        content: {
          size: request.responseSize || 0,
          mimeType: 'application/json',
          text: request.responseBody ? JSON.stringify(request.responseBody) : undefined
        },
        redirectURL: '',
        headersSize: -1,
        bodySize: request.responseSize || 0
      },
      cache: {},
      timings: {
        blocked: -1,
        dns: -1,
        connect: -1,
        send: 0,
        wait: request.duration || 0,
        receive: 0,
        ssl: -1
      }
    };
  }

  private getDefaultDataDrivenConfig(): DataDrivenConfig {
    return {
      generateBoundaryTests: true,
      generateNegativeTests: true,
      generateEdgeCases: true,
      maxVariationsPerField: 5
    };
  }

  private reportProgress(callback?: ProgressCallback): void {
    if (!callback) return;

    const completed: string[] = [];
    const running: string[] = [];
    const pending: string[] = [];

    let totalProgress = 0;

    this.tasks.forEach((task, type) => {
      totalProgress += task.progress;
      switch (task.status) {
        case 'completed':
          completed.push(type);
          break;
        case 'running':
          running.push(type);
          break;
        case 'pending':
          pending.push(type);
          break;
      }
    });

    const overall = this.tasks.size > 0
      ? Math.round(totalProgress / this.tasks.size)
      : 0;

    callback({
      overall,
      currentTask: running[0] || '',
      completedTasks: completed,
      runningTasks: running,
      pendingTasks: pending
    });
  }

  abort(): void {
    this.abortController?.abort();
    AIService.getInstance().cancel();
  }

  getTaskStatus(type: GenerationType): GenerationTask | undefined {
    return this.tasks.get(type);
  }

  getAllTaskStatuses(): GenerationTask[] {
    return Array.from(this.tasks.values());
  }

  /** The test file. The other outputs are files of their own, not extra code to merge in. */
  testCodeOf(result: ParallelGenerationResult): string {
    const code = result.tests?.[0]?.code;
    if (!code) throw new Error(result.errors.find(({ task }) => task === 'tests')?.error ?? 'No tests were generated.');
    return code;
  }

  // Export individual artifacts
  exportOpenAPISpec(result: ParallelGenerationResult): string | null {
    if (!result.openapi) return null;
    return JSON.stringify(result.openapi, null, 2);
  }

  exportGraphQLSchema(result: ParallelGenerationResult): string | null {
    if (!result.graphql) return null;
    return result.graphql.sdl;
  }

  exportSecurityReport(result: ParallelGenerationResult): string {
    if (!result.security || result.security.length === 0) {
      return '# No security tests generated';
    }

    const lines: string[] = [];
    lines.push('# Security Test Report');
    lines.push(`Generated: ${new Date().toISOString()}`);
    lines.push('');

    let totalTests = 0;
    let criticalCount = 0;
    let highCount = 0;

    result.security.forEach(suite => {
      lines.push(`## ${suite.method} ${suite.endpoint}`);
      lines.push(`Risk Score: ${suite.riskScore}/100`);
      lines.push('');
      lines.push('### Tests:');

      suite.tests.forEach(test => {
        totalTests++;
        if (test.severity === 'critical') criticalCount++;
        if (test.severity === 'high') highCount++;

        lines.push(`- [${test.severity.toUpperCase()}] ${test.name}`);
        lines.push(`  ${test.description}`);
      });

      lines.push('');
      lines.push('### Recommendations:');
      suite.recommendations.forEach(rec => {
        lines.push(`- ${rec}`);
      });
      lines.push('');
    });

    lines.push('## Summary');
    lines.push(`- Total Tests: ${totalTests}`);
    lines.push(`- Critical: ${criticalCount}`);
    lines.push(`- High: ${highCount}`);

    return lines.join('\n');
  }
}
