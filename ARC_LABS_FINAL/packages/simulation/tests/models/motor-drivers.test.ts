/** Motor sürücüleri: doğruluk tabloları, gerilim düşümleri, adım motoru sırası ve akım sınırı. */
import { describe, expect, it } from 'vitest';
import { bench } from '../helpers/bench.ts';
import type { BenchPart } from '../helpers/bench.ts';
import { dc, problems, r, stateOf } from '../helpers/parts.ts';

/** Verilen mantık seviyelerini sürükleyen kaynaklar: { ain1: 1 } → 5 V. */
function levels(values: Record<string, 0 | 1>, volts = 5): Record<string, BenchPart> {
  return Object.fromEntries(Object.entries(values).map(([net, level]) => [`V_${net}`, dc(net, level * volts)]));
}

const same = (...nets: string[]): Record<string, string> => Object.fromEntries(nets.map((net) => [net, net]));

describe('DRV8833', () => {
  const circuit = (values: Record<string, 0 | 1>) =>
    bench({
      VM: dc('vm', 6),
      ...levels(values, 3.3),
      U1: ['drv8833', { vm: 'vm', gnd: '0', ...same('sleep', 'ain1', 'ain2', 'aout1', 'aout2') }],
      M: r('aout1', 'aout2', 10),
    }).dc();

  it('doğruluk tablosunu izler ve iki anahtarın direncini düşürür', () => {
    const forward = circuit({ sleep: 1, ain1: 1, ain2: 0 });
    expect(problems(forward)).toEqual([]);
    expect(forward.v('aout1') - forward.v('aout2')).toBeCloseTo((6 * 10) / 10.36, 2);
    expect(stateOf(forward, 'U1')).toMatchObject({ awake: true, a: 'forward' });
    const reverse = circuit({ sleep: 1, ain1: 0, ain2: 1 });
    expect(reverse.v('aout2') - reverse.v('aout1')).toBeCloseTo((6 * 10) / 10.36, 2);
    expect(stateOf(circuit({ sleep: 1, ain1: 1, ain2: 1 }), 'U1').a).toBe('brake');
  });

  it('uykuda çıkışlarını bırakır', () => {
    const asleep = circuit({ sleep: 0, ain1: 1, ain2: 0 });
    expect(Math.abs(asleep.v('aout1') - asleep.v('aout2'))).toBeLessThan(0.01);
    expect(stateOf(asleep, 'U1')).toMatchObject({ awake: false, a: 'coast' });
  });
});

describe('TB6612FNG', () => {
  const circuit = (values: Record<string, 0 | 1>) =>
    bench({
      VM: dc('vm', 9),
      VCC: dc('vcc', 5),
      ...levels(values),
      U1: ['tb6612fng', { vm: 'vm', vcc: 'vcc', gnd: '0', ...same('stby', 'pwma', 'ain1', 'ain2', 'ao1', 'ao2') }],
      M: r('ao1', 'ao2', 20),
    }).dc();

  it('yön, fren ve bekleme durumlarını veri sayfasındaki gibi seçer', () => {
    const forward = circuit({ stby: 1, pwma: 1, ain1: 1, ain2: 0 });
    expect(problems(forward)).toEqual([]);
    expect(forward.v('ao1') - forward.v('ao2')).toBeCloseTo((9 * 20) / 20.5, 2);
    expect(stateOf(circuit({ stby: 1, pwma: 1, ain1: 0, ain2: 1 }), 'U1').a).toBe('reverse');
    expect(stateOf(circuit({ stby: 1, pwma: 0, ain1: 1, ain2: 0 }), 'U1').a).toBe('brake');
    expect(stateOf(circuit({ stby: 1, pwma: 1, ain1: 0, ain2: 0 }), 'U1').a).toBe('coast');
    expect(stateOf(circuit({ stby: 0, pwma: 1, ain1: 1, ain2: 0 }), 'U1')).toMatchObject({ awake: false, a: 'coast' });
  });

  it('PWM ile motorun ortalama akımını ayarlar', () => {
    const run = bench({
      VM: dc('vm', 9),
      VCC: dc('vcc', 5),
      ...levels({ stby: 1, ain1: 1, ain2: 0 }),
      PWM: ['dc-voltage-source', { pos: 'pwma', neg: '0' }, { waveform: 'pulse', low: 0, high: 5, width: 30e-6, period: 100e-6, riseTime: 1e-7, fallTime: 1e-7 }],
      U1: ['tb6612fng', { vm: 'vm', vcc: 'vcc', gnd: '0', ...same('stby', 'pwma', 'ain1', 'ain2', 'ao1', 'ao2') }],
      RM: r('ao1', 'coil', 10),
      LM: ['inductor', { a: 'coil', b: 'ao2' }, { inductance: 5e-3 }],
    }).tran(5e-3);
    expect(problems(run)).toEqual([]);
    // Ortalama gerilim 0,3 · 9 V; bobin akımı düzler: 0,27 A dolayı.
    expect((run.at('v(ao1)', 4.99e-3) - run.at('v(coil)', 4.99e-3)) / 10).toBeGreaterThan(0.2);
    expect((run.at('v(ao1)', 4.99e-3) - run.at('v(coil)', 4.99e-3)) / 10).toBeLessThan(0.32);
  });
});

