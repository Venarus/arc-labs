/** Analog ve karşılaştırıcılı algılayıcı kartları: çıkış gerilimleri elle hesaplanan değerlerle karşılaştırılır. */
import { describe, expect, it } from 'vitest';
import { bench } from '../helpers/bench.ts';
import { dc, problems, r, stateOf } from '../helpers/parts.ts';

type Values = Record<string, number | boolean | string>;

const environment = (values: Record<string, number>) => ({ environment: { components: { U1: values } } });

/** Kartı 5 V ile besler; çıkışlar 100 MΩ ile yüklenir. */
function powered(model: string, pins: Record<string, string>, params: Values, surroundings: Record<string, number> = {}) {
  const run = bench({
    V1: dc('vcc', 5),
    U1: [model, { vcc: 'vcc', gnd: '0', ...pins }, params],
    ...Object.fromEntries(Object.values(pins).map((net) => [`R${net}`, r(net, '0', 1e8)])),
  }).dc(environment(surroundings));
  expect(problems(run)).toEqual([]);
  return run;
}

/** NTC'nin sıcaklığa göre direnci (Beta denklemi). */
const ntc = (celsius: number, beta = 3950): number => 10_000 * Math.exp(beta * (1 / (celsius + 273.15) - 1 / 298.15));

describe('karşılaştırıcılı kartlar', () => {
  const both = { do: 'do', ao: 'ao' };
  const cases: [string, Values, Record<string, number>, number, boolean][] = [
    ['light-comparator-module', {}, { illuminanceLux: 10 }, (5 * 15) / 25, false],
    ['light-comparator-module', {}, { illuminanceLux: 1000 }, 0.282, true],
    ['line-sensor-module', { reflectance: 5 }, {}, 4.76, false],
    ['line-sensor-module', { reflectance: 90 }, {}, 0.725, true],
    ['gas-sensor-module', { gasConcentration: 0 }, {}, 5 * (1000 / (1000 + 5000 * 9.83)), false],
    ['gas-sensor-module', { gasConcentration: 1000 }, {}, (5 * 1000) / (1000 + 5000 * (1000 / 574.25) ** (1 / -2.222)), true],
    ['flame-sensor-module', { flameLevel: 0 }, {}, 4.8, false],
    ['flame-sensor-module', { flameLevel: 100 }, {}, 0.2, true],
    ['thermistor-module', {}, { temperatureC: 25 }, 2.5, false],
    ['thermistor-module', {}, { temperatureC: 80 }, (5 * ntc(80)) / (ntc(80) + 10_000), true],
    ['touch-module', { touched: false }, {}, 4.75, false],
    ['touch-module', { touched: true }, {}, 0.6, true],
    ['hall-comparator-module', {}, { magneticFieldT: 0 }, 2.5, false],
    ['hall-comparator-module', {}, { magneticFieldT: 0.1 }, 2.5 - 14 * 0.1, true],
    ['sound-module', { soundLevel: 40 }, {}, 2.5, false],
  ];

  it.each(cases)('%s %o %o → AO %f V, algılama %s', (model, params, surroundings, expected, detected) => {
    const run = powered(model, both, params, surroundings);
    expect(run.v('ao')).toBeCloseTo(expected, 1);
    expect(stateOf(run, 'U1').detected).toBe(detected);
  });

  it('DO çıkışı modül ailesine göre algılamada düşer ya da yükselir', () => {
    expect(powered('light-comparator-module', both, {}, { illuminanceLux: 1000 }).v('do')).toBeLessThan(0.1);
    expect(powered('gas-sensor-module', both, { gasConcentration: 1000 }).v('do')).toBeLessThan(0.1);
    expect(powered('flame-sensor-module', both, { flameLevel: 100 }).v('do')).toBeGreaterThan(4.9);
  });

  it('ses kartının DO çıkışı yüksek seste atım üretir', () => {
    const quiet = bench({ V1: dc('vcc', 5), U1: ['sound-module', { vcc: 'vcc', gnd: '0', ...both }, { soundLevel: 45, frequency: 1000 }] }).tran(4e-3);
    const loud = bench({ V1: dc('vcc', 5), U1: ['sound-module', { vcc: 'vcc', gnd: '0', ...both }, { soundLevel: 95, frequency: 1000 }] }).tran(4e-3);
    const swing = (run: typeof quiet, net: string): number => {
      const wave = run.wave(`v(${net})`);
      return Math.max(...wave) - Math.min(...wave);
    };
    expect(swing(quiet, 'do')).toBeLessThan(0.5);
    expect(swing(loud, 'do')).toBeGreaterThan(4);
    expect(swing(loud, 'ao')).toBeGreaterThan(swing(quiet, 'ao'));
  });

  it('eşik trimpotu canlıdır: aynı ışıkta algılama eşiğe bağlıdır', () => {
    const states = [20, 80].map((threshold) => stateOf(powered('light-comparator-module', both, { threshold }, { illuminanceLux: 60 }), 'U1').detected);
    expect(new Set(states).size).toBe(2);
  });

  it('soil-comparator-module iki uçlu probun direncini ölçer', () => {
    const read = (soilMoisture: number) => powered('soil-comparator-module', both, { soilMoisture }).v('ao');
    expect(read(5)).toBeGreaterThan(read(50));
    expect(read(50)).toBeGreaterThan(read(95));
  });
});

