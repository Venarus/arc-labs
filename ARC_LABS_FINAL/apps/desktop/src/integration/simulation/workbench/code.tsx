/**
 * Code: the program of a board - written here, opened from a file or taken from an example - and beside it
 * what the board writes back, what its pins are wired to and its compiled firmware. The same panel fills
 * the memory chips of the circuit.
 *
 * The text is kept in the project (settings.ts); the simulation engine compiles it. Nothing leaves the
 * computer and no toolchain is needed.
 */
import {
  ArrowLeft,
  Binary,
  Blocks,
  BookOpen,
  Bug,
  CircleCheck,
  CircleX,
  Cog,
  Cpu,
  FileCode2,
  FileUp,
  FlaskConical,
  FolderOpen,
  Lightbulb,
  LoaderCircle,
  MessageCircleQuestionMark,
  Monitor,
  Package,
  Play,
  Plug,
  Save,
  Square,
  SquareTerminal,
  Thermometer,
  ToggleRight,
  Trash2,
  TriangleAlert,
  Upload,
  Volume2,
  Wifi,
  WandSparkles,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Project } from '@notreda/shared';
import { ATMEGA328P_FLASH_BYTES, checkBoardSketch, isPython, parseIntelHex, type SketchBoardInfo, type SketchProblem } from '@notreda/simulation';
import { actions } from '../../../renderer/app/actions';
import { useSimpleView, useStore } from '../../../renderer/app/hooks';
import { session, setWorkspace } from '../../../renderer/app/services';
import { simulationStore, uiStore } from '../../../renderer/app/stores';
import { assistantStore } from '../../../renderer/tools/assistant/assistantLive';
import { Button, EmptyState, IconButton, Select } from '../../../renderer/ui/controls';
import { ICON } from '../../../renderer/ui/icons';
import { isMemoryText, MAX_FIRMWARE_CHARACTERS, MAX_SKETCH_CHARACTERS } from '../settings';
import { debugOf, debugStore, EMPTY_DEBUG, shiftBreakpoints, updateDebug } from '../debugging';
import { boardsOf, memoriesOf, wiredLabel, wiringOf, type BoardPart, type MemoryPart } from './boards';
import { sketchFromCircuit } from './circuitSketch';
import { CodeEditor, type CodeEditorHandle, type CodeMark } from './CodeEditor';
import type { Completion } from './completions';
import { saveTextFile, updateSettings, useProject, useRun, useService, useSettings, useTexts } from './environment';
import { DebugPanel, toggleBreakpoint } from './DebugPanel';
import { MemoryGauge } from './MemoryGauge';
import { SerialPanel } from './serial';
import { EXAMPLE_GROUPS, emptySketch, examplesFor, exampleSource, type ExampleGroup } from './sketches';
import type { StringKey } from './strings';
import './code.css';

/** The check waits until the typing pauses. */
const CHECK_DELAY_MS = 350;

type AsideTab = 'debug' | 'serial' | 'pins' | 'firmware';

/** Kept while the user visits other tabs or workspaces. */
const remembered: { part: string | null; aside: AsideTab } = { part: null, aside: 'serial' };

interface Message {
  text: string;
  tone: 'info' | 'error';
}

const GROUP_ICONS: Record<ExampleGroup, ReactNode> = {
  start: <Lightbulb {...ICON} />,
  input: <ToggleRight {...ICON} />,
  sensor: <Thermometer {...ICON} />,
  display: <Monitor {...ICON} />,
  motion: <Cog {...ICON} />,
  sound: <Volume2 {...ICON} />,
  network: <Wifi {...ICON} />,
  python: <FileCode2 {...ICON} />,
  advanced: <FlaskConical {...ICON} />,
};

/** A program needs time to pass: the circuit runs live, whatever analysis was chosen before. */
function runLive(project: Project): void {
  if (project.settings.simulation.analysis !== 'interactive') session.dispatch({ type: 'project/update-settings', simulation: { analysis: 'interactive' } });
  actions.startSimulation();
}

function storeSketch(boardId: string, name: string, source: string): void {
  updateSettings((current) => ({ ...current, sketches: { ...current.sketches, [boardId]: { name, source } } }), `sketch:${boardId}`);
}

