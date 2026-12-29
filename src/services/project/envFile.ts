import type { EnvVar } from '@/services/spec/types';

const FLAGS = [
  ['RUN_EXPLORATORY', 'Set to 1 to also run tests for behaviour the recording did not show'],
  ['RUN_DESTRUCTIVE', 'Set to 1 to also run tests that change records they did not create'],
] as const;

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** The variables the tests read. Secrets are listed without a value. */
export function envFile(env: readonly EnvVar[], prefix = ''): string {
  const lines = env.flatMap(({ name, description, defaultValue }) => [`# ${oneLine(description)}`, `${prefix}${name}=${defaultValue === undefined ? '' : oneLine(defaultValue)}`, '']);
  return `${[...lines, ...FLAGS.flatMap(([name, description]) => [`# ${description}`, `${prefix}${name}=`, ''])].join('\n').trimEnd()}\n`;
}