describe('L9110S ve L298N', () => {
  it('L9110S girişe göre yön seçer', () => {
    const circuit = (ia: 0 | 1, ib: 0 | 1) =>
      bench({ VCC: dc('vcc', 6), ...levels({ ia, ib }), U1: ['l9110s', { vcc: 'vcc', gnd: '0', ...same('ia', 'ib', 'oa', 'ob') }], M: r('oa', 'ob', 8) }).dc();
    const forward = circuit(1, 0);
    expect(problems(forward)).toEqual([]);
    // 0,6 A dolayında toplam düşüm 1 V kadardır.
    expect(forward.v('oa') - forward.v('ob')).toBeGreaterThan(4.6);
    expect(forward.v('oa') - forward.v('ob')).toBeLessThan(5.4);
    expect(stateOf(circuit(0, 1), 'U1').direction).toBe('reverse');
    expect(stateOf(circuit(0, 0), 'U1').direction).toBe('brake');
  });

  it('L9110S modülünün boş girişleri yükseğe çekilir ve motor durur', () => {
    const run = bench({
      VCC: dc('vcc', 5),
      ...levels({ aib: 0 }),
      U1: ['l9110s-module', { vcc: 'vcc', gnd: '0', aib: 'aib', motora1: 'm1', motora2: 'm2', motorb1: 'n1', motorb2: 'n2' }],
      MA: r('m1', 'm2', 20),
      MB: r('n1', 'n2', 20),
    }).dc();
    expect(problems(run)).toEqual([]);
    expect(stateOf(run, 'U1')).toEqual({ a: 'forward', b: 'brake' });
  });

  it('L298N modülü bipolar doyma gerilimini düşürür ve 5 V üretir', () => {
    const circuit = (values: Record<string, 0 | 1>, pins: string[]) =>
      bench({
        VS: dc('vs', 12),
        ...levels(values),
        U1: ['l298n-module', { vs: 'vs', gnd: '0', v5: 'v5', ...same('in1', 'in2', 'out1', 'out2', ...pins) }],
        M: r('out1', 'out2', 10),
      }).dc();
    const run = circuit({ in1: 1, in2: 0 }, []);
    expect(problems(run)).toEqual([]);
    expect(run.v('v5')).toBeCloseTo(5, 1);
    // 1 A dolayında toplam düşüm 2,5 V: motora 12 V yerine yaklaşık 9,5 V kalır.
    expect(run.v('out1') - run.v('out2')).toBeGreaterThan(9.2);
    expect(run.v('out1') - run.v('out2')).toBeLessThan(9.9);
    expect(stateOf(circuit({ in1: 1, in2: 0, ena: 0 }, ['ena']), 'U1').a).toBe('coast');
    expect(stateOf(circuit({ in1: 1, in2: 1, ena: 1 }, ['ena']), 'U1').a).not.toBe('forward');
  });
});

