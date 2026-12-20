/**
 * What the simulation workspace remembers in the project: the parameters of every analysis,
 * the configuration of the virtual instruments and the firmware of microcontrollers.
 *
 * Stored in `project.extensions['@notreda/simulation']`, so it is saved, restored, undone and
 * validated with the project. The data of a project file is untrusted: `readSimulationSettings`
 * accepts only well-formed values and falls back to the defaults for everything else.
 */
import type { PinReference, Project, SimulationAnalysis, SimulationAnalysisType } from '@notreda/shared';
import { SERIAL_LINE_ENDINGS, type SerialLineEnding } from './serialLog';

export const SIMULATION_EXTENSION_KEY = '@notreda/simulation';
export const SIMULATION_SETTINGS_VERSION = '1.0.0';

/** Upper bound of a stored firmware image (Intel HEX text): 32 KiB flash is about 90 kB of text. */
export const MAX_FIRMWARE_CHARACTERS = 512 * 1024;

export type TransientStart = 'operating-point' | 'zero-state';
export type MultimeterModeSetting = 'dc-voltage' | 'ac-voltage' | 'dc-current' | 'ac-current' | 'resistance' | 'continuity' | 'diode';
export type GeneratorWaveform = 'sine' | 'square' | 'triangle' | 'pulse' | 'dc';

export interface AnalysisSettings {
  transient: { stopTime: number; timeStep: number; start: TransientStart };
  ac: { startFrequency: number; stopFrequency: number; pointsPerDecade: number; inputComponentId: string | null; output: PinReference | null };
  dcSweep: { sourceComponentId: string | null; start: number; stop: number; step: number };
  interactive: { timeStep: number; realTimeFactor: number };
}

export interface ScopeChannelSettings {
  enabled: boolean;
  pin: PinReference | null;
  coupling: 'dc' | 'ac';
  /** Volts per division; null = automatic. */
  voltsPerDivision: number | null;
}

export interface InstrumentSettings {
  multimeter: { mode: MultimeterModeSetting; positive: PinReference | null; negative: PinReference | null };
  oscilloscope: {
    channels: ScopeChannelSettings[];
    /** Seconds per division; null = the whole record. */
    timePerDivision: number | null;
    trigger: { enabled: boolean; channel: number; level: number; edge: 'rising' | 'falling' };
  };
  functionGenerator: {
    enabled: boolean;
    waveform: GeneratorWaveform;
    frequency: number;
    amplitude: number;
    offset: number;
    dutyCycle: number;
    positive: PinReference | null;
    negative: PinReference | null;
  };
  powerSupply: { enabled: boolean; voltage: number; currentLimit: number; positive: PinReference | null; negative: PinReference | null };
  logicAnalyzer: { channels: PinReference[] };
  /** The computer's end of the serial line of a board. */
  serialMonitor: {
    /** Board whose port is shown; null = the first emulated board. */
    componentId: string | null;
    /** Bit rate of the monitor (bit/s). */
    baud: number;
    /** Appended to every line that is sent. */
    lineEnding: SerialLineEnding;
  };
}

export interface FirmwareImage {
  /** File name shown to the user (no path). */
  name: string;
  /** Intel HEX text. */
  hex: string;
}

export interface SimulationSettings {
  formatVersion: string;
  analysis: AnalysisSettings;
  instruments: InstrumentSettings;
  /** Firmware per microcontroller component ID. */
  firmware: Record<string, FirmwareImage>;
  display: { netVoltages: boolean; pinCurrents: boolean };
}

export const SCOPE_CHANNEL_COUNT = 4;
export const LOGIC_CHANNEL_LIMIT = 16;

