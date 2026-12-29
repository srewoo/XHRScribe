import { credentialBody } from './authPlan';
import { parseAnswer } from './enrichAnswer';
import type { Ask } from './enrich';
import { finishSuite, Plan } from './planner';
import { valueAt } from './placeholders';
import { AuthPlan, EnvVar, Json, LoginPlan, Step } from './types';

const SYSTEM_PROMPT = `You read a tester's notes on how an API signs users in and turn them into settings for a test suite.
Answer with one JSON object and nothing else. Include only what the notes state; answer {} when they add nothing to the current settings.
{
  "headerName": "authorization",
  "prefix": "Bearer ",
  "login": { "method": "POST", "path": "/oauth/token", "bodyKind": "json" | "form", "body": { "email": "...", "password": "..." }, "tokenPath": "data.access_token" }
}`;

const SCHEMA = {
  type: 'object',
  properties: {
    headerName: { type: 'string' },
    prefix: { type: 'string' },
    login: {
      type: 'object',
      required: ['method', 'path', 'body', 'tokenPath'],
      properties: { method: { type: 'string', enum: ['POST', 'GET', 'PUT'] }, path: { type: 'string' }, bodyKind: { type: 'string', enum: ['json', 'form'] }, body: { type: 'object' }, tokenPath: { type: 'string' } },
    },
  },
};

const HEADER_NAME = /^[A-Za-z0-9-]{2,60}$/;
const TOKEN_PATH = /^[\w$-]+(\.[\w$-]+|\[\d+\])*$/;

type Fields = Record<string, unknown>;
const isObject = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);

function readLogin(value: unknown, base: string): { login: LoginPlan; env: EnvVar[] } | undefined {
  if (!isObject(value) || !isObject(value.body) || Object.keys(value.body).length === 0) return undefined;
  const { method, path, tokenPath, bodyKind } = value;
  if (typeof path !== 'string' || !/^\/[^\s]*$/.test(path) || typeof tokenPath !== 'string' || !TOKEN_PATH.test(tokenPath)) return undefined;
  const { body, env } = credentialBody({ kind: bodyKind === 'form' ? 'form' : 'json', value: value.body as Json });
  return { login: { base, method: typeof method === 'string' && /^(POST|GET|PUT)$/.test(method) ? method : 'POST', path, body, tokenPath }, env };
}

const allSteps = (plan: Plan): Step[] => plan.suite.cases.flatMap(({ steps }) => steps.flatMap((step) => (step.undo ? [step, step.undo] : [step])));

/** Moves a header the notes name from the recorded steps into the shared sign-in. */
function claimHeader(plan: Plan, headerName: string): void {
  for (const step of allSteps(plan)) {
    if (!(headerName in step.headers)) continue;
    delete step.headers[headerName];
    if (step.auth === 'none') step.auth = 'session';
  }
}

/** Applies what the notes add. Returns false when they change nothing. */
export function applyAuthAnswer(plan: Plan, answer: Fields): boolean {
  const { suite } = plan;
  const current = suite.auth;
  const headerName = typeof answer.headerName === 'string' && HEADER_NAME.test(answer.headerName) ? answer.headerName.toLowerCase() : undefined;
  const prefix = typeof answer.prefix === 'string' && answer.prefix.length <= 20 ? answer.prefix.replace(/\s*$/, (space) => (answer.prefix ? space || ' ' : '')) : undefined;
  const read = readLogin(answer.login, current.login?.base ?? Object.keys(suite.bases)[0]);
  if (!headerName && prefix === undefined && !read) return false;
  // A sign-in that worked while recording beats one described in prose.
  const recorded = current.login?.tokenPath
    && plan.contracts.some((contract) => contract.samples.some(({ responseBody }) => valueAt(responseBody, current.login!.tokenPath!) !== undefined));
  const login = recorded ? undefined : read;
  if (current.kind === 'cookie' && !headerName && !login) return false;

  const name = headerName ?? (current.kind === 'header' ? current.headerName : 'authorization');
  const next: AuthPlan = {
    kind: 'header',
    headerName: name,
    prefix: prefix ?? (current.kind === 'header' ? current.prefix : name === 'authorization' ? 'Bearer ' : ''),
    env: current.kind === 'header' ? current.env : 'AUTH_TOKEN',
    ...(login ? { login: login.login } : current.login ? { login: current.login } : {}),
  };
  if (JSON.stringify(next) === JSON.stringify(current)) return false;
  claimHeader(plan, name);
  suite.auth = next;
  const env = new Map(suite.env.map((variable) => [variable.name, variable]));
  for (const variable of [...(login?.env ?? []), { name: next.env, description: next.login ? 'Use this token instead of signing in' : `Value for the ${name} header`, secret: true }]) {
    if (!env.has(variable.name)) env.set(variable.name, variable);
  }
  finishSuite(suite, [...env.values()]);
  return true;
}

/** Reads the user's own notes on signing in. They wrote them, so they are instructions, not traffic. */
export async function applyAuthGuide(plan: Plan, guide: string, ask: Ask): Promise<boolean> {
  const { login, ...auth } = plan.suite.auth;
  const user = `Current settings: ${JSON.stringify({ ...auth, login: login && { method: login.method, path: login.path, tokenPath: login.tokenPath } })}\n\nNotes:\n${guide}`;
  const answer = await ask({ system: SYSTEM_PROMPT, user, schema: SCHEMA });
  return applyAuthAnswer(plan, parseAnswer(answer.text));
}
