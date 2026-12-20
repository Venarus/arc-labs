/**
 * Başarım ölçümleri: yaklaşık 10 / 50 / 100 / 500 / 1000 bileşenli temsilî devreler.
 *
 * Her (devre türü, boyut) çifti AYRI bir Node sürecinde koşar; böylece tepe bellek
 * (işletim sisteminin bildirdiği en büyük çalışma kümesi) o koşuya aittir. Ölçülenler:
 * duvar saati süresi, CPU süresi, tepe RAM, bağımsız referansa göre sayısal hata,
 * Newton yineleme sayısı ve zaman adımı / olay sayıları. Hiçbir değer elle yazılmaz:
 * PERFORMANCE_REPORT.md ve reports/benchmarks.json bu betiğin çıktısıdır.
 *
 * Kullanım: node --expose-gc benchmarks/run-benchmarks.ts [--sizes 10,50,100] [--runs 3]
 */

import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus, release, totalmem, type } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ProjectBuilder, SCHEMA_VERSION, createSimulationEngine, getDigitalTrace, getNodeVoltage, getWaveform, sampleWaveform, thermalVoltage } from '../src/index.ts';
import type { Project, SimulationRequest, SimulationResult } from '../src/index.ts';
import { blinkSource, buildHex } from '../examples/firmware/sources.ts';

const FILE = fileURLToPath(import.meta.url);
const ROOT = join(dirname(FILE), '..');
const DEFAULT_SIZES = [10, 50, 100, 500, 1000];

interface BenchCase {
  project: Project;
  request: SimulationRequest;
  /** Bağımsız referansa göre en büyük hata. */
  error(result: SimulationResult): number;
  errorLabel: string;
  /** İş birimi (zaman adımı, frekans noktası, olay ...) sayısı ve adı. */
  work(result: SimulationResult): { count: number; unit: string };
}

interface BenchKind {
  id: string;
  title: string;
  analysis: string;
  reference: string;
  scalable: boolean;
  build(size: number): BenchCase;
}

/* ------------------------------------------------------------------ */
/* Devre üreteçleri ve bağımsız referanslar                             */
/* ------------------------------------------------------------------ */

function bisect(f: (x: number) => number, low: number, high: number): number {
  let a = low;
  let b = high;
  for (let i = 0; i < 200; i++) {
    const middle = 0.5 * (a + b);
    if (f(middle) > 0) b = middle;
    else a = middle;
  }
  return 0.5 * (a + b);
}

/** Doğrusal DC: direnç merdiveni. Referans: sondan başa eşdeğer direnç yinelemesi (MNA kullanılmaz). */
function dcLadder(size: number): BenchCase {
  const stages = Math.max(1, Math.floor((size - 1) / 2));
  const series = 10;
  const shunt = 10e3;
  const supply = 10;
  const builder = new ProjectBuilder(`bench-dc-ladder-${size}`).add('V1', 'dc-voltage-source', { voltage: supply });
  const grounded: string[] = ['V1.neg'];
  let previous = 'V1.pos';
  for (let k = 1; k <= stages; k++) {
    builder.add(`RS${k}`, 'resistor', { resistance: series }).add(`RP${k}`, 'resistor', { resistance: shunt });
    builder.connect(`n${k - 1}`, [previous, `RS${k}.a`]);
    builder.connect(`n${k}`, [`RS${k}.b`, `RP${k}.a`]);
    previous = `RP${k}.a`;
    grounded.push(`RP${k}.b`);
  }
  builder.ground(grounded);
  // tail[k]: k düğümünden sağa bakınca görülen direnç (k'daki paralel kol dahil).
  const tail = new Float64Array(stages + 2);
  tail[stages] = shunt;
  for (let k = stages - 1; k >= 1; k--) tail[k] = 1 / (1 / shunt + 1 / (series + (tail[k + 1] as number)));
  const reference = new Float64Array(stages + 1);
  reference[0] = supply;
  for (let k = 1; k <= stages; k++) reference[k] = ((reference[k - 1] as number) * (tail[k] as number)) / (series + (tail[k] as number));
  return {
    project: builder.build(),
    request: { schemaVersion: SCHEMA_VERSION, analysis: { type: 'dc' } },
    errorLabel: 'düğüm gerilimlerinde en büyük göreli hata',
    error(result) {
      let worst = 0;
      for (let k = 1; k <= stages; k++) {
        const expected = reference[k] as number;
        worst = Math.max(worst, Math.abs((getNodeVoltage(result, `n${k}`) ?? Number.NaN) - expected) / expected);
      }
      return worst;
    },
    work: () => ({ count: 1, unit: 'çözüm' }),
  };
}

