import { AIModel, AIProvider } from '@/types';

interface Price { input: number; output: number }

/** List prices in USD per 1,000 tokens. */
const PRICES: Record<string, Price> = {
  'gpt-4o': { input: 0.0025, output: 0.01 },
  'gpt-4o-mini': { input: 0.00015, output: 0.0006 },
  'gpt-4.1': { input: 0.002, output: 0.008 },
  'gpt-4.1-mini': { input: 0.0004, output: 0.0016 },
  'claude-opus-4-8': { input: 0.005, output: 0.025 },
  'claude-sonnet-4-6': { input: 0.003, output: 0.015 },
  'claude-haiku-4-5': { input: 0.001, output: 0.005 },
  'gemini-2.5-flash': { input: 0.0003, output: 0.0025 },
  'gemini-2.5-pro': { input: 0.00125, output: 0.01 },
  'gemini-2.0-flash': { input: 0.0001, output: 0.0004 },
};

const DATE = /-(\d{8}|\d{4}-\d{2}-\d{2})$/;
const total = (price: Price, input: number, output: number): number => (input * price.input + output * price.output) / 1000;

/** Undefined when the price isn't known, which is not the same as free. */
export function costOf(provider: AIProvider, model: AIModel, inputTokens: number, outputTokens: number): number | undefined {
  if (provider === 'local' || inputTokens + outputTokens === 0) return 0;
  // The same model can cost something else through another company's service.
  const price = provider === 'custom' ? undefined : PRICES[model.replace(DATE, '')];
  return price && total(price, inputTokens, outputTokens);
}

/** What the dearest model listed here would charge: a guess for one that isn't. */
export const highestCost = (inputTokens: number, outputTokens: number): number =>
  Math.max(...Object.values(PRICES).map((price) => total(price, inputTokens, outputTokens)));
