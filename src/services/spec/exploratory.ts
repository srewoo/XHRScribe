import { Dependencies } from './dependencies';
import { mapLeaves, valueAt } from './placeholders';
import { isPlannable, newScope } from './steps';
import { AuthMode, CaseCategory, EndpointContract, Json, PlanOptions, SpecCase, StatusRule, Step } from './types';

const PER_ENDPOINT: Record<PlanOptions['coverage'], number> = { minimal: 1, standard: 4, exhaustive: 10 };
export const NOT_A_SERVER_ERROR: StatusRule[] = ['2xx', '3xx', '4xx'];

/** A change to the recorded request, and what should follow from it. */
export interface Variation {
  title: string;
  category: CaseCategory;
  status: StatusRule[];
  auth?: AuthMode;
  /** Body fields to replace. */
  set?: Record<string, Json>;
  remove?: string[];
  query?: Record<string, string>;
  source: 'rule' | 'model';
}

/** Removes top-level or nested fields by path. */
function without(value: Json, paths: ReadonlySet<string>, at = ''): Json {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
  return Object.fromEntries(Object.entries(value).flatMap(([key, item]) => {
    const path = at ? `${at}.${key}` : key;
    return paths.has(path) ? [] : [[key, without(item, paths, path)]];
  }));
}

function withFields(value: Json, set: Record<string, Json>): Json {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
  return Object.entries(set).reduce<Json>((body, [path, next]) => {
    if (!path.includes('.') && !path.includes('[')) return { ...(body as Record<string, Json>), [path]: next };
    return mapLeaves(body, (leaf, _key, at) => (at === path ? next : leaf));
  }, value);
}

/** The recorded happy path with one thing changed. */
export function vary(contract: EndpointContract, variation: Variation, dependencies: Dependencies, id: string): SpecCase | undefined {
  const sample = contract.samples.find((candidate) => candidate.status < 300 && isPlannable({ contract, sample: candidate }));
  if (!sample) return undefined;
  const steps = dependencies.chain({ contract, sample }, newScope());
  const recorded = steps[steps.length - 1];
  const body = recorded.body && (variation.set || variation.remove)
    ? { ...recorded.body, value: withFields(without(recorded.body.value, new Set(variation.remove)), variation.set ?? {}) }
    : recorded.body;
  if ((variation.set || variation.remove) && JSON.stringify(body) === JSON.stringify(recorded.body)) return undefined;
  const target: Step = {
    ...recorded,
    ...(body ? { body } : {}),
    query: { ...recorded.query, ...variation.query },
    auth: variation.auth ?? recorded.auth,
    expect: { status: variation.status, assertions: [] },
  };
  return {
    id,
    title: variation.title,
    endpoint: contract.label,
    kind: 'exploratory',
    category: variation.category,
    steps: [...steps.slice(0, -1), target],
    source: variation.source,
  };
}

/** Standard probes. The recording didn't show the answers, so they are opt-in. */
function variations(contract: EndpointContract, options: PlanOptions, first: boolean): Variation[] {
  const sample = contract.samples.find(({ status }) => status < 300);
  if (!sample) return [];
  const found: Variation[] = [];
  const seen = (status: number) => contract.samples.some((other) => other.status === status);
  if (options.auth && sample.hasAuth) {
    if (!contract.samples.some((other) => other.status === 401 && !other.hasAuth)) found.push({ title: 'rejects requests without credentials', category: 'auth', status: [401, 403], auth: 'none', source: 'rule' });
    // Every endpoint shares one token check, so probing it once is enough.
    if (first) found.push({ title: 'rejects an invalid token', category: 'auth', status: [401, 403], auth: 'invalid', source: 'rule' });
  }
  const body = sample.requestBody?.value;
  const fields = body && typeof body === 'object' && !Array.isArray(body) && !contract.graphql ? Object.entries(body) : [];
  if (options.errors && fields.length > 0 && contract.method === 'POST' && !seen(400) && !seen(422)) {
    found.push({ title: 'rejects an empty body', category: 'validation', status: ['4xx'], remove: fields.map(([name]) => name), source: 'rule' });
  }
  const text = fields.find(([, value]) => typeof value === 'string');
  if (options.edge && text) found.push({ title: `handles a very long "${text[0]}"`, category: 'edge', status: NOT_A_SERVER_ERROR, set: { [text[0]]: 'x'.repeat(300) }, source: 'rule' });
  if (options.security && text) {
    found.push({ title: `handles SQL in "${text[0]}" without a server error`, category: 'security', status: NOT_A_SERVER_ERROR, set: { [text[0]]: "' OR '1'='1' --" }, source: 'rule' });
  }
  const [param] = sample.url.searchParams.keys();
  if (options.security && !text && param) {
    found.push({ title: `handles SQL in "${param}" without a server error`, category: 'security', status: NOT_A_SERVER_ERROR, query: { [param]: "' OR '1'='1' --" }, source: 'rule' });
  }
  return found;
}

export const changesOwnData = (contract: EndpointContract): boolean =>
  !/^(PUT|PATCH|DELETE)$/.test(contract.method) && !(contract.method === 'POST' && contract.params.length > 0);

export function exploratoryCases(contracts: EndpointContract[], dependencies: Dependencies, options: PlanOptions): SpecCase[] {
  const probes = contracts.filter(changesOwnData);
  const firstSecured = probes.find(({ samples }) => samples.some(({ hasAuth, status }) => hasAuth && status < 300));
  return probes.flatMap((contract, position) =>
    variations(contract, options, contract === firstSecured).slice(0, PER_ENDPOINT[options.coverage])
      .flatMap((variation, i) => vary(contract, variation, dependencies, `rule-${position + 1}-${i + 1}`) ?? []));
}

/** A path the recorded body has, or could take as a new top-level field. */
export const isSettable = (body: Json | undefined, path: string): boolean =>
  valueAt(body, path) !== undefined || /^[A-Za-z_][\w-]*$/.test(path);
