import { describe, expect, it } from 'vitest';
import { bench } from '../helpers/bench.ts';
import type { BenchPart } from '../helpers/bench.ts';
import { dc, problems, r, serialOf } from '../helpers/parts.ts';
import { crossings } from '../helpers/waves.ts';

/** Veri PORTA (D22–D29), denetim PORTC: A0, A1, WR, RD, CS, RESET (D37 … D32). */
const BUS: Record<string, string> = {
  ...Object.fromEntries(Array.from({ length: 8 }, (_unused, bit) => [`d${22 + bit}`, `d${bit}`])),
  d37: 'a0',
  d36: 'a1',
  d35: 'wr',
  d34: 'rd',
  d33: 'cs',
  d32: 'reset',
};
const DATA_BUS = Object.fromEntries(Array.from({ length: 8 }, (_unused, bit) => [`d${bit}`, `d${bit}`]));
const CONTROL_BUS = { ...DATA_BUS, a0: 'a0', a1: 'a1', wr: 'wr', rd: 'rd', cs: 'cs' };

const BUS_CODE = `
void put(byte a, byte v) {
  PORTA = v;
  DDRA = 0xFF;
  PORTC = 0x0C | a;
  PORTC = 0x08 | a;
  PORTC = 0x0C | a;
  PORTC = 0x1C | a;
  DDRA = 0;
  PORTA = 0;
}
byte get(byte a) {
  PORTC = 0x0C | a;
  PORTC = 0x04 | a;
  delayMicroseconds(1);
  byte v = PINA;
  PORTC = 0x0C | a;
  PORTC = 0x1C | a;
  return v;
}
void start() {
  PORTC = 0x3C;
  DDRC = 0x3F;
  Serial.begin(500000);
  delayMicroseconds(2);
  PORTC = 0x1C;
}
`;

const mega = (body: string, nets: Record<string, string> = {}, globals = ''): BenchPart => [
  'arduino-mega-2560',
  { gnd: '0', ...BUS, ...nets },
  { sketch: `${BUS_CODE}\n${globals}\nvoid setup() {\nstart();\n${body}\n}\nvoid loop() {}` },
];

