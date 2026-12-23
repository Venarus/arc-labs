import { describe, expect, it } from 'vitest';
import { bench } from '../helpers/bench.ts';
import { I2C, dc, problems, pullUps, r, serialOf, stateOf, uno } from '../helpers/parts.ts';
import { duty, frequency } from '../helpers/waves.ts';

const SPI = { D13: 'sck', D11: 'mosi', D12: 'miso', D10: 'cs' };
const LOW3 = { a0: '0', a1: '0', a2: '0' };

const WIRE = `
#include <Wire.h>
void put(byte device, byte reg, byte value) { Wire.beginTransmission(device); Wire.write(reg); Wire.write(value); Wire.endTransmission(); }
byte get(byte device, byte reg) { Wire.beginTransmission(device); Wire.write(reg); Wire.endTransmission(); Wire.requestFrom(device, (byte)1); return Wire.read(); }
void raw(byte device, byte value) { Wire.beginTransmission(device); Wire.write(value); Wire.endTransmission(); }
byte port(byte device) { Wire.requestFrom(device, (byte)1); return Wire.read(); }
`;

describe('PCF857x', () => {
  it('yazılan düzeyi sürer, 1 yazılmış bacağı giriş olarak okur ve değişimi INT ile bildirir', () => {
    const run = bench({
      V1: dc('vcc', 5),
      ...pullUps(),
      R1: r('int', 'vcc', 10e3),
      U1: uno(
        `${WIRE}
        void setup() {
          Serial.begin(115200); Wire.begin(); pinMode(2, INPUT); pinMode(7, OUTPUT); digitalWrite(7, HIGH);
          raw(0x23, 0xF0); delayMicroseconds(50);
          Serial.println(port(0x23), HEX); Serial.println(digitalRead(2));
          digitalWrite(7, LOW); delayMicroseconds(50);
          Serial.println(digitalRead(2)); Serial.println(port(0x23), HEX); delayMicroseconds(20); Serial.println(digitalRead(2));
          digitalWrite(7, HIGH); delayMicroseconds(50); digitalWrite(7, LOW); delayMicroseconds(50); Serial.println(digitalRead(2));
          raw(0x38, 0x55);
        }
        void loop() {}`,
        { ...I2C, D2: 'int', D7: 'p7' },
      ),
      U2: ['pcf8574', { a0: 'vcc', a1: 'vcc', a2: '0', p0: 'p0', p7: 'p7', vss: '0', int: 'int', scl: 'scl', sda: 'sda', vdd: 'vcc' }],
      U3: ['pcf8574a', { ...LOW3, p0: 'q0', p1: 'q1', vss: '0', scl: 'scl', sda: 'sda', vdd: 'vcc' }],
      RL: r('p0', 'vcc', 1e3),
      RQ0: r('q0', '0', 100e3),
      RQ1: r('q1', 'vcc', 1e3),
    }).tran(8e-3);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run)).toEqual(['F0', '1', '0', '70', '1', '1']);
    // 1 kΩ yük 40 Ω alt anahtarla bölünür; yüksek düzey 50 kΩ ile çekilir.
    expect(run.at('v(p0)', 7e-3)).toBeCloseTo((5 * 40) / 1040, 2);
    expect(run.at('v(q0)', 7e-3)).toBeCloseTo((5 * 100) / 150, 1);
    expect(run.at('v(q1)', 7e-3)).toBeLessThan(0.3);
    expect(stateOf(run, 'U3')).toMatchObject({ outputs: 0x55, i2cAddress: 0x38 });
  });

  it('PCF8575: iki kapı sırayla yazılır ve okunur', () => {
    const run = bench({
      V1: dc('vcc', 5),
      ...pullUps(),
      U1: uno(
        `${WIRE}
        void setup() {
          Serial.begin(115200); Wire.begin();
          Wire.beginTransmission(0x20); Wire.write(0xFE); Wire.write(0x7F); Wire.endTransmission(); delayMicroseconds(50);
          Wire.requestFrom(0x20, 2); Serial.println(Wire.read(), HEX); Serial.println(Wire.read(), HEX);
        }
        void loop() {}`,
        I2C,
      ),
      U2: ['pcf8575', { a0: '0', a1: '0', a2: '0', p03: '0', p00: 'x', p17: 'y', vss: '0', scl: 'scl', sda: 'sda', vdd: 'vcc' }],
      R1: r('x', 'vcc', 10e3),
      R2: r('y', 'vcc', 10e3),
    }).tran(5e-3);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run)).toEqual(['F6', '7F']);
  });
});

