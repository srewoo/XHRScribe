import { AIModel, AIProvider, TestFramework } from '@/types';
import type { GenerationOptions as BundleOptions } from '@/services/ParallelGenerationOrchestrator';

export type Coverage = 'minimal' | 'standard' | 'exhaustive';

export interface GenerateChecks {
  includeAuth: boolean;
  includeErrorScenarios: boolean;
  includePerformanceTests: boolean;
  includeSecurityTests: boolean;
  includeEdgeCases: boolean;
  generateMockData: boolean;
  testCoverage: Coverage;
}

export type CheckKey = Exclude<keyof GenerateChecks, 'testCoverage'>;

export const CHECK_LABELS: Record<CheckKey, string> = {
  includeAuth: 'Authentication',
  includeErrorScenarios: 'Error responses (4xx, 5xx)',
  includeEdgeCases: 'Edge cases (null, limits)',
  includeSecurityTests: 'Security',
  includePerformanceTests: 'Performance',
  generateMockData: 'Mock data',
};

export type ExtraKey = Extract<keyof BundleOptions,
  | 'enableAssertions' | 'enablePerformance' | 'enableOpenAPI' | 'enableGraphQL' | 'enableScenarios'
  | 'enableDataDriven' | 'enableSecurity' | 'enableAutoHealing' | 'enableEnvironment'>;

export const EXTRAS: Record<ExtraKey, { label: string; hint: string }> = {
  enableOpenAPI: { label: 'OpenAPI spec', hint: 'Paths, parameters and schemas inferred from the traffic' },
  enableGraphQL: { label: 'GraphQL schema', hint: 'Types, queries and mutations seen in the session' },
  enableEnvironment: { label: 'Environment file', hint: 'Tokens, keys and IDs moved into .env.example' },
  enableSecurity: { label: 'Security report', hint: 'Test cases based on the OWASP Top 10' },
  enableAssertions: { label: 'Assertion suggestions', hint: 'Checks derived from each request and response' },
  enableScenarios: { label: 'Multi-step scenarios', hint: 'Requests chained by the data they share' },
  enableDataDriven: { label: 'Data-driven cases', hint: 'Valid, boundary and invalid values per field' },
  enablePerformance: { label: 'Performance profile', hint: 'p50, p95 and p99 from the recorded timings' },
  enableAutoHealing: { label: 'API change detection', hint: 'Differences from the last known API shape' },
};

export type OutputMode = 'tests' | 'bundle';

export interface GenerateForm {
  framework: TestFramework;
  provider: AIProvider;
  model: AIModel;
  checks: GenerateChecks;
  mode: OutputMode;
  extras: Record<ExtraKey, boolean>;
  maxConcurrency: number;
}

export const DEFAULT_FORM: GenerateForm = {
  framework: 'jest',
  provider: 'openai',
  model: 'gpt-4.1-mini',
  checks: {
    includeAuth: true,
    includeErrorScenarios: true,
    includePerformanceTests: true,
    includeSecurityTests: true,
    includeEdgeCases: true,
    generateMockData: true,
    testCoverage: 'standard',
  },
  mode: 'tests',
  extras: {
    enableAssertions: true, enablePerformance: true, enableOpenAPI: true, enableGraphQL: true, enableScenarios: true,
    enableDataDriven: true, enableSecurity: true, enableAutoHealing: true, enableEnvironment: true,
  },
  maxConcurrency: 3,
};

export const entriesOf = <K extends string, V>(record: Record<K, V>) => Object.entries(record) as Array<[K, V]>;
