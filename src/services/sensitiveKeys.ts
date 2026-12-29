/** Splits `userAuthToken`, `user_auth-token` and `X-Auth-Token` into the same words. */
const wordsOf = (key: string): string[] =>
  key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

const SECRET_WORDS = new Set([
  'password', 'passwd', 'pwd', 'pass', 'passphrase', 'passcode', 'pin', 'secret', 'secrets', 'token', 'tokens', 'jwt', 'apikey', 'authorization',
  'credential', 'credentials', 'cvv', 'cvc', 'ssn', 'otp', 'cookie', 'accesstoken', 'authtoken', 'refreshtoken', 'idtoken', 'sessiontoken', 'clientsecret', 'cardnumber',
]);
const SECRET_PAIRS = ['api key', 'private key', 'encryption key', 'signing key', 'credit card', 'card number', 'social security', 'session id', 'session key'];
/** `token_type`, `password_updated_at` and `max_tokens_count` describe a secret; they aren't one. */
const DESCRIBES = new Set(['type', 'count', 'at', 'in', 'on', 'expiry', 'expires', 'expiration', 'ttl', 'limit', 'name', 'url', 'uri', 'hint', 'required', 'enabled', 'status', 'length', 'policy', 'usage', 'provider']);
/** Secrets that may be stored as numbers. Counts such as `tokens: 512` are left alone. */
const NUMERIC_WORDS = new Set(['password', 'pwd', 'pin', 'passcode', 'cvv', 'cvc', 'ssn', 'otp', 'cardnumber']);

export function isSensitiveKey(key: string): boolean {
  const words = wordsOf(key);
  if (words.length === 0 || (words.length > 1 && DESCRIBES.has(words[words.length - 1]))) return false;
  const text = ` ${words.join(' ')} `;
  return words.some((word) => SECRET_WORDS.has(word)) || words[words.length - 1] === 'auth' || SECRET_PAIRS.some((pair) => text.includes(` ${pair} `));
}

export const holdsNumericSecret = (key: string): boolean => {
  const words = wordsOf(key);
  return words.some((word) => NUMERIC_WORDS.has(word)) || words.join(' ').includes('card number');
};