describe('üç uçlu kartlar', () => {
  const out = { out: 'out' };

  it('light-divider ve thermistor-divider direnç bölücüdür', () => {
    expect(powered('light-divider', out, {}, { illuminanceLux: 10 }).v('out')).toBeCloseTo(3, 2);
    expect(powered('thermistor-divider', out, {}, { temperatureC: 25 }).v('out')).toBeCloseTo(2.5, 2);
    expect(powered('thermistor-divider', out, {}, { temperatureC: 60 }).v('out')).toBeCloseTo((5 * ntc(60)) / (ntc(60) + 10_000), 2);
  });

  it('linear-hall-sensor sıfır alanda besleme ortasında durur, alanla orantılı sapar', () => {
    expect(powered('linear-hall-sensor', out, {}, { magneticFieldT: 0 }).v('out')).toBeCloseTo(2.5, 3);
    expect(powered('linear-hall-sensor', out, {}, { magneticFieldT: 0.05 }).v('out')).toBeCloseTo(3.2, 3);
    expect(powered('linear-hall-sensor', out, { sensitivity: 13 }, { magneticFieldT: -0.1 }).v('out')).toBeCloseTo(1.2, 3);
    expect(powered('linear-hall-sensor', out, {}, { magneticFieldT: 1 }).v('out')).toBeLessThanOrEqual(5);
  });

  it('water-level-sensor su seviyesiyle yükselir', () => {
    expect(powered('water-level-sensor', out, { waterLevel: 0 }).v('out')).toBeLessThan(0.05);
    expect(powered('water-level-sensor', out, { waterLevel: 100 }).v('out')).toBeCloseTo(5 * 0.42, 1);
  });

  it('ir-distance-sensor GP2Y0A21 eğrisini izler', () => {
    // Üretici eğrisi: 10 cm ≈ 2,3 V, 20 cm ≈ 1,3 V, 40 cm ≈ 0,75 V, 80 cm ≈ 0,4 V.
    const read = (distanceM: number) => powered('ir-distance-sensor', out, {}, { distanceM }).v('out');
    expect(Math.abs(read(0.1) - 2.3)).toBeLessThan(0.25);
    expect(Math.abs(read(0.2) - 1.3)).toBeLessThan(0.2);
    expect(Math.abs(read(0.4) - 0.75)).toBeLessThan(0.15);
    expect(Math.abs(read(0.8) - 0.4)).toBeLessThan(0.12);
  });

  it('obstacle-sensor-module menzil içindeki engelde çıkışı çeker', () => {
    expect(powered('obstacle-sensor-module', out, {}, { distanceM: 0.05 }).v('out')).toBeLessThan(0.3);
    expect(powered('obstacle-sensor-module', out, {}, { distanceM: 0.5 }).v('out')).toBeGreaterThan(4.5);
    expect(powered('obstacle-sensor-module', out, { detectionRange: 0.3 }, { distanceM: 0.2 }).v('out')).toBeLessThan(0.3);
  });

  it('hall-switch-module mıknatısta çeker; hall-latch ters kutba kadar bekler', () => {
    // Kartta ayrı çekme direnci yoktur; çıkışı gösterge LED’i yukarı çeker.
    expect(powered('hall-switch-module', out, {}, { magneticFieldT: 0 }).v('out')).toBeGreaterThan(3.5);
    expect(powered('hall-switch-module', out, {}, { magneticFieldT: 0.05 }).v('out')).toBeLessThan(0.3);

    const latch = bench({ V1: dc('vcc', 5), U1: ['hall-latch', { vcc: 'vcc', gnd: '0', out: 'out' }, {}, { magneticFieldT: 0 }], RP: r('vcc', 'out', 10_000) }).tran(40e-3, {
      events: [
        { time: 10e-3, componentId: 'U1', state: { magneticFieldT: 0.02 } },
        { time: 20e-3, componentId: 'U1', state: { magneticFieldT: 0 } },
        { time: 30e-3, componentId: 'U1', state: { magneticFieldT: -0.02 } },
      ],
    });
    expect(latch.at('v(out)', 5e-3)).toBeGreaterThan(4.5);
    expect(latch.at('v(out)', 15e-3)).toBeLessThan(0.3);
    expect(latch.at('v(out)', 25e-3)).toBeLessThan(0.3);
    expect(latch.at('v(out)', 35e-3)).toBeGreaterThan(4.5);
  });
});

