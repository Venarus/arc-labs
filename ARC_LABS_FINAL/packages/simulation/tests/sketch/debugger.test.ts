/** Hata ayıklayıcı: durma noktası, adımlar, değişkenler; durmayan programda hiçbir şey değişmez. */
import { describe, expect, it } from 'vitest';
import type { DebugAction, DebugReport } from '../../src/sketch/debugger.ts';
import { bench } from '../helpers/bench.ts';
import type { BenchPart } from '../helpers/bench.ts';

const SKETCH = `int sayac = 0;
float oran = 0.5;
char ad[] = "uno";
String metin = "merhaba";
int dizi[3] = {4, 5, 6};

int topla(int a, int b) {
  int sonuc = a + b;
  return sonuc;
}

void setup() {
  pinMode(8, OUTPUT);
}

void loop() {
  int yerel = topla(sayac, 2);
  sayac++;
  digitalWrite(8, sayac % 2);
  delay(1);
}
`;

const uno = (sketch: string): BenchPart => ['arduino-uno', { GND: '0', D8: 'out' }, { sketch }];
const load: BenchPart = ['resistor', { a: 'out', b: '0' }, { resistance: 1e4 }];

interface Step {
  time: number;
  lines?: number[];
  action?: DebugAction;
}

/** Programı verilen komutlarla çalıştırır ve sondaki durumu verir. */
function debug(steps: readonly Step[], until: number, sketch = SKETCH) {
  const run = bench({ U1: uno(sketch), R1: load }).tran(until, {
    timeStep: 5e-5,
    events: steps.map(({ time, lines = [], action }, index) => ({
      time,
      componentId: 'U1',
      state: { debug: JSON.stringify({ lines, ...(action === undefined ? {} : { action, serial: index + 1 }) }) },
    })),
  });
  const state = run.output.snapshot?.components.U1?.state as Record<string, unknown> | undefined;
  return { run, report: typeof state?.debug === 'string' ? (JSON.parse(state.debug) as DebugReport) : null };
}

const values = (report: DebugReport | null): Record<string, string> => Object.fromEntries((report?.variables ?? []).map((variable) => [variable.name, variable.text]));

describe('Kod hata ayıklama', () => {
  it('istenmediğinde hiçbir bilgi vermez ve programı değiştirmez', () => {
    const { run, report } = debug([], 0.0105);
    expect(report).toBeNull();
    const watched = debug([{ time: 1e-5 }], 0.0105);
    expect(watched.report?.halted).toBe(false);
    for (const time of [0.0005, 0.0015, 0.0045, 0.0095]) expect(watched.run.at('v(out)', time)).toBeCloseTo(run.at('v(out)', time), 6);
  });

  it('durma noktasında durur, değişkenleri okur ve devam eder', () => {
    const first = debug([{ time: 0, lines: [18] }], 0.004);
    expect(first.report).toMatchObject({ halted: true, line: 18, stops: [18], calls: ['loop'] });
    expect(values(first.report)).toMatchObject({ yerel: '2', sayac: '0', oran: '0.5', ad: '"uno"', metin: '"merhaba"', dizi: '{4, 5, 6}' });
    // Çekirdek durunca bacak olduğu gibi kalır.
    expect(first.run.at('v(out)', 0.0035)).toBeLessThan(0.1);
    const second = debug([{ time: 0, lines: [18] }, { time: 0.002, lines: [18], action: 'continue' }], 0.006);
    expect(second.report).toMatchObject({ halted: true, line: 18 });
    expect(values(second.report)).toMatchObject({ yerel: '3', sayac: '1' });
    expect(second.run.at('v(out)', 0.0025)).toBeGreaterThan(4.8);
  });

  it('boş satıra konan noktayı sonraki kod satırına taşır', () => {
    expect(debug([{ time: 1e-5, lines: [16] }], 0.002).report).toMatchObject({ halted: true, line: 17, stops: [17] });
  });

  it('işlevin içine girer, üstünden geçer ve dışına çıkar', () => {
    const at = (time: number, action: DebugAction): Step => ({ time, lines: [17], action });
    const start: Step = { time: 0, lines: [17] };
    const into = debug([start, at(0.001, 'step')], 0.002).report;
    expect(into).toMatchObject({ halted: true, line: 8, calls: ['topla', 'loop'] });
    expect(values(into)).toMatchObject({ a: '0', b: '2' });
    expect(debug([start, at(0.001, 'over')], 0.002).report).toMatchObject({ halted: true, line: 18, calls: ['loop'] });
    expect(debug([start, at(0.001, 'step'), at(0.0015, 'out')], 0.002).report).toMatchObject({ halted: true, line: 18 });
    expect(debug([start, at(0.001, 'over'), at(0.0015, 'over'), at(0.002, 'over')], 0.003).report).toMatchObject({ halted: true, line: 20 });
  });

  it('çalışan programı duraklatır; duran çekirdeğin saati de durur', () => {
    const clock = 'unsigned long an = 0;\nvoid setup() {}\nvoid loop() {\n  an = millis();\n  delay(1);\n}\n';
    const paused = debug([{ time: 0.005, action: 'pause' }], 0.02, clock).report;
    expect(paused?.halted).toBe(true);
    const go = debug([{ time: 0.005, action: 'pause' }, { time: 0.015, action: 'continue' }], 0.0205, clock).report;
    expect(go?.halted).toBe(false);
    // 20,5 ms'nin 10 ms kadarı durarak geçti.
    expect(Number(values(go).an)).toBeGreaterThanOrEqual(8);
    expect(Number(values(go).an)).toBeLessThanOrEqual(11);
  });

  it('örtülen ve blokta biten değişkeni doğru gösterir', () => {
    const nested = 'int i = 9;\nvoid setup() {\n  for (int i = 0; i < 3; i++) {\n    int kare = i * i;\n    digitalWrite(8, kare);\n  }\n  digitalWrite(8, LOW);\n}\nvoid loop() {}\n';
    const inside = debug([{ time: 0, lines: [5] }], 0.001, nested).report;
    expect(inside?.variables.filter((variable) => variable.name === 'i')).toEqual([{ name: 'i', type: 'int', text: '0', number: 0, scope: 'local' }]);
    const after = debug([{ time: 0, lines: [7] }], 0.001, nested).report;
    expect(values(after)).toEqual({ i: '9' });
  });

  it('bozuk isteği yok sayar', () => {
    const run = bench({ U1: uno(SKETCH), R1: load }).tran(0.003, { events: [{ time: 1e-5, componentId: 'U1', state: { debug: '{bozuk' } }] });
    expect(run.output.snapshot?.components.U1?.state?.debug).toBeUndefined();
  });
});
