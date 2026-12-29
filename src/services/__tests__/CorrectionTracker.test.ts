import { CorrectionTracker } from '../CorrectionTracker';

const store: Record<string, unknown> = {};
const tracker = CorrectionTracker.getInstance();
const code = ['describe("a", () => {', '  const x = 1;', '  done();', '});', 'describe("b", () => {', '  done();', '});'].join('\n');

beforeEach(() => {
  Object.keys(store).forEach((key) => delete store[key]);
  (chrome.storage.local.get as jest.Mock).mockImplementation(async () => store);
  (chrome.storage.local.set as jest.Mock).mockImplementation(async (items: object) => { Object.assign(store, items); });
});

it('repeats an edit on the next file', async () => {
  await expect(tracker.recordCorrection(code, code.replace('x = 1', 'x = 2'), 'jest')).resolves.toBe(1);
  await expect(tracker.apply(code, 'jest')).resolves.toEqual({ code: code.replace('x = 1', 'x = 2'), count: 1 });
});

it('repeats an edit to a line that occurs twice only where it was made', async () => {
  const edited = code.replace(/done\(\);\n\}\);$/, 'finish();\n});');
  await tracker.recordCorrection(code, edited, 'jest');
  await expect(tracker.apply(code, 'jest')).resolves.toMatchObject({ code: edited });
});

it('repeats added and removed lines', async () => {
  const edited = `// reviewed\n${code}`.replace('  const x = 1;\n', '');
  await tracker.recordCorrection(code, edited, 'jest');
  await expect(tracker.apply(code, 'jest')).resolves.toMatchObject({ code: edited });
});

it('leaves other frameworks and other code alone', async () => {
  await tracker.recordCorrection(code, code.replace('x = 1', 'x = 2'), 'jest');
  await expect(tracker.apply(code, 'vitest')).resolves.toEqual({ code, count: 0 });
  await expect(tracker.apply('const y = 1;', 'jest')).resolves.toEqual({ code: 'const y = 1;', count: 0 });
});

it('saves nothing when nothing changed', async () => {
  (chrome.storage.local.set as jest.Mock).mockClear();
  await expect(tracker.recordCorrection(code, code, 'jest')).resolves.toBe(0);
  expect(chrome.storage.local.set).not.toHaveBeenCalledWith(expect.objectContaining({ _corrections_v2: expect.anything() }));
});
