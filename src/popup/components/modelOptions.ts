import { AIModel, AIProvider } from '@/types';
import { ModelInfo } from '@/services/llm/models';

/** Offered while a provider's own list is loading or can't be read. */
const COMMON_MODELS: Record<AIProvider, ModelInfo[]> = {
  openai: [
    { id: 'gpt-4.1', label: 'GPT-4.1' },
    { id: 'gpt-4.1-mini', label: 'GPT-4.1 Mini' },
    { id: 'gpt-4o', label: 'GPT-4o' },
    { id: 'gpt-4o-mini', label: 'GPT-4o Mini' },
  ],
  anthropic: [
    { id: 'claude-opus-4-8', label: 'Claude Opus 4.8' },
    { id: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6' },
    { id: 'claude-haiku-4-5-20251001', label: 'Claude Haiku 4.5' },
  ],
  gemini: [
    { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
    { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
    { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash' },
  ],
  custom: [],
  local: [],
};

const SUGGESTED: Record<AIProvider, AIModel> = {
  openai: 'gpt-4.1-mini',
  anthropic: 'claude-sonnet-4-6',
  gemini: 'gemini-2.5-flash',
  custom: '',
  local: '',
};

export const commonModels = (provider: AIProvider): ModelInfo[] => COMMON_MODELS[provider];

/** The model to start with after switching provider. Empty when only its list can tell. */
export function suggestedModel(provider: AIProvider, models: ModelInfo[] = []): AIModel {
  const usual = SUGGESTED[provider];
  return models.length === 0 || models.some(({ id }) => id === usual) ? usual : models[0].id;
}

/** Ollama also accepts a name without its tag, as in `qwen2.5-coder` for `qwen2.5-coder:7b`. */
export const isListed = (provider: AIProvider, model: AIModel, models: ModelInfo[]): boolean =>
  models.some(({ id }) => id === model || (provider === 'local' && id.split(':')[0] === model));
