import axios, { AxiosError } from 'axios';
import { AIModel, AIProvider } from '@/types';
import { RateLimiter } from '@/services/rateLimit/RateLimiter';

const MAX_OUTPUT_TOKENS = 4000;
const OLLAMA_URL = 'http://localhost:11434';
const OLLAMA_CONTEXT = 8192;
const TIMEOUT_MS = 120_000;
const RETRY_BASE_MS = 1000;
const RETRY_CAP_MS = 20_000;

export interface CompletionRequest {
  provider: AIProvider;
  model: AIModel;
  apiKey?: string;
  system: string;
  user: string;
  /** JSON Schema for the answer. Only Ollama enforces it; callers still validate. */
  schema?: object;
  signal?: AbortSignal;
  retries?: number;
}

export interface Completion {
  text: string;
  inputTokens: number;
  outputTokens: number;
}

interface Call {
  url: string;
  headers: Record<string, string>;
  body: object;
  read: (data: any) => Completion;
}

const PROVIDER_NAMES: Record<AIProvider, string> = { openai: 'OpenAI', anthropic: 'Claude', gemini: 'Gemini', local: 'Ollama' };

/** What the app calls a model, and the Ollama tags that provide it. */
const OLLAMA_TAGS: Partial<Record<AIModel, string>> = { 'llama-3.2': 'llama3.2', 'deepseek-coder': 'deepseek-coder', 'qwen2.5-coder': 'qwen2.5-coder' };

/** An answer that retrying won't change. */
export class CompletionError extends Error {}

function openai({ apiKey, model, system, user }: CompletionRequest): Call {
  return {
    url: 'https://api.openai.com/v1/chat/completions',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: {
      model,
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      response_format: { type: 'json_object' },
      max_completion_tokens: MAX_OUTPUT_TOKENS,
    },
    read: (data) => ({ text: data?.choices?.[0]?.message?.content ?? '', inputTokens: data?.usage?.prompt_tokens ?? 0, outputTokens: data?.usage?.completion_tokens ?? 0 }),
  };
}

