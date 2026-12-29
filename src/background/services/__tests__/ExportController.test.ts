import { recording, request, sessionOf } from '@/services/spec/__fixtures__/sessions';
import { ExportController } from '../ExportController';

const exporter = ExportController.getInstance();
const shop = recording('shop');

describe('ExportController', () => {
  it('exports an OpenAPI document and a Pact contract for a recording', () => {
    const openapi = exporter.openAPI(shop);
    expect(JSON.parse(openapi.content).openapi).toBe('3.1.0');
    const pact = exporter.pact(shop);
    expect(pact.success).toBe(true);
    expect(JSON.parse(pact.content).interactions.length).toBeGreaterThan(5);
  });

  it('says so when nothing can go into a contract', () => {
    expect(exporter.pact(sessionOf())).toEqual({ success: false, error: expect.stringMatching(/no requests a contract/) });
  });

  it('lists the variables the tests read, without secret values', () => {
    const { content } = exporter.envFile(shop);
    expect(content).toMatch(/^API_BASE_URL=http/m);
    expect(content).toMatch(/TEST_PASSWORD=\s*$/m);
  });

  it('reads GraphQL operations out of captured text bodies', () => {
    const session = sessionOf(request('POST', '/graphql', 200, { type: 'GraphQL', body: { query: 'query Me { me { id } }' }, json: { data: { me: { id: '1' } } } }));
    expect(exporter.graphQL(session)).toMatchObject({ success: true, content: expect.stringContaining('type') });
  });

  it('builds a security report', () => {
    expect(exporter.securityReport(shop, 'jest')).toMatchObject({ success: true, totalTests: expect.any(Number) });
  });
});
