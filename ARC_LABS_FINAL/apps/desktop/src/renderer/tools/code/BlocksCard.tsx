import { Blocks, Code, Play, Square, SquareTerminal, Trash2, Upload } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { countBlocks, duplicateBlock, eachBlock, findBlock, fits, insertBlock, makeBlock, MAX_BLOCKS, moveBlock, removeBlock, setSlot, type Block, type BlockProgram, type Place } from '../../../integration/blocks/program';
import { BLOCK_TYPES, CATEGORIES, CATEGORY_NAMES, specOf, type Category, type Slot } from '../../../integration/blocks/spec';
import { blocksPlan, firstProgram, freshBlock } from '../../../integration/blocks/start';
import { assembleCircuit } from '../../../integration/build/assemble';
import { companionStore } from '../../../integration/simulation/companion';
import { serialLines } from '../../../integration/simulation/serialLog';
import { serialStore } from '../../../integration/simulation/serialStore';
import { readSimulationSettings } from '../../../integration/simulation/settings';
import { boardsOf, type BoardPart } from '../../../integration/simulation/workbench/boards';
import { usesAround } from '../../../integration/simulation/workbench/circuitSketch';
import { highlightLine } from '../../../integration/simulation/workbench/highlight';
import { actions } from '../../app/actions';
import { useSession, useStore, useT } from '../../app/hooks';
import { projectController } from '../../app/projectController';
import { resolveDefinition, session, setWorkspace } from '../../app/services';
import { appInfoStore, libraryStore, simulationStore, uiStore } from '../../app/stores';
import { Button, Select } from '../../ui/controls';
import { ICON_SMALL } from '../../ui/icons';
import { BenchCard } from '../BenchCard';
import { useTexts } from '../texts';
import { BlockContext, BlockView, Ghost, StepList, type BlockActions } from './BlockView';
import { blocksOf, codeOf, storeBlocks } from './blocksLive';
import '../../../integration/simulation/workbench/code.css';
import '../../../styles/blocks.css';

const TEXT = {
  title: ['Bloklarla kodlama', 'Coding with blocks'],
  note: ['Bloklar Arduino koduna çevrilir ve karta yazılır. Elle yazılmış kod bloklara geri çevrilmez.', 'The blocks become Arduino code on the board. Code written by hand does not become blocks.'],
  noBoard: ['Bu devrede programlanabilir bir kart yok. Hazır bir devreyle başlayın ya da kütüphaneden bir Arduino ekleyin.', 'This circuit has no board that takes a program. Begin with a ready circuit or add an Arduino from the library.'],
  ready: ['Hazır devreyle başla', 'Begin with a ready circuit'],
  intro: ['Blokları sürükleyip yan yana dizin; karşılığı olan Arduino kodu altında yazılır.', 'Drag blocks together; the Arduino code they stand for is written below.'],
  replaces: ['Karttaki program ({name}) blokların yazdığı programla değişir. Geri Al ile dönebilirsiniz.', 'The program on the board ({name}) is replaced by the one of the blocks. Undo brings it back.'],
  begin: ['Bloklarla başla', 'Begin with blocks'],
  board: ['Kart', 'Board'],
  run: ['Çalıştır', 'Run'],
  stop: ['Durdur', 'Stop'],
  load: ['Karta yükle', 'Load onto the board'],
  setup: ['Başlarken bir kez', 'Once at the start'],
  loop: ['Sürekli tekrarla', 'Again and again'],
  emptyTest: ['koşul', 'test'],
  emptyList: ['blok sürükleyin', 'drag blocks here'],
  code: ['Arduino kodu', 'Arduino code'],
  serial: ['Seri ekran', 'Serial monitor'],
  silent: ['Kart henüz bir şey yazmadı. “Ekrana yaz” bloklarını kullanın.', 'The board has written nothing yet. Use the blocks of “Show”.'],
  openCode: ['Kod panelinde aç', 'Open in the code panel'],
  changed: ['Kod elle değiştirildi. Blokları kullanırsanız bu değişiklikler silinir.', 'The code was changed by hand. Using the blocks discards these changes.'],
  useBlocks: ['Blokları kullan', 'Use the blocks'],
  trash: ['Silmek için buraya bırakın', 'Drop here to remove'],
  noPlace: ['Bu blok bir boşluğa konur: sürükleyip bir bloğun boşluğuna bırakın.', 'This block fills a gap: drag it into the gap of a block.'],
  full: ['Bir programa en çok {count} blok sığar.', 'A program takes {count} blocks at most.'],
} as const;