describe('82C55A', () => {
  const ports = (nets: Record<string, string>): BenchPart => ['82c55a', { vcc: 'vcc', gnd: '0', reset: 'reset', ...CONTROL_BUS, ...nets }];

  it('kip 0: kapı yönleri, okuma, PC yarımları ve bit kur/sıfırla', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: mega(`
        Serial.println(get(3), HEX);
        put(3, 0x83);
        put(0, 0xA5);
        put(2, 0x50);
        Serial.println(get(0), HEX);
        Serial.println(get(1), HEX);
        Serial.println(get(2), HEX);
        put(3, 0x0F);
        Serial.println(get(2), HEX);
        put(3, 0x08);
        Serial.println(get(2), HEX);
        Serial.println(get(3), HEX);`),
      U2: ports({ pa0: 'pa0', pa1: 'pa1', pb1: '0', pb7: '0', pc0: '0', pc7: 'pc7', pc4: 'pc4' }),
      R1: r('pa0', '0', 10e3),
      R2: r('pa1', '0', 10e3),
      R3: r('pc7', '0', 10e3),
      R4: r('pc4', '0', 10e3),
    }).tran(1.5e-3);
    expect(problems(run)).toEqual([]);
    // Sıfırlamadan sonra 9B; PB1 ve PB7 topraklı → 7D; PC'nin alt yarısı giriş (PC0 topraklı → E), üst yarısı çıkış.
    expect(serialOf(run)).toEqual(['9B', 'A5', '7D', '5E', 'DE', 'CE', '83']);
    expect(run.at('v(pa0)', 1.4e-3)).toBeGreaterThan(4.5);
    expect(run.at('v(pa1)', 1.4e-3)).toBeLessThan(0.5);
    expect(run.at('v(pc7)', 1.4e-3)).toBeGreaterThan(4.5);
    expect(run.at('v(pc4)', 1.4e-3)).toBeLessThan(0.5);
  });

  it('kip 1: çıkışta OBF/ACK/INTR, girişte STB/IBF/INTR el sıkışması', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: mega(
        `
        digitalWrite(2, HIGH); pinMode(2, OUTPUT);
        digitalWrite(3, HIGH); pinMode(3, OUTPUT);
        put(3, 0xA6);
        put(3, 0x0D);
        put(3, 0x05);
        show();
        put(0, 0x3C);
        show();
        digitalWrite(2, LOW);
        show();
        digitalWrite(2, HIGH);
        show();
        digitalWrite(3, LOW);
        show();
        digitalWrite(3, HIGH);
        show();
        Serial.println(get(1), HEX);
        show();`,
        { d2: 'ack', d3: 'stb', d4: 'obfa', d5: 'intra', d6: 'ibfb', d7: 'intrb' },
        `void show() {
          Serial.print(digitalRead(4)); Serial.print(digitalRead(5)); Serial.print(digitalRead(6)); Serial.print(digitalRead(7));
          Serial.print(' '); Serial.println(get(2), HEX);
        }`,
      ),
      U2: ports({ pc6: 'ack', pc2: 'stb', pc7: 'obfa', pc3: 'intra', pc1: 'ibfb', pc0: 'intrb', pb0: '0', pb4: '0' }),
    }).tran(2.5e-3);
    expect(problems(run)).toEqual([]);
    // Sütunlar: OBF_A INTR_A IBF_B INTR_B, sonra durum sözcüğü (INTE bitleri PC6 ve PC2'nin yerinde).
    expect(serialOf(run)).toEqual([
      '1100 CC',
      '0000 44',
      '1000 C4',
      '1100 CC',
      '1110 CE',
      '1111 CF',
      'EE',
      '1100 CC',
    ]);
  });

  it('kip 2: A kapısı yalnızca ACK düşükken sürülür, STB ile veri alır', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: mega(
        `
        digitalWrite(2, HIGH); pinMode(2, OUTPUT);
        digitalWrite(3, HIGH); pinMode(3, OUTPUT);
        put(3, 0xC0);
        put(0, 0x05);
        nibble();
        digitalWrite(2, LOW);
        nibble();
        digitalWrite(2, HIGH);
        nibble();
        digitalWrite(8, LOW); pinMode(8, OUTPUT);
        digitalWrite(3, LOW); digitalWrite(3, HIGH);
        pinMode(8, INPUT);
        Serial.println(get(0), HEX);`,
        { d2: 'ack', d3: 'stb', d8: 'pa0', d9: 'pa1', d10: 'pa2', d11: 'pa3' },
        'void nibble() { Serial.println(digitalRead(8) | digitalRead(9) << 1 | digitalRead(10) << 2 | digitalRead(11) << 3, HEX); }',
      ),
      U2: ports({ pc6: 'ack', pc4: 'stb', pa0: 'pa0', pa1: 'pa1', pa2: 'pa2', pa3: 'pa3' }),
    }).tran(1.5e-3);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run)).toEqual(['F', '5', 'F', 'FE']);
  });
});

