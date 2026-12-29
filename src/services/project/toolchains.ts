import { TestFramework } from '@/types';

/** What it takes to install and run one framework. Versions are the ones the benchmark runs. */
export interface Toolchain {
  /** Where the test file goes in the project. */
  testFile: string;
  install: string;
  run: string;
  runtime: 'node' | 'python' | 'java' | 'k6' | 'karate';
  files: Record<string, string>;
  /** Cypress reads only variables with this prefix. */
  envPrefix?: string;
}

const packageJson = (test: string, devDependencies: Record<string, string>): string =>
  `${JSON.stringify({ name: 'api-tests', version: '1.0.0', private: true, scripts: { test }, devDependencies }, null, 2)}\n`;

const node = (testFile: string, test: string, devDependencies: Record<string, string>, more: Partial<Toolchain> = {}): Toolchain => ({
  testFile, install: 'npm install', run: 'npm test', runtime: 'node', ...more,
  files: { 'package.json': packageJson(test, devDependencies), ...more.files },
});

const python = (packages: string): Toolchain => ({
  testFile: 'test_api.py', install: 'pip install -r requirements.txt', run: 'python -m pytest', runtime: 'python', files: { 'requirements.txt': packages },
});

const JEST = 'jest --testEnvironment node';

const POM = `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <groupId>api</groupId>
  <artifactId>api-tests</artifactId>
  <version>1.0.0</version>
  <properties>
    <maven.compiler.release>17</maven.compiler.release>
    <project.build.sourceEncoding>UTF-8</project.build.sourceEncoding>
  </properties>
  <dependencies>
${[['io.rest-assured', 'rest-assured', '5.5.6'], ['io.rest-assured', 'json-schema-validator', '5.5.6'], ['com.fasterxml.jackson.core', 'jackson-databind', '2.19.0'], ['org.junit.jupiter', 'junit-jupiter', '5.12.2']]
    .map(([group, artifact, version]) => `    <dependency>\n      <groupId>${group}</groupId>\n      <artifactId>${artifact}</artifactId>\n      <version>${version}</version>\n      <scope>test</scope>\n    </dependency>`).join('\n')}
  </dependencies>
  <build>
    <plugins>
      <plugin>
        <artifactId>maven-surefire-plugin</artifactId>
        <version>3.5.3</version>
      </plugin>
    </plugins>
  </build>
</project>
`;

const PLAYWRIGHT_CONFIG = `import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests',
  // The tests share one account, so they run one at a time.
  workers: 1,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? 'github' : 'list',
});
`;

const CYPRESS_CONFIG = `const { defineConfig } = require('cypress');

module.exports = defineConfig({
  e2e: { supportFile: false, specPattern: 'cypress/e2e/**/*.cy.js' },
});
`;

/** Newman doesn't read the environment, so this hands the variables over. */
const NEWMAN_RUNNER = `const fs = require('fs');
const newman = require('newman');

const settings = fs.readFileSync(\`\${__dirname}/.env.example\`, 'utf8').matchAll(/^([A-Z][A-Z0-9_]*)=/gm);
const names = [...settings].map((match) => match[1]).filter((name) => process.env[name]);
newman.run({
  collection: require('./api.postman_collection.json'),
  envVar: names.map((key) => ({ key, value: process.env[key] })),
  reporters: 'cli',
}, (error, summary) => {
  if (error || summary.run.failures.length > 0) process.exitCode = 1;
  if (error) console.error(error.message);
});
`;

export const TOOLCHAINS: Record<TestFramework, Toolchain> = {
  jest: node('tests/api.test.js', JEST, { jest: '^30.5.2' }),
  supertest: node('tests/api.test.js', JEST, { jest: '^30.5.2', supertest: '^7.3.2' }),
  pactum: node('tests/api.test.js', JEST, { jest: '^30.5.2', pactum: '^3.9.1' }),
  vitest: node('tests/api.test.ts', 'vitest run', { vitest: '^5.1.2' }),
  mocha: node('tests/api.test.js', 'mocha --timeout 30000 tests', { mocha: '^12.0.3' }),
  'mocha-chai': node('tests/api.test.js', 'mocha --timeout 30000 tests', { chai: '^6.3.0', mocha: '^12.0.3' }),
  puppeteer: node('tests/api.test.js', 'mocha --timeout 60000 tests', { mocha: '^12.0.3', puppeteer: '^26.3.0' }),
  playwright: node('tests/api.spec.ts', 'playwright test', { '@playwright/test': '^1.66.1' }, { files: { 'playwright.config.ts': PLAYWRIGHT_CONFIG } }),
  cypress: node('cypress/e2e/api.cy.js', 'cypress run', { cypress: '^16.7.0' }, { envPrefix: 'CYPRESS_', files: { 'cypress.config.js': CYPRESS_CONFIG } }),
  postman: node('api.postman_collection.json', 'node run.js', { newman: '^6.2.3' }, { files: { 'run.js': NEWMAN_RUNNER } }),
  artillery: node('api.yml', 'artillery run api.yml', { artillery: '^2.0.0' }),
  k6: { testFile: 'api.js', install: '', run: 'k6 run api.js', runtime: 'k6', files: {} },
  pytest: python('pytest>=8.3\nrequests>=2.31\n'),
  httpx: python('pytest>=8.3\nhttpx>=0.27\n'),
  restassured: { testFile: 'src/test/java/ApiTest.java', install: '', run: 'mvn test', runtime: 'java', files: { 'pom.xml': POM } },
  karate: { testFile: 'api.feature', install: 'curl -fsSL -o karate.jar https://github.com/karatelabs/karate/releases/download/v1.5.1/karate-1.5.1.jar', run: 'java -jar karate.jar api.feature', runtime: 'karate', files: {} },
};
