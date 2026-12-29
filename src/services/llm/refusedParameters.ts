/** Settings a server can do without. Compatible servers and older models refuse some of them. */
const OPTIONAL = ['response_format', 'max_completion_tokens', 'max_tokens'] as const;
const MAX_REMEMBERED = 50;

const refused = new Map<string, Set<string>>();

export function withoutRefused(key: string, body: object): object {
  const names = refused.get(key);
  return names ? Object.fromEntries(Object.entries(body).filter(([name]) => !names.has(name))) : body;
}

/** Notes the setting an error complains about. True when the call is worth repeating without it. */
export function noteRefused(key: string, body: object, status: number | undefined, detail: string): boolean {
  if (status !== 400 && status !== 422) return false;
  const name = OPTIONAL.find((option) => option in body && detail.includes(option)) ?? ('response_format' in body && /json_(object|schema)|json mode/i.test(detail) ? 'response_format' : undefined);
  if (!name) return false;
  if (!refused.has(key) && refused.size >= MAX_REMEMBERED) refused.delete(refused.keys().next().value!);
  refused.set(key, new Set([...(refused.get(key) ?? []), name]));
  return true;
}