export function defaultSimulationSettings(): SimulationSettings {
  return {
    formatVersion: SIMULATION_SETTINGS_VERSION,
    analysis: {
      transient: { stopTime: 0.01, timeStep: 0.00001, start: 'operating-point' },
      ac: { startFrequency: 1, stopFrequency: 1_000_000, pointsPerDecade: 20, inputComponentId: null, output: null },
      dcSweep: { sourceComponentId: null, start: 0, stop: 5, step: 0.1 },
      interactive: { timeStep: 0.0001, realTimeFactor: 1 },
    },
    instruments: {
      multimeter: { mode: 'dc-voltage', positive: null, negative: null },
      oscilloscope: {
        channels: Array.from({ length: SCOPE_CHANNEL_COUNT }, (_, index) => ({ enabled: index === 0, pin: null, coupling: 'dc' as const, voltsPerDivision: null })),
        timePerDivision: null,
        trigger: { enabled: false, channel: 0, level: 0, edge: 'rising' },
      },
      functionGenerator: { enabled: false, waveform: 'sine', frequency: 1000, amplitude: 1, offset: 0, dutyCycle: 0.5, positive: null, negative: null },
      powerSupply: { enabled: false, voltage: 5, currentLimit: 1, positive: null, negative: null },
      logicAnalyzer: { channels: [] },
      serialMonitor: { componentId: null, baud: 9600, lineEnding: 'lf' },
    },
    firmware: {},
    display: { netVoltages: false, pinCurrents: false },
  };
}

/* ------------------------------------------------------------------ */
/* Reading untrusted data                                              */
/* ------------------------------------------------------------------ */

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isId = (value: unknown): value is string => typeof value === 'string' && ID_PATTERN.test(value);

function numberIn(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : fallback;
}

function oneOf<Value extends string>(value: unknown, allowed: readonly Value[], fallback: Value): Value {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as Value) : fallback;
}

function pinOrNull(value: unknown): PinReference | null {
  if (!isRecord(value) || !isId(value.componentId) || !isId(value.pinId)) return null;
  return { componentId: value.componentId, pinId: value.pinId };
}

const bool = (value: unknown, fallback: boolean): boolean => (typeof value === 'boolean' ? value : fallback);

/**
 * True for text that has the form of an Intel HEX file: records of a colon followed by
 * hexadecimal digits, one per line. The content of the records (addresses, checksums) is
 * checked by the simulation engine when the program is loaded; this keeps anything that is not
 * a program image out of the project settings in the first place.
 */
export function isIntelHexText(text: string): boolean {
  if (text.length === 0 || text.length > MAX_FIRMWARE_CHARACTERS) return false;
  let records = 0;
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === '') continue;
    if (!/^:[0-9A-Fa-f]{10,600}$/.test(line.trim())) return false;
    records += 1;
  }
  return records > 0;
}

