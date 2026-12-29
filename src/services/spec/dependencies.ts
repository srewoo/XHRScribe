import { isMasked } from './httpBody';
import { bindingKey, pointsAt, resourceOf } from './names';
import { isIdLike } from './pathTemplates';
import { leaves, valueAt } from './placeholders';
import { arraysOf } from './observed';
import { Leaf, Located, CaseScope, StepContext, locate, paramKey, saveFrom, toStep } from './steps';
import { EndpointContract, Sample, Step } from './types';

const MAX_DEPTH = 5;
const LINK_KEY = /(id|slug|user_?name|uuid|handle)$/i;

const decoded = (sample: Sample): string[] =>
  sample.url.pathname.split('/').map((part) => { try { return decodeURIComponent(part); } catch { return part; } });

export const paramValue = (contract: EndpointContract, sample: Sample): string | undefined => {
  const last = contract.params[contract.params.length - 1];
  return last === undefined ? undefined : decoded(sample)[last];
};

/** The binding key of the record an item path names. */
export const ownKey = ({ contract, sample }: Located): string | undefined => {
  const last = contract.params[contract.params.length - 1];
  return last === undefined ? undefined : paramKey(contract, last, decoded(sample)[last]);
};

/** An id a request took from somewhere: its value, what it identifies, and its binding key. */
interface Need { value: string; wanted: string; key: string }

const succeeded = (sample: Sample): boolean => sample.status >= 200 && sample.status < 300;

/** Finds where the ids in a request came from, so tests fetch or create their own. */
export class Dependencies {
  private readonly ordered: Located[];

  constructor(private readonly contracts: EndpointContract[], private readonly context: StepContext) {
    this.ordered = contracts.flatMap((contract) => contract.samples.map((sample) => ({ contract, sample })))
      .sort((a, b) => a.sample.index - b.sample.index);
  }

  /** `/products/{id}` endpoints for `POST /products`. */
  itemContracts(creator: EndpointContract): EndpointContract[] {
    return this.contracts.filter((c) => c.base === creator.base && c.path === `${creator.path}/{id}`);
  }

  /** Path of the new record's id in a create response. */
  idPath(creator: Located): string | undefined {
    const { responseBody, requestBody } = creator.sample;
    const sent = new Set(leaves(requestBody?.value).map(({ value }) => String(value)));
    for (const contract of this.itemContracts(creator.contract)) {
      for (const sample of contract.samples) {
        const id = paramValue(contract, sample);
        const found = id && !sent.has(id) ? locate(responseBody, id, { wanted: resourceOf(creator.contract.path), resource: resourceOf(creator.contract.path) }) : undefined;
        if (found) return found.path;
      }
    }
    const byName = leaves(responseBody).filter(({ key, path }) => /^(id|_id|uuid)$/i.test(key) && !path.includes('['));
    return byName.sort((a, b) => a.path.length - b.path.length)[0]?.path;
  }

  isCreator({ contract, sample }: Located): boolean {
    return contract.method === 'POST' && !contract.graphql && succeeded(sample) && this.itemContracts(contract).length > 0
      && this.idPath({ contract, sample }) !== undefined;
  }

  /** A successful create on the collection that this item path belongs to. */
  private creatorFor(target: Located): Located | undefined {
    const { contract } = target;
    const last = contract.params[contract.params.length - 1];
    if (last === undefined) return undefined;
    const collection = contract.path.split('/').slice(0, last).join('/');
    return this.ordered.find((candidate) => candidate.contract.base === contract.base && candidate.contract.path === collection && this.isCreator(candidate));
  }

  private find(source: Located, { value, wanted }: Need): Leaf | undefined {
    return locate(source.sample.responseBody, value, { wanted, resource: resourceOf(source.contract.path) });
  }

