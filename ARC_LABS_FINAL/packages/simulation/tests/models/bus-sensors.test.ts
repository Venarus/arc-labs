/**
 * I²C/SPI algılayıcılar. Arduino programı ham yazmaçları okur ve yazdırır; test, üretici belgesindeki
 * dönüşüm denklemleriyle fiziksel değeri geri hesaplayıp girilen değerle karşılaştırır.
 */
import { describe, expect, it } from 'vitest';
import { bench, type BenchPart } from '../helpers/bench.ts';
import { dc, problems, r, serialOf, stateOf, uno } from '../helpers/parts.ts';

type Values = Record<string, number | boolean | string>;

const WIRE = `
#include <Wire.h>
void command(byte address, byte value) { Wire.beginTransmission(address); Wire.write(value); Wire.endTransmission(); }
void put(byte address, byte reg, byte value) { Wire.beginTransmission(address); Wire.write(reg); Wire.write(value); Wire.endTransmission(); }
void dump(byte address, int count) {
  Wire.requestFrom(address, (byte)count);
  while (Wire.available()) { Serial.print(Wire.read()); Serial.print(' '); }
  Serial.println();
}
void get(byte address, byte reg, int count) {
  Wire.beginTransmission(address); Wire.write(reg);
  if (Wire.endTransmission(false) != 0) { Serial.println("yok"); return; }
  dump(address, count);
}
`;
const program = (body: string): string => `${WIRE}
void setup() { Serial.begin(115200); Wire.begin(); Wire.setClock(400000);
${body}
}
void loop() {}`;

/** Algılayıcıyı 3,3 V ile besler, Uno'nun I²C hattına bağlar ve programın yazdırdığı bayt satırlarını döndürür. */
function read(model: string, body: string, options: { params?: Values; surroundings?: Record<string, number>; time?: number; pins?: Record<string, string>; supply?: string } = {}): number[][] {
  const parts: Record<string, BenchPart> = {
    V1: dc('vcc', 3.3),
    U1: uno(program(body), { A4: 'sda', A5: 'scl' }),
    RSDA: r('sda', 'vcc', 4700),
    RSCL: r('scl', 'vcc', 4700),
    U2: [model, { [options.supply ?? 'vdd']: 'vcc', gnd: '0', scl: 'scl', sda: 'sda', ...options.pins }, options.params ?? {}],
  };
  const run = bench(parts).tran(options.time ?? 0.05, {}, { environment: { components: { U2: { temperatureC: 25, ...options.surroundings } } } });
  expect(problems(run)).toEqual([]);
  return serialOf(run).map((line) => line.trim().split(' ').map(Number));
}

const u16 = (high: number, low: number): number => (high << 8) | low;
const s16 = (high: number, low: number): number => (u16(high, low) << 16) >> 16;
const row = (rows: number[][], index: number): number[] => rows[index] ?? [];
const at = (bytes: number[], index: number): number => bytes[index] ?? NaN;

