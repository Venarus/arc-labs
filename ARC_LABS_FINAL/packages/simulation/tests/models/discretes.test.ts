/**
 * Çift transistörler, LED dizileri, tuş takımı, röle modülü, trafo, step motor vb. referans devreleri.
 */
import { describe, expect, it } from 'vitest';
import { bench } from '../helpers/bench.ts';
import type { BenchPart } from '../helpers/bench.ts';

const supply = (voltage: number): BenchPart => ['dc-voltage-source', { pos: 'vcc', neg: '0' }, { voltage }];

describe('çift transistörler', () => {
  it('N kanal yarısı kapı geriliminde iletir, P kanal yarısı kapı düşükken iletir', () => {
    const solution = bench({
      V1: supply(10),
      U1: [
        'mosfet-dual',
        { s1: '0', g1: 'vcc', d1: 'n', s2: 'vcc', g2: '0', d2: 'p' },
        { channel1: 'n', channel2: 'p', onResistance1: 0.05, onResistance2: 0.05 },
      ],
      R1: ['resistor', { a: 'vcc', b: 'n' }, { resistance: 10 }],
      R2: ['resistor', { a: 'p', b: '0' }, { resistance: 10 }],
    }).dc();
    expect(solution.v('n')).toBeCloseTo((10 * 0.05) / 10.05, 2);
    expect(solution.v('p')).toBeCloseTo(10 - (10 * 0.05) / 10.05, 2);
  });

  it('çift BJT: NPN ve PNP yarıları ayrı ayrı doyar', () => {
    const solution = bench({
      V1: supply(5),
      U1: ['bjt-dual', { e1: '0', b1: 'b1', c1: 'n', e2: 'vcc', b2: 'b2', c2: 'p' }, { polarity1: 'npn', polarity2: 'pnp' }],
      R1: ['resistor', { a: 'vcc', b: 'b1' }, { resistance: 10_000 }],
      R2: ['resistor', { a: '0', b: 'b2' }, { resistance: 10_000 }],
      R3: ['resistor', { a: 'vcc', b: 'n' }, { resistance: 1000 }],
      R4: ['resistor', { a: 'p', b: '0' }, { resistance: 1000 }],
    }).dc();
    expect(solution.v('n')).toBeLessThan(0.3);
    expect(solution.v('p')).toBeGreaterThan(4.7);
  });
});

describe('diyak ve ESD dizisi', () => {
  it('DB3 kırılma geriliminin altında kesimdedir, üstünde gerilimi geri düşer', () => {
    const at = (voltage: number) =>
      bench({
        V1: ['ac-voltage-source', { pos: 'in', neg: '0' }, { amplitude: voltage, frequency: 50 }],
        R1: ['resistor', { a: 'in', b: 'd' }, { resistance: 1000 }],
        D1: ['trigger-diac', { a1: 'd', a2: '0' }, { breakoverVoltage: 32 }],
      }).tran(5e-3, { maxStep: 2e-5 });
    expect(at(28).at('v(d)', 5e-3)).toBeGreaterThan(27);
    const fired = at(60).at('v(d)', 5e-3);
    expect(fired).toBeGreaterThan(15);
    expect(fired).toBeLessThan(27);
  });

  it('ESD dizisi sinyali beslemenin üstünde ve toprağın altında kırpar', () => {
    const solution = bench({
      V1: supply(5),
      V2: ['dc-voltage-source', { pos: 'in', neg: '0' }, { voltage: -10 }],
      R1: ['resistor', { a: 'in', b: 'io' }, { resistance: 1000 }],
      U1: ['esd-array', { io1: 'io', gnd: '0', vcc: 'vcc' }],
    }).dc();
    expect(solution.v('io')).toBeGreaterThan(-1.2);
    expect(solution.v('io')).toBeLessThan(-0.4);
  });
});

