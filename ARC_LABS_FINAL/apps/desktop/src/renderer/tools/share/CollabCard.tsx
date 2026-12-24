import { Check, Copy, LoaderCircle, LocateFixed, LogOut, UserPlus, UsersRound } from 'lucide-react';
import { useState } from 'react';
import type { CollabInvitation } from '@notreda/core/src/shared/ipc';
import type { Person } from '../../../integration/collab/sync';
import { useSession, useStore } from '../../app/hooks';
import { setSelection } from '../../app/services';
import { Button, IconButton } from '../../ui/controls';
import { ICON_SMALL } from '../../ui/icons';
import { BenchCard } from '../BenchCard';
import { useTexts } from '../texts';
import { collabStore, joinTogether, leaveTogether, openTogether } from './collabLive';
import { SHARING_TEXT } from './GalleryCard';
import { copyText } from './shareLive';

const TEXT = {
  title: ['Birlikte çalış', 'Work together'],
  note: [
    'Aynı ağdaki bilgisayarlar arasında, sunucu olmadan ve şifreli çalışır. Simülasyonu herkes kendi bilgisayarında çalıştırır. İki kişi aynı değeri aynı anda değiştirirse son değişiklik kalır.',
    'Works between computers on the same network, without a server and encrypted. Everybody runs the simulation on their own computer. When two people change the same value at once, the last change stays.',
  ],
  name: ['Adınız', 'Your name'],
  invite: ['Tezgâhımı aç', 'Open my bench'],
  inviteText: ['Bir kod alırsınız; arkadaşınız onunla bu devreye katılır.', 'You get a code; with it others join this circuit.'],
  needs: ['Önce paylaşacağınız devreyi açın.', 'Open the circuit you want to share first.'],
  join: ['Arkadaşımın tezgâhına katıl', 'Join a bench'],
  address: ['Adres', 'Address'],
  code: ['Kod', 'Code'],
  go: ['Katıl', 'Join'],
  joining: ['Bağlanıyor…', 'Connecting…'],
  give: ['Arkadaşınıza bunları verin', 'Give this to the others'],
  copy: ['İkisini de kopyala', 'Copy both'],
  copied: ['Kopyalandı', 'Copied'],
  copyText: ['Arc Labs · Birlikte çalış\nAdres: {address}\nKod: {code}', 'Arc Labs · Work together\nAddress: {address}\nCode: {code}'],
  more: ['Bu adres olmazsa: {addresses}', 'If this address does not work: {addresses}'],
  firewall: ['Windows sorarsa “özel ağlara” izin verin. Okul ve misafir ağları bilgisayarların birbirini görmesini engelleyebilir.', 'Allow “private networks” when Windows asks. School and guest networks may keep computers from seeing each other.'],
  here: ['Tezgâhtakiler', 'At the bench'],
  you: ['siz', 'you'],
  host: ['Ev sahibi', 'Host'],
  guest: ['Konuk {id}', 'Guest {id}'],
  holds: ['{part} seçili', '{part} selected'],
  watching: ['bir şey seçmedi', 'nothing selected'],
  show: ['Seçtiği parçayı göster', 'Show the selected part'],
  alone: ['Katılan olunca burada görünür.', 'Those who join appear here.'],
  leave: ['Ayrıl', 'Leave'],
  close: ['Tezgâhı kapat', 'Close the bench'],
  ended: ['Bağlantı kapandı. Devrenin bir kopyası sizde kaldı.', 'The connection was closed. You keep a copy of the circuit.'],
} as const;

export function CollabCard() {
  const say = useTexts(TEXT);
  const { role, invitation } = useStore(collabStore, (state) => state);
  return (
    <BenchCard id="collab" icon={<UsersRound size={18} strokeWidth={1.6} />} title={say('title')} note={say('note')}>
      <div className="nl-collab" data-testid="collab" data-role={role ?? ''}>
        {role === null ? <Start /> : (
          <>
            {invitation && <Invitation invitation={invitation} />}
            <People />
            <Button variant="ghost" icon={<LogOut {...ICON_SMALL} />} data-testid="collab-leave" onClick={leaveTogether}>
              {say(role === 'host' ? 'close' : 'leave')}
            </Button>
          </>
        )}
      </div>
    </BenchCard>
  );
}

