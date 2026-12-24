import { ExternalLink, FolderOpen, Heart, LoaderCircle, RefreshCw, Users } from 'lucide-react';
import { useState } from 'react';
import type { SharingProblem } from '@notreda/core/src/shared/ipc';
import { submissionUrl } from '../../../integration/gallery/gallery';
import { useSession, useStore, useT } from '../../app/hooks';
import { bridge } from '../../app/services';
import { Button } from '../../ui/controls';
import { ICON_SMALL } from '../../ui/icons';
import { BenchCard } from '../BenchCard';
import { useTexts } from '../texts';
import { copyText, currentCode, galleryStore, loadGallery, openCode } from './shareLive';

const TEXT = {
  title: ['Topluluk galerisi', 'Community gallery'],
  note: ['Galeri, projenin GitHub sayfasında durur. Listeyi getirmek internete bağlanır; paylaşmak için GitHub hesabı gerekir ve devre onaylandıktan sonra listelenir.', 'The gallery lives on the GitHub page of the project. Fetching the list uses the internet; sharing needs a GitHub account, and a circuit is listed after it was approved.'],
  intro: ['Başkalarının paylaştığı devreleri açın, kopyalayıp değiştirin; kendinizinkini ekleyin.', 'Open circuits others have shared, copy and change them, and add your own.'],
  fetch: ['Galeriyi getir', 'Fetch the gallery'],
  again: ['Yenile', 'Reload'],
  empty: ['Galeride henüz devre yok. İlk paylaşan siz olun.', 'There are no circuits yet. Be the first one to share.'],
  search: ['Galeride ara…', 'Search the gallery…'],
  open: ['Kopyasını aç', 'Open a copy'],
  by: ['{author} · {date}', '{author} · {date}'],
  mine: ['Bu devreyi paylaş', 'Share this circuit'],
  name: ['Başlık', 'Title'],
  text: ['Ne yapıyor, nasıl denenir?', 'What does it do, how is it tried?'],
  submit: ['GitHub’da göndermeye devam et', 'Continue on GitHub'],
  whole: ['Tarayıcınızda dolu bir form açıldı; “Create” deyince gönderilir.', 'A filled form opened in your browser; “Create” sends it.'],
  paste: ['Tarayıcınızda form açıldı. Devrenin kodu uzun olduğu için panoya kopyalandı: “Devre kodu” alanına yapıştırın.', 'The form opened in your browser. The code of the circuit is long and was copied: paste it into “Devre kodu”.'],
  none: ['Paylaşmak için önce bir devre açın.', 'Open a circuit to share it.'],
} as const;

export const SHARING_TEXT: Readonly<Record<SharingProblem, readonly [string, string]>> = {
  busy: ['GitHub şu an yanıt vermiyor ya da sorgu sınırı doldu. Biraz sonra deneyin.', 'GitHub does not answer now, or its limit is used up. Try again later.'],
  unreachable: ['Ulaşılamadı. Bağlantınızı ve adresi denetleyin.', 'It cannot be reached. Check your connection and the address.'],
  refused: ['İstek geri çevrildi.', 'The request was refused.'],
  code: ['Kod yanlış.', 'The code is wrong.'],
  full: ['Karşı taraf bağlantıyı kabul etmedi. Çok sayıda yanlış denemeden sonra bir dakika beklemek gerekir.', 'The other side did not take the connection. After many wrong codes it takes a minute until it does again.'],
  port: ['Bu bilgisayarda bağlantı noktası açılamadı.', 'No port can be opened on this computer.'],
  address: ['Adres anlaşılmadı. Örnek: 192.168.1.20', 'The address cannot be read. Example: 192.168.1.20'],
};

