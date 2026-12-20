/**
 * Sayısal analiz test yardımcıları: motor üzerinden olay güdümlü analiz
 * çalıştırma ve sayısal izlerden seviye / geçiş okuma.
 */

import { SCHEMA_VERSION, createSimulationEngine, getDigitalTrace } from '../../src/index.ts';
import type {
  DigitalTrace,
  LogicSymbol,
  ProbeRequest,
  Project,
  ScheduledStateChange,
  SimulationLimits,
  SimulationResult,
} from '../../src/index.ts';

const SYMBOLS: readonly LogicSymbol[] = ['L', 'H', 'X', 'Z'];

export interface DigitalRunOptions {
  events?: ScheduledStateChange[];
  limits?: Partial<SimulationLimits>;
  probes?: ProbeRequest[];
  maxPoints?: number;
}

/** Projeyi motora yükler ve saf sayısal analizi çalıştırır. */
export async function runDigital(project: Project, stopTime: number, options: DigitalRunOptions = {}): Promise<SimulationResult> {
  const engine = createSimulationEngine();
  try {
    const loaded = engine.loadProject(project);
    if (!loaded.ok) throw new Error('Proje yüklenemedi: ' + loaded.diagnostics.map((entry) => entry.message).join(' | '));
    const analysis: { type: 'digital'; stopTime: number; events?: ScheduledStateChange[]; maxPoints?: number } = {
      type: 'digital',
      stopTime,
    };
    if (options.events !== undefined) analysis.events = options.events;
    if (options.maxPoints !== undefined) analysis.maxPoints = options.maxPoints;
    const request: Parameters<typeof engine.run>[0] = { schemaVersion: SCHEMA_VERSION, analysis };
    if (options.limits !== undefined) request.limits = options.limits;
    if (options.probes !== undefined) request.probes = options.probes;
    return await engine.run(request);
  } finally {
    engine.dispose();
  }
}

/** Düğüm kimliğiyle sayısal iz (`d(<düğüm>)`). */
export function traceOf(result: SimulationResult, nodeId: string): DigitalTrace {
  const trace = getDigitalTrace(result, `d(${nodeId})`) ?? getDigitalTrace(result, nodeId);
  if (trace === undefined) {
    const available = (result.waveforms?.digital ?? []).map((entry) => entry.id).join(', ');
    const messages = result.diagnostics.map((entry) => `${entry.code}: ${entry.message}`).join(' | ');
    throw new Error(`Sayısal iz bulunamadı: ${nodeId} (mevcut: ${available}) ${messages}`);
  }
  return trace;
}

/** İzin `time` anındaki seviyesi (o ana kadar gerçekleşmiş son olay). */
export function levelOfTrace(trace: DigitalTrace, time: number): LogicSymbol {
  let level: LogicSymbol = 'Z';
  for (let i = 0; i < trace.times.length; i++) {
    if ((trace.times[i] as number) <= time + 0.5e-12) level = SYMBOLS[trace.states[i] as number] as LogicSymbol;
    else break;
  }
  return level;
}

export function levelAt(result: SimulationResult, nodeId: string, time: number): LogicSymbol {
  return levelOfTrace(traceOf(result, nodeId), time);
}

export interface Transition {
  time: number;
  level: LogicSymbol;
}

/** İzdeki tüm olaylar (t = 0 başlangıç değeri dahil). */
export function transitions(result: SimulationResult, nodeId: string): Transition[] {
  const trace = traceOf(result, nodeId);
  const list: Transition[] = [];
  for (let i = 0; i < trace.times.length; i++) {
    list.push({ time: trace.times[i] as number, level: SYMBOLS[trace.states[i] as number] as LogicSymbol });
  }
  return list;
}

/** Belirli bir seviyeye geçiş zamanları (t = 0 başlangıç değeri hariç). */
export function edgesTo(result: SimulationResult, nodeId: string, level: LogicSymbol): number[] {
  return transitions(result, nodeId)
    .filter((entry, index) => index > 0 && entry.level === level)
    .map((entry) => entry.time);
}

/** Tanılama kodları. */
export function diagnosticCodes(result: SimulationResult): string[] {
  return result.diagnostics.map((entry) => entry.code);
}