describe('82C54', () => {
  const PERIOD = 10e-6;
  const timer = (nets: Record<string, string>): BenchPart => ['82c54', { vcc: 'vcc', gnd: '0', ...CONTROL_BUS, ...nets }];
  const clock: BenchPart = ['clock-source', { out: 'clk', vcc: 'vcc', gnd: '0' }, { frequency: 1 / PERIOD }];
  const loads = { R0: r('out0', '0', 10e3), R1: r('out1', '0', 10e3), R2: r('out2', '0', 10e3) };
  /** Verilen andan sonraki kenarların saat periyodu cinsinden aralıkları. */
  const intervals = (run: Parameters<typeof crossings>[0], net: string, after: number, count: number): number[] => {
    const edges = crossings(run, net, 2.5, after).slice(0, count + 1);
    return edges.slice(1).map((edge, index) => Math.round((edge.time - (edges[index]?.time ?? 0)) / PERIOD));
  };

  it('kip 3 (çift ve tek sayı), kip 2 ve kip 0', () => {
    const run = bench({
      V1: dc('vcc', 5),
      CK: clock,
      U1: mega('put(3, 0x36); put(0, 5); put(0, 0); put(3, 0x54); put(1, 4); put(3, 0x90); put(2, 9);'),
      U2: timer({ clk0: 'clk', clk1: 'clk', clk2: 'clk', gate0: 'vcc', gate1: 'vcc', gate2: 'vcc', out0: 'out0', out1: 'out1', out2: 'out2' }),
      ...loads,
    }).tran(0.6e-3);
    expect(problems(run)).toEqual([]);
    const first = crossings(run, 'out0', 2.5, 0.15e-3);
    const start = (first[0]?.rising ? first[0] : first[1])?.time ?? 0;
    // N = 5: 3 saat yüksek, 2 saat düşük.
    expect(intervals(run, 'out0', start - PERIOD / 2, 4)).toEqual([3, 2, 3, 2]);
    const low = crossings(run, 'out1', 2.5, 0.15e-3).find((edge) => !edge.rising)?.time ?? 0;
    // N = 4: bir saat düşük, üç saat yüksek.
    expect(intervals(run, 'out1', low - PERIOD / 2, 4)).toEqual([1, 3, 1, 3]);
    // Kip 0: sayı yazıldıktan N + 1 saat sonra çıkış yükselir.
    const written = crossings(run, 'wr', 2.5).filter((edge) => edge.rising).at(-1)?.time ?? 0;
    const done = crossings(run, 'out2', 2.5, written).find((edge) => edge.rising)?.time ?? 0;
    expect((done - written) / PERIOD).toBeGreaterThan(9);
    expect((done - written) / PERIOD).toBeLessThanOrEqual(10.1);
  });

  it('kip 1 ve 5 GATE kenarıyla, kip 4 yazmayla başlar', () => {
    const run = bench({
      V1: dc('vcc', 5),
      CK: clock,
      U1: mega(
        'pinMode(2, OUTPUT); put(3, 0x12); put(0, 6); put(3, 0x9A); put(2, 3); put(3, 0x58); put(1, 5); delayMicroseconds(100); digitalWrite(2, HIGH);',
        { d2: 'trigger' },
      ),
      U2: timer({ clk0: 'clk', clk1: 'clk', clk2: 'clk', gate0: 'trigger', gate1: 'vcc', gate2: 'trigger', out0: 'out0', out1: 'out1', out2: 'out2' }),
      ...loads,
    }).tran(0.5e-3);
    expect(problems(run)).toEqual([]);
    const trigger = crossings(run, 'trigger', 2.5)[0]?.time ?? 0;
    const shot = crossings(run, 'out0', 2.5, trigger);
    expect(shot.map((edge) => edge.rising)).toEqual([false, true]);
    expect(intervals(run, 'out0', trigger, 1)).toEqual([6]);
    // Kip 4: yazıldıktan N + 1 saat sonra bir saatlik darbe.
    const written = crossings(run, 'wr', 2.5).filter((edge) => edge.rising).at(-1)?.time ?? 0;
    const strobe = crossings(run, 'out1', 2.5, written);
    expect(((strobe[0]?.time ?? 0) - written) / PERIOD).toBeGreaterThan(5);
    expect(((strobe[0]?.time ?? 0) - written) / PERIOD).toBeLessThanOrEqual(6.1);
    expect(intervals(run, 'out1', written, 1)).toEqual([1]);
    // Kip 5: tetikten sonraki yükleme saatinden N saat sonra darbe.
    const late = crossings(run, 'out2', 2.5, trigger);
    expect(late.map((edge) => edge.rising)).toEqual([false, true]);
    expect(intervals(run, 'out2', trigger, 1)).toEqual([1]);
    expect(Math.round(((late[0]?.time ?? 0) - (shot[0]?.time ?? 0)) / PERIOD)).toBe(3);
  });

  it('BCD sayar; sayıcı kilitleme ve geri okuma doğru baytları verir', () => {
    const run = bench({
      V1: dc('vcc', 5),
      CK: ['clock-source', { out: 'clk', vcc: 'vcc', gnd: '0' }, { frequency: 20e3 }],
      U1: mega(`
        put(3, 0x31); put(0, 0x00); put(0, 0x10);
        delayMicroseconds(130);
        put(3, 0x00);
        byte low = get(0); byte high = get(0);
        Serial.print(high, HEX); Serial.print(' '); Serial.println(low, HEX);
        put(3, 0xC2);
        Serial.println(get(0), HEX);
        low = get(0); high = get(0);
        Serial.print(high, HEX); Serial.print(' '); Serial.println(low >= 0x90);`),
      U2: timer({ clk0: 'clk', clk1: '0', clk2: '0', gate0: 'vcc', gate1: '0', gate2: '0' }),
    }).tran(1.2e-3);
    expect(problems(run)).toEqual([]);
    const [first, status, again] = serialOf(run);
    // 1000 (BCD) birkaç saat sonra 099x olur; durum: çıkış düşük, sayı yüklü, iki bayt, kip 0, BCD.
    expect(first).toMatch(/^9 9[789]$/);
    expect(status).toBe('31');
    expect(again).toMatch(/^9 [01]$/);
  });
});