const DRAG_START = 5;
const COALESCE = 'edit';

interface Drag {
  block: Block;
  /** Where it was taken from; null for a new one. */
  from: string | null;
  start: { x: number; y: number };
  grip: { x: number; y: number };
  x: number;
  y: number;
  active: boolean;
  place: Place | null;
  over: 'canvas' | 'palette' | null;
}

const inside = (box: DOMRect, x: number, y: number, reach = 0): boolean => x >= box.left - reach && x <= box.right + reach && y >= box.top - reach && y <= box.bottom + reach;

/** The place under a dragged block: a gap it fits, or the spot between two steps. */
function placeAt(canvas: HTMLElement, program: BlockProgram, block: Block, from: string | null, x: number, y: number): Place | null {
  const own = from ? canvas.querySelector(`[data-block="${from}"]`) : null;
  if (specOf(block.type).shape !== 'step') {
    let best: { size: number; place: Place } | null = null;
    for (const gap of canvas.querySelectorAll<HTMLElement>('[data-gap]')) {
      if (own?.contains(gap)) continue;
      const box = gap.getBoundingClientRect();
      if (!inside(box, x, y, 7)) continue;
      const [id, name] = (gap.dataset.gap as string).split(' ') as [string, string];
      const target = findBlock(program, id);
      const size = box.width * box.height;
      if (target && fits(block.type, (specOf(target.type).slots as Record<string, Slot>)[name]) && (!best || size < best.size)) best = { size, place: { kind: 'slot', block: id, slot: name } };
    }
    return best?.place ?? null;
  }
  let list: HTMLElement | null = null;
  for (const entry of canvas.querySelectorAll<HTMLElement>('[data-list]')) {
    if (own?.contains(entry)) continue;
    const box = entry.getBoundingClientRect();
    // Lists within lists come later in the document: the innermost one wins.
    if (y >= box.top - 8 && y <= box.bottom + 10 && x >= box.left - 14) list = entry;
  }
  if (!list) return null;
  for (const item of list.children) {
    const id = (item as HTMLElement).dataset.step;
    if (!id || id === from) continue;
    const box = item.getBoundingClientRect();
    if (y < box.top + box.height / 2) return { kind: 'list', list: list.dataset.list as string, before: id };
  }
  return { kind: 'list', list: list.dataset.list as string, before: null };
}

/** Where a press on the palette puts a block: behind the chosen step or at the end, a value into the first gap it fits. */
function placeByPress(program: BlockProgram, block: Block, selected: string | null): Place | null {
  const target = selected ? findBlock(program, selected) : null;
  if (specOf(block.type).shape !== 'step') {
    const slots = target ? (specOf(target.type).slots as Record<string, Slot>) : {};
    const name = Object.keys(slots).find((entry) => fits(block.type, slots[entry]) && typeof target?.slots[entry] === 'string');
    return target && name ? { kind: 'slot', block: target.id, slot: name } : null;
  }
  if (target?.body && target.body.length === 0) return { kind: 'list', list: `${target.id}.body`, before: null };
  const behind = (list: readonly Block[], name: string): Place | null => {
    const at = list.findIndex((entry) => entry.id === selected);
    if (at >= 0) return { kind: 'list', list: name, before: list[at + 1]?.id ?? null };
    for (const entry of list) {
      const found = behind(entry.body ?? [], `${entry.id}.body`) ?? behind(entry.other ?? [], `${entry.id}.other`);
      if (found) return found;
    }
    return null;
  };
  return behind(program.setup, 'setup') ?? behind(program.loop, 'loop') ?? { kind: 'list', list: 'loop', before: null };
}

