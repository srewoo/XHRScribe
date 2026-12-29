import { isMasked } from './httpBody';
import { envValue, leaves, mapLeaves } from './placeholders';
import { AuthPlan, EndpointContract, EnvVar, Json, LoginPlan, RequestBody, Sample } from './types';
import { isCredentialHeader } from './contracts';

const PASSWORD_KEY = /pass(word|wd|phrase|code)?$|^pwd$|client_?secret|^pin$/i;
const IDENTITY_KEY = /e-?mail|user(name)?|login|account|client_?id|phone/i;
const TOKEN_KEYS = [/^access_?token$/i, /^(id|auth|session|bearer)_?token$/i, /^token$/i, /^jwt$/i];

export const isPasswordKey = (key: string): boolean => PASSWORD_KEY.test(key);

interface Located { contract: EndpointContract; sample: Sample }

const inOrder = (contracts: EndpointContract[]): Located[] =>
  contracts.flatMap((contract) => contract.samples.map((sample) => ({ contract, sample }))).sort((a, b) => a.sample.index - b.sample.index);

/** The token in a login response: the value later requests sent, or else the best-named key. */
function tokenPath(body: Json | undefined, sent: ReadonlySet<string>): string | undefined {
  const strings = leaves(body).filter(({ value }) => typeof value === 'string');
  const exact = strings.find(({ value }) => !isMasked(value) && sent.has(value as string));
  if (exact) return exact.path;
  for (const pattern of TOKEN_KEYS) {
    const named = strings.find(({ key }) => pattern.test(key));
    if (named) return named.path;
  }
  return undefined;
}

const hasPassword = (body: RequestBody | undefined): boolean =>
  body !== undefined && body.kind !== 'text' && leaves(body.value).some(({ key }) => isPasswordKey(key));

/** Swaps what the user typed for variables. Credentials never reach generated files. */
export function credentialBody(body: RequestBody): { body: RequestBody; env: EnvVar[] } {
  const env = new Map<string, EnvVar>();
  const value = mapLeaves(body.value, (leaf, key) => {
    if (isPasswordKey(key)) {
      env.set('TEST_PASSWORD', { name: 'TEST_PASSWORD', description: 'Password of the test account', secret: true });
      return envValue('TEST_PASSWORD');
    }
    if (typeof leaf === 'string' && IDENTITY_KEY.test(key)) {
      const name = /e-?mail/i.test(key) || leaf.includes('@') || leaf.includes('EMAIL') ? 'TEST_EMAIL' : 'TEST_USERNAME';
      env.set(name, { name, description: 'Sign-in name of the test account' });
      return envValue(name);
    }
    return leaf;
  });
  return { body: { ...body, value }, env: [...env.values()] };
}

export interface AuthResult {
  plan: AuthPlan;
  env: EnvVar[];
  /** The recorded sign-in, so its own test uses the same credentials. */
  login?: Located;
}

const NONE: AuthPlan = { kind: 'none', headerName: '', prefix: '', env: '' };

function schemeOf(value: string): string {
  const match = value.match(/^(Bearer|Token|JWT|Basic|ApiKey)\s+/i);
  if (match) return `${match[1]} `;
  // Recordings made before the scheme was kept only say that there was a value.
  return isMasked(value) ? 'Bearer ' : '';
}

export function buildAuthPlan(contracts: EndpointContract[]): AuthResult {
  const samples = inOrder(contracts);
  const used = samples.flatMap(({ sample }) => Object.entries(sample.requestHeaders).filter(([name, value]) => isCredentialHeader(name) && value && name !== 'cookie'));
  const [headerName, headerValue] = used.find(([name]) => name === 'authorization') ?? used[0] ?? [];
  const sent = new Set(used.map(([, value]) => value.replace(/^\S+\s+/, '')).concat(used.map(([, value]) => value)));
  const login = samples.find(({ contract, sample }) => contract.method === 'POST' && sample.status < 300 && hasPassword(sample.requestBody));

  const token = login ? tokenPath(login.sample.responseBody, sent) : undefined;
  const credentials = login ? credentialBody(login.sample.requestBody!) : undefined;
  const loginPlan = (path?: string): LoginPlan | undefined => login && {
    base: login.contract.base, method: 'POST', path: login.sample.url.pathname + login.sample.url.search, body: credentials!.body, ...(path ? { tokenPath: path } : {}),
  };

  if (headerName) {
    const isKey = headerName !== 'authorization' && /key/.test(headerName);
    const name = isKey ? 'API_KEY' : 'AUTH_TOKEN';
    const canSignIn = !isKey && token !== undefined;
    const description = canSignIn ? `Use this token instead of signing in` : `Value for the ${headerName} header`;
    return {
      plan: { kind: 'header', headerName, prefix: headerName === 'authorization' ? schemeOf(headerValue!) : '', env: name, ...(canSignIn ? { login: loginPlan(token) } : {}) },
      env: [...(login ? credentials!.env : []), { name, description, secret: true }],
      login,
    };
  }
  const sentCookie = samples.some(({ sample }) => sample.requestHeaders.cookie);
  if (sentCookie || (login && token === undefined)) {
    return {
      plan: { kind: 'cookie', headerName: 'cookie', prefix: '', env: 'AUTH_COOKIE', ...(login ? { login: loginPlan() } : {}) },
      env: [...(credentials?.env ?? []), { name: 'AUTH_COOKIE', description: login ? 'Use this cookie instead of signing in' : 'Session cookie, as name=value', secret: true }],
      login,
    };
  }
  return { plan: NONE, env: credentials?.env ?? [], login };
}