/** Doğrusal olmayan DC: ortak 1 Ω kaynak direnci üzerinden beslenen LED + direnç kolları. */
function dcLedBank(size: number): BenchCase {
  const branches = Math.max(1, Math.floor((size - 1) / 2));
  const vt = thermalVoltage(25);
  const led = { vf: 2.0, iforward: 0.02, n: 2.0, rs: 8 };
  const is = led.iforward / Math.expm1((led.vf - led.iforward * led.rs) / (led.n * vt));
  const supply = 5;
  const sourceResistance = 1;
  const builder = new ProjectBuilder(`bench-dc-led-${size}`).add('V1', 'dc-voltage-source', { voltage: supply, internalResistance: sourceResistance });
  const rail: string[] = ['V1.pos'];
  const grounded: string[] = ['V1.neg'];
  const counts = new Map<number, number>();
  for (let b = 1; b <= branches; b++) {
    const resistance = 220 + 10 * (b % 10);
    counts.set(resistance, (counts.get(resistance) ?? 0) + 1);
    builder.add(`R${b}`, 'resistor', { resistance }).add(`D${b}`, 'led', { color: 'red' });
    builder.connect(`a${b}`, [`R${b}.b`, `D${b}.anode`]);
    rail.push(`R${b}.a`);
    grounded.push(`D${b}.cathode`);
  }
  builder.connect('rail', rail).ground(grounded);
  const branchCurrent = (voltage: number, resistance: number): number =>
    bisect((current) => current * (resistance + led.rs) + led.n * vt * Math.log1p(current / is) - voltage, 0, voltage / resistance);
  const total = (voltage: number): number => {
    let sum = 0;
    for (const [resistance, count] of counts) sum += count * branchCurrent(voltage, resistance);
    return sum;
  };
  const railVoltage = bisect((voltage) => total(voltage) - (supply - voltage) / sourceResistance, 1e-6, supply);
  return {
    project: builder.build(),
    request: { schemaVersion: SCHEMA_VERSION, analysis: { type: 'dc' } },
    errorLabel: 'ortak düğüm geriliminde göreli hata',
    error: (result) => Math.abs((getNodeVoltage(result, 'rail') ?? Number.NaN) - railVoltage) / railVoltage,
    work: () => ({ count: 1, unit: 'çözüm' }),
  };
}

const TAU = 1e-3;

/** Tamponlu (VCVS) RC katlarının art arda bağlanması; her kat τ = 1 ms. */
function rcCascade(size: number, name: string, source: Record<string, string | number>): { builder: ProjectBuilder; stages: number } {
  const stages = Math.max(1, Math.floor((size - 1) / 3));
  const builder = new ProjectBuilder(`bench-${name}-${size}`).add('V1', 'voltage-source', source);
  const grounded: string[] = ['V1.neg'];
  let previous = 'V1.pos';
  for (let k = 1; k <= stages; k++) {
    builder
      .add(`R${k}`, 'resistor', { resistance: 1000 })
      .add(`C${k}`, 'capacitor', { capacitance: 1e-6, initialVoltage: 0 })
      .add(`E${k}`, 'vcvs', { gain: 1 });
    builder.connect(`b${k - 1}`, [previous, `R${k}.a`]);
    builder.connect(`c${k}`, [`R${k}.b`, `C${k}.pos`, `E${k}.cpos`]);
    previous = `E${k}.pos`;
    grounded.push(`C${k}.neg`, `E${k}.neg`, `E${k}.cneg`);
  }
  builder.add('RL', 'resistor', { resistance: 10e3 }).connect(`b${stages}`, [previous, 'RL.a']);
  grounded.push('RL.b');
  builder.ground(grounded);
  return { builder, stages };
}

