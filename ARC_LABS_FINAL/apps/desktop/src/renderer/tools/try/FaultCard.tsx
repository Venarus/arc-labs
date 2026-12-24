import { SearchX } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createStore } from '@notreda/core/src/core/store/createStore';
import { damageStore, setExercise } from '../../../integration/simulation/damage';
import { faultsOf, isFound, isNoticeable, possibleFaults, type HiddenFault } from '../../../integration/simulation/faultGame';
import { useSession, useStore, useT } from '../../app/hooks';
import { resolveDefinition, session, setSelection } from '../../app/services';
import { uiStore } from '../../app/stores';
import { Button } from '../../ui/controls';
import { BenchCard } from '../BenchCard';
import { computeHidden } from '../headlessEngine';
import { useTexts } from '../texts';

const TEXT = {
  title: ['Arıza bulma', 'Fault finding'],
  intro: ['Devrenize gizli bir arıza eklenir: kopuk bir kablo ya da bozuk bir parça. Çizimde görünmez; devreyi çalıştırın, ölçün ve bulun.', 'A hidden fault is put into your circuit: a broken wire or a dead part. You cannot see it; run the circuit, measure and find it.'],
  start: ['Arıza ekle', 'Hide a fault'],
  choosing: ['Arıza yerleştiriliyor…', 'Hiding a fault…'],
  none: ['Bu devreye bulunabilecek bir arıza eklenemedi. Çalışan bir devre açın: LED, direnç ve birkaç kablo yeter.', 'No fault that can be found fits this circuit. Open one that works: an LED, a resistor and some wires will do.'],
  how: ['Gerilimleri ve parça akımlarını okuyun. Şüphelendiğiniz parçayı ya da kabloyu seçip düğmeye basın.', 'Read voltages and currents. Select the part or wire you suspect and press the button.'],
  claim: ['Arıza burada: {name}', 'The fault is here: {name}'],
  choose: ['Bir parça ya da kablo seçin', 'Select a part or a wire'],
  wrong: ['Orası sağlam. {count}. deneme.', 'That one is fine. Attempt {count}.'],
  hint: ['İpucu', 'Hint'],
  hintCut: ['Bir kablo içinden kopuk: iki ucunda farklı gerilim var.', 'A wire is broken inside: its ends have different voltages.'],
  hintOpen: ['Bir parça artık akım geçirmiyor.', 'A part lets no current through any more.'],
  hintShorted: ['Bir parçanın içi kısa devre: üzerinde hiç gerilim yok.', 'A part is shorted inside: there is no voltage across it.'],
  reveal: ['Göster', 'Show it'],
  found: ['Buldunuz! {count} denemede.', 'You found it, in {count} attempts.'],
  revealed: ['Arıza buradaydı: {name}', 'The fault was here: {name}'],
  again: ['Yeni arıza', 'Another fault'],
  end: ['Devreyi onar', 'Repair the circuit'],
  wire: ['kablo {from} – {to}', 'wire {from} – {to}'],
} as const;

interface Game {
  fault: HiddenFault | null;
  attempts: number;
  hint: boolean;
  state: 'idle' | 'choosing' | 'none' | 'playing' | 'found' | 'revealed';
}

const IDLE: Game = { fault: null, attempts: 0, hint: false, state: 'idle' };
const gameStore = createStore<Game>(IDLE);

function endGame(): void {
  setExercise(null);
  gameStore.setState(IDLE);
}

/** Puts a fault into the circuit whose effect can be measured. */
async function hideFault(): Promise<void> {
  const project = session.getDocument();
  if (!project) return;
  setExercise(null);
  gameStore.setState({ ...IDLE, state: 'choosing' });
  const candidates = possibleFaults(project, resolveDefinition)
    .map((fault) => ({ fault, order: Math.random() }))
    .sort((a, b) => a.order - b.order)
    .slice(0, 24);
  try {
    const sound = await computeHidden(project);
    for (const { fault } of candidates) {
      const broken = await computeHidden(project, { faults: faultsOf(fault) }).catch(() => null);
      if (session.getDocument()?.id !== project.id) return endGame();
      if (!broken || !isNoticeable(sound, broken)) continue;
      setExercise(faultsOf(fault));
      gameStore.setState({ ...IDLE, fault, state: 'playing' });
      return;
    }
  } catch {
    // The circuit itself cannot be computed: there is nothing to compare a fault with.
  }
  gameStore.setState({ ...IDLE, state: 'none' });
}