function anthropic({ apiKey, model, system, user }: CompletionRequest): Call {
  return {
    url: 'https://api.anthropic.com/v1/messages',
    headers: { 'x-api-key': apiKey!, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
    // No temperature: Claude 4.7 and later reject it with a 400.
    body: { model, system, messages: [{ role: 'user', content: user }], max_tokens: MAX_OUTPUT_TOKENS },
    read: (data) => ({
      text: (data?.content ?? []).filter((block: { type: string }) => block.type === 'text').map((block: { text: string }) => block.text).join(''),
      inputTokens: data?.usage?.input_tokens ?? 0,
      outputTokens: data?.usage?.output_tokens ?? 0,
    }),
  };
}

function gemini({ apiKey, model, system, user }: CompletionRequest): Call {
  return {
    url: `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    // In a header rather than the URL, so the key stays out of logs.
    headers: { 'x-goog-api-key': apiKey! },
    body: {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      // Thinking tokens count towards this limit, so it is higher than for the others.
      generationConfig: { responseMimeType: 'application/json', maxOutputTokens: MAX_OUTPUT_TOKENS * 4 },
    },
    read: (data) => ({
      text: (data?.candidates?.[0]?.content?.parts ?? []).map((part: { text?: string }) => part.text ?? '').join(''),
      inputTokens: data?.usageMetadata?.promptTokenCount ?? 0,
      outputTokens: (data?.usageMetadata?.candidatesTokenCount ?? 0) + (data?.usageMetadata?.thoughtsTokenCount ?? 0),
    }),
  };
}

/** The installed tag for a model, such as `qwen2.5-coder:7b`. */
async function installedTag(model: AIModel, signal?: AbortSignal): Promise<string> {
  const wanted = OLLAMA_TAGS[model] ?? model;
  const { data } = await axios.get<{ models?: Array<{ name: string }> }>(`${OLLAMA_URL}/api/tags`, { timeout: 5000, signal });
  const names = (data.models ?? []).map(({ name }) => name);
  const found = names.find((name) => name === `${wanted}:latest`) ?? names.find((name) => name.split(':')[0] === wanted);
  if (!found) throw new CompletionError(`${wanted} is not installed in Ollama. Run "ollama pull ${wanted}"${names.length > 0 ? `, or pick one you have: ${names.join(', ')}` : ''}.`);
  return found;
}

async function ollama({ model, system, user, schema, signal }: CompletionRequest): Promise<Call> {
  return {
    url: `${OLLAMA_URL}/api/chat`,
    headers: {},
    body: {
      model: await installedTag(model, signal),
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      stream: false,
      format: schema ?? 'json',
      options: { temperature: 0, num_ctx: OLLAMA_CONTEXT, num_predict: 1500 },
    },
    read: (data) => ({ text: data?.message?.content ?? '', inputTokens: data?.prompt_eval_count ?? 0, outputTokens: data?.eval_count ?? 0 }),
  };
}

function callFor(request: CompletionRequest): Call | Promise<Call> {
  if (request.provider === 'local') return ollama(request);
  if (!request.apiKey) throw new CompletionError(`Add your ${PROVIDER_NAMES[request.provider]} API key in Settings.`);
  return { openai, anthropic, gemini }[request.provider](request);
}

const isAbort = (error: unknown): boolean => axios.isCancel(error) || (error instanceof DOMException && error.name === 'AbortError');

/** Turns a failed call into something the user can act on. */
function explain(error: unknown, provider: AIProvider): Error {
  if (!axios.isAxiosError(error)) return error instanceof Error ? error : new Error(String(error));
  const name = PROVIDER_NAMES[provider];
  const { response } = error as AxiosError<{ error?: { message?: string } | string }>;
  if (!response) {
    if (error.code === 'ECONNABORTED') return new Error(`${name} took too long to answer.`);
    return new Error(provider === 'local' ? 'Ollama is not running. Start it, then try again.' : `Couldn't reach ${name}. Check your connection.`);
  }
  const detail = typeof response.data?.error === 'string' ? response.data.error : response.data?.error?.message;
  if (response.status === 401) return new CompletionError(`${name} rejected the API key. Check it in Settings.`);
  if (response.status === 403) {
    return new CompletionError(provider === 'local'
      ? 'Ollama blocked this extension. Restart it with OLLAMA_ORIGINS=chrome-extension://* set.'
      : `${name} refused access${detail ? `: ${detail}` : ' to this model'}.`);
  }
  if (response.status === 429) return new Error(`${name} is limiting requests. Wait a minute, then try again.`);
  if (response.status >= 500) return new Error(`${name} is having problems (${response.status}). Try again later.`);
  return new CompletionError(`${name} rejected the request (${response.status})${detail ? `: ${detail}` : ''}.`);
}

function retryDelay(error: unknown, attempt: number): number {
  const after = axios.isAxiosError(error) ? Number(error.response?.headers?.['retry-after']) : NaN;
  const wait = Number.isFinite(after) && after > 0 ? after * 1000 : RETRY_BASE_MS * 2 ** attempt * (1 + Math.random() / 2);
  return Math.min(wait, RETRY_CAP_MS);
}

function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const stop = () => { clearTimeout(timer); reject(new DOMException('Generation cancelled', 'AbortError')); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', stop); resolve(); }, ms);
    signal?.addEventListener('abort', stop, { once: true });
  });
}

/** One question to one model. Retries what may pass, and fails with a readable reason. */
export async function complete(request: CompletionRequest): Promise<Completion> {
  const { provider, signal, retries = 2 } = request;
  for (let attempt = 0; ; attempt++) {
    try {
      if (signal?.aborted) throw new DOMException('Generation cancelled', 'AbortError');
      const { url, headers, body, read } = await callFor(request);
      await RateLimiter.getInstance().waitForSlot(provider);
      const { data } = await axios.post(url, body, { headers: { 'Content-Type': 'application/json', ...headers }, timeout: TIMEOUT_MS, signal });
      const answer = read(data);
      if (!answer.text) throw new Error(`${PROVIDER_NAMES[provider]} returned an empty answer.`);
      return answer;
    } catch (error) {
      if (isAbort(error)) throw new DOMException('Generation cancelled', 'AbortError');
      const reason = explain(error, provider);
      if (reason instanceof CompletionError || attempt >= retries) throw reason;
      await pause(retryDelay(error, attempt), signal);
    }
  }
}