describe('MCP23x', () => {
  it('MCP23017: yön, çekme direnci, ters çevirme, ardışık yazma ve değişim kesmesi', () => {
    const run = bench({
      V1: dc('vcc', 5),
      ...pullUps(),
      U1: uno(
        `${WIRE}
        void setup() {
          Serial.begin(115200); Wire.begin(); pinMode(2, INPUT); pinMode(7, OUTPUT); digitalWrite(7, HIGH);
          Serial.println(get(0x21, 0x00), HEX);
          Wire.beginTransmission(0x21); Wire.write(0x00); Wire.write(0x00); Wire.write(0xFF); Wire.endTransmission();   // A çıkış, B giriş
          put(0x21, 0x0D, 0xFE); put(0x21, 0x03, 0x02);       // B çekme dirençleri, GPB1 ters
          put(0x21, 0x12, 0xA5);
          Serial.println(get(0x21, 0x14), HEX); Serial.println(get(0x21, 0x12), HEX); Serial.println(get(0x21, 0x13), HEX);
          put(0x21, 0x05, 0x01);                               // GPB0 değişim kesmesi
          Serial.println(digitalRead(2));
          digitalWrite(7, LOW); delayMicroseconds(20);
          Serial.println(digitalRead(2)); Serial.println(get(0x21, 0x0F), HEX); Serial.println(get(0x21, 0x11), HEX); Serial.println(digitalRead(2));
        }
        void loop() {}`,
        { ...I2C, D2: 'int', D7: 'in' },
      ),
      U2: [
        'mcp23017',
        { a0: 'vcc', a1: '0', a2: '0', reset: 'vcc', vdd: 'vcc', vss: '0', scl: 'scl', sda: 'sda', intb: 'int', gpb0: 'in', gpa0: 'a0', gpa1: 'a1', gpb3: '0' },
      ],
      R1: r('a0', '0', 1e3),
      R2: r('a1', 'vcc', 1e3),
      R3: r('int', '0', 100e3),
    }).tran(12e-3);
    expect(problems(run)).toEqual([]);
    // Boştaki GPB girişleri 100 kΩ ile yukarı çekilir; GPB1 ters okunur, GPB3 toprakta.
    expect(serialOf(run)).toEqual(['FF', 'A5', 'A5', 'F5', '1', '0', '1', 'F4', '1']);
    expect(run.at('v(a0)', 11e-3)).toBeCloseTo((5 * 1000) / 1040, 1);
    expect(run.at('v(a1)', 11e-3)).toBeLessThan(0.3);
  });

  it('MCP23008: karşılaştırma kesmesi, açık kollektör INT ve RESET ucu', () => {
    const run = bench({
      V1: dc('vcc', 5),
      ...pullUps(),
      RI: r('int', 'vcc', 10e3),
      U1: uno(
        `${WIRE}
        void setup() {
          Serial.begin(115200); Wire.begin(); pinMode(2, INPUT); pinMode(8, OUTPUT); digitalWrite(8, HIGH);
          put(0x20, 0x05, 0x04);                          // INT açık kollektör
          put(0x20, 0x06, 0x01); put(0x20, 0x03, 0x00); put(0x20, 0x04, 0x01); put(0x20, 0x02, 0x01);   // GP0 ≠ DEFVAL
          Serial.println(digitalRead(2)); get(0x20, 0x09); delayMicroseconds(5); Serial.println(digitalRead(2));   // koşul sürüyor
          digitalWrite(8, LOW); delayMicroseconds(5); digitalWrite(8, HIGH);
          Serial.println(digitalRead(2)); Serial.println(get(0x20, 0x02), HEX);
        }
        void loop() {}`,
        { ...I2C, D2: 'int', D8: 'rst' },
      ),
      U2: ['mcp23008', { ...LOW3, reset: 'rst', int: 'int', vss: '0', vdd: 'vcc', scl: 'scl', sda: 'sda' }],
    }).tran(8e-3);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run)).toEqual(['0', '0', '1', '0']);
  });

  it('MCP23S17: işlem kodu adresi, HAEN ve BANK kipi', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(
        `#include <SPI.h>
        void put(byte op, byte reg, byte value) { digitalWrite(10, LOW); SPI.transfer(op); SPI.transfer(reg); SPI.transfer(value); digitalWrite(10, HIGH); }
        byte get(byte op, byte reg) { digitalWrite(10, LOW); SPI.transfer(op | 1); SPI.transfer(reg); byte value = SPI.transfer(0); digitalWrite(10, HIGH); return value; }
        void setup() {
          Serial.begin(115200); pinMode(10, OUTPUT); digitalWrite(10, HIGH); SPI.begin();
          put(0x40, 0x0A, 0x08);                          // HAEN: iki yonga da alır
          put(0x40, 0x00, 0x0F); put(0x42, 0x00, 0xF0);
          Serial.println(get(0x40, 0x00), HEX); Serial.println(get(0x42, 0x00), HEX);
          put(0x42, 0x0A, 0x88);                          // BANK = 1: OLATA 0x0A
          put(0x42, 0x0A, 0x05); Serial.println(get(0x42, 0x0A), HEX); Serial.println(get(0x40, 0x14), HEX);
        }
        void loop() {}`,
        SPI,
      ),
      U2: ['mcp23s17', { ...LOW3, reset: 'vcc', vdd: 'vcc', vss: '0', cs: 'cs', sck: 'sck', si: 'mosi', so: 'miso' }],
      U3: ['mcp23s17', { ...LOW3, a0: 'vcc', reset: 'vcc', vdd: 'vcc', vss: '0', cs: 'cs', sck: 'sck', si: 'mosi', so: 'miso' }],
    }).tran(5e-3);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run)).toEqual(['F', 'F0', '5', '0']);
  });
});

