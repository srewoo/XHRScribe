import axios from 'axios';
import CryptoJS from 'crypto-js';
import { Connection } from './providers';

export interface ModelInfo { id: string; label: string }

/**
 * rejected: the key is wrong. forbidden: reached, but listing is not allowed.
 * unsupported: something answered, but not with a list of models.
 */
export type ListStatus = 'ready' | 'rejected' | 'forbidden' | 'unsupported' | 'unreachable';
export interface ModelList { status: ListStatus; models: ModelInfo[] }

export const OLLAMA_URL = 'http://localhost:11434';
const TIMEOUT_MS = 10_000;
const CACHE_MS = 60 * 60 * 1000;
const PAGE_SIZE = 1000;
const MAX_PAGES = 10;

type Entry = Record<string, unknown>;
class NotAList extends Error {}

/**
 * OpenAI's list doesn't say what a model can do. These don't answer chat
 * requests with text, or (pro, codex, deep research) not through this endpoint.
 */
const OPENAI_NOT_CHAT = /embedding|whisper|tts|transcribe|dall-e|image|sora|audio|realtime|moderation|instruct|davinci|babbage|codex|computer-use|deep-research|search|-pro(-|$)/;
/** Gemma 3 takes no system instruction. The others don't answer with text. */
const GEMINI_NOT_CHAT = /embedding|tts|image|audio|live|robotics|computer-use|deep-research|aqa|^gemma-3/;
const OTHER_NOT_CHAT = /embed|rerank|whisper|moderation|minilm|(^|[/-])(bge|tts)-/i;

function entriesIn(value: unknown): Entry[] {
  if (!Array.isArray(value)) throw new NotAList();
  return value.filter((item): item is Entry => typeof item === 'object' && item !== null);
}
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const named = (id: string, label = ''): ModelInfo => ({ id, label: label || id });

async function read(url: string, headers: Record<string, string> = {}, params: Record<string, string | number> = {}): Promise<Entry> {
  const { data } = await axios.get<unknown>(url, { headers, params, timeout: TIMEOUT_MS });
  if (typeof data !== 'object' || data === null) throw new NotAList();
  return data as Entry;
}

async function openai({ apiKey }: Connection): Promise<ModelInfo[]> {
  const { data } = await read('https://api.openai.com/v1/models', { Authorization: `Bearer ${apiKey}` });
  const today = new Date().toISOString().slice(0, 10);
  return entriesIn(data)
    .filter(({ id, shutdown_date: ends }) => !OPENAI_NOT_CHAT.test(text(id)) && !(text(ends) && text(ends) <= today))
    .sort((a, b) => Number(b.created ?? 0) - Number(a.created ?? 0))
    .map(({ id }) => named(text(id)));
}

async function anthropic({ apiKey }: Connection): Promise<ModelInfo[]> {
  const headers = { 'x-api-key': apiKey!, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' };
  const found: ModelInfo[] = [];
  let after = '';
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data, has_more: more, last_id: last } = await read('https://api.anthropic.com/v1/models', headers, { limit: PAGE_SIZE, ...(after && { after_id: after }) });
    found.push(...entriesIn(data).map((model) => named(text(model.id), text(model.display_name))));
    after = text(last);
    if (more !== true || !after) break;
  }
  return found;
}

