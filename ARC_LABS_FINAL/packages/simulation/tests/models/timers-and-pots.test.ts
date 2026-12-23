import { describe, expect, it } from 'vitest';
import { bench } from '../helpers/bench.ts';
import type { BenchPart } from '../helpers/bench.ts';
import { recordAccuracy } from '../helpers/harness.ts';
import { c, dc, problems, r, serialOf, stateOf, uno } from '../helpers/parts.ts';
import { average, crossings, frequency } from '../helpers/waves.ts';

const pulse = (net: string, delay: number, width: number, period = 1, low = 0, high = 5): BenchPart => [
  'dc-voltage-source',
  { pos: net, neg: '0' },
  { waveform: 'pulse', low, high, delay, width, period, riseTime: 20e-9, fallTime: 20e-9 },
];

const load = (net: string): BenchPart => r(net, '0', 100e3);

/** İlk yükselen kenardan onu izleyen düşen kenara kadar geçen süre. */
function width(run: Parameters<typeof crossings>[0], net: string, level = 2.5): number {
  const [rise] = crossings(run, net, level).filter((edge) => edge.rising);
  if (rise === undefined) throw new Error(`${net}: yükselen kenar yok`);
  const fall = crossings(run, net, level, rise.time).find((edge) => !edge.rising);
  if (fall === undefined) throw new Error(`${net}: düşen kenar yok`);
  return fall.time - rise.time;
}

describe('74x123 ve CD14538 tek atımları', () => {
  const hc123 = (model: string, nets: Record<string, string>, rc: { ohms: number; farads: number }): Record<string, BenchPart> => ({
    V1: dc('vcc', 5),
    U1: [model, { vcc: 'vcc', gnd: '0', n1a: '0', '1b': 'vcc', n1clr: 'vcc', n2a: 'vcc', '2b': '0', n2clr: 'vcc', '1q': 'q', n1q: 'nq', '1cext': 'cx', '1rext_cext': 'rx', ...nets }],
    R1: r('vcc', 'rx', rc.ohms),
    C1: c('rx', 'cx', rc.farads),
    RL: load('q'),
    RN: load('nq'),
  });

  it.each([
    ['74hc123', 0.45],
    ['74ls123', 0.37],
  ])('%s: darbe süresi K·R·C', (model, factor) => {
    const run = bench({ ...hc123(model, { '1b': 'trig' }, { ohms: 10e3, farads: 10e-9 }), VT: pulse('trig', 10e-6, 5e-6) }).tran(100e-6);
    expect(problems(run)).toEqual([]);
    const measured = width(run, 'q', 1.5);
    recordAccuracy('timers', `${model} darbe süresi`, factor * 100e-6, measured, { relative: 0.03, unit: 's', source: `t = ${factor}·R·C` });
    expect(measured / (factor * 100e-6)).toBeCloseTo(1, 1);
    expect(run.at('v(nq)', 9e-6)).toBeGreaterThan(3);
    expect(run.at('v(nq)', 20e-6)).toBeLessThan(0.5);
  });

  it('süre dolmadan gelen tetik darbeyi uzatır', () => {
    const run = bench({ ...hc123('74hc123', { '1b': 'trig' }, { ohms: 10e3, farads: 10e-9 }), VT: pulse('trig', 10e-6, 5e-6, 30e-6) }).tran(80e-6);
    // Tetikler 10, 40 ve 70 µs'de; 45 µs'lik darbe hiç düşmez.
    expect(crossings(run, 'q', 2.5).map((edge) => edge.rising)).toEqual([true]);
  });

  it('~CLR darbeyi keser, ~CLR yükselen kenarı da tetikler', () => {
    const cut = bench({ ...hc123('74hc123', { '1b': 'trig', n1clr: 'clr' }, { ohms: 10e3, farads: 10e-9 }), VT: pulse('trig', 10e-6, 5e-6), VC: pulse('clr', 20e-6, 30e-6, 1, 5, 0) }).tran(60e-6);
    expect(width(cut, 'q')).toBeGreaterThan(9.5e-6);
    expect(width(cut, 'q')).toBeLessThan(10.6e-6);
    const fired = bench({ ...hc123('74hc123', { n1clr: 'clr' }, { ohms: 10e3, farads: 10e-9 }), VC: pulse('clr', 20e-6, 1) }).tran(90e-6);
    expect(width(fired, 'q') / 45e-6).toBeCloseTo(1, 1);
  });

  it('CD14538: T = R·C; −TR düşen kenarı tetikler, +TR yüksekken tetiklemez', () => {
    const parts = (ptra: string): Record<string, BenchPart> => ({
      V1: dc('vcc', 5),
      U1: ['cd14538b', { vdd: 'vcc', vss: '0', t1a: '0', t2a: 'rx', nrsta: 'vcc', ptra, ntra: 'trig', qa: 'q', nqa: 'nq', nrstb: 'vcc', ptrb: '0', ntrb: 'vcc' }],
      R1: r('vcc', 'rx', 10e3),
      C1: c('rx', '0', 10e-9),
      VT: pulse('trig', 10e-6, 200e-6, 1, 5, 0),
      RL: load('q'),
      RN: load('nq'),
    });
    const run = bench(parts('0')).tran(150e-6);
    expect(problems(run)).toEqual([]);
    const measured = width(run, 'q');
    recordAccuracy('timers', 'CD14538 darbe süresi', 100e-6, measured, { relative: 0.03, unit: 's', source: 'TI SCHS093: T = R·C' });
    expect(measured / 100e-6).toBeCloseTo(1, 1);
    expect(crossings(bench(parts('vcc')).tran(60e-6), 'q', 2.5)).toEqual([]);
  });
});

