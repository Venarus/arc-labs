import { describe, expect, it } from 'vitest';
import { bench } from '../helpers/bench.ts';
import type { BenchPart } from '../helpers/bench.ts';
import { codes } from '../helpers/harness.ts';

/** Uno'yu USB'den besler; bacaklar aynı adlı ağa bağlanır. */
const uno = (sketch: string, nets: Record<string, string>, params: Record<string, string | number | boolean> = {}): BenchPart => [
  'arduino-uno',
  { GND: '0', ...nets },
  { sketch, ...params },
];
const r = (a: string, b: string, resistance: number): BenchPart => ['resistor', { a, b }, { resistance }];

const serialOf = (solution: { output: { snapshot?: { components: Record<string, { state?: Record<string, unknown> }> } | null } }, id = 'U1'): string =>
  String(solution.output.snapshot?.components[id]?.state?.serialOutput ?? '');

/** Bağlanmamış bacak bilgileri dışındaki uyarı ve hatalar. */
const problems = (solution: { diagnostics: Parameters<typeof codes>[0] }): string[] => codes(solution.diagnostics).filter((code) => !code.startsWith('CONN_'));

describe('Uno – temel G/Ç', () => {
  it('delay ile LED yakıp söndürür', async () => {
    const run = bench({
      U1: uno('void setup() { pinMode(13, OUTPUT); } void loop() { digitalWrite(13, HIGH); delay(2); digitalWrite(13, LOW); delay(3); }', { D13: 'led' }),
      R1: r('led', '0', 1000),
    }).tran(0.012, { timeStep: 5e-5 });
    expect(problems(run)).toEqual([]);
    expect(run.at('v(led)', 0.001)).toBeGreaterThan(4.8);
    expect(run.at('v(led)', 0.0035)).toBeLessThan(0.1);
    expect(run.at('v(led)', 0.006)).toBeGreaterThan(4.8);
    expect(run.at('v(led)', 0.0085)).toBeLessThan(0.1);
  });

  it('düğmeyi iç çekme direnciyle okur ve hemen tepki verir', async () => {
    const run = bench({
      U1: uno('void setup() { pinMode(2, INPUT_PULLUP); pinMode(8, OUTPUT); } void loop() { digitalWrite(8, !digitalRead(2)); }', { D2: 'key', D8: 'out' }),
      V1: ['dc-voltage-source', { pos: 'drive', neg: '0' }, { waveform: 'pulse', low: 5, high: 0, delay: 0.002, width: 0.002, period: 1, riseTime: 1e-6, fallTime: 1e-6 }],
      R1: r('drive', 'key', 100),
      R2: r('out', '0', 1e4),
    }).tran(0.006, { timeStep: 2e-5 });
    expect(run.at('v(out)', 0.0015)).toBeLessThan(0.1);
    expect(run.at('v(out)', 0.0021)).toBeGreaterThan(4.8);
    expect(run.at('v(out)', 0.0039)).toBeGreaterThan(4.8);
    expect(run.at('v(out)', 0.0042)).toBeLessThan(0.1);
  });

  it('analogWrite 490 Hz darbe genişliği üretir', async () => {
    const run = bench({ U1: uno('void setup() { analogWrite(9, 64); } void loop() {}', { D9: 'pwm' }), R1: r('pwm', '0', 1e4) }).tran(0.02041, { timeStep: 2e-5 });
    const wave = run.wave('v(pwm)');
    let area = 0;
    for (let index = 1; index < wave.length; index++) area += (((wave[index] as number) + (wave[index - 1] as number)) / 2) * ((run.time[index] as number) - (run.time[index - 1] as number));
    expect(area / (run.time[run.time.length - 1] as number)).toBeCloseTo((5 * 64) / 255, 1);
  });

  it('analogRead potansiyometreyi okur ve seri kapıya yazar', async () => {
    const run = bench({
      U1: uno('void setup() { Serial.begin(115200); Serial.println(analogRead(A0)); Serial.print("x="); Serial.println(3.14159, 3); Serial.println(255, HEX); } void loop() {}', { A0: 'mid', '5V': 'vcc' }),
      R1: r('vcc', 'mid', 1000),
      R2: r('mid', '0', 3000),
    }).tran(0.01);
    const [value, text, hex] = serialOf(run).split('\r\n');
    expect(Number(value)).toBeCloseTo(767, -1);
    expect(text).toBe('x=3.142');
    expect(hex).toBe('FF');
  });
});