export function GalleryCard() {
  const say = useTexts(TEXT);
  const trouble = useTexts(SHARING_TEXT);
  const { locale } = useT();
  const { entries, busy, problem } = useStore(galleryStore, (state) => state);
  const [query, setQuery] = useState('');
  const wanted = query.trim().toLocaleLowerCase(locale);
  const shown = (entries ?? []).filter((entry) => `${entry.title} ${entry.text} ${entry.author}`.toLocaleLowerCase(locale).includes(wanted));
  return (
    <BenchCard id="gallery" icon={<Users size={18} strokeWidth={1.6} />} title={say('title')} note={say('note')} wide>
      <div className="nl-gallery" data-testid="gallery" data-count={entries?.length ?? ''}>
        {!entries && <p>{say('intro')}</p>}
        <div className="nl-gallery__bar">
          {entries && entries.length > 5 && <input className="nl-input" value={query} aria-label={say('search')} placeholder={say('search')} onChange={(event) => setQuery(event.target.value)} />}
          <Button variant={entries ? 'ghost' : 'primary'} icon={busy ? <LoaderCircle {...ICON_SMALL} /> : <RefreshCw {...ICON_SMALL} />} disabled={busy} data-testid="gallery-fetch" onClick={() => void loadGallery()}>
            {say(entries ? 'again' : 'fetch')}
          </Button>
        </div>
        {problem && (
          <p className="nl-task__wrong" role="status" data-testid="gallery-problem">
            {trouble(problem)}
          </p>
        )}
        {entries && entries.length === 0 && <p>{say('empty')}</p>}
        <ul>
          {shown.map((entry) => (
            <li key={entry.id} data-testid={`gallery-${entry.id}`}>
              <div>
                <strong>{entry.title}</strong>
                {entry.text && <p>{entry.text}</p>}
                <small>
                  {say('by', { author: entry.author, date: entry.date })}
                  {entry.likes > 0 && (
                    <span>
                      <Heart size={12} strokeWidth={1.8} />
                      {entry.likes}
                    </span>
                  )}
                </small>
              </div>
              <Button variant="secondary" icon={<FolderOpen {...ICON_SMALL} />} data-testid={`gallery-open-${entry.id}`} onClick={() => void openCode(entry.code)}>
                {say('open')}
              </Button>
            </li>
          ))}
        </ul>
        <Submit />
      </div>
    </BenchCard>
  );
}

function Submit() {
  const say = useTexts(TEXT);
  const name = useSession((state) => state.document?.name ?? null);
  const description = useSession((state) => state.document?.metadata?.description ?? '');
  const [title, setTitle] = useState<string | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [sent, setSent] = useState<'whole' | 'paste' | null>(null);
  if (name === null) return <p className="nl-task__note">{say('none')}</p>;
  const send = async (): Promise<void> => {
    const code = await currentCode();
    if (!code) return;
    const { url, complete } = submissionUrl({ title: title ?? name, text: text ?? description, code });
    if (!complete) copyText(code);
    const opened = await bridge.app.openGallerySubmission(url);
    if (opened.ok) setSent(complete ? 'whole' : 'paste');
  };
  return (
    <details className="nl-gallery__mine" data-testid="gallery-mine">
      <summary>{say('mine')}</summary>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <label>
          {say('name')}
          <input className="nl-input" value={title ?? name} maxLength={80} data-testid="gallery-title" onChange={(event) => setTitle(event.target.value)} />
        </label>
        <label>
          {say('text')}
          <textarea className="nl-input" rows={3} value={text ?? description} maxLength={1000} data-testid="gallery-text" onChange={(event) => setText(event.target.value)} />
        </label>
        <Button variant="secondary" type="submit" icon={<ExternalLink {...ICON_SMALL} />} disabled={(title ?? name).trim() === ''} data-testid="gallery-submit">
          {say('submit')}
        </Button>
      </form>
      {sent && (
        <p className="nl-task__hint" role="status" data-testid="gallery-sent" data-complete={sent === 'whole'}>
          {say(sent)}
        </p>
      )}
    </details>
  );
}