/** Geçici durum: basamak yanıtı. Referans: V_k(t) = 1 − e^(−x)·Σ_{j<k} x^j/j!, x = t/τ (Erlang dağılımı). */
function transientCascade(size: number): BenchCase {
  const { builder, stages } = rcCascade(size, 'tran-cascade', { waveform: 'dc', voltage: 1 });
  const checked = Math.min(stages, 8);
  const reference = (k: number, time: number): number => {
    const x = time / TAU;
    let term = 1;
    let sum = 1;
    for (let j = 1; j < k; j++) {
      term *= x / j;
      sum += term;
    }
    return 1 - Math.exp(-x) * sum;
  };
  const probes: SimulationRequest['probes'] = [];
  for (let k = 1; k <= checked; k++) probes.push({ kind: 'node-voltage', nodeId: `c${k}`, id: `c${k}` });
  return {
    project: builder.build(),
    request: { schemaVersion: SCHEMA_VERSION, analysis: { type: 'transient', stopTime: 5 * TAU, maxStep: TAU / 40, startMode: 'initial-conditions' }, probes },
    errorLabel: 'kat çıkışlarında en büyük mutlak hata (1 V basamak)',
    error(result) {
      let worst = 0;
      for (let k = 1; k <= checked; k++) {
        const wave = getWaveform(result, `c${k}`);
        if (wave === undefined) return Number.NaN;
        for (const time of [0.5 * TAU, TAU, 2 * TAU, 3.5 * TAU, 5 * TAU]) {
          worst = Math.max(worst, Math.abs(sampleWaveform(wave.time, wave.signal.values, time) - reference(k, time)));
        }
      }
      return worst;
    },
    work: (result) => ({ count: result.convergence.acceptedSteps ?? 0, unit: 'zaman adımı' }),
  };
}

/** AC: aynı kaskat. Referans: H_k(f) = (1 + j·2πf·τ)^(−k). */
function acCascade(size: number): BenchCase {
  const { builder, stages } = rcCascade(size, 'ac-cascade', { waveform: 'sine', amplitude: 1, frequency: 1000, acMagnitude: 1 });
  const checked = Math.min(stages, 8);
  const probes: SimulationRequest['probes'] = [];
  for (let k = 1; k <= checked; k++) probes.push({ kind: 'node-voltage', nodeId: `c${k}`, id: `c${k}` });
  return {
    project: builder.build(),
    request: { schemaVersion: SCHEMA_VERSION, analysis: { type: 'ac', sweep: 'decade', startFrequency: 10, stopFrequency: 100e3, points: 25 }, probes },
    errorLabel: 'kat çıkışlarında en büyük karmaşık hata |H − H_ref|',
    error(result) {
      const response = result.frequencyResponse;
      if (response === undefined) return Number.NaN;
      let worst = 0;
      for (let k = 1; k <= checked; k++) {
        const signal = response.signals.find((entry) => entry.id === `c${k}`);
        if (signal === undefined) return Number.NaN;
        for (let i = 0; i < response.frequencies.length; i++) {
          const w = 2 * Math.PI * (response.frequencies[i] as number) * TAU;
          const magnitude = (1 + w * w) ** (-k / 2);
          const phase = -k * Math.atan(w);
          worst = Math.max(worst, Math.hypot((signal.real[i] as number) - magnitude * Math.cos(phase), (signal.imag[i] as number) - magnitude * Math.sin(phase)));
        }
      }
      return worst;
    },
    work: (result) => ({ count: result.frequencyResponse?.frequencies.length ?? 0, unit: 'frekans noktası' }),
  };
}

