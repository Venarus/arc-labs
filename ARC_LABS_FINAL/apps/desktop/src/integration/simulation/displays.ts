/**
 * What the screens of the bench instruments and display modules show in the 3D view.
 *
 * `displayContent` turns the quantities the simulation reported for a component into the
 * content of its screen: the digits of a multimeter, the traces of an oscilloscope, the
 * characters of an LCD. It is plain data, so that it can be tested without a canvas, and it is
 * strictly a presentation of values that exist: a quantity the simulation did not report is
 * shown as dashes or as an empty screen, never as a number.
 *
 * `paintDisplay` (displayPainter.ts) draws the content on a canvas, which the 3D engine shows on
 * the screen node of the model.
 */
import type { LibraryDisplay } from '@notreda/components';
import type { ParameterValue } from '@notreda/shared';
import type { ComponentVisualState, ScreenImage } from '@notreda/simulation';

export type Quantities = Readonly<Record<string, number | string | boolean>>;
export type Parameters = Readonly<Record<string, ParameterValue>>;

export interface MultimeterContent {
  kind: 'multimeter';
  /** "12.34", "-0.652", "OL", "----". */
  digits: string;
  /** "V", "mV", "kΩ", "Hz" ... */
  unit: string;
  /** "DC", "AC", "Ω", "•)))", "▶|", "Hz". */
  mode: string;
  /** Line under the digits: what is wrong with the measurement, or null. */
  note: string | null;
  beep: boolean;
}

export interface OscilloscopeContent {
  kind: 'oscilloscope';
  divisions: [number, number];
  /** One value per point, 0..255 from the bottom to the top of the screen, or null for an unconnected channel. */
  traces: [number[] | null, number[] | null];
  /** Corner texts: "CH1 1 V/böl", "CH2 500 mV/böl", "2 ms/böl". */
  scales: [string, string];
  timeBase: string;
  /** Height of the trigger level on the screen, 0..1 from the bottom, or null when it is outside. */
  trigger: number | null;
  /** Measurement lines under the grid. */
  readouts: [string, string];
  status: string;
  note: string | null;
}

export interface GeneratorContent {
  kind: 'function-generator';
  waveform: 'sine' | 'square' | 'triangle';
  frequency: string;
  amplitude: string;
  offset: string;
  output: boolean;
  outputLabel: string;
}

export interface SupplyContent {
  kind: 'power-supply';
  voltage: string;
  current: string;
  /** "CV", "CC", "KAPALI" or "AYAR" (the set values, while no simulation runs). */
  mode: string;
  /** True for a supply that limits the current: the mode is shown in red. */
  limiting: boolean;
}

export interface CharacterLcdContent {
  kind: 'character-lcd';
  columns: number;
  rows: number;
  /** Character codes of the visible window, row by row. */
  codes: number[];
  /** Eight user-defined characters of eight rows each, five bits per row. */
  cgram: number[];
  /** 0 = characters invisible, 1 = full contrast. */
  contrast: number;
  /** 0 = backlight off, 1 = full brightness. */
  backlight: number;
  /** Index of the cell with the cursor, or -1. */
  cursor: number;
}

/** The pixels of a graphic display, as its controller drives them. */
export interface GraphicContent {
  kind: 'graphic';
  image: ScreenImage;
}

export type DisplayContent = MultimeterContent | OscilloscopeContent | GeneratorContent | SupplyContent | CharacterLcdContent | GraphicContent;

/** Number of points and vertical counts of an oscilloscope trace as the engine encodes it. */
const TRACE_CENTRE = 128;
const TRACE_COUNTS_PER_DIVISION = 32;

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/* ------------------------------------------------------------------ */
/* Texts                                                               */
/* ------------------------------------------------------------------ */

/** What a multimeter says on its screen when a measurement cannot be trusted. */
const METER_NOTES: Readonly<Record<string, string>> = {
  'not-connected': 'PROBLAR BAĞLI DEĞİL',
  'probe-in-current-jack': 'PROB A GİRİŞİNDE',
  'current-jack-open': 'A GİRİŞİ BOŞ',
  'over-current': 'AŞIRI AKIM',
  'live-circuit': 'DEVREDE GERİLİM VAR',
  'no-signal': 'SİNYAL YOK',
};

