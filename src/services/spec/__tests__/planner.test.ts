import { TestFramework } from '@/types';
import { recording, request, sessionOf } from '../__fixtures__/sessions';
import { DEFAULT_PLAN, buildPlan, finishSuite } from '../planner';
import { syntaxError } from '../facts';
import { renderSuite } from '../render';
import { Step } from '../types';
import { TOOLCHAINS } from '@/services/project/toolchains';

const FRAMEWORKS = Object.keys(TOOLCHAINS) as TestFramework[];
const suiteOf = (name: 'shop' | 'tracker') => buildPlan(recording(name)).suite;
const flowOf = (name: 'shop' | 'tracker'): Step[] => suiteOf(name).cases.find(({ kind }) => kind === 'flow')!.steps;

describe.each(['shop', 'tracker'] as const)('plan for the %s recording', (name) => {
  it('covers every recorded endpoint and status by default', () => {
    const { suite, contracts } = buildPlan(recording(name));
    const tested = new Set(suite.cases.filter(({ kind }) => kind !== 'exploratory').flatMap(({ steps }) => steps.map(({ title, expect: { status } }) => `${title} ${status[0]}`)));
    const missing = contracts.flatMap(({ label, samples }) => samples.map(({ status }) => `${label} ${status}`)).filter((key) => !tested.has(key));
    expect(missing.filter((key) => !/^(create|read|update|delete)/.test(key))).toEqual([]);
  });

  it('asserts only statuses the recording showed, unless a test is opt-in', () => {
    const recorded = new Set(recording(name).requests.map(({ status }) => status));
    for (const item of suiteOf(name).cases.filter(({ kind }) => kind !== 'exploratory')) {
      for (const step of item.steps) expect(step.expect.status.every((status) => recorded.has(status as number))).toBe(true);
    }
  });

  it.each(FRAMEWORKS)('renders %s without a syntax error or a credential', (framework) => {
    const code = renderSuite(suiteOf(name), framework);
    expect(syntaxError(code, framework) ?? null).toBeNull();
    expect(code).not.toMatch(/\*\*\*MASKED|qa@example\.com|qa\.lead/);
  });
});

describe('lifecycle flow', () => {
  it('creates, reads, updates, deletes and confirms the record is gone', () => {
    expect(flowOf('shop').map(({ title }) => title)).toEqual([
      'create the product', 'read the product back', 'update the product', 'read the updated product', 'delete the product', 'confirm the product is gone',
    ]);
  });

  it('expects null after an update sets a field to null', () => {
    const steps = flowOf('tracker');
    const last = steps.find(({ title }) => title === 'read the updated task')!;
    expect(last.expect.assertions.find(({ path }) => path === 'assignee_id')).toEqual({ path: 'assignee_id', op: 'equals', value: null });
  });
});

describe('values taken from earlier responses', () => {
  const steps = (session: ReturnType<typeof sessionOf>, endpoint: string) => buildPlan(session).suite.cases.find((item) => item.endpoint === endpoint && item.kind === 'recorded')!.steps;

  it('tells apart equal numbers that name different records', () => {
    const plan = steps(sessionOf(
      request('GET', '/projects', 200, { json: [{ id: 1, title: 'Operations' }] }),
      request('GET', '/projects/1/tasks', 200, { json: [{ id: 1, project_id: 1, title: 'Rotate keys' }] }),
      request('GET', '/projects/1/tasks/1', 200, { json: { id: 1, project_id: 1, title: 'Rotate keys' } }),
    ), 'GET /projects/{id}/tasks/{id}');
    expect(plan.map(({ path }) => path)).toEqual(['/projects', '/projects/{{projectId}}/tasks', '/projects/{{projectId}}/tasks/{{taskId}}']);
  });

  it('does not link a small number to an unrelated record with the same id', () => {
    const plan = steps(sessionOf(
      request('GET', '/me', 200, { json: { id: 7 } }),
      request('POST', '/tasks', 201, { body: { title: 'Patch hosts', assignee_id: 7 }, json: { ref: 'x', assignee_id: 7 } }),
    ), 'POST /tasks');
    expect(plan).toHaveLength(1);
    expect(plan[0].body!.value).toMatchObject({ assignee_id: 7 });
  });

  it('fills a list under a new parent before reading it', () => {
    const last = buildPlan(recording('tracker')).suite.cases.find(({ endpoint, kind }) => kind === 'recorded' && endpoint === 'GET /projects/{id}/tasks/{id}/comments')!.steps;
    expect(last[last.length - 2].title).toBe('POST /projects/{id}/tasks/{id}/comments');
    expect(last[last.length - 1].expect.assertions).toContainEqual({ path: '', op: 'notEmpty' });
  });

  it('keeps every value of a repeated query key', () => {
    const item = buildPlan(recording('tracker')).suite.cases.find(({ endpoint, kind }) => kind === 'recorded' && endpoint === 'GET /projects/{id}/tasks')!;
    expect(item.steps[item.steps.length - 1].query).toEqual({ status: ['open', 'blocked'], sort: 'due' });
  });
});

describe('credentials', () => {
  it('signs in for a token and replaces the typed credentials with variables', () => {
    const { auth, env } = suiteOf('shop');
    expect(auth).toMatchObject({ kind: 'header', headerName: 'authorization', prefix: 'Bearer ', login: { path: '/api/v1/auth/login', tokenPath: 'data.accessToken' } });
    expect(JSON.stringify(auth.login!.body)).toContain('{{env:TEST_PASSWORD}}');
    expect(env.map(({ name }) => name)).toEqual(expect.arrayContaining(['API_BASE_URL', 'TEST_EMAIL', 'TEST_PASSWORD', 'AUTH_TOKEN']));
  });

  it('uses the cookie of a sign-in that returns no token', () => {
    expect(suiteOf('tracker').auth).toMatchObject({ kind: 'cookie', login: { path: '/session' } });
  });
});

describe('selection and options', () => {
  it('leaves out excluded endpoints', () => {
    const { suite } = buildPlan(recording('shop'), DEFAULT_PLAN, new Set(['GET:/api/v1/users', 'GET /api/v1/users']));
    expect(suite.cases.some(({ endpoint }) => endpoint === 'GET /api/v1/users')).toBe(false);
  });

  it('writes no probes when every optional kind is off', () => {
    const { suite } = buildPlan(recording('shop'), { ...DEFAULT_PLAN, errors: false, auth: false, edge: false, security: false });
    finishSuite(suite);
    expect(suite.cases.filter(({ kind }) => kind === 'exploratory')).toEqual([]);
  });

  it('has nothing to plan for an empty recording', () => {
    expect(buildPlan(sessionOf()).suite.cases).toEqual([]);
  });
});
