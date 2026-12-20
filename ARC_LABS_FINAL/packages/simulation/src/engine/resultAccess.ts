/**
 * Sonuç erişim yardımcıları: `SimulationResult` üzerinde saf okuma işlevleri.
 * Bileşen ve bacak kimlikleri proje anlık görüntüsündeki kararlı kimliklerdir;
 * 3B motor (PC 2) nesne eşlemesini bu kimliklerle yapar.
 */

import type {
  ComponentResult,
  Diagnostic,
  DiagnosticSeverity,
  DigitalTrace,
  FrequencySignal,
  Id,
  PinReference,
  SimulationResult,
  Waveform,
} from '../shared/types.ts';

/** Düğüm gerilimi (V); düğüm yoksa undefined. */
export function getNodeVoltage(result: SimulationResult, nodeId: Id): number | undefined {
  return result.nodeVoltages[nodeId];
}

/** Bileşen bacağının gerilimi (V, toprağa göre). */
export function getPinVoltage(result: SimulationResult, pin: PinReference): number | undefined {
  return result.components[pin.componentId]?.pinVoltages[pin.pinId];
}

/** İki bacak arasındaki gerilim farkı (V). */
export function getVoltageBetween(
  result: SimulationResult,
  positive: PinReference,
  negative: PinReference,
): number | undefined {
  const a = getPinVoltage(result, positive);
  const b = getPinVoltage(result, negative);
  return a === undefined || b === undefined ? undefined : a - b;
}

/** Bacaktan bileşenin içine akan akım (A). */
export function getPinCurrent(result: SimulationResult, pin: PinReference): number | undefined {
  return result.components[pin.componentId]?.pinCurrents[pin.pinId];
}

/** Dal akımı (gerilim kaynağı / bobin dal bilinmeyeni; etiket `<eleman>#<sıra>`). */
export function getBranchCurrent(result: SimulationResult, branchId: Id): number | undefined {
  return result.branchCurrents[branchId];
}

export function getComponentResult(result: SimulationResult, componentId: Id): ComponentResult | undefined {
  return result.components[componentId];
}

/** Analog dalga biçimi (sonda kimliğiyle). */
export function getWaveform(result: SimulationResult, id: string): { time: Float64Array; signal: Waveform } | undefined {
  const signal = result.waveforms?.signals.find((entry) => entry.id === id);
  if (signal === undefined || result.waveforms === undefined) return undefined;
  return { time: result.waveforms.time, signal };
}

export function getDigitalTrace(result: SimulationResult, id: string): DigitalTrace | undefined {
  return result.waveforms?.digital.find((entry) => entry.id === id);
}

export function getFrequencySignal(result: SimulationResult, id: string): FrequencySignal | undefined {
  if (id === 'transfer') return result.frequencyResponse?.transfer;
  return result.frequencyResponse?.signals.find((entry) => entry.id === id);
}

export interface DiagnosticFilter {
  severity?: DiagnosticSeverity;
  code?: string;
  componentId?: Id;
}

export function getDiagnostics(result: SimulationResult, filter: DiagnosticFilter = {}): Diagnostic[] {
  return result.diagnostics.filter(
    (entry) =>
      (filter.severity === undefined || entry.severity === filter.severity) &&
      (filter.code === undefined || entry.code === filter.code) &&
      (filter.componentId === undefined || entry.componentIds.includes(filter.componentId)),
  );
}

/** Sonuçta simülasyonu engelleyen hata var mı. */
export function hasErrors(result: SimulationResult): boolean {
  return result.status === 'failed' || result.diagnostics.some((entry) => entry.severity === 'error');
}

/** Dalga biçiminde doğrusal ara değerleme ile t anındaki değer. */
export function sampleWaveform(time: ArrayLike<number>, values: ArrayLike<number>, at: number): number {
  const count = Math.min(time.length, values.length);
  if (count === 0) return Number.NaN;
  if (at <= (time[0] as number)) return values[0] as number;
  if (at >= (time[count - 1] as number)) return values[count - 1] as number;
  let low = 0;
  let high = count - 1;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if ((time[middle] as number) <= at) low = middle;
    else high = middle;
  }
  const t0 = time[low] as number;
  const t1 = time[high] as number;
  const v0 = values[low] as number;
  const v1 = values[high] as number;
  return t1 === t0 ? v1 : v0 + ((v1 - v0) * (at - t0)) / (t1 - t0);
}
