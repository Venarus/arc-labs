/**
 * The real board next to the bench: choosing its port, building and uploading a program, its serial line, and the
 * digital twin, for which the simulated board follows what the real one tells.
 */
import { createStore } from '@notreda/core/src/core/store/createStore';
import type { BoardBuildResult, BoardTools, SerialChoice } from '@notreda/core/src/shared/ipc';
import type { Project } from '@notreda/shared';
import { ATMEGA328P_FLASH_BYTES, isPython, parseIntelHex } from '@notreda/simulation';
import { LineError, pause } from '../../../integration/board/link';
import { REPL_RATE, uploadPython } from '../../../integration/board/repl';
import { BOOT_RATES, uploadFlash, type Progress } from '../../../integration/board/stk500';
import { targetOf, usbName, type BoardTarget } from '../../../integration/board/targets';
import { mirrorSketch, orderOf, rateOf, TwinReader, twinSketch, type PinReport, type TwinPin } from '../../../integration/board/twin';
import { inputsAt, supplyOf, twinPins, type TwinInput, type TwinPart, type TwinWire } from '../../../integration/board/twinCircuit';
import { companionStore, type Companion, type LiveInput } from '../../../integration/simulation/companion';
import { readSimulationSettings } from '../../../integration/simulation/settings';
import { modelPinsOf, wiringOf, type BoardPart } from '../../../integration/simulation/workbench/boards';
import { definitionOf } from '../../../integration/simulation/workbench/environment';
import { actions } from '../../app/actions';
import { bridge, session } from '../../app/services';
import { simulationStore } from '../../app/stores';
import { OpenPort, serialOfPage, type WebSerialPort } from './webSerial';

export type BoardProblem =
  | 'no-serial'
  | 'no-port'
  | 'no-tools'
  | 'no-target'
  | 'no-program'
  | 'old-hex'
  | 'port'
  | 'silent'
  | 'refused'
  | 'verify'
  | 'too-large'
  | 'not-python'
  | 'compile'
  | 'header'
  | 'core'
  | 'failed'
  | 'lost';

export interface BoardState {
  tools: BoardTools | null;
  /** Ports to choose from while the page asks for one. */
  choices: readonly SerialChoice[] | null;
  port: { name: string; what: string | null } | null;
  busy: 'build' | 'upload' | 'install' | null;
  progress: Progress | null;
  output: string;
  problem: { code: BoardProblem; detail: string } | null;
  result: BoardBuildResult | null;
  done: 'upload' | 'twin' | null;
  /** The serial line is open and shown. */
  listening: boolean;
  rate: number;
  text: string;
  twin: { board: string; pins: readonly TwinPin[]; reports: ReadonlyMap<number, PinReport>; heard: number } | null;
}

const TEXT_LIMIT = 20_000;
export const boardStore = createStore<BoardState>({ tools: null, choices: null, port: null, busy: null, progress: null, output: '', problem: null, result: null, done: null, listening: false, rate: 9600, text: '', twin: null });
const set = (state: Partial<BoardState>): void => boardStore.setState(state);

let chosen: WebSerialPort | null = null;
let line: OpenPort | null = null;

class Trouble extends Error {
  constructor(
    readonly code: BoardProblem,
    detail = '',
  ) {
    super(detail);
  }
}

const troubleOf = (error: unknown): { code: BoardProblem; detail: string } => {
  if (error instanceof Trouble) return { code: error.code, detail: error.message };
  if (error instanceof LineError) return { code: error.code === 'stopped' ? 'failed' : error.code, detail: error.message === error.code ? '' : error.message };
  const text = error instanceof Error ? error.message : String(error);
  return { code: /open|access|busy|claimed/i.test(text) ? 'port' : 'failed', detail: text };
};

/* ------------------------------------------------------------------ */
/* Port and tools                                                      */
/* ------------------------------------------------------------------ */

let subscribed = false;
export function watchBoard(): void {
  if (!subscribed) {
    subscribed = true;
    bridge.board.onPorts((choices) => set({ choices }));
    bridge.board.onOutput((text) => set({ output: (boardStore.getState().output + text).slice(-TEXT_LIMIT) }));
  }
  if (!boardStore.getState().tools) void refreshTools();
  // What went wrong in the other card is no news in this one.
  if (!boardStore.getState().busy) set({ problem: null, result: null, done: null });
}

export async function refreshTools(): Promise<void> {
  const result = await bridge.board.tools();
  if (result.ok) set({ tools: result.value });
}

