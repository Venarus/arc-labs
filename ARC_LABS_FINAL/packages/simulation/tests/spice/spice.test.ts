/**
 * SPICE katmanı: ayrıştırma, güvenlik kısıtları, içe aktarma + yerleşik motorla
 * çalıştırma (analitik referanslar) ve netlist üretme (gidiş–dönüş tutarlılığı).
 */

import { describe, expect, it } from 'vitest';
import { ProjectBuilder, generateSpiceNetlist, importSpiceNetlist, parseSpiceNetlist, runSpiceNetlist } from '../../src/index.ts';
import type { SimulationResult } from '../../src/index.ts';
import { compile, recordAccuracy, solveDc } from '../helpers/harness.ts';
import { solveDiodeResistor, vtAt } from '../helpers/reference.ts';

const SUITE = 'spice';

async function runFirst(netlist: string): Promise<SimulationResult> {
  const run = await runSpiceNetlist(netlist);
  if (!run.import.ok) throw new Error(run.import.diagnostics.map((entry) => `${entry.code}: ${entry.message}`).join(' | '));
  const result = run.results[0];
  if (result === undefined) throw new Error('analiz yok');
  return result;
}

describe('SPICE ayrıştırıcı', () => {
  it('başlık, yorumlar, devam satırları, birim ekleri ve kaynak işlevleri', () => {
    const netlist = parseSpiceNetlist(`RC devresi
* yorum satırı
V1 in 0 DC 1 AC 1 0 SIN(0 1 1k) ; satır içi yorum
R1 in out 4.7k
C1 out 0 100n IC=0.5
L1 out n2 10mH
+ ic=1m
R2 n2 0 1MEG
I1 0 n2 PULSE(0 1m 1u 10n 10n 5u 10u)
V2 n3 0 PWL(0 0 1m 5 2m 0)
.param rval=2k
R3 n3 0 {rval}
.model DMOD D(IS=1e-14 N=1.5 RS=2)
D1 n3 0 DMOD
.tran 1u 5m 0 10u UIC
.ac dec 20 10 1MEG
.dc V1 0 5 0.5
.op
.options reltol=1e-4 temp=40
.end
`);
    expect(netlist.ok).toBe(true);
    expect(netlist.title).toBe('RC devresi');
    expect(netlist.elements.map((element) => element.name)).toEqual(['v1', 'r1', 'c1', 'l1', 'r2', 'i1', 'v2', 'r3', 'd1']);
    const [v1, r1, c1, l1, r2, i1, v2, r3] = netlist.elements;
    expect(v1?.dc).toBe(1);
    expect(v1?.ac).toEqual({ magnitude: 1, phase: 0 });
    expect(v1?.source).toEqual({ type: 'sin', args: [0, 1, 1000] });
    expect(r1?.tokens).toEqual(['in', 'out', '4.7k']);
    expect(c1?.params.ic).toBe('0.5');
    expect(l1?.params.ic).toBe('1m');
    expect(r2?.tokens[2]).toBe('1meg');
    [0, 1e-3, 1e-6, 1e-8, 1e-8, 5e-6, 1e-5].forEach((expected, index) => expect(i1?.source?.args[index]).toBeCloseTo(expected, 18));
    expect(v2?.source).toEqual({ type: 'pwl', args: [0, 0, 1e-3, 5, 2e-3, 0] });
    expect(r3?.tokens[2]).toBe('{rval}');
    expect(netlist.parameters.get('rval')).toBe(2000);
    expect(netlist.models.get('dmod')).toMatchObject({ type: 'd', params: { is: 1e-14, n: 1.5, rs: 2 } });
    expect(netlist.analyses.map((analysis) => analysis.type)).toEqual(['tran', 'ac', 'dc', 'op']);
    const [tran, ac, dc] = netlist.analyses;
    if (tran?.type !== 'tran' || ac?.type !== 'ac' || dc?.type !== 'dc') throw new Error('analiz türleri beklenenden farklı');
    expect(tran.uic).toBe(true);
    expect(tran.step).toBeCloseTo(1e-6, 18);
    expect(tran.stop).toBeCloseTo(5e-3, 15);
    expect(tran.maxStep).toBeCloseTo(1e-5, 17);
    expect(ac).toMatchObject({ sweep: 'dec', points: 20, start: 10, stop: 1e6 });
    expect(dc).toEqual({ type: 'dc', source: 'v1', start: 0, stop: 5, step: 0.5 });
    expect(netlist.options.reltol).toBe(1e-4);
    expect(netlist.temperatureC).toBe(40);
  });

  it('sözdizimi hataları satır numarasıyla bildirilir', () => {
    const netlist = parseSpiceNetlist('başlık\nR1 a b\n.dc V1 0 5 0\n.ac kes 10 1 10\nR2 a 0 abc\n');
    expect(netlist.ok).toBe(false);
    const errors = netlist.diagnostics.filter((entry) => entry.code === 'SPICE_SYNTAX');
    expect(errors.map((entry) => entry.params.line)).toEqual([3, 4]);
    // Eksik / sayısal olmayan değerler içe aktarmada yakalanır.
    const imported = importSpiceNetlist('başlık\nR1 a b\nR2 a 0 abc\n');
    expect(imported.ok).toBe(false);
    expect(imported.project).toBeNull();
    expect(imported.diagnostics.filter((entry) => entry.code === 'SPICE_SYNTAX').map((entry) => entry.params.line)).toEqual([2, 3]);
    expect(imported.diagnostics[0]?.message).toContain('satır 2');
  });

  it('desteklenmeyen öğeler uyarı ile yok sayılır, gerisi içe aktarılır', () => {
    const imported = importSpiceNetlist('t\nV1 a 0 5\nR1 a 0 1k\nK1 L1 L2 0.9\nS1 a 0 c 0 SW\nB1 x 0 V=v(a)*2\n.ic V(a)=1\n.step param r 1 2 1\n.foo\n.op\n');
    expect(imported.ok).toBe(true);
    expect(imported.project?.components.map((component) => component.id)).toEqual(['v1', 'r1', 'gnd']);
    const warnings = imported.diagnostics.filter((entry) => entry.code === 'SPICE_UNSUPPORTED');
    expect(warnings.map((entry) => entry.params.line)).toEqual([4, 5, 6, 7, 8, 9]);
    expect(warnings.every((entry) => entry.severity === 'warning')).toBe(true);
  });
});

