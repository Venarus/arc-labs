/**
 * Kart tablosundaki her kart ve denetleyici aynı iki programı kendi bacaklarıyla çalıştırır: bir çıkışı
 * süresinde değiştirir, bir girişi başka bir çıkışa yansıtır, analog gerilimi ölçer ve PWM üretir. Yeni
 * eklenen bir kart da burada kendiliğinden sınanır.
 */
import { describe, expect, it } from 'vitest';
import { createDefaultRegistry, sketchBoardInfo } from '../../src/index.ts';
import type { SketchBoardInfo } from '../../src/index.ts';
import { BOARD_PROFILES, UNO_PROFILE } from '../../src/sketch/profiles.ts';
import type { BoardProfile } from '../../src/sketch/profiles.ts';
import { bench } from '../helpers/bench.ts';
import type { BenchPart } from '../helpers/bench.ts';
import { dc, problems, r, serialOf } from '../helpers/parts.ts';
import { average, crossings, next } from '../helpers/waves.ts';

const registry = createDefaultRegistry();
const profiles = [UNO_PROFILE, ...BOARD_PROFILES];

const pulse = (net: string, high: number): BenchPart => [
  'dc-voltage-source',
  { pos: net, neg: '0' },
  { waveform: 'pulse', low: 0, high, delay: 3.1e-3, width: 4e-3, period: 1, riseTime: 1e-6, fallTime: 1e-6 },
];

/** Bacakların programdaki adları kartın tablosundan gelir. */
interface Stage {
  readonly info: SketchBoardInfo;
  /** Çıkışların HIGH gerilimi. */
  readonly high: number;
  /** Programı ve bağlantılarıyla kart; çıplak yonga beslemesini `vcc` ağından alır. */
  board(sketch: string, nets: Record<string, string>): Record<string, BenchPart>;
}

function stage(profile: BoardProfile): Stage {
  const info = sketchBoardInfo(profile.id) as SketchBoardInfo;
  const high = profile.board === null ? profile.family.supply[1] : profile.board.rail === '5v' ? 5 : 3.3;
  const pinOf = (code: string): string => (info.pins.find((pin) => pin.code === code) as { id: string }).id;
  return {
    info,
    high,
    board(sketch, nets) {
      const pins = Object.fromEntries(Object.entries(nets).map(([code, net]) => [pinOf(code), net]));
      for (const pin of registry.get(profile.id)?.pins ?? []) {
        if (pin.role === 'ground') pins[pin.id] = '0';
        else if (pin.role === 'power' && profile.board === null) pins[pin.id] = 'vcc';
      }
      return { U1: [profile.id, pins, { sketch }], ...(profile.board === null ? { VCC: dc('vcc', high) } : {}) };
    },
  };
}

