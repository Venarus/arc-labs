import type { ParameterMap } from '../../shared/types.ts';
import type { ModelPinSpec, ParamReader, ParameterSpec, ValidationRecord } from '../types.ts';

/** Durum alanını okur; yoksa aynı adlı parametreye düşer. */
export function stateBoolean(state: ParameterMap, params: ParamReader, name: string): boolean {
  const value = state[name];
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') return ['true', '1', 'on'].includes(value.toLowerCase());
  return params.bool(name);
}

export function stateNumber(state: ParameterMap, params: ParamReader, name: string, fallback: number): number {
  const value = state[name];
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return params.numOr(name, fallback);
}

export function stateString(state: ParameterMap, params: ParamReader, name: string, fallback: string): string {
  const value = state[name];
  if (typeof value === 'string') return value;
  return params.strOr(name, fallback);
}

export function pin(id: string, aliases: string[] = [], role?: ModelPinSpec['role']): ModelPinSpec {
  const spec: ModelPinSpec = { id };
  // Bacak adları büyük/küçük harfe duyarsız eşlenir: kimlikle aynı olan veya yinelenen takma adlar atılır.
  const seen = new Set<string>([id.toLowerCase()]);
  const unique = aliases.filter((alias) => {
    const key = alias.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (unique.length > 0) spec.aliases = unique;
  if (role !== undefined) spec.role = role;
  return spec;
}

/** Olağan kullanımda boş bırakılabilen uç (bkz. `ModelPinSpec.optional`). */
export function optionalPin(id: string, aliases: string[] = [], role?: ModelPinSpec['role']): ModelPinSpec {
  return { ...pin(id, aliases, role), optional: true };
}

export function numberParam(
  name: string,
  unit: string,
  description: string,
  options: Partial<Omit<ParameterSpec, 'name' | 'type' | 'unit' | 'description'>> = {},
): ParameterSpec {
  return { name, type: 'number', unit, description, ...options };
}

export function booleanParam(name: string, description: string, defaultValue = false): ParameterSpec {
  return { name, type: 'boolean', description, default: defaultValue };
}

export function enumParam(name: string, values: string[], defaultValue: string, description: string): ParameterSpec {
  return { name, type: 'enum', values, default: defaultValue, description };
}

/** Simülasyon sürerken değiştirilebilen parametre: model değerini canlı durumdan okur (`p.num`, `io.number` …). */
export function live(spec: ParameterSpec): ParameterSpec {
  return { ...spec, live: true };
}

export function validated(reference: string, ...tests: string[]): ValidationRecord {
  return { reference, tests: Array.from(new Set(tests)) };
}

export function clamp(value: number, low: number, high: number): number {
  return value < low ? low : value > high ? high : value;
}

/** Ortak isteğe bağlı sınır parametreleri (varsayılanı YOK: verilmezse denetim yapılmaz). */
export const RATING_PARAMETERS: ParameterSpec[] = [
  numberParam('maxCurrent', 'A', 'Modellenen en büyük akım sınırı (verilmezse denetlenmez).', {
    min: 0,
    exclusiveMin: true,
  }),
  numberParam('maxVoltage', 'V', 'Modellenen en büyük gerilim sınırı (verilmezse denetlenmez).', {
    min: 0,
    exclusiveMin: true,
  }),
  numberParam('maxPower', 'W', 'Modellenen en büyük güç sınırı (verilmezse denetlenmez).', {
    min: 0,
    exclusiveMin: true,
    aliases: ['powerRating'],
  }),
];
