/**
 * Test yardımcıları: düşük seviye DC çözümü ve doğruluk kaydı.
 *
 * `recordAccuracy` her ölçümü (referans, ölçülen, hata, tolerans, geçti/kaldı)
 * `reports/accuracy/<dosya>.json` içine yazar; ACCURACY_REPORT.md bu gerçek
 * ölçümlerden üretilir.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from 'vitest';
import { runAcAnalysis } from '../../src/analysis/ac/acAnalysis.ts';
import type { AcAnalysisOutput } from '../../src/analysis/ac/acAnalysis.ts';
import { runDcAnalysis } from '../../src/analysis/dc/dcAnalysis.ts';
import type { DcAnalysisOutput } from '../../src/analysis/dc/dcAnalysis.ts';
import { runTransientAnalysis } from '../../src/analysis/transient/transientAnalysis.ts';
import type { TransientOutput } from '../../src/analysis/transient/transientAnalysis.ts';
import { DiagnosticCollector } from '../../src/diagnostics/collector.ts';
import { compileMixedProject } from '../../src/mixed-signal/index.ts';
import type { MixedSignalLayer } from '../../src/mixed-signal/index.ts';
import { createDefaultRegistry } from '../../src/models/index.ts';
import type { CompiledCircuit } from '../../src/netlist/builder.ts';
import { DEFAULT_LIMITS, resolveNumericalOptions } from '../../src/shared/options.ts';
import type {
  AcAnalysisSpec,
  EnvironmentInputs,
  FrequencySignal,
  NumericalOptions,
  ProbeRequest,
  Project,
  SimulationLimits,
  TransientAnalysisSpec,
} from '../../src/shared/types.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ACCURACY_DIR = join(ROOT, 'reports', 'accuracy');

export interface AccuracyRecord {
  suite: string;
  name: string;
  reference: number;
  measured: number;
  absoluteError: number;
  relativeError: number;
  tolerance: number;
  toleranceKind: 'relative' | 'absolute';
  unit: string;
  referenceSource: string;
  passed: boolean;
}

const records = new Map<string, AccuracyRecord[]>();

function flush(suite: string): void {
  mkdirSync(ACCURACY_DIR, { recursive: true });
  const file = join(ACCURACY_DIR, `${suite.replace(/[^a-z0-9-]+/gi, '_')}.json`);
  writeFileSync(file, `${JSON.stringify(records.get(suite) ?? [], null, 2)}\n`, 'utf8');
}

export interface AccuracyOptions {
  /** Göreli tolerans (varsayılan 1e-9). */
  relative?: number;
  /** Mutlak tolerans; verilirse göreli yerine kullanılır. */
  absolute?: number;
  unit?: string;
  /** Referans değerin kaynağı (analitik formül, ngspice ...). */
  source: string;
}

/**
 * Ölçülen değeri bağımsız referansla karşılaştırır, sonucu kaydeder ve doğrular.
 * Kayıt, doğrulama başarısız olsa bile yazılır (rapor gerçek durumu gösterir).
 */
export function recordAccuracy(
  suite: string,
  name: string,
  reference: number,
  measured: number,
  options: AccuracyOptions,
): void {
  const absoluteError = Math.abs(measured - reference);
  const relativeError = reference !== 0 ? absoluteError / Math.abs(reference) : absoluteError;
  const toleranceKind = options.absolute !== undefined ? 'absolute' : 'relative';
  const tolerance = options.absolute ?? options.relative ?? 1e-9;
  const passed =
    Number.isFinite(measured) && (toleranceKind === 'absolute' ? absoluteError <= tolerance : relativeError <= tolerance);
  let list = records.get(suite);
  if (list === undefined) {
    list = [];
    records.set(suite, list);
  }
  const record: AccuracyRecord = {
    suite,
    name,
    reference,
    measured,
    absoluteError,
    relativeError,
    tolerance,
    toleranceKind,
    unit: options.unit ?? '',
    referenceSource: options.source,
    passed,
  };
  const existing = list.findIndex((entry) => entry.name === name);
  if (existing >= 0) list[existing] = record;
  else list.push(record);
  flush(suite);
  expect(
    passed,
    `${name}: ölçülen ${measured}, referans ${reference}, hata ${toleranceKind === 'absolute' ? absoluteError : relativeError} > tolerans ${tolerance}`,
  ).toBe(true);
}