export function FaultCard() {
  const say = useTexts(TEXT);
  useT();
  const game = useStore(gameStore, (state) => state);
  const selection = useStore(uiStore, (state) => state.selection);
  const project = useSession((state) => state.document);
  const exercise = useStore(damageStore, (state) => state.exercise);
  const [verdict, setVerdict] = useState(false);
  useEffect(() => setVerdict(false), [selection]);
  const projectId = project?.id;
  // Another circuit was opened, or the faulty part was taken out: the game is over.
  useEffect(() => {
    const { fault } = gameStore.getState();
    if (!fault) return;
    const exists = fault.kind === 'cut' ? project?.wires.some((wire) => wire.id === fault.id) : project?.components.some((component) => component.id === fault.id);
    if (!exists) endGame();
  }, [projectId, project?.components, project?.wires, project]);

  const nameOf = (kind: string, id: string): string => {
    const part = (componentId: string): string => project?.components.find((component) => component.id === componentId)?.reference ?? '?';
    if (kind !== 'wire') return part(id);
    const wire = project?.wires.find((entry) => entry.id === id);
    return wire ? say('wire', { from: `${part(wire.from.componentId)}.${wire.from.pinId}`, to: `${part(wire.to.componentId)}.${wire.to.pinId}` }) : '?';
  };
  const { fault, state } = game;
  const faultName = fault ? nameOf(fault.kind === 'cut' ? 'wire' : 'component', fault.id) : '';
  const pickable = selection !== null && (selection.kind === 'wire' || selection.kind === 'component');
  const show = (): void => {
    if (fault) setSelection({ kind: fault.kind === 'cut' ? 'wire' : 'component', id: fault.id });
  };
  return (
    <BenchCard id="faults" icon={<SearchX size={18} strokeWidth={1.6} />} title={say('title')}>
      <div className="nl-homework" data-testid="fault-game" data-state={state} data-attempts={game.attempts} data-active={exercise !== null}>
        {state === 'idle' && <p>{say('intro')}</p>}
        {state === 'none' && <p className="nl-task__note">{say('none')}</p>}
        {(state === 'idle' || state === 'none' || state === 'choosing') && (
          <div className="nl-card__actions">
            <Button variant="primary" disabled={state === 'choosing'} data-testid="fault-start" onClick={() => void hideFault()}>
              {say(state === 'choosing' ? 'choosing' : 'start')}
            </Button>
          </div>
        )}
        {state === 'playing' && fault && (
          <>
            <p>{say('how')}</p>
            <div className="nl-card__actions">
              <Button
                variant="primary"
                disabled={!pickable}
                data-testid="fault-claim"
                onClick={() => {
                  if (isFound(fault, selection)) {
                    gameStore.setState({ attempts: game.attempts + 1, state: 'found' });
                  } else {
                    gameStore.setState({ attempts: game.attempts + 1 });
                    setVerdict(true);
                  }
                }}
              >
                {pickable && selection ? say('claim', { name: nameOf(selection.kind, selection.id) }) : say('choose')}
              </Button>
              <Button variant="secondary" data-testid="fault-hint" onClick={() => gameStore.setState({ hint: true })}>
                {say('hint')}
              </Button>
              <Button
                variant="secondary"
                data-testid="fault-reveal"
                onClick={() => {
                  gameStore.setState({ state: 'revealed' });
                  show();
                }}
              >
                {say('reveal')}
              </Button>
            </div>
            {verdict && (
              <p className="nl-task__wrong" role="alert">
                {say('wrong', { count: game.attempts })}
              </p>
            )}
            {game.hint && <p className="nl-task__hint">{say(fault.kind === 'cut' ? 'hintCut' : fault.kind === 'open' ? 'hintOpen' : 'hintShorted')}</p>}
          </>
        )}
        {(state === 'found' || state === 'revealed') && (
          <>
            <p className="nl-battery__answer" data-testid="fault-over">
              {state === 'found' ? say('found', { count: game.attempts }) : say('revealed', { name: faultName })}
            </p>
            <div className="nl-card__actions">
              <Button variant="primary" data-testid="fault-again" onClick={() => void hideFault()}>
                {say('again')}
              </Button>
              <Button variant="secondary" data-testid="fault-end" onClick={endGame}>
                {say('end')}
              </Button>
            </div>
          </>
        )}
      </div>
    </BenchCard>
  );
}