/** The same findings as sentences, for the diagnostics list of the application. */
const METER_WARNINGS: Readonly<Record<string, string>> = {
  'not-connected': 'ölçü aletinin probları devreye bağlı değil. COM ucunu ve ölçüm ucunu ölçülecek iki noktaya bağlayın.',
  'probe-in-current-jack':
    'kırmızı prob akım (A) girişine takılı, ama seçici gerilim/direnç ölçümünde. Gerilim ölçmek için probu VΩ girişine takın; A girişi devreyi kısa devre eder.',
  'current-jack-open': 'akım ölçümü için kırmızı prob A girişine takılmalı ve ölçü aleti devreye seri bağlanmalıdır. VΩ girişinden akım ölçülemez.',
  'over-current': 'ölçülen akım, akım girişinin sınırını aşıyor. Gerçek bir ölçü aletinde sigorta atar; devreyi kesip akımı sınırlayın.',
  'live-circuit': 'direnç, süreklilik ve diyot ölçümü enerjisiz devrede yapılır; ölçülen noktalar arasında dış gerilim var, okuma geçersiz.',
  'no-signal': 'frekans ölçümü için ölçülebilir bir değişken sinyal yok.',
};

export const SIMULATION_OFF_NOTE = 'SİMÜLASYON KAPALI';

/** A sentence for the diagnostics list about a multimeter that is connected or set wrongly, or null. */
export function meterWarningText(warning: unknown): string | null {
  return typeof warning === 'string' ? (METER_WARNINGS[warning] ?? null) : null;
}

const METER_MODE_LABELS: Readonly<Record<string, string>> = {
  'dc-voltage': 'DC',
  'ac-voltage': 'AC',
  'dc-current': 'DC',
  'ac-current': 'AC',
  resistance: 'Ω',
  continuity: '•)))',
  diode: '▶|',
  frequency: 'Hz',
};

const METER_MODE_UNITS: Readonly<Record<string, string>> = {
  'dc-voltage': 'V',
  'ac-voltage': 'V',
  'dc-current': 'A',
  'ac-current': 'A',
  resistance: 'Ω',
  continuity: 'Ω',
  diode: 'V',
  frequency: 'Hz',
};

/* ------------------------------------------------------------------ */
/* Numbers                                                             */
/* ------------------------------------------------------------------ */

const PREFIXES: readonly (readonly [number, string])[] = [
  [1e-9, 'n'],
  [1e-6, 'µ'],
  [1e-3, 'm'],
  [1, ''],
  [1e3, 'k'],
  [1e6, 'M'],
];

/** Prefixes a handheld multimeter switches between, per unit. */
const METER_PREFIXES: Readonly<Record<string, readonly string[]>> = {
  V: ['m', ''],
  A: ['µ', 'm', ''],
  'Ω': ['', 'k', 'M'],
  Hz: ['', 'k', 'M'],
};

/**
 * A reading the way an autoranging four-digit multimeter shows it: the most sensitive range
 * that holds the value (up to 999.9 of a unit), four digits, a dot as the decimal mark.
 */
export function meterReading(value: number, unit: string): { digits: string; unit: string } {
  const allowed = METER_PREFIXES[unit] ?? [''];
  const ranges = PREFIXES.filter(([, prefix]) => allowed.includes(prefix));
  const magnitude = Math.abs(value);
  let [scale, prefix] = ranges[ranges.length - 1] as readonly [number, string];
  for (const [candidate, symbol] of ranges) {
    if (magnitude / candidate < 999.95) {
      scale = candidate;
      prefix = symbol;
      break;
    }
  }
  const scaled = value / scale;
  const size = Math.abs(scaled);
  const decimals = size < 9.9995 ? 3 : size < 99.995 ? 2 : size < 999.95 ? 1 : 0;
  let digits = scaled.toFixed(decimals);
  if (Number(digits) === 0) digits = digits.replace('-', '');
  return { digits, unit: `${prefix}${unit}` };
}

/** "2 ms", "500 mV", "1.5 kHz": a value with an SI prefix and at most `significant` digits. */
export function engineering(value: number, unit: string, significant = 3): string {
  if (!Number.isFinite(value)) return `— ${unit}`;
  if (value === 0) return `0 ${unit}`;
  const magnitude = Math.abs(value);
  let [scale, prefix] = PREFIXES[0] as readonly [number, string];
  for (const [candidate, symbol] of PREFIXES) {
    if (magnitude >= candidate * 0.9995) {
      scale = candidate;
      prefix = symbol;
    }
  }
  return `${Number((value / scale).toPrecision(significant))} ${prefix}${unit}`;
}

/* ------------------------------------------------------------------ */
/* Instruments                                                         */
/* ------------------------------------------------------------------ */

