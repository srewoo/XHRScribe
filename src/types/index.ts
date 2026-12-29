export interface NetworkRequest {
  id: string;
  url: string;
  method: string;
  status?: number;
  type: 'XHR' | 'Fetch' | 'WebSocket' | 'GraphQL' | 'gRPC';
  timestamp: number;
  duration?: number;
  requestHeaders?: Record<string, string>;
  responseHeaders?: Record<string, string>;
  requestBody?: any;
  responseBody?: any;
  responseSize?: number;
  error?: string;
  metadata?: {
    isStreaming?: boolean;
    chunks?: number;
    priority?: string;
    priorityChanged?: number;
    isBackground?: boolean;
    serviceWorker?: string;
    [key: string]: any;
  };
}

export interface RecordingSession {
  id: string;
  name: string;
  startTime: number;
  endTime?: number;
  requests: NetworkRequest[];
  tabId: number;
  url: string;
  status: 'recording' | 'stopped' | 'processing';
  metadata?: {
    totalRequests?: number;
    apiRequests?: number;
    responseTime?: number;
    [key: string]: any;
  };
}

export interface HAREntry {
  startedDateTime: string;
  time: number;
  request: {
    method: string;
    url: string;
    httpVersion: string;
    cookies: any[];
    headers: Array<{ name: string; value: string }>;
    queryString: Array<{ name: string; value: string }>;
    postData?: {
      mimeType: string;
      text?: string;
      params?: Array<{ name: string; value: string }>;
    };
    headersSize: number;
    bodySize: number;
  };
  response: {
    status: number;
    statusText: string;
    httpVersion: string;
    cookies: any[];
    headers: Array<{ name: string; value: string }>;
    content: {
      size: number;
      mimeType: string;
      text?: string;
      encoding?: string;
    };
    redirectURL: string;
    headersSize: number;
    bodySize: number;
  };
  cache: Record<string, unknown>;
  timings: {
    blocked: number;
    dns: number;
    connect: number;
    send: number;
    wait: number;
    receive: number;
    ssl: number;
  };
}

export interface HARData {
  version: string;
  creator: {
    name: string;
    version: string;
  };
  entries: HAREntry[];
}

export type TestFramework =
  | 'jest'
  | 'playwright'
  | 'mocha-chai'
  | 'mocha'
  | 'cypress'
  | 'puppeteer'
  | 'vitest'
  | 'supertest'
  | 'postman'
  | 'restassured'
  | 'k6'
  | 'artillery'
  | 'pactum'
  | 'karate'
  | 'pytest'
  | 'httpx';

export type AIProvider = 
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'local';

// NOTE: these identifiers are the REAL provider API model IDs and are sent
// verbatim in each provider's request. Keep them in sync with the providers.
export type AIModel =
  // OpenAI Models
  | 'gpt-4o'                     // Flagship multimodal
  | 'gpt-4o-mini'                // Fast, cheaper 4o-class
  | 'gpt-4.1'                    // 1M context, low latency
  | 'gpt-4.1-mini'              // Cheapest, fastest
  // Anthropic Claude Models
  | 'claude-opus-4-8'            // Claude Opus 4.8 (most capable)
  | 'claude-sonnet-4-6'          // Claude Sonnet 4.6 (balanced)
  | 'claude-haiku-4-5-20251001'  // Claude Haiku 4.5 (fast & cheap)
  // Google Gemini Models
  | 'gemini-2.5-flash'           // Gemini 2.5 Flash (latest flash)
  | 'gemini-2.5-pro'             // Gemini 2.5 Pro (GA pro tier)
  | 'gemini-2.0-flash'           // Gemini 2.0 Flash (cost-efficient)
  // Local Models
  | 'llama-3.2'                  // Latest Llama
  | 'deepseek-coder'             // Code-specific
  | 'qwen2.5-coder';             // Code-specific

export interface GenerationOptions {
  framework: TestFramework;
  provider: AIProvider;
  model: AIModel;
  includeAuth: boolean;
  includeErrorScenarios: boolean;
  includePerformanceTests: boolean;
  includeSecurityTests: boolean;
  generateMockData: boolean;
  includeEdgeCases?: boolean;
  includeIntegrationTests?: boolean;
  testCoverage?: 'exhaustive' | 'standard' | 'minimal';
  complexity: 'basic' | 'intermediate' | 'advanced';
  customPrompt?: string;
  excludedEndpoints?: string[]; // Endpoint signatures to exclude from generation
  // New parallel generation options
  parallelGeneration?: ParallelGenerationOptions;
}

export interface ParallelGenerationOptions {
  enabled: boolean;
  maxConcurrency: number;
  enableAssertions: boolean;
  enablePerformance: boolean;
  enableOpenAPI: boolean;
  enableGraphQL: boolean;
  enableScenarios: boolean;
  enableDataDriven: boolean;
  enableSecurity: boolean;
  enableAutoHealing: boolean;
  enableEnvironment: boolean;
}

export interface GenerationProgressCallback {
  (current: number, total: number, stage: string, endpoint?: string): void;
}

/** What can be counted about a generated suite, rather than guessed. */
export interface SuiteFacts {
  /** Undefined when this language has no parser here. */
  syntaxOk?: boolean;
  syntaxError?: string;
  /** Tests that run by default, and those that are opt-in. */
  tests: number;
  optional: number;
  flows: number;
  endpoints: { covered: number; total: number };
  /** Endpoint and status pairs the recording held. */
  responses: { covered: number; total: number };
  /** Tests by default that check the response's structure. */
  schemaChecked: number;
}

