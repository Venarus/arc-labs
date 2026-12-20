/**
 * Sanal mantık analizörü: sayısal izler (olay listeleri) üzerinde çok kanallı
 * yakalama, tetikleme ve zamanlama ölçümleri. L / H / X / Z durumlarının
 * tamamı korunur; örnekler arasında değer uydurulmaz (izler olay tabanlıdır).
 */

import { DiagnosticCollector } from '../diagnostics/collector.ts';
import type { Locale } from '../locales/index.ts';
import type { Diagnostic, DigitalTrace, LogicSymbol, SimulationResult } from '../shared/types.ts';

const SYMBOLS: readonly LogicSymbol[] = ['L', 'H', 'X', 'Z'];

export type LogicTriggerCondition =
  | { channel: string; type: 'rising' | 'falling' | 'change' }
  /** Tüm verilen kanalların aynı anda belirtilen seviyelerde olması (desen tetikleme). */
  | { type: 'pattern'; levels: Record<string, LogicSymbol> };

export interface LogicAnalyzerConfig {
  /** İz kimlikleri (ör. "d(clk)"). */
  channels: string[];
  trigger?: LogicTriggerCondition;
  /** Tetik öncesi ve sonrası yakalama süreleri (s). Verilmezse tüm kayıt. */
  preTrigger?: number;
  postTrigger?: number;
  /** Kanal başına en fazla olay (varsayılan 100 000). */
  maxEvents?: number;
  locale?: Locale;
}

export interface LogicChannelCapture {
  id: string;
  label: string;
  /** Pencere başındaki durum ve pencere içindeki olaylar. */
  initial: LogicSymbol;
  times: Float64Array;
  states: LogicSymbol[];
  /** Zamanlama ölçümleri (yalnızca L/H geçişlerinden). */
  risingEdges: number;
  fallingEdges: number;
  /** Ardışık yükselen kenarlar arası ortalama süre (s); iki kenardan azsa null. */
  period: number | null;
  frequency: number | null;
  /** Yüksek seviyede geçen sürenin pencere süresine oranı. */
  highFraction: number;
  /** En kısa yüksek ve alçak darbe genişlikleri (s); yoksa null. */
  minHighPulse: number | null;
  minLowPulse: number | null;
  truncated: boolean;
}

export interface LogicAnalyzerCapture {
  triggered: boolean;
  triggerTime: number | null;
  windowStart: number;
  windowEnd: number;
  channels: LogicChannelCapture[];
  diagnostics: Diagnostic[];
}

/** İzin `time` anındaki durumu (ilk olaydan önce Z). */
export function logicLevelAt(trace: DigitalTrace, time: number): LogicSymbol {
  let low = 0;
  let high = trace.times.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((trace.times[middle] as number) <= time) low = middle + 1;
    else high = middle;
  }
  return low === 0 ? 'Z' : (SYMBOLS[trace.states[low - 1] as number] ?? 'X');
}

function findTrigger(traces: Map<string, DigitalTrace>, condition: LogicTriggerCondition, from: number): number | null {
  if (condition.type === 'pattern') {
    const entries = Object.entries(condition.levels);
    const involved = entries.map(([id]) => traces.get(id)).filter((trace): trace is DigitalTrace => trace !== undefined);
    if (involved.length !== entries.length) return null;
    // Aday anlar: ilgili kanallardaki tüm olay zamanları.
    const candidates = new Set<number>([from]);
    for (const trace of involved) for (const time of trace.times) if (time >= from) candidates.add(time);
    const sorted = Array.from(candidates).sort((a, b) => a - b);
    let previouslyMatched = true; // başlangıçta zaten sağlanan desen tetik sayılmaz
    for (const time of sorted) {
      const matched = entries.every(([id, level]) => logicLevelAt(traces.get(id) as DigitalTrace, time) === level);
      if (matched && !previouslyMatched) return time;
      previouslyMatched = matched;
    }
    return null;
  }
  const trace = traces.get(condition.channel);
  if (trace === undefined) return null;
  for (let i = 1; i < trace.times.length; i++) {
    const time = trace.times[i] as number;
    if (time < from) continue;
    const before = SYMBOLS[trace.states[i - 1] as number];
    const after = SYMBOLS[trace.states[i] as number];
    if (condition.type === 'change') return time;
    if (condition.type === 'rising' && before === 'L' && after === 'H') return time;
    if (condition.type === 'falling' && before === 'H' && after === 'L') return time;
  }
  return null;
}

