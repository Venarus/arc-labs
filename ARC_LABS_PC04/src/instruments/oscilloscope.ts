/**
 * Sanal osiloskop: geçici durum sonucundaki dalga biçimleri üzerinde zaman
 * tabanı, tetikleme, örnekleme, imleç ve otomatik ölçümler.
 *
 * Osiloskop devreyi yüklemez (ideal prob); gösterilen her değer simülasyon
 * sonucundaki örneklerden doğrusal ara değerleme ile elde edilir.
 */

import { DiagnosticCollector } from '../diagnostics/collector.ts';
import type { Locale } from '../locales/index.ts';
import type { Diagnostic, SimulationResult } from '../shared/types.ts';
import { levelCrossings, measureWaveform, resample, valueAt } from './measurements.ts';
import type { WaveformMeasurements } from './measurements.ts';

export interface OscilloscopeChannel {
  /** Sonuçtaki dalga biçimi kimliği (sonda kimliği, ör. "v(out)"). */
  signalId: string;
  label?: string;
  /** Dikey ölçek (V/bölme); verilmezse otomatik (1-2-5 dizisi). */
  voltsPerDivision?: number;
  /** Dikey konum (V): ekran merkezine karşılık gelen gerilim. */
  offset?: number;
  /** 'ac': ortalama çıkarılır. */
  coupling?: 'dc' | 'ac';
  enabled?: boolean;
}

export interface OscilloscopeTrigger {
  /** Tetik kaynağı kanalının `signalId` değeri. */
  source: string;
  level: number;
  edge: 'rising' | 'falling';
  /** 'auto': tetik bulunamazsa serbest çalışma; 'normal': tetik yoksa görüntü yok. */
  mode?: 'auto' | 'normal';
  /** Tetik histerezisi (V). */
  hysteresis?: number;
  /** Aramaya başlanacak en erken an (s). */
  holdoff?: number;
}

export interface OscilloscopeConfig {
  channels: OscilloscopeChannel[];
  /** Zaman tabanı (s/bölme). */
  timePerDivision: number;
  /** Yatay bölme sayısı (varsayılan 10) ve dikey bölme sayısı (varsayılan 8). */
  horizontalDivisions?: number;
  verticalDivisions?: number;
  /** Tetik noktasının ekrandaki yatay konumu (0..1, varsayılan 0,5). */
  triggerPosition?: number;
  trigger?: OscilloscopeTrigger;
  /** Ekran başına örnek sayısı (varsayılan 1000). */
  samples?: number;
  /** İmleç zamanları (s, mutlak simülasyon zamanı). */
  cursors?: { t1: number; t2: number };
  locale?: Locale;
}

export interface OscilloscopeChannelCapture {
  signalId: string;
  label: string;
  unit: string;
  voltsPerDivision: number;
  offset: number;
  coupling: 'dc' | 'ac';
  /** Ekran penceresindeki örnekler (düzgün aralıklı). */
  time: Float64Array;
  values: Float64Array;
  /** Dikey ekran sınırlarını aşan örnek var mı. */
  clipped: boolean;
  measurements: WaveformMeasurements;
  cursor?: { v1: number; v2: number; deltaV: number };
}

export interface OscilloscopeCapture {
  triggered: boolean;
  /** Tetik anı (s); serbest çalışmada null. */
  triggerTime: number | null;
  windowStart: number;
  windowEnd: number;
  timePerDivision: number;
  sampleInterval: number;
  channels: OscilloscopeChannelCapture[];
  cursors?: { t1: number; t2: number; deltaT: number; frequency: number | null };
  diagnostics: Diagnostic[];
}

/** 1-2-5 dizisinden, `span` değerini `divisions` bölmeye sığdıran en küçük ölçek. */
export function autoScale(span: number, divisions: number): number {
  if (!(span > 0) || !Number.isFinite(span)) return 1;
  const raw = span / divisions;
  const decade = Math.pow(10, Math.floor(Math.log10(raw)));
  for (const step of [1, 2, 5, 10]) {
    if (step * decade >= raw * (1 - 1e-12)) return step * decade;
  }
  return 10 * decade;
}

