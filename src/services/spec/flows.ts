import { Dependencies, ownKey, paramValue } from './dependencies';
import { resourceOf } from './names';
import { lastKey } from './observed';
import { leaves, valueAt } from './placeholders';
import { CaseScope, Located, StepContext, isPlannable, newScope, toStep } from './steps';
import { Assertion, EndpointContract, Sample, SpecCase, Step } from './types';

const ok = (sample: Sample): boolean => sample.status >= 200 && sample.status < 300;
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

function merge(current: Assertion[], extra: Assertion[]): Assertion[] {
  const paths = new Set(extra.map(({ path }) => path));
  return [...current.filter((check) => check.op !== 'equals' || !paths.has(check.path)), ...extra];
}

/**
 * Fields a read returned unchanged after the create. Only these are checked
 * after later writes, so an API that reshapes or delays data raises no alarm.
 */
function readBack(create: Step, created: Sample, read: Sample): Set<string> {
  return new Set(create.expect.assertions.filter(({ op, path }) => op === 'equals' && same(valueAt(created.responseBody, path), valueAt(read.responseBody, path))).map(({ path }) => path));
}

/** Create, read, update, read, delete, read: whichever of these were recorded. */
function lifecycle(creator: Located, items: EndpointContract[], dependencies: Dependencies, context: StepContext): Step[] {
  const scope: CaseScope = newScope();
  const steps = dependencies.chain(creator, scope);
  const create = steps[steps.length - 1];
  const idPath = dependencies.idPath(creator)!;
  const created = String(valueAt(creator.sample.responseBody, idPath));
  const [name] = Object.entries(create.save).find(([, path]) => path === idPath) ?? ['recordId'];
  create.save[name] = idPath;
  scope.variables.add(name);

  const own = (contract: EndpointContract, sample: Sample) => paramValue(contract, sample) === created;
  const pick = (methods: RegExp, test: (sample: Sample) => boolean): Located | undefined => {
    const options = items.filter((c) => methods.test(c.method)).flatMap((contract) => contract.samples.filter(test).map((sample) => ({ contract, sample })));
    return options.find(({ contract, sample }) => own(contract, sample)) ?? options[0];
  };
  const add = (located: Located, title: string, extra: Assertion[] = []): Step => {
    scope.bindings.set(ownKey(located)!, `{{${name}}}`);
    const step = toStep(located, { ...scope, planned: new Map() }, context);
    const next = { ...step, title, expect: { ...step.expect, assertions: merge(step.expect.assertions, extra) } };
    steps.push(next);
    return next;
  };

  const resource = resourceOf(creator.contract.path);
  create.title = `create the ${resource}`;
  const read = pick(/^GET$/, ok);
  const kept = read && own(read.contract, read.sample) ? readBack(create, creator.sample, read.sample) : new Set<string>();
  let expected = create.expect.assertions.filter(({ path }) => kept.has(path));
  if (read) add(read, `read the ${resource} back`, expected);
  const update = pick(/^(PATCH|PUT)$/, ok);
  if (update) {
    const updated = add(update, `update the ${resource}`);
    const changes = updated.expect.assertions.filter(({ op, path }) => op === 'equals' && path !== idPath && kept.has(path));
    // A field that was sent but not confirmed may hold anything now.
    const sent = new Set(leaves(update.sample.requestBody?.value).map(({ key }) => key));
    expected = merge(expected.filter(({ path }) => !sent.has(lastKey(path))), changes);
    if (read && changes.length > 0) add(read, `read the updated ${resource}`, expected);
  }
  const remove = pick(/^DELETE$/, ok);
  if (remove) {
    add(remove, `delete the ${resource}`);
    const gone = pick(/^GET$/, (sample) => [404, 410].includes(sample.status));
    if (gone && gone.sample.index > remove.sample.index && paramValue(gone.contract, gone.sample) === paramValue(remove.contract, remove.sample)) {
      add(gone, `confirm the ${resource} is gone`);
    }
  }
  return steps;
}

/** One end-to-end case for each kind of record the recording created. */
export function lifecycleCases(contracts: EndpointContract[], dependencies: Dependencies, context: StepContext): SpecCase[] {
  return contracts.flatMap((contract) => {
    const sample = contract.samples.find((candidate) => dependencies.isCreator({ contract, sample: candidate }) && isPlannable({ contract, sample: candidate }));
    if (!sample) return [];
    const steps = lifecycle({ contract, sample }, dependencies.itemContracts(contract), dependencies, context);
    const verbs = [...new Set(steps.map(({ title }) => title.split(' ')[0]).filter((verb) => /^(create|read|update|delete)$/.test(verb)))];
    if (verbs.length < 2) return [];
    const resource = resourceOf(contract.path);
    return [{
      id: `flow-${resource}`,
      title: `${resource}: ${verbs.join(', ')}`,
      endpoint: `${resource} lifecycle`,
      kind: 'flow' as const,
      category: 'contract' as const,
      steps,
      source: 'recording' as const,
    }];
  });
}
