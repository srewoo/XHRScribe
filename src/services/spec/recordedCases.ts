import { Dependencies, paramValue } from './dependencies';
import { resourceOf } from './names';
import { valueAt } from './placeholders';
import { CaseScope, isPlannable, newScope } from './steps';
import { CaseCategory, EndpointContract, PlanOptions, Sample, SpecCase, Step } from './types';

const PER_ENDPOINT: Record<PlanOptions['coverage'], number> = { minimal: 1, standard: 6, exhaustive: 20 };

/** Samples that would make the same test: same status, credentials and query fields. */
function groups(contract: EndpointContract, options: PlanOptions): Sample[][] {
  const found = new Map<string, Sample[]>();
  for (const sample of contract.samples.filter((candidate) => isPlannable({ contract, sample: candidate }))) {
    if (sample.status >= 400 && !(sample.status === 401 || sample.status === 403 ? options.auth : options.errors)) continue;
    const fields = sample.status < 400 ? [...new Set(sample.url.searchParams.keys())].sort().join(',') : '';
    const key = [sample.status, sample.hasAuth, fields].join('|');
    found.set(key, [...(found.get(key) ?? []), sample]);
  }
  return [...found.values()].sort((a, b) => a[0].status - b[0].status || a[0].index - b[0].index).slice(0, PER_ENDPOINT[options.coverage]);
}

function categoryOf({ status }: Sample): CaseCategory {
  if (status === 401 || status === 403) return 'auth';
  return status >= 400 ? 'validation' : 'contract';
}

function titleOf(contract: EndpointContract, sample: Sample, steps: Step[]): string {
  const { status } = sample;
  if (sample.basis === 'assumed') return 'answers with a success status';
  if (status < 400) {
    const fields = [...new Set(sample.url.searchParams.keys())];
    return `returns ${status}${fields.length > 0 ? ` with ${fields.slice(0, 3).join(', ')}` : ''}`;
  }
  if (status === 401 && !sample.hasAuth && !sample.requestBody) return 'rejects requests without credentials (401)';
  if (status === 401 && sample.hasAuth) return 'rejects an invalid token (401)';
  if ((status === 404 || status === 410) && contract.params.length > 0) {
    const resource = resourceOf(contract.path);
    return steps.some((step) => step.method === 'DELETE') ? `returns ${status} once the ${resource} is deleted` : `returns ${status} for an unknown ${resource}`;
  }
  const code = steps[steps.length - 1].expect.assertions.find((check) => check.op === 'equals' && typeof valueAt(sample.responseBody, check.path) === 'string');
  return code ? `rejects the request with ${String(code.value)} (${status})` : `rejects the request (${status})`;
}

/** Would running this change data that the test didn't make? */
function isDestructive(contract: EndpointContract, sample: Sample, scope: CaseScope, steps: Step[], dependencies: Dependencies): boolean {
  if (sample.status >= 400) return false;
  if (contract.graphql) return contract.graphql === 'mutation' && !/^mutation\s+(create|add|new|login|sign_?in)/i.test(contract.label);
  const changes = /^(PUT|PATCH|DELETE)$/.test(contract.method) || (contract.method === 'POST' && contract.params.length > 0);
  if (!changes) return false;
  if (contract.method === 'POST' && steps[steps.length - 1].undo) return false;
  return paramValue(contract, sample) === undefined || !dependencies.ownsTarget({ contract, sample }, scope, steps);
}

/** One test for every distinct outcome the recording showed. */
export function recordedCases(contracts: EndpointContract[], dependencies: Dependencies, options: PlanOptions): SpecCase[] {
  return contracts.flatMap((contract, position) => {
    const titles = new Map<string, number>();
    return groups(contract, options).map((samples, i): SpecCase => {
      const [sample] = samples;
      const scope = newScope();
      const steps = dependencies.chain({ contract, sample }, scope);
      const title = titleOf(contract, sample, steps);
      const seen = (titles.get(title) ?? 0) + 1;
      titles.set(title, seen);
      return {
        id: `recorded-${position + 1}-${i + 1}`,
        title: seen > 1 ? `${title}, variant ${seen}` : title,
        endpoint: contract.label,
        kind: 'recorded',
        category: categoryOf(sample),
        steps,
        source: 'recording',
        ...(isDestructive(contract, sample, scope, steps, dependencies) ? { destructive: true } : {}),
      };
    });
  });
}
