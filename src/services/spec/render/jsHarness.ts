import { FORMAT_PATTERNS } from '../jsonSchema';
import { AuthPlan, SpecSuite } from '../types';
import { access, js } from './jsSyntax';

/**
 * Helpers placed in every JavaScript file. A comment holding "any" marks where
 * TypeScript output needs an annotation; `await` and `async` are dropped for k6.
 */
export const CHECKS = `// Fails with the response body in the message, which is usually where the reason is.
function expectStatus(res/*any*/, expected/*any*/) {
  const rules = [expected].flat();
  if (rules.some((rule) => rule === res.status || rule === \`\${String(res.status)[0]}xx\`)) return;
  throw new Error(\`\${res.request} returned \${res.status}, expected \${rules.join(' or ')}: \${String(JSON.stringify(res.body)).slice(0, 500)}\`);
}

function expectSchema(res/*any*/, schema/*any*/) {
  const errors = schemaErrors(res.body, schema);
  if (errors.length > 0) throw new Error(\`\${res.request} does not match its schema:\\n  \${errors.slice(0, 10).join('\\n  ')}\`);
}

function schemaErrors(value/*any*/, schema/*any*/, at = 'body')/*any[]*/ {
  if (value === undefined) return [\`\${at} is missing\`];
  const types = [schema.type || []].flat();
  const type = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
  if (types.length > 0 && !types.includes(type)) return [\`\${at} should be \${types.join(' or ')} but is \${type}\`];
  if (type === 'array') return value.flatMap((item/*any*/, i/*any*/) => schemaErrors(item, schema.items || {}, \`\${at}[\${i}]\`));
  if (type === 'object') {
    const missing = (schema.required || []).filter((key/*any*/) => !(key in value)).map((key/*any*/) => \`\${at}.\${key} is missing\`);
    const nested = Object.keys(value).flatMap((key) => schemaErrors(value[key], schema.properties?.[key] || schema.additionalProperties || {}, \`\${at}.\${key}\`));
    return [...missing, ...nested];
  }
  if (value < schema.minimum) return [\`\${at} should be at least \${schema.minimum}\`];
  if (type === 'string' && value.length < schema.minLength) return [\`\${at} should not be empty\`];
  if (type === 'string' && schema.format && !FORMATS[schema.format].test(value)) return [\`\${at} should be a \${schema.format}\`];
  return [];
}`;

export const FAST = `function expectFast(res/*any*/, maxMs/*any*/) {
  if (res.ms > maxMs) throw new Error(\`\${res.request} took \${res.ms} ms, over the \${maxMs} ms budget\`);
}`;

export const formats = (): string =>
  `const FORMATS/*any*/ = {\n${Object.entries(FORMAT_PATTERNS).map(([name, pattern]) => `  ${js({ [name]: 0 }).slice(2, -4)} ${String(pattern)},`).join('\n')}\n};`;

export const REQUEST_HELPERS = `const uniqueId = () => \`\${Date.now().toString(36)}\${Math.random().toString(36).slice(2, 7)}\`;

const encode = (fields/*any*/) => Object.keys(fields).flatMap((key) => [].concat(fields[key]).map((value) => \`\${encodeURIComponent(key)}=\${encodeURIComponent(value)}\`)).join('&');

function parse(text/*any*/) {
  if (text === '' || text === null || text === undefined) return undefined;
  try { return JSON.parse(text); } catch { return text; }
}

// Turns the options of api() into a URL, headers and a body.
function prepare(url/*any*/, { query = {}, headers = {}, json, form, text }/*any*/, credentials/*any*/) {
  const search = encode(query);
  const type = json !== undefined ? 'application/json' : form !== undefined ? 'application/x-www-form-urlencoded' : undefined;
  return {
    url: search ? \`\${url}?\${search}\` : url,
    headers: { accept: 'application/json, text/plain, */*', ...(type ? { 'content-type': type } : {}), ...headers, ...credentials },
    body: json !== undefined ? JSON.stringify(json) : form !== undefined ? encode(form) : text,
  };
}`;

export const CLEANUP = `// Runs after each test, pass or fail, so nothing a test creates is left behind.
const cleanups/*any[]*/ = [];
const onCleanup = (task/*any*/) => cleanups.push(task);
async function runCleanups() {
  for (const task of cleanups.splice(0).reverse()) {
    try { await task(); } catch (error/*any*/) { console.warn(\`Cleanup failed: \${error.message}\`); }
  }
}`;

/** Tells someone whose settings are missing exactly what to set. */
export const missingLogin = (auth: AuthPlan): string => {
  const names = loginVariables(auth);
  return `Set ${names.length > 0 ? `${names.join(' and ')}, or ` : ''}${auth.env} to run tests that need credentials`;
};

export const headerKey = ({ headerName }: AuthPlan): string => js({ [headerName]: 0 }).slice(2, -5);
export const headerValue = ({ prefix }: AuthPlan): string => (prefix ? `\`${prefix}\${credential}\`` : 'credential');
export const invalidValue = ({ kind, prefix }: AuthPlan): string => `${kind === 'cookie' ? 'session=' : prefix}invalid`;

export const loginCall = ({ login }: AuthPlan): string =>
  login ? `api(${js(login.method)}, ${js(`{{env:${login.base}}}${login.path}`)}, { auth: 'none', ${login.body.kind}: ${js(login.body.value, 2)} })` : '';

/** What the sign-in response gives us: a token from the body, or cookies. */
export function credentialFrom(auth: AuthPlan, response: string): string {
  if (auth.kind !== 'cookie') return access(`${response}.body`, auth.login!.tokenPath!);
  return `[${response}.headers['set-cookie'] || []].flat().flatMap((line/*any*/) => line.split(/,(?=[^;,]+=)/)).map((line/*any*/) => line.split(';')[0].trim()).join('; ')`;
}

export function loginVariables({ login }: AuthPlan): string[] {
  return [...new Set(JSON.stringify(login?.body ?? '').match(/\{\{env:(\w+)\}\}/g)?.map((name) => name.slice(6, -2)) ?? [])];
}

/** Signs in once, on first use, and shares the result. */
export function authHelpers({ auth }: SpecSuite): string {
  if (auth.kind === 'none') return "const credentialsFor = async (_auth/*any*/) => ({});";
  const names = loginVariables(auth);
  const signIn = auth.login ? `
  if (!credential) {
    ${names.length > 0 ? `if (!(${names.join(' && ')})) throw new Error(${js(missingLogin(auth))});\n    ` : ''}const res/*any*/ = await ${loginCall(auth)};
    expectStatus(res, '2xx');
    credential = ${credentialFrom(auth, 'res')};
    if (!credential) throw new Error('The sign-in response held no ${auth.kind === 'cookie' ? 'cookie' : 'token'}');
  }` : `
  if (!credential) throw new Error(${js(missingLogin(auth))});`;
  return `let credential/*any*/ = ${auth.env};
async function credentialsFor(auth/*any*/)/*Promise*/ {
  if (auth === 'none') return {};
  if (auth === 'invalid') return { ${headerKey(auth)}: ${js(invalidValue(auth))} };${signIn}
  return { ${headerKey(auth)}: ${headerValue(auth)} };
}`;
}
