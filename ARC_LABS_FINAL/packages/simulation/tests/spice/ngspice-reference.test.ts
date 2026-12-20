/**
 * Bağımsız referans karşılaştırması: aynı devre hem yerleşik motorla hem de
 * ngspice ile (eecircuit-engine: ngspice'in WebAssembly derlemesi) çözülür.
 *
 * Akış: proje → derlenmiş devre → `generateSpiceNetlist` → ngspice. Böylece hem
 * netlist üretici hem de çözücü/eleman modelleri yerleşik uygulamadan bağımsız
 * bir çekirdekle sınanır. ngspice yalnızca geliştirme bağımlılığıdır; pakette
 * yoksa ilk test açıkça başarısız olur (karşılaştırma yapılmadığı gizlenmez).
 */

import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ProjectBuilder, generateSpiceNetlist } from '../../src/index.ts';
import type { AnalysisSpec, Project } from '../../src/index.ts';
import { compile, interpolate, recordAccuracy, solveAc, solveDc, solveTransient } from '../helpers/harness.ts';

const SUITE = 'ngspice-reference';
const SOURCE = 'ngspice 45.2 (eecircuit-engine 1.9.0, WebAssembly)';
const TIGHT = '.options reltol=1e-9 vntol=1e-11 abstol=1e-15 gmin=1e-12';
/** Geçici durumda aşırı sıkı toleranslar ngspice'te "timestep too small" hatasına yol açar. */
const TRANSIENT = '.options reltol=1e-6 vntol=1e-9 abstol=1e-13 gmin=1e-12';

interface ReferenceRun {
  ok: boolean;
  messages: string[];
  vectors: Record<string, { real: number[]; imag?: number[] }>;
}

interface ReferenceVector {
  real: Float64Array;
  imag?: Float64Array;
}

/**
 * ngspice'i ayrı bir Node sürecinde çalıştırır: eecircuit-engine, test çalıştırıcısının alt
 * süreçlerinde standart giriş beklerken takıldığı için aynı süreçte kullanılamaz.
 */