describe('LED dizileri', () => {
  it('iki renkli LED: yalnız sürülen renk yanar', () => {
    const solution = bench({
      V1: supply(5),
      R1: ['resistor', { a: 'vcc', b: 'r' }, { resistance: 220 }],
      D1: ['led-bicolor', { red: 'r', green: 'g', common: '0' }],
      R2: ['resistor', { a: '0', b: 'g' }, { resistance: 220 }],
    }).dc();
    const visual = solution.output.snapshot?.components.D1?.visual;
    expect(visual?.rgb?.r ?? 0).toBeGreaterThan(0.4);
    expect(visual?.rgb?.g ?? 1).toBeLessThan(0.05);
  });

  it('çubuk gösterge: sürülen segment yanar', () => {
    const solution = bench({
      V1: supply(5),
      R1: ['resistor', { a: 'vcc', b: 'a' }, { resistance: 150 }],
      D1: ['led-bar-10', { a1: 'a', k1: '0', k2: '0', a3: '0', k3: '0' }],
    }).dc();
    const component = solution.output.snapshot?.components.D1;
    expect(component?.visual?.segments?.s1 ?? 0).toBeGreaterThan(0.5);
    expect(component?.visual?.segments?.s2 ?? 0).toBeLessThan(0.05);
    expect(component?.state?.litSegments).toBe(1);
  });

  it('8×8 matris: yalnız seçilen satır ve sütunun kesiştiği nokta yanar', () => {
    const pins: Record<string, string> = {};
    for (let index = 1; index <= 8; index += 1) {
      pins[`r${index}`] = index === 3 ? 'row' : '0';
      pins[`c${index}`] = index === 5 ? '0' : 'vcc';
    }
    const solution = bench({
      V1: supply(5),
      R1: ['resistor', { a: 'vcc', b: 'row' }, { resistance: 220 }],
      D1: ['led-matrix-8x8', pins],
    }).dc();
    const component = solution.output.snapshot?.components.D1;
    expect(component?.state?.litDots).toBe(1);
    const screen = component?.visual?.screen;
    expect(screen?.width).toBe(8);
    const pixels = Buffer.from(screen?.data ?? '', 'base64');
    expect(pixels.length).toBe(64);
    expect(pixels.indexOf(Math.max(...pixels))).toBe(2 * 8 + 4);
  });

  it('dört haneli 7 segment: taranan rakamlar okunur', () => {
    const digit = (id: string, phase: number): BenchPart => [
      'dc-voltage-source',
      { pos: id, neg: '0' },
      { waveform: 'pulse', low: 5, high: 0, width: 1.9e-3, period: 8e-3, delay: phase * 2e-3, riseTime: 1e-6, fallTime: 1e-6 },
    ];
    const run = bench({
      V1: supply(5),
      R1: ['resistor', { a: 'vcc', b: 'b' }, { resistance: 220 }],
      R2: ['resistor', { a: 'vcc', b: 'c' }, { resistance: 220 }],
      S1: digit('d1', 0),
      S2: digit('d2', 1),
      U1: ['seven-segment-4', { a: '0', b: 'b', c: 'c', d: '0', e: '0', f: '0', g: '0', dig1: 'd1', dig2: 'd2', dig3: 'vcc', dig4: 'vcc' }, { commonType: 'cathode' }],
    }).tran(80e-3, { maxStep: 1e-4 });
    const component = run.output.snapshot?.components.U1;
    expect(String(component?.state?.characters)).toMatch(/^11/);
  });
});

describe('giriş elemanları', () => {
  it('tuş takımı: basılan tuş satırı sütuna bağlar', () => {
    const solution = bench({
      V1: supply(5),
      R1: ['resistor', { a: 'vcc', b: 'c2' }, { resistance: 10_000 }],
      R2: ['resistor', { a: 'vcc', b: 'c1' }, { resistance: 10_000 }],
      K1: ['keypad-matrix', { r1: 'x1', r2: '0', r3: 'x3', r4: 'x4', c1: 'c1', c2: 'c2', c3: 'x5' }, { key: '5' }],
    }).dc();
    expect(solution.v('c2')).toBeLessThan(0.1);
    expect(solution.v('c1')).toBeGreaterThan(4.9);
  });

  it('kumanda kolu: eksenler besleme oranında gerilim verir', () => {
    const solution = bench({
      V1: supply(5),
      J1: ['joystick', { vcc: 'vcc', gnd: '0', x: 'x', y: 'y' }, { x: 0.5, y: -1 }],
      R1: ['resistor', { a: 'x', b: '0' }, { resistance: 10e6 }],
      R2: ['resistor', { a: 'y', b: '0' }, { resistance: 10e6 }],
    }).dc();
    expect(solution.v('x')).toBeCloseTo(3.75, 1);
    expect(solution.v('y')).toBeLessThan(0.1);
  });

  it('elektret mikrofon: ses düzeyi genliği belirler', () => {
    const run = bench({
      V1: supply(5),
      R1: ['resistor', { a: 'vcc', b: 'out' }, { resistance: 2200 }],
      M1: ['microphone', { out: 'out', gnd: '0' }, { soundLevel: 94, frequency: 1000 }],
    }).tran(3e-3, { maxStep: 2e-5 });
    const wave = run.wave('v(out)').slice(-60);
    const swing = Math.max(...wave) - Math.min(...wave);
    // 94 dB SPL = 1 Pa etkin değer; akım 2.87 µA/Pa etkin → 2.2 kΩ üzerinde ~17.9 mV tepe-tepe.
    expect(swing).toBeCloseTo(2 * Math.SQRT2 * 2.87e-6 * 2200, 3);
  });
});

