/** Kullanıcının formla tanımladığı parça: her kural türü elle hesaplanan değerlerle karşılaştırılır. */
import { describe, expect, it } from 'vitest';
import { readBehavior } from '../../src/models/library/ownPart.ts';
import { bench } from '../helpers/bench.ts';
import { dc, problems, r, stateOf, visualOf } from '../helpers/parts.ts';

type Values = Record<string, number | boolean | string>;

/** Parçayı 5 V ile besler (p1 besleme, p2 toprak); öteki uçlar verilen ağlara gider. */
function powered(rules: object[], pins: Record<string, string>, params: Values = {}, extra: Record<string, unknown> = {}, supply = 5) {
  return bench({
    V1: dc('vcc', supply),
    U1: ['own-part', { p1: 'vcc', p2: '0', ...pins }, { behavior: JSON.stringify({ supply: ['p1', 'p2'], rules }), ...params }],
    ...extra,
  } as any).dc();
}

describe('kurallar', () => {
  it('direnç, kaynak ve diyot', () => {
    const run = bench({
      V1: dc('in', 10),
      U1: ['own-part', { p1: 'in', p2: 'mid', p3: '0' }, { behavior: JSON.stringify({ supply: null, rules: [{ t: 'resistor', a: 'p1', b: 'p2', ohms: 3000 }, { t: 'resistor', a: 'p2', b: 'p3', ohms: 1000 }] }) }],
    } as any).dc();
    expect(problems(run)).toEqual([]);
    expect(run.v('mid')).toBeCloseTo(2.5, 6);

    const battery = bench({ U1: ['own-part', { p1: 'out', p2: '0' }, { behavior: JSON.stringify({ supply: null, rules: [{ t: 'source', a: 'p1', b: 'p2', volts: 3.7, ohms: 1 }] }) }], R1: r('out', '0', 9) } as any).dc();
    expect(battery.v('out')).toBeCloseTo(3.33, 4);

    const diode = bench({ V1: dc('in', 5), R1: r('in', 'a', 430), U1: ['own-part', { p1: 'a', p2: '0' }, { behavior: JSON.stringify({ supply: null, rules: [{ t: 'diode', a: 'p1', b: 'p2', volts: 0.7 }] }) }] } as any).dc();
    expect(diode.v('a')).toBeGreaterThan(0.66);
    expect(diode.v('a')).toBeLessThan(0.74);
  });

  it('LED akımla yanar', () => {
    const lit = (volts: number): number => {
      const run = bench({ V1: dc('in', volts), R1: r('in', 'a', 150), U1: ['own-part', { p1: 'a', p2: '0' }, { behavior: JSON.stringify({ supply: null, rules: [{ t: 'light', a: 'p1', b: 'p2', volts: 2 }] }) }] } as any).dc();
      return visualOf(run, 'U1').ledIntensity ?? 0;
    };
    // (5 V − 2 V) / 150 Ω = 20 mA: anma parlaklığı.
    expect(lit(5)).toBeGreaterThan(0.9);
    expect(lit(1)).toBeLessThan(0.01);
  });

  it('kontak ayarla ya da bir bacağın gerilimiyle kapanır', () => {
    const contact = [{ t: 'contact', a: 'p3', b: 'p2', ohms: 0.1, when: { switch: 1 } }];
    const load = { R1: r('vcc', 'x', 1000) };
    expect(powered(contact, { p3: 'x' }, { switch1: true }, load).v('x')).toBeLessThan(0.01);
    expect(powered(contact, { p3: 'x' }, { switch1: false }, load).v('x')).toBeGreaterThan(4.99);
    const relay = [{ t: 'contact', a: 'p3', b: 'p2', ohms: 0.1, when: { pin: 'p4', above: 2 } }];
    for (const [volts, closed] of [[3.3, true], [0.4, false]] as const) {
      const run = powered(relay, { p3: 'x', p4: 'in' }, {}, { ...load, V2: dc('in', volts) });
      expect(run.v('x') < 0.01, `${volts} V`).toBe(closed);
    }
  });

  it('akım çeker, besleme yokken çekmez', () => {
    const run = bench({ V1: dc('raw', 5), R1: r('raw', 'vcc', 10), U1: ['own-part', { p1: 'vcc', p2: '0' }, { behavior: JSON.stringify({ supply: ['p1', 'p2'], rules: [{ t: 'draw', amps: 0.02 }] }) }] } as any).dc();
    expect(run.v('vcc')).toBeCloseTo(4.8, 3);
  });

  it('analog çıkış ayarı gerilime çevirir ve beslemeyi aşmaz', () => {
    const rule = [{ t: 'analog', out: 'p3', input: 1, from: 0, to: 200, low: 0.5, high: 4.5 }];
    const load = { R1: r('o', '0', 1e8) };
    expect(powered(rule, { p3: 'o' }, { input1: 50 }, load).v('o')).toBeCloseTo(1.5, 3);
    expect(powered(rule, { p3: 'o' }, { input1: 500 }, load).v('o')).toBeCloseTo(4.5, 3);
    expect(powered(rule, { p3: 'o' }, { input1: 200 }, load, 3.3).v('o')).toBeCloseTo(3.3, 2);
    expect(powered(rule, { p3: 'o' }, { input1: 200 }, load, 1).v('o')).toBeLessThan(0.01);
  });

  it('sayısal çıkış eşikle, ters çevrilerek ve anahtarla', () => {
    const load = { R1: r('o', '0', 1e6) };
    const above = { t: 'digital', out: 'p3', when: { input: 2, level: 30, above: true } };
    expect(powered([above], { p3: 'o' }, { input2: 31 }, load).v('o')).toBeCloseTo(5, 2);
    expect(powered([above], { p3: 'o' }, { input2: 29 }, load).v('o')).toBeLessThan(0.01);
    expect(powered([{ ...above, inverted: true }], { p3: 'o' }, { input2: 31 }, load).v('o')).toBeLessThan(0.01);
    const run = powered([{ t: 'digital', out: 'p3', when: { switch: 4 } }], { p3: 'o' }, { switch4: true }, load);
    expect(run.v('o')).toBeCloseTo(5, 2);
    expect(stateOf(run, 'U1').p3).toBe(true);
  });

  it.each([
    ['&', (a: boolean, b: boolean) => a && b],
    ['|', (a: boolean, b: boolean) => a || b],
    ['^', (a: boolean, b: boolean) => a !== b],
  ] as const)('mantık %s doğruluk tablosu', (sign, truth) => {
    for (const a of [false, true]) {
      for (const b of [false, true]) {
        const run = powered([{ t: 'logic', out: 'p5', of: ['p3', 'p4', sign] }, { t: 'logic', out: 'p6', of: ['p3', 'p4', sign, '!'] }], { p3: 'a', p4: 'b', p5: 'o', p6: 'n' }, {}, { VA: dc('a', a ? 5 : 0), VB: dc('b', b ? 5 : 0), R1: r('o', '0', 1e6), R2: r('n', '0', 1e6) });
        expect(problems(run)).toEqual([]);
        expect(run.v('o') > 2.5, `${a} ${sign} ${b}`).toBe(truth(a, b));
        expect(run.v('n') > 2.5, `!(${a} ${sign} ${b})`).toBe(!truth(a, b));
      }
    }
  });
});

