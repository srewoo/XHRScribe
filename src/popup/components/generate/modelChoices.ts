import type { ModelListState } from '@/components/useModelLists';
import { listProblem, ModelInfo } from '@/services/llm/models';
import { Connection, labelOf, PROVIDERS } from '@/services/llm/providers';
import { AIModel, AIProvider, Settings } from '@/types';
import { commonModels, isListed } from '../modelOptions';

export interface ModelChoice extends ModelInfo { provider: AIProvider; group: string }
export type ListOf = (provider: AIProvider) => ModelListState | undefined;

/** The models of every provider that is set up. Ollama counts once it answers. */
export function modelChoices(current: { provider: AIProvider; model: AIModel }, settings: Settings | undefined, listOf: ListOf): ModelChoice[] {
  return PROVIDERS.flatMap((provider) => {
    const list = listOf(provider);
    if (!list) return [];
    const models = list.status === 'ready' ? list.models : commonModels(provider);
    const chosen = provider === current.provider && current.model && !models.some(({ id }) => id === current.model);
    // The saved model stays on offer: a list can be incomplete, or not have arrived yet.
    const kept = chosen && (provider !== 'local' || !isListed(provider, current.model, models)) ? [{ id: current.model, label: current.model }] : [];
    return [...kept, ...models].map((model) => ({ ...model, provider, group: labelOf(provider, settings) }));
  });
}

/** The choice the form stands for. Ollama names may leave out the tag. */
export const chosenOf = (choices: ModelChoice[], { provider, model }: { provider: AIProvider; model: AIModel }): ModelChoice | null =>
  choices.find((choice) => choice.provider === provider && choice.id === model)
  ?? choices.find((choice) => choice.provider === provider && isListed(provider, model, [choice])) ?? null;

/** What the person should know about the list, if anything. */
export function choicesNote(connections: Connection[], listOf: ListOf, current: AIProvider, count: number): string | undefined {
  const lists = connections.map((connection) => ({ connection, status: listOf(connection.provider)?.status }));
  // Not having Ollama is no problem unless it is the one to use.
  const failed = lists.find(({ connection, status }) => status !== 'loading' && status !== 'ready' && status !== undefined && (connection.provider !== 'local' || current === 'local'));
  if (failed?.status && failed.status !== 'loading' && failed.status !== 'ready') return listProblem(failed.status, failed.connection);
  if (lists.some(({ connection, status }) => status === 'loading' && connection.provider !== 'local')) return 'Loading models…';
  return count === 0 ? 'Set up a provider in Settings to choose a model' : undefined;
}
