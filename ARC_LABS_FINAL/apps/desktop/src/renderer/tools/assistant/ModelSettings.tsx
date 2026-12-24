import { Cpu } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import type { AssistantProblem, AssistantProvider, AssistantState } from '@notreda/core/src/shared/ipc';
import { useStore } from '../../app/hooks';
import { Button, Select, Switch } from '../../ui/controls';
import { useTexts } from '../texts';
import { assistantStore, loadModel, modelNames, ModelProblem, modelReady, saveModel } from './assistantLive';

const TEXT = {
  heading: ['Dil modeli', 'Language model'],
  off: ['kapalı', 'off'],
  unfinished: ['ayarları eksik', 'not set up'],
  use: ['Dil modeli kullan', 'Use a language model'],
  offHint: ['Kapalıyken hiçbir şey bilgisayarınızdan çıkmaz.', 'While it is off nothing leaves your computer.'],
  localHint: ['Sorular bu bilgisayardaki programa gider, internete çıkmaz.', 'Questions go to a program on this computer, not to the internet.'],
  webHint: ['Bir düğmeye basıp sorduğunuzda yazınız, seçtiğiniz kod ya da fotoğraf {host} adresine gönderilir. Kendiliğinden hiçbir şey gönderilmez; kullanım ücretini sağlayıcınız alır.', 'When you press a button to ask, your text, the chosen code or the photo is sent to {host}. Nothing is sent by itself; your provider charges for the use.'],
  provider: ['Nerede', 'Where'],
  local: ['Bu bilgisayarda (Ollama, LM Studio)', 'On this computer (Ollama, LM Studio)'],
  anthropic: ['Anthropic (Claude)', 'Anthropic (Claude)'],
  openai: ['OpenAI', 'OpenAI'],
  other: ['Başka bir adres (OpenAI uyumlu)', 'Another address (OpenAI compatible)'],
  address: ['Adres', 'Address'],
  model: ['Modelin adı', 'Name of the model'],
  names: ['Modelleri getir', 'Fetch the names'],
  key: ['API anahtarı', 'API key'],
  kept: ['Kayıtlı; değiştirmek için yenisini yazın', 'Stored; type a new one to change it'],
  ask: ['Sağlayıcınızın verdiği anahtar', 'The key your provider gave you'],
  encrypted: ['Anahtar Windows tarafından şifrelenerek yalnızca bu bilgisayarda saklanır.', 'The key is encrypted by the operating system and stored on this computer only.'],
  shortly: ['Bu bilgisayar şifreleyemiyor: anahtar uygulama kapanınca unutulur.', 'This computer cannot encrypt: the key is forgotten when the application closes.'],
  forget: ['Anahtarı sil', 'Forget the key'],
  save: ['Kaydet', 'Save'],
  saved: ['Kaydedildi.', 'Saved.'],
  found: ['{count} model bulundu; birini seçin.', '{count} models found; choose one.'],
  foundNone: ['Adres yanıt verdi ama model bildirmedi.', 'The address answered but named no models.'],
} as const;

export const PROBLEM_TEXT: Readonly<Record<AssistantProblem, readonly [string, string]>> = {
  off: ['Dil modeli kapalı.', 'The language model is off.'],
  incomplete: ['Önce modelin adını yazın.', 'Enter the name of the model first.'],
  address: ['Adres geçersiz: https:// ile başlamalı ya da bu bilgisayarı göstermeli (http://127.0.0.1:…).', 'The address is not valid: it begins with https:// or is this computer (http://127.0.0.1:…).'],
  key: ['Anahtar kabul edilmedi ya da girilmedi.', 'The key was refused or is missing.'],
  unreachable: ['Adrese ulaşılamadı. Program açık mı, internet var mı?', 'The address cannot be reached. Is the program running, is there a connection?'],
  refused: ['Model isteği geri çevirdi.', 'The model refused the request.'],
  busy: ['Sağlayıcı meşgul ya da kullanım sınırı doldu. Biraz sonra deneyin.', 'The provider is busy or your limit is used up. Try again later.'],
  stopped: ['Durduruldu ya da yanıt çok uzun sürdü.', 'Stopped, or the answer took too long.'],
  empty: ['Model boş yanıt verdi.', 'The answer of the model was empty.'],
};

/** What went wrong with a question, in the words of the user and with what the service itself said. */
export function problemText(error: unknown, english: boolean): string {
  if (!(error instanceof ModelProblem)) return error instanceof Error ? error.message : String(error);
  return [PROBLEM_TEXT[error.problem][english ? 1 : 0], error.message].filter((part) => part !== '').join(' ');
}

const URLS: Readonly<Record<AssistantProvider, string>> = { local: 'http://127.0.0.1:11434', anthropic: 'https://api.anthropic.com', openai: 'https://api.openai.com', other: 'https://' };
const hostOf = (url: string): string => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