function Start() {
  const say = useTexts(TEXT);
  const trouble = useTexts(SHARING_TEXT);
  const { busy, problem, ended, name: known } = useStore(collabStore, (state) => state);
  const hasProject = useSession((state) => state.document !== null);
  const [name, setName] = useState(known);
  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  return (
    <>
      {ended && (
        <p className="nl-task__hint" role="status" data-testid="collab-ended">
          {say('ended')}
        </p>
      )}
      <label>
        {say('name')}
        <input className="nl-input" value={name} maxLength={40} data-testid="collab-name" onChange={(event) => setName(event.target.value)} />
      </label>
      <section>
        <Button variant="primary" icon={<UserPlus {...ICON_SMALL} />} disabled={busy || !hasProject} data-testid="collab-open" onClick={() => void openTogether(name)}>
          {say('invite')}
        </Button>
        <p>{say(hasProject ? 'inviteText' : 'needs')}</p>
      </section>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void joinTogether(name, address, code);
        }}
      >
        <h3>{say('join')}</h3>
        <label>
          {say('address')}
          <input className="nl-input" value={address} placeholder="192.168.1.20" spellCheck={false} data-testid="collab-address" onChange={(event) => setAddress(event.target.value)} />
        </label>
        <label>
          {say('code')}
          <input className="nl-input nl-collab__code" value={code} maxLength={12} spellCheck={false} data-testid="collab-code" onChange={(event) => setCode(event.target.value.toUpperCase())} />
        </label>
        <Button variant="secondary" type="submit" icon={busy ? <LoaderCircle {...ICON_SMALL} /> : <UsersRound {...ICON_SMALL} />} disabled={busy || address.trim() === '' || code.trim() === ''} data-testid="collab-join">
          {say(busy ? 'joining' : 'go')}
        </Button>
      </form>
      {problem && (
        <p className="nl-task__wrong" role="status" data-testid="collab-problem" data-problem={problem}>
          {trouble(problem)}
        </p>
      )}
    </>
  );
}

function Invitation({ invitation }: { invitation: CollabInvitation }) {
  const say = useTexts(TEXT);
  const [copied, setCopied] = useState(false);
  const [address = '', ...others] = invitation.addresses;
  return (
    <section className="nl-collab__invitation">
      <h3>{say('give')}</h3>
      <dl>
        <dt>{say('address')}</dt>
        <dd data-testid="collab-own-address">{address}</dd>
        <dt>{say('code')}</dt>
        <dd data-testid="collab-own-code">{`${invitation.code.slice(0, 4)} ${invitation.code.slice(4)}`}</dd>
      </dl>
      <Button variant="secondary" icon={copied ? <Check {...ICON_SMALL} /> : <Copy {...ICON_SMALL} />} onClick={() => setCopied(copyText(say('copyText', { address, code: invitation.code })))}>
        {say(copied ? 'copied' : 'copy')}
      </Button>
      {others.length > 1 && <p>{say('more', { addresses: others.slice(0, -1).join(', ') })}</p>}
      <p>{say('firewall')}</p>
    </section>
  );
}

function People() {
  const say = useTexts(TEXT);
  const { people, own, role } = useStore(collabStore, (state) => state);
  const components = useSession((state) => state.document?.components);
  const reference = (person: Person): string | null => components?.find((component) => component.id === person.selection)?.reference ?? null;
  return (
    <section>
      <h3>{say('here')}</h3>
      <ul data-testid="collab-people" data-count={people.length}>
        {people.map((person) => {
          const part = reference(person);
          const mine = person.id === own;
          return (
            <li key={person.id} data-testid={`collab-person-${person.id}`}>
              <i aria-hidden="true" data-person={person.id % 6} />
              <span>
                <strong>
                  {person.name || (person.id === 0 ? say('host') : say('guest', { id: person.id }))}
                  {mine && <em>{say('you')}</em>}
                </strong>
                <small>{part ? say('holds', { part }) : say('watching')}</small>
              </span>
              {part && !mine && <IconButton label={say('show')} icon={<LocateFixed {...ICON_SMALL} />} onClick={() => setSelection({ kind: 'component', id: person.selection as string })} />}
            </li>
          );
        })}
      </ul>
      {role === 'host' && people.length < 2 && <p>{say('alone')}</p>}
    </section>
  );
}