  private provider(need: Need, target: Located): Located | undefined {
    const earlier = this.ordered.filter(({ sample }) => sample.index < target.sample.index && succeeded(sample) && sample.responseIsJson);
    const holds = (item: Located) => this.find(item, need) !== undefined;
    // Only a record's own create makes it. Others just mention its id.
    const makes = (item: Located) => this.isCreator(item) && String(valueAt(item.sample.responseBody, this.idPath(item)!)) === need.value && holds(item);
    return earlier.find(makes)
      ?? earlier.find((item) => item.contract.method === 'GET' && item.contract.params.length === 0 && holds(item))
      ?? earlier.find((item) => item !== target && holds(item));
  }

  /** Values this request took from earlier responses. */
  private needs({ contract, sample }: Located): Need[] {
    const need = (value: string, wanted: string): Need => ({ value, wanted, key: bindingKey(value, wanted) });
    const resource = resourceOf(contract.path);
    const inPath = contract.params.map((i) => need(decoded(sample)[i], resourceOf(contract.path.split('/').slice(0, i).join('/'))));
    const linked = [
      ...[...sample.url.searchParams].map(([key, value]) => ({ key, value })),
      ...leaves(sample.requestBody?.value).map(({ key, value }) => ({ key, value: String(value ?? '') })),
    ].filter(({ key, value }) => LINK_KEY.test(key) || (isIdLike(value) && !/^\d+$/.test(value)));
    const all = [...inPath, ...linked.map(({ key, value }) => need(value, pointsAt(key) || resource))].filter(({ value }) => value && !isMasked(value));
    return [...new Map(all.map((item) => [item.key, item])).values()];
  }

  /** Is the record this request changes one the test made itself? */
  ownsTarget(target: Located, scope: CaseScope, steps: Step[]): boolean {
    const own = ownKey(target);
    const bound = own === undefined ? undefined : scope.bindings.get(own);
    return bound !== undefined && steps.some((step) => step.method === 'POST' && Object.keys(step.save).some((name) => bound === `{{${name}}}`));
  }

  private saveId(source: Located, step: Step, scope: CaseScope, need: Need): void {
    const found = this.find(source, need)!;
    // Any item will do, and the first is the one most likely to exist.
    const first = (found.path.match(/\[\d+\]/g) ?? []).length === 1 ? found.path.replace(/\[\d+\]/, '[0]') : found.path;
    const path = Object.values(step.save).includes(first) ? found.path : first;
    saveFrom(step, scope, { ...found, path }, need.key, resourceOf(source.contract.path));
    const list = path.match(/^(.*?)\[\d+\]/)?.[1];
    if (list !== undefined && !step.expect.assertions.some((check) => check.op === 'notEmpty' && check.path === list)) {
      step.expect.assertions.push({ path: list, op: 'notEmpty' });
    }
  }

  /** Adds the matching DELETE, when one was recorded. */
  addUndo(creator: Located, step: Step, scope: CaseScope): void {
    if (step.undo || !this.isCreator(creator)) return;
    const removal = this.itemContracts(creator.contract).find((c) => c.method === 'DELETE' && c.samples.some(succeeded));
    if (!removal) return;
    const sample = removal.samples.find(succeeded)!;
    const path = this.idPath(creator)!;
    const key = leaves(creator.sample.responseBody).find((leaf) => leaf.path === path)!;
    const own = bindingKey(String(key.value), resourceOf(creator.contract.path));
    saveFrom(step, scope, key, own, resourceOf(creator.contract.path));
    const local: CaseScope = { bindings: new Map(scope.bindings).set(ownKey({ contract: removal, sample })!, scope.bindings.get(own)!), variables: scope.variables, planned: new Map() };
    step.undo = toStep({ contract: removal, sample }, local, this.context);
  }