/** Everything about the language model; folded away until somebody needs it. */
export function ModelSettings({ open = false }: { open?: boolean }) {
  const say = useTexts(TEXT);
  // Only how it begins: it does not fold itself away while somebody fills it in.
  const [unfolded] = useState(open);
  const model = useStore(assistantStore, (state) => state.model);
  useEffect(() => void loadModel(), []);
  if (!model) return null;
  const state = !model.enabled ? say('off') : modelReady(model) ? model.model : say('unfinished');
  return (
    <details className="nl-model" open={unfolded} data-testid="model-settings">
      <summary>
        <Cpu size={14} strokeWidth={1.7} />
        {say('heading')} <small data-testid="model-state">{state}</small>
      </summary>
      <Form model={model} />
    </details>
  );
}

function Form({ model }: { model: AssistantState }) {
  const say = useTexts(TEXT);
  const problems = useTexts(PROBLEM_TEXT);
  const [draft, setDraft] = useState({ provider: model.provider, baseUrl: model.baseUrl, model: model.model, key: '' });
  const [names, setNames] = useState<readonly string[]>([]);
  const [message, setMessage] = useState<{ text: string; tone: 'info' | 'error' } | null>(null);
  const [busy, setBusy] = useState(false);
  const list = useId();
  const own = draft.provider === 'local' || draft.provider === 'other';

  const work = async (action: () => Promise<string>): Promise<void> => {
    setBusy(true);
    setMessage(null);
    try {
      setMessage({ text: await action(), tone: 'info' });
    } catch (error) {
      setMessage({ text: error instanceof ModelProblem ? [problems(error.problem), error.message].filter(Boolean).join(' ') : String(error), tone: 'error' });
    } finally {
      setBusy(false);
    }
  };
  const store = (enabled: boolean, key?: string): Promise<void> => saveModel({ enabled, provider: draft.provider, baseUrl: draft.baseUrl, model: draft.model, ...(key === undefined ? {} : { key }) });
  const save = (): Promise<void> =>
    work(async () => {
      await store(model.enabled, draft.key === '' ? undefined : draft.key);
      setDraft((current) => ({ ...current, key: '' }));
      return say('saved');
    });
  const fetchNames = (): Promise<void> =>
    work(async () => {
      await store(model.enabled, draft.key === '' ? undefined : draft.key);
      const found = await modelNames();
      setNames(found);
      return found.length > 0 ? say('found', { count: found.length }) : say('foundNone');
    });

  return (
    <div className="nl-model__form">
      <Switch checked={model.enabled} label={say('use')} hint={!model.enabled ? say('offHint') : model.provider === 'local' ? say('localHint') : say('webHint', { host: hostOf(model.baseUrl) })} testId="model-enabled" onChange={(enabled) => void work(async () => (await store(enabled), ''))} />
      {model.enabled && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <label>
            {say('provider')}
            <Select
              value={draft.provider}
              ariaLabel={say('provider')}
              testId="model-provider"
              options={(['local', 'anthropic', 'openai', 'other'] as const).map((value) => ({ value, label: say(value) }))}
              onChange={(provider) => {
                setNames([]);
                setDraft((current) => ({ ...current, provider, baseUrl: URLS[provider], model: '' }));
              }}
            />
          </label>
          {own && (
            <label>
              {say('address')}
              <input className="nl-input" value={draft.baseUrl} spellCheck={false} data-testid="model-address" onChange={(event) => setDraft((current) => ({ ...current, baseUrl: event.target.value }))} />
            </label>
          )}
          {draft.provider !== 'local' && (
            <label>
              {say('key')}
              <input className="nl-input" type="password" autoComplete="off" value={draft.key} placeholder={model.hasKey && draft.provider === model.provider ? say('kept') : say('ask')} data-testid="model-key" onChange={(event) => setDraft((current) => ({ ...current, key: event.target.value }))} />
              <small>{model.keepsKey ? say('encrypted') : say('shortly')}</small>
            </label>
          )}
          <label>
            {say('model')}
            <input className="nl-input" value={draft.model} list={list} spellCheck={false} data-testid="model-name" onChange={(event) => setDraft((current) => ({ ...current, model: event.target.value }))} />
            <datalist id={list}>
              {names.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </label>
          <div className="nl-card__actions">
            <Button variant="primary" type="submit" disabled={busy} data-testid="model-save">
              {say('save')}
            </Button>
            <Button variant="secondary" disabled={busy} data-testid="model-names" onClick={() => void fetchNames()}>
              {say('names')}
            </Button>
            {model.hasKey && (
              <Button variant="ghost" disabled={busy} data-testid="model-forget" onClick={() => void work(async () => (await store(model.enabled, ''), say('saved')))}>
                {say('forget')}
              </Button>
            )}
          </div>
        </form>
      )}
      {message && message.text !== '' && (
        <p className="nl-task__note" data-tone={message.tone} role="status" data-testid="model-message">
          {message.text}
        </p>
      )}
    </div>
  );
}