describe('SPICE güvenlik kısıtları', () => {
  it('.control bloğu çalıştırılmaz ve içeriği yorumlanmaz', () => {
    const netlist = parseSpiceNetlist('t\nV1 a 0 1\nR1 a 0 1k\n.control\nshell rm -rf /\nR99 a 0 1\nrun\n.endc\n.op\n');
    expect(netlist.ok).toBe(false);
    const forbidden = netlist.diagnostics.filter((entry) => entry.code === 'SPICE_FORBIDDEN');
    expect(forbidden).toHaveLength(1);
    expect(forbidden[0]?.category).toBe('security');
    expect(forbidden[0]?.params.line).toBe(4);
    expect(netlist.elements.map((element) => element.name)).toEqual(['v1', 'r1']);
    expect(importSpiceNetlist('t\n.control\nquit\n.endc\n').project).toBeNull();
  });

  it.each(['.shell ls', '.system dir', '.exec foo', '.csparam x=1', '.codemodel a.cm', '.osdi model.osdi'])('"%s" yönergesi reddedilir', (directive) => {
    const netlist = parseSpiceNetlist(`t\n${directive}\n`);
    expect(netlist.ok).toBe(false);
    expect(netlist.diagnostics[0]?.code).toBe('SPICE_FORBIDDEN');
  });

  it('.include / .lib: çözücü yoksa reddedilir; yalnızca izin verilen kaynaklar okunur', () => {
    const text = 't\n.include "../../etc/passwd"\n.lib C:\\models\\bjt.lib\nV1 a 0 1\n';
    const denied = parseSpiceNetlist(text);
    expect(denied.ok).toBe(false);
    expect(denied.diagnostics.filter((entry) => entry.code === 'SPICE_FORBIDDEN')).toHaveLength(2);

    const requested: string[] = [];
    const allowed = new Map([['models/diode.lib', '.model DX D(IS=1e-12)\n']]);
    const resolver = (path: string): string | null => {
      requested.push(path);
      return allowed.get(path) ?? null;
    };
    const ok = parseSpiceNetlist('t\n.include models/diode.lib\nD1 a 0 DX\n', { resolveInclude: resolver });
    expect(ok.ok).toBe(true);
    expect(ok.models.get('dx')?.params.is).toBe(1e-12);
    const outside = parseSpiceNetlist(text, { resolveInclude: resolver });
    expect(outside.ok).toBe(false);
    expect(requested).toEqual(['models/diode.lib', '../../etc/passwd', 'C:\\models\\bjt.lib']);
    // Özyinelemeli dahil etme derinlik sınırıyla durur.
    const recursive = parseSpiceNetlist('t\n.include a\n', { resolveInclude: () => '.include a\n' });
    expect(recursive.ok).toBe(false);
    expect(recursive.diagnostics.some((entry) => entry.message.includes('derinliği'))).toBe(true);
  });

  it('boyut ve eleman sayısı sınırları', () => {
    const big = `t\n${'R1 a 0 1k\n'.repeat(50)}`;
    const tooLarge = parseSpiceNetlist(big, { maxBytes: 100 });
    expect(tooLarge.ok).toBe(false);
    expect(tooLarge.diagnostics[0]?.code).toBe('LIMIT_EXCEEDED');
    const tooMany = parseSpiceNetlist(big, { maxElements: 10 });
    expect(tooMany.ok).toBe(false);
    expect(tooMany.elements).toHaveLength(10);
    const bomb = parseSpiceNetlist('t\n.include a\n', { maxBytes: 1000, resolveInclude: () => 'R1 a 0 1\n'.repeat(200) });
    expect(bomb.diagnostics.some((entry) => entry.code === 'LIMIT_EXCEEDED')).toBe(true);
    // Özyinelemeli alt devre sonsuz açılmaz.
    const loop = importSpiceNetlist('t\n.subckt a 1 2\nX1 1 2 a\n.ends\nX0 n 0 a\n.op\n');
    expect(loop.ok).toBe(false);
    expect(loop.diagnostics.some((entry) => entry.message.includes('derinliği'))).toBe(true);
  });
});