export function captureLogicAnalyzer(result: SimulationResult, config: LogicAnalyzerConfig): LogicAnalyzerCapture {
  const diagnostics = new DiagnosticCollector(config.locale ?? 'tr');
  const available = result.waveforms?.digital ?? [];
  const traces = new Map<string, DigitalTrace>();
  for (const trace of available) traces.set(trace.id, trace);
  const fail = (detail: string): LogicAnalyzerCapture => {
    diagnostics.add('INSTR_INVALID_CONFIGURATION', { params: { detail } });
    return { triggered: false, triggerTime: null, windowStart: 0, windowEnd: 0, channels: [], diagnostics: diagnostics.list() };
  };
  if (config.channels.length === 0) return fail('mantık analizörü: en az bir kanal gerekli.');
  for (const id of config.channels) {
    if (!traces.has(id)) return fail(`mantık analizörü: "${id}" izi sonuçta yok (mevcut: ${available.map((trace) => trace.id).join(', ')}).`);
  }
  const recordEnd = Math.max(result.simulationTime, ...available.map((trace) => (trace.times.length > 0 ? (trace.times[trace.times.length - 1] as number) : 0)));
  let triggerTime: number | null = null;
  if (config.trigger !== undefined) {
    triggerTime = findTrigger(traces, config.trigger, config.preTrigger ?? 0);
    if (triggerTime === null) diagnostics.add('INSTR_NO_TRIGGER', {});
  }
  const windowStart = triggerTime !== null && config.preTrigger !== undefined ? Math.max(0, triggerTime - config.preTrigger) : 0;
  const windowEnd = triggerTime !== null && config.postTrigger !== undefined ? Math.min(recordEnd, triggerTime + config.postTrigger) : recordEnd;
  const maxEvents = Math.max(2, config.maxEvents ?? 100_000);

  const channels: LogicChannelCapture[] = config.channels.map((id) => {
    const trace = traces.get(id) as DigitalTrace;
    const initial = logicLevelAt(trace, windowStart);
    const times: number[] = [];
    const states: LogicSymbol[] = [];
    let truncated = false;
    for (let i = 0; i < trace.times.length; i++) {
      const time = trace.times[i] as number;
      if (time <= windowStart || time > windowEnd) continue;
      if (times.length >= maxEvents) {
        truncated = true;
        break;
      }
      times.push(time);
      states.push(SYMBOLS[trace.states[i] as number] ?? 'X');
    }
    // Zamanlama ölçümleri
    let rising = 0;
    let falling = 0;
    let highTime = 0;
    let minHigh: number | null = null;
    let minLow: number | null = null;
    const risingTimes: number[] = [];
    let level = initial;
    let since = windowStart;
    let sinceIsEdge = false;
    const close = (until: number, complete: boolean): void => {
      const width = until - since;
      if (level === 'H') {
        highTime += width;
        if (complete && sinceIsEdge) minHigh = minHigh === null ? width : Math.min(minHigh, width);
      } else if (level === 'L' && complete && sinceIsEdge) {
        minLow = minLow === null ? width : Math.min(minLow, width);
      }
    };
    for (let i = 0; i < times.length; i++) {
      const time = times[i] as number;
      const next = states[i] as LogicSymbol;
      close(time, true);
      if (level === 'L' && next === 'H') {
        rising++;
        risingTimes.push(time);
      } else if (level === 'H' && next === 'L') falling++;
      level = next;
      since = time;
      sinceIsEdge = true;
    }
    close(windowEnd, false);
    const period = risingTimes.length >= 2 ? ((risingTimes[risingTimes.length - 1] as number) - (risingTimes[0] as number)) / (risingTimes.length - 1) : null;
    return {
      id,
      label: trace.label,
      initial,
      times: Float64Array.from(times),
      states,
      risingEdges: rising,
      fallingEdges: falling,
      period,
      frequency: period !== null && period > 0 ? 1 / period : null,
      highFraction: windowEnd > windowStart ? highTime / (windowEnd - windowStart) : 0,
      minHighPulse: minHigh,
      minLowPulse: minLow,
      truncated,
    };
  });
  return { triggered: triggerTime !== null, triggerTime, windowStart, windowEnd, channels, diagnostics: diagnostics.list() };
}
