import { AIModel, AIProvider } from '@/types';

export interface ModelOption {
  provider: AIProvider;
  value: AIModel;
  label: string;
}

/**
 * Canonical list of selectable AI models, grouped by provider. Single source of
 * truth for the popup and options UIs — keep model IDs in sync with the type
 * union in `@/types` and each provider's pricing/limits tables.
 */
export const MODEL_OPTIONS: ModelOption[] = [
  // OpenAI Models
  { provider: 'openai', value: 'gpt-4o', label: 'GPT-4o (Most Capable)' },
  { provider: 'openai', value: 'gpt-4o-mini', label: 'GPT-4o Mini (Fast)' },
  { provider: 'openai', value: 'gpt-4.1', label: 'GPT-4.1 (1M context)' },
  { provider: 'openai', value: 'gpt-4.1-mini', label: 'GPT-4.1 Mini (Cheapest)' },

  // Anthropic Claude Models
  { provider: 'anthropic', value: 'claude-opus-4-8', label: 'Claude Opus 4.8 (Most Capable)' },
  { provider: 'anthropic', value: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6 (Balanced)' },
  { provider: 'anthropic', value: 'claude-haiku-4-5-20251001', label: 'Claude Haiku 4.5 (Fast & Cheap)' },

  // Google Gemini Models
  { provider: 'gemini', value: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (Latest)' },
  { provider: 'gemini', value: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
  { provider: 'gemini', value: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash (Cheapest)' },

  // Local Models
  { provider: 'local', value: 'qwen2.5-coder', label: 'Qwen 2.5 Coder' },
  { provider: 'local', value: 'llama-3.2', label: 'Llama 3.2' },
  { provider: 'local', value: 'deepseek-coder', label: 'DeepSeek Coder' },
];

export const PROVIDER_LABELS: Record<AIProvider, string> = {
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  gemini: 'Google Gemini',
  local: 'Local (Ollama)',
};

export const PROVIDERS = Object.keys(PROVIDER_LABELS) as AIProvider[];

export const modelsFor = (provider: AIProvider): ModelOption[] =>
  MODEL_OPTIONS.filter((option) => option.provider === provider);

export const providerOf = (model: AIModel): AIProvider =>
  MODEL_OPTIONS.find((option) => option.value === model)?.provider ?? 'openai';