let picked: SerialChoice | null = null;
export async function requestPort(): Promise<void> {
  const serial = serialOfPage();
  if (!serial) {
    set({ problem: { code: 'no-serial', detail: '' } });
    return;
  }
  picked = null;
  set({ problem: null, choices: [] });
  try {
    const port = await serial.requestPort();
    await disconnect();
    chosen = port;
    const { usbVendorId, usbProductId } = port.getInfo();
    const choice = picked as SerialChoice | null;
    set({ port: { name: choice?.name ?? 'USB', what: usbName(choice?.vendor ?? usbVendorId?.toString(16), choice?.product ?? usbProductId?.toString(16)) ?? choice?.label ?? null } });
    port.addEventListener?.('disconnect', () => {
      if (chosen !== port) return;
      chosen = null;
      stopTwin();
      line = null;
      set({ port: null, listening: false, problem: { code: 'lost', detail: '' } });
    });
  } catch {
    // The user closed the list without choosing.
  } finally {
    set({ choices: null });
  }
}

export function choosePort(choice: SerialChoice | null): void {
  picked = choice;
  bridge.board.choosePort(choice?.id ?? null);
}

export async function disconnect(): Promise<void> {
  const open = line;
  line = null;
  set({ listening: false });
  await open?.close();
}

async function connect(rate: number): Promise<OpenPort> {
  if (!chosen) throw new Trouble('no-port');
  await disconnect();
  const open = await OpenPort.open(chosen, rate);
  line = open;
  open.onLost = () => {
    if (line !== open) return;
    line = null;
    stopTwin();
    set({ listening: false, problem: { code: 'lost', detail: '' } });
  };
  return open;
}

/* ------------------------------------------------------------------ */
/* Programs                                                            */
/* ------------------------------------------------------------------ */

export interface BoardProgram {
  kind: 'arduino' | 'python' | 'hex';
  name: string;
  source: string;
  target: BoardTarget | null;
}

/** What the project has for a board; a compiled file goes before the text, as in the simulation. */
export function programOf(project: Project, board: BoardPart): BoardProgram | null {
  const settings = readSimulationSettings(project);
  const definitionId = project.components.find((component) => component.id === board.id)?.definitionId ?? '';
  const target = targetOf(definitionId, board.modelId);
  const firmware = settings.firmware[board.id];
  if (firmware) return { kind: 'hex', name: firmware.name, source: firmware.hex, target };
  const sketch = settings.sketches[board.id];
  if (!sketch?.source.trim()) return null;
  return { kind: isPython(sketch.source) ? 'python' : 'arduino', name: sketch.name, source: sketch.source, target };
}

export const boardNameFor = (target: BoardTarget, other: boolean): string => (other && target.other ? target.other.fqbn : target.fqbn);

async function build(program: BoardProgram, files: { main: string; headers: Readonly<Record<string, string>>; offset: number }, other: boolean, upload: boolean): Promise<void> {
  if (!program.target) throw new Trouble('no-target');
  if (!boardStore.getState().tools?.found) {
    await refreshTools();
    if (!boardStore.getState().tools?.found) throw new Trouble('no-tools');
  }
  const port = boardStore.getState().port;
  if (upload && (!port || !chosen)) throw new Trouble('no-port');
  // The uploader opens the port itself.
  await disconnect();
  set({ busy: 'build', output: '', result: null });
  const answer = await bridge.board.build({ board: boardNameFor(program.target, other), source: files.main, headers: files.headers, offset: files.offset, port: upload && port ? port.name : null });
  if (!answer.ok) throw new Trouble('failed', answer.error.message);
  const result = answer.value;
  set({ result });
  if (result.ok) return;
  if (result.stopped) throw new Trouble('failed');
  if (result.missingCore) throw new Trouble('core', result.missingCore);
  if (result.missingHeader) throw new Trouble('header', result.missingHeader);
  if (result.errors.length > 0) throw new Trouble('compile');
  if (result.trouble) throw new Trouble(result.trouble);
  throw new Trouble('failed', result.output.trim().split('\n').at(-1) ?? '');
}

async function task(work: () => Promise<void>): Promise<void> {
  if (boardStore.getState().busy) return;
  set({ busy: 'upload', problem: null, progress: null, result: null, done: null, output: '' });
  try {
    await work();
  } catch (error) {
    set({ problem: troubleOf(error) });
  } finally {
    set({ busy: null, progress: null });
  }
}