describe('adım motoru sürücüleri', () => {
  const steps = (id: string, mode: Record<string, 0 | 1>, extra: Record<string, string>, frequency = 500, dir: 0 | 1 = 1) =>
    bench({
      VM: dc('vm', 12),
      VDD: dc('vdd', 5),
      ...levels({ dir, ...mode }),
      STEP: ['dc-voltage-source', { pos: 'step', neg: '0' }, { waveform: 'pulse', low: 0, high: 5, width: 200e-6, period: 1 / frequency, delay: 1e-3, riseTime: 1e-7, fallTime: 1e-7 }],
      U1: [id, { vmot: 'vm', gnd: '0', step: 'step', dir: 'dir', a1: 'a1', a2: 'a2', b1: 'b1', b2: 'b2', ...same(...Object.keys(mode)), ...extra }, { currentLimit: 1 }],
      M: ['stepper-bipolar', { ap: 'a1', an: 'a2', bp: 'b1', bn: 'b2' }],
    });

  it('A4988 her adım darbesinde bir tam adım (1,8°) döndürür', () => {
    const run = steps('a4988', { ms1: 0, ms2: 0, ms3: 0 }, { vdd: 'vdd', reset: 'rs', sleep: 'rs' }).tran(20e-3);
    expect(problems(run)).toEqual([]);
    const angle = Number(stateOf(run, 'M').angleDeg);
    // 1 ms gecikme, 2 ms dönem: 20 ms içinde 10 darbe.
    expect(Math.abs(angle)).toBeGreaterThan(9 * 1.8 - 1e-6);
    expect(Math.abs(angle)).toBeLessThan(10 * 1.8 + 0.91);
  });

  it('yön ucu dönüşü ters çevirir', () => {
    const forward = Number(stateOf(steps('a4988', {}, { vdd: 'vdd', reset: 'rs', sleep: 'rs' }).tran(12e-3), 'M').angleDeg);
    const backward = Number(stateOf(steps('a4988', {}, { vdd: 'vdd', reset: 'rs', sleep: 'rs' }, 500, 0).tran(12e-3), 'M').angleDeg);
    expect(Math.sign(forward)).toBe(-Math.sign(backward));
    expect(Math.abs(forward)).toBeGreaterThan(5);
  });

  it('A4988 faz akımını trimpotla ayarlanan sınırda tutar', () => {
    const run = steps('a4988', { ms1: 0, ms2: 0, ms3: 0 }, { vdd: 'vdd', reset: 'rs', sleep: 'rs' }, 5).tran(60e-3);
    // İki faz birden enerjili (45°): her sargıda 1 A · sin 45°; sargı 1,5 Ω.
    const amps = Number(run.output.snapshot?.components.M?.quantities['coil-a.current']);
    expect(Math.abs(amps)).toBeGreaterThan(0.69);
    expect(Math.abs(amps)).toBeLessThan(0.72);
    // Akım kaynağıyla sürülen bobinde sayısal çınlama adımı küçültmemeli.
    expect(run.time.length).toBeLessThan(1500);
  });

  it('DRV8825 uyku ve sıfırlama uçları yükseğe bağlanmadan çalışmaz', () => {
    const wired = steps('drv8825', { reset: 1, sleep: 1 }, {}).tran(12e-3);
    expect(problems(wired)).toEqual([]);
    expect(Math.abs(Number(stateOf(wired, 'M').angleDeg))).toBeGreaterThan(5);
    const open = steps('drv8825', {}, {}).tran(12e-3);
    expect(Math.abs(Number(stateOf(open, 'M').angleDeg))).toBeLessThan(0.01);
  });

  it('DRV8825 1/32 mikro adımda açıyı 32 kat küçük adımlarla ilerletir', () => {
    const run = steps('drv8825', { reset: 1, sleep: 1, m0: 1, m1: 0, m2: 1 }, {}, 2000).tran(34e-3);
    // 66 darbe · 1,8°/32 ≈ 3,7°.
    const angle = Math.abs(Number(stateOf(run, 'M').angleDeg));
    expect(angle).toBeGreaterThan(1.7);
    expect(angle).toBeLessThan(5.5);
  });
});

describe('IRF520 modülü', () => {
  const circuit = (sig: number) =>
    bench({
      VIN: dc('vin', 12),
      SIG: dc('sig', sig),
      // V+ ucu kart üzerinde VIN'e bağlıdır.
      U1: ['irf520-module', { vin: 'vin', gnd: '0', sig: 'sig', vn: 'vn' }],
      LOAD: r('vin', 'vn', 100),
    }).dc();

  it('SIG ucuyla yükü anahtarlar; 5 V kapı gerilimi tam iletime yetmez', () => {
    const on = circuit(5);
    expect(problems(on)).toEqual([]);
    expect(on.v('vn')).toBeLessThan(0.2);
    expect(circuit(0).v('vn')).toBeCloseTo(12, 2);
    // 3,3 V eşik geriliminin (3,2 V) hemen üstünde: yük beslemenin çoğunu göremez.
    expect(circuit(3.3).v('vn')).toBeGreaterThan(6);
  });
});
