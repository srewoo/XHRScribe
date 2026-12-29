import { RecordingSession } from '@/types';
import { buildAuthPlan } from './authPlan';
import { buildContracts } from './contracts';
import { Dependencies } from './dependencies';
import { exploratoryCases } from './exploratory';
import { lifecycleCases } from './flows';
import { inferSchema, mergeSchemas, relaxSchema, shareKnowledge } from './jsonSchema';
import { camel, resourceOf, uniqueName } from './names';
import { recordedCases } from './recordedCases';
import { StepContext } from './steps';
import { EndpointContract, EnvVar, JsonSchema, PlanOptions, SpecSuite } from './types';

export const DEFAULT_PLAN: PlanOptions = { coverage: 'standard', auth: true, errors: true, edge: true, security: true, performance: false, uniqueData: true };

const SLOWEST_FACTOR = 5;
const MIN_BUDGET_MS = 1000;

/** Everything needed to add cases to a suite after it is built. */
export interface Plan {
  suite: SpecSuite;
  contracts: EndpointContract[];
  dependencies: Dependencies;
  schemaName: StepContext['schemaName'];
  /** Every inferred schema, including those no test uses. */
  allSchemas: Readonly<Record<string, JsonSchema>>;
}

function buildSchemas(contracts: EndpointContract[]): { schemas: Record<string, JsonSchema>; nameOf: StepContext['schemaName'] } {
  const schemas: Record<string, JsonSchema> = {};
  const names = new Map<string, string>();
  contracts.forEach((contract, position) => {
    for (const status of new Set(contract.samples.map((sample) => sample.status))) {
      const bodies = contract.samples.filter((sample) => sample.status === status && sample.responseIsJson && sample.responseBody !== undefined);
      if (bodies.length === 0) continue;
      const label = contract.graphql ? contract.label : `${contract.method} ${contract.path.replace(/^\/(api\/)?(v\d+\/)?/, '').replace(/\{id\}/g, 'by id')}`;
      const name = uniqueName(camel(`${label} ${status}`), new Set(Object.keys(schemas)));
      schemas[name] = mergeSchemas(bodies.map((sample) => sample.schema ?? inferSchema(sample.responseBody!)));
      names.set(`${position}|${status}`, name);
    }
  });
  shareKnowledge(Object.values(schemas));
  const shared = nameShared(schemas, contracts, names);
  return {
    schemas: shared.schemas,
    nameOf: (contract, status) => shared.names.get(`${contracts.indexOf(contract)}|${status}`),
  };
}

/** Responses with the same shape use one schema: `product`, `error`. */
function nameShared(schemas: Record<string, JsonSchema>, contracts: EndpointContract[], names: Map<string, string>) {
  const users = new Map<string, string[]>();
  for (const [use, name] of names) {
    const shape = JSON.stringify(relaxSchema(schemas[name]));
    users.set(shape, [...(users.get(shape) ?? []), use]);
  }
  const result: Record<string, JsonSchema> = {};
  const renamed = new Map<string, string>();
  for (const [shape, uses] of users) {
    const [position, status] = uses[0].split('|').map(Number);
    const common = status >= 400 ? 'error' : camel(resourceOf(contracts[position].path));
    const name = uniqueName(uses.length > 1 ? common : names.get(uses[0])!, new Set(Object.keys(result)));
    result[name] = JSON.parse(shape) as JsonSchema;
    uses.forEach((use) => renamed.set(use, name));
  }
  return { schemas: result, names: renamed };
}

function gapNotes(suite: SpecSuite, contracts: EndpointContract[], dependencies: Dependencies): string[] {
  const leftBehind = contracts.filter((contract) => contract.samples.some((sample) => dependencies.isCreator({ contract, sample })
    && !dependencies.itemContracts(contract).some((item) => item.method === 'DELETE' && item.samples.some(({ status }) => status < 300))));
  const destructive = suite.cases.filter((item) => item.destructive);
  return [
    ...leftBehind.map(({ label }) => `${label} leaves records behind: no matching DELETE was recorded.`),
    ...(destructive.length > 0 ? [`${destructive.length} ${destructive.length === 1 ? 'test changes' : 'tests change'} records the suite did not create. Set RUN_DESTRUCTIVE=1 to run them.`] : []),
  ];
}

/** Plans a complete suite from recorded traffic alone. No model involved. */
export function buildPlan(session: RecordingSession, options: PlanOptions = DEFAULT_PLAN, excluded: ReadonlySet<string> = new Set()): Plan {
  const { contracts, bases, notes } = buildContracts(session, excluded);
  const auth = buildAuthPlan(contracts);
  const { schemas, nameOf } = buildSchemas(contracts);
  const env = new Map<string, EnvVar>();
  const addEnv = (variable: EnvVar) => { if (!env.has(variable.name)) env.set(variable.name, variable); };
  Object.entries(bases).forEach(([name, origin]) => addEnv({ name, description: 'Address of the API under test', defaultValue: origin }));
  auth.env.forEach(addEnv);

  const context: StepContext = {
    schemaName: nameOf,
    login: auth.login,
    addEnv,
    uniqueData: options.uniqueData,
    budget: (contract) => {
      if (!options.performance) return undefined;
      const slowest = Math.max(...contract.samples.map((sample) => sample.duration));
      return Math.max(MIN_BUDGET_MS, Math.ceil((slowest * SLOWEST_FACTOR) / 100) * 100);
    },
  };
  const dependencies = new Dependencies(contracts, context);
  const suite: SpecSuite = {
    title: session.name || 'Recorded API',
    bases,
    auth: auth.plan,
    schemas,
    cases: [
      ...recordedCases(contracts, dependencies, options),
      ...lifecycleCases(contracts.filter(({ samples }) => samples.every(({ basis }) => !basis)), dependencies, context),
      ...exploratoryCases(contracts, dependencies, options),
    ],
    env: [],
    notes,
  };
  finishSuite(suite, [...env.values()]);
  suite.notes.push(...gapNotes(suite, contracts, dependencies));
  return { suite, contracts, dependencies, schemaName: nameOf, allSchemas: schemas };
}

/** Adds each case's required variables and drops schemas nothing refers to. */
export function finishSuite(suite: SpecSuite, env: EnvVar[] = suite.env): void {
  const signIn = new Set(JSON.stringify(suite.auth.login ?? '').match(/\{\{env:\w+\}\}/g) ?? []);
  suite.env = env;
  const mandatory = env.filter((variable) => variable.defaultValue === undefined && variable.name !== suite.auth.env);
  for (const item of suite.cases) {
    const text = JSON.stringify(item.steps);
    const requires = mandatory.filter(({ name }) => text.includes(`{{env:${name}}}`)).map(({ name }) => name);
    if (requires.length > 0) item.requires = requires;
    else delete item.requires;
  }
  const used = new Set(suite.cases.flatMap(({ steps }) => steps.flatMap(({ expect }) => (expect.schema ? [expect.schema] : []))));
  suite.schemas = Object.fromEntries(Object.entries(suite.schemas).filter(([name]) => used.has(name)));
  suite.env = env.filter(({ name }) => name in suite.bases || name === suite.auth.env || signIn.has(`{{env:${name}}}`) || JSON.stringify(suite.cases).includes(`{{env:${name}}}`));
}
