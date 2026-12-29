import { TestFramework } from '@/types';
import type { EnvVar } from '@/services/spec/types';
import { envFile } from '../envFile';
import { projectFiles } from '../projectFiles';
import { TOOLCHAINS } from '../toolchains';

const env: EnvVar[] = [
  { name: 'API_BASE_URL', description: 'Address', defaultValue: 'https://api.example.test' },
  { name: 'TEST_PASSWORD', description: 'Password\nof the account', secret: true },
];
const files = (framework: TestFramework) => projectFiles({ title: 'Shop tests', framework, frameworkLabel: framework, code: 'code', env, notes: ['WebSocket traffic'] });

describe('env file', () => {
  it('lists secrets without a value and keeps comments on one line', () => {
    expect(envFile(env)).toContain('# Password of the account\nTEST_PASSWORD=\n');
  });
  it('adds the prefix Cypress needs', () => expect(envFile(env, 'CYPRESS_')).toContain('CYPRESS_API_BASE_URL=https://api.example.test'));
});

describe.each(Object.keys(TOOLCHAINS) as TestFramework[])('%s project', (framework) => {
  const project = files(framework);

  it('holds the tests, their settings and a workflow that runs them', () => {
    expect(project[TOOLCHAINS[framework].testFile]).toBe('code');
    expect(project['.env.example']).toContain('API_BASE_URL');
    expect(project['.gitignore']).toContain('.env');
    expect(project['.github/workflows/api-tests.yml']).toContain(`- run: ${TOOLCHAINS[framework].run}`);
  });
  it('reads the password from repository secrets', () => {
    expect(project['.github/workflows/api-tests.yml']).toMatch(/TEST_PASSWORD: \$\{\{ secrets\.TEST_PASSWORD \}\}/);
  });
  it('says what is not covered', () => expect(project['README.md']).toContain('WebSocket traffic'));
});
