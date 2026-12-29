import { UNTRUSTED_DATA_INSTRUCTION, wrapUntrusted } from '@/services/llm/promptSafety';
import { isSecretKey, redact, redactRequest } from './redact';
import { EndpointContract, JsonSchema, SpecCase } from './types';

const MAX_BODY_CHARS = 2000;

export const SYSTEM_PROMPT = `You are a senior API tester. Tests for the recorded behaviour of an endpoint already exist. Suggest what they miss.

${UNTRUSTED_DATA_INSTRUCTION}

Answer with one JSON object and nothing else:
{
  "cases": [{
    "title": "rejects a negative price",
    "category": "validation" | "edge" | "security",
    "changes": [{ "in": "body" | "query", "action": "set" | "remove", "path": "price", "value": -1 }],
    "status": "4xx"
  }],
  "rules": [{ "path": "items[].price", "minimum": 0 }]
}

Cases:
- Each case is the recorded request with the listed changes. Use only field names from the recorded request, or optional ones its API would clearly accept.
- "status" is what a correct API would answer: "4xx" for input that breaks a rule, "2xx" for unusual but valid input.
- Pick cases from what the fields mean: a negative price, an end date before the start date, an unknown role. Skip anything already tested.
- Titles start with a verb, state the expected behaviour and stay under 80 characters.

Rules are facts about the successful response that hold for every record, not just this one. Use "minimum": 0 for counts and amounts, "minLength": 1 for text that can't be empty, "format": "email" for addresses. Write list items as "items[].name". Leave out anything you are not sure of.`;

const clip = (value: unknown): string => {
  const text = JSON.stringify(value);
  return text.length > MAX_BODY_CHARS ? `${text.slice(0, MAX_BODY_CHARS)}… (cut)` : text;
};

export interface PromptInput {
  contract: EndpointContract;
  schema?: JsonSchema;
  existing: SpecCase[];
  maxCases: number;
  wanted: string[];
  instructions?: string;
}

export function endpointPrompt({ contract, schema, existing, maxCases, wanted, instructions }: PromptInput): string {
  const sample = contract.samples.find(({ status }) => status < 300) ?? contract.samples[0];
  const query = Object.fromEntries([...sample.url.searchParams].map(([key, value]) => [key, isSecretKey(key) ? '<hidden>' : value]));
  const facts = [
    `Endpoint: ${contract.label}`,
    `Statuses recorded: ${[...new Set(contract.samples.map(({ status }) => status))].join(', ')}`,
    ...(Object.keys(query).length > 0 ? [`Query: ${clip(query)}`] : []),
    ...(sample.requestBody ? [`Request body (${sample.requestBody.kind}): ${clip(redactRequest(sample.requestBody.value))}`] : []),
    ...(schema ? [`Response structure: ${clip(schema)}`] : []),
    ...(sample.responseIsJson && sample.responseBody !== undefined ? [`Response example: ${clip(redact(sample.responseBody))}`] : []),
  ];
  return [
    wrapUntrusted(facts.join('\n')),
    `Already tested:\n${existing.map(({ title }) => `- ${title}`).join('\n') || '- nothing'}`,
    ...(instructions ? [`The tester also asked for: ${instructions}`] : []),
    `Suggest up to ${maxCases} cases of these kinds: ${wanted.join(', ')}. An empty list is fine when nothing useful is left.`,
  ].join('\n\n');
}

const SCALAR = { type: ['string', 'number', 'boolean', 'null'] };

/** The same answer as a JSON Schema, for models that can be held to one. */
export const ANSWER_SCHEMA = {
  type: 'object',
  required: ['cases', 'rules'],
  properties: {
    cases: {
      type: 'array',
      maxItems: 10,
      items: {
        type: 'object',
        required: ['title', 'category', 'changes', 'status'],
        properties: {
          title: { type: 'string' },
          category: { type: 'string', enum: ['validation', 'edge', 'security'] },
          changes: {
            type: 'array',
            minItems: 1,
            maxItems: 3,
            items: {
              type: 'object',
              required: ['in', 'action', 'path'],
              properties: { in: { type: 'string', enum: ['body', 'query'] }, action: { type: 'string', enum: ['set', 'remove'] }, path: { type: 'string' }, value: SCALAR },
            },
          },
          status: { type: 'string', enum: ['2xx', '4xx'] },
        },
      },
    },
    rules: {
      type: 'array',
      maxItems: 10,
      items: {
        type: 'object',
        required: ['path'],
        properties: { path: { type: 'string' }, minimum: { type: 'number' }, minLength: { type: 'integer' }, format: { type: 'string', enum: ['email'] } },
      },
    },
  },
};
