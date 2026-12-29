import { AIModel } from '@/types';

/** List prices in USD per 1,000 tokens. */
const PRICES: Record<AIModel, { input: number; output: number }> = {
  'gpt-4o': { input: 0.0025, output: 0.01 },
  'gpt-4o-mini': { input: 0.00015, output: 0.0006 },
  'gpt-4.1': { input: 0.002, output: 0.008 },
  'gpt-4.1-mini': { input: 0.0004, output: 0.0016 },
  'claude-opus-4-8': { input: 0.005, output: 0.025 },
  'claude-sonnet-4-6': { input: 0.003, output: 0.015 },
  'claude-haiku-4-5-20251001': { input: 0.001, output: 0.005 },
  'gemini-2.5-flash': { input: 0.0003, output: 0.0025 },
  'gemini-2.5-pro': { input: 0.00125, output: 0.01 },
  'gemini-2.0-flash': { input: 0.0001, output: 0.0004 },
  'llama-3.2': { input: 0, output: 0 },
  'deepseek-coder': { input: 0, output: 0 },
  'qwen2.5-coder': { input: 0, output: 0 },
};

export function costOf(model: AIModel, inputTokens: number, outputTokens: number): number {
  const price = PRICES[model];
  return price ? (inputTokens * price.input + outputTokens * price.output) / 1000 : 0;
}
