/**
 * End-to-end pipeline integration test: captured session → data masking → HAR
 * → AI generation. Uses the REAL services (HARProcessor, DataMaskingService,
 * AIService); only the outbound
 * LLM HTTP call is stubbed. This verifies the wiring we hardened: response-body
 * masking, WebSocket survival in HAR, and a complete test file at the end.
 */
import axios from 'axios';
import { HARProcessor } from '../../background/services/HARProcessor';
import { DataMaskingService } from '../DataMaskingService';
import { AIService } from '../AIService';
import { RecordingSession, NetworkRequest } from '@/types';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

// Models wrap their JSON in a fence even when told not to.
const FENCED_COMPLETION = '```json\n{"cases":[],"rules":[{"path":"users[].id","minimum":0}]}\n```';

function buildCapturedSession(): RecordingSession {
  const requests: NetworkRequest[] = [
    {
      id: 'req-1',
      url: 'https://api.example.com/api/users',
      method: 'GET',
      status: 200,
      type: 'Fetch',
      timestamp: Date.now(),
      duration: 120,
      requestHeaders: { Authorization: 'Bearer sk-supersecrettoken1234567890abcd' },
      responseHeaders: { 'content-type': 'application/json' },
      responseBody: JSON.stringify({ users: [{ email: 'alice@example.com', id: 1 }] }),
      responseSize: 80,
    },
    {
      // A WebSocket request as the capture layer produces it (synthetic 101).
      id: 'ws-1',
      url: 'wss://api.example.com/socket',
      method: 'WebSocket',
      type: 'WebSocket',
      status: 101,
      timestamp: Date.now(),
      responseBody: [{ type: 'received', data: 'hello', timestamp: Date.now() }],
    },
  ];
  return {
    id: 'session-int-1',
    name: 'Integration Session',
    startTime: Date.now(),
    endTime: Date.now() + 1000,
    tabId: 1,
    url: 'https://example.com',
    status: 'stopped',
    requests,
  };
}

describe('capture → mask → HAR → generate pipeline', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedAxios.post = jest.fn().mockResolvedValue({
      data: {
        choices: [{ message: { content: FENCED_COMPLETION } }],
        usage: { total_tokens: 500 },
      },
    });
    (mockedAxios as any).isAxiosError = () => false;
  });

  it('masks sensitive request + response data before it leaves the session', () => {
    const session = buildCapturedSession();
    const masking = DataMaskingService.getInstance();
    const masked = session.requests.map(r =>
      masking.maskRequest(r, { maskEmails: true, maskApiKeys: true, maskJWT: true })
    );

    const authHeader = masked[0].requestHeaders?.Authorization || '';
    expect(authHeader).not.toContain('supersecrettoken1234567890abcd');
    expect(masked[0].responseBody).not.toContain('alice@example.com');
  });

  it('keeps a WebSocket request (status 101) in the finalized HAR', () => {
    const session = buildCapturedSession();
    const har = new HARProcessor().finalize(session);
    const urls = har.entries.map(e => e.request.url);
    expect(urls).toContain('wss://api.example.com/socket');
    // The REST endpoint is present too.
    expect(urls).toContain('https://api.example.com/api/users');
  });

  it('generates a test file from a captured session', async () => {
    const ai = AIService.getInstance();
    (ai as any).storageService = { getSettings: jest.fn().mockResolvedValue({ apiKeys: { openai: 'test-key' }, dataMasking: { enabled: false, customPatterns: [] } }) };
    const result = await ai.generateTests(buildCapturedSession(), {
      framework: 'jest', provider: 'openai', model: 'gpt-4.1-mini', includeAuth: true, includeErrorScenarios: true, includePerformanceTests: false,
      includeSecurityTests: false, generateMockData: true, complexity: 'intermediate',
    } as any);

    expect(mockedAxios.post).toHaveBeenCalled();
    expect(result.code).toContain("describe('GET /api/users'");
    expect(result.code).not.toMatch(/supersecrettoken|```/);
    expect(result.validation).toMatchObject({ syntaxOk: true, endpoints: { covered: 1, total: 1 } });
  });
});