export function sanitizeSimulationSettings(raw: unknown): SimulationSettings {
  const defaults = defaultSimulationSettings();
  if (!isRecord(raw)) return defaults;
  const analysis = isRecord(raw.analysis) ? raw.analysis : {};
  const instruments = isRecord(raw.instruments) ? raw.instruments : {};
  const transient = isRecord(analysis.transient) ? analysis.transient : {};
  const ac = isRecord(analysis.ac) ? analysis.ac : {};
  const sweep = isRecord(analysis.dcSweep) ? analysis.dcSweep : {};
  const interactive = isRecord(analysis.interactive) ? analysis.interactive : {};
  const multimeter = isRecord(instruments.multimeter) ? instruments.multimeter : {};
  const oscilloscope = isRecord(instruments.oscilloscope) ? instruments.oscilloscope : {};
  const trigger = isRecord(oscilloscope.trigger) ? oscilloscope.trigger : {};
  const generator = isRecord(instruments.functionGenerator) ? instruments.functionGenerator : {};
  const supply = isRecord(instruments.powerSupply) ? instruments.powerSupply : {};
  const logic = isRecord(instruments.logicAnalyzer) ? instruments.logicAnalyzer : {};
  const monitor = isRecord(instruments.serialMonitor) ? instruments.serialMonitor : {};
  const display = isRecord(raw.display) ? raw.display : {};
  const d = defaults;

  const rawChannels = Array.isArray(oscilloscope.channels) ? oscilloscope.channels : [];
  const channels = d.instruments.oscilloscope.channels.map((fallback, index): ScopeChannelSettings => {
    const channel = isRecord(rawChannels[index]) ? (rawChannels[index] as Record<string, unknown>) : {};
    const volts = channel.voltsPerDivision;
    return {
      enabled: bool(channel.enabled, fallback.enabled),
      pin: pinOrNull(channel.pin),
      coupling: oneOf(channel.coupling, ['dc', 'ac'] as const, 'dc'),
      voltsPerDivision: typeof volts === 'number' && Number.isFinite(volts) && volts > 0 && volts <= 1e6 ? volts : null,
    };
  });

  const firmware: Record<string, FirmwareImage> = {};
  if (isRecord(raw.firmware)) {
    for (const [componentId, image] of Object.entries(raw.firmware).slice(0, 64)) {
      if (!isId(componentId) || !isRecord(image)) continue;
      const { name, hex } = image;
      if (typeof name !== 'string' || typeof hex !== 'string' || !isIntelHexText(hex)) continue;
      firmware[componentId] = { name: name.replace(/[\\/]/g, '_').slice(0, 120), hex };
    }
  }

  const timePerDivision = oscilloscope.timePerDivision;
  const startFrequency = numberIn(ac.startFrequency, d.analysis.ac.startFrequency, 1e-6, 1e12);
  const stopFrequency = numberIn(ac.stopFrequency, d.analysis.ac.stopFrequency, 1e-6, 1e12);

  return {
    formatVersion: SIMULATION_SETTINGS_VERSION,
    analysis: {
      transient: {
        stopTime: numberIn(transient.stopTime, d.analysis.transient.stopTime, 1e-12, 1e6),
        timeStep: numberIn(transient.timeStep, d.analysis.transient.timeStep, 1e-15, 1e6),
        start: oneOf(transient.start, ['operating-point', 'zero-state'] as const, 'operating-point'),
      },
      ac: {
        startFrequency: Math.min(startFrequency, stopFrequency),
        stopFrequency: Math.max(startFrequency, stopFrequency),
        pointsPerDecade: Math.round(numberIn(ac.pointsPerDecade, d.analysis.ac.pointsPerDecade, 1, 1000)),
        inputComponentId: isId(ac.inputComponentId) ? ac.inputComponentId : null,
        output: pinOrNull(ac.output),
      },
      dcSweep: {
        sourceComponentId: isId(sweep.sourceComponentId) ? sweep.sourceComponentId : null,
        start: numberIn(sweep.start, d.analysis.dcSweep.start, -1e9, 1e9),
        stop: numberIn(sweep.stop, d.analysis.dcSweep.stop, -1e9, 1e9),
        step: numberIn(sweep.step, d.analysis.dcSweep.step, 1e-12, 1e9),
      },
      interactive: {
        timeStep: numberIn(interactive.timeStep, d.analysis.interactive.timeStep, 1e-9, 1),
        realTimeFactor: numberIn(interactive.realTimeFactor, d.analysis.interactive.realTimeFactor, 1e-6, 1000),
      },
    },
    instruments: {
      multimeter: {
        mode: oneOf(multimeter.mode, ['dc-voltage', 'ac-voltage', 'dc-current', 'ac-current', 'resistance', 'continuity', 'diode'] as const, 'dc-voltage'),
        positive: pinOrNull(multimeter.positive),
        negative: pinOrNull(multimeter.negative),
      },
      oscilloscope: {
        channels,
        timePerDivision: typeof timePerDivision === 'number' && Number.isFinite(timePerDivision) && timePerDivision > 0 && timePerDivision <= 1e6 ? timePerDivision : null,
        trigger: {
          enabled: bool(trigger.enabled, false),
          channel: Math.round(numberIn(trigger.channel, 0, 0, SCOPE_CHANNEL_COUNT - 1)),
          level: numberIn(trigger.level, 0, -1e6, 1e6),
          edge: oneOf(trigger.edge, ['rising', 'falling'] as const, 'rising'),
        },
      },
      functionGenerator: {
        enabled: bool(generator.enabled, false),
        waveform: oneOf(generator.waveform, ['sine', 'square', 'triangle', 'pulse', 'dc'] as const, 'sine'),
        frequency: numberIn(generator.frequency, d.instruments.functionGenerator.frequency, 1e-6, 1e9),
        amplitude: numberIn(generator.amplitude, d.instruments.functionGenerator.amplitude, 0, 1e6),
        offset: numberIn(generator.offset, 0, -1e6, 1e6),
        dutyCycle: numberIn(generator.dutyCycle, 0.5, 0.001, 0.999),
        positive: pinOrNull(generator.positive),
        negative: pinOrNull(generator.negative),
      },
      powerSupply: {
        enabled: bool(supply.enabled, false),
        voltage: numberIn(supply.voltage, d.instruments.powerSupply.voltage, 0, 1e6),
        currentLimit: numberIn(supply.currentLimit, d.instruments.powerSupply.currentLimit, 1e-9, 1e6),
        positive: pinOrNull(supply.positive),
        negative: pinOrNull(supply.negative),
      },
      logicAnalyzer: {
        channels: (Array.isArray(logic.channels) ? logic.channels : []).map(pinOrNull).filter((pin): pin is PinReference => pin !== null).slice(0, LOGIC_CHANNEL_LIMIT),
      },
      serialMonitor: {
        componentId: isId(monitor.componentId) ? monitor.componentId : null,
        baud: Math.round(numberIn(monitor.baud, d.instruments.serialMonitor.baud, 50, 4_000_000)),
        lineEnding: oneOf(monitor.lineEnding, SERIAL_LINE_ENDINGS, 'lf'),
      },
    },
    firmware,
    display: { netVoltages: bool(display.netVoltages, false), pinCurrents: bool(display.pinCurrents, false) },
  };
}