describe('CD4046 faz kilitlemeli döngü', () => {
  const vco = (volts: number, extra: Record<string, string> = {}): Record<string, BenchPart> => ({
    V1: dc('vcc', 5),
    VI: dc('ctl', volts),
    U1: ['cd4046b', { vdd: 'vcc', vss: '0', vco_in: 'ctl', inh: '0', c1a: 'ca', c1b: 'cb', r1: 'r1', r2: 'r2', vco_out: 'out', sig_in: '0', comp_in: '0', pc1: 'x', ...extra }],
    C1: c('ca', 'cb', 1e-9),
    R1: r('r1', '0', 10e3),
    R2: r('r2', '0', 100e3),
    RL: load('out'),
    RX: load('x'),
  });

  it('VCO frekansı VCO_IN ile doğrusal değişir', () => {
    const slope = 1 / (10e3 * 1.032e-9);
    const base = 1 / (100e3 * 1.032e-9);
    for (const volts of [0, 2.5, 5]) {
      const run = bench(vco(volts)).tran(600e-6);
      expect(problems(run)).toEqual([]);
      const expected = base + (slope * volts) / 5;
      const measured = frequency(run, 'out', 2.5, 100e-6);
      recordAccuracy('timers', `CD4046 VCO, VCO_IN = ${volts} V`, expected, measured, { relative: 0.03, unit: 'Hz', source: 'f = 1/(R2·C) + VCO_IN/(V_DD·R1·C)' });
      expect(measured / expected).toBeCloseTo(1, 1);
    }
  });

  it('INH osilatörü durdurur, PC1 girişlerin XOR’udur', () => {
    const run = bench({ ...vco(2.5, { inh: 'vcc', sig_in: 'vcc' }) }).tran(100e-6);
    expect(crossings(run, 'out', 2.5)).toEqual([]);
    expect(run.at('v(x)', 90e-6)).toBeGreaterThan(4.5);
  });

  it('PC2 ile döngü 20 kHz’lik girişe kilitlenir', () => {
    const run = bench({
      V1: dc('vcc', 5),
      VS: pulse('sig', 0, 25e-6, 50e-6),
      U1: ['cd4046b', { vdd: 'vcc', vss: '0', vco_in: 'ctl', inh: '0', c1a: 'ca', c1b: 'cb', r1: 'r1', vco_out: 'out', comp_in: 'out', sig_in: 'sig', pc2: 'err', pcp: 'ok' }],
      C1: c('ca', 'cb', 1e-9),
      R1: r('r1', '0', 10e3),
      R3: r('err', 'ctl', 100e3),
      R4: r('ctl', 'z', 20e3),
      C2: c('z', '0', 10e-9),
      RP: load('ok'),
    }).tran(5e-3);
    expect(problems(run)).toEqual([]);
    expect(frequency(run, 'out', 2.5, 4e-3) / 20e3).toBeCloseTo(1, 2);
    expect(average(run, 'ctl', 4e-3)).toBeCloseTo((20e3 * 5) / (1 / (10e3 * 1.032e-9)), 1);
    expect(average(run, 'ok', 4e-3)).toBeGreaterThan(4.5);
  });
});