export function captureOscilloscope(result: SimulationResult, config: OscilloscopeConfig): OscilloscopeCapture {
  const diagnostics = new DiagnosticCollector(config.locale ?? 'tr');
  const horizontal = config.horizontalDivisions ?? 10;
  const vertical = config.verticalDivisions ?? 8;
  const samples = Math.max(2, Math.min(Math.floor(config.samples ?? 1000), 1_000_000));
  const waveforms = result.waveforms;
  const empty: OscilloscopeCapture = {
    triggered: false,
    triggerTime: null,
    windowStart: 0,
    windowEnd: 0,
    timePerDivision: config.timePerDivision,
    sampleInterval: 0,
    channels: [],
    diagnostics: [],
  };
  const invalid = (detail: string): OscilloscopeCapture => {
    diagnostics.add('INSTR_INVALID_CONFIGURATION', { params: { detail } });
    return { ...empty, diagnostics: diagnostics.list() };
  };
  if (!(config.timePerDivision > 0) || !Number.isFinite(config.timePerDivision)) return invalid('osiloskop: zaman tabanı (s/bölme) pozitif olmalı.');
  if (waveforms === undefined || waveforms.time.length < 2) return invalid('osiloskop: sonuçta dalga biçimi yok (geçici durum analizi gerekli).');
  const time = waveforms.time;
  const first = time[0] as number;
  const last = time[time.length - 1] as number;
  const span = horizontal * config.timePerDivision;
  const find = (id: string) => waveforms.signals.find((signal) => signal.id === id);
  const active = config.channels.filter((channel) => channel.enabled !== false);
  if (active.length === 0) return invalid('osiloskop: en az bir etkin kanal gerekli.');
  for (const channel of active) {
    if (find(channel.signalId) === undefined) {
      return invalid(`osiloskop: "${channel.signalId}" sinyali sonuçta yok (mevcut: ${waveforms.signals.map((signal) => signal.id).join(', ')}).`);
    }
  }

  // Tetikleme
  let triggerTime: number | null = null;
  const position = Math.min(1, Math.max(0, config.triggerPosition ?? 0.5));
  if (config.trigger !== undefined) {
    const source = find(config.trigger.source);
    if (source === undefined) return invalid(`osiloskop: tetik kaynağı "${config.trigger.source}" sonuçta yok.`);
    const earliest = Math.max(first + position * span, config.trigger.holdoff ?? first);
    const candidates = levelCrossings(time, source.values, config.trigger.level, config.trigger.edge === 'rising', config.trigger.hysteresis ?? 0);
    // Ekranın tamamı kayıt içinde kalacak ilk tetik noktası; yoksa pencere koşulunu sağlayan son nokta.
    const fitting = candidates.filter((t) => t >= earliest && t + (1 - position) * span <= last);
    if (fitting.length > 0) triggerTime = fitting[0] as number;
    else if (candidates.length > 0) triggerTime = (candidates.filter((t) => t >= earliest)[0] ?? candidates[candidates.length - 1]) as number;
    if (triggerTime === null) {
      diagnostics.add('INSTR_NO_TRIGGER', {});
      if ((config.trigger.mode ?? 'auto') === 'normal') return { ...empty, diagnostics: diagnostics.list() };
    }
  }
  let windowStart = triggerTime !== null ? triggerTime - position * span : Math.max(first, last - span);
  let windowEnd = windowStart + span;
  // Kayıt sınırlarına kırp (kayıt dışı için değer uydurulmaz).
  if (windowStart < first) windowStart = first;
  if (windowEnd > last) windowEnd = last;

  const channels: OscilloscopeChannelCapture[] = [];
  for (const channel of active) {
    const signal = find(channel.signalId) as NonNullable<ReturnType<typeof find>>;
    const measurements = measureWaveform(time, signal.values, windowStart, windowEnd);
    const coupling = channel.coupling ?? 'dc';
    const shift = coupling === 'ac' ? measurements.mean : 0;
    const sampled = resample(time, signal.values, windowStart, windowEnd, samples);
    if (shift !== 0) for (let i = 0; i < sampled.values.length; i++) sampled.values[i] = (sampled.values[i] as number) - shift;
    const voltsPerDivision = channel.voltsPerDivision ?? autoScale(measurements.peakToPeak, vertical);
    const offset = channel.offset ?? (channel.voltsPerDivision === undefined ? (measurements.maximum + measurements.minimum) / 2 - shift : 0);
    const half = (vertical / 2) * voltsPerDivision;
    let clipped = false;
    for (const value of sampled.values) {
      if (Math.abs(value - offset) > half * (1 + 1e-9)) {
        clipped = true;
        break;
      }
    }
    const capture: OscilloscopeChannelCapture = {
      signalId: channel.signalId,
      label: channel.label ?? signal.label,
      unit: signal.unit,
      voltsPerDivision,
      offset,
      coupling,
      time: sampled.time,
      values: sampled.values,
      clipped,
      measurements,
    };
    if (config.cursors !== undefined) {
      const v1 = valueAt(time, signal.values, config.cursors.t1) - shift;
      const v2 = valueAt(time, signal.values, config.cursors.t2) - shift;
      capture.cursor = { v1, v2, deltaV: v2 - v1 };
    }
    channels.push(capture);
  }

  const capture: OscilloscopeCapture = {
    triggered: triggerTime !== null,
    triggerTime,
    windowStart,
    windowEnd,
    timePerDivision: config.timePerDivision,
    sampleInterval: (windowEnd - windowStart) / (samples - 1),
    channels,
    diagnostics: diagnostics.list(),
  };
  if (config.cursors !== undefined) {
    const deltaT = config.cursors.t2 - config.cursors.t1;
    capture.cursors = { t1: config.cursors.t1, t2: config.cursors.t2, deltaT, frequency: deltaT !== 0 ? 1 / Math.abs(deltaT) : null };
  }
  return capture;
}