/** Puts a new program on the board. It is what the board runs from now on, so compiled firmware makes room. */
function replaceSketch(boardId: string, name: string, source: string): void {
  // An operating point is one moment: the program would never be seen to run. Every run button starts it from now on.
  if (session.getDocument()?.settings.simulation.analysis === 'dc-operating-point') session.dispatch({ type: 'project/update-settings', simulation: { analysis: 'interactive' } });
  updateSettings((current) => {
    const { [boardId]: _firmware, ...firmware } = current.firmware;
    return { ...current, firmware, sketches: { ...current.sketches, [boardId]: { name, source } } };
  });
}

function removeFirmware(boardId: string): void {
  updateSettings((current) => {
    const { [boardId]: _removed, ...firmware } = current.firmware;
    return { ...current, firmware };
  });
}

function FileButton({ icon, accept, testId, onFile, children }: { icon: ReactNode; accept: string; testId: string; onFile(file: File): void; children: ReactNode }) {
  return (
    <label className="nl-button nl-button--secondary nl-sim-file">
      {icon}
      <span className="nl-button__label">{children}</span>
      <input
        type="file"
        accept={accept}
        data-testid={testId}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) onFile(file);
        }}
      />
    </label>
  );
}

/* ------------------------------------------------------------------ */
/* Compiled firmware                                                   */
/* ------------------------------------------------------------------ */

interface ExampleProgram {
  id: string;
  name: { tr: string; en: string };
  description: { tr: string; en: string };
  hex: string;
}

/** Accepts the text only when the loader of the emulator can read it. */
function checkedFirmware(text: string): { hex: string; size: number } {
  if (text.length > MAX_FIRMWARE_CHARACTERS) throw new Error(`> ${MAX_FIRMWARE_CHARACTERS}`);
  const image = parseIntelHex(text, { flashBytes: ATMEGA328P_FLASH_BYTES });
  return { hex: text, size: image.size };
}