describe('CD4047 multivibratör', () => {
  const base = (nets: Record<string, string>): Record<string, BenchPart> => ({
    V1: dc('vcc', 5),
    U1: ['cd4047b', { vdd: 'vcc', vss: '0', c: 'c', r: 'r', rc_com: 'x', nastable: 'vcc', astable: '0', ntrig: '0', ptrig: '0', ext_rst: '0', retrig: '0', q: 'q', nq: 'nq', osc: 'osc', ...nets }],
    R1: r('r', 'x', 10e3),
    C1: c('c', 'x', 1e-9),
    RQ: load('q'),
    RN: load('nq'),
    RO: load('osc'),
  });

  it('kararsız: OSC 2,2·R·C, Q 4,4·R·C', () => {
    const run = bench(base({ astable: 'vcc' })).tran(400e-6);
    expect(problems(run)).toEqual([]);
    const osc = 1 / frequency(run, 'osc', 2.5, 60e-6);
    const q = 1 / frequency(run, 'q', 2.5, 60e-6);
    recordAccuracy('timers', 'CD4047 OSC periyodu', 22e-6, osc, { relative: 0.04, unit: 's', source: 'TI SCHS044: 2,2·R·C' });
    recordAccuracy('timers', 'CD4047 Q periyodu', 44e-6, q, { relative: 0.04, unit: 's', source: 'TI SCHS044: 4,4·R·C' });
    expect(osc / 22e-6).toBeCloseTo(1, 1);
    expect(q / osc).toBeCloseTo(2, 2);
    expect(Math.abs(run.at('v(q)', 200e-6) + run.at('v(nq)', 200e-6) - 5)).toBeLessThan(0.1);
  });

  it('tek atım: 2,48·R·C; EXT_RST keser, RETRIGGER uzatır', () => {
    const shot = bench({ ...base({ ptrig: 'trig' }), VT: pulse('trig', 5e-6, 2e-6) }).tran(60e-6);
    const measured = width(shot, 'q');
    recordAccuracy('timers', 'CD4047 tek atım', 24.8e-6, measured, { relative: 0.04, unit: 's', source: 'TI SCHS044: 2,48·R·C' });
    expect(measured / 24.8e-6).toBeCloseTo(1, 1);
    expect(crossings(shot, 'q', 2.5)).toHaveLength(2);

    const cut = bench({ ...base({ ptrig: 'trig', ext_rst: 'rst' }), VT: pulse('trig', 5e-6, 2e-6), VR: pulse('rst', 15e-6, 5e-6) }).tran(60e-6);
    expect(width(cut, 'q')).toBeLessThan(11e-6);

    const longer = bench({ ...base({ ptrig: 'trig', retrig: 'trig' }), VT: pulse('trig', 5e-6, 2e-6, 10e-6) }).tran(16e-6);
    expect(longer.at('v(q)', 16e-6)).toBeGreaterThan(4);
    const twice = bench({ ...base({ ptrig: 'trig', retrig: 'again' }), VT: pulse('trig', 5e-6, 2e-6), VA: pulse('again', 12e-6, 2e-6) }).tran(80e-6);
    expect(width(twice, 'q') / (24.85e-6 + 21.97e-6)).toBeCloseTo(1, 1);
  });
});