describe('elektromekanik ve manyetik parçalar', () => {
  it('röle modülü: düşük seviye giriş röleyi çektirir', () => {
    const run = (input: number) =>
      bench({
        V1: supply(5),
        V2: ['dc-voltage-source', { pos: 'in', neg: '0' }, { voltage: input }],
        U1: ['relay-module', { vcc: 'vcc', gnd: '0', in1: 'in', com1: 'vcc', no1: 'no', nc1: 'nc' }],
        R1: ['resistor', { a: 'no', b: '0' }, { resistance: 1000 }],
        R2: ['resistor', { a: 'nc', b: '0' }, { resistance: 1000 }],
      }).dc();
    const on = run(0);
    expect(on.v('no')).toBeGreaterThan(4.9);
    expect(on.v('nc')).toBeLessThan(0.1);
    const off = run(5);
    expect(off.v('no')).toBeLessThan(0.1);
    expect(off.v('nc')).toBeGreaterThan(4.9);
    expect(on.output.snapshot?.components.U1?.visual?.relayEnergized).toBe(true);
    expect(off.output.snapshot?.components.U1?.visual?.relayEnergized).toBe(false);
  });

  it('trafo: gerilimi sarım oranıyla düşürür', () => {
    const run = bench({
      V1: ['ac-voltage-source', { pos: 'p', neg: '0' }, { amplitude: 311, frequency: 50 }],
      T1: ['transformer', { p1: 'p', p2: '0', s1: 's', s2: '0' }, { turnsRatio: 19 }],
      R1: ['resistor', { a: 's', b: '0' }, { resistance: 100 }],
    }).tran(100e-3, { maxStep: 1e-4 });
    const last = run.wave('v(s)').slice(-200);
    const peak = Math.max(...last);
    expect(peak).toBeGreaterThan(15);
    expect(peak).toBeLessThan(16.6);
  });

  it('ortak mod bobini: fark akımına düşük, ortak mod akımına yüksek empedans gösterir', () => {
    const drive = (common: boolean) => {
      const run = bench({
        V1: ['ac-voltage-source', { pos: 'a', neg: '0' }, { amplitude: 1, frequency: 10_000 }],
        V2: ['ac-voltage-source', { pos: 'b', neg: '0' }, { amplitude: 1, frequency: 10_000, phase: common ? 0 : 180 }],
        L1: ['common-mode-choke', { l1in: 'a', l1out: 'x', l2in: 'b', l2out: 'y' }, { inductance: 10e-3 }],
        R1: ['resistor', { a: 'x', b: '0' }, { resistance: 50 }],
        R2: ['resistor', { a: 'y', b: '0' }, { resistance: 50 }],
      }).tran(1e-3, { maxStep: 2e-6 });
      return Math.max(...run.wave('v(x)').slice(-200));
    };
    expect(drive(false)).toBeGreaterThan(0.9);
    expect(drive(true)).toBeLessThan(0.15);
  });

  it('iki kutuplu step motor: sargı akımlarının yönü rotoru döndürür', () => {
    const phase = (id: string, delay: number): BenchPart => [
      'dc-voltage-source',
      { pos: id, neg: '0' },
      { waveform: 'pulse', low: -3, high: 3, width: 20e-3, period: 40e-3, delay, riseTime: 1e-5, fallTime: 1e-5 },
    ];
    const run = bench({
      V1: phase('ap', 0),
      V2: phase('bp', 10e-3),
      M1: ['stepper-bipolar', { ap: 'ap', an: '0', bp: 'bp', bn: '0' }],
    }).tran(80e-3, { maxStep: 1e-4 });
    const angle = Number(run.output.snapshot?.components.M1?.state?.angleDeg);
    // İki elektriksel tur = 8 tam adım = 14.4°
    expect(Math.abs(angle)).toBeGreaterThan(10);
    expect(Math.abs(angle)).toBeLessThan(16);
  });
});