  /**
   * The steps that lead up to a request, then the request. Lead-up steps check
   * only their status, since each has a test of its own.
   */
  chain(target: Located, scope: CaseScope, depth = 0): Step[] {
    const before: Step[] = [];
    if (depth < MAX_DEPTH) {
      this.bindIds(target, scope, depth, before);
      before.push(...this.replayState(target, scope, depth));
    }
    const list = this.filledList(target);
    if (list && depth < MAX_DEPTH) before.push(...this.lead(list.creator, scope, depth).steps);
    const step = toStep(target, scope, this.context);
    if (list && !step.expect.assertions.some(({ op, path }) => op === 'notEmpty' && path === list.path)) step.expect.assertions.push({ path: list.path, op: 'notEmpty' });
    this.addUndo(target, step, scope);
    return [...before, step];
  }

  /**
   * A list under a parent the test makes starts out empty. When the recording
   * showed something in it that was created just before, the test does the same.
   */
  private filledList({ contract, sample }: Located): { creator: Located; path: string } | undefined {
    if (contract.method !== 'GET' || contract.params.length === 0 || !succeeded(sample) || sample.responseBody === undefined) return undefined;
    const lists = arraysOf(sample.responseBody);
    if (lists.length !== 1 || lists[0].size === 0) return undefined;
    const creator = this.ordered.find((item) => item.sample.index < sample.index && item.contract.method === 'POST' && item.contract.path === contract.path
      && succeeded(item.sample) && item.sample.url.pathname === sample.url.pathname && this.listed(item, sample));
    return creator && { creator, path: lists[0].path };
  }

  private listed(creator: Located, list: Sample): boolean {
    const id = leaves(creator.sample.responseBody).find(({ key }) => /^(id|_id|uuid)$/i.test(key));
    return id !== undefined && leaves(list.responseBody).some(({ key, value }) => key === id.key && value === id.value);
  }

  private lead(source: Located, scope: CaseScope, depth: number): { steps: Step[]; step: Step } {
    const known = scope.planned.get(source.sample.index);
    if (known) return { steps: [], step: known };
    const steps = this.chain(source, scope, depth + 1);
    const step = steps[steps.length - 1];
    step.expect = { status: step.expect.status, assertions: [] };
    return { steps, step };
  }

  private bindIds(target: Located, scope: CaseScope, depth: number, before: Step[]): void {
    const changes = /^(PUT|PATCH|DELETE)$/.test(target.contract.method) && succeeded(target.sample);
    const own = ownKey(target);
    for (const need of this.needs(target)) {
      if (scope.bindings.has(need.key)) continue;
      const creator = changes && need.key === own ? this.creatorFor(target) : undefined;
      const source = creator ?? this.provider(need, target);
      if (!source) continue;
      const { steps, step } = this.lead(source, scope, depth);
      before.push(...steps);
      if (creator && !this.find(creator, need)) this.bindToNew(creator, step, scope, need.key);
      else this.saveId(source, step, scope, need);
    }
  }

  /** The recording changed an existing record; the test changes one it made. */
  private bindToNew(creator: Located, step: Step, scope: CaseScope, key: string): void {
    const path = this.idPath(creator)!;
    const leaf = leaves(creator.sample.responseBody).find((candidate) => candidate.path === path)!;
    saveFrom(step, scope, leaf, key, resourceOf(creator.contract.path));
  }

  /** Earlier requests that explain an error: the delete before a 404, the twin before a 409. */
  private replayState(target: Located, scope: CaseScope, depth: number): Step[] {
    const { contract, sample } = target;
    const earlier = this.ordered.filter((item) => item.sample.index < sample.index && succeeded(item.sample) && item.contract.base === contract.base).reverse();
    let cause: Located | undefined;
    if (sample.status === 404 || sample.status === 410) {
      const id = paramValue(contract, sample);
      cause = earlier.find((item) => item.contract.method === 'DELETE' && item.contract.path === contract.path && paramValue(item.contract, item.sample) === id);
    }
    if (sample.status === 409 && contract.method === 'POST') cause = earlier.find((item) => item.contract === contract);
    return cause ? this.lead(cause, scope, depth).steps : [];
  }
}