describe('SPICE içe aktarma ve yerleşik motorla çalıştırma', () => {
  it('.op: gerilim bölücü ve akım kaynağı yönü', async () => {
    const result = await runFirst('bolucu\nV1 in 0 10\nR1 in out 1k\nR2 out 0 3k\nI1 0 n1 1m\nR3 n1 0 2k\n.op\n');
    expect(result.status).toBe('completed');
    recordAccuracy(SUITE, 'SPICE .op gerilim bölücü', 7.5, result.nodeVoltages.out ?? Number.NaN, { relative: 1e-12, unit: 'V', source: 'V·R₂/(R₁+R₂)' });
    recordAccuracy(SUITE, 'SPICE akım kaynağı yönü (I1 0 n1 1m)', 2, result.nodeVoltages.n1 ?? Number.NaN, { relative: 1e-12, unit: 'V', source: 'Akım n− düğümüne girer: +I·R' });
  });

  it('.op: diyot + direnç (Lambert W) ve .model parametreleri', async () => {
    const result = await runFirst('diyot\nV1 in 0 5\nR1 in a 1k\nD1 a 0 DM\n.model DM D(IS=2e-14 N=1.2)\n.options temp=25\n.op\n');
    const reference = solveDiodeResistor(5, 1000, 2e-14, 1.2, vtAt(25));
    recordAccuracy(SUITE, 'SPICE .op diyot gerilimi', reference.diodeVoltage, result.nodeVoltages.a ?? Number.NaN, { relative: 1e-8, unit: 'V', source: 'Lambert W analitik çözümü' });
  });

  it('.dc taraması', async () => {
    const result = await runFirst('tarama\nV1 in 0 0\nR1 in out 1k\nR2 out 0 1k\n.dc V1 0 5 0.5\n');
    expect(result.analysis).toBe('dc-sweep');
    expect(Array.from(result.sweep?.values ?? [])).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5]);
    const out = result.sweep?.signals.find((signal) => signal.id === 'v(out)')?.values;
    expect(out?.[10]).toBeCloseTo(2.5, 12);
  });

  it('.ac: RC alçak geçiren kesim frekansında 1/√2', async () => {
    const fc = 1 / (2 * Math.PI * 1000 * 100e-9);
    const result = await runFirst(`ac\nV1 in 0 AC 1\nR1 in out 1k\nC1 out 0 100n\n.ac lin 1 ${fc} ${fc}\n`);
    const out = result.frequencyResponse?.signals.find((signal) => signal.id === 'v(out)');
    recordAccuracy(SUITE, 'SPICE .ac RC |H(fc)|', Math.SQRT1_2, out?.magnitude[0] ?? Number.NaN, { relative: 1e-9, source: '1/√2' });
    recordAccuracy(SUITE, 'SPICE .ac RC faz(fc)', -45, out?.phaseDeg[0] ?? Number.NaN, { absolute: 1e-6, unit: '°', source: '−45°' });
  });

  it('.tran: PULSE kaynağıyla RC yüklenmesi (%63,2)', async () => {
    const result = await runFirst('tran\nV1 in 0 PULSE(0 5 0 1n 1n 1 2)\nR1 in out 1k\nC1 out 0 1u\n.tran 10u 5m\n');
    expect(result.analysis).toBe('transient');
    const time = result.waveforms?.time ?? new Float64Array(0);
    const out = result.waveforms?.signals.find((signal) => signal.id === 'v(out)')?.values ?? new Float64Array(0);
    let index = 0;
    while (index < time.length - 1 && (time[index + 1] as number) < 1e-3) index++;
    const t0 = time[index] as number;
    const t1 = time[index + 1] as number;
    const value = (out[index] as number) + (((out[index + 1] as number) - (out[index] as number)) * (1e-3 - t0)) / (t1 - t0);
    recordAccuracy(SUITE, 'SPICE .tran RC v(τ)', 5 * (1 - Math.exp(-1)), value, { relative: 1e-3, unit: 'V', source: 'V·(1 − e⁻¹)' });
  });

  it('alt devreler (iç içe) düzleştirilir', async () => {
    const result = await runFirst(`altdevre
.subckt bolucu ust orta alt
R1 ust orta 1k
R2 orta alt 1k
.ends
.subckt cift a y
X1 a m 0 bolucu
X2 m y 0 bolucu
.ends
V1 in 0 8
X9 in out cift
.op
`);
    // in –1k– m –1k– 0 ; m –1k– out –1k– 0  →  m = 8·(1k∥2k)/(1k + 1k∥2k) = 3,2 V; out = 1,6 V
    recordAccuracy(SUITE, 'SPICE iç içe alt devre çıkışı', 1.6, result.nodeVoltages.out ?? Number.NaN, { relative: 1e-12, unit: 'V', source: 'Yüklü iki bölücünün analitik çözümü' });
    expect(result.nodeVoltages['x9.m']).toBeCloseTo(3.2, 12);
    expect(Object.keys(result.components)).toEqual(expect.arrayContaining(['x9.x1.r1', 'x9.x2.r2']));
  });

  it('kontrollü kaynaklar E, G, F, H', async () => {
    const result = await runFirst(`kontrollu
V1 a 0 2
R1 a 0 1k
E1 e 0 a 0 3
RE e 0 1k
G1 0 g a 0 1m
RG g 0 1k
VS a s 0
RS s 0 2k
F1 0 f VS 2
RF f 0 1k
H1 h 0 VS 5k
RH h 0 1k
.op
`);
    const expectations: [string, number, string][] = [
      ['e', 6, 'E: kazanç·V(a)'],
      ['g', 2, 'G: g_m·V(a)·R (akım n− düğümüne girer)'],
      ['f', 2, 'F: 2·I(VS)·R, I(VS) = 1 mA'],
      ['h', 5, 'H: r·I(VS)'],
    ];
    for (const [node, expected, source] of expectations) {
      recordAccuracy(SUITE, `SPICE kontrollü kaynak düğümü "${node}"`, expected, result.nodeVoltages[node] ?? Number.NaN, { relative: 1e-9, unit: 'V', source });
    }
  });

  it('MOSFET düzey 1: NMOS ve PMOS (negatif VTO dönüşümü)', async () => {
    const result = await runFirst(`mos
VDD vdd 0 10
VG g 0 4
M1 dn g 0 0 NM W=20u L=10u
RD vdd dn 1k
VGP gp 0 6
M2 dp gp vdd vdd PM W=10u L=10u
RP dp 0 1k
.model NM NMOS(LEVEL=1 VTO=2 KP=200u LAMBDA=0)
.model PM PMOS(LEVEL=1 VTO=-1.5 KP=100u LAMBDA=0)
.op
`);
    // NMOS: I = KP/2·(W/L)·(4 − 2)² = 0,8 mA → V(dn) = 10 − 0,8 = 9,2 V (doyma)
    recordAccuracy(SUITE, 'SPICE NMOS düzey 1 savak gerilimi', 9.2, result.nodeVoltages.dn ?? Number.NaN, { relative: 1e-6, unit: 'V', source: 'I_D = (KP/2)(W/L)(V_GS − V_TO)²' });
    // PMOS: V_SG = 4 V, |V_TO| = 1,5 → I = 50µ·(2,5)² = 0,3125 mA → V(dp) = 0,3125 V
    recordAccuracy(SUITE, 'SPICE PMOS düzey 1 savak gerilimi', 0.3125, result.nodeVoltages.dp ?? Number.NaN, { relative: 1e-6, unit: 'V', source: 'I_D = (KP/2)(W/L)(V_SG − |V_TO|)²' });
  });

  it('tanımsız model ve alt devre açık hatadır', () => {
    expect(importSpiceNetlist('t\nD1 a 0 YOK\n.op\n').ok).toBe(false);
    expect(importSpiceNetlist('t\nX1 a 0 yok\n.op\n').ok).toBe(false);
    expect(importSpiceNetlist('t\nQ1 c b 0 QQ\n.model QQ D(IS=1e-14)\n.op\n').ok).toBe(false);
  });
});

