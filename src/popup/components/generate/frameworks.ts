import { TestFramework } from '@/types';

interface FrameworkInfo {
  label: string;
  /** Download extension; the wrong one gives people a file their runner ignores. */
  ext: string;
  mime: string;
}

const js = (label: string, ext = 'test.js'): FrameworkInfo => ({ label, ext, mime: 'text/javascript' });
const ts = (label: string, ext: string): FrameworkInfo => ({ label, ext, mime: 'text/typescript' });

export const FRAMEWORKS: Record<TestFramework, FrameworkInfo> = {
  playwright: ts('Playwright', 'spec.ts'),
  jest: js('Jest'),
  vitest: ts('Vitest', 'test.ts'),
  cypress: js('Cypress', 'cy.js'),
  supertest: js('Supertest'),
  mocha: js('Mocha'),
  'mocha-chai': js('Mocha and Chai'),
  pactum: js('PactumJS'),
  puppeteer: js('Puppeteer (Mocha)'),
  k6: js('k6 (load)', 'js'),
  artillery: { label: 'Artillery (load)', ext: 'yml', mime: 'text/yaml' },
  pytest: { label: 'pytest (Python)', ext: 'py', mime: 'text/x-python' },
  httpx: { label: 'HTTPX (Python)', ext: 'py', mime: 'text/x-python' },
  restassured: { label: 'REST Assured (Java)', ext: 'java', mime: 'text/x-java-source' },
  karate: { label: 'Karate (Java)', ext: 'feature', mime: 'text/plain' },
  postman: { label: 'Postman collection', ext: 'postman.json', mime: 'application/json' },
};

export const frameworkInfo = (framework: TestFramework): FrameworkInfo => FRAMEWORKS[framework];