/** Sayısal: saat + evirici zinciri (5 ns yayılım gecikmesi). Referans: k. çıkış = saat kenarı + k·5 ns. */
function digitalChain(size: number): BenchCase {
  const gates = Math.max(1, size - 1);
  const delay = 5e-9;
  const builder = new ProjectBuilder(`bench-digital-${size}`).add('CLK', 'clock-source', { frequency: 1e6 });
  let previous = 'CLK.out';
  for (let k = 1; k <= gates; k++) {
    builder.add(`U${k}`, 'logic-not', { propagationDelay: delay });
    builder.connect(`n${k - 1}`, [previous, `U${k}.a`]);
    previous = `U${k}.y`;
  }
  builder.add('P1', 'logic-probe').connect(`n${gates}`, [previous, 'P1.in']);
  const stopTime = 30e-6;
  return {
    project: builder.build(),
    request: { schemaVersion: SCHEMA_VERSION, analysis: { type: 'digital', stopTime }, probes: [{ kind: 'node-voltage', nodeId: `n${gates}` }, { kind: 'node-voltage', nodeId: 'n0' }] },
    errorLabel: 'son kapı çıkış kenarlarında en büyük zaman hatası (s)',
    error(result) {
      const clock = getDigitalTrace(result, 'd(n0)');
      const last = getDigitalTrace(result, `d(n${gates})`);
      if (clock === undefined || last === undefined) return Number.NaN;
      const expected: number[] = [];
      for (let i = 1; i < clock.times.length; i++) {
        const time = (clock.times[i] as number) + gates * delay;
        if (time <= stopTime) expected.push(time);
      }
      // İlk yerleşme olayları atlanır: son `expected.length` olay saat kenarlarına karşılık gelir.
      if (last.times.length < expected.length || expected.length < 10) return Number.NaN;
      const offset = last.times.length - expected.length;
      let worst = 0;
      for (let i = 0; i < expected.length; i++) worst = Math.max(worst, Math.abs((last.times[offset + i] as number) - (expected[i] as number)));
      return worst;
    },
    work: (result) => ({ count: Math.round((result.simulationTime * 2e6 + 1) * gates), unit: 'kapı olayı (yaklaşık)' }),
  };
}

/** Karma sinyal: Arduino Uno yanıp sönme yazılımı + LED (50 ms = 800 000 işlemci çevrimi). */
function mcuBlink(): BenchCase {
  const delayCount = 2000;
  const interval = (4 * delayCount + 5) * 62.5e-9;
  const project = new ProjectBuilder('bench-mcu')
    .add('U1', 'arduino-uno', { firmware: buildHex(blinkSource(delayCount)) })
    .add('R1', 'resistor', { resistance: 220 })
    .add('D1', 'led', { color: 'red' })
    .connect('d13', ['U1.D13', 'R1.a'])
    .connect('anode', ['R1.b', 'D1.anode'])
    .ground(['U1.GND', 'D1.cathode'])
    .build();
  return {
    project,
    request: { schemaVersion: SCHEMA_VERSION, analysis: { type: 'transient', stopTime: 50e-3 }, probes: [{ kind: 'node-voltage', nodeId: 'd13', id: 'vd13' }] },
    errorLabel: 'D13 tersleme aralığında en büyük zaman hatası (s)',
    error(result) {
      const trace = getDigitalTrace(result, 'd(U1.D13)');
      if (trace === undefined || trace.times.length < 20) return Number.NaN;
      let worst = 0;
      for (let i = 3; i < trace.times.length; i++) worst = Math.max(worst, Math.abs((trace.times[i] as number) - (trace.times[i - 1] as number) - interval));
      return worst;
    },
    work: (result) => ({ count: Number(result.components.U1?.state.cycles ?? 0), unit: 'işlemci çevrimi' }),
  };
}