const PWM = `
${WIRE}
void channel(byte device, byte index, int on, int off) {
  Wire.beginTransmission(device); Wire.write(6 + 4 * index);
  Wire.write(on & 0xFF); Wire.write(on >> 8); Wire.write(off & 0xFF); Wire.write(off >> 8); Wire.endTransmission();
}
void rate(byte device, byte prescale) { put(device, 0x00, 0x30); put(device, 0xFE, prescale); put(device, 0x00, 0x20); delayMicroseconds(500); }
`;
const pcaPins = { a0: '0', a1: '0', a2: '0', a3: '0', a4: '0', a5: '0', vss: '0', vdd: 'vcc', scl: 'scl', sda: 'sda' };

describe('PCA9685', () => {
  it('ön bölücü frekansı ve görev oranlarını üretir, OE çıkışları kapatır', () => {
    const run = bench({
      V1: dc('vcc', 5),
      ...pullUps(),
      U1: uno(
        `${PWM}
        void setup() {
          Wire.begin(); pinMode(4, OUTPUT); digitalWrite(4, LOW); rate(0x40, 3);
          channel(0x40, 0, 0, 1024); channel(0x40, 1, 1024, 3072); channel(0x40, 2, 0x1000, 0); channel(0x40, 3, 0, 0x1000);
          delay(8); digitalWrite(4, HIGH);
        }
        void loop() {}`,
        { ...I2C, D4: 'oe' },
      ),
      U2: ['pca9685', { ...pcaPins, oe: 'oe', led0: 'a', led1: 'b', led2: 'c', led3: 'd' }],
      R1: r('a', '0', 1e3),
      R2: r('b', '0', 1e3),
      R3: r('c', '0', 1e3),
      R4: r('d', '0', 1e3),
    }).tran(14e-3);
    expect(problems(run)).toEqual([]);
    expect(frequency(run, 'a', 2.5, 4e-3)).toBeCloseTo(25e6 / 4096 / 4, -1);
    expect(duty(run, 'a', 2.5, 4e-3)).toBeCloseTo(0.25, 2);
    expect(duty(run, 'b', 2.5, 4e-3)).toBeCloseTo(0.5, 2);
    expect(run.at('v(c)', 7e-3)).toBeGreaterThan(4.8);
    expect(run.at('v(d)', 7e-3)).toBeLessThan(0.1);
    for (const net of ['a', 'b', 'c']) expect(run.at(`v(${net})`, 13e-3)).toBeLessThan(0.1);
    expect(stateOf(run, 'U2')).toMatchObject({ running: true, duty_led0: 0.25, duty_led1: 0.5, duty_led2: 1, duty_led3: 0 });
  });

  it('servo kartı: 50 Hz’de 2 ms darbe servoyu 45°’ye götürür', () => {
    const run = bench({
      V1: dc('vcc', 5),
      V2: dc('vp', 5),
      U1: uno(`${PWM} void setup() { Wire.begin(); rate(0x42, 121); channel(0x42, 5, 0, 409); } void loop() {}`, I2C),
      U2: ['pca9685-module', { gnd: '0', scl: 'scl', sda: 'sda', vcc: 'vcc', vp: 'vp', pwm5: 's' }, { addressJumpers: 2 }],
      M1: ['servo-motor', { vcc: 'vp', gnd: '0', signal: 's' }, { pulseMin: 0.5e-3, pulseMax: 2.5e-3 }],
    }).tran(300e-3);
    expect(problems(run)).toEqual([]);
    // 409 adım · 122 · 40 ns = 2,0 ms → 45°
    expect(Number(stateOf(run, 'M1').angleDeg)).toBeCloseTo(45, -1);
  });
});
