import { Completion } from '@/services/llm/complete';
import { ANSWER_SCHEMA, SYSTEM_PROMPT, endpointPrompt } from './enrichPrompt';
import { Answer, FieldRule, readAnswer } from './enrichAnswer';
import { changesOwnData, vary } from './exploratory';
import { schemaErrors } from './jsonSchema';
import { Plan } from './planner';
import { newScope } from './steps';
import { EndpointContract, JsonSchema, PlanOptions, SpecCase } from './types';

const MODEL_CASES: Record<PlanOptions['coverage'], number> = { minimal: 2, standard: 4, exhaustive: 8 };

/** Asks the chosen model one question. */
export type Ask = (question: { system: string; user: string; schema: object }) => Promise<Completion>;

export interface Enrichment {
  /** Cases added across all endpoints. */
  added: number;
  asked: number;
  /** One line per endpoint whose question got no usable answer. */
  failures: Array<{ endpoint: string; reason: string }>;
  inputTokens: number;
  outputTokens: number;
}

interface EnrichInput {
  plan: Plan;
  options: PlanOptions;
  ask: Ask;
  concurrency: number;
  instructions?: string;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number, endpoint: string) => void;
}

/** Endpoints that can be probed without touching records the suite didn't make. */
function probeable({ contracts, dependencies }: Plan): EndpointContract[] {
  return contracts.filter((contract) => {
    const sample = contract.samples.find(({ status }) => status < 300);
    if (!sample || contract.method === 'DELETE') return false;
    if (changesOwnData(contract)) return true;
    const scope = newScope();
    return dependencies.ownsTarget({ contract, sample }, scope, dependencies.chain({ contract, sample }, scope));
  });
}

function wantedKinds(options: PlanOptions): string[] {
  return [
    ...(options.errors ? ['validation'] : []),
    ...(options.edge ? ['edge'] : []),
    ...(options.security ? ['security'] : []),
  ];
}

function nodeAt(schema: JsonSchema, path: string): JsonSchema | undefined {
  return path.split(/\.|(?=\[\])/).filter(Boolean).reduce<JsonSchema | undefined>(
    (node, key) => (key === '[]' ? node?.items : node?.properties?.[key]), schema);
}

/** Adds each rule every recorded response obeys. */
function tighten(schema: JsonSchema, rules: FieldRule[], contract: EndpointContract): { schema: JsonSchema; applied: FieldRule[] } {
  const samples = contract.samples.filter(({ status, responseIsJson }) => status < 300 && responseIsJson);
  let current = schema;
  const applied = rules.filter(({ path, ...rule }) => {
    const next = JSON.parse(JSON.stringify(current)) as JsonSchema;
    const node = nodeAt(next, path);
    const type = rule.minimum === undefined ? 'string' : 'number';
    if (!node || ![node.type].flat().includes(type) || (rule.format && node.format)) return false;
    Object.assign(node, rule);
    if (samples.some(({ responseBody }) => schemaErrors(responseBody, next).length > 0)) return false;
    current = next;
    return true;
  });
  return { schema: current, applied };
}

const ruleText = ({ path, minimum, minLength, format }: FieldRule): string =>
  `${path} ${format ? `is an ${format}` : minimum !== undefined ? `is at least ${minimum}` : minLength ? 'is not empty' : ''}`.trim();

/** One opt-in case that holds the recorded response to the stricter rules. */
function strictCase(plan: Plan, contract: EndpointContract, rules: FieldRule[], id: string): SpecCase | undefined {
  const sample = contract.samples.find(({ status }) => status < 300)!;
  const name = plan.schemaName(contract, sample.status);
  if (!name || !plan.suite.schemas[name]) return undefined;
  const { schema, applied } = tighten(plan.suite.schemas[name], rules, contract);
  if (applied.length === 0) return undefined;
  const title = `returns sensible values: ${applied.slice(0, 3).map(ruleText).join(', ')}${applied.length > 3 ? ' and more' : ''}`;
  const item = vary(contract, { title, category: 'contract', status: [sample.status], source: 'model' }, plan.dependencies, id);
  if (!item) return undefined;
  const strict = `${name}Strict`;
  let unique = strict;
  for (let n = 2; unique in plan.suite.schemas; n++) unique = `${strict}${n}`;
  plan.suite.schemas[unique] = schema;
  item.steps[item.steps.length - 1].expect.schema = unique;
  return item;
}

async function askOnce(input: EnrichInput, contract: EndpointContract, tally: Enrichment): Promise<Answer> {
  const { plan, options, ask, instructions } = input;
  const sample = contract.samples.find(({ status }) => status < 300)!;
  const schema = plan.suite.schemas[plan.schemaName(contract, sample.status) ?? ''];
  const existing = plan.suite.cases.filter(({ endpoint }) => endpoint === contract.label);
  const user = endpointPrompt({ contract, schema, existing, maxCases: MODEL_CASES[options.coverage], wanted: wantedKinds(options), instructions });
  let feedback = '';
  for (let attempt = 0; ; attempt++) {
    const answer = await ask({ system: SYSTEM_PROMPT, user: user + feedback, schema: ANSWER_SCHEMA });
    tally.inputTokens += answer.inputTokens;
    tally.outputTokens += answer.outputTokens;
    try {
      return readAnswer(answer.text, contract);
    } catch (error) {
      if (attempt > 0) throw new Error(`The model's answer was not usable: ${error instanceof Error ? error.message : error}`);
      feedback = `\n\nYour last answer could not be read (${error instanceof Error ? error.message : error}). Send only the JSON object.`;
    }
  }
}

function addCases(input: EnrichInput, contract: EndpointContract, answer: Answer, position: number): number {
  const { plan, options } = input;
  const taken = new Set(plan.suite.cases.filter(({ endpoint }) => endpoint === contract.label).map(({ title }) => title.toLowerCase()));
  const allowed = new Set(wantedKinds(options));
  const cases = answer.variations
    .filter(({ title, category }) => !taken.has(title.toLowerCase()) && allowed.has(category))
    .slice(0, MODEL_CASES[options.coverage])
    .flatMap((variation, i) => vary(contract, variation, plan.dependencies, `model-${position + 1}-${i + 1}`) ?? []);
  const strict = strictCase(plan, contract, answer.rules, `model-${position + 1}-rules`);
  if (strict) cases.push(strict);
  plan.suite.cases.push(...cases);
  return cases.length;
}

/**
 * Lets a model suggest cases the recording didn't show. The suite is complete
 * without them, so an endpoint whose question fails is reported and skipped.
 */
export async function enrichPlan(input: EnrichInput): Promise<Enrichment> {
  const { plan, options, concurrency, signal, onProgress } = input;
  const targets = wantedKinds(options).length > 0 ? probeable(plan) : [];
  const tally: Enrichment = { added: 0, asked: targets.length, failures: [], inputTokens: 0, outputTokens: 0 };
  const answers: Array<Answer | undefined> = [];
  let next = 0;
  let done = 0;
  const worker = async (): Promise<void> => {
    while (next < targets.length) {
      const position = next++;
      const contract = targets[position];
      try {
        answers[position] = await askOnce(input, contract, tally);
      } catch (error) {
        if (signal?.aborted) throw error;
        tally.failures.push({ endpoint: contract.label, reason: error instanceof Error ? error.message : String(error) });
      }
      onProgress?.(++done, targets.length, contract.label);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, worker));
  // Added in endpoint order, so the same answers always give the same file.
  targets.forEach((contract, i) => { if (answers[i]) tally.added += addCases(input, contract, answers[i]!, i); });
  return tally;
}