function spawnRunner(netlists: Record<string, string>): { available: boolean; results: Record<string, ReferenceRun> } {
  // Geçici dosyalar proje klasöründe tutulur (sistem geçici klasörü kullanılmaz).
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  mkdirSync(join(root, 'reports'), { recursive: true });
  const directory = mkdtempSync(join(root, 'reports', 'ngspice-'));
  try {
    const input = join(directory, 'in.json');
    const output = join(directory, 'out.json');
    writeFileSync(input, JSON.stringify(netlists), 'utf8');
    const run = spawnSync(process.execPath, [join(root, 'tests', 'helpers', 'ngspice-runner.ts'), input, output], {
      cwd: root,
      timeout: 120_000,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, NODE_OPTIONS: '' },
    });
    if (run.status !== 0) throw new Error(`ngspice çalıştırıcısı başarısız (çıkış ${run.status}, sinyal ${run.signal}): ${run.stderr}${run.stdout}${String(run.error ?? '')}`);
    return JSON.parse(readFileSync(output, 'utf8')) as { available: boolean; results: Record<string, ReferenceRun> };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

/** Arka uç kullanılabilir mi (paket kurulu ve WebAssembly çekirdeği başlatılabiliyor mu). */
const backend: true | null = spawnRunner({}).available ? true : null;

function runNgspice(project: Project, analysis: AnalysisSpec): { result: { vectors: Map<string, ReferenceVector> }; node(id: string): string } {
  const { compiled } = compile(project);
  const generated = generateSpiceNetlist(compiled, { analysis, temperatureC: 25 });
  expect(generated.complete, generated.diagnostics.map((entry) => entry.message).join(' | ')).toBe(true);
  const netlist = generated.netlist.replace(/\.end\s*$/, `${analysis.type === 'transient' ? TRANSIENT : TIGHT}\n.end\n`);
  const run = spawnRunner({ circuit: netlist }).results.circuit;
  expect(run?.ok, `${(run?.messages ?? []).join(' | ')}\n${netlist}`).toBe(true);
  const vectors = new Map<string, ReferenceVector>();
  for (const [name, data] of Object.entries(run?.vectors ?? {})) {
    const entry: ReferenceVector = { real: Float64Array.from(data.real) };
    if (data.imag !== undefined) entry.imag = Float64Array.from(data.imag);
    vectors.set(name, entry);
  }
  return {
    result: { vectors },
    node(id: string): string {
      const name = generated.nodeNames.get(id);
      if (name === undefined) throw new Error(`düğüm adı yok: ${id}`);
      return `v(${name})`;
    },
  };
}

function vector(result: { vectors: Map<string, ReferenceVector> }, name: string): Float64Array {
  const found = result.vectors.get(name);
  if (found === undefined) throw new Error(`ngspice vektörü yok: ${name} (mevcut: ${Array.from(result.vectors.keys()).join(', ')})`);
  return found.real;
}

describe('ngspice referans karşılaştırması', () => {
  it('ngspice arka ucu kullanılabilir', () => {
    expect(backend, 'eecircuit-engine geliştirme bağımlılığı kurulu olmalı (npm install)').not.toBeNull();
  });

  const dcCases: { name: string; project: () => Project; nodes: string[]; tolerance: number }[] = [
    {
      name: 'Direnç ağı (Wheatstone köprüsü)',
      nodes: ['a', 'b'],
      tolerance: 1e-9,
      project: () =>
        new ProjectBuilder('ng-bridge')
          .add('V1', 'dc-voltage-source', { voltage: 10 })
          .add('R1', 'resistor', { resistance: 1000 })
          .add('R2', 'resistor', { resistance: 2200 })
          .add('R3', 'resistor', { resistance: 4700 })
          .add('R4', 'resistor', { resistance: 3300 })
          .add('R5', 'resistor', { resistance: 10000 })
          .connect('top', ['V1.pos', 'R1.a', 'R3.a'])
          .connect('a', ['R1.b', 'R2.a', 'R5.a'])
          .connect('b', ['R3.b', 'R4.a', 'R5.b'])
          .ground(['V1.neg', 'R2.b', 'R4.b'])
          .build(),
    },
    {
      name: '1N4148 ileri kutuplama (seri dirençli)',
      nodes: ['a'],
      // ngspice 2014 CODATA sabitlerini (k, q) kullanır; ısıl gerilimdeki ≈ 3,4·10⁻⁷ göreli fark eklem gerilimine yansır.
      tolerance: 1e-6,
      project: () =>
        new ProjectBuilder('ng-diode')
          .add('V1', 'dc-voltage-source', { voltage: 5 })
          .add('R1', 'resistor', { resistance: 1000 })
          .add('D1', '1n4148')
          .connect('in', ['V1.pos', 'R1.a'])
          .connect('a', ['R1.b', 'D1.anode'])
          .ground(['V1.neg', 'D1.cathode'])
          .build(),
    },
    {
      name: 'Ters kırılma (BV = 5,1 V) gerilim düzenleyici',
      nodes: ['z'],
      tolerance: 1e-6,
      project: () =>
        new ProjectBuilder('ng-zener')
          .add('V1', 'dc-voltage-source', { voltage: 12 })
          .add('R1', 'resistor', { resistance: 470 })
          .add('D1', 'diode', { is: 1e-14, bv: 5.1, ibv: 1e-3 })
          .add('RL', 'resistor', { resistance: 2200 })
          .connect('in', ['V1.pos', 'R1.a'])
          .connect('z', ['R1.b', 'D1.cathode', 'RL.a'])
          .ground(['V1.neg', 'D1.anode', 'RL.b'])
          .build(),
    },
    {
      name: '2N2222 ortak yayıcılı kutuplama (gerilim bölücü)',
      nodes: ['base', 'coll', 'emit'],
      tolerance: 1e-6,
      project: () =>
        new ProjectBuilder('ng-bjt')
          .add('V1', 'dc-voltage-source', { voltage: 12 })
          .add('R1', 'resistor', { resistance: 47000 })
          .add('R2', 'resistor', { resistance: 10000 })
          .add('RC', 'resistor', { resistance: 2200 })
          .add('RE', 'resistor', { resistance: 470 })
          .add('Q1', '2n2222')
          .connect('vcc', ['V1.pos', 'R1.a', 'RC.a'])
          .connect('base', ['R1.b', 'R2.a', 'Q1.base'])
          .connect('coll', ['RC.b', 'Q1.collector'])
          .connect('emit', ['Q1.emitter', 'RE.a'])
          .ground(['V1.neg', 'R2.b', 'RE.b'])
          .build(),
    },
    {
      name: '2N3906 (PNP) doymuş anahtar',
      nodes: ['base', 'coll'],
      tolerance: 1e-6,
      project: () =>
        new ProjectBuilder('ng-pnp')
          .add('V1', 'dc-voltage-source', { voltage: 5 })
          .add('RB', 'resistor', { resistance: 4700 })
          .add('RL', 'resistor', { resistance: 220 })
          .add('Q1', '2n3906')
          .connect('vcc', ['V1.pos', 'Q1.emitter'])
          .connect('base', ['Q1.base', 'RB.a'])
          .connect('coll', ['Q1.collector', 'RL.a'])
          .ground(['V1.neg', 'RB.b', 'RL.b'])
          .build(),
    },
    {
      name: '2N7000 (NMOS) anahtar ve BS250 (PMOS) yüksek taraf anahtarı',
      nodes: ['gate', 'drain', 'pdrain'],
      tolerance: 1e-6,
      project: () =>
        new ProjectBuilder('ng-mos')
          .add('V1', 'dc-voltage-source', { voltage: 9 })
          .add('R1', 'resistor', { resistance: 68000 })
          .add('R2', 'resistor', { resistance: 33000 })
          .add('RD', 'resistor', { resistance: 1000 })
          .add('M1', '2n7000', { cgs: 0, cgd: 0, cds: 0 })
          .add('M2', 'bs250', { cgs: 0, cgd: 0, cds: 0 })
          .add('RP', 'resistor', { resistance: 470 })
          .connect('vcc', ['V1.pos', 'R1.a', 'RD.a', 'M2.source'])
          .connect('gate', ['R1.b', 'R2.a', 'M1.gate', 'M2.gate'])
          .connect('drain', ['RD.b', 'M1.drain'])
          .connect('pdrain', ['M2.drain', 'RP.a'])
          .ground(['V1.neg', 'R2.b', 'M1.source', 'RP.b'])
          .build(),
    },
  ];

  it.skipIf(backend === null).each(dcCases)('DC çalışma noktası: $name', async ({ name, project, nodes, tolerance }) => {
    const built = project();
    const ours = solveDc(built);
    expect(ours.output.ok).toBe(true);
    const reference = await runNgspice(built, { type: 'dc' });
    for (const node of nodes) {
      const expected = vector(reference.result, reference.node(node))[0] as number;
      recordAccuracy(SUITE, `${name}: V(${node})`, expected, ours.v(node), { relative: tolerance, unit: 'V', source: SOURCE });
    }
  });

  it.skipIf(backend === null)('geçici durum: yarım dalga doğrultucu (1N4007, 100 µF ∥ 1 kΩ)', async () => {
    const project = new ProjectBuilder('ng-rectifier')
      .add('V1', 'voltage-source', { waveform: 'sine', amplitude: 10, frequency: 50 })
      .add('D1', '1n4007')
      .add('C1', 'capacitor', { capacitance: 100e-6 })
      .add('RL', 'resistor', { resistance: 1000 })
      .connect('in', ['V1.pos', 'D1.anode'])
      .connect('out', ['D1.cathode', 'C1.pos', 'RL.a'])
      .ground(['V1.neg', 'C1.neg', 'RL.b'])
      .build();
    const analysis: AnalysisSpec = { type: 'transient', stopTime: 0.06, maxStep: 20e-6 };
    const ours = solveTransient(project, { stopTime: 0.06, maxStep: 20e-6 }, { probes: [{ kind: 'node-voltage', nodeId: 'out', id: 'out' }] });
    expect(ours.output.ok).toBe(true);
    const reference = await runNgspice(project, analysis);
    const time = vector(reference.result, 'time');
    const out = vector(reference.result, reference.node('out'));
    for (const t of [0.005, 0.012, 0.02, 0.0255, 0.04, 0.0455, 0.058]) {
      recordAccuracy(SUITE, `Yarım dalga doğrultucu v_çıkış(${t * 1000} ms)`, interpolate(time, out, t), ours.at('out', t), {
        absolute: 0.01,
        unit: 'V',
        source: `${SOURCE}; iki çözücünün de tümlev hatası dahil`,
      });
    }
  });

  it.skipIf(backend === null)('geçici durum: RLC basamak yanıtı (az sönümlü)', async () => {
    const project = new ProjectBuilder('ng-rlc')
      .add('V1', 'voltage-source', { waveform: 'pulse', low: 0, high: 5, delay: 0, riseTime: 1e-9, fallTime: 1e-9, width: 1, period: 2 })
      .add('R1', 'resistor', { resistance: 50 })
      .add('L1', 'inductor', { inductance: 10e-3 })
      .add('C1', 'capacitor', { capacitance: 100e-9 })
      .connect('in', ['V1.pos', 'R1.a'])
      .connect('m', ['R1.b', 'L1.a'])
      .connect('out', ['L1.b', 'C1.pos'])
      .ground(['V1.neg', 'C1.neg'])
      .build();
    const analysis: AnalysisSpec = { type: 'transient', stopTime: 2e-3, maxStep: 0.5e-6 };
    const ours = solveTransient(project, { stopTime: 2e-3, maxStep: 0.5e-6 }, { probes: [{ kind: 'node-voltage', nodeId: 'out', id: 'out' }] });
    const reference = await runNgspice(project, analysis);
    const time = vector(reference.result, 'time');
    const out = vector(reference.result, reference.node('out'));
    for (const t of [50e-6, 100e-6, 250e-6, 600e-6, 1.5e-3]) {
      recordAccuracy(SUITE, `RLC basamak yanıtı v_C(${t * 1e6} µs)`, interpolate(time, out, t), ours.at('out', t), {
        absolute: 5e-3,
        unit: 'V',
        source: `${SOURCE}; iki çözücünün de tümlev hatası dahil`,
      });
    }
  });

  it.skipIf(backend === null)('AC: RLC bant geçiren süzgeç genlik ve fazı', async () => {
    const project = new ProjectBuilder('ng-ac')
      .add('V1', 'voltage-source', { voltage: 0, acMagnitude: 1 })
      .add('R1', 'resistor', { resistance: 100 })
      .add('L1', 'inductor', { inductance: 10e-3, seriesResistance: 2 })
      .add('C1', 'capacitor', { capacitance: 100e-9 })
      .connect('in', ['V1.pos', 'L1.a'])
      .connect('m', ['L1.b', 'C1.pos'])
      .connect('out', ['C1.neg', 'R1.a'])
      .ground(['V1.neg', 'R1.b'])
      .build();
    const sweep = { sweep: 'decade' as const, startFrequency: 100, stopFrequency: 1e6, points: 5 };
    const ours = solveAc(project, sweep, { probes: [{ kind: 'node-voltage', nodeId: 'out', id: 'out' }] });
    const reference = await runNgspice(project, { type: 'ac', ...sweep });
    const referenceVector = reference.result.vectors.get(reference.node('out'));
    if (referenceVector?.imag === undefined) throw new Error('ngspice AC sonucu karmaşık değil');
    const signal = ours.signal('out');
    expect(ours.frequencies.length).toBe(referenceVector.real.length);
    let worstMagnitude = 0;
    let worstPhase = 0;
    for (let i = 0; i < ours.frequencies.length; i++) {
      const magnitude = Math.hypot(referenceVector.real[i] as number, referenceVector.imag[i] as number);
      worstMagnitude = Math.max(worstMagnitude, Math.abs((signal.magnitude[i] as number) - magnitude) / magnitude);
      const phase = (Math.atan2(referenceVector.imag[i] as number, referenceVector.real[i] as number) * 180) / Math.PI;
      let difference = Math.abs((signal.phaseDeg[i] as number) - phase) % 360;
      if (difference > 180) difference = 360 - difference;
      worstPhase = Math.max(worstPhase, difference);
    }
    recordAccuracy(SUITE, 'RLC bant geçiren: en büyük göreli genlik farkı (21 frekans)', 0, worstMagnitude, { absolute: 1e-9, source: SOURCE });
    recordAccuracy(SUITE, 'RLC bant geçiren: en büyük faz farkı (21 frekans)', 0, worstPhase, { absolute: 1e-7, unit: '°', source: SOURCE });
  });

  it.skipIf(backend === null)('AC: 2N2222 ortak yayıcılı yükselteç küçük sinyal kazancı', async () => {
    const project = new ProjectBuilder('ng-amp')
      .add('V1', 'dc-voltage-source', { voltage: 12 })
      .add('VS', 'voltage-source', { voltage: 0, acMagnitude: 1 })
      .add('CIN', 'capacitor', { capacitance: 10e-6 })
      .add('R1', 'resistor', { resistance: 47000 })
      .add('R2', 'resistor', { resistance: 10000 })
      .add('RC', 'resistor', { resistance: 2200 })
      .add('RE', 'resistor', { resistance: 470 })
      .add('CE', 'capacitor', { capacitance: 100e-6 })
      .add('Q1', '2n2222')
      .connect('sig', ['VS.pos', 'CIN.pos'])
      .connect('vcc', ['V1.pos', 'R1.a', 'RC.a'])
      .connect('base', ['CIN.neg', 'R1.b', 'R2.a', 'Q1.base'])
      .connect('coll', ['RC.b', 'Q1.collector'])
      .connect('emit', ['Q1.emitter', 'RE.a', 'CE.pos'])
      .ground(['V1.neg', 'VS.neg', 'R2.b', 'RE.b', 'CE.neg'])
      .build();
    const sweep = { sweep: 'decade' as const, startFrequency: 10, stopFrequency: 1e7, points: 2 };
    const ours = solveAc(project, sweep, { probes: [{ kind: 'node-voltage', nodeId: 'coll', id: 'coll' }] });
    const reference = await runNgspice(project, { type: 'ac', ...sweep });
    const referenceVector = reference.result.vectors.get(reference.node('coll'));
    if (referenceVector?.imag === undefined) throw new Error('ngspice AC sonucu karmaşık değil');
    const signal = ours.signal('coll');
    let worst = 0;
    for (let i = 0; i < ours.frequencies.length; i++) {
      const magnitude = Math.hypot(referenceVector.real[i] as number, referenceVector.imag[i] as number);
      worst = Math.max(worst, Math.abs((signal.magnitude[i] as number) - magnitude) / magnitude);
    }
    recordAccuracy(SUITE, 'Ortak yayıcılı yükselteç: en büyük göreli kazanç farkı (10 Hz – 10 MHz)', 0, worst, { absolute: 1e-5, source: SOURCE });
    // Orta bant kazancı kabaca −g_m·R_C mertebesindedir (akıl sağlığı denetimi).
    const mid = signal.magnitude[Math.floor(signal.magnitude.length / 2)] as number;
    expect(mid).toBeGreaterThan(50);
    expect(mid).toBeLessThan(250);
  });
});