export interface GeneratedTest {
  id: string;
  framework: TestFramework;
  code: string;
  qualityScore: number;
  estimatedTokens: number;
  estimatedCost: number;
  warnings?: string[];
  suggestions?: string[];
  metadata?: {
    generationMode?: 'batch' | 'individual';
    endpointsProcessed?: number;
    authFlow?: any;
    [key: string]: any;
  };
  validation?: SuiteFacts;
}

export interface Settings {
  aiProvider: AIProvider;
  aiModel: AIModel;
  apiKeys: {
    openai?: string;
    anthropic?: string;
    gemini?: string;
  };
  privacyMode: 'local' | 'cloud' | 'hybrid';
  authGuide?: string; // Custom authentication instructions for LLM
  dataMasking: {
    enabled: boolean;
    maskPII: boolean;
    maskTokens: boolean;
    maskEmails: boolean;
    customPatterns: string[];
  };
  filtering: {
    includeDomains: string[];
    excludeDomains: string[];
    includeTypes: string[];
    minDuration: number;
    maxRequestSize: number;
  };
  advanced: {
    temperature: number;
    retryAttempts: number;
    timeout: number;
    cacheResponses: boolean;
    // Optional per-generation spend ceiling (USD). Above this the UI asks the
    // user to confirm before making paid API calls. Defaults applied in UI.
    maxGenerationCost?: number;
  };
}

export interface AppState {
  recording: boolean;
  currentSession?: RecordingSession;
  sessions: RecordingSession[];
  settings: Settings;
  loading: boolean;
  error?: string;
}

export interface Message {
  type: string;
  payload?: any;
  error?: string;
  tabId?: number;
}

export interface BackgroundMessage extends Message {
  type:
    | 'START_RECORDING'
    | 'STOP_RECORDING'
    | 'GET_SESSIONS'
    | 'DELETE_SESSION'
    | 'RENAME_SESSION'
    | 'GENERATE_TESTS'
    | 'GENERATE_PARALLEL'
    | 'UPDATE_SETTINGS'
    | 'GET_SETTINGS'
    | 'EXPORT_TESTS'
    | 'EXPORT_OPENAPI'
    | 'EXPORT_PACT'
    | 'EXPORT_GRAPHQL_SCHEMA'
    | 'EXPORT_ENV_FILE'
    | 'EXPORT_SECURITY_REPORT'
    | 'GET_STATUS'
    | 'SAVE_SESSION'
    | 'IMPORT_SESSION'
    | 'PING'
    | 'HEARTBEAT_PING'
    | 'CHECK_READY'
    | 'GENERATION_PROGRESS'
    | 'DIFF_SESSIONS'
    | 'CLEAR_GENERATION_STATE'
    | 'CANCEL_GENERATION'
    | 'CONTENT_SCRIPT_READY'
    | 'DELETE_REQUESTS';
}

// WebSocket Frame Types
export interface ParsedWebSocketFrame {
  direction: 'sent' | 'received';
  data: string;
  timestamp: number;
  parsedData?: any;
  dataType: 'json' | 'text' | 'binary';
  size: number;
  eventType?: string;
  channel?: string;
}

export interface WebSocketFrameStats {
  totalFrames: number;
  sentFrames: number;
  receivedFrames: number;
  jsonFrames: number;
  totalBytes: number;
  eventTypes: string[];
  channels: string[];
  durationMs: number;
}

// Endpoint Grouping Types
export type EndpointCategory =
  | 'Auth' | 'CRUD' | 'Search' | 'Upload' | 'Webhook'
  | 'Admin' | 'Health' | 'Streaming' | 'GraphQL' | 'Other';

export interface EndpointGroup {
  resource: string;
  category: EndpointCategory;
  normalizedPath: string;
  methods: string[];
  isCrud: boolean;
  requestCount: number;
  endpoints: Array<{ method: string; path: string; count: number; statuses: number[] }>;
}

// Protobuf/gRPC Types
export interface ProtobufField {
  fieldNumber: number;
  wireType: number;
  wireTypeName: string;
  value: string | number | Uint8Array;
}

export interface ProtobufDecodeResult {
  success: boolean;
  fields: ProtobufField[];
  error?: string;
  rawHex?: string;
}

// Session Diff Types
export interface EndpointDiff {
  signature: string;
  method: string;
  path: string;
  status: 'added' | 'removed' | 'modified' | 'unchanged';
  changes?: {
    statusCodeChanged?: { from: number[]; to: number[] };
    durationChanged?: { from: number; to: number };
    responseSchemaChanged?: { addedKeys: string[]; removedKeys: string[] };
  };
  countA?: number;
  countB?: number;
}

export interface SessionDiffResult {
  sessionA: { id: string; name: string };
  sessionB: { id: string; name: string };
  added: EndpointDiff[];
  removed: EndpointDiff[];
  modified: EndpointDiff[];
  unchanged: EndpointDiff[];
  summary: { total: number; added: number; removed: number; modified: number; unchanged: number };
}

// Traffic Replay Types
export interface ReplayConfig {
  baseUrl?: string;
  delayMs: number;
  includeHeaders: boolean;
  skipPatterns: string[];
}

export interface ReplayResult {
  requestUrl: string;
  method: string;
  originalStatus: number;
  replayStatus: number;
  originalDuration: number;
  replayDuration: number;
  matched: boolean;
  error?: string;
  bodyDiff?: {
    matched: boolean;
    addedKeys: string[];
    removedKeys: string[];
    changedKeys: string[];
  };
}

export interface ReplaySessionResult {
  results: ReplayResult[];
  passed: number;
  failed: number;
  errors: number;
  avgOriginalDuration: number;
  avgReplayDuration: number;
}

export interface ContentMessage extends Message {
  type:
    | 'PING'
    | 'INJECT_SCRIPT'
    | 'CAPTURE_CONSOLE';
}