async function gemini({ apiKey }: Connection): Promise<ModelInfo[]> {
  const found: ModelInfo[] = [];
  let token = '';
  for (let page = 0; page < MAX_PAGES; page++) {
    const { models, nextPageToken } = await read('https://generativelanguage.googleapis.com/v1beta/models', { 'x-goog-api-key': apiKey! }, { pageSize: PAGE_SIZE, ...(token && { pageToken: token }) });
    found.push(...entriesIn(models)
      .filter(({ supportedGenerationMethods: methods }) => Array.isArray(methods) && methods.includes('generateContent'))
      .map((model) => named(text(model.name).replace(/^models\//, ''), text(model.displayName)))
      .filter(({ id }) => !GEMINI_NOT_CHAT.test(id)));
    token = text(nextPageToken);
    if (!token) break;
  }
  return found;
}

/** Most servers wrap the list in `data`; some send it bare. */
async function custom({ apiKey, baseUrl }: Connection): Promise<ModelInfo[]> {
  const answer = await read(`${baseUrl}/models`, apiKey ? { Authorization: `Bearer ${apiKey}` } : {});
  return entriesIn(Array.isArray(answer) ? answer : answer.data)
    .map(({ id }) => named(text(id)))
    .filter(({ id }) => !OTHER_NOT_CHAT.test(id))
    .sort((a, b) => a.id.localeCompare(b.id));
}

async function local(): Promise<ModelInfo[]> {
  const { models } = await read(`${OLLAMA_URL}/api/tags`);
  return entriesIn(models).map(({ name }) => named(text(name))).filter(({ id }) => !OTHER_NOT_CHAT.test(id));
}

const readers = { openai, anthropic, gemini, custom, local };

function failureOf(error: unknown, { provider }: Connection): ListStatus {
  if (error instanceof NotAList) return 'unsupported';
  const status = axios.isAxiosError(error) ? error.response?.status : undefined;
  if (status === 401) return 'rejected';
  // Gemini answers 400 to a key it doesn't know.
  if (status === 400 && provider === 'gemini') return 'rejected';
  if (status === 403) return 'forbidden';
  return status !== undefined && status >= 400 && status < 500 && status !== 429 ? 'unsupported' : 'unreachable';
}

/** Names a connection without holding its key. */
export const connectionKey = ({ provider, baseUrl = '', apiKey = '' }: Connection): string =>
  `models:${provider}:${CryptoJS.SHA256(`${baseUrl}\n${apiKey}`).toString().slice(0, 32)}`;

/** Session storage lives in memory, and is cleared when the browser closes. */
async function remembered(key: string): Promise<ModelInfo[] | undefined> {
  try {
    const saved = (await chrome.storage.session.get(key))[key] as { at: number; models: ModelInfo[] } | undefined;
    return saved && Date.now() - saved.at < CACHE_MS ? saved.models : undefined;
  } catch {
    return undefined; // Without the cache the list is simply read again.
  }
}

/** The models this connection can use, newest first where the provider says. Never throws. */
export async function fetchModels(connection: Connection, { fresh = false } = {}): Promise<ModelList> {
  const key = connectionKey(connection);
  const saved = fresh ? undefined : await remembered(key);
  if (saved) return { status: 'ready', models: saved };
  try {
    const models = (await readers[connection.provider](connection)).filter(({ id }) => id);
    // Models installed in Ollama change without a new key, and asking it is quick.
    if (connection.provider !== 'local') await chrome.storage.session.set({ [key]: { at: Date.now(), models } }).catch(() => undefined);
    return { status: 'ready', models };
  } catch (error) {
    return { status: failureOf(error, connection), models: [] };
  }
}

/** Why there is no list, and what to do about it. */
export function listProblem(status: Exclude<ListStatus, 'ready'>, { provider, name }: Pick<Connection, 'provider' | 'name'>): string {
  if (provider === 'local') {
    return status === 'forbidden'
      ? 'Ollama blocked this extension. Restart it with OLLAMA_ORIGINS=chrome-extension://* set.'
      : 'Ollama is not running. Start it, then reload the list.';
  }
  return {
    rejected: provider === 'custom' ? `${name} refused the API key. Check it, or add one if the server needs it.` : `${name} refused this key. Copy it again, or create a new one.`,
    forbidden: `${name} doesn't let this key list models. You can still type a model name.`,
    unsupported: provider === 'custom' ? `${name} has no model list at this address. Check that it ends the way your provider documents, often in /v1, or type a model name.` : `${name} sent no model list. You can still type a model name.`,
    unreachable: `Couldn't reach ${name}. Check ${provider === 'custom' ? 'the address and that the server is running' : 'your connection and try again'}.`,
  }[status];
}