describe('Uno – kesme, seri kapı ve süre ölçümü', () => {
  it('gelen seri baytları geri yollar', () => {
    const run = bench({
      U1: uno('void setup() { Serial.begin(9600); Serial.println("hazir"); } void loop() { while (Serial.available()) { char c = Serial.read(); Serial.print((char)(c + 1)); } }', {}),
    }).tran(0.05, { events: [{ time: 0.02, componentId: 'U1', state: { serialInput: 'HAL' } }] });
    expect(serialOf(run)).toBe('hazir\r\nIBM');
  });

  it('kenar kesmesi programı böler ve darbeleri sayar', () => {
    const run = bench({
      U1: uno(
        `volatile int count = 0;
         void hit() { count++; digitalWrite(8, count % 2); }
         void setup() { pinMode(8, OUTPUT); attachInterrupt(digitalPinToInterrupt(2), hit, RISING); Serial.begin(115200); }
         void loop() { delay(9); Serial.println(count); while (true) {} }`,
        { D2: 'in', D8: 'out' },
      ),
      V1: ['dc-voltage-source', { pos: 'in', neg: '0' }, { waveform: 'pulse', low: 0, high: 5, delay: 0.0005, width: 0.0005, period: 0.001, riseTime: 1e-6, fallTime: 1e-6 }],
      R2: r('out', '0', 1e4),
    }).tran(0.012, { timeStep: 5e-5 });
    expect(serialOf(run)).toBe('9\r\n');
    expect(run.at('v(out)', 0.0007)).toBeGreaterThan(4.8);
    expect(run.at('v(out)', 0.0016)).toBeLessThan(0.1);
  });

  it('pulseIn HC-SR04 yankısını ölçer', () => {
    const run = bench(
      {
        U1: uno(
          `void setup() { pinMode(9, OUTPUT); pinMode(10, INPUT); Serial.begin(115200);
             digitalWrite(9, LOW); delayMicroseconds(2); digitalWrite(9, HIGH); delayMicroseconds(10); digitalWrite(9, LOW);
             long us = pulseIn(10, HIGH); Serial.println(us / 58.0, 1); }
           void loop() {}`,
          { D9: 'trig', D10: 'echo', '5V': 'vcc' },
        ),
        S1: ['ultrasonic-hc-sr04', { vcc: 'vcc', trig: 'trig', echo: 'echo', gnd: '0' }, {}, { distanceM: 0.5 }],
      },
    ).tran(0.01);
    expect(Number(serialOf(run))).toBeGreaterThan(48);
    expect(Number(serialOf(run))).toBeLessThan(52);
  });

  it('shiftOut ile 74HC595 çıkışlarını kurar', () => {
    const run = bench({
      U1: uno(
        `void setup() { pinMode(11, OUTPUT); pinMode(13, OUTPUT); pinMode(10, OUTPUT); digitalWrite(10, LOW); shiftOut(11, 13, MSBFIRST, 0xA5); digitalWrite(10, HIGH); } void loop() {}`,
        { D11: 'data', D13: 'clock', D10: 'latch', '5V': 'vcc' },
      ),
      U2: ['74hc595', { ser: 'data', srclk: 'clock', rclk: 'latch', oe: '0', srclr: 'vcc', vcc: 'vcc', gnd: '0', qa: 'q0', qb: 'q1', qc: 'q2', qd: 'q3', qe: 'q4', qf: 'q5', qg: 'q6', qh: 'q7' }],
      ...Object.fromEntries(Array.from({ length: 8 }, (_, bit) => [`R${bit}`, r(`q${bit}`, '0', 1e4)])),
    }).tran(0.002);
    const levels = Array.from({ length: 8 }, (_, bit) => (run.at(`v(q${bit})`, 0.0019) > 2.5 ? 1 : 0));
    expect(levels).toEqual([1, 0, 1, 0, 0, 1, 0, 1]);
  });

  it('millis, tone ve TimerOne benzeri düzenli kesme doğru sürelerle çalışır', () => {
    const run = bench({
      U1: uno(
        `#include <TimerOne.h>
         int ticks = 0;
         void tick() { ticks++; }
         void setup() { Serial.begin(115200); Timer1.initialize(1000); Timer1.attachInterrupt(tick); tone(8, 1000); }
         void loop() { if (millis() >= 10) { noTone(8); Serial.println(ticks); while (true) {} } }`,
        { D8: 'out' },
      ),
      R1: r('out', '0', 1e4),
    }).tran(0.013, { timeStep: 2e-5 });
    expect(Number(serialOf(run))).toBeGreaterThanOrEqual(9);
    expect(Number(serialOf(run))).toBeLessThanOrEqual(10);
    const wave = run.wave('v(out)');
    let rises = 0;
    for (let index = 1; index < wave.length; index++) if ((wave[index - 1] as number) < 2.5 && (wave[index] as number) >= 2.5) rises++;
    expect(rises).toBeGreaterThanOrEqual(9);
    expect(rises).toBeLessThanOrEqual(11);
  });

  it('EEPROM tam sayı, ondalık ve yapı saklar', () => {
    const run = bench({
      U1: uno(
        `#include <EEPROM.h>
         struct Settings { byte mode; int level; float gain; char name[6]; };
         void setup() {
           Serial.begin(115200);
           Settings saved = { 3, -1200, 2.5, "arc" };
           EEPROM.put(10, saved);
           EEPROM.write(0, 77);
           Settings loaded; EEPROM.get(10, loaded);
           Serial.print(EEPROM.read(0)); Serial.print(' '); Serial.print(loaded.mode); Serial.print(' '); Serial.print(loaded.level); Serial.print(' ');
           Serial.print(loaded.gain); Serial.print(' '); Serial.println(loaded.name);
           Serial.println(EEPROM.read(11) | (EEPROM.read(12) << 8));
         }
         void loop() {}`,
        {},
      ),
    }).tran(0.2);
    expect(serialOf(run)).toBe('77 3 -1200 2.50 arc\r\n-1200\r\n');
  });

  it('Servo kitaplığı servoyu istenen açıya götürür', () => {
    const run = bench({
      U1: uno('#include <Servo.h>\nServo arm; void setup() { arm.attach(9); arm.write(120); } void loop() {}', { D9: 'signal', '5V': 'vcc' }),
      M1: ['servo-motor', { vcc: 'vcc', gnd: '0', signal: 'signal' }],
    }).tran(0.6);
    // 120° → 544 µs + 120/180 · 1856 µs = 1781 µs; servo modeli açıyı orta konumdan ölçer (0,5–2,4 ms ↔ ±90°).
    const angle = Number(run.output.snapshot?.components.M1?.state?.angleDeg);
    expect(angle).toBeGreaterThan(30);
    expect(angle).toBeLessThan(33);
  });
});

