/**
 * Sonuç serileştirme: tipli diziler (Float64Array, Uint8Array) düz JSON
 * dizilerine dönüştürülür ve geri yüklenir. Sürümlü JSON alışverişi
 * (`contracts/simulation-result.schema.json`) bu biçimi tanımlar.
 *
 * JSON sonlu olmayan sayıları taşıyamaz: NaN ve ±Infinity `null` olarak yazılır
 * ve geri yüklemede NaN olur (bilgi kaybı yalnızca ±Infinity işaretindedir;
 * bu değerler yalnızca tanımsız büyüklüklerde ortaya çıkar).
 */

import type {
  DigitalTrace,
  FrequencyResponse,
  FrequencySignal,
  SimulationResult,
  SweepResult,
  Waveform,
  WaveformSet,
} from '../shared/types.ts';

type Plain = unknown;

function plainNumber(value: number): number | null {
  return Number.isFinite(value) ? value : null;
}

function plainArray(values: ArrayLike<number>): (number | null)[] {
  const result = new Array<number | null>(values.length);
  for (let i = 0; i < values.length; i++) result[i] = plainNumber(values[i] as number);
  return result;
}

function deepPlain(value: unknown): Plain {
  if (value === null || value === undefined) return value ?? null;
  if (typeof value === 'number') return plainNumber(value);
  if (typeof value !== 'object') return value;
  if (ArrayBuffer.isView(value)) return plainArray(value as unknown as ArrayLike<number>);
  if (Array.isArray(value)) return value.map((item) => deepPlain(item));
  const result: Record<string, Plain> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (item === undefined) continue;
    result[key] = deepPlain(item);
  }
  return result;
}

/** Sonucu JSON'a yazılabilir düz nesneye çevirir. */
export function serializeResult(result: SimulationResult): Record<string, unknown> {
  return deepPlain(result) as Record<string, unknown>;
}

/** Sonucu JSON metnine çevirir. */
export function resultToJson(result: SimulationResult, indent?: number): string {
  return JSON.stringify(serializeResult(result), null, indent);
}

function toFloat64(values: unknown): Float64Array {
  if (!Array.isArray(values)) return new Float64Array(0);
  const result = new Float64Array(values.length);
  for (let i = 0; i < values.length; i++) {
    const value = values[i] as unknown;
    result[i] = typeof value === 'number' ? value : Number.NaN;
  }
  return result;
}

function reviveNumbers(record: Record<string, unknown>, keys: readonly string[]): void {
  for (const key of keys) if (record[key] === null) record[key] = Number.NaN;
}

function reviveWaveform(signal: Record<string, unknown>): Waveform {
  return { ...(signal as unknown as Waveform), values: toFloat64(signal.values) };
}

function reviveFrequencySignal(signal: Record<string, unknown>): FrequencySignal {
  return {
    ...(signal as unknown as FrequencySignal),
    real: toFloat64(signal.real),
    imag: toFloat64(signal.imag),
    magnitude: toFloat64(signal.magnitude),
    magnitudeDb: toFloat64(signal.magnitudeDb),
    phaseDeg: toFloat64(signal.phaseDeg),
  };
}

/** `serializeResult` çıktısından (veya JSON.parse sonucundan) tipli dizileri geri kurar. */
export function deserializeResult(plain: unknown): SimulationResult {
  if (typeof plain !== 'object' || plain === null) throw new TypeError('Sonuç nesnesi bekleniyor.');
  const source = JSON.parse(JSON.stringify(plain)) as Record<string, unknown>;
  const convergence = source.convergence as Record<string, unknown> | undefined;
  if (convergence) reviveNumbers(convergence, ['residualNorm', 'maxDelta']);
  const result = source as unknown as SimulationResult;

  const waveforms = source.waveforms as Record<string, unknown> | undefined;
  if (waveforms) {
    const set: WaveformSet = {
      ...(waveforms as unknown as WaveformSet),
      time: toFloat64(waveforms.time),
      signals: ((waveforms.signals as Record<string, unknown>[]) ?? []).map(reviveWaveform),
      digital: ((waveforms.digital as Record<string, unknown>[]) ?? []).map((trace) => ({
        ...(trace as unknown as DigitalTrace),
        times: toFloat64(trace.times),
        states: Uint8Array.from(Array.isArray(trace.states) ? (trace.states as number[]) : []),
      })),
    };
    result.waveforms = set;
  }
  const response = source.frequencyResponse as Record<string, unknown> | undefined;
  if (response) {
    const revived: FrequencyResponse = {
      ...(response as unknown as FrequencyResponse),
      frequencies: toFloat64(response.frequencies),
      signals: ((response.signals as Record<string, unknown>[]) ?? []).map(reviveFrequencySignal),
    };
    if (response.transfer) revived.transfer = reviveFrequencySignal(response.transfer as Record<string, unknown>);
    result.frequencyResponse = revived;
  }
  const sweep = source.sweep as Record<string, unknown> | undefined;
  if (sweep) {
    const revived: SweepResult = {
      ...(sweep as unknown as SweepResult),
      values: toFloat64(sweep.values),
      signals: ((sweep.signals as Record<string, unknown>[]) ?? []).map(reviveWaveform),
    };
    result.sweep = revived;
  }
  return result;
}

/** Sonuçtaki aktarılabilir (transferable) arabellekleri toplar: işçi iletilerinde kopyasız aktarım için. */
export function collectTransferables(result: SimulationResult): ArrayBuffer[] {
  const buffers = new Set<ArrayBuffer>();
  const add = (view: ArrayBufferView | undefined): void => {
    if (view && view.buffer instanceof ArrayBuffer && view.byteOffset === 0 && view.byteLength === view.buffer.byteLength) {
      buffers.add(view.buffer);
    }
  };
  if (result.waveforms) {
    add(result.waveforms.time);
    for (const signal of result.waveforms.signals) add(signal.values);
    for (const trace of result.waveforms.digital) {
      add(trace.times);
      add(trace.states);
    }
  }
  if (result.frequencyResponse) {
    add(result.frequencyResponse.frequencies);
    const signals = [...result.frequencyResponse.signals];
    if (result.frequencyResponse.transfer) signals.push(result.frequencyResponse.transfer);
    for (const signal of signals) {
      add(signal.real);
      add(signal.imag);
      add(signal.magnitude);
      add(signal.magnitudeDb);
      add(signal.phaseDeg);
    }
  }
  if (result.sweep) {
    add(result.sweep.values);
    for (const signal of result.sweep.signals) add(signal.values);
  }
  return Array.from(buffers);
}