function multimeter(parameters: Parameters, quantities: Quantities | null): MultimeterContent | null {
  const mode = String(quantities?.mode ?? parameters.mode ?? 'dc-voltage');
  // The selector at "off": the screen of the model stays dark.
  if (mode === 'off') return null;
  const label = METER_MODE_LABELS[mode] ?? '';
  const baseUnit = METER_MODE_UNITS[mode] ?? '';
  if (!quantities || !finite(quantities.reading)) {
    // No simulation is running: a reading does not exist, so none is shown.
    return { kind: 'multimeter', digits: '----', unit: baseUnit, mode: label, note: SIMULATION_OFF_NOTE, beep: false };
  }
  const warning = typeof quantities.warning === 'string' ? quantities.warning : '';
  const unit = typeof quantities.unit === 'string' && quantities.unit !== '' ? quantities.unit : baseUnit;
  const note = METER_NOTES[warning] ?? null;
  if (quantities.overload === true) {
    return { kind: 'multimeter', digits: 'OL', unit: unit === 'Ω' ? 'MΩ' : unit, mode: label, note, beep: false };
  }
  const reading = meterReading(quantities.reading, unit);
  return { kind: 'multimeter', digits: reading.digits, unit: reading.unit, mode: label, note, beep: quantities.beep === true };
}

/** A trace of the engine ("7f80a3...", two hexadecimal digits per point) as numbers 0..255. */
export function decodeTrace(trace: unknown): number[] | null {
  if (typeof trace !== 'string' || trace.length < 2 || trace.length % 2 !== 0) return null;
  const points: number[] = [];
  for (let index = 0; index < trace.length; index += 2) {
    const value = Number.parseInt(trace.slice(index, index + 2), 16);
    if (Number.isNaN(value)) return null;
    points.push(value);
  }
  return points;
}

function oscilloscope(display: LibraryDisplay, parameters: Parameters, quantities: Quantities | null): OscilloscopeContent {
  const divisions: [number, number] = display.divisions ?? [10, 8];
  const number = (name: string, fallback: number): number => {
    const value = quantities?.[name] ?? parameters[name];
    const parsed = typeof value === 'string' ? Number(value) : value;
    return finite(parsed) ? parsed : fallback;
  };
  const timeDiv = number('timeDiv', 1e-3);
  const voltsDiv1 = number('voltsDiv1', 1);
  const voltsDiv2 = number('voltsDiv2', 1);
  const running = (quantities?.running ?? parameters.running) !== false;
  const traces: [number[] | null, number[] | null] = [decodeTrace(quantities?.trace1), decodeTrace(quantities?.trace2)];
  // The trigger level is drawn against the scale of channel 1, the trigger source.
  const level = number('triggerLevel', 0);
  const height = 0.5 + level / voltsDiv1 / divisions[1];
  const readout = (channel: 1 | 2): string => {
    if (!quantities || traces[channel - 1] === null) return `CH${channel} —`;
    const vpp = quantities[`vpp${channel}`];
    const mean = quantities[`vmean${channel}`];
    const frequency = quantities[`freq${channel}`];
    const parts = [`CH${channel}`];
    if (finite(vpp)) parts.push(`Vpp ${engineering(vpp, 'V')}`);
    // A mean below a hundredth of a division is the noise of the measurement window, not a level.
    const scale = channel === 1 ? voltsDiv1 : voltsDiv2;
    if (finite(mean)) parts.push(`Ort ${engineering(Math.abs(mean) < scale * 0.01 ? 0 : mean, 'V')}`);
    if (finite(frequency) && frequency > 0) parts.push(`f ${engineering(frequency, 'Hz')}`);
    return parts.join('  ');
  };
  let note: string | null = null;
  if (!quantities) note = SIMULATION_OFF_NOTE;
  else if (traces[0] === null && traces[1] === null) note = 'KANAL BAĞLI DEĞİL';
  return {
    kind: 'oscilloscope',
    divisions,
    traces,
    scales: [`CH1 ${engineering(voltsDiv1, 'V')}/böl`, `CH2 ${engineering(voltsDiv2, 'V')}/böl`],
    timeBase: `${engineering(timeDiv, 's')}/böl`,
    trigger: height >= 0 && height <= 1 ? height : null,
    readouts: [readout(1), readout(2)],
    status: !quantities ? '' : !running ? 'DURDU' : quantities.triggered === true ? 'TETİKLENDİ' : 'OTOMATİK',
    note,
  };
}

/** Frequency of the bench function generator from its dial and range switch, in hertz. */
export function generatorFrequency(parameters: Parameters): number {
  const dial = finite(parameters.dial) ? parameters.dial : 1;
  const range = Number(parameters.range ?? 1000);
  return dial * (Number.isFinite(range) && range > 0 ? range : 1000);
}

function generator(parameters: Parameters, quantities: Quantities | null): GeneratorContent {
  const waveform = String(quantities?.waveform ?? parameters.waveform ?? 'sine');
  const frequency = finite(quantities?.frequency) ? (quantities?.frequency as number) : generatorFrequency(parameters);
  const output = (quantities?.outputEnabled ?? parameters.outputEnabled) !== false;
  return {
    kind: 'function-generator',
    waveform: waveform === 'square' || waveform === 'triangle' ? waveform : 'sine',
    frequency: engineering(frequency, 'Hz', 4),
    amplitude: `${engineering(finite(parameters.amplitude) ? parameters.amplitude : 0, 'V')} tepe`,
    offset: `Ofset ${engineering(finite(parameters.offset) ? parameters.offset : 0, 'V')}`,
    output,
    outputLabel: output ? 'ÇIKIŞ AÇIK' : 'ÇIKIŞ KAPALI',
  };
}