export interface SolveOptions {
  numerical?: Partial<NumericalOptions>;
  environment?: EnvironmentInputs;
  requiresOperatingPoint?: boolean;
}

export interface DcSolution {
  compiled: CompiledCircuit;
  diagnostics: DiagnosticCollector;
  output: DcAnalysisOutput;
  /** Düğüm gerilimi (ağ kimliğiyle). */
  v(nodeId: string): number;
  /** Bileşen bacağına giren akım. */
  i(componentId: string, pinId: string): number;
  /** Bileşende harcanan güç. */
  p(componentId: string): number;
}

export function compile(
  project: Project,
  options: SolveOptions = {},
): { compiled: CompiledCircuit; diagnostics: DiagnosticCollector; numerical: NumericalOptions; layer: MixedSignalLayer } {
  const diagnostics = new DiagnosticCollector('tr');
  const numerical = resolveNumericalOptions(options.numerical);
  const compileOptions: Parameters<typeof compileMixedProject>[1] = {
    registry: createDefaultRegistry(),
    numerical,
    limits: { ...DEFAULT_LIMITS },
    diagnostics,
    requiresOperatingPoint: options.requiresOperatingPoint ?? true,
  };
  if (options.environment !== undefined) compileOptions.environment = options.environment;
  const { compiled, layer } = compileMixedProject(project, compileOptions);
  return { compiled, diagnostics, numerical, layer };
}

/** Projeyi derler ve DC çalışma noktasını çözer (motor cephesi olmadan, çekirdek katmanları doğrudan sınar). */
export function solveDc(project: Project, options: SolveOptions = {}): DcSolution {
  const { compiled, diagnostics, numerical } = compile(project, options);
  const output = runDcAnalysis(compiled, numerical, diagnostics);
  const snapshot = output.snapshot;
  return {
    compiled,
    diagnostics,
    output,
    v(nodeId: string): number {
      if (snapshot === null) throw new Error('Çözüm yok: ' + diagnostics.list().map((d) => d.message).join(' | '));
      const value = snapshot.nodeVoltages[nodeId];
      if (value === undefined) throw new Error(`Düğüm bulunamadı: ${nodeId}`);
      return value;
    },
    i(componentId: string, pinId: string): number {
      if (snapshot === null) throw new Error('Çözüm yok: ' + diagnostics.list().map((d) => d.message).join(' | '));
      const value = snapshot.components[componentId]?.pinCurrents[pinId];
      if (value === undefined) throw new Error(`Akım bulunamadı: ${componentId}.${pinId}`);
      return value;
    },
    p(componentId: string): number {
      if (snapshot === null) throw new Error('Çözüm yok: ' + diagnostics.list().map((d) => d.message).join(' | '));
      const value = snapshot.components[componentId]?.power;
      if (value === undefined) throw new Error(`Bileşen bulunamadı: ${componentId}`);
      return value;
    },
  };
}

export interface AnalysisOptions extends SolveOptions {
  probes?: ProbeRequest[];
  limits?: Partial<SimulationLimits>;
}

export interface AcSolution {
  compiled: CompiledCircuit;
  diagnostics: DiagnosticCollector;
  output: AcAnalysisOutput;
  frequencies: Float64Array;
  /** Sonda sinyali (kimliğiyle). */
  signal(id: string): FrequencySignal;
  transfer(): FrequencySignal;
}

