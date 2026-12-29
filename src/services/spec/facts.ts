import { parse } from '@babel/parser';
import { SuiteFacts, TestFramework } from '@/types';
import { EndpointContract, SpecSuite } from './types';

const NOT_JAVASCRIPT: ReadonlySet<TestFramework> = new Set(['pytest', 'httpx', 'restassured', 'karate', 'artillery', 'postman']);

/** Parses the file the way its runner would. Undefined for languages with no parser here. */
export function syntaxError(code: string, framework: TestFramework): string | null | undefined {
  try {
    if (framework === 'postman') JSON.parse(code);
    else if (NOT_JAVASCRIPT.has(framework)) return undefined;
    else parse(code, { sourceType: 'unambiguous', plugins: ['typescript'] });
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/** Counts what a suite covers of the recording it came from. */
export function suiteFacts(suite: SpecSuite, contracts: EndpointContract[], code: string, framework: TestFramework): SuiteFacts {
  const byDefault = suite.cases.filter(({ kind, destructive }) => kind !== 'exploratory' && !destructive);
  const written = suite.cases.filter(({ kind }) => kind !== 'exploratory');
  const tested = new Set(written.flatMap(({ endpoint, steps }) => steps.slice(-1).flatMap(({ expect }) => expect.status.map((status) => `${endpoint} ${status}`))));
  const recorded = new Set(contracts.flatMap(({ label, samples }) => samples.map(({ status }) => `${label} ${status}`)));
  const labels = [...new Set(contracts.map(({ label }) => label))];
  const error = syntaxError(code, framework);
  return {
    ...(error === undefined ? {} : { syntaxOk: error === null }),
    ...(error ? { syntaxError: error } : {}),
    tests: byDefault.length,
    optional: suite.cases.length - byDefault.length,
    flows: written.filter(({ kind }) => kind === 'flow').length,
    endpoints: { covered: labels.filter((label) => written.some(({ endpoint }) => endpoint === label)).length, total: labels.length },
    responses: { covered: [...recorded].filter((pair) => tested.has(pair)).length, total: recorded.size },
    schemaChecked: byDefault.filter(({ steps }) => steps.some(({ expect }) => expect.schema)).length,
  };
}

const share = ({ covered, total }: { covered: number; total: number }): number => (total > 0 ? covered / total : 0);

/** Coverage of the recording out of 10. A file that doesn't parse scores 0. */
export function coverageScore(facts: SuiteFacts): number {
  if (facts.syntaxOk === false || facts.tests + facts.optional === 0) return 0;
  return Math.round((share(facts.endpoints) + share(facts.responses)) * 50) / 10;
}
