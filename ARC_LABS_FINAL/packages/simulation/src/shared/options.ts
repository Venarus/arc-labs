import type { NumericalOptions, SimulationLimits } from './types.ts';
import { NOMINAL_TEMPERATURE_C } from './constants.ts';

/**
 * Varsayılan sayısal toleranslar. SPICE geleneğindeki adlar korunmuştur;
 * `reltol` doğruluk öncelikli olarak SPICE varsayılanından (1e-3) daha sıkıdır.
 */
export const DEFAULT_NUMERICAL_OPTIONS: Readonly<NumericalOptions> = Object.freeze({
  reltol: 1e-6,
  vntol: 1e-6,
  abstol: 1e-12,
  gmin: 1e-12,
  floatingNodeConductance: 1e-12,
  maxDcIterations: 200,
  maxTransientIterations: 30,
  pivotAbsoluteTolerance: 1e-13,
  pivotRelativeTolerance: 1e-3,
  solver: 'auto',
  denseThreshold: 40,
  temperatureC: NOMINAL_TEMPERATURE_C,
  lteReltol: 1e-4,
  lteAbstol: 1e-6,
  gminStepping: true,
  sourceStepping: true,
});

/** Geçersiz veya aşırı karmaşık devrelerin uygulamayı dondurmasını önleyen sınırlar. */
export const DEFAULT_LIMITS: Readonly<SimulationLimits> = Object.freeze({
  maxComponents: 20_000,
  maxUnknowns: 60_000,
  maxTimeSteps: 5_000_000,
  maxWallTimeMs: 10 * 60 * 1000,
  maxWaveformPoints: 20_000,
  maxWaveformBytes: 64 * 1024 * 1024,
  maxWaveformSignals: 256,
  maxFrequencyPoints: 100_000,
  maxSweepPoints: 100_000,
  maxDigitalEvents: 5_000_000,
  maxDeltaCycles: 1_000,
  maxMcuCycles: 2_000_000_000,
  maxFirmwareBytes: 256 * 1024,
  maxNetlistBytes: 2 * 1024 * 1024,
  maxDiagnostics: 500,
});

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export class OptionError extends Error {
  readonly option: string;
  readonly value: unknown;
  constructor(option: string, value: unknown, reason: string) {
    super(`Geçersiz seçenek '${option}' = ${String(value)}: ${reason}`);
    this.name = 'OptionError';
    this.option = option;
    this.value = value;
  }
}

/** Kullanıcı seçeneklerini doğrular ve varsayılanlarla birleştirir. */
export function resolveNumericalOptions(partial?: Partial<NumericalOptions>): NumericalOptions {
  const merged: NumericalOptions = { ...DEFAULT_NUMERICAL_OPTIONS, ...(partial ?? {}) };
  const positive: (keyof NumericalOptions)[] = [
    'reltol',
    'vntol',
    'abstol',
    'pivotAbsoluteTolerance',
    'pivotRelativeTolerance',
    'lteReltol',
    'lteAbstol',
  ];
  for (const key of positive) {
    const value = merged[key];
    if (!isFiniteNumber(value) || value <= 0) {
      throw new OptionError(key, value, 'pozitif sonlu bir sayı olmalı');
    }
  }
  const nonNegative: (keyof NumericalOptions)[] = ['gmin', 'floatingNodeConductance'];
  for (const key of nonNegative) {
    const value = merged[key];
    if (!isFiniteNumber(value) || value < 0) {
      throw new OptionError(key, value, 'negatif olmayan sonlu bir sayı olmalı');
    }
  }
  if (merged.reltol >= 1) throw new OptionError('reltol', merged.reltol, '1 den küçük olmalı');
  const counts: (keyof NumericalOptions)[] = ['maxDcIterations', 'maxTransientIterations', 'denseThreshold'];
  for (const key of counts) {
    const value = merged[key];
    if (!isFiniteNumber(value) || value < 1 || !Number.isInteger(value)) {
      throw new OptionError(key, value, 'pozitif tam sayı olmalı');
    }
  }
  if (!isFiniteNumber(merged.temperatureC) || merged.temperatureC < -273.15 || merged.temperatureC > 1000) {
    throw new OptionError('temperatureC', merged.temperatureC, '-273.15 ile 1000 °C arasında olmalı');
  }
  if (merged.solver !== 'auto' && merged.solver !== 'dense' && merged.solver !== 'sparse') {
    throw new OptionError('solver', merged.solver, "'auto', 'dense' veya 'sparse' olmalı");
  }
  return merged;
}

export function resolveLimits(partial?: Partial<SimulationLimits>): SimulationLimits {
  const merged: SimulationLimits = { ...DEFAULT_LIMITS, ...(partial ?? {}) };
  for (const key of Object.keys(DEFAULT_LIMITS) as (keyof SimulationLimits)[]) {
    const value = merged[key];
    if (typeof value !== 'number' || Number.isNaN(value) || value <= 0) {
      throw new OptionError(`limits.${key}`, value, 'pozitif bir sayı olmalı');
    }
  }
  return merged;
}