/** Saf sayısal: Arduino Uno yanıp sönme yazılımı + mantık sondası (200 ms = 3 200 000 işlemci çevrimi). */
function mcuDigital(): BenchCase {
  const delayCount = 2000;
  const interval = (4 * delayCount + 5) * 62.5e-9;
  const project = new ProjectBuilder('bench-mcu-digital')
    .add('U1', 'arduino-uno', { firmware: buildHex(blinkSource(delayCount)) })
    .add('P1', 'logic-probe')
    .connect('d13', ['U1.D13', 'P1.in'])
    .build();
  return {
    project,
    request: { schemaVersion: SCHEMA_VERSION, analysis: { type: 'digital', stopTime: 200e-3 } },
    errorLabel: 'D13 tersleme aralığında en büyük zaman hatası (s)',
    error(result) {
      const trace = getDigitalTrace(result, 'd(d13)');
      if (trace === undefined || trace.times.length < 20) return Number.NaN;
      let worst = 0;
      for (let i = 3; i < trace.times.length; i++) worst = Math.max(worst, Math.abs((trace.times[i] as number) - (trace.times[i - 1] as number) - interval));
      return worst;
    },
    work: (result) => ({ count: Number(result.components.U1?.state.cycles ?? 0), unit: 'işlemci çevrimi' }),
  };
}

const KINDS: BenchKind[] = [  { id: 'dc-ladder', title: 'Doğrusal DC — direnç merdiveni', analysis: 'dc', reference: 'eşdeğer direnç yinelemesi (analitik)', scalable: true, build: dcLadder },
  { id: 'dc-led-bank', title: 'Doğrusal olmayan DC — LED + direnç kolları', analysis: 'dc', reference: 'Shockley denklemlerinin iç içe ikiye bölme çözümü', scalable: true, build: dcLedBank },
  { id: 'tran-cascade', title: 'Geçici durum — tamponlu RC kaskadı (basamak yanıtı, 5τ)', analysis: 'transient', reference: 'Erlang basamak yanıtı (analitik)', scalable: true, build: transientCascade },
  { id: 'ac-cascade', title: 'AC — tamponlu RC kaskadı (10 Hz–100 kHz, 101 nokta)', analysis: 'ac', reference: 'H_k(f) = (1 + j2πfτ)^(−k) (analitik)', scalable: true, build: acCascade },
  { id: 'digital-chain', title: 'Sayısal — evirici zinciri (1 MHz saat, 30 µs)', analysis: 'digital', reference: 'kenar zamanı = saat kenarı + k·t_pd', scalable: true, build: digitalChain },
  { id: 'mcu-blink', title: 'Karma sinyal — Arduino Uno + LED (50 ms, 16 MHz)', analysis: 'mixed', reference: 'komut çevrim sayımı', scalable: false, build: mcuBlink },
  { id: 'mcu-digital', title: 'Saf sayısal — Arduino Uno + mantık sondası (200 ms, 16 MHz)', analysis: 'digital', reference: 'komut çevrim sayımı', scalable: false, build: mcuDigital },
];

/* ------------------------------------------------------------------ */
/* Alt süreç: tek bir koşunun ölçümü                                    */
/* ------------------------------------------------------------------ */

interface Measurement {
  kind: string;
  size: number;
  components: number;
  status: string;
  analysis: string;
  unknowns: number;
  nonzeros: number;
  solver: string;
  method: string;
  iterations: number;
  acceptedSteps: number | null;
  rejectedSteps: number | null;
  wallMs: number[];
  cpuMs: number[];
  engineBuildMs: number;
  engineSolveMs: number;
  workCount: number;
  workUnit: string;
  error: number | null;
  errorLabel: string;
  baselineRssMb: number;
  peakRssMb: number;
  heapGrowthMb: number;
  diagnostics: string[];
}

const collect = (globalThis as { gc?: () => void }).gc;

