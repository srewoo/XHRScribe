import { Logger } from '@/services/logging/Logger';

/** Lines the user replaced, with enough of the lines around them to find the spot again. */
export interface Correction {
  framework: string;
  before: string[];
  after: string[];
  timestamp: number;
}

const MAX_CORRECTIONS = 100;
const MAX_CONTEXT = 6;
const MAX_LINES = 4000;
/** The old format stored single lines and was never applied. */
const STORAGE_KEY = '_corrections_v2';

interface Hunk { start: number; end: number; lines: string[] }

/** The changed stretches between two files, by longest common subsequence. */
function diff(before: string[], after: string[]): Hunk[] {
  let head = 0;
  while (head < before.length && head < after.length && before[head] === after[head]) head++;
  let tail = 0;
  while (tail < before.length - head && tail < after.length - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
  const a = before.slice(head, before.length - tail);
  const b = after.slice(head, after.length - tail);
  if (a.length * b.length > 4_000_000) return [{ start: head, end: head + a.length, lines: b }];

  const lengths = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) lengths[i][j] = a[i] === b[j] ? lengths[i + 1][j + 1] + 1 : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
  }
  const hunks: Hunk[] = [];
  let open: Hunk | undefined;
  const change = (i: number): Hunk => {
    if (!open) { open = { start: head + i, end: head + i, lines: [] }; hunks.push(open); }
    return open;
  };
  for (let i = 0, j = 0; i < a.length || j < b.length;) {
    if (i < a.length && j < b.length && a[i] === b[j]) { open = undefined; i++; j++; }
    else if (j >= b.length || (i < a.length && lengths[i + 1][j] >= lengths[i][j + 1])) { change(i).end = head + i + 1; i++; }
    else { change(i).lines.push(b[j]); j++; }
  }
  return hunks;
}

/** Where `block` occurs in `lines`, stopping after the second match. */
function positions(lines: string[], block: string[]): number[] {
  const found: number[] = [];
  for (let i = 0; i + block.length <= lines.length && found.length < 2; i++) {
    if (block.every((line, k) => lines[i + k] === line)) found.push(i);
  }
  return found;
}

/** Widens a change until its place in the file is unmistakable. */
function anchored(lines: string[], { start, end, lines: replacement }: Hunk): Pick<Correction, 'before' | 'after'> | undefined {
  for (let context = 1; context <= MAX_CONTEXT; context++) {
    const from = Math.max(0, start - context);
    const to = Math.min(lines.length, end + context);
    const before = lines.slice(from, to);
    if (positions(lines, before).length === 1) return { before, after: [...lines.slice(from, start), ...replacement, ...lines.slice(end, to)] };
  }
  return undefined;
}

export interface Applied { code: string; count: number }

/** Remembers how the user edited generated code and makes the same edits next time. */
export class CorrectionTracker {
  private static instance: CorrectionTracker;

  static getInstance(): CorrectionTracker {
    CorrectionTracker.instance ??= new CorrectionTracker();
    return CorrectionTracker.instance;
  }

  /** Returns how many edits were saved. */
  async recordCorrection(original: string, edited: string, framework: string): Promise<number> {
    const lines = original.split('\n');
    const next = edited.split('\n');
    if (lines.length > MAX_LINES || next.length > MAX_LINES) throw new Error(`files over ${MAX_LINES} lines can't be compared`);
    const timestamp = Date.now();
    const found = diff(lines, next).flatMap((hunk) => {
      const correction = anchored(lines, hunk);
      return correction ? [{ ...correction, framework, timestamp }] : [];
    });
    if (found.length === 0) return 0;
    const replaced = new Set(found.map(({ before }) => before.join('\n')));
    const kept = (await this.load()).filter((old) => old.framework !== framework || !replaced.has(old.before.join('\n')));
    await chrome.storage.local.set({ [STORAGE_KEY]: [...found, ...kept].slice(0, MAX_CORRECTIONS) });
    Logger.getInstance().info(`Saved ${found.length} corrections`, null, 'CorrectionTracker');
    return found.length;
  }

  /** Repeats saved edits where the same lines come back exactly once. Oldest first, as they were made. */
  async apply(code: string, framework: string): Promise<Applied> {
    const corrections = (await this.load()).filter((item) => item.framework === framework).reverse();
    let lines = code.split('\n');
    let count = 0;
    for (const { before, after } of corrections) {
      const [at, second] = positions(lines, before);
      if (at === undefined || second !== undefined) continue;
      lines = [...lines.slice(0, at), ...after, ...lines.slice(at + before.length)];
      count++;
    }
    return { code: lines.join('\n'), count };
  }

  private async load(): Promise<Correction[]> {
    const stored = await chrome.storage.local.get(STORAGE_KEY);
    return (stored?.[STORAGE_KEY] as Correction[] | undefined) ?? [];
  }
}
