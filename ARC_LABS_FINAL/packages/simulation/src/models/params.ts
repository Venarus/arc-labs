import type { ParameterMap, ParameterValue } from '../shared/types.ts';
import { parseEngineeringValue } from '../shared/units.ts';
import { ParameterError } from './types.ts';
import type { ParamReader, ParameterSpec } from './types.ts';

export interface ParameterIssue {
  parameter: string;
  value: string;
  detail: string;
  kind: 'invalid' | 'unknown';
}

export interface ResolvedParameters {
  reader: ParamReader;
  issues: ParameterIssue[];
}

class ParamBag implements ParamReader {
  private readonly values: Map<string, ParameterValue>;

  constructor(values: Map<string, ParameterValue>) {
    this.values = values;
  }

  has(name: string): boolean {
    const value = this.values.get(name);
    return value !== undefined && value !== null;
  }

  raw(name: string): ParameterValue | undefined {
    return this.values.get(name);
  }

  num(name: string): number {
    const value = this.values.get(name);
    if (typeof value !== 'number') {
      throw new ParameterError(name, value, `'${name}' parametresi sayısal bir değere sahip değil.`);
    }
    return value;
  }

  numOr(name: string, fallback: number): number {
    const value = this.values.get(name);
    return typeof value === 'number' ? value : fallback;
  }

  str(name: string): string {
    const value = this.values.get(name);
    if (typeof value !== 'string') {
      throw new ParameterError(name, value, `'${name}' parametresi metin değerine sahip değil.`);
    }
    return value;
  }

  strOr(name: string, fallback: string): string {
    const value = this.values.get(name);
    return typeof value === 'string' ? value : fallback;
  }

  bool(name: string): boolean {
    return this.values.get(name) === true;
  }

  toObject(): ParameterMap {
    const result: ParameterMap = {};
    for (const [key, value] of this.values) result[key] = value;
    return result;
  }
}

function coerceBoolean(value: ParameterValue): boolean | undefined {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const text = value.trim().toLowerCase();
    if (['true', '1', 'on', 'yes', 'evet', 'açık', 'acik'].includes(text)) return true;
    if (['false', '0', 'off', 'no', 'hayır', 'hayir', 'kapalı', 'kapali'].includes(text)) return false;
  }
  return undefined;
}

function describe(value: ParameterValue | undefined): string {
  if (value === undefined) return 'tanımsız';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

/**
 * Parametreleri çözümler: model varsayılanları ← tanım parametreleri ← örnek parametreleri.
 * Sayısal parametreler mühendislik gösterimli metin kabul eder ("4.7k", "100n").
 * Geçersiz değerler ASLA sessizce düzeltilmez; `issues` içinde bildirilir.
 */
export function resolveParameters(
  specs: readonly ParameterSpec[],
  ...layers: (ParameterMap | undefined)[]
): ResolvedParameters {
  const issues: ParameterIssue[] = [];
  const values = new Map<string, ParameterValue>();
  const lookup = new Map<string, ParameterSpec>();
  for (const spec of specs) {
    lookup.set(spec.name.toLowerCase(), spec);
    for (const alias of spec.aliases ?? []) lookup.set(alias.toLowerCase(), spec);
    if (spec.default !== undefined) values.set(spec.name, spec.default);
  }

  for (const layer of layers) {
    if (!layer) continue;
    for (const [key, rawValue] of Object.entries(layer)) {
      const spec = lookup.get(key.toLowerCase());
      if (!spec) {
        // Simülasyonla ilgisiz alanlar (renk, etiket ...) kaydedilir ama doğrulanmaz.
        values.set(key, rawValue);
        issues.push({ parameter: key, value: describe(rawValue), detail: '', kind: 'unknown' });
        continue;
      }
      if (rawValue === null || rawValue === undefined) continue; // "verilmedi"
      switch (spec.type) {
        case 'number': {
          const numeric = typeof rawValue === 'string' ? parseEngineeringValue(rawValue) : rawValue;
          if (typeof numeric !== 'number' || Number.isNaN(numeric)) {
            issues.push({
              parameter: spec.name,
              value: describe(rawValue),
              detail: 'Sayısal bir değer bekleniyor.',
              kind: 'invalid',
            });
            break;
          }
          const allowInfinity = spec.max === undefined || spec.max === Number.POSITIVE_INFINITY;
          if (!Number.isFinite(numeric) && !(allowInfinity && numeric === Number.POSITIVE_INFINITY)) {
            issues.push({
              parameter: spec.name,
              value: describe(rawValue),
              detail: 'Sonlu bir değer bekleniyor.',
              kind: 'invalid',
            });
            break;
          }
          if (spec.min !== undefined && (spec.exclusiveMin ? numeric <= spec.min : numeric < spec.min)) {
            issues.push({
              parameter: spec.name,
              value: describe(rawValue),
              detail: `Değer ${spec.exclusiveMin ? '>' : '>='} ${spec.min}${spec.unit ? ` ${spec.unit}` : ''} olmalı.`,
              kind: 'invalid',
            });
            break;
          }
          if (spec.max !== undefined && numeric > spec.max) {
            issues.push({
              parameter: spec.name,
              value: describe(rawValue),
              detail: `Değer <= ${spec.max}${spec.unit ? ` ${spec.unit}` : ''} olmalı.`,
              kind: 'invalid',
            });
            break;
          }
          values.set(spec.name, numeric);
          break;
        }
        case 'boolean': {
          const flag = coerceBoolean(rawValue);
          if (flag === undefined) {
            issues.push({
              parameter: spec.name,
              value: describe(rawValue),
              detail: 'Mantıksal (true/false) bir değer bekleniyor.',
              kind: 'invalid',
            });
            break;
          }
          values.set(spec.name, flag);
          break;
        }
        case 'enum': {
          const text = String(rawValue);
          const match = (spec.values ?? []).find((candidate) => candidate.toLowerCase() === text.toLowerCase());
          if (match === undefined) {
            issues.push({
              parameter: spec.name,
              value: describe(rawValue),
              detail: `Geçerli değerler: ${(spec.values ?? []).join(', ')}.`,
              kind: 'invalid',
            });
            break;
          }
          values.set(spec.name, match);
          break;
        }
        case 'string':
          values.set(spec.name, String(rawValue));
          break;
        case 'json':
          values.set(spec.name, rawValue);
          break;
      }
    }
  }

  for (const spec of specs) {
    if (spec.required && !values.has(spec.name)) {
      issues.push({
        parameter: spec.name,
        value: 'tanımsız',
        detail: 'Zorunlu parametre verilmedi.',
        kind: 'invalid',
      });
    }
  }
  return { reader: new ParamBag(values), issues };
}