async function measure(kindId: string, size: number, runs: number): Promise<Measurement> {
  const kind = KINDS.find((entry) => entry.id === kindId);
  if (kind === undefined) throw new Error(`Bilinmeyen ölçüm türü: ${kindId}`);
  collect?.();
  const baselineRss = process.memoryUsage().rss;
  const bench = kind.build(size);
  const wallMs: number[] = [];
  const cpuMs: number[] = [];
  let last: SimulationResult | null = null;
  let heapGrowth = 0;
  for (let run = 0; run < runs; run++) {
    collect?.();
    const heapBefore = process.memoryUsage().heapUsed;
    const cpuBefore = process.cpuUsage();
    const started = performance.now();
    const engine = createSimulationEngine();
    const loaded = engine.loadProject(bench.project);
    if (!loaded.ok) throw new Error(`Proje yüklenemedi: ${loaded.diagnostics.map((entry) => entry.message).join(' | ')}`);
    last = await engine.run(bench.request);
    wallMs.push(performance.now() - started);
    const cpu = process.cpuUsage(cpuBefore);
    cpuMs.push((cpu.user + cpu.system) / 1000);
    heapGrowth = Math.max(heapGrowth, process.memoryUsage().heapUsed - heapBefore);
    engine.dispose();
  }
  const result = last as SimulationResult;
  const work = bench.work(result);
  const error = bench.error(result);
  return {
    kind: kind.id,
    size,
    components: bench.project.components.length,
    status: result.status,
    analysis: result.analysis,
    unknowns: result.performance.unknowns,
    nonzeros: result.performance.nonzeros,
    solver: result.convergence.solver,
    method: result.convergence.method,
    iterations: result.convergence.iterations,
    acceptedSteps: result.convergence.acceptedSteps ?? null,
    rejectedSteps: result.convergence.rejectedSteps ?? null,
    wallMs,
    cpuMs,
    engineBuildMs: result.performance.buildMs,
    engineSolveMs: result.performance.solveMs,
    workCount: work.count,
    workUnit: work.unit,
    error: Number.isFinite(error) ? error : null,
    errorLabel: bench.errorLabel,
    baselineRssMb: baselineRss / 1048576,
    peakRssMb: process.resourceUsage().maxRSS / 1024,
    heapGrowthMb: heapGrowth / 1048576,
    diagnostics: result.diagnostics.filter((entry) => entry.severity !== 'info').map((entry) => `${entry.severity}:${entry.code}`),
  };
}

/* ------------------------------------------------------------------ */
/* Üst süreç: tüm koşular ve rapor                                      */
/* ------------------------------------------------------------------ */

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[middle] as number) : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
}

const tr = (value: number, digits: number): string => value.toFixed(digits).replace('.', ',');