describe('sıcaklık algılayıcıları', () => {
  it('ds1621 yarım derece, lm75a sekizde bir derece çözünürlükte okunur', () => {
    const maxim = row(read('ds1621', 'command(0x48, 0xEE); delay(1000); get(0x48, 0xAA, 2);', { surroundings: { temperatureC: 25.5 }, pins: { a0: '0', a1: '0', a2: '0' }, time: 1.1 }), 0);
    expect(maxim).toEqual([25, 0x80]);
    const nxp = row(read('lm75a', 'delay(120); get(0x49, 0, 2);', { surroundings: { temperatureC: -5.125 }, pins: { a0: 'vcc', a1: '0', a2: '0' }, supply: 'vcc', time: 0.15 }), 0);
    expect((s16(at(nxp, 0), at(nxp, 1)) >> 5) * 0.125).toBe(-5.125);
  });

  it('mlx90614 cisim ve ortam sıcaklığını kelvin ölçeğinde verir', () => {
    const rows = read('mlx90614', 'delay(300); get(0x5A, 0x07, 3); get(0x5A, 0x06, 3);', { params: { objectTemperature: 60 }, surroundings: { temperatureC: 22 }, time: 0.35 });
    const celsius = (bytes: number[]): number => u16(at(bytes, 1), at(bytes, 0)) * 0.02 - 273.15;
    expect(celsius(row(rows, 0))).toBeCloseTo(60, 1);
    expect(celsius(row(rows, 1))).toBeCloseTo(22, 1);
  });

  const THERMOCOUPLE = (count: number): string => `
#include <SPI.h>
void setup() {
  Serial.begin(115200); pinMode(10, OUTPUT); digitalWrite(10, HIGH); SPI.begin();
  delay(250);
  digitalWrite(10, LOW);
  for (int i = 0; i < ${count}; i++) { Serial.print(SPI.transfer(0)); Serial.print(' '); }
  digitalWrite(10, HIGH); Serial.println();
}
void loop() {}`;
  const thermocouple = (model: string, count: number, probeTemperature: number, supply: number): number[] => {
    const run = bench({
      V1: dc('vcc', supply),
      U1: uno(THERMOCOUPLE(count), { D13: 'sck', D12: 'so', D10: 'cs' }),
      U2: [model, { gnd: '0', vcc: 'vcc', sck: 'sck', ncs: 'cs', so: 'so' }, { probeTemperature }],
    }).tran(0.3, {}, { environment: { components: { U2: { temperatureC: 25 } } } });
    expect(problems(run)).toEqual([]);
    return (serialOf(run)[0] ?? '').trim().split(' ').map(Number);
  };

  it('max6675 çeyrek derece adımla, max31855 14 bit işaretli değerle okunur', () => {
    const [high, low] = thermocouple('max6675', 2, 321.5, 5) as [number, number];
    expect((u16(high, low) >> 3) * 0.25).toBe(321.5);
    const bytes = thermocouple('max31855', 4, -40.25, 3.3);
    expect((s16(at(bytes, 0), at(bytes, 1)) >> 2) * 0.25).toBe(-40.25);
    expect(at(bytes, 3) & 7).toBe(0); // arıza bitleri boş
    expect((s16(at(bytes, 2), at(bytes, 3)) >> 4) * 0.0625).toBe(25);
  });
});