function CodeView({ code, owners, active, onPoint, onPick }: { code: string; owners: readonly (string | null)[]; active: string | null; onPoint(block: string | null): void; onPick(block: string | null): void }) {
  const lines = code.replace(/\n$/, '').split('\n');
  const box = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (active) box.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  return (
    <pre ref={box} className="nl-code nl-blocks__code" data-testid="blocks-code" onPointerLeave={() => onPoint(null)}>
      {lines.map((line, index) => {
        const owner = owners[index] ?? null;
        return (
          <div key={index} data-active={owner !== null && owner === active} onPointerEnter={() => onPoint(owner)} onClick={() => onPick(owner)}>
            {line === '' ? '\u200b' : highlightLine(line).tokens.map((token, at) => (token.kind === 'plain' ? token.text : <span key={at} data-token={token.kind}>{token.text}</span>))}
          </div>
        );
      })}
    </pre>
  );
}

function SerialView({ boardId }: { boardId: string }) {
  const say = useTexts(TEXT);
  const log = useStore(serialStore, (state) => state.logs[boardId]);
  const lines = useMemo(() => (log ? serialLines(log.entries).slice(-200) : []), [log]);
  const box = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lines]);
  return lines.length === 0 ? (
    <p className="nl-task__note nl-blocks__silent">{say('silent')}</p>
  ) : (
    <pre ref={box} className="nl-blocks__serial" data-testid="blocks-serial">
      {lines.map((line) => line.text).join('\n')}
    </pre>
  );
}