describe('CD4541 programlanabilir zamanlayıcı', () => {
  // A = 1, B = 0: 2^8. f = 1/(2,3·R·C).
  const base = (nets: Record<string, string>): Record<string, BenchPart> => ({
    V1: dc('vcc', 5),
    U1: ['cd4541b', { vdd: 'vcc', vss: '0', rtc: 'r', ctc: 'c', rs: 's', ar: '0', mr: '0', q_nq_sel: '0', mode: '0', a: 'vcc', b: '0', q: 'q', ...nets }],
    R1: r('r', 'x', 10e3),
    C1: c('c', 'x', 200e-12),
    RS: r('s', 'x', 20e3),
    RQ: load('q'),
  });
  const PERIOD = 2.3 * 10e3 * 200e-12;

  it('tek çevrim: 128 osilatör periyodu sonra çıkış döner ve kalır', () => {
    const run = bench(base({})).tran(2.5 * 128 * PERIOD);
    expect(problems(run)).toEqual([]);
    const edges = crossings(run, 'q', 2.5);
    expect(edges.map((edge) => edge.rising)).toEqual([true]);
    recordAccuracy('timers', 'CD4541 gecikmesi (2^7 çevrim)', 128 * PERIOD, edges[0]?.time ?? 0, { relative: 0.05, unit: 's', source: 'TI SCHS085: 2,3·R·C' });
    expect((edges[0]?.time ?? 0) / (128 * PERIOD)).toBeCloseTo(1, 1);
    expect(stateOf(run, 'U1')).toMatchObject({ done: true });
  });

  it('sürekli kip kare dalga üretir; Q seçimi başlangıcı ters çevirir', () => {
    const run = bench(base({ mode: 'vcc', q_nq_sel: 'vcc' })).tran(2.6 * 128 * PERIOD);
    expect(crossings(run, 'q', 2.5).map((edge) => edge.rising)).toEqual([false, true]);
  });

  it('MR sayacı sıfırlar', () => {
    const run = bench({ ...base({ mr: 'mr' }), VM: pulse('mr', 100 * PERIOD, 5e-6) }).tran(180 * PERIOD);
    expect(crossings(run, 'q', 2.5)).toEqual([]);
  });
});

