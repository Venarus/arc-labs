import { describe, expect, it } from 'vitest';
import { bench } from '../helpers/bench.ts';
import { I2C, c, dc, problems, pullUps, r, serialOf, stateOf, uno } from '../helpers/parts.ts';
import { crossings, frequency } from '../helpers/waves.ts';

const WIRE = `
#include <Wire.h>
void put(byte device, byte at, const byte* data, int count) {
  Wire.beginTransmission(device);
  Wire.write(at);
  Wire.write(data, count);
  Wire.endTransmission();
}
void set(byte device, byte at, byte value) { put(device, at, &value, 1); }
void dump(byte device, byte at, int count) {
  Wire.beginTransmission(device);
  Wire.write(at);
  Wire.endTransmission();
  Wire.requestFrom(device, (byte)count);
  while (Wire.available()) { Serial.print(Wire.read(), HEX); Serial.print(' '); }
  Serial.println();
}
`;
const CRYSTAL = { x1: 'xa', x2: 'xb' };
const DS1307 = { ...CRYSTAL, vbat: 'bat', gnd: '0', sda: 'sda', scl: 'scl', sqw: 'sqw', vcc: 'vcc' };
const DS3231 = { vcc: 'vcc', gnd: '0', sda: 'sda', scl: 'scl', sqw: 'sqw' };

describe('DS1307', () => {
  it('fabrikadan durmuş gelir, ayarlanınca yürür ve yıl sonunu geçer; RAM saklanır', () => {
    const run = bench({
      V1: dc('vcc', 5),
      ...pullUps(),
      XA: c('xa', '0', 1e-11),
      XB: c('xb', '0', 1e-11),
      U1: uno(
        `${WIRE}
        void setup() {
          Serial.begin(115200);
          Wire.begin();
          dump(0x68, 0, 1);                                     // CH = 1: saat duruyor
          byte time[] = {0x58, 0x59, 0x23, 0x05, 0x31, 0x12, 0x26, 0x00};
          put(0x68, 0, time, 8);
          set(0x68, 0x3F, 0xA5);
          delay(1000);
          dump(0x68, 0, 7);
          delay(1100);
          dump(0x68, 0, 7);
          dump(0x68, 0x3F, 1);
        }
        void loop() {}`,
        I2C,
      ),
      U2: ['ds1307', { ...DS1307, vbat: '0' }],
    }).tran(2.2);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run)).toEqual(['80 ', '59 59 23 5 31 12 26 ', '0 0 0 6 1 1 27 ', 'A5 ']);
    expect(stateOf(run, 'U2')).toMatchObject({ running: true, time: '2027-01-01 00:00:00' });
  });

  it('12 saatlik kip ve kristalsiz devre: PM biti döner, saat ilerlemez', () => {
    const run = bench({
      V1: dc('vcc', 5),
      ...pullUps(),
      U1: uno(
        `${WIRE}
        void setup() {
          Serial.begin(115200);
          Wire.begin();
          byte time[] = {0x30, 0x15, 0x71, 0x02};             // 11:15:30 PM
          put(0x68, 0, time, 4);
          delay(1200);
          dump(0x68, 0, 4);
        }
        void loop() {}`,
        I2C,
      ),
      U2: ['ds1307', { vbat: '0', gnd: '0', sda: 'sda', scl: 'scl', vcc: 'vcc' }],
    }).tran(1.3);
    expect(serialOf(run)).toEqual(['30 15 71 2 ']);
    expect(stateOf(run, 'U2')).toMatchObject({ running: false, time: '2000-01-01 23:15:30' });
  });

  it('SQW çıkışı 4096 Hz kare dalga üretir', () => {
    const run = bench({
      V1: dc('vcc', 5),
      ...pullUps(),
      XA: c('xa', '0', 1e-11),
      XB: c('xb', '0', 1e-11),
      R1: r('vcc', 'sqw', 10e3),
      U1: uno(
        `${WIRE}
        void setup() { Wire.begin(); set(0x68, 0, 0); set(0x68, 7, 0x11); }
        void loop() {}`,
        I2C,
      ),
      U2: ['ds1307', { ...DS1307, vbat: '0' }],
    }).tran(5e-3);
    expect(problems(run)).toEqual([]);
    expect(frequency(run, 'sqw', 2.5, 2e-3) / 4096).toBeCloseTo(1, 2);
  });
});