describe('Kart beslemesi', () => {
  it('Nano yalnızca GND ve bir bacak bağlıyken de çalışır', () => {
    const run = bench({
      U1: ['arduino-nano', { GND: '0', D13: 'led' }, { sketch: 'void setup() { pinMode(13, OUTPUT); digitalWrite(13, HIGH); } void loop() {}' }],
      R1: r('led', '0', 470),
    }).tran(0.002);
    expect(problems(run)).toEqual([]);
    expect(run.at('v(led)', 0.0015)).toBeGreaterThan(4.5);
  });

  it('USB takılı değilken VIN girişinden beslenir', () => {
    const run = bench({
      V1: ['dc-voltage-source', { pos: 'vin', neg: '0' }, { voltage: 9 }],
      U1: uno('void setup() { pinMode(7, OUTPUT); digitalWrite(7, HIGH); } void loop() {}', { VIN: 'vin', D7: 'out', '5V': 'vcc' }, { usbPowered: false }),
      R1: r('out', '0', 1000),
      R2: r('vcc', '0', 1000),
    }).tran(0.002);
    expect(run.at('v(vcc)', 0.0015)).toBeGreaterThan(4.8);
    expect(run.at('v(out)', 0.0015)).toBeGreaterThan(4.6);
  });

  it.each([
    ['esp32', 'gpio2', '3v3'],
    ['raspberry-pi-pico', 'gp15', '3v3'],
    ['stm32-black-pill', 'pc13', '3v3'],
  ])('%s 3,3 V ile çalışır', (model, pin, rail) => {
    const run = bench({
      U1: [model, { gnd: '0', [pin]: 'out', [rail]: 'vcc' }, { sketch: `void setup() { pinMode(${pin === 'gpio2' ? '2' : pin === 'gp15' ? '15' : 'PC13'}, OUTPUT); } void loop() { digitalWrite(${pin === 'gpio2' ? '2' : pin === 'gp15' ? '15' : 'PC13'}, HIGH); delay(1); digitalWrite(${pin === 'gpio2' ? '2' : pin === 'gp15' ? '15' : 'PC13'}, LOW); delay(1); }` }],
      R1: r('out', '0', 1e4),
      R2: r('vcc', '0', 1e4),
    }).tran(0.004, { timeStep: 5e-5 });
    expect(problems(run)).toEqual([]);
    expect(run.at('v(vcc)', 0.0005)).toBeCloseTo(3.3, 1);
    expect(run.at('v(out)', 0.0005)).toBeGreaterThan(3.1);
    expect(run.at('v(out)', 0.0015)).toBeLessThan(0.1);
  });

  it('aşırı yüklenen 3,3 V rayı akım sınırında kalır, yük kalkınca toparlanır', () => {
    const loaded = (ohms: number) =>
      bench({ U1: ['esp32', { gnd: '0', '3v3': 'vcc' }, { sketch: 'void setup() {} void loop() {}' }], R1: r('vcc', '0', ohms) }).dc().v('vcc');
    expect(loaded(1000)).toBeCloseTo(3.3, 1);
    expect(loaded(20)).toBeGreaterThan(3.1);
    // Sınırlı durumda gerilim, akım sınırı × yük direncidir.
    expect(loaded(1) / loaded(0.5)).toBeCloseTo(2, 1);
    expect(loaded(1)).toBeLessThan(1.3);
  });

  it('çıplak yonga beslenmezse çalışmaz, beslenince çalışır', () => {
    const chip = (rail: BenchPart) =>
      bench({
        V1: rail,
        U1: ['stm32-blue-pill', { vss: '0', vdd: 'vcc', pc13: 'out' }, { sketch: 'void setup() { pinMode(PC13, OUTPUT); digitalWrite(PC13, HIGH); } void loop() {}' }],
        R1: r('out', '0', 1e4),
      }).tran(0.001);
    expect(problems(chip(['dc-voltage-source', { pos: 'vcc', neg: '0' }, { voltage: 0 }]))).toContain('ELEC_SUPPLY_INVALID');
    const powered = chip(['dc-voltage-source', { pos: 'vcc', neg: '0' }, { voltage: 3.3 }]);
    expect(problems(powered)).toEqual([]);
    expect(powered.at('v(out)', 0.0009)).toBeGreaterThan(3.1);
  });

  it('hatalı taslak satır numarasıyla bildirilir, devre çözülmeye devam eder', () => {
    const run = bench({
      U1: uno('void setup() {\n  pinMod(13, OUTPUT);\n}\nvoid loop() {}', { '5V': 'vcc' }),
      R1: r('vcc', '0', 1000),
    }).tran(0.001);
    expect(problems(run)).toContain('MCU_SKETCH_INVALID');
    expect(String(run.output.snapshot?.components.U1?.state?.programError)).toMatch(/Satır 2:.*pinMod/);
    expect(run.at('v(vcc)', 0.0005)).toBeGreaterThan(4.8);
  });
});