describe('Sayısal potansiyometreler', () => {
  it('MCP41010: SPI çerçevesi sürgüyü taşır, kapatma A ucunu ayırır', () => {
    const sketch = `
#include <SPI.h>
void send(byte command, byte value) { digitalWrite(10, LOW); SPI.transfer(command); SPI.transfer(value); digitalWrite(10, HIGH); }
void setup() { Serial.begin(115200); pinMode(10, OUTPUT); digitalWrite(10, HIGH); SPI.begin(); delay(1);
  Serial.println(analogRead(A0)); send(0x11, 64); delay(1); Serial.println(analogRead(A0)); send(0x11, 255); delay(1); Serial.println(analogRead(A0)); send(0x21, 0); delay(1); Serial.println(analogRead(A0)); }
void loop() {}`;
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(sketch, { D10: 'cs', D11: 'si', D13: 'sck', A0: 'w' }),
      U2: ['mcp41010', { vdd: 'vcc', vss: '0', cs: 'cs', sck: 'sck', si: 'si', pa0: 'vcc', pb0: '0', pw0: 'w' }],
    }).tran(12e-3);
    expect(problems(run)).toEqual([]);
    const lines = serialOf(run).map(Number);
    expect(lines).toHaveLength(4);
    [512, 256, 1020, 0].forEach((expected, k) => expect(Math.abs((lines[k] as number) - expected)).toBeLessThanOrEqual(3));
    expect(stateOf(run, 'U2')).toMatchObject({ code: 255, shutdown: true });
  });

  it('X9C103: INC düşen kenarı bir basamak, uçta durur, başlangıç konumu ayarlanır', () => {
    const sketch = `
void step(int n, bool up) { digitalWrite(3, up); digitalWrite(4, LOW); for (int i = 0; i < n; i++) { digitalWrite(2, HIGH); delayMicroseconds(2); digitalWrite(2, LOW); delayMicroseconds(2); } digitalWrite(2, HIGH); digitalWrite(4, HIGH); }
void setup() { pinMode(2, OUTPUT); pinMode(3, OUTPUT); pinMode(4, OUTPUT); digitalWrite(2, HIGH); digitalWrite(4, HIGH); step(10, true); }
void loop() {}`;
    const parts = (start: number): Record<string, BenchPart> => ({
      V1: dc('vcc', 5),
      U1: uno(sketch, { D2: 'inc', D3: 'ud', D4: 'cs' }),
      U2: ['x9c103', { vcc: 'vcc', vss: '0', inc: 'inc', u_d: 'ud', cs: 'cs', vh_rh: 'vcc', vl_rl: '0', vw_rw: 'w' }, { wiperStart: start }],
      RL: r('w', '0', 10e6),
    });
    const run = bench(parts(0)).tran(2e-3);
    expect(problems(run)).toEqual([]);
    expect(run.at('v(w)', 1.9e-3)).toBeCloseTo((5 * 10) / 99, 2);
    expect(stateOf(run, 'U2')).toMatchObject({ tap: 10, storedTap: 10 });
    expect(stateOf(bench(parts(98)).tran(2e-3), 'U2')).toMatchObject({ tap: 99 });
  });
});

describe('TXB0104 seviye çevirici', () => {
  const base = (nets: Record<string, string>): Record<string, BenchPart> => ({
    VA: dc('va', 3.3),
    VB: dc('vb', 5),
    U1: ['txb0104', { vcca: 'va', vccb: 'vb', gnd: '0', oe: 'va', ...nets }],
  });

  it('iki yönde çevirir', () => {
    const run = bench({
      ...base({ a1: 'a1', b1: 'b1', a2: 'a2', b2: 'b2' }),
      S1: pulse('a1', 1e-6, 1e-6, 2e-6, 0, 3.3),
      S2: pulse('b2', 1e-6, 1e-6, 2e-6, 0, 5),
      R1: r('b1', '0', 1e6),
      R2: r('a2', '0', 1e6),
      C1: c('b1', '0', 15e-12),
      C2: c('a2', '0', 15e-12),
    }).tran(6e-6);
    expect(problems(run)).toEqual([]);
    expect(run.at('v(b1)', 1.8e-6)).toBeCloseTo(5, 1);
    expect(run.at('v(b1)', 2.8e-6)).toBeCloseTo(0, 1);
    expect(run.at('v(a2)', 1.8e-6)).toBeCloseTo(3.3, 1);
    expect(run.at('v(a2)', 2.8e-6)).toBeCloseTo(0, 1);
    expect(crossings(run, 'b1', 2.5).length).toBe(crossings(run, 'a1', 1.65).length);
  });

  it('OE düşükken ayrılır; ağır yük düzeyi 4 kΩ’a böler', () => {
    const off = bench({ ...base({ oe: '0', a1: 'a1', b1: 'b1' }), S1: dc('a1', 3.3), R1: r('b1', '0', 1e6) }).dc();
    expect(off.v('b1')).toBeLessThan(0.1);
    const heavy = bench({ ...base({ a1: 'a1', b1: 'b1' }), S1: pulse('a1', 1e-6, 5e-6, 10e-6, 0, 3.3), R1: r('b1', '0', 1e3) }).tran(5e-6);
    expect(heavy.at('v(b1)', 4e-6)).toBeCloseTo(1, 1);
    expect(problems(heavy)).toEqual([]);
  });
});