describe('yedek pil', () => {
  /** Saat 0,5–1,5 s arasında beslemesiz kalır; Uno kendi beslemesiyle sürer. */
  const outage = (battery: number, params = {}): string[] => {
    const run = bench({
      V1: ['dc-voltage-source', { pos: 'vcc', neg: '0' }, { waveform: 'pulse', low: 5, high: 0, delay: 0.5, width: 1, period: 10, riseTime: 1e-3, fallTime: 1e-3 }],
      VB: dc('bat', battery),
      ...pullUps(),
      XA: c('xa', '0', 1e-11),
      XB: c('xb', '0', 1e-11),
      U1: uno(
        `${WIRE}
        void setup() { Serial.begin(115200); Wire.begin(); delay(2100); dump(0x68, 0, 7); }
        void loop() {}`,
        I2C,
      ),
      U2: ['ds1307', DS1307, { clockSet: true, initialTime: '2026-12-23T23:59:58', ...params }],
    }).tran(2.2);
    return serialOf(run);
  };

  it('pil varken saat kesinti boyunca yürür', () => {
    expect(outage(3)).toEqual(['0 0 0 5 24 12 26 ']);
  });

  it('pil bitmişken ayar yitirilir ve saat durur', () => {
    expect(outage(0.5)).toEqual(['80 0 0 7 1 1 0 ']);
  });
});

describe('DS3231', () => {
  it('OSF kalkıktır, sıcaklık 0,25 °C adımla okunur, INT alarmda alçalır ve bayrak silinince kalkar', () => {
    const run = bench({
      V1: dc('vcc', 5),
      ...pullUps(),
      R1: r('vcc', 'sqw', 10e3),
      U1: uno(
        `${WIRE}
        void setup() {
          Serial.begin(115200);
          Wire.begin();
          pinMode(2, INPUT);
          dump(0x68, 0x0F, 1);                                  // OSF + EN32kHz
          dump(0x68, 0x11, 2);
          byte time[] = {0x00, 0x30, 0x08};
          put(0x68, 0, time, 3);
          byte alarm[] = {0x02, 0x30, 0x08, 0x80};              // her gün 08:30:02
          put(0x68, 7, alarm, 4);
          set(0x68, 0x0E, 0x05);                                // INTCN + A1IE
          set(0x68, 0x0F, 0x00);
          Serial.println(digitalRead(2));
          unsigned long start = millis();
          while (digitalRead(2) == HIGH && millis() - start < 3000) {}
          Serial.println((millis() - start + 50) / 100);
          dump(0x68, 0x0F, 1);
          set(0x68, 0x0F, 0x00);
          delayMicroseconds(50);
          Serial.println(digitalRead(2));
        }
        void loop() {}`,
        { ...I2C, D2: 'sqw' },
      ),
      U2: ['ds3231', DS3231, {}, { temperatureC: 23.5 }],
    }).tran(2.2);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run)).toEqual(['88 ', '17 80 ', '1', '20', '1 ', '1']);
    expect(crossings(run, 'sqw', 2.5).length).toBeGreaterThanOrEqual(2);
  });

  it('ayarlı modül başlangıç anından yürür; aynı hattaki AT24C32 ayrıca okunup yazılır', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(
        `${WIRE}
        void setup() {
          Serial.begin(115200);
          Wire.begin();
          dump(0x68, 0, 7);
          dump(0x68, 0x0F, 1);
          byte data[] = {0x05, 0xAA, 0xBB};                     // adres 0x0105
          put(0x57, 0x01, data, 3);
          delay(10);
          Wire.beginTransmission(0x57); Wire.write(0x01); Wire.write(0x05); Wire.endTransmission();
          Wire.requestFrom(0x57, 2);
          Serial.print(Wire.read(), HEX); Serial.println(Wire.read(), HEX);
        }
        void loop() {}`,
        I2C,
      ),
      U2: ['ds3231-module', { vcc: 'vcc', gnd: '0', sda: 'sda', scl: 'scl' }, { clockSet: true, initialTime: '2026-12-22T10:20:30' }],
    }).tran(20e-3);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run)).toEqual(['30 20 10 3 22 12 26 ', '8 ', 'AABB']);
  });
});

describe('PCF8563', () => {
  it('VL biti ayarla silinir; geri sayaç INT’i çeker; CLKOUT 1024 Hz verir', () => {
    const run = bench({
      V1: dc('vcc', 3.3),
      ...pullUps(),
      XA: c('xa', '0', 1e-11),
      XB: c('xb', '0', 1e-11),
      R1: r('vcc', 'int', 10e3),
      R2: r('vcc', 'clk', 10e3),
      U1: uno(
        `${WIRE}
        void setup() {
          Serial.begin(115200);
          Wire.begin();
          dump(0x51, 2, 1);                                     // VL = 1
          byte time[] = {0x45, 0x59, 0x07, 0x15, 0x01, 0x06, 0x26};
          put(0x51, 2, time, 7);
          dump(0x51, 2, 7);
          set(0x51, 0x0D, 0x81);                                // CLKOUT 1024 Hz
          set(0x51, 0x01, 0x01);                                // TIE
          set(0x51, 0x0F, 41);                                  // 41 / 4096 s = 10 ms
          set(0x51, 0x0E, 0x80);
          delay(20);
          dump(0x51, 1, 1);
          set(0x51, 0x01, 0x01);                                // TF silinir
        }
        void loop() {}`,
        I2C,
      ),
      U2: ['pcf8563', { osci: 'xa', osco: 'xb', int: 'int', gnd: '0', sda: 'sda', scl: 'scl', clkout: 'clk', vdd: 'vcc' }],
    }).tran(30e-3);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run)).toEqual(['80 ', '45 59 7 15 1 6 26 ', '5 ']);
    expect(crossings(run, 'int', 1.65).length).toBeGreaterThanOrEqual(2);
    expect(frequency(run, 'clk', 1.65, 5e-3) / 1024).toBeCloseTo(1, 2);
  });
});