/** The message belongs to the panel: a loaded program moves this section to another place of it. */
function FirmwareSection({ board, message, onMessage: setMessage }: { board: BoardPart; message: Message | null; onMessage(message: Message): void }) {
  const { s, locale } = useTexts();
  const service = useService();
  const settings = useSettings();
  const image = settings.firmware[board.id];
  const [examples, setExamples] = useState<ExampleProgram[]>([]);

  useEffect(() => {
    let cancelled = false;
    fetch(service.assetUrl('firmware/index.json'))
      .then((response) => (response.ok ? (response.json() as Promise<{ programs?: ExampleProgram[] }>) : Promise.reject(new Error(`HTTP ${response.status}`))))
      .then((index) => {
        if (!cancelled && Array.isArray(index.programs)) setExamples(index.programs);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [service]);

  const store = (name: string, text: string): void => {
    try {
      const { hex, size } = checkedFirmware(text);
      updateSettings((current) => ({ ...current, firmware: { ...current.firmware, [board.id]: { name, hex } } }));
      setMessage({ text: `${s('firmwareLoaded')}: ${name} (${size} ${s('bytes')})`, tone: 'info' });
    } catch (error) {
      setMessage({ text: `${s('firmwareInvalid')}: ${error instanceof Error ? error.message : String(error)}`, tone: 'error' });
    }
  };
  const known = image ? examples.find((example) => example.hex === image.name) : undefined;

  return (
    <section className="nl-code-firmware">
      <header>
        <Binary {...ICON} />
        <strong>{s('firmwareTitle')}</strong>
        <span className="nl-code-firmware__name" data-empty={!image}>
          {image ? image.name : s('noFirmware')}
        </span>
      </header>
      <p className="nl-sim-note">{known ? known.description[locale] : s('firmwareHint')}</p>
      <div className="nl-code-firmware__row">
        <Select
          value=""
          ariaLabel={s('exampleFirmware')}
          testId={`sim-mcu-example-${board.reference}`}
          options={[{ value: '', label: s('chooseExample') }, ...examples.map((example) => ({ value: example.id, label: example.name[locale] }))]}
          onChange={(exampleId) => {
            const example = examples.find((candidate) => candidate.id === exampleId);
            if (!example) return;
            fetch(service.assetUrl(`firmware/${example.hex}`))
              .then((response) => (response.ok ? response.text() : Promise.reject(new Error(`HTTP ${response.status}`))))
              .then((text) => store(example.hex, text))
              .catch((error: unknown) => setMessage({ text: error instanceof Error ? error.message : String(error), tone: 'error' }));
          }}
        />
        <FileButton
          icon={<FileUp {...ICON} />}
          accept=".hex,.ihex,text/plain"
          testId={`sim-mcu-file-${board.reference}`}
          onFile={(file) => {
            if (file.size > MAX_FIRMWARE_CHARACTERS) {
              setMessage({ text: s('firmwareInvalid'), tone: 'error' });
              return;
            }
            void file.text().then((text) => store(file.name, text));
          }}
        >
          {s('loadHex')}
        </FileButton>
        {image && <IconButton label={s('firmwareRemove')} icon={<Trash2 {...ICON} />} onClick={() => removeFirmware(board.id)} />}
      </div>
      {message && (
        <p className={`nl-sim-note${message.tone === 'error' ? ' nl-sim-warn' : ''}`} data-testid="sim-mcu-message">
          {message.text}
        </p>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Start page: what a board can be given                               */
/* ------------------------------------------------------------------ */

function StartPage({ board, project, onPick, onFile, onClose }: { board: BoardPart; project: Project; onPick(name: string, source: string): void; onFile(file: File): void; onClose: (() => void) | null }) {
  const { s, locale } = useTexts();
  const examples = examplesFor(board.info);
  const starter = useMemo(() => sketchFromCircuit(project, board, locale), [project, board, locale]);
  return (
    <div className="nl-code-start" data-testid="sim-code-start">
      <header>
        <div>
          <h4>{s('codeStartTitle')}</h4>
          <p className="nl-sim-note">{s('codeStartText')}</p>
        </div>
        {onClose && (
          <Button icon={<ArrowLeft {...ICON} />} onClick={onClose} data-testid="sim-code-back">
            {s('codeBack')}
          </Button>
        )}
      </header>
      <div className="nl-code-start__main">
        <button type="button" className="nl-code-card nl-code-card--main" data-testid="sim-code-from-circuit" onClick={() => onPick('devre.ino', starter.source)}>
          <WandSparkles {...ICON} />
          <span>
            <strong>{s('codeFromCircuit')}</strong>
            <small>{starter.parts.length > 0 ? `${s('codeFromCircuitParts')}: ${starter.parts.join(', ')}` : s('codeFromCircuitNone')}</small>
          </span>
        </button>
        <button
          type="button"
          className="nl-code-card nl-code-card--main"
          data-testid="sim-code-blocks"
          onClick={() => {
            // The card stands beside the bench, where the circuit is seen while it is programmed.
            uiStore.setState({ benchCard: 'blocks' });
            setWorkspace('design3d');
          }}
        >
          <Blocks {...ICON} />
          <span>
            <strong>{s('codeBlocks')}</strong>
            <small>{s('codeBlocksText')}</small>
          </span>
        </button>
        <button type="button" className="nl-code-card nl-code-card--main" data-testid="sim-code-empty" onClick={() => onPick('program.ino', emptySketch(locale))}>
          <FileCode2 {...ICON} />
          <span>
            <strong>{s('codeEmpty')}</strong>
            <small>{s('codeEmptyText')}</small>
          </span>
        </button>
        <label className="nl-code-card nl-code-card--main">
          <FolderOpen {...ICON} />
          <span>
            <strong>{s('codeOpen')}</strong>
            <small>{s('codeOpenText')}</small>
          </span>
          <input
            type="file"
            accept=".ino,.py,.cpp,.c,.h,.txt"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) onFile(file);
            }}
          />
        </label>
      </div>
      {EXAMPLE_GROUPS.map((group) => {
        const members = examples.filter((example) => example.group === group);
        if (members.length === 0) return null;
        return (
          <section key={group}>
            <h4>
              {GROUP_ICONS[group]}
              {s(`codeGroup.${group}` as StringKey)}
            </h4>
            <div className="nl-code-start__examples">
              {members.map((example) => (
                <button
                  key={example.id}
                  type="button"
                  className="nl-code-card"
                  data-testid={`sim-code-example-${example.id}`}
                  onClick={() => {
                    const source = exampleSource(example, board.info, locale);
                    if (source !== null) onPick(example.group === 'python' ? `${example.id.slice(3)}.py` : `${example.id}.ino`, source);
                  }}
                >
                  {example.name[locale]}
                </button>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Pins and libraries of the board                                     */
/* ------------------------------------------------------------------ */

/** Functions of a pin beyond digital input and output, as the board has them. */
function pinRoles(info: SketchBoardInfo, code: string, pwm: boolean): string[] {
  const roles: string[] = [];
  if (pwm) roles.push('PWM');
  if (info.i2c?.sda === code) roles.push('SDA');
  if (info.i2c?.scl === code) roles.push('SCL');
  if (info.spi) for (const [role, pin] of Object.entries(info.spi)) if (pin === code) roles.push(role.toUpperCase());
  for (const port of info.serialPorts) {
    if (port.rx === code) roles.push(`${port.name} RX`);
    if (port.tx === code) roles.push(`${port.name} TX`);
  }
  return roles;
}

function PinList({ board, project, python, onInclude }: { board: BoardPart; project: Project; python: boolean; onInclude: ((header: string) => void) | null }) {
  const { s } = useTexts();
  const { info } = board;
  const wiring = useMemo(() => wiringOf(project, board.id), [project, board.id]);
  const rows = info.pins
    .map((pin) => {
      const wired = wiring.pins.get(pin.id);
      const labels = wired?.rail ? [wired.rail === 'ground' ? 'GND' : s('pinSupply')] : (wired?.parts.map(wiredLabel) ?? []);
      return { pin, labels: [...new Set(labels)], roles: pinRoles(info, pin.code, pin.pwm) };
    })
    .sort((a, b) => Number(b.labels.length > 0) - Number(a.labels.length > 0));
  return (
    <div className="nl-code-pins" data-testid="sim-code-pins">
      <p className="nl-sim-note">
        {info.processor} · {s('pinAnalogRange')}: 0–{info.analogMaximum}
        {info.led ? ` · LED_BUILTIN = ${info.pins.find((pin) => pin.number === info.led?.number)?.code ?? info.led.number}` : ''}
      </p>
      <table className="nl-table nl-sim-table">
        <thead>
          <tr>
            <th>{s('pin')}</th>
            <th>{s('pinWiredTo')}</th>
            <th>{s('pinRoles')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ pin, labels, roles }) => (
            <tr key={pin.id} data-wired={labels.length > 0}>
              <td className="is-mono">{pin.code}</td>
              <td title={labels.join(', ')}>{labels.length > 0 ? labels.slice(0, 3).join(', ') + (labels.length > 3 ? '…' : '') : <span className="nl-sim-dim">—</span>}</td>
              <td className="nl-sim-dim">{roles.join(' · ')}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h4>
        <Package {...ICON} /> {s('codeLibraries')}
      </h4>
      <p className="nl-sim-note">{s(python ? 'codeModulesHint' : 'codeLibrariesHint')}</p>
      <div className="nl-sim-chips">
        {(python ? (info.python ?? []) : info.headers).map((header) =>
          onInclude && !python ? (
            <button key={header} type="button" className="nl-code-chip" onClick={() => onInclude(header)}>
              {header}
            </button>
          ) : (
            <span key={header} className="nl-code-chip">
              {header}
            </span>
          ),
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* The program of one board                                            */
/* ------------------------------------------------------------------ */

function useSketchCheck(modelId: string, source: string | undefined): { problems: readonly SketchProblem[]; current: boolean } {
  const [check, setCheck] = useState<{ modelId: string; source: string; problems: readonly SketchProblem[] } | null>(null);
  useEffect(() => {
    if (source === undefined) return undefined;
    const timer = setTimeout(() => setCheck({ modelId, source, problems: checkBoardSketch(modelId, source) }), CHECK_DELAY_MS);
    return () => clearTimeout(timer);
  }, [modelId, source]);
  const current = check !== null && check.modelId === modelId && check.source === source;
  // While a changed text waits for its check the earlier findings stay: the list does not flicker with every key.
  return { problems: source !== undefined && check?.modelId === modelId ? check.problems : [], current };
}

/** Line a run-time message of the engine names ("Satır 12: …"), or null. */
const lineOf = (text: string): number | null => {
  const match = /(?:Satır|Line) (\d+)/.exec(text);
  return match ? Number(match[1]) : null;
};

function BoardCode({ board, project, picker }: { board: BoardPart; project: Project; picker: ReactNode }) {
  const { s, locale } = useTexts();
  const service = useService();
  const settings = useSettings();
  const editor = useRef<CodeEditorHandle>(null);
  const [choosing, setChoosing] = useState(false);
  const simple = useSimpleView();
  const [aside, setAside] = useState<AsideTab>(remembered.aside);
  const [message, setMessage] = useState<Message | null>(null);
  const [firmwareMessage, setFirmwareMessage] = useState<Message | null>(null);

  const file = settings.sketches[board.id];
  const firmware = settings.firmware[board.id];
  const { problems, current } = useSketchCheck(board.modelId, file?.source);

  const hostStatus = useStore(simulationStore, (state) => state.status);
  const analysisType = useRun((snapshot) => snapshot.analysisType);
  const loaded = useRun((snapshot) => snapshot.sketches[board.id]);
  const fault = useRun((snapshot) => {
    const text = snapshot.result?.componentStates?.find((state) => state.componentId === board.id)?.quantities.programError;
    return typeof text === 'string' && text !== '' ? text : null;
  });
  const busy = hostStatus === 'running' || hostStatus === 'paused';
  const live = busy && analysisType === 'interactive';
  const changed = live && !firmware && file !== undefined && loaded !== file.source;
  const faultLine = fault !== null && loaded === file?.source ? lineOf(fault) : null;

  const debug = useStore(debugStore, (state) => state.boards[board.id] ?? EMPTY_DEBUG);
  const haltedAt = live && debug.report?.halted ? debug.report.line : null;
  useEffect(() => {
    if (haltedAt) editor.current?.reveal(haltedAt - 1);
  }, [haltedAt]);

  const marks = useMemo<CodeMark[]>(() => {
    const list = problems.map((problem): CodeMark => ({ ...problem, tone: 'error' }));
    if (fault !== null && faultLine !== null) list.push({ line: faultLine, column: 1, message: fault, tone: 'warning' });
    return list;
  }, [problems, fault, faultLine]);

  const completions = useMemo<Completion[]>(
    () => board.info.pins.filter((pin) => /^[A-Z]/.test(pin.code)).map((pin) => ({ label: pin.code, detail: { tr: 'Bacak', en: 'Pin' } })),
    [board.info],
  );

  const selectAside = (next: AsideTab): void => {
    remembered.aside = next;
    setAside(next);
  };

  const pick = (name: string, source: string): void => {
    const had = settings.sketches[board.id];
    replaceSketch(board.id, name, source);
    setChoosing(false);
    setMessage(had && had.source !== source ? { text: s('codeReplaced'), tone: 'info' } : null);
    requestAnimationFrame(() => editor.current?.focus());
  };

  const openFile = (chosen: File): void => {
    if (chosen.size > MAX_SKETCH_CHARACTERS) {
      setMessage({ text: s('codeTooLong'), tone: 'error' });
      return;
    }
    void chosen.text().then((text) => pick(chosen.name, text.replace(/\r\n?/g, '\n')));
  };

  const save = async (): Promise<void> => {
    if (!file) return;
    const source = editor.current?.flush() ?? file.source;
    const outcome = await saveTextFile(file.name.replace(/\.[^.]*$/, '') || project.name, isPython(source) ? 'py' : 'ino', s(isPython(source) ? 'codeSavePython' : 'codeSaveLabel'), source);
    if (outcome) setMessage(outcome.ok ? { text: `${s('saved')}: ${outcome.path}`, tone: 'info' } : { text: `${s('saveFailed')}: ${outcome.message}`, tone: 'error' });
  };

  const run = (): void => {
    const source = editor.current?.flush() ?? file?.source;
    if (!firmware && source !== undefined) {
      const found = checkBoardSketch(board.modelId, source)[0];
      if (found) {
        editor.current?.goTo(found.line, found.column);
        setMessage({ text: s('codeHasErrors'), tone: 'error' });
        return;
      }
    }
    setMessage(null);
    if (live) {
      if (service.reload()) return;
      actions.stopSimulation();
    }
    runLive(session.getDocument() ?? project);
  };

  const explain = (): void => {
    editor.current?.flush();
    const lines = editor.current?.selected() ?? { from: 1, to: 1 };
    assistantStore.setState({ lines: { board: board.id, ...lines } });
    uiStore.setState({ benchCard: 'explain' });
    setWorkspace('design3d');
  };

  const include = (header: string): void => {
    if (!file) return;
    const source = editor.current?.flush() ?? file.source;
    if (new RegExp(`#\\s*include\\s*[<"]${header.replace(/[.+]/g, '\\$&')}[>"]`).test(source)) return;
    const lines = source.split('\n');
    const last = lines.reduce((found, line, index) => (/^\s*#\s*include\b/.test(line) ? index : found), -1);
    const at = last >= 0 ? last + 1 : lines.findIndex((line) => line.trim() !== '' && !line.startsWith('//'));
    lines.splice(Math.max(0, at), 0, `#include <${header}>`, ...(last >= 0 ? [] : ['']));
    storeSketch(board.id, file.name, lines.join('\n'));
  };

  const showStart = choosing || (file === undefined && firmware === undefined);
  const asideTabs: { id: AsideTab; label: string; icon: ReactNode }[] = [
    { id: 'serial', label: s('tab.serial'), icon: <SquareTerminal {...ICON} /> },
    ...(file && !firmware ? [{ id: 'debug' as const, label: s('codeDebug'), icon: <Bug {...ICON} /> }] : []),
    { id: 'pins', label: s('codePins'), icon: <Plug {...ICON} /> },
    ...(board.info.acceptsHex ? [{ id: 'firmware' as const, label: s('codeHex'), icon: <Binary {...ICON} /> }] : []),
  ];
  const shownAside = asideTabs.some((tab) => tab.id === aside) ? aside : 'serial';

  return (
    <div className="nl-code-board" data-board={board.reference} data-emulated="true" data-firmware={firmware?.name ?? ''} data-sketch={file?.name ?? ''} data-live={live}>
      <div className="nl-code-toolbar">
        {picker}
        <Button icon={<BookOpen {...ICON} />} aria-pressed={choosing} onClick={() => setChoosing((value) => !value)} data-testid="sim-code-examples">
          {s('codeExamples')}
        </Button>
        <FileButton icon={<FolderOpen {...ICON} />} accept=".ino,.py,.cpp,.c,.h,.txt" testId="sim-code-open" onFile={openFile}>
          {s('codeOpenShort')}
        </FileButton>
        <Button icon={<Save {...ICON} />} disabled={!file} onClick={() => void save()} data-testid="sim-code-save">
          {s('codeSave')}
        </Button>
        {file && !firmware && !showStart && (
          <Button icon={<MessageCircleQuestionMark {...ICON} />} tip={s('codeExplainTip')} onClick={explain} data-testid="sim-code-explain">
            {s('codeExplain')}
          </Button>
        )}
        <span className="nl-code-toolbar__space" />
        {file && !firmware && !showStart && (
          <span className="nl-code-state" data-testid="sim-code-check" data-state={!current ? 'checking' : problems.length > 0 ? 'error' : 'ok'}>
            {!current ? <LoaderCircle {...ICON} /> : problems.length > 0 ? <CircleX {...ICON} /> : <CircleCheck {...ICON} />}
            {!current ? s('codeChecking') : problems.length > 0 ? `${problems.length} ${s('codeErrors')}` : s('codeReady')}
          </span>
        )}
        {live && (
          <span className="nl-code-state" data-state={fault !== null ? 'error' : 'live'} data-testid="sim-code-live">
            {fault !== null ? s('codeStopped') : changed ? s('codeChanged') : s('codeRunning')}
          </span>
        )}
        {/* One run button: in the simple view the toolbar starts the circuit, which is what "load and run" does with
            a live analysis. A changed program of a running board is still loaded here, and Ctrl+Enter works in both views. */}
        {(simple && project.settings.simulation.analysis === 'interactive' ? live && changed : !live || changed) ? (
          <Button
            variant="primary"
            icon={live ? <Upload {...ICON} /> : <Play {...ICON} />}
            disabled={(busy && !live) || (file === undefined && firmware === undefined) || hostStatus === 'unavailable'}
            onClick={run}
            data-testid="sim-code-run"
            tip="Ctrl+Enter"
          >
            {live ? s('codeUpload') : s('codeRun')}
          </Button>
        ) : null}
        {/* The simple view stops the circuit with the one button of the toolbar. */}
        {busy && !simple && (
          <Button icon={<Square {...ICON} />} onClick={actions.stopSimulation} data-testid="sim-code-stop">
            {s('stop')}
          </Button>
        )}
      </div>

      {message && (
        <p className="nl-code-message" data-tone={message.tone} role="status">
          {message.text}
        </p>
      )}

      <div className="nl-code-layout">
        <div className="nl-code-main">
          {showStart ? (
            <StartPage board={board} project={project} onPick={pick} onFile={openFile} onClose={file || firmware ? () => setChoosing(false) : null} />
          ) : (
            <>
              {firmware && (
                <div className="nl-code-firmware-banner">
                  <FirmwareSection board={board} message={firmwareMessage} onMessage={setFirmwareMessage} />
                  <p className="nl-sim-note">
                    {file ? s('firmwareWins') : s('firmwareOnly')}{' '}
                    {file ? (
                      <button type="button" className="nl-link" onClick={() => removeFirmware(board.id)} data-testid="sim-code-use-sketch">
                        {s('firmwareUseSketch')}
                      </button>
                    ) : (
                      <button type="button" className="nl-link" onClick={() => setChoosing(true)} data-testid="sim-code-write">
                        {s('firmwareWriteOwn')}
                      </button>
                    )}
                  </p>
                </div>
              )}
              {file && (
                <CodeEditor
                  ref={editor}
                  value={file.source}
                  onChange={(source) => {
                    updateDebug(board.id, { breakpoints: shiftBreakpoints(debugOf(board.id).breakpoints, file.source, source) });
                    storeSketch(board.id, file.name, source);
                  }}
                  onRun={run}
                  marks={marks}
                  breakpoints={debug.breakpoints}
                  activeLine={live && debug.report?.halted ? debug.report.line : null}
                  breakpointLabel={s('codeBreakpoint')}
                  onToggleBreakpoint={(line) => {
                    toggleBreakpoint(board.id, line, (id) => void service.debug(id));
                    selectAside('debug');
                  }}
                  completions={completions}
                  locale={locale}
                  ariaLabel={`${board.reference} — ${s('tab.mcu')}`}
                  testId="sim-code-editor"
                />
              )}
              {file && !firmware && problems.length === 0 && <MemoryGauge modelId={board.modelId} source={file.source} />}
              {(problems.length > 0 || fault !== null) && file && (
                <ul className="nl-code-problems" data-testid="sim-code-problems">
                  {fault !== null && (
                    <li data-tone="warning">
                      <button type="button" onClick={() => faultLine !== null && editor.current?.goTo(faultLine)}>
                        <TriangleAlert {...ICON} />
                        <span>{fault}</span>
                      </button>
                    </li>
                  )}
                  {problems.map((problem) => (
                    <li key={`${problem.line}:${problem.column}:${problem.message}`} data-tone="error">
                      <button type="button" onClick={() => editor.current?.goTo(problem.line, problem.column)}>
                        <CircleX {...ICON} />
                        <b>
                          {s('codeLine')} {problem.line}
                        </b>
                        <span>{problem.message}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
        <aside className="nl-code-aside">
          <div className="nl-code-aside__tabs" role="tablist">
            {asideTabs.map((tab) => (
              <button key={tab.id} type="button" role="tab" aria-selected={shownAside === tab.id} className={shownAside === tab.id ? 'is-active' : ''} onClick={() => selectAside(tab.id)} data-testid={`sim-code-aside-${tab.id}`}>
                {tab.icon}
                {tab.label}
              </button>
            ))}
          </div>
          <div className="nl-code-aside__body">
            {shownAside === 'serial' && <SerialPanel boardId={board.id} />}
            {shownAside === 'debug' && <DebugPanel boardId={board.id} live={live} onShowLine={(line) => editor.current?.reveal(line)} />}
            {shownAside === 'pins' && <PinList board={board} project={project} python={file !== undefined && isPython(file.source)} onInclude={file && !firmware ? include : null} />}
            {shownAside === 'firmware' && (firmware && !showStart ? <p className="nl-sim-note nl-code-aside__note">{s('firmwareAbove')}</p> : <FirmwareSection board={board} message={firmwareMessage} onMessage={setFirmwareMessage} />)}
          </div>
        </aside>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Memory chips                                                        */
/* ------------------------------------------------------------------ */

function MemoryContents({ memory, picker }: { memory: MemoryPart; picker: ReactNode }) {
  const { s } = useTexts();
  const settings = useSettings();
  const image = settings.memories[memory.id];
  const [draft, setDraft] = useState<string | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const contents = draft ?? image?.contents ?? '';
  const valid = contents.trim() === '' || isMemoryText(contents);

  const store = (name: string, text: string): boolean => {
    if (text.trim() === '') {
      updateSettings((current) => {
        const { [memory.id]: _removed, ...memories } = current.memories;
        return { ...current, memories };
      });
      return true;
    }
    if (!isMemoryText(text)) return false;
    updateSettings((current) => ({ ...current, memories: { ...current.memories, [memory.id]: { name, contents: text } } }));
    return true;
  };

  const load = async (file: File): Promise<void> => {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const text = new TextDecoder('latin1').decode(bytes);
    // A text file with hexadecimal bytes or an Intel HEX image is taken as it is; anything else is a binary image.
    const contentsOfFile = isMemoryText(text) ? text : Array.from(bytes, (byte) => byte.toString(16).toUpperCase().padStart(2, '0')).join(' ');
    if (store(file.name, contentsOfFile)) {
      setDraft(null);
      setMessage({ text: `${s('memoryLoaded')}: ${file.name}`, tone: 'info' });
    } else setMessage({ text: s('memoryInvalid'), tone: 'error' });
  };

  return (
    <div className="nl-code-memory" data-testid="sim-memory" data-memory={memory.reference}>
      <div className="nl-code-toolbar">
        {picker}
        <FileButton icon={<FileUp {...ICON} />} accept=".hex,.ihex,.bin,.txt,.eep" testId="sim-memory-file" onFile={(file) => void load(file)}>
          {s('memoryLoad')}
        </FileButton>
        <Button icon={<Trash2 {...ICON} />} disabled={!image} onClick={() => store('', '')}>
          {s('memoryClear')}
        </Button>
        <span className="nl-code-toolbar__space" />
        <span className="nl-sim-dim">{image?.name ?? s('memoryEmpty')}</span>
      </div>
      <p className="nl-sim-note">{s('memoryHint')}</p>
      <textarea
        className="nl-code-memory__text"
        aria-label={`${memory.reference} — ${s('memoryContents')}`}
        data-testid="sim-memory-text"
        spellCheck={false}
        value={contents}
        placeholder="48 65 6C 6C 6F 00"
        aria-invalid={!valid}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          if (draft === null) return;
          if (store(image?.name ?? 'bellek.hex', draft)) {
            setDraft(null);
            setMessage(null);
          } else setMessage({ text: s('memoryInvalid'), tone: 'error' });
        }}
      />
      {message && (
        <p className="nl-code-message" data-tone={message.tone} role="status">
          {message.text}
        </p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */

export function CodePanel() {
  const { s } = useTexts();
  const project = useProject();
  const [chosen, setChosen] = useState(remembered.part);
  if (!project) return <EmptyState title={s('noProject')} />;
  const boards = boardsOf(project);
  const memories = memoriesOf(project);
  const parts = [...boards, ...memories];
  const part = parts.find((candidate) => candidate.id === chosen) ?? parts[0];
  const board = boards.find((candidate) => candidate.id === part?.id);
  if (!part) return <EmptyState icon={<Cpu {...ICON} />} title={s('noMcu')} text={s('mcuHint')} />;

  const picker =
    parts.length > 1 ? (
      <Select
        value={part.id}
        ariaLabel={s('codePart')}
        testId="sim-code-part"
        options={parts.map((candidate) => ({ value: candidate.id, label: `${candidate.reference} — ${candidate.name}` }))}
        onChange={(id) => {
          remembered.part = id;
          setChosen(id);
        }}
      />
    ) : (
      <span className="nl-code-part">
        <Cpu {...ICON} />
        <strong>{part.reference}</strong>
        <span className="nl-sim-dim">{part.name}</span>
      </span>
    );

  return (
    <div className="nl-sim-mcu" data-testid="sim-mcu">
      {board ? <BoardCode key={part.id} board={board} project={project} picker={picker} /> : <MemoryContents key={part.id} memory={part} picker={picker} />}
    </div>
  );
}
