/**
 * The one thing of the application that may use the internet, and only when the user has switched it on: questions
 * to a language model the user chose, with the user's own key. It knows two protocols - that of Anthropic and the
 * one of OpenAI, which most others speak too, among them models on the user's own computer (Ollama, LM Studio).
 *
 * The key is encrypted by the operating system and never goes back to the window.
 */
import { existsSync, readFileSync } from 'node:fs';
import type { AssistantProblem, AssistantProvider, AssistantQuestion, AssistantSettings, AssistantState } from '@notreda/core/src/shared/ipc';
import { writeFileAtomic } from './atomicFile';

export interface KeyVault {
  isEncryptionAvailable(): boolean;
  encryptString(text: string): Buffer;
  decryptString(data: Buffer): string;
}

interface Stored {
  enabled: boolean;
  provider: AssistantProvider;
  baseUrl: string;
  model: string;
  /** Encrypted, base64. */
  key: string | null;
}

export const PROVIDER_URLS: Readonly<Record<AssistantProvider, string>> = { anthropic: 'https://api.anthropic.com', openai: 'https://api.openai.com', local: 'http://127.0.0.1:11434', other: '' };
const PROVIDERS = Object.keys(PROVIDER_URLS) as AssistantProvider[];
const EMPTY: Stored = { enabled: false, provider: 'local', baseUrl: PROVIDER_URLS.local, model: '', key: null };

const TIMEOUT_MS = 180_000;
const ANSWER_LIMIT = 400_000;
const TEXT_LIMIT = 200_000;
const IMAGE_LIMIT = 8_000_000;
const MAX_TOKENS = 8000;

export class AssistantError extends Error {
  constructor(
    readonly code: AssistantProblem,
    detail = '',
  ) {
    super(detail || code);
  }
}

/** Encrypted connections, and plain ones to this computer only. */
export function checkBaseUrl(value: string): string | null {
  try {
    const url = new URL(value.trim());
    const own = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.username || url.password || !(url.protocol === 'https:' || (url.protocol === 'http:' && own))) return null;
    return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
  } catch {
    return null;
  }
}

export class AssistantService {
  private stored: Stored;
  /** For a computer that cannot encrypt: the key lives until the application ends. */
  private memoryKey: string | null = null;
  private running: AbortController | null = null;

  constructor(
    private readonly file: string,
    private readonly vault: KeyVault,
    private readonly request: typeof fetch = fetch,
  ) {
    this.stored = this.load();
  }

  private load(): Stored {
    if (!existsSync(this.file)) return { ...EMPTY };
    try {
      const value = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<Stored>;
      const provider = PROVIDERS.includes(value.provider as AssistantProvider) ? (value.provider as AssistantProvider) : EMPTY.provider;
      const baseUrl = checkBaseUrl(String(value.baseUrl ?? '')) ?? PROVIDER_URLS[provider];
      return { enabled: value.enabled === true && baseUrl !== '', provider, baseUrl, model: String(value.model ?? '').slice(0, 120), key: typeof value.key === 'string' ? value.key : null };
    } catch {
      return { ...EMPTY };
    }
  }

  private key(): string | null {
    if (this.memoryKey) return this.memoryKey;
    if (!this.stored.key || !this.vault.isEncryptionAvailable()) return null;
    try {
      return this.vault.decryptString(Buffer.from(this.stored.key, 'base64'));
    } catch {
      return null;
    }
  }

  state(): AssistantState {
    const { enabled, provider, baseUrl, model } = this.stored;
    return { enabled, provider, baseUrl, model, hasKey: this.key() !== null, keepsKey: this.vault.isEncryptionAvailable() };
  }

  async save(settings: AssistantSettings): Promise<AssistantState> {
    if (!PROVIDERS.includes(settings.provider)) throw new AssistantError('address');
    const baseUrl = checkBaseUrl(settings.provider === 'anthropic' || settings.provider === 'openai' ? PROVIDER_URLS[settings.provider] : settings.baseUrl);
    if (baseUrl === null) throw new AssistantError('address');
    // A key belongs to the place it was given for: at another one it is asked for again.
    const moved = baseUrl !== this.stored.baseUrl;
    let { key } = this.stored;
    if (moved || settings.key === '') {
      key = null;
      this.memoryKey = null;
    }
    if (settings.key) {
      if (this.vault.isEncryptionAvailable()) key = this.vault.encryptString(settings.key.trim()).toString('base64');
      else this.memoryKey = settings.key.trim();
    }
    this.stored = { enabled: settings.enabled === true, provider: settings.provider, baseUrl, model: settings.model.trim().slice(0, 120), key };
    await writeFileAtomic(this.file, JSON.stringify(this.stored, null, 2));
    return this.state();
  }