describe('DS1302', () => {
  const THREE_WIRE = `
    const int CE = 5, IO = 6, CK = 7;
    void begin(byte command) { digitalWrite(CK, LOW); digitalWrite(CE, HIGH); pinMode(IO, OUTPUT); shiftOut(IO, CK, LSBFIRST, command); }
    void write(byte command, byte value) { begin(command); shiftOut(IO, CK, LSBFIRST, value); digitalWrite(CE, LOW); }
    byte next() {
      byte value = 0;
      for (int i = 0; i < 8; i++) {
        if (digitalRead(IO)) value |= 1 << i;
        digitalWrite(CK, HIGH);
        digitalWrite(CK, LOW);
      }
      return value;
    }
    byte read(byte command) { begin(command); pinMode(IO, INPUT); byte value = next(); digitalWrite(CE, LOW); return value; }
    void setup() {
      Serial.begin(115200);
      pinMode(CE, OUTPUT); pinMode(CK, OUTPUT);
  `;
  const NETS = { D5: 'ce', D6: 'io', D7: 'ck' };

  it('yazma koruması, saat ve RAM; blok okuma tüm saat yazmaçlarını sırayla verir', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(
        `${THREE_WIRE}
          Serial.println(read(0x81), HEX);                      // CH = 1
          write(0xC0, 0x11);                                    // koruma açıkken RAM yazılmaz
          Serial.println(read(0xC1), HEX);
          write(0x8E, 0x00);
          write(0xC0, 0x5A);
          write(0x82, 0x59); write(0x84, 0x12); write(0x86, 0x28); write(0x88, 0x02); write(0x8A, 0x06); write(0x8C, 0x28);
          write(0x80, 0x57);                                    // CH silinir, saat yürür
          Serial.println(read(0xC1), HEX);
          write(0x02, 0x33);                                    // 7. biti 0 olan komut yok sayılır
          delay(1100);
          begin(0xBF);
          pinMode(IO, INPUT);
          for (int i = 0; i < 8; i++) { Serial.print(next(), HEX); Serial.print(' '); }
          digitalWrite(CE, LOW);
        }
        void loop() {}`,
        NETS,
      ),
      U2: ['ds1302', { vcc2: 'vcc', x1: 'xa', x2: 'xb', gnd: '0', ce: 'ce', io: 'io', sclk: 'ck' }],
      XA: c('xa', '0', 1e-11),
      XB: c('xb', '0', 1e-11),
    }).tran(1.15);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run)).toEqual(['80', '0', '5A', '58 59 12 28 2 6 28 0 ']);
    expect(stateOf(run, 'U2')).toMatchObject({ running: true, writeProtected: false, time: '2028-02-28 12:59:58' });
  });

  it('modül: ayarlı saat pil takılıyken kesintiyi atlatır, pil çıkarılırsa sıfırlanır', () => {
    const after = (batteryInstalled: boolean): string[] =>
      serialOf(
        bench({
          V1: ['dc-voltage-source', { pos: 'vcc', neg: '0' }, { waveform: 'pulse', low: 5, high: 0, delay: 0.2, width: 1, period: 10, riseTime: 1e-3, fallTime: 1e-3 }],
          U1: uno(
            `${THREE_WIRE}
              digitalWrite(CE, LOW); digitalWrite(CK, LOW);
              delay(1500);
              Serial.print(read(0x81), HEX); Serial.print(' '); Serial.print(read(0x83), HEX); Serial.print(' '); Serial.println(read(0x85), HEX);
            }
            void loop() {}`,
            NETS,
          ),
          U2: ['ds1302-module', { vcc: 'vcc', gnd: '0', sclk: 'ck', io: 'io', ce: 'ce' }, { clockSet: true, initialTime: '2026-05-05T05:05:05', batteryInstalled }],
        }).tran(1.55),
      );
    expect(after(true)).toEqual(['6 5 5']);
    expect(after(false)).toEqual(['80 0 0']);
  });
});
