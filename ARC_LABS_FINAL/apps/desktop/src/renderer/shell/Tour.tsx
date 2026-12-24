import { ArrowRight, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createStore } from '@notreda/core/src/core/store/createStore';
import { useStore } from '../app/hooks';
import { setWorkspace, togglePanel, updateSettings } from '../app/services';
import { panelOpen, settingsStore, uiStore } from '../app/stores';
import { useTexts } from '../tools/texts';
import { Button, IconButton } from '../ui/controls';
import { ICON_SMALL } from '../ui/icons';

const TEXT = {
  label: ['Kısa tanıtım', 'Short tour'],
  parts: ['1. Parçalar burada', '1. The parts are here'],
  partsText: ['Bir parçayı tutup tezgâha sürükleyin. Aradığınızı üstteki kutuya yazabilirsiniz.', 'Drag a part onto the bench. Type in the box above to find one.'],
  bench: ['2. Tezgâh', '2. The bench'],
  benchText: ['Parçaları sürükleyerek yerleştirin. Sağ tuşla çevirin, tekerlekle yaklaşın; sağ tıkla işlemler menüsü açılır.', 'Place parts by dragging. Turn with the right button, zoom with the wheel; a right click opens a menu.'],
  wire: ['3. Kablo', '3. Wires'],
  wireText: ['Bu araçla önce bir deliğe ya da bacağa, sonra ötekine tıklayın. Kablo kendiliğinden çizilir.', 'With this tool click one hole or pin, then the other. The wire draws itself.'],
  run: ['4. Çalıştır', '4. Run'],
  runText: ['Devre gerçek gibi çalışır: LED yanar, akım kablolarda görünür, sınırı aşan parça yanar.', 'The circuit works as a real one: LEDs light, the current shows on the wires, an overloaded part burns.'],
  views: ['5. Aynı devre, beş bakış', '5. One circuit, five views'],
  viewsText: ['Şema ve baskı devre bu devreden kendiliğinden çıkar.', 'The schematic and the circuit board come from this circuit by themselves.'],
  tools: ['6. Araçlar', '6. Tools'],
  toolsText: ['Dersler, bulmacalar, robot pisti, montaj kılavuzu… Takılınca “Devremde ne yanlış?” ile başlayın.', 'Lessons, puzzles, a robot track, an assembly guide … When you are stuck, begin with “What is wrong with my circuit?”.'],
  next: ['İleri', 'Next'],
  done: ['Başla', 'Start'],
  skip: ['Turu kapat', 'Close the tour'],
} as const;

/** What a step points at. A step whose place is not on the screen is left out. */
const STEPS = [
  { id: 'parts', target: '.nl-library, [data-testid="library-search"]' },
  { id: 'bench', target: '.nl-viewport__surface' },
  { id: 'wire', target: '[data-testid="tool-wire"]' },
  { id: 'run', target: '[data-testid="toolbar-sim-start"]' },
  { id: 'views', target: '.nl-tabs' },
  { id: 'tools', target: '[data-testid="toolbar-tools"]' },
] as const;

const tourStore = createStore<{ step: number | null }>({ step: null });

/** Shows the tour from its beginning; also from the Help menu. */
export function startTour(): void {
  if (uiStore.getState().screen !== 'workspace') return;
  setWorkspace('design3d');
  uiStore.setState({ benchCard: null, leftTab: 'library' });
  if (!panelOpen(uiStore.getState(), 'left')) togglePanel('left');
  tourStore.setState({ step: 0 });
}

function endTour(): void {
  tourStore.setState({ step: null });
  if (!settingsStore.getState().settings.learning.tourSeen) void updateSettings({ learning: { tourSeen: true } });
}

const find = (index: number): HTMLElement | null => {
  const step = STEPS[index];
  const element = step ? document.querySelector<HTMLElement>(step.target) : null;
  return element && element.getClientRects().length > 0 ? element : null;
};

function go(index: number, direction: 1 | -1): void {
  let next = index;
  while (next >= 0 && next < STEPS.length && !find(next)) next += direction;
  if (next >= STEPS.length) endTour();
  else if (next >= 0) tourStore.setState({ step: next });
}