  private headers(): Record<string, string> {
    const key = this.key();
    if (!key && this.stored.provider !== 'local') throw new AssistantError('key');
    if (this.stored.provider === 'anthropic') return { 'content-type': 'application/json', 'x-api-key': key ?? '', 'anthropic-version': '2023-06-01' };
    return { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) };
  }

  private async call(path: string, body?: object): Promise<unknown> {
    if (!this.stored.enabled) throw new AssistantError('off');
    const headers = this.headers();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('timeout')), TIMEOUT_MS);
    if (body) this.running = controller;
    try {
      let response: Response;
      try {
        response = await this.request(`${this.stored.baseUrl}${path}`, { method: body ? 'POST' : 'GET', headers, signal: controller.signal, redirect: 'error', ...(body ? { body: JSON.stringify(body) } : {}) });
      } catch (error) {
        if (controller.signal.aborted) throw new AssistantError('stopped');
        throw new AssistantError('unreachable', error instanceof Error ? (error.cause instanceof Error ? error.cause.message : error.message) : '');
      }
      const text = (await response.text()).slice(0, ANSWER_LIMIT);
      if (response.status === 401 || response.status === 403) throw new AssistantError('key', messageIn(text));
      if (response.status === 429 || response.status === 529) throw new AssistantError('busy', messageIn(text));
      if (!response.ok) throw new AssistantError('refused', `${response.status} ${messageIn(text)}`.trim());
      try {
        return JSON.parse(text) as unknown;
      } catch {
        throw new AssistantError('refused', text.slice(0, 200));
      }
    } finally {
      clearTimeout(timer);
      if (this.running === controller) this.running = null;
    }
  }

  /** Names of the models that are there to choose from. */
  async models(): Promise<string[]> {
    const answer = (await this.call('/v1/models')) as { data?: { id?: unknown }[] };
    return (answer.data ?? []).flatMap((entry) => (typeof entry.id === 'string' ? [entry.id] : [])).slice(0, 200);
  }

  async ask(question: AssistantQuestion): Promise<string> {
    if (!this.stored.enabled) throw new AssistantError('off');
    if (this.stored.model === '') throw new AssistantError('incomplete');
    const system = String(question.system).slice(0, TEXT_LIMIT);
    const text = String(question.text).slice(0, TEXT_LIMIT);
    const image = question.image && /^image\/(jpeg|png|webp)$/.test(question.image.type) && /^[A-Za-z0-9+/=]+$/.test(question.image.data) && question.image.data.length <= IMAGE_LIMIT ? question.image : null;
    if (question.image && !image) throw new AssistantError('refused', 'image');
    if (this.stored.provider === 'anthropic') {
      const content = [...(image ? [{ type: 'image', source: { type: 'base64', media_type: image.type, data: image.data } }] : []), { type: 'text', text }];
      const answer = (await this.call('/v1/messages', { model: this.stored.model, max_tokens: MAX_TOKENS, system, messages: [{ role: 'user', content }] })) as { content?: { type?: string; text?: string }[] };
      return filled((answer.content ?? []).map((part) => (part.type === 'text' ? (part.text ?? '') : '')).join(''));
    }
    const content = image ? [{ type: 'text', text }, { type: 'image_url', image_url: { url: `data:${image.type};base64,${image.data}` } }] : text;
    const answer = (await this.call('/v1/chat/completions', { model: this.stored.model, messages: [{ role: 'system', content: system }, { role: 'user', content }], stream: false })) as { choices?: { message?: { content?: unknown } }[] };
    const said = answer.choices?.[0]?.message?.content;
    return filled(typeof said === 'string' ? said : '');
  }

  stop(): void {
    this.running?.abort();
  }
}

const filled = (text: string): string => {
  if (text.trim() === '') throw new AssistantError('empty');
  return text;
};

/** What a service says about a refusal. */
function messageIn(text: string): string {
  try {
    const value = JSON.parse(text) as { error?: { message?: unknown } | string; message?: unknown };
    const message = typeof value.error === 'string' ? value.error : (value.error?.message ?? value.message);
    return typeof message === 'string' ? message.slice(0, 300) : '';
  } catch {
    return text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
  }
}