const report = (progress: Progress): void => set({ progress });

export const checkProgram = (program: BoardProgram, other: boolean): Promise<void> => task(() => build(program, { main: program.source, headers: {}, offset: 0 }, other, false));

/** Puts the program of the project into the real board and shows what it says. */
export const uploadProgram = (program: BoardProgram, board: BoardPart, other: boolean): Promise<void> =>
  task(async () => {
    stopTwin();
    await send(program, board, { main: program.source, headers: {}, offset: 0 }, other);
    const rate = program.kind === 'python' ? REPL_RATE : (rateOf(program.source) ?? (program.kind === 'hex' ? 9600 : 0));
    set({ done: 'upload' });
    if (rate > 0) await listen(rate);
  });

async function send(program: BoardProgram, board: BoardPart, files: { main: string; headers: Readonly<Record<string, string>>; offset: number }, other: boolean): Promise<void> {
  if (!chosen) throw new Trouble('no-port');
  if (program.kind === 'python') {
    const open = await connect(REPL_RATE);
    await uploadPython(open, files.main, report);
    await disconnect();
    return;
  }
  if (program.kind === 'hex') {
    // Only the boot loader of the Uno and the Nano is spoken here; these are also the boards that run such files in the simulation.
    if (!board.info.acceptsHex) throw new Trouble('old-hex');
    const image = parseIntelHex(program.source, { flashBytes: ATMEGA328P_FLASH_BYTES });
    const open = await connect(other ? BOOT_RATES.old : BOOT_RATES.current);
    await uploadFlash(open, image.bytes.subarray(0, image.size), report);
    await disconnect();
    return;
  }
  await build(program, files, other, true);
}

export async function installMissing(kind: 'library' | 'core', name: string): Promise<boolean> {
  let done = false;
  await task(async () => {
    set({ busy: 'install' });
    const answer = await bridge.board.install(kind, name);
    if (!answer.ok) throw new Trouble('failed', answer.error.message);
    if (!answer.value.ok) throw new Trouble('failed', answer.value.output.trim().split('\n').at(-1) ?? '');
    done = true;
    await refreshTools();
  });
  return done;
}

export const stopBuild = (): void => bridge.board.stop();

/* ------------------------------------------------------------------ */
/* Serial line                                                         */
/* ------------------------------------------------------------------ */

const decoder = new TextDecoder();
const show = (text: string): void => {
  if (text !== '') set({ text: (boardStore.getState().text + text).slice(-TEXT_LIMIT) });
};

/** Opens the port and shows what the board writes. */
export async function listen(rate: number): Promise<void> {
  // A board with USB of its own is gone for a moment after it was written.
  for (let attempt = 0; ; attempt += 1) {
    try {
      const open = await connect(rate);
      await open.signals({ dtr: true, rts: true });
      set({ listening: true, rate, text: '', problem: null });
      open.listen((bytes) => show(decoder.decode(bytes, { stream: true })));
      return;
    } catch (error) {
      if (attempt >= 5 || error instanceof Trouble) throw error;
      await pause(500);
    }
  }
}

export async function startListening(rate: number): Promise<void> {
  try {
    await listen(rate);
  } catch (error) {
    set({ problem: troubleOf(error) });
  }
}

export async function sendText(text: string): Promise<void> {
  await line?.write(new TextEncoder().encode(`${text}\n`)).catch((error: unknown) => set({ problem: troubleOf(error) }));
}

/* ------------------------------------------------------------------ */
/* Digital twin                                                        */
/* ------------------------------------------------------------------ */

/** What is wired to the pins of a board, as the twin needs it. */
export function wiresOf(project: Project, board: BoardPart): TwinWire[] {
  const wiring = wiringOf(project, board.id);
  return board.info.pins.map((pin) => ({
    pin,
    parts: (wiring.pins.get(pin.id)?.parts ?? []).map(({ component, modelId, modelPin }): TwinPart => {
      const definition = definitionOf(component);
      const rails: Record<string, 'ground' | 'supply'> = {};
      for (const [name, pinId] of Object.entries(modelPinsOf(component))) {
        const rail = name === modelPin ? null : wiring.railAt(component.id, pinId);
        if (rail) rails[name] = rail;
      }
      const parameters = Object.fromEntries((definition?.parameters ?? []).map((parameter) => [parameter.id, component.parameters[parameter.id] ?? parameter.default]));
      return { componentId: component.id, reference: component.reference, name: definition?.name.tr ?? '', modelId, modelPin, rails, parameters };
    }),
  }));
}

