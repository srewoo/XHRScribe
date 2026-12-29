import type { ModelListState } from '@/components/useModelLists';
import { connectionFor } from '@/services/llm/providers';
import { AIProvider, Settings } from '@/types';
import { choicesNote, chosenOf, modelChoices } from '../modelChoices';

const ready = (...ids: string[]): ModelListState => ({ status: 'ready', models: ids.map((id) => ({ id, label: id })) });
const from = (lists: Partial<Record<AIProvider, ModelListState>>) => (provider: AIProvider) => lists[provider];
const settings = { apiKeys: { openai: 'k' }, customProvider: { name: 'Groq', baseUrl: 'https://a.example/v1' } } as Settings;
const names = (choices: ReturnType<typeof modelChoices>) => choices.map(({ group, id }) => `${group}/${id}`);

describe('modelChoices', () => {
  it('offers only providers that are set up, each under its name', () => {
    const listOf = from({ openai: ready('gpt-a'), custom: ready('llama') });
    expect(names(modelChoices({ provider: 'openai', model: 'gpt-a' }, settings, listOf))).toEqual(['OpenAI/gpt-a', 'Groq/llama']);
  });

  it('keeps the saved model on offer when the list lacks it', () => {
    const choices = modelChoices({ provider: 'openai', model: 'gpt-mine' }, settings, from({ openai: ready('gpt-a') }));
    expect(names(choices)).toEqual(['OpenAI/gpt-mine', 'OpenAI/gpt-a']);
  });

  it('tells the same model from two providers apart', () => {
    const choices = modelChoices({ provider: 'custom', model: 'gpt-a' }, settings, from({ openai: ready('gpt-a'), custom: ready('gpt-a') }));
    expect(chosenOf(choices, { provider: 'custom', model: 'gpt-a' })?.group).toBe('Groq');
  });

  it('falls back to common models when a list cannot be read', () => {
    const choices = modelChoices({ provider: 'openai', model: 'gpt-4.1-mini' }, settings, from({ openai: { status: 'unreachable', models: [] } }));
    expect(choices.length).toBeGreaterThan(1);
    expect(chosenOf(choices, { provider: 'openai', model: 'gpt-4.1-mini' })).not.toBeNull();
  });

  it('matches an Ollama name saved without its tag', () => {
    const current = { provider: 'local', model: 'qwen2.5-coder' } as const;
    const choices = modelChoices(current, settings, from({ local: ready('qwen2.5-coder:7b') }));
    expect(choices).toHaveLength(1);
    expect(chosenOf(choices, current)?.id).toBe('qwen2.5-coder:7b');
  });
});

describe('choicesNote', () => {
  const openai = connectionFor('openai', settings)!;
  const local = connectionFor('local')!;
  const down: ModelListState = { status: 'unreachable', models: [] };

  it('mentions Ollama only when it is the one to use', () => {
    const listOf = from({ openai: ready('gpt-a'), local: down });
    expect(choicesNote([openai, local], listOf, 'openai', 1)).toBeUndefined();
    expect(choicesNote([openai, local], listOf, 'local', 1)).toMatch(/Ollama is not running/);
  });

  it('says why a list is missing, and what to do with no provider', () => {
    expect(choicesNote([openai], from({ openai: { status: 'rejected', models: [] } }), 'openai', 4)).toMatch(/OpenAI refused/);
    expect(choicesNote([local], from({ local: down }), 'openai', 0)).toMatch(/Set up a provider/);
  });
});