function supply(parameters: Parameters, quantities: Quantities | null): SupplyContent {
  const enabled = (quantities?.enabled ?? parameters.outputEnabled) !== false;
  if (quantities && finite(quantities.outputVoltage) && finite(quantities.outputCurrent)) {
    const mode = String(quantities.mode ?? (enabled ? 'CV' : 'OFF'));
    return {
      kind: 'power-supply',
      voltage: `${Math.abs(quantities.outputVoltage).toFixed(2)} V`,
      current: `${Math.abs(quantities.outputCurrent).toFixed(3)} A`,
      mode: mode === 'OFF' ? 'KAPALI' : mode,
      limiting: mode === 'CC',
    };
  }
  // Without a simulation the supply shows what it is set to, and says so.
  return {
    kind: 'power-supply',
    voltage: `${(finite(parameters.voltage) ? parameters.voltage : 0).toFixed(2)} V`,
    current: `${(finite(parameters.currentLimit) ? parameters.currentLimit : 0).toFixed(3)} A`,
    mode: enabled ? 'AYAR' : 'KAPALI',
    limiting: false,
  };
}

function hexBytes(text: unknown): number[] | null {
  return decodeTrace(text);
}

function characterLcd(display: LibraryDisplay, quantities: Quantities | null): CharacterLcdContent | null {
  // An LCD module shows something only while the simulated circuit powers and drives it.
  if (!quantities) return null;
  const columns = display.columns ?? 16;
  const rows = display.rows ?? 2;
  const backlight = finite(quantities.backlight) ? Math.min(1, Math.max(0, quantities.backlight)) : 0;
  const contrast = finite(quantities.contrast) ? Math.min(1, Math.max(0, quantities.contrast)) : 0;
  const codes = quantities.displayOn === false ? null : hexBytes(quantities.displayCodes);
  if (backlight <= 0 && (contrast <= 0 || !codes)) return null;
  return {
    kind: 'character-lcd',
    columns,
    rows,
    codes: codes && codes.length === columns * rows ? codes : new Array<number>(columns * rows).fill(0x20),
    cgram: hexBytes(quantities.cgram) ?? [],
    contrast,
    backlight,
    cursor: quantities.cursorOn === true && finite(quantities.cursorPosition) ? quantities.cursorPosition : -1,
  };
}

/**
 * Screen types the application draws. A model with another type keeps its own dark screen. A "picture"
 * shows whatever the simulation reports for the part: see screens/pictures.ts and screens/face.ts.
 */
export const SUPPORTED_DISPLAY_TYPES: readonly string[] = ['multimeter', 'oscilloscope', 'function-generator', 'instrument-readout', 'character-lcd', 'graphic-oled', 'picture'];

/**
 * The content of the screen of a component, or null when the screen is dark: the instrument is
 * switched off, the module is not powered, or the application has no model of the display.
 *
 * `quantities` is what the simulation reported for the component with its last result, or null
 * when no result of the present circuit exists; `visual` carries the pixels of a graphic display.
 */
export function displayContent(display: LibraryDisplay, parameters: Parameters, quantities: Quantities | null, visual?: ComponentVisualState): DisplayContent | null {
  switch (display.type) {
    case 'multimeter':
      return multimeter(parameters, quantities);
    case 'oscilloscope':
      return oscilloscope(display, parameters, quantities);
    case 'function-generator':
      return generator(parameters, quantities);
    case 'instrument-readout':
      return supply(parameters, quantities);
    case 'character-lcd':
      return characterLcd(display, quantities);
    case 'graphic-oled':
      return visual?.screen ? { kind: 'graphic', image: visual.screen } : null;
    default:
      return null;
  }
}

/** Pixel size of the canvas of a screen: wide enough to read, no larger than the screen deserves. */
export function displayResolution(display: LibraryDisplay): { width: number; height: number } {
  const [widthMm, heightMm] = display.sizeMm;
  const width = display.type === 'oscilloscope' || display.type === 'character-lcd' || display.type === 'graphic-oled' ? 512 : 320;
  return { width, height: Math.max(32, Math.round((width * heightMm) / widthMm)) };
}

/** Height of the trace value `count` (0..255) on the screen, 0..1 from the bottom, for a screen of `divisions` rows. */
export function traceHeight(count: number, divisions: number): number {
  return 0.5 + (count - TRACE_CENTRE) / TRACE_COUNTS_PER_DIVISION / divisions;
}