describe.each(profiles.map((profile) => [profile.id, profile] as const))('%s', (_id, profile) => {
  it('çıkışını süresinde değiştirir, girişini okur ve seri kapıya yazar', () => {
    const { info, high, board } = stage(profile);
    const [blink, key, echo] = info.free.digital as [string, string, string];
    const serial = info.serialPorts.some((port) => port.name === 'Serial');
    const sketch = `
      unsigned long last = 0;
      bool on = false;
      void setup() {
        pinMode(${blink}, OUTPUT);
        pinMode(${key}, INPUT);
        pinMode(${echo}, OUTPUT);
        ${serial ? 'Serial.begin(115200); Serial.print("bacak "); Serial.println(on ? 1 : 2);' : ''}
      }
      void loop() {
        if (millis() - last >= 2) { last += 2; on = !on; digitalWrite(${blink}, on ? HIGH : LOW); }
        digitalWrite(${echo}, digitalRead(${key}));
      }`;
    // 8051 gibi kapıları HIGH'ı yalnızca zayıf sürebilen yongalar için yükler beslemeye bağlıdır.
    const run = bench({
      ...board(sketch, { [blink]: 'blink', [key]: 'key', [echo]: 'echo' }),
      REF: dc('ref', high),
      KEY: pulse('key', high),
      R1: r('ref', 'blink', 10e3),
      R2: r('ref', 'echo', 10e3),
    }).tran(10.5e-3);
    expect(problems(run)).toEqual([]);

    for (const [milliseconds, level] of [[3, high], [5, 0], [7, high], [9, 0]] as const) {
      expect(Math.abs(run.at('v(blink)', milliseconds * 1e-3) - level), `${blink}, t = ${milliseconds} ms`).toBeLessThan(0.12);
    }
    const edges = crossings(run, 'echo', high / 2, 1e-3);
    expect(next(edges, 1e-3, true)).toBeGreaterThan(3.1e-3);
    expect(next(edges, 1e-3, true)).toBeLessThan(3.3e-3);
    expect(next(edges, 4e-3, false)).toBeGreaterThan(7.1e-3);
    expect(next(edges, 4e-3, false)).toBeLessThan(7.3e-3);
    if (serial) expect(serialOf(run)).toEqual(['bacak 2']);
  });

  const { free, pins } = sketchBoardInfo(profile.id) as SketchBoardInfo;
  const marker = (free.digital.find((code) => !free.analog.includes(code)) ?? free.digital.at(-1)) as string;
  const measured = free.analog.filter((code) => code !== marker);
  // DAC'ı olan bacakta analogWrite darbe değil, doğrudan gerilim üretir.
  const modulated = free.pwm.find((code) => !profile.dac.includes(pins.find((pin) => pin.code === code)?.number ?? -1));

  it.runIf(measured.length > 0)('her analog girişinde kendi gerilimini ölçer', () => {
    const { info, high, board } = stage(profile);
    const reference = profile.family.adcReference === 'supply' ? high : profile.family.adcReference;
    // İlk kanal en yüksek gerilimi alır: ATtiny'lerde bu bacak aynı zamanda sıfırlama girişidir.
    const shares = measured.map((_code, index) => (measured.length - index) / (measured.length + 1));
    // Okunan sayı bir darbenin genişliği olarak dışarı çıkar; böylece seri kapısı olmayan yonga da sınanır.
    // İlk darbe sıfırın genişliğidir: programın kendi süresi ondan bilinir.
    const sketch = `
      void show(int value) {
        int width = 100 + value * 400L / ${info.analogMaximum};
        digitalWrite(${marker}, HIGH);
        delayMicroseconds(width);
        digitalWrite(${marker}, LOW);
        delayMicroseconds(100);
      }
      void setup() {
        pinMode(${marker}, OUTPUT);
        show(0);
        ${measured.map((code) => `show(analogRead(${code}));`).join(' ')}
      }
      void loop() {}`;
    const nets = Object.fromEntries(measured.map((code, index) => [code, `level${index}`]));
    const run = bench({
      ...board(sketch, { ...nets, [marker]: 'marker' }),
      ...Object.fromEntries(shares.map((share, index) => [`L${index}`, dc(`level${index}`, share * reference)])),
      R1: r('marker', '0', 10e3),
    }).tran(1.5e-3 + measured.length * 0.8e-3);
    expect(problems(run)).toEqual([]);
    const edges = crossings(run, 'marker', high / 2);
    const [zero = 0, ...widths] = edges.filter((edge) => edge.rising).map((edge) => next(edges, edge.time, false) - edge.time);
    expect(widths).toHaveLength(shares.length);
    widths.forEach((width, index) => {
      const share = (width - zero) / 400e-6;
      expect(Math.abs(share - (shares[index] as number)), `${measured[index]} = ${share.toFixed(3)}`).toBeLessThan(0.005);
    });
  });

  it.runIf(modulated !== undefined)('analogWrite çıkışının ortalaması istenen orandadır', () => {
    const { high, board } = stage(profile);
    const run = bench({
      ...board(`void setup() { analogWrite(${modulated}, 64); } void loop() {}`, { [modulated as string]: 'pwm' }),
      R1: r('pwm', '0', 10e3),
    }).tran(30e-3);
    expect(problems(run)).toEqual([]);
    const rising = crossings(run, 'pwm', high / 2).filter((edge) => edge.rising);
    expect(rising.length).toBeGreaterThan(4);
    expect(Math.abs(average(run, 'pwm', 2e-3) / high - 64 / 255)).toBeLessThan(0.025);
  });
});
