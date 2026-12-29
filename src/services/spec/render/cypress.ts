import { EnvVar, SpecSuite } from '../types';
import { credentialFrom, headerKey, headerValue, invalidValue, loginCall, loginVariables, missingLogin } from './jsHarness';
import { js, quote } from './jsSyntax';

/** Cypress 16 only reads the environment while tests run, so settings load in a hook. */
export function cypressSettings(env: EnvVar[], flags: string[]): string {
  const names = [...env.map(({ name }) => name), ...flags];
  return `// Set these as CYPRESS_<NAME> environment variables, or under "env" in cypress.config.js.
${names.map((name) => `let ${name};`).join('\n')}
before(() => {
  const names = ${js(names, 2)};
  const settings = cy.env ? cy.env(names, { log: false }) : cy.wrap(Cypress.env(), { log: false });
  settings.then((values) => {
${env.map(({ name, defaultValue }) => `    ${name} = values.${name}${defaultValue === undefined ? '' : ` || ${quote(defaultValue)}`};`).join('\n')}
${flags.map((name) => `    ${name} = String(values.${name}) === '1';`).join('\n')}
  });
});`;
}

export const cypressWhen = `// Skips a test when something it needs is not set.
const when = (ready) => (title, run) => it(title, function runWhenReady() {
  if (!ready()) this.skip();
  run();
});`;

export function cypressAuth({ auth }: SpecSuite): string {
  const none = 'cy.wrap({}, { log: false })';
  if (auth.kind === 'none') return `const credentialsFor = () => ${none};`;
  const names = loginVariables(auth);
  const guard = names.length > 0 ? `if (!(${names.join(' && ')})) throw new Error(${quote(missingLogin(auth))});\n  ` : '';
  const signIn = auth.login
    ? `  ${guard}return ${loginCall(auth)}.then((res) => {
    expectStatus(res, '2xx');
    credential = ${credentialFrom(auth, 'res')};
    return { ${headerKey(auth)}: ${headerValue(auth)} };
  });`
    : `  throw new Error(${quote(missingLogin(auth))});`;
  return `let credential;
function credentialsFor(auth) {
  if (auth === 'none') return ${none};
  if (auth === 'invalid') return cy.wrap({ ${headerKey(auth)}: ${js(invalidValue(auth))} }, { log: false });
  credential = credential || ${auth.env};
  if (credential) return cy.wrap({ ${headerKey(auth)}: ${headerValue(auth)} }, { log: false });
${signIn}
}`;
}