function Workshop({ board, program, overwritten, picker }: { board: BoardPart; program: BlockProgram; overwritten: boolean; picker: ReactNode }) {
  const { language } = useT();
  const say = useTexts(TEXT);
  const lingo = language === 'en' ? 'en' : 'tr';
  const text = language === 'en' ? 1 : 0;
  const project = useSession((state) => state.document);
  const definitions = useStore(libraryStore, (state) => state.byId);
  const status = useStore(simulationStore, (state) => state.status);
  const [category, setCategory] = useState<Category>('pins');
  const [selected, setSelected] = useState<string | null>(null);
  const [marked, setMarked] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [lower, setLower] = useState<'code' | 'serial'>('code');
  const [loaded, setLoaded] = useState<string | null>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const palette = useRef<HTMLDivElement>(null);

  // `definitions` is a dependency on purpose: the parts are known once the library is there.
  const uses = useMemo(() => (project ? usesAround(project, board, lingo) : []), [project, board, lingo, definitions]);
  const { code, owners, problems } = useMemo(() => (project ? codeOf(project, board, uses, program, lingo) : { code: '', owners: [], problems: [] }), [project, board, uses, program, lingo]);
  const wrong = useMemo(() => new Map(problems.map((problem) => [problem.block, problem.text])), [problems]);
  const names = useMemo(() => {
    const found = new Set<string>();
    eachBlock(program, (block) => typeof block.slots.name === 'string' && ['set', 'change', 'count', 'get'].includes(block.type) && found.add(block.slots.name));
    return [...found];
  }, [program]);
  const samples = useMemo(() => BLOCK_TYPES.filter((type) => specOf(type).category === category).map((type) => freshBlock(type, board.info, uses, category === 'variables' && names[0] ? { name: names[0] } : {})), [category, board.info, uses, names]);
  const running = status === 'running' || status === 'paused';

  // The listeners of a drag outlive a drawing: they read what is current here.
  const latest = useRef({ program, uses, board, selected });
  latest.current = { program, uses, board, selected };
  const store = useCallback(
    (next: BlockProgram, coalesceKey?: string): void => {
      if (next === latest.current.program) return;
      if (countBlocks(next) > MAX_BLOCKS) {
        setHint(say('full', { count: MAX_BLOCKS }));
        return;
      }
      latest.current.program = next;
      setHint(null);
      storeBlocks(latest.current.board, latest.current.uses, next, lingo, coalesceKey);
    },
    [lingo, say],
  );

  useEffect(() => {
    if (!running) setLoaded(null);
  }, [running]);
  const run = (): void => {
    setLoaded(code);
    if (running) companionStore.setState({ run: companionStore.getState().run + 1 });
    else actions.startSimulation();
  };

  /* ---------------------------- drag and drop ---------------------------- */

  const press = (event: ReactPointerEvent, block: Block, from: string | null): void => {
    if (event.button !== 0) return;
    event.stopPropagation();
    const box = event.currentTarget.getBoundingClientRect();
    const start = { x: event.clientX, y: event.clientY };
    setDrag({ block, from, start, grip: { x: start.x - box.left, y: start.y - box.top }, ...start, active: false, place: null, over: null });
  };

  const pressed = drag !== null;
  const current = useRef(drag);
  current.current = drag;
  useEffect(() => {
    if (!pressed) return undefined;
    const move = (event: PointerEvent): void => {
      const now = current.current;
      if (!now) return;
      const [x, y] = [event.clientX, event.clientY];
      const active = now.active || Math.hypot(x - now.start.x, y - now.start.y) > DRAG_START;
      const overPalette = palette.current ? inside(palette.current.getBoundingClientRect(), x, y) : false;
      const overCanvas = canvas.current ? inside(canvas.current.getBoundingClientRect(), x, y) : false;
      // A step is placed by its upper left corner, where its words begin; a value by the pointer.
      const step = specOf(now.block.type).shape === 'step';
      const place = active && overCanvas && canvas.current ? placeAt(canvas.current, latest.current.program, now.block, now.from, step ? x - now.grip.x + 12 : x, step ? y - now.grip.y + 10 : y) : null;
      setDrag({ ...now, x, y, active, place, over: overPalette ? 'palette' : overCanvas ? 'canvas' : null });
    };
    const release = (): void => {
      const now = current.current;
      setDrag(null);
      if (!now) return;
      // The keys go to the blocks from now on, also after a press on the palette.
      canvas.current?.focus({ preventScroll: true });
      const { program: before } = latest.current;
      if (!now.active) {
        if (now.from) {
          setSelected(now.from);
          return;
        }
        const block = makeBlock(now.block.type, now.block.slots);
        const place = placeByPress(before, block, latest.current.selected);
        if (!place) setHint(say('noPlace'));
        else {
          store(insertBlock(before, block, place));
          setSelected(block.id);
        }
        return;
      }
      if (now.from && now.over === 'palette') {
        store(removeBlock(before, now.from));
        setSelected(null);
      } else if (now.place) {
        const block = now.from ? now.block : makeBlock(now.block.type, now.block.slots);
        store(now.from ? moveBlock(before, now.from, now.place) : insertBlock(before, block, now.place));
        setSelected(block.id);
      }
    };
    const cancel = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setDrag(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    window.addEventListener('keydown', cancel, true);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      window.removeEventListener('keydown', cancel, true);
    };
  }, [pressed, say, store]);

  const keys = (event: KeyboardEvent): void => {
    const typing = event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement;
    if (typing || !selected) return;
    if (event.key === 'Delete' || event.key === 'Backspace') {
      store(removeBlock(program, selected));
      setSelected(null);
    } else if (event.key.toLowerCase() === 'd' && (event.ctrlKey || event.metaKey)) {
      const { program: next, copy } = duplicateBlock(program, selected);
      store(next);
      if (copy) setSelected(copy);
    } else if (event.key === 'Escape') setSelected(null);
    else return;
    // The keys belong to the blocks: the part that is chosen on the bench stays.
    event.preventDefault();
    event.stopPropagation();
  };

  const drawing: BlockActions = {
    language: lingo,
    info: board.info,
    uses,
    selected,
    marked,
    place: drag?.active ? drag.place : null,
    dragged: drag?.active ? drag.from : null,
    problems: wrong,
    emptyTest: say('emptyTest'),
    emptyList: say('emptyList'),
    onPress: (event, block) => press(event, block, block.id),
    onSlot: (block, slot, value) => store(setSlot(latest.current.program, block, slot, value), `${COALESCE}:${block}:${slot}`),
  };

  return (
    <div className="nl-blocks" data-testid="blocks" data-board={board.reference} data-count={countBlocks(program)} data-problems={problems.length}>
      <div className="nl-blocks__bar">
        {picker}
        {running && loaded !== code && loaded !== null && (
          <Button variant="primary" icon={<Upload {...ICON_SMALL} />} data-testid="blocks-load" onClick={run}>
            {say('load')}
          </Button>
        )}
        {running ? (
          <Button variant="secondary" icon={<Square {...ICON_SMALL} fill="currentColor" />} data-testid="blocks-stop" onClick={actions.stopSimulation}>
            {say('stop')}
          </Button>
        ) : (
          <Button variant="primary" icon={<Play {...ICON_SMALL} fill="currentColor" />} disabled={overwritten} data-testid="blocks-run" onClick={run}>
            {say('run')}
          </Button>
        )}
      </div>
      {overwritten && (
        <p className="nl-blocks__changed" role="status">
          {say('changed')}
          <Button variant="secondary" data-testid="blocks-restore" onClick={() => storeBlocks(board, uses, program, lingo)}>
            {say('useBlocks')}
          </Button>
        </p>
      )}
      <BlockContext value={drawing}>
        <div className="nl-blocks__desk" inert={overwritten}>
          <div className="nl-blocks__palette" ref={palette} data-testid="blocks-palette" data-trash={Boolean(drag?.active && drag.from && drag.over === 'palette')}>
            <div className="nl-blocks__categories" role="tablist">
              {CATEGORIES.map((id) => (
                <button key={id} type="button" role="tab" aria-selected={category === id} data-category={id} data-testid={`blocks-category-${id}`} onClick={() => setCategory(id)}>
                  {CATEGORY_NAMES[id][text]}
                </button>
              ))}
            </div>
            <div className="nl-blocks__samples">
              {samples.map((block) => (
                <Sample key={block.type} block={block} onPress={(event) => press(event, block, null)} />
              ))}
            </div>
            {drag?.active && drag.from && (
              <p className="nl-blocks__trash">
                <Trash2 {...ICON_SMALL} /> {say('trash')}
              </p>
            )}
          </div>
          <div
            className="nl-blocks__canvas"
            ref={canvas}
            tabIndex={0}
            data-testid="blocks-canvas"
            onKeyDown={keys}
            onPointerDown={(event) => {
              if (event.target === event.currentTarget) setSelected(null);
            }}
          >
            {(['setup', 'loop'] as const).map((list) => (
              <section key={list} className="nl-blocks__hat" data-testid={`blocks-${list}`}>
                <h4>{say(list)}</h4>
                <StepList list={list} steps={program[list]} />
              </section>
            ))}
          </div>
        </div>
        {drag?.active && <Ghost block={drag.block} style={{ left: drag.x - drag.grip.x, top: drag.y - drag.grip.y }} />}
      </BlockContext>
      <datalist id="nl-block-names">
        {names.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      {hint && (
        <p className="nl-task__note" role="status" data-testid="blocks-hint">
          {hint}
        </p>
      )}
      <div className="nl-blocks__lower">
        <header>
          <button type="button" aria-pressed={lower === 'code'} data-testid="blocks-tab-code" onClick={() => setLower('code')}>
            <Code {...ICON_SMALL} /> {say('code')}
          </button>
          <button type="button" aria-pressed={lower === 'serial'} data-testid="blocks-tab-serial" onClick={() => setLower('serial')}>
            <SquareTerminal {...ICON_SMALL} /> {say('serial')}
          </button>
          <button
            type="button"
            className="nl-link"
            data-testid="blocks-open-code"
            onClick={() => {
              uiStore.setState({ simulationPanel: 'mcu', benchCard: null });
              setWorkspace('simulation');
            }}
          >
            {say('openCode')}
          </button>
        </header>
        {lower === 'code' ? (
          <CodeView
            code={code}
            owners={owners}
            active={selected}
            onPoint={setMarked}
            onPick={(block) => {
              if (block) setSelected(block);
            }}
          />
        ) : (
          <SerialView boardId={board.id} />
        )}
      </div>
    </div>
  );
}

/** A block of the palette: it is dragged as a whole, its gaps are filled on the canvas. */
function Sample({ block, onPress }: { block: Block; onPress(event: ReactPointerEvent): void }) {
  return (
    <div className="nl-blocks__sample" data-testid={`sample-${block.type}`} onPointerDownCapture={onPress}>
      <div inert>
        <BlockView block={block} />
      </div>
    </div>
  );
}

export function BlocksCard() {
  const { language } = useT();
  const say = useTexts(TEXT);
  const lingo = language === 'en' ? 'en' : 'tr';
  const project = useSession((state) => state.document);
  const definitions = useStore(libraryStore, (state) => state.byId);
  const version = useStore(appInfoStore, (state) => state.info?.version ?? '');
  const [chosen, setChosen] = useState<string | null>(null);
  const boards = useMemo(() => (project ? boardsOf(project) : []), [project, definitions]);
  const board = boards.find((entry) => entry.id === chosen) ?? boards[0];
  const icon = <Blocks size={18} strokeWidth={1.6} />;

  const begin = (part: BoardPart): void => {
    const document = session.getDocument();
    if (!document) return;
    const uses = usesAround(document, part, lingo);
    storeBlocks(part, uses, firstProgram(part.info, uses, lingo), lingo);
  };
  const beginReady = async (): Promise<void> => {
    const { project: ready } = assembleCircuit(blocksPlan(lingo), { appVersion: version, resolve: resolveDefinition });
    if (!(await projectController.openDocument(ready))) return;
    const [part] = boardsOf(ready);
    if (part) begin(part);
  };

  if (!project || !board) {
    return (
      <BenchCard id="blocks" icon={icon} title={say('title')} note={say('note')}>
        <div className="nl-robot__empty" data-testid="blocks-empty">
          <p>{say('noBoard')}</p>
          <Button variant="primary" data-testid="blocks-ready" onClick={() => void beginReady()}>
            {say('ready')}
          </Button>
        </div>
      </BenchCard>
    );
  }
  const found = blocksOf(project, board.id);
  const picker = boards.length > 1 ? <Select value={board.id} ariaLabel={say('board')} testId="blocks-board" options={boards.map((entry) => ({ value: entry.id, label: `${entry.reference} · ${entry.name}` }))} onChange={setChosen} /> : <span className="nl-blocks__board">{`${board.reference} · ${board.name}`}</span>;
  if (!found) {
    const settings = readSimulationSettings(project);
    const [sketch, firmware] = [settings.sketches[board.id], settings.firmware[board.id]];
    return (
      <BenchCard id="blocks" icon={icon} title={say('title')} note={say('note')}>
        <div className="nl-robot__empty" data-testid="blocks-empty">
          {picker}
          <p>{say('intro')}</p>
          {(sketch || firmware) && <p className="nl-task__note">{say('replaces', { name: firmware?.name ?? sketch?.name ?? '' })}</p>}
          <Button variant="primary" data-testid="blocks-begin" onClick={() => begin(board)}>
            {say('begin')}
          </Button>
        </div>
      </BenchCard>
    );
  }
  return (
    <BenchCard id="blocks" icon={icon} title={say('title')} note={say('note')} stage>
      <Workshop key={board.id} board={board} program={found.program} overwritten={found.overwritten} picker={picker} />
    </BenchCard>
  );
}