describe('diğer analog algılayıcılar', () => {
  it('analog-accelerometer kart regülatörünün yarısı çevresinde 0,33 V/g verir', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: ['analog-accelerometer', { vcc: 'vcc', gnd: '0', x_out: 'x', y_out: 'y', z_out: 'z' }, { accelerationX: 0.5, accelerationY: -1, accelerationZ: 1 }],
    }).dc();
    expect(run.v('x')).toBeCloseTo(1.815, 2);
    expect(run.v('y')).toBeCloseTo(1.32, 2);
    expect(run.v('z')).toBeCloseTo(1.98, 2);
  });

  it('force-resistor basıldıkça iletir', () => {
    const read = (force: number) => bench({ V1: dc('vcc', 5), U1: ['force-resistor', { a: 'vcc', b: 'out' }, { force }], R1: r('out', '0', 10_000) }).dc().v('out');
    expect(read(0)).toBeLessThan(0.1);
    expect(read(1)).toBeGreaterThan(1);
    expect(read(10)).toBeGreaterThan(read(1));
  });

  it('load-cell köprüsü yükle orantılı milivolt üretir', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: ['load-cell', { ep: 'vcc', en: '0', ap: 'p', an: 'n' }, { load: 2.5, capacity: 5, sensitivity: 1, resistance: 1000 }],
      RL: r('p', 'n', 1e8),
    }).dc();
    expect((run.v('p') - run.v('n')) * 1000).toBeCloseTo(2.5, 2);
    expect(run.v('n')).toBeCloseTo(2.5, 1);
  });

  it('zener-thermometer kelvin başına 10 mV gösterir', () => {
    const run = bench({ V1: dc('vcc', 5), R1: r('vcc', 'out', 2000), U1: ['zener-thermometer', { p: 'out', n: '0' }, {}] }).dc(environment({ temperatureC: 25 }));
    expect(run.v('out')).toBeCloseTo(2.98, 1);
  });

  it('microwave-motion-sensor hareketten sonra çıkışı süreyle tutar', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: ['microwave-motion-sensor', { vin: 'vcc', gnd: '0', out: 'out' }, { holdTime: 0.02 }],
      RL: r('out', '0', 1e6),
    }).tran(60e-3, {
      events: [
        { time: 10e-3, componentId: 'U1', state: { motionDetected: true } },
        { time: 15e-3, componentId: 'U1', state: { motionDetected: false } },
      ],
    });
    expect(run.at('v(out)', 5e-3)).toBeLessThan(0.2);
    expect(run.at('v(out)', 20e-3)).toBeGreaterThan(3);
    expect(run.at('v(out)', 55e-3)).toBeLessThan(0.2);
  });
});