describe('nem ve basınç algılayıcıları', () => {
  it('aht10 20 bitlik nem ve sıcaklık gönderir', () => {
    const bytes = row(
      read('aht10', 'delay(40); Wire.beginTransmission(0x38); Wire.write(0xAC); Wire.write(0x33); Wire.write(0); Wire.endTransmission(); delay(85); dump(0x38, 6);', {
        params: { humidity: 43 }, surroundings: { temperatureC: 31 }, time: 0.2,
      }), 0);
    const humidity = (at(bytes, 1) << 12) | (at(bytes, 2) << 4) | (at(bytes, 3) >> 4);
    const temperature = ((at(bytes, 3) & 15) << 16) | (at(bytes, 4) << 8) | at(bytes, 5);
    expect((humidity / 2 ** 20) * 100).toBeCloseTo(43, 1);
    expect((temperature / 2 ** 20) * 200 - 50).toBeCloseTo(31, 1);
    expect(at(bytes, 0) & 0x80).toBe(0);
  });

  it('htu21d beklemesiz komutla ölçer; ölçüm bitmeden okunursa yanıt vermez', () => {
    const rows = read('htu21d', 'command(0x40, 0xF3); delay(55); dump(0x40, 3); command(0x40, 0xF5); delay(20); dump(0x40, 3);', {
      params: { humidity: 70 }, surroundings: { temperatureC: 18 }, time: 0.15,
    });
    const value = (bytes: number[]): number => u16(at(bytes, 0), at(bytes, 1) & 0xfc) / 65536;
    expect(-46.85 + 175.72 * value(row(rows, 0))).toBeCloseTo(18, 1);
    expect(-6 + 125 * value(row(rows, 1))).toBeCloseTo(70, 1);
  });

  /** BMP280/BME280 belgesindeki çift duyarlıklı dönüşüm. */
  function compensate280(calibration: number[], data: number[]): { temperature: number; pressure: number; fine: number } {
    const unsigned = (index: number): number => u16(at(calibration, index + 1), at(calibration, index));
    const signed = (index: number): number => s16(at(calibration, index + 1), at(calibration, index));
    const rawPressure = (at(data, 0) << 12) | (at(data, 1) << 4) | (at(data, 2) >> 4);
    const rawTemperature = (at(data, 3) << 12) | (at(data, 4) << 4) | (at(data, 5) >> 4);
    const first = (rawTemperature / 16384 - unsigned(0) / 1024) * signed(2);
    const second = (rawTemperature / 131072 - unsigned(0) / 8192) ** 2 * signed(4);
    const fine = first + second;
    let a = fine / 2 - 64000;
    let b = (a * a * signed(16)) / 32768 + a * signed(14) * 2;
    b = b / 4 + signed(12) * 65536;
    a = ((signed(10) * a * a) / 524288 + signed(8) * a) / 524288;
    a = (1 + a / 32768) * unsigned(6);
    let pressure = ((1048576 - rawPressure - b / 4096) * 6250) / a;
    pressure += ((signed(22) * pressure * pressure) / 2147483648 + (pressure * signed(20)) / 32768 + signed(18)) / 16;
    return { temperature: fine / 5120, pressure, fine };
  }

  it('bmp280 kimliğini, ayar katsayılarını ve ham ölçümü verir', () => {
    const rows = read('bmp280', 'get(0x76, 0xD0, 1); get(0x76, 0x88, 24); put(0x76, 0xF4, 0x57); delay(60); get(0x76, 0xF7, 6);', {
      params: { pressure: 95_500 }, surroundings: { temperatureC: 27.3 }, pins: { sdo: '0', csb: 'vcc' }, time: 0.15,
    });
    expect(row(rows, 0)).toEqual([0x58]);
    const result = compensate280(row(rows, 1), row(rows, 2));
    expect(result.temperature).toBeCloseTo(27.3, 1);
    expect(Math.abs(result.pressure - 95_500)).toBeLessThan(5);
  });

  it('bme280 nemi de verir; SDO üst seviyedeyken adresi 0x77’dir', () => {
    const rows = read('bme280', 'get(0x77, 0xD0, 1); get(0x77, 0x88, 26); get(0x77, 0xE1, 7); put(0x77, 0xF2, 1); put(0x77, 0xF4, 0x27); delay(60); get(0x77, 0xF7, 8);', {
      params: { pressure: 101_325, humidity: 58 }, surroundings: { temperatureC: 21 }, pins: { sdo: 'vcc', csb: 'vcc' }, time: 0.15,
    });
    expect(row(rows, 0)).toEqual([0x60]);
    const low = row(rows, 1);
    const high = row(rows, 2);
    const data = row(rows, 3);
    const { temperature, pressure, fine } = compensate280(low, data);
    expect(temperature).toBeCloseTo(21, 1);
    expect(Math.abs(pressure - 101_325)).toBeLessThan(5);
    const h2 = s16(at(high, 1), at(high, 0));
    const h4 = (((at(high, 3) << 24) >> 24) * 16) | (at(high, 4) & 15);
    const h5 = (((at(high, 5) << 24) >> 24) * 16) | (at(high, 4) >> 4);
    const h6 = (at(high, 6) << 24) >> 24;
    let humidity = fine - 76800;
    humidity =
      (u16(at(data, 6), at(data, 7)) - (h4 * 64 + (h5 / 16384) * humidity)) *
      ((h2 / 65536) * (1 + (h6 / 67108864) * humidity * (1 + (at(high, 2) / 67108864) * humidity)));
    humidity *= 1 - (at(low, 25) * humidity) / 524288;
    expect(humidity).toBeCloseTo(58, 0);
  });

  it('bmp180 iki aşamalı ölçümle sıcaklık ve basıncı verir', () => {
    const rows = read('bmp180', 'get(0x77, 0xD0, 1); get(0x77, 0xAA, 22); put(0x77, 0xF4, 0x2E); delay(6); get(0x77, 0xF6, 2); put(0x77, 0xF4, 0x34); delay(6); get(0x77, 0xF6, 3);', {
      params: { pressure: 98_000 }, surroundings: { temperatureC: 15 }, time: 0.1,
    });
    expect(row(rows, 0)).toEqual([0x55]);
    const words = row(rows, 1);
    const signed = (index: number): number => s16(at(words, index * 2), at(words, index * 2 + 1));
    const unsigned = (index: number): number => u16(at(words, index * 2), at(words, index * 2 + 1));
    const [ac1, ac2, ac3, ac4, ac5, ac6] = [signed(0), signed(1), signed(2), unsigned(3), unsigned(4), unsigned(5)];
    const [b1, b2, mc, md] = [signed(6), signed(7), signed(9), signed(10)];
    const x1 = ((u16(at(row(rows, 2), 0), at(row(rows, 2), 1)) - ac6) * ac5) / 32768;
    const b5 = x1 + (mc * 2048) / (x1 + md);
    expect((b5 + 8) / 160).toBeCloseTo(15, 0);
    const b6 = b5 - 4000;
    const b3 = (ac1 * 4 + (b2 * b6 * b6) / 4096 / 2048 + (ac2 * b6) / 2048 + 2) / 4;
    const b4 = (ac4 * ((ac3 * b6) / 8192 + (b1 * b6 * b6) / 4096 / 65536 + 2) * 0.25 + ac4 * 32768) / 32768;
    const b7 = (u16(at(row(rows, 3), 0), at(row(rows, 3), 1)) - b3) * 50000;
    let pressure = (b7 * 2) / b4;
    pressure += ((pressure / 256) ** 2 * 3038) / 65536 / 16 - (7357 * pressure) / 65536 / 16 + 3791 / 16;
    expect(Math.abs(pressure - 98_000)).toBeLessThan(120);
  });

  it('bme680 kimliği ve zorlamalı ölçümü', () => {
    const rows = read('bme680', 'get(0x76, 0xD0, 1); get(0x76, 0xE9, 2); get(0x76, 0x8A, 3); put(0x76, 0x74, 0x25); delay(250); get(0x76, 0x1D, 8);', {
      params: { humidity: 40 }, surroundings: { temperatureC: 26 }, pins: { sdo: '0', cs: 'vcc' }, time: 0.35,
    });
    expect(row(rows, 0)).toEqual([0x61]);
    const t1 = u16(at(row(rows, 1), 1), at(row(rows, 1), 0));
    const t2 = s16(at(row(rows, 2), 1), at(row(rows, 2), 0));
    const t3 = (at(row(rows, 2), 2) << 24) >> 24;
    const data = row(rows, 3);
    expect(at(data, 0) & 0x80).toBe(0x80);
    const raw = (at(data, 5) << 12) | (at(data, 6) << 4) | (at(data, 7) >> 4);
    const fine = (raw / 16384 - t1 / 1024) * t2 + (raw / 131072 - t1 / 8192) ** 2 * t3 * 16;
    expect(fine / 5120).toBeCloseTo(26, 1);
  });
});