describe('okuma', () => {
  it.each([
    ['{', /JSON değil/],
    ['{"rules":[{"t":"resistor","a":"p1","b":"p1","ohms":1}]}', /aynı bacak/],
    ['{"rules":[{"t":"resistor","a":"p1","b":"p17","ohms":1}]}', /bacak "p17"/],
    ['{"rules":[{"t":"resistor","a":"p1","b":"p2","ohms":-5}]}', /direnç/],
    ['{"rules":[{"t":"analog","out":"p3","input":1,"from":0,"to":1,"low":0,"high":5}]}', /toprak/],
    ['{"ground":"p2","rules":[{"t":"logic","out":"p3","of":["p1","&"]}]}', /eksik/],
    ['{"ground":"p2","rules":[{"t":"logic","out":"p3","of":["p1","alert(1)"]}]}', /mantık işareti/],
    ['{"rules":[{"t":"hepsi"}]}', /kural "hepsi"/],
  ])('%s reddedilir', (text, reason) => {
    expect(() => readBehavior(text)).toThrow(reason);
  });

  it('en çok 24 kural', () => {
    expect(() => readBehavior(JSON.stringify({ rules: Array.from({ length: 25 }, () => ({ t: 'resistor', a: 'p1', b: 'p2', ohms: 1 })) }))).toThrow(/24/);
    expect(readBehavior('{"supply":["p1","p2"],"rules":[]}')).toEqual({ supply: ['p1', 'p2'], ground: 'p2', rules: [] });
  });
});
