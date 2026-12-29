import { recording } from '../__fixtures__/sessions';
import { applyAuthGuide } from '../authGuide';
import { Ask, enrichPlan } from '../enrich';
import { parseAnswer, readAnswer } from '../enrichAnswer';
import { NOT_A_SERVER_ERROR } from '../exploratory';
import { DEFAULT_PLAN, buildPlan } from '../planner';

const plan = () => buildPlan(recording('shop'));
const contract = (label: string) => plan().contracts.find((item) => item.label === label)!;
const suggest = (label: string, ...changes: object[]) =>
  readAnswer(JSON.stringify({ cases: [{ title: 'rejects the odd value', category: 'validation', status: '4xx', changes }], rules: [] }), contract(label));
const set = (path: string, value: unknown, place = 'body') => ({ in: place, action: 'set', path, value });

describe('reading suggestions', () => {
  it('reads an answer wrapped in a code fence', () => expect(parseAnswer('```json\n{"cases":[]}\n```')).toEqual({ cases: [] }));
  it.each(['Sorry, no.', '[1]', '{"cases": 3}'])('refuses %s', (text) => expect(() => parseAnswer(text)).toThrow());

  it.each([['price', -1], ['price', 'free'], ['name', '']])('expects a refusal when %s is %p', (path, value) => {
    expect(suggest('POST /api/v1/products', set(path, value)).variations[0]).toMatchObject({ title: 'rejects the odd value', status: ['4xx'] });
  });
  it('does not claim that a merely unusual value is refused', () => {
    expect(suggest('POST /api/v1/products', set('price', 14.256)).variations[0]).toMatchObject({ title: 'handles price = 14.256 without a server error', status: NOT_A_SERVER_ERROR });
  });
  it.each([
    ['an unknown query key', set('id', '99', 'query')],
    ['a value that changes nothing', set('limit', '10', 'query')],
    ['a placeholder', set('limit', '{{env:HOME}}', 'query')],
  ])('drops %s', (_, change) => expect(suggest('GET /api/v1/products', change)).toMatchObject({ variations: [], dropped: 1 }));
});

describe('adding suggestions to a plan', () => {
  const run = async (ask: Ask) => {
    const target = plan();
    const before = target.suite.cases.length;
    const result = await enrichPlan({ plan: target, options: DEFAULT_PLAN, ask, concurrency: 2 });
    return { result, added: target.suite.cases.slice(before) };
  };

  it('adds only opt-in cases', async () => {
    const text = JSON.stringify({ cases: [{ title: 'rejects a negative price', category: 'validation', status: '4xx', changes: [set('price', -1)] }], rules: [{ path: 'price', minimum: 0 }] });
    const { result, added } = await run(async () => ({ text, inputTokens: 10, outputTokens: 5 }));
    expect(result.added).toBe(added.length);
    expect(added.length).toBeGreaterThan(0);
    expect(added.every(({ kind }) => kind === 'exploratory')).toBe(true);
  });

  it('keeps the plan and says why when the model fails', async () => {
    const { result, added } = await run(async () => { throw new Error('Ollama is not running.'); });
    expect(added).toEqual([]);
    expect(result.failures).toHaveLength(result.asked);
    expect(result.failures[0].reason).toContain('not running');
  });

  it('never sends credentials or personal data to the model', async () => {
    const seen: string[] = [];
    await run(async ({ user, system }) => { seen.push(system + user); return { text: '{"cases":[],"rules":[]}', inputTokens: 1, outputTokens: 1 }; });
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.join('\n')).not.toMatch(/Bearer \*|MASKED|qa@example/);
  });
});

it('lets a recorded sign-in win over the authentication notes', async () => {
  const target = plan();
  const { auth } = target.suite;
  const before = JSON.stringify(auth);
  await applyAuthGuide(target, 'Use the X-Key header', async () => ({ text: '{"header":"X-Key"}', inputTokens: 1, outputTokens: 1 }));
  expect(JSON.stringify(target.suite.auth)).toBe(before);
});