describe('hareket algılayıcıları', () => {
  it('mpu6050 ivme, açısal hız ve sıcaklığı ölçekli verir', () => {
    const rows = read('mpu6050', 'get(0x68, 0x75, 1); put(0x68, 0x6B, 0); delay(5); get(0x68, 0x3B, 14); put(0x68, 0x1C, 0x10); delay(5); get(0x68, 0x3F, 2);', {
      params: { accelerationX: 0.5, accelerationY: -0.25, accelerationZ: 1, rotationX: 100, rotationY: -50, rotationZ: 10 }, surroundings: { temperatureC: 30 }, pins: { ad0: '0' }, supply: 'vcc',
    });
    expect(row(rows, 0)).toEqual([0x68]);
    const word = (index: number): number => s16(at(row(rows, 1), index * 2), at(row(rows, 1), index * 2 + 1));
    expect([word(0), word(1), word(2)].map((raw) => raw / 16384)).toEqual([0.5, -0.25, 1]);
    expect(word(3) / 340 + 36.53).toBeCloseTo(30, 1);
    expect([word(4), word(5), word(6)].map((raw) => Math.round(raw / 131))).toEqual([100, -50, 10]);
    expect(s16(at(row(rows, 2), 0), at(row(rows, 2), 1))).toBe(4096); // ±8 g ölçeğinde 1 g
  });

  it('mpu6050 uykudan uyandırılmadan ölçmez', () => {
    const rows = read('mpu6050', 'get(0x68, 0x6B, 1); get(0x68, 0x3B, 6);', { params: { accelerationZ: 1 }, pins: { ad0: '0' }, supply: 'vcc' });
    expect(row(rows, 0)).toEqual([0x40]);
    expect(row(rows, 1)).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('mpu9250 manyetometresi köprü açıkken 0x0C adresinde görünür', () => {
    const rows = read('mpu9250', 'get(0x68, 0x75, 1); put(0x68, 0x6B, 0); get(0x0C, 0x00, 1); put(0x68, 0x37, 2); get(0x0C, 0x00, 1); put(0x0C, 0x0A, 0x16); delay(15); get(0x0C, 0x02, 8);', {
      params: { magneticX: 30, magneticY: 0, magneticZ: -45 }, pins: { ad0: '0', ncs: 'vcc' }, supply: 'vcc',
    });
    expect(row(rows, 0)).toEqual([0x71]);
    expect(Number.isNaN(at(row(rows, 1), 0))).toBe(true); // köprü kapalıyken yanıt yok
    expect(row(rows, 2)).toEqual([0x48]);
    const data = row(rows, 3);
    expect(at(data, 0) & 1).toBe(1);
    expect(Math.abs(s16(at(data, 2), at(data, 1)) * 0.15)).toBeGreaterThan(10);
    expect(Math.abs(s16(at(data, 6), at(data, 5)) * 0.15)).toBeCloseTo(45, -1);
  });

  it('adxl345 ölçüm kipinde 256 sayım/g verir', () => {
    const rows = read('adxl345', 'get(0x53, 0x00, 1); put(0x53, 0x2D, 8); delay(15); get(0x53, 0x32, 6);', {
      params: { accelerationX: 1, accelerationY: 0, accelerationZ: -0.5 }, pins: { cs: 'vcc', sdo: '0' }, supply: 'vcc',
    });
    expect(row(rows, 0)).toEqual([0xe5]);
    const data = row(rows, 1);
    expect([0, 2, 4].map((index) => s16(at(data, index + 1), at(data, index)))).toEqual([256, 0, -128]);
  });

  it('hmc5883l X, Z, Y sırasıyla 1090 sayım/gauss verir', () => {
    const rows = read('hmc5883l', 'get(0x1E, 10, 3); put(0x1E, 2, 0); delay(80); get(0x1E, 3, 6);', {
      params: { magneticX: 25, magneticY: -40, magneticZ: 10 }, supply: 'vcc', time: 0.15,
    });
    expect(row(rows, 0)).toEqual([72, 52, 51]);
    const data = row(rows, 1);
    // 1 gauss = 100 µT
    expect([0, 2, 4].map((index) => Math.round((s16(at(data, index), at(data, index + 1)) / 1090) * 100))).toEqual([25, 10, -40]);
  });
});

describe('ışık, renk ve mesafe algılayıcıları', () => {
  it('bh1750 lüks başına 1,2 sayım verir', () => {
    const bytes = row(read('bh1750', 'command(0x23, 0x10); delay(185); dump(0x23, 2);', { surroundings: { illuminanceLux: 500 }, pins: { addr: '0' }, supply: 'vcc', time: 0.25 }), 0);
    expect(u16(at(bytes, 0), at(bytes, 1)) / 1.2).toBeCloseTo(500, 0);
  });

  it('tcs34725 renk oranlarını korur', () => {
    const rows = read('tcs34725', 'get(0x29, 0x92, 1); put(0x29, 0x80, 1); delay(3); put(0x29, 0x80, 3); delay(60); get(0x29, 0xB4, 8);', {
      params: { red: 90, green: 45, blue: 10 }, surroundings: { illuminanceLux: 300 }, supply: 'vin', time: 0.15,
    });
    expect(row(rows, 0)).toEqual([0x44]);
    const data = row(rows, 1);
    const [clear, red, green, blue] = [0, 2, 4, 6].map((index) => u16(at(data, index + 1), at(data, index))) as [number, number, number, number];
    expect(clear).toBeGreaterThan(red);
    expect(red / green).toBeCloseTo(2, 1);
    expect(red).toBeGreaterThan(green);
    expect(green).toBeGreaterThan(blue);
  });

  it('vl53l0x tek ölçümü milimetre olarak verir', () => {
    const rows = read('vl53l0x', 'get(0x29, 0xC0, 1); put(0x29, 0x00, 0x01); delay(45); get(0x29, 0x13, 1); get(0x29, 0x1E, 2);', {
      surroundings: { distanceM: 0.345 }, supply: 'vin', time: 0.1,
    });
    expect(row(rows, 0)).toEqual([0xee]);
    expect(at(row(rows, 1), 0) & 7).not.toBe(0);
    expect(Math.abs(u16(at(row(rows, 2), 0), at(row(rows, 2), 1)) - 345)).toBeLessThan(5);
  });

  it('vl53l1x 16 bit yazmaç adresleriyle okunur', () => {
    const wide = `
      Wire.beginTransmission(0x29); Wire.write(0x01); Wire.write(0x0F); Wire.endTransmission(false); dump(0x29, 2);
      Wire.beginTransmission(0x29); Wire.write(0x00); Wire.write(0x87); Wire.write(0x40); Wire.endTransmission(); delay(120);
      Wire.beginTransmission(0x29); Wire.write(0x00); Wire.write(0x96); Wire.endTransmission(false); dump(0x29, 2);`;
    const rows = read('vl53l1x', wide, { surroundings: { distanceM: 1.5 }, supply: 'vin', time: 0.2 });
    expect(row(rows, 0)).toEqual([0xea, 0xcc]);
    expect(Math.abs(u16(at(row(rows, 1), 0), at(row(rows, 1), 1)) - 1500)).toBeLessThan(20);
  });
});

describe('sağlık ve hava kalitesi algılayıcıları', () => {
  it('max30102 FIFO’sundan nabızla değişen örnekler okunur', () => {
    const body = `
      get(0x57, 0xFF, 1);
      put(0x57, 0x08, 0x10); put(0x57, 0x09, 0x03); put(0x57, 0x0A, 0x27); put(0x57, 0x0C, 0x24); put(0x57, 0x0D, 0x24);
      put(0x57, 0x04, 0); put(0x57, 0x05, 0); put(0x57, 0x06, 0);
      for (int i = 0; i < 12; i++) { delay(100); get(0x57, 0x07, 6); }`;
    const rows = read('max30102', body, { params: { heartRate: 72, bloodOxygen: 97, fingerPresent: true }, supply: 'vin', time: 1.4 });
    expect(row(rows, 0)).toEqual([0x15]);
    const infrared = rows.slice(1).map((bytes) => ((at(bytes, 3) & 3) << 16) | (at(bytes, 4) << 8) | at(bytes, 5));
    expect(Math.min(...infrared)).toBeGreaterThan(20_000);
    expect(new Set(infrared).size).toBeGreaterThan(4);
    const away = read('max30102', body, { params: { fingerPresent: false }, supply: 'vin', time: 1.4 });
    expect(((at(row(away, 5), 3) & 3) << 16) | (at(row(away, 5), 4) << 8)).toBeLessThan(5_000);
  });

  it('ccs811 uygulama kipine geçince eCO₂ ve TVOC verir', () => {
    const rows = read('ccs811', 'delay(25); get(0x5A, 0x20, 1); command(0x5A, 0xF4); delay(2); put(0x5A, 0x01, 0x10); delay(1100); get(0x5A, 0x00, 1); get(0x5A, 0x02, 4);', {
      params: { co2: 850, tvoc: 120 }, pins: { wak: '0', add: '0' }, supply: 'vcc', time: 1.3,
    });
    expect(row(rows, 0)).toEqual([0x81]);
    expect(at(row(rows, 1), 0) & 0x98).toBe(0x98);
    const data = row(rows, 2);
    expect([u16(at(data, 0), at(data, 1)), u16(at(data, 2), at(data, 3))]).toEqual([850, 120]);
  });

  it('algılayıcı beslenmezse adresine yanıt gelmez', () => {
    const run = bench({
      V1: dc('vcc', 3.3),
      U1: uno(program('get(0x76, 0xD0, 1);'), { A4: 'sda', A5: 'scl' }),
      RSDA: r('sda', 'vcc', 4700),
      RSCL: r('scl', 'vcc', 4700),
      U2: ['bme280', { gnd: '0', scl: 'scl', sda: 'sda' }, {}],
    }).tran(0.01);
    expect(serialOf(run)).toEqual(['yok']);
    expect(stateOf(run, 'U2').powered).toBe(false);
  });
});