describe('SPICE netlist üretici', () => {
  function circuit() {
    return new ProjectBuilder('uretim')
      .add('V1', 'dc-voltage-source', { voltage: 9, internalResistance: 0.5 })
      .add('R1', 'resistor', { resistance: 47000 })
      .add('R2', 'resistor', { resistance: 10000 })
      .add('RC', 'resistor', { resistance: 2200 })
      .add('RE', 'resistor', { resistance: 470 })
      .add('Q1', '2n2222')
      .add('D1', '1n4148')
      .add('RD', 'resistor', { resistance: 1000 })
      .add('M1', '2n7000')
      .add('RM', 'resistor', { resistance: 330 })
      .add('I1', 'dc-current-source', { current: 1e-3 })
      .add('RI', 'resistor', { resistance: 1500 })
      .connect('vcc', ['V1.pos', 'R1.a', 'RC.a', 'RD.a', 'RM.a'])
      .connect('base', ['R1.b', 'R2.a', 'Q1.base', 'M1.gate'])
      .connect('coll', ['RC.b', 'Q1.collector'])
      .connect('emit', ['Q1.emitter', 'RE.a'])
      .connect('dio', ['RD.b', 'D1.anode'])
      .connect('drain', ['RM.b', 'M1.drain'])
      .connect('isrc', ['I1.pos', 'RI.a'])
      .ground(['V1.neg', 'R2.b', 'RE.b', 'D1.cathode', 'M1.source', 'I1.neg', 'RI.b'])
      .build();
  }

  it('üretilen netlist yeniden içe aktarıldığında aynı çalışma noktasını verir', async () => {
    const project = circuit();
    const original = solveDc(project);
    const { compiled } = compile(project);
    const generated = generateSpiceNetlist(compiled, { analysis: { type: 'dc' }, temperatureC: 25 });
    expect(generated.complete).toBe(true);
    expect(generated.diagnostics).toEqual([]);
    expect(generated.netlist).toContain('.op');
    expect(generated.netlist).toMatch(/\.model q_q1 NPN\(/);
    const result = await runFirst(generated.netlist);
    expect(result.status).toBe('completed');
    let worst = 0;
    for (const node of ['vcc', 'base', 'coll', 'emit', 'dio', 'drain', 'isrc']) {
      const name = generated.nodeNames.get(node) as string;
      const difference = Math.abs((result.nodeVoltages[name] ?? Number.NaN) - original.v(node));
      expect(Number.isFinite(difference), `düğüm ${node} → ${name}`).toBe(true);
      worst = Math.max(worst, difference);
    }
    recordAccuracy(SUITE, 'Netlist gidiş–dönüş: en büyük düğüm gerilimi farkı (BJT + diyot + MOSFET devresi)', 0, worst, {
      absolute: 1e-7,
      unit: 'V',
      source: 'Aynı devrenin doğrudan çözümü (üret → ayrıştır → içe aktar → çöz)',
    });
  });

  it('dalga biçimli kaynaklar ve analiz yönergeleri', () => {
    const project = new ProjectBuilder('kaynaklar')
      .add('V1', 'voltage-source', { waveform: 'sine', amplitude: 2, offset: 1, frequency: 50, acMagnitude: 1 })
      .add('V2', 'voltage-source', { waveform: 'pulse', low: 0, high: 5, delay: 1e-3, riseTime: 1e-6, fallTime: 2e-6, width: 1e-3, period: 4e-3 })
      .add('R1', 'resistor', { resistance: 100 })
      .add('C1', 'capacitor', { capacitance: 1e-6, initialVoltage: 0.5 })
      .add('L1', 'inductor', { inductance: 1e-3 })
      .connect('a', ['V1.pos', 'R1.a'])
      .connect('b', ['R1.b', 'C1.pos', 'L1.a'])
      .connect('c', ['L1.b', 'V2.pos'])
      .ground(['V1.neg', 'V2.neg', 'C1.neg'])
      .build();
    const { compiled } = compile(project, { requiresOperatingPoint: false });
    const generated = generateSpiceNetlist(compiled, { analysis: { type: 'transient', stopTime: 0.02, maxStep: 1e-5, startMode: 'initial-conditions' } });
    expect(generated.netlist).toContain('SIN(1 2 50 0 0 0)');
    expect(generated.netlist).toContain('AC 1 0');
    expect(generated.netlist).toContain('PULSE(0 5 0.001 0.000001 0.000002 0.001 0.004)');
    expect(generated.netlist).toMatch(/c\w+ b 0 0\.000001 ic=0\.5/);
    expect(generated.netlist).toMatch(/\.tran \S+ 0\.02 0 0\.00001 uic/);
    const reparsed = parseSpiceNetlist(generated.netlist);
    expect(reparsed.ok).toBe(true);
    expect(reparsed.analyses[0]).toMatchObject({ type: 'tran', stop: 0.02, uic: true });
  });

  it('SPICE karşılığı olmayan elemanlar açıkça bildirilir', () => {
    const project = new ProjectBuilder('eksik')
      .add('V1', 'dc-voltage-source', { voltage: 1 })
      .add('U1', 'opamp')
      .add('R1', 'resistor', { resistance: 1000 })
      .connect('in', ['V1.pos', 'U1.in+'])
      .connect('out', ['U1.out', 'U1.in-', 'R1.a'])
      .ground(['V1.neg', 'R1.b'])
      .build();
    const { compiled } = compile(project);
    const generated = generateSpiceNetlist(compiled);
    expect(generated.complete).toBe(false);
    const warnings = generated.diagnostics.filter((entry) => entry.code === 'SPICE_UNSUPPORTED');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.componentIds).toEqual(['U1']);
  });
});