function report(measurements: Measurement[], runs: number, totalSeconds: number): string {
  const cpu = cpus();
  const lines: string[] = [
    '# Başarım Raporu (PERFORMANCE_REPORT)',
    '',
    'Bu dosya `npm run bench` (benchmarks/run-benchmarks.ts) tarafından ÜRETİLİR; tablodaki tüm değerler bu makinede',
    'gerçekten ölçülmüştür. Ham veriler: `reports/benchmarks.json`. Değerler makineye ve o andaki sistem yüküne bağlıdır;',
    'başka bir bilgisayarda yeniden üretmek için komutu yeniden çalıştırın.',
    '',
    '## Ölçüm ortamı',
    '',
    `- İşlemci: ${cpu[0]?.model.trim() ?? 'bilinmiyor'} (${cpu.length} mantıksal çekirdek)`,
    `- Bellek: ${tr(totalmem() / 1073741824, 2)} GB`,
    `- İşletim sistemi: ${type()} ${release()} (${process.arch})`,
    `- Node.js: ${process.version}; V8 ${process.versions.v8}`,
    '- Ekran kartı: kullanılmaz (motor yalnızca CPU üzerinde çalışır; ayrı ekran kartı gerekmez)',
    `- Ölçüm sırasında makine başka uygulamalar tarafından da kullanılıyordu (okul laboratuvarı bilgisayarı); süreler bu nedenle üst sınır niteliğindedir.`,
    '',
    '## Yöntem',
    '',
    `- Her (devre, boyut) çifti ayrı bir Node sürecinde ${runs} kez koşturulur. "İlk koşu" JIT ısınması dahil süredir; "medyan" ${runs} koşunun ortancasıdır.`,
    '- Süre: `loadProject` + derleme + analiz dahil duvar saati süresi (devre üretimi hariç).',
    '- CPU: `process.cpuUsage()` farkı (kullanıcı + sistem), tüm süreç için. Motor hesabı tek iş parçacığında yapar; "CPU/duvar" oranı %100 değerini aşabilir, çünkü V8 derleme (JIT) ve çöp toplama yardımcı iş parçacıkları da süreç CPU süresine dahildir.',
    '- Tepe RAM: işletim sisteminin bildirdiği sürecin en büyük çalışma kümesi (`process.resourceUsage().maxRSS`), Node çalışma zamanı dahil. "Taban" aynı sürecin devre kurulmadan önceki RSS değeridir. "Yığın artışı" bir koşunun JS yığınındaki net artışıdır.',
    '- Sayısal hata: motor çıktısının, motordan BAĞIMSIZ referansla (analitik formül veya skaler kök bulma) karşılaştırması.',
    '- İş parçacığı: ölçümler ana iş parçacığında alınmıştır; işçi (worker) yürütmesi aynı çözücüyü kullanır, yalnızca ileti aktarım yükü eklenir.',
    '',
  ];
  for (const kind of KINDS) {
    const rows = measurements.filter((entry) => entry.kind === kind.id);
    if (rows.length === 0) continue;
    lines.push(`## ${kind.title}`, '', `Referans: ${kind.reference}. Hata ölçütü: ${rows[0]?.errorLabel ?? ''}.`, '');
    lines.push('| Bileşen | Bilinmeyen | Sıfır olmayan | Çözücü | İlk koşu (ms) | Medyan (ms) | CPU (ms) | CPU/duvar | Taban → tepe RAM (MB) | Yığın artışı (MB) | Newton yin. | İş | İş/saniye | Sayısal hata | Durum |');
    lines.push('|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---|---:|---:|---|');
    for (const row of rows) {
      const wall = median(row.wallMs);
      const cpuTime = median(row.cpuMs);
      const steps = row.acceptedSteps !== null ? `${row.acceptedSteps} adım (${row.rejectedSteps ?? 0} ret)` : `${row.workCount} ${row.workUnit}`;
      lines.push(
        `| ${row.components} | ${row.unknowns} | ${row.nonzeros} | ${row.solver === 'sparse' ? 'seyrek LU' : row.solver === 'dense' ? 'yoğun LU' : '—'} | ${tr(row.wallMs[0] as number, 1)} | ${tr(wall, 1)} | ${tr(cpuTime, 1)} | %${tr((100 * cpuTime) / wall, 0)} | ${tr(row.baselineRssMb, 0)} → ${tr(row.peakRssMb, 0)} | ${tr(row.heapGrowthMb, 1)} | ${row.iterations} | ${steps} | ${tr((row.workCount / wall) * 1000, 0)} | ${row.error === null ? 'ölçülemedi' : row.error.toExponential(2)} | ${row.status}${row.diagnostics.length > 0 ? ` (${Array.from(new Set(row.diagnostics)).join(', ')})` : ''} |`,
      );
    }
    lines.push('');
  }
  const transient = measurements.filter((entry) => entry.kind === 'tran-cascade');
  const largest = transient[transient.length - 1];
  const mcuDigitalRow = measurements.find((entry) => entry.kind === 'mcu-digital');
  const mcu = measurements.find((entry) => entry.kind === 'mcu-blink');
  lines.push('## Özet', '');
  if (largest !== undefined) {
    const wall = median(largest.wallMs);
    lines.push(`- ${largest.components} bileşenli (${largest.unknowns} bilinmeyenli) geçici durum devresinde saniyede yaklaşık ${tr(((largest.acceptedSteps ?? 0) / wall) * 1000, 0)} zaman adımı çözülür.`);
  }
  if (mcu !== undefined) {
    const wall = median(mcu.wallMs);
    lines.push(`- ATmega328P emülasyonu (analog devreyle karma analiz, 20 µs eşzamanlama): ${tr(mcu.workCount / wall / 1000, 2)} milyon çevrim/saniye; 16 MHz gerçek zamana oran ≈ ${tr(mcu.workCount / wall / 1000 / 16, 3)}.`);
  }
  if (mcuDigitalRow !== undefined) {
    const wall = median(mcuDigitalRow.wallMs);
    lines.push(`- ATmega328P emülasyonu (saf sayısal analiz): ${tr(mcuDigitalRow.workCount / wall / 1000, 2)} milyon çevrim/saniye; 16 MHz gerçek zamana oran ≈ ${tr(mcuDigitalRow.workCount / wall / 1000 / 16, 3)}.`);
  }
  const failures = measurements.filter((entry) => entry.status !== 'completed');
  lines.push(failures.length === 0 ? `- ${measurements.length} ölçüm koşusunun tamamı "completed" durumuyla bitti.` : `- BAŞARISIZ koşular: ${failures.map((entry) => `${entry.kind}/${entry.size} (${entry.status})`).join(', ')}.`);
  lines.push(`- Toplam ölçüm süresi: ${tr(totalSeconds, 1)} s.`);
  lines.push(
    '',
    '## Sınırlar ve notlar',
    '',
    '- Ölçümler tek makinede, tek oturumda alınmıştır; istatistiksel güven aralığı verilmez.',
    '- Devreler sentetiktir (bağımsız referansı olan düzenli yapılar); gerçek kullanıcı devrelerinin seyreklik yapısı farklı olabilir.',
    '- 1000 bileşenin üzerindeki devreler ölçülmemiştir. Varsayılan güvenlik sınırları: 20 000 bileşen, 60 000 bilinmeyen (`DEFAULT_LIMITS`).',
    '- Varsayılan kaynak sınırları (zaman adımı, duvar saati, dalga biçimi belleği, olay ve işlemci çevrimi sayısı) geçersiz veya aşırı büyük devrelerin uygulamayı dondurmasını önler; ayrıntı: API_REFERENCE.md.',
    '',
  );
  return lines.join('\n');
}

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

