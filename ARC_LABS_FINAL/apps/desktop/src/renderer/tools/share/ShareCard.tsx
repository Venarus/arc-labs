import { Check, Copy, FolderOpen, Link, Link2, Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import { appLink, webLink } from '@notreda/core/src/core/project/shareCode';
import { actions } from '../../app/actions';
import { useSession, useStore } from '../../app/hooks';
import { libraryStore } from '../../app/stores';
import { Button } from '../../ui/controls';
import { ICON_SMALL } from '../../ui/icons';
import { BenchCard } from '../BenchCard';
import { useTexts } from '../texts';
import { copyText, currentCode, openCode, readLink } from './shareLive';

const TEXT = {
  title: ['Bağlantıyla paylaş', 'Share by link'],
  note: ['Devrenin tamamı bağlantının içindedir; hiçbir sunucuya yüklenmez. Bağlantıyı alan herkes devreyi ve kodunu görür.', 'The whole circuit is inside of the link; nothing is uploaded to a server. Everybody who has the link sees the circuit and its code.'],
  give: ['Bu devreyi gönderin', 'Send this circuit'],
  web: ['Tarayıcı bağlantısını kopyala', 'Copy the link for a browser'],
  webText: ['Uygulama kurulu olmasa da açılır.', 'Opens without the application.'],
  app: ['Uygulama bağlantısını kopyala', 'Copy the link for the application'],
  appText: ['Arc Labs kurulu bilgisayarda doğrudan uygulamada açılır.', 'Opens in Arc Labs where it is installed.'],
  copied: ['Kopyalandı', 'Copied'],
  file: ['Proje dosyası olarak kaydet', 'Save as a project file'],
  size: ['Bağlantı {count} karakter.', 'The link has {count} characters.'],
  long: ['Bağlantı {count} karakter: bazı sohbet programları bu kadar uzununu keser. Büyük devrelerde proje dosyasını gönderin.', 'The link has {count} characters: some chat programs cut it. Send the project file for large circuits.'],
  take: ['Size gelen devreyi açın', 'Open a circuit you were sent'],
  paste: ['Bağlantıyı ya da kodu buraya yapıştırın', 'Paste the link or the code here'],
  open: ['Aç', 'Open'],
  nothing: ['Bu metinde bir Arc Labs devresi yok.', 'There is no Arc Labs circuit in this text.'],
} as const;

const COMFORTABLE = 6000;

export function ShareCard() {
  const say = useTexts(TEXT);
  const project = useSession((state) => state.document);
  const ready = useStore(libraryStore, (state) => state.available);
  const [code, setCode] = useState<string | null>(null);
  const [copied, setCopied] = useState<'web' | 'app' | null>(null);
  const [pasted, setPasted] = useState('');
  const [wrong, setWrong] = useState(false);
  useEffect(() => {
    let current = true;
    setCopied(null);
    void currentCode().then((made) => current && setCode(made));
    return () => {
      current = false;
    };
  }, [project, ready]);
  const copy = (kind: 'web' | 'app'): void => {
    if (code && copyText(kind === 'web' ? webLink(code) : appLink(code))) setCopied(kind);
  };
  const open = (): void => {
    const found = readLink(pasted);
    setWrong(found === null);
    if (found) void openCode(found).then((done) => done && setPasted(''));
  };
  const length = code ? webLink(code).length : 0;
  return (
    <BenchCard id="share" icon={<Link size={18} strokeWidth={1.6} />} title={say('title')} note={say('note')} wide>
      <div className="nl-share" data-testid="share" data-length={length}>
        {project && (
        <section>
          <h3>{say('give')}</h3>
          {(['web', 'app'] as const).map((kind) => (
            <button key={kind} type="button" className="nl-share__choice" disabled={!code} data-testid={`share-${kind}`} onClick={() => copy(kind)}>
              {copied === kind ? <Check size={18} strokeWidth={1.7} /> : kind === 'web' ? <Link2 size={18} strokeWidth={1.5} /> : <Copy size={18} strokeWidth={1.5} />}
              <span>
                <strong>{say(copied === kind ? 'copied' : kind)}</strong>
                <small>{say(`${kind}Text`)}</small>
              </span>
            </button>
          ))}
          <p className="nl-task__note">{length > COMFORTABLE ? say('long', { count: length }) : length > 0 ? say('size', { count: length }) : ''}</p>
          <Button variant="ghost" icon={<Save {...ICON_SMALL} />} onClick={actions.saveAs}>
            {say('file')}
          </Button>
        </section>
        )}
        <section>
          <h3>{say('take')}</h3>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              open();
            }}
          >
            <textarea
              className="nl-input"
              rows={3}
              value={pasted}
              spellCheck={false}
              aria-label={say('paste')}
              placeholder={say('paste')}
              data-testid="share-paste"
              onChange={(event) => {
                setPasted(event.target.value);
                setWrong(false);
              }}
            />
            <Button variant="primary" type="submit" icon={<FolderOpen {...ICON_SMALL} />} disabled={pasted.trim() === ''} data-testid="share-open">
              {say('open')}
            </Button>
          </form>
          {wrong && (
            <p className="nl-task__wrong" role="status" data-testid="share-wrong">
              {say('nothing')}
            </p>
          )}
        </section>
      </div>
    </BenchCard>
  );
}