const GAP = 14;
const EDGE = 12;

/** Six steps through the window: the place lights up, a card beside it says what it is for. */
export function Tour() {
  const say = useTexts(TEXT);
  const step = useStore(tourStore, (state) => state.step);
  const screen = useStore(uiStore, (state) => state.screen);
  const workspace = useStore(uiStore, (state) => state.workspace);
  const dialog = useStore(uiStore, (state) => state.dialog);
  const seen = useStore(settingsStore, (state) => state.settings.learning.tourSeen);
  const card = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<DOMRect | null>(null);
  const [size, setSize] = useState({ width: 300, height: 150 });

  // The first project that is opened begins with the tour.
  useEffect(() => {
    if (seen || screen !== 'workspace' || workspace !== 'design3d' || dialog) return undefined;
    const timer = window.setTimeout(startTour, 700);
    return () => window.clearTimeout(timer);
  }, [seen, screen, workspace, dialog]);
  useEffect(() => {
    if (screen !== 'workspace' && step !== null) tourStore.setState({ step: null });
  }, [screen, step]);

  useLayoutEffect(() => {
    if (step === null) return undefined;
    const measure = (): void => setPlace(find(step)?.getBoundingClientRect() ?? null);
    measure();
    // Panels slide and the bench loads: the light follows its place.
    const timer = window.setInterval(measure, 250);
    window.addEventListener('resize', measure);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('resize', measure);
    };
  }, [step]);
  // The card exists once its place was found.
  const shown = place !== null;
  useLayoutEffect(() => {
    if (step === null || !card.current) return;
    const { offsetWidth: width, offsetHeight: height } = card.current;
    setSize({ width, height });
    card.current.focus();
  }, [step, shown]);

  const current = step === null ? undefined : STEPS[step];
  if (step === null || !current || !place) return null;
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') endTour();
    else if (event.key === 'ArrowRight') go(step + 1, 1);
    else if (event.key === 'ArrowLeft') go(step - 1, -1);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };
  // Beside the place when there is room, else below, else inside it.
  const { innerWidth, innerHeight } = window;
  const right = place.right + GAP + size.width + EDGE <= innerWidth;
  const below = place.bottom + GAP + size.height + EDGE <= innerHeight;
  const left = right && place.width < innerWidth / 2 ? place.right + GAP : below ? place.left + place.width / 2 - size.width / 2 : place.left + place.width / 2 - size.width / 2;
  const top = right && place.width < innerWidth / 2 ? place.top : below ? place.bottom + GAP : place.top + place.height / 2 - size.height / 2;
  const clamp = (value: number, most: number): number => Math.round(Math.min(Math.max(EDGE, value), Math.max(EDGE, most)));
  const last = STEPS.slice(step + 1).every((_, offset) => !find(step + 1 + offset));
  return (
    <div className="nl-tour" data-testid="tour" data-step={current.id}>
      <div className="nl-tour__light" style={{ left: place.left - 5, top: place.top - 5, width: place.width + 10, height: place.height + 10 }} />
      <div ref={card} className="nl-tour__card" role="dialog" aria-modal="true" aria-label={say('label')} tabIndex={-1} onKeyDown={onKeyDown} style={{ left: clamp(left, innerWidth - size.width - EDGE), top: clamp(top, innerHeight - size.height - EDGE) }}>
        <header>
          <strong>{say(current.id)}</strong>
          <IconButton label={say('skip')} icon={<X {...ICON_SMALL} />} data-testid="tour-skip" onClick={endTour} />
        </header>
        <p>{say(`${current.id}Text`)}</p>
        <footer>
          <span aria-hidden="true">
            {STEPS.map((entry, index) => (
              <i key={entry.id} className={index === step ? 'is-active' : ''} />
            ))}
          </span>
          <Button variant="primary" icon={<ArrowRight {...ICON_SMALL} />} data-testid="tour-next" onClick={() => (last ? endTour() : go(step + 1, 1))}>
            {say(last ? 'done' : 'next')}
          </Button>
        </footer>
      </div>
    </div>
  );
}