/** Projeyi derler ve AC analizini yürütür. */
export function solveAc(project: Project, spec: Omit<AcAnalysisSpec, 'type'>, options: AnalysisOptions = {}): AcSolution {
  const { compiled, diagnostics, numerical } = compile(project, options);
  const limits = { ...DEFAULT_LIMITS, ...(options.limits ?? {}) };
  const output = runAcAnalysis(compiled, { type: 'ac', ...spec }, numerical, limits, options.probes, diagnostics);
  const fail = (): never => {
    throw new Error('AC sonucu yok: ' + diagnostics.list().map((d) => d.message).join(' | '));
  };
  return {
    compiled,
    diagnostics,
    output,
    frequencies: output.frequencyResponse?.frequencies ?? new Float64Array(0),
    signal(id: string): FrequencySignal {
      const response = output.frequencyResponse ?? fail();
      const found = response.signals.find((entry) => entry.id === id);
      if (found === undefined) throw new Error(`AC sinyali bulunamadı: ${id} (mevcut: ${response.signals.map((s) => s.id).join(', ')})`);
      return found;
    },
    transfer(): FrequencySignal {
      const response = output.frequencyResponse ?? fail();
      if (response.transfer === undefined) throw new Error('Aktarım işlevi istenmedi.');
      return response.transfer;
    },
  };
}

export interface TransientSolution {
  compiled: CompiledCircuit;
  diagnostics: DiagnosticCollector;
  output: TransientOutput;
  time: Float64Array;
  /** Dalga biçimi örnekleri (sonda kimliğiyle). */
  wave(id: string): Float64Array;
  /** Doğrusal ara değerleme ile t anındaki değer. */
  at(id: string, time: number): number;
}

/** Sıralı zaman dizisinde doğrusal ara değerleme. */
export function interpolate(time: ArrayLike<number>, values: ArrayLike<number>, at: number): number {
  const count = time.length;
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

/** Projeyi derler ve geçici durum analizini yürütür. */
export function solveTransient(
  project: Project,
  spec: Omit<TransientAnalysisSpec, 'type'>,
  options: AnalysisOptions = {},
): TransientSolution {
  const startMode = spec.startMode ?? 'auto';
  const { compiled, diagnostics, numerical, layer } = compile(project, {
    ...options,
    requiresOperatingPoint: options.requiresOperatingPoint ?? startMode !== 'initial-conditions',
  });
  const limits = { ...DEFAULT_LIMITS, ...(options.limits ?? {}) };
  const output = runTransientAnalysis(
    compiled,
    { type: 'transient', ...spec },
    numerical,
    limits,
    options.probes,
    diagnostics,
    layer.componentCount > 0 ? { coSimulator: layer } : {},
  );
  const waveforms = output.waveforms;
  const wave = (id: string): Float64Array => {
    if (waveforms === null) throw new Error('Dalga biçimi yok: ' + diagnostics.list().map((d) => d.message).join(' | '));
    const found = waveforms.signals.find((entry) => entry.id === id);
    if (found === undefined) {
      throw new Error(`Dalga biçimi bulunamadı: ${id} (mevcut: ${waveforms.signals.map((s) => s.id).join(', ')})`);
    }
    return found.values;
  };
  return {
    compiled,
    diagnostics,
    output,
    time: waveforms?.time ?? new Float64Array(0),
    wave,
    at(id: string, time: number): number {
      return interpolate(waveforms?.time ?? [], wave(id), time);
    },
  };
}

/** Tanılama kodlarının listesi (okunaklı doğrulamalar için). */
export function codes(diagnostics: DiagnosticCollector): string[] {
  return diagnostics.list().map((entry) => entry.code);
}

/**
 * Her düğümde Kirchhoff akım yasası artığını eleman sondalarından bağımsız
 * olarak hesaplar (matris çözümünü kullanmaz). Dönen değer en büyük |ΣI|.
 */
export function kclResidual(solution: DcSolution): number {
  const circuit = solution.compiled.circuit;
  const sums = new Float64Array(circuit.nodeCount);
  const x = solution.output.system.x;
  for (const element of circuit.elements) {
    const probe = element.probe(x, 0);
    for (let k = 0; k < element.nodes.length; k++) {
      const node = element.nodes[k] as number;
      sums[node] = (sums[node] as number) + (probe.currents[k] ?? 0);
    }
  }
  let worst = 0;
  for (let node = 1; node < sums.length; node++) worst = Math.max(worst, Math.abs(sums[node] as number));
  return worst;
}
