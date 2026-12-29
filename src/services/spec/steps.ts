import { credentialBody, isPasswordKey } from './authPlan';
import { isCredentialHeader } from './contracts';
import { clientHeaders, isMasked } from './httpBody';
import { bindingKey, camel, constant, isSmallNumber, pointsAt, resourceOf, uniqueName } from './names';
import { observedAssertions } from './observed';
import { UNIQUE, envValue, isTemplated, leaves, mapLeaves, variable } from './placeholders';
import { isIdLike } from './pathTemplates';
import { AuthMode, EndpointContract, EnvVar, Json, Sample, Step } from './types';

export interface Located { contract: EndpointContract; sample: Sample }

/** What the planner knows while it writes one case. */
export interface CaseScope {
  /** Recorded value, as `bindingKey` writes it, to the placeholder that replaces it. */
  bindings: Map<string, string>;
  variables: Set<string>;
  /** Steps already planned, by sample index. */
  planned: Map<number, Step>;
}

export const newScope = (): CaseScope => ({ bindings: new Map(), variables: new Set(), planned: new Map() });

export interface StepContext {
  schemaName: (contract: EndpointContract, status: number) => string | undefined;
  login?: Located;
  /** Adds a variable the user has to set, or may override. */
  addEnv: (variable: EnvVar) => void;
  uniqueData: boolean;
  /** Milliseconds allowed, when response times are checked. */
  budget: (contract: EndpointContract) => number | undefined;
}

const UNIQUE_KEY = /^(name|title|label|slug|handle|sku|user_?name|e-?mail)$/i;

const segmentsOf = (sample: Sample): string[] =>
  sample.url.pathname.split('/').map((part) => { try { return decodeURIComponent(part); } catch { return part; } });

/** The binding key of the id at one position of a path. */
export const paramKey = (contract: EndpointContract, position: number, value: string): string =>
  bindingKey(value, resourceOf(contract.path.split('/').slice(0, position).join('/')));

/** The binding key of an id in a body or query. */
export const fieldKey = (key: string, value: string, resource: string): string => bindingKey(value, pointsAt(key) || resource);

/** Fields that usually carry a unique constraint get a fresh value on every run. */
function fresh(leaf: string, key: string): string {
  if (/mail/i.test(key) || leaf.includes('@') || leaf.includes('***EMAIL***')) return `qa+${UNIQUE}@example.com`;
  return /^(slug|handle|sku|user_?name)$/i.test(key) ? `${leaf}-${UNIQUE}` : `${leaf} ${UNIQUE}`;
}

function maskedValue(key: string, resource: string, context: StepContext): Json {
  if (/mail/i.test(key)) return `qa+${UNIQUE}@example.com`;
  if (/phone|mobile|tel/i.test(key)) return '+1 555 010 0123';
  const name = constant(`${resource} ${key}`);
  context.addEnv({ name, description: `Value for "${key}", which was masked in the recording`, secret: isPasswordKey(key) || /token|secret|key/i.test(key) });
  return envValue(name);
}

/** Should this body or query value follow an id returned by an earlier response? */
const followsId = (value: Json, key: string): boolean => isIdLike(String(value)) || /(id|slug|user_?name|uuid|handle)$/i.test(key);

function fillBody(located: Located, scope: CaseScope, context: StepContext): Json {
  const { contract, sample } = located;
  const resource = resourceOf(contract.path);
  const creates = contract.method === 'POST' && sample.status < 300 && !contract.graphql;
  return mapLeaves(sample.requestBody!.value, (leaf, key) => {
    if (leaf === null || typeof leaf === 'boolean') return leaf;
    const bound = followsId(leaf, key) ? scope.bindings.get(fieldKey(key, String(leaf), resource)) : undefined;
    if (bound) return bound;
    if (typeof leaf !== 'string') return leaf;
    const repeat = scope.bindings.get(`${key}=${leaf}`);
    if (repeat) return repeat;
    if (creates && leaf && UNIQUE_KEY.test(key) && (context.uniqueData || !/^(name|title|label)$/i.test(key))) {
      const value = fresh(leaf, key);
      scope.bindings.set(`${key}=${leaf}`, value);
      return value;
    }
    return isMasked(leaf) ? maskedValue(key, resource, context) : leaf;
  });
}

function fillPath({ contract, sample }: Located, scope: CaseScope, context: StepContext): string {
  const resources = contract.path.split('/');
  return segmentsOf(sample).map((segment, i) => {
    if (!contract.params.includes(i)) return encodeURIComponent(segment).replace(/%(40|3A|24|2C|3B|3D|2B)/g, decodeURIComponent);
    const bound = scope.bindings.get(paramKey(contract, i, segment));
    if (bound) return bound;
    // Nothing in the recording says where this id came from. A 4xx keeps the
    // recorded one, because that is the value known to be rejected.
    if (sample.status >= 400 && !isMasked(segment)) return encodeURIComponent(segment);
    const name = constant(`${resourceOf(resources.slice(0, i).join('/'))} id`);
    context.addEnv({ name, description: `An existing id for ${contract.path}`, ...(isMasked(segment) || /^\{.+\}$/.test(segment) ? {} : { defaultValue: segment }) });
    return envValue(name);
  }).join('/');
}

