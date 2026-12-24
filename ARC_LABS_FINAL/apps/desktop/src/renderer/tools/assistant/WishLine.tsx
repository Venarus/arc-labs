import { ArrowRight, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { describeCircuit } from '../../../integration/assistant/describe';
import { useStore, useT } from '../../app/hooks';
import { libraryStore, uiStore } from '../../app/stores';
import { Button } from '../../ui/controls';
import { ICON_SMALL } from '../../ui/icons';
import { useTexts } from '../texts';
import { assistantStore, buildMade } from './assistantLive';

const TEXT = {
  ask: ['Ne yapmak istersiniz?', 'What would you like to build?'],
  placeholder: ['Yazın, kuralım: karanlıkta yanan lamba yap', 'Write it, we build it: a lamp that comes on in the dark'],
  build: ['Kur', 'Build'],
  lost: ['Bunu anlayamadım. Ne ölçüleceğini ve ne çalışacağını yazın: “sıcaklık 30 dereceyi geçince fan çalışsın” gibi.', 'I did not understand this. Say what is measured and what shall work: “run a fan above 30 degrees”.'],
} as const;

/** One line on the start page: a sentence becomes a circuit on the bench (see DescribeCard). */
export function WishLine() {
  const { language } = useT();
  const say = useTexts(TEXT);
  const ready = useStore(libraryStore, (state) => state.byId.size > 0);
  const [wish, setWish] = useState('');
  const [lost, setLost] = useState(false);

  const build = async (): Promise<void> => {
    const proposal = describeCircuit(wish, language === 'en' ? 'en' : 'tr');
    setLost(!proposal);
    if (!proposal) return;
    assistantStore.setState({ sentence: wish, made: { proposal, from: 'text', offline: true, projectId: null } });
    if (await buildMade()) uiStore.setState({ benchCard: 'describe' });
  };

  return (
    <form
      className="nl-wish"
      onSubmit={(event) => {
        event.preventDefault();
        if (wish.trim() !== '') void build();
      }}
    >
      <label htmlFor="wish">{say('ask')}</label>
      <div>
        <Sparkles size={18} strokeWidth={1.5} />
        <input
          id="wish"
          value={wish}
          maxLength={300}
          placeholder={say('placeholder')}
          data-testid="welcome-wish"
          onChange={(event) => {
            setWish(event.target.value);
            setLost(false);
          }}
        />
        <Button variant="primary" type="submit" icon={<ArrowRight {...ICON_SMALL} />} disabled={wish.trim() === '' || !ready} data-testid="welcome-wish-build">
          {say('build')}
        </Button>
      </div>
      {lost && (
        <p role="status" data-testid="welcome-wish-lost">
          {say('lost')}
        </p>
      )}
    </form>
  );
}
