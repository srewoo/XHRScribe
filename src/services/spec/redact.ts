import { isMasked } from './httpBody';
import { credentialBody, isPasswordKey } from './authPlan';
import { isCredentialHeader } from './contracts';
import { envValue, mapLeaves } from './placeholders';
import { Json } from './types';

const SECRET_KEY = /(^|_|-)(token|secret|jwt|signature|otp|cvv|ssn)$|token$|secret$|api[_-]?key$|private[_-]?key/i;
const TOKEN_VALUE = /^(eyJ[\w-]+\.[\w-]+\.|sk-|ghp_|xox[baprs]-|AKIA|Bearer )/;
export const HIDDEN = '<hidden>';

export const isSecretKey = (key: string): boolean => isPasswordKey(key) || SECRET_KEY.test(key);

/** An example fit to share: credentials and tokens hidden, everything else as recorded. */
export function redact(value: Json): Json {
  return mapLeaves(value, (leaf, key) =>
    (typeof leaf === 'string' && (isSecretKey(key) || TOKEN_VALUE.test(leaf) || isMasked(leaf)) ? HIDDEN : leaf));
}

/** The same for a request body, where the sign-in name is a credential too. */
export function redactRequest(value: Json): Json {
  const { body } = credentialBody({ kind: 'json', value });
  const signsIn = JSON.stringify(body.value).includes(envValue('TEST_PASSWORD'));
  return redact(signsIn ? mapLeaves(body.value, (leaf) => (typeof leaf === 'string' && leaf.startsWith('{{env:') ? HIDDEN : leaf)) : value);
}

export const redactHeader = (name: string, value: string): string => (isCredentialHeader(name) || isMasked(value) ? HIDDEN : value);