function fillQuery(sample: Sample, scope: CaseScope, resource: string, context: StepContext): Step['query'] {
  const names = new Set([...sample.url.searchParams.keys()].filter((key) => !/^(_|cb|_t|timestamp|nocache)$/i.test(key)));
  return Object.fromEntries([...names].map((key) => {
    const values = sample.url.searchParams.getAll(key).map((value) => {
      const bound = followsId(value, key) ? scope.bindings.get(fieldKey(key, value, resource)) : undefined;
      return bound ?? (isMasked(value) ? String(maskedValue(key, resource, context)) : value);
    });
    return [key, values.length === 1 ? values[0] : values];
  }));
}

function authFor(sample: Sample): AuthMode {
  if (!sample.hasAuth) return 'none';
  return sample.status === 401 ? 'invalid' : 'session';
}

function bodyFor(located: Located, scope: CaseScope, context: StepContext): Json | undefined {
  const { sample, contract } = located;
  if (!sample.requestBody) return undefined;
  const { login } = context;
  if (!login || login.contract !== contract) return fillBody(located, scope, context);
  const { body } = credentialBody(sample.requestBody);
  // A rejected sign-in has to stay wrong, so it can't use the real password.
  return sample.status < 400 ? body.value : mapLeaves(body.value, (leaf) => (leaf === envValue('TEST_PASSWORD') ? `wrong-${UNIQUE}` : leaf));
}

export const stepTitle = (contract: EndpointContract): string => contract.label;

/** One recorded request, with its credentials and one-off values replaced. */
export function toStep(located: Located, scope: CaseScope, context: StepContext): Step {
  const { contract, sample } = located;
  const known = scope.planned.get(sample.index);
  if (known) return known;
  const body = bodyFor(located, scope, context);
  const maxMs = context.budget(contract);
  const headers = clientHeaders(sample.requestHeaders);
  const resource = resourceOf(contract.path);
  const step: Step = {
    title: contract.label,
    base: contract.base,
    method: contract.method,
    path: fillPath(located, scope, context),
    query: fillQuery(sample, scope, resource, context),
    headers: Object.fromEntries(Object.entries(headers).filter(([name]) => !isCredentialHeader(name)).map(([name, value]) => [name, isMasked(value) ? String(maskedValue(name, 'header', context)) : value])),
    ...(body !== undefined ? { body: { kind: sample.requestBody!.kind, value: body } } : {}),
    auth: authFor(sample),
    expect: {
      status: [sample.basis === 'assumed' ? '2xx' : sample.status],
      schema: context.schemaName(contract, sample.status),
      assertions: observedAssertions(contract, sample, { body, bindings: scope.bindings }),
      ...(maxMs ? { maxMs } : {}),
    },
    save: {},
  };
  scope.planned.set(sample.index, step);
  return step;
}

export interface Leaf { path: string; key: string; value: Json }

/** Makes a value from this step's response available to later steps. */
export function saveFrom(step: Step, scope: CaseScope, { path, key, value }: Leaf, recorded: string, resource: string): string {
  const existing = Object.entries(step.save).find(([, at]) => at === path)?.[0];
  const name = existing ?? uniqueName(camel(key.toLowerCase().includes(resource.toLowerCase()) ? key : `${resource} ${key}`), scope.variables);
  scope.variables.add(name);
  step.save[name] = path;
  if (typeof value === 'number') step.numeric = [...new Set([...(step.numeric ?? []), name])];
  scope.bindings.set(recorded, variable(name));
  return name;
}

/** Skips requests whose own data would be read as placeholders. */
export const isPlannable = ({ sample }: Located): boolean =>
  !isTemplated(sample.requestBody?.value ?? null) && !isTemplated(sample.url.href);

/** Does this response field name the resource a small number belongs to? */
function names({ key, path }: Leaf, wanted: string, resource: string): boolean {
  const own = pointsAt(key);
  if (own) return own === wanted;
  const parent = path.split('.').slice(-2, -1)[0]?.replace(/\[\d+\]/g, '');
  return resource.toLowerCase() === wanted || (parent !== undefined && pointsAt(parent) === wanted);
}

/**
 * Where a recorded value sits in a response, preferring keys that name records.
 * `of` says what the value identifies and which resource answered.
 */
export function locate(body: Json | undefined, value: string, of?: { wanted: string; resource: string }): Leaf | undefined {
  const related = (leaf: Leaf) => !of || !isSmallNumber(value) || (/(id|key|code|uuid)$/i.test(leaf.key) && names(leaf, of.wanted.toLowerCase(), of.resource));
  const matches = leaves(body).filter((leaf) => leaf.value !== null && typeof leaf.value !== 'boolean' && String(leaf.value) === value && related(leaf));
  return matches.find(({ key }) => /(id|uuid|slug|user_?name|handle|key|code)$/i.test(key)) ?? matches[0];
}