const cache = new WeakMap<object, SimulationSettings>();
let defaultsCache: SimulationSettings | null = null;

/** Settings of a project (the same object for the same stored value, so React can compare by identity). */
export function readSimulationSettings(project: Pick<Project, 'extensions'> | null | undefined): SimulationSettings {
  const raw = project?.extensions?.[SIMULATION_EXTENSION_KEY];
  if (!isRecord(raw)) return (defaultsCache ??= defaultSimulationSettings());
  let settings = cache.get(raw);
  if (!settings) {
    settings = sanitizeSimulationSettings(raw);
    cache.set(raw, settings);
  }
  return settings;
}

/** Source of a DC sweep that has not been chosen yet: no component carries this identifier. */
export const UNSELECTED_SOURCE_ID = 'unselected-source';

/** The analysis to run: the given type with the parameters stored in the project. */
export function analysisFromSettings(type: SimulationAnalysisType, settings: SimulationSettings): SimulationAnalysis {
  switch (type) {
    case 'dc-operating-point':
      return { type };
    case 'transient':
      return { type, stopTime: settings.analysis.transient.stopTime, timeStep: Math.min(settings.analysis.transient.timeStep, settings.analysis.transient.stopTime) };
    case 'ac-sweep':
      return {
        type,
        startFrequency: settings.analysis.ac.startFrequency,
        stopFrequency: settings.analysis.ac.stopFrequency,
        pointsPerDecade: settings.analysis.ac.pointsPerDecade,
      };
    case 'dc-sweep': {
      const sweep = settings.analysis.dcSweep;
      // A sweep without a chosen source stays a sweep: the translation refuses it with a note
      // rather than some other analysis being run in its place.
      return { type, sourceComponentId: sweep.sourceComponentId ?? UNSELECTED_SOURCE_ID, parameterId: 'voltage', start: sweep.start, stop: sweep.stop, step: sweep.step };
    }
    case 'interactive':
      return { type, timeStep: settings.analysis.interactive.timeStep, realTimeFactor: settings.analysis.interactive.realTimeFactor };
  }
}