async function main(): Promise<void> {
  const runs = Number(argument('--runs') ?? 3);
  if (process.argv.includes('--child')) {
    const measurement = await measure(String(argument('--kind')), Number(argument('--size')), runs);
    process.stdout.write(`\n@@RESULT@@${JSON.stringify(measurement)}\n`);
    return;
  }
  const sizes = (argument('--sizes') ?? DEFAULT_SIZES.join(',')).split(',').map(Number);
  const started = performance.now();
  const measurements: Measurement[] = [];
  for (const kind of KINDS) {
    for (const size of kind.scalable ? sizes : [0]) {
      const child = spawnSync(process.execPath, ['--expose-gc', FILE, '--child', '--kind', kind.id, '--size', String(size), '--runs', String(runs)], {
        cwd: ROOT,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
      });
      const marker = child.stdout.lastIndexOf('@@RESULT@@');
      if (child.status !== 0 || marker < 0) {
        console.error(`ÖLÇÜLEMEDİ ${kind.id}/${size}: çıkış kodu ${child.status}\n${child.stderr.slice(0, 2000)}`);
        process.exitCode = 1;
        continue;
      }
      const measurement = JSON.parse(child.stdout.slice(marker + 10)) as Measurement;
      measurements.push(measurement);
      console.log(
        `${kind.id.padEnd(14)} ${String(measurement.components).padStart(5)} bileşen  ${tr(median(measurement.wallMs), 1).padStart(9)} ms  ` +
          `tepe ${tr(measurement.peakRssMb, 0)} MB  hata ${measurement.error === null ? '—' : measurement.error.toExponential(2)}  ${measurement.status}`,
      );
    }
  }
  const totalSeconds = (performance.now() - started) / 1000;
  mkdirSync(join(ROOT, 'reports'), { recursive: true });
  const cpu = cpus();
  writeFileSync(
    join(ROOT, 'reports', 'benchmarks.json'),
    `${JSON.stringify(
      {
        generatedBy: 'benchmarks/run-benchmarks.ts',
        environment: { cpu: cpu[0]?.model.trim() ?? null, logicalCores: cpu.length, memoryBytes: totalmem(), os: `${type()} ${release()}`, arch: process.arch, node: process.version },
        runsPerCase: runs,
        measurements,
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
  writeFileSync(join(ROOT, 'PERFORMANCE_REPORT.md'), report(measurements, runs, totalSeconds), 'utf8');
  console.log(`Rapor yazıldı: PERFORMANCE_REPORT.md, reports/benchmarks.json (${tr(totalSeconds, 1)} s)`);
}

await main();