/** A live run in which the board does what the real one tells and the sensors stand as they really do. */
class TwinCompanion implements Companion {
  readonly intervalMs = 50;
  readonly programs: Readonly<Record<string, string>>;
  private readonly orders = new Map<number, PinReport>();
  private readonly inputs = new Map<string, TwinInput>();

  constructor(
    private readonly board: string,
    private readonly pins: readonly TwinPin[],
    private readonly known: () => ReadonlyMap<number, PinReport>,
    private readonly inputsOf: (pin: number, report: PinReport) => TwinInput[],
  ) {
    this.programs = { [board]: mirrorSketch(pins.filter((pin) => !pin.analog)) };
  }

  hear(pin: number, report: PinReport): void {
    if (report.kind !== 'analog' && this.pins.some((entry) => entry.number === pin)) this.orders.set(pin, report);
    for (const input of this.inputsOf(pin, report)) this.inputs.set(input.componentId, { componentId: input.componentId, parameters: { ...this.inputs.get(input.componentId)?.parameters, ...input.parameters } });
  }

  begin(): readonly LiveInput[] {
    // A run that begins again knows nothing yet: everything that is known is told once more.
    for (const [pin, said] of this.known()) this.hear(pin, said);
    return [];
  }

  advance(_components: unknown, time: number): readonly LiveInput[] {
    if (time < 0.03) return [];
    const list: LiveInput[] = [...this.inputs.values()];
    this.inputs.clear();
    if (this.orders.size > 0) {
      list.push({ componentId: this.board, parameters: {}, serial: [...this.orders].map(([pin, said]) => orderOf(pin, said)).join('') });
      this.orders.clear();
    }
    return list;
  }
}

let companion: TwinCompanion | null = null;

/** Follows a board that already runs the program of the twin. */
async function follow(board: BoardPart, pins: readonly TwinPin[], wires: readonly TwinWire[], rate: number, analogMaximum: number): Promise<void> {
  const reader = new TwinReader();
  const reports = new Map<number, PinReport>();
  const supply = supplyOf(board.info);
  const partsAt = new Map(wires.map((wire) => [wire.pin.number, wire.parts]));
  const follower = new TwinCompanion(board.id, pins, () => reports, (pin, said) => inputsAt(partsAt.get(pin) ?? [], said, said.value / analogMaximum, supply));
  const open = await connect(rate);
  await open.signals({ dtr: true, rts: true });
  companion = follower;
  set({ listening: true, rate, text: '', twin: { board: board.id, pins, reports, heard: 0 }, done: 'twin' });
  open.listen((bytes) => {
    const { reports: said, text } = reader.read(decoder.decode(bytes, { stream: true }));
    show(text);
    if (said.length === 0) return;
    for (const { pin, report: entry } of said) {
      reports.set(pin, entry);
      follower.hear(pin, entry);
    }
    const { twin } = boardStore.getState();
    if (twin) set({ twin: { ...twin, reports: new Map(reports), heard: twin.heard + said.length } });
  });
  companionStore.setState({ companion: follower });
  if (simulationStore.getState().status === 'running') return;
  if (session.getDocument()?.settings.simulation.analysis !== 'interactive') session.dispatch({ type: 'project/update-settings', simulation: { analysis: 'interactive' } });
  actions.startSimulation();
}

export const startTwin = (program: BoardProgram, board: BoardPart, other: boolean, upload: boolean): Promise<void> =>
  task(async () => {
    const project = session.getDocument();
    if (!project) return;
    if (!chosen) throw new Trouble('no-port');
    if (program.kind === 'hex') throw new Trouble('no-program');
    stopTwin();
    const wires = wiresOf(project, board);
    const pins = twinPins(wires, board.info, program.source);
    const twin = twinSketch(program.source, pins);
    if (upload) await send(program, board, twin, other);
    let last: unknown = null;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      try {
        await follow(board, pins, wires, twin.rate, twin.python ? 1023 : board.info.analogMaximum);
        return;
      } catch (error) {
        last = error;
        await pause(500);
      }
    }
    throw last;
  });

export function stopTwin(): void {
  if (companion && companionStore.getState().companion === companion) companionStore.setState({ companion: null });
  companion = null;
  if (boardStore.getState().twin) set({ twin: null });
}
