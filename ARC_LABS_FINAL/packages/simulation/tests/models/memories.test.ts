import { describe, expect, it } from 'vitest';
import { parseContents } from '../../src/models/library/memories.ts';
import { bench } from '../helpers/bench.ts';
import type { BenchPart } from '../helpers/bench.ts';
import { I2C, dc, problems, pullUps, serialOf, stateOf, uno } from '../helpers/parts.ts';

const SPI = { D13: 'sck', D11: 'mosi', D12: 'miso', D10: 'cs' };

const WIRE = `
#include <Wire.h>
void put(byte device, int address, bool wide, const byte* data, int count) {
  Wire.beginTransmission(device);
  if (wide) Wire.write(address >> 8);
  Wire.write(address & 0xFF);
  Wire.write(data, count);
  Wire.endTransmission();
}
void dump(byte device, int address, bool wide, int count) {
  Wire.beginTransmission(device);
  if (wide) Wire.write(address >> 8);
  Wire.write(address & 0xFF);
  Wire.endTransmission();
  Wire.requestFrom(device, (byte)count);
  while (Wire.available()) { Serial.print(Wire.read(), HEX); Serial.print(' '); }
  Serial.println();
}
int polls(byte device) {
  int count = 0;
  do { count++; Wire.beginTransmission(device); } while (Wire.endTransmission() != 0 && count < 1000);
  return count;
}
`;

const i2cPart = (model: string, nets: Record<string, string> = {}, params = {}): BenchPart => [
  model,
  { a0: '0', a1: '0', a2: '0', vss: '0', wp: '0', sda: 'sda', scl: 'scl', vcc: 'vcc', ...nets },
  params,
];

describe('I²C EEPROM', () => {
  it('24C02: sayfa içinde başa sarar, yazarken adresi onaylamaz, içerik geri okunur', () => {
    const run = bench({
      V1: dc('vcc', 5),
      ...pullUps(),
      U1: uno(
        `${WIRE}
        void setup() {
          Serial.begin(115200);
          Wire.begin();
          dump(0x50, 4, false, 2);
          byte data[] = {1, 2, 3, 4};
          put(0x50, 6, false, data, 4);          // 6, 7, sonra sayfa başı 0, 1
          Serial.println(polls(0x50) > 5 ? "mesgul" : "hazir");
          dump(0x50, 0, false, 8);
          dump(0x50, 255, false, 2);             // son adresten başa döner
        }
        void loop() {}`,
        I2C,
      ),
      U2: i2cPart('eeprom-24c02', {}, { contents: '10 11 12 13 14 15 16 17' }),
    }).tran(20e-3);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run)).toEqual(['14 15 ', 'mesgul', '3 4 12 13 14 15 1 2 ', 'FF 3 ']);
    expect(stateOf(run, 'U2')).toMatchObject({ writes: 1, busy: false });
  });

  it('24LC256: iki baytlık adres, WP uçlu koruma ve A0–A2 adresi', () => {
    const run = bench({
      V1: dc('vcc', 5),
      ...pullUps(),
      U1: uno(
        `${WIRE}
        void setup() {
          Serial.begin(115200);
          Wire.begin();
          byte data[] = {0xCA, 0xFE};
          put(0x53, 0x1234, true, data, 2);
          delay(6);
          dump(0x53, 0x1234, true, 3);
          put(0x54, 0x0010, true, data, 2);      // WP yüksek: yazılmaz
          Serial.println(polls(0x54));
          dump(0x54, 0x0010, true, 2);
          Wire.beginTransmission(0x50);
          Serial.println(Wire.endTransmission());
        }
        void loop() {}`,
        I2C,
      ),
      U2: i2cPart('eeprom-24lc256', { a0: 'vcc', a1: 'vcc' }),
      U3: i2cPart('at24c32', { a2: 'vcc', wp: 'vcc' }),
    }).tran(20e-3);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run)).toEqual(['CA FE FF ', '1', 'FF FF ', '2']);
  });
});

const SPI_CODE = `
#include <SPI.h>
void begin(int pin = 10) { digitalWrite(pin, LOW); }
void end(int pin = 10) { digitalWrite(pin, HIGH); }
void command(byte code) { begin(); SPI.transfer(code); end(); }
byte status() { begin(); SPI.transfer(0x05); byte value = SPI.transfer(0); end(); return value; }
void hex(byte value) { if (value < 16) Serial.print('0'); Serial.print(value, HEX); Serial.print(' '); }
void address(long value, int count) { for (int i = count - 1; i >= 0; i--) SPI.transfer(value >> (8 * i)); }
void show(byte code, long from, int bytes, int count) {
  begin(); SPI.transfer(code); address(from, bytes);
  for (int i = 0; i < count; i++) hex(SPI.transfer(0));
  end(); Serial.println();
}
void setupSpi() { Serial.begin(115200); pinMode(10, OUTPUT); end(); SPI.begin(); }
`;

describe('SPI bellekler', () => {
  it('25LC256: yazma izni, sayfa sınırı, meşgul biti ve blok koruması', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(
        `${SPI_CODE}
        void save(long at, byte a, byte b) { begin(); SPI.transfer(0x02); address(at, 2); SPI.transfer(a); SPI.transfer(b); end(); }
        void setup() {
          setupSpi();
          save(0x0040, 9, 9);                    // WREN yok: yazılmaz
          hex(status()); command(0x06); hex(status());
          save(0x007F, 0xAB, 0xCD);              // ikinci bayt 0x0040'a sarar
          hex(status()); delay(6); hex(status()); Serial.println();
          show(0x03, 0x007F, 2, 2); show(0x03, 0x0040, 2, 2);
          command(0x06); begin(); SPI.transfer(0x01); SPI.transfer(0x04); end(); delay(6);  // üst çeyrek korumalı
          command(0x06); save(0x6000, 1, 2); hex(status()); show(0x03, 0x6000, 2, 1);
        }
        void loop() {}`,
        SPI,
      ),
      U2: ['eeprom-25lc256', { cs: 'cs', so: 'miso', wp: 'vcc', vss: '0', si: 'mosi', sck: 'sck', hold: 'vcc', vcc: 'vcc' }],
    }).tran(25e-3);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run)).toEqual(['00 02 03 00 ', 'AB FF ', 'CD FF ', '06 FF ']);
  });

  it('23LC1024: ardışık, sayfa ve bayt kipleri', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(
        `${SPI_CODE}
        void mode(byte value) { begin(); SPI.transfer(0x01); SPI.transfer(value); end(); }
        void setup() {
          setupSpi();
          begin(); SPI.transfer(0x05); hex(SPI.transfer(0)); end();
          begin(); SPI.transfer(0x02); address(0x1FFFF, 3); SPI.transfer(0x11); SPI.transfer(0x22); SPI.transfer(0x33); end();
          show(0x03, 0x1FFFF, 3, 3);
          mode(0x80); show(0x03, 0x1FFFF, 3, 1); mode(0x00); show(0x03, 0x00001, 3, 3);
        }
        void loop() {}`,
        SPI,
      ),
      U2: ['sram-23lc1024', { cs: 'cs', so: 'miso', vss: '0', si: 'mosi', sck: 'sck', hold: 'vcc', vcc: 'vcc' }],
    }).tran(8e-3);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run)).toEqual(['40 11 22 33 ', '11 ', '33 33 33 ']);
  });

  it.each([
    ['flash-w25q16', '15', '14'],
    ['flash-w25q64', '17', '16'],
  ])('%s: kimlik, yalnızca 0 yapabilen yazma, kesim silme ve meşgul biti', (model, capacity, device) => {
    const run = bench({
      V1: dc('v33', 3.3),
      U1: uno(
        `${SPI_CODE}
        void save(long at, byte a, byte b) { command(0x06); begin(); SPI.transfer(0x02); address(at, 3); SPI.transfer(a); SPI.transfer(b); end(); }
        void setup() {
          setupSpi();
          begin(); SPI.transfer(0x9F); for (int i = 0; i < 3; i++) hex(SPI.transfer(0)); end(); Serial.println();
          show(0x90, 0, 3, 2);
          save(0x0010FF, 0xF0, 0x3C); hex(status()); delay(1); hex(status()); Serial.println();
          show(0x03, 0x0010FF, 3, 2); show(0x0B, 0x0010FEL << 8, 4, 2); show(0x03, 0x001000, 3, 1);
          save(0x0010FF, 0x3F, 0xFF); delay(1); show(0x03, 0x0010FF, 3, 1);
          command(0x06); begin(); SPI.transfer(0x20); address(0x001000, 3); end(); hex(status()); delay(6); hex(status()); show(0x03, 0x0010FF, 3, 1);
          command(0xB9); show(0x9F, 0, 0, 1); command(0xAB); show(0x9F, 0, 0, 1);
        }
        void loop() {}`,
        SPI,
      ),
      U2: [model, { cs: 'cs', do: 'miso', wp: 'v33', vss: '0', di: 'mosi', clk: 'sck', hold: 'v33', vcc: 'v33' }, { eraseTime: 5e-3 }],
    }).tran(20e-3);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run)).toEqual([
      `EF 40 ${capacity} `,
      `EF ${device} `,
      '03 00 ',
      'F0 FF ',
      'FF F0 ',
      '3C ',
      '30 ',
      '03 00 FF ',
      'FF ',
      'EF ',
    ]);
  });

  it('93LC46B: EWEN kilidi, yazma, ardışık okuma ve hazır bilgisi', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(
        `const int CS = 10, CLK = 13, DI = 11, DO = 12;
        void bits(unsigned value, int count) {
          for (int i = count - 1; i >= 0; i--) { digitalWrite(DI, (value >> i) & 1); digitalWrite(CLK, HIGH); digitalWrite(CLK, LOW); }
        }
        unsigned in(int count) {
          unsigned value = 0;
          for (int i = 0; i < count; i++) { digitalWrite(CLK, HIGH); value = (value << 1) | digitalRead(DO); digitalWrite(CLK, LOW); }
          return value;
        }
        void op(unsigned code) { digitalWrite(CS, HIGH); bits(code, 9); }
        void done() { digitalWrite(CS, LOW); delayMicroseconds(1); }
        long wait() { digitalWrite(CS, HIGH); unsigned long start = micros(); while (!digitalRead(DO)) {} done(); return micros() - start; }
        void setup() {
          Serial.begin(115200);
          pinMode(CS, OUTPUT); pinMode(CLK, OUTPUT); pinMode(DI, OUTPUT);
          op(0x145); bits(0x1234, 16); done();             // kilitliyken yazma
          op(0x130); done();                               // EWEN
          op(0x146); bits(0xBEEF, 16); done();
          long time = wait();
          Serial.println(time > 1500 && time < 2100);
          op(0x185); Serial.println(in(16), HEX); Serial.println(in(16), HEX); done();
          op(0x1C6); done(); wait();                       // ERASE
          op(0x186); Serial.println(in(16), HEX); done();
        }
        void loop() {}`,
        SPI,
      ),
      U2: ['eeprom-93lc46b', { cs: 'cs', clk: 'sck', di: 'mosi', do: 'miso', vss: '0', vcc: 'vcc' }],
    }).tran(12e-3);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run)).toEqual(['1', 'FFFF', 'BEEF', 'FFFF']);
    expect(stateOf(run, 'U2')).toMatchObject({ writes: 2, writeEnabled: true });
  });
});

/** Paralel belleği süren Mega: adres 22–37, veri 38–45, CE 46, OE 47, WE 48. */
const PARALLEL = `
const int CE = 46, OE = 47, WE = 48;
void address(unsigned value) { for (int i = 0; i < 16; i++) digitalWrite(22 + i, (value >> i) & 1); }
byte get(unsigned at) {
  address(at); digitalWrite(OE, LOW); delayMicroseconds(1);
  byte value = 0;
  for (int i = 0; i < 8; i++) value |= digitalRead(38 + i) << i;
  digitalWrite(OE, HIGH);
  return value;
}
void set(unsigned at, byte value) {
  address(at);
  for (int i = 0; i < 8; i++) { pinMode(38 + i, OUTPUT); digitalWrite(38 + i, (value >> i) & 1); }
  digitalWrite(WE, LOW); delayMicroseconds(1); digitalWrite(WE, HIGH);
  for (int i = 0; i < 8; i++) pinMode(38 + i, INPUT);
}
void data(byte mode) { for (int i = 0; i < 8; i++) pinMode(38 + i, mode); }
/* Sayfa yazma: bayt arası 150 µs altında kalsın diye adres doğrudan PORTA (22–29) ve PORTC (37–30) ile verilir. */
byte flip(byte value) { byte out = 0; for (int i = 0; i < 8; i++) if ((value >> i) & 1) out |= 0x80 >> i; return out; }
void load(unsigned at, byte value) {
  PORTA = at & 0xFF; PORTC = flip(at >> 8);
  for (int i = 0; i < 8; i++) digitalWrite(38 + i, (value >> i) & 1);
  digitalWrite(WE, LOW); digitalWrite(WE, HIGH);
}
void page(unsigned at) { address(at); data(OUTPUT); }
void begin() {
  Serial.begin(115200);
  for (int i = 22; i < 38; i++) pinMode(i, OUTPUT);
  digitalWrite(OE, HIGH); digitalWrite(WE, HIGH);
  pinMode(CE, OUTPUT); pinMode(OE, OUTPUT); pinMode(WE, OUTPUT);
}
`;

const bus = (from: number, count: number, name: string): Record<string, string> =>
  Object.fromEntries(Array.from({ length: count }, (_, index) => [`d${from + index}`, `${name}${index}`]));
const lines = (count: number, name: string): Record<string, string> =>
  Object.fromEntries(Array.from({ length: count }, (_, index) => [`${name}${index}`, `${name}${index}`]));

function parallel(model: string, addressBits: number, body: string, nets: Record<string, string>, params = {}) {
  return bench({
    V1: dc('vcc', 5),
    U1: ['arduino-mega-2560', { gnd: '0', d46: 'ce', d47: 'oe', d48: 'we', ...bus(22, addressBits, 'a'), ...bus(38, 8, 'd') }, { sketch: `${PARALLEL}\nvoid setup() { begin(); ${body} }\nvoid loop() {}` }],
    U2: [model, { gnd: '0', vcc: 'vcc', oe: 'oe', ...lines(addressBits, 'a'), ...lines(8, 'd'), ...nets }, params],
  });
}

describe('paralel bellekler', () => {
  it.each([
    ['sram-6116', 11, { ce: 'ce', we: 'we' }],
    ['sram-6264', 13, { ce1: 'ce', ce2: 'vcc', we: 'we' }],
    ['sram-62256', 15, { ce: 'ce', we: 'we' }],
  ] as const)('%s: adres hatlarının her biri ayrı bir hücre seçer', (model, bits, nets) => {
    const run = parallel(
      model,
      bits,
      `set(0, 0x5A); for (int i = 0; i < ${bits}; i++) set(1U << i, i + 1);
       bool same = get(0) == 0x5A; for (int i = 0; i < ${bits}; i++) same = same && get(1U << i) == i + 1;
       Serial.println(same);
       digitalWrite(CE, HIGH); set(0, 0x11); digitalWrite(CE, LOW); Serial.println(get(0), HEX);`,
      nets,
    ).tran(15e-3);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run)).toEqual(['1', '5A']);
  });

  it.each([
    ['eeprom-28c64', 13],
    ['eeprom-28c256', 15],
  ] as const)('%s: yazma sırasında I/O7 terslenir, süre sonunda içerik okunur', (model, bits) => {
    const run = parallel(
      model,
      bits,
      `page(0x155); load(0x155, 0x42); load(0x156, 0x43); data(INPUT);
       byte first = get(0x156); byte second = get(0x156);
       Serial.println(((first ^ second) & 0x40) != 0); Serial.println((first & 0x80) != 0);
       while (get(0x156) != 0x43) {}
       Serial.println(get(0x155), HEX); Serial.println(millis() >= 4);
       page(0x5555); load(0x5555, 0xAA); load(0x2AAA, 0x55); load(0x5555, 0xA0); data(INPUT); delay(12);
       set(0x155, 0x99); delay(12); Serial.println(get(0x155), HEX);`,
      { ce: 'ce', we: 'we' },
    ).tran(40e-3);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run)).toEqual(['1', '1', '42', '1', '42']);
    expect(stateOf(run, 'U2')).toMatchObject({ writes: 2, protected: true, busy: false });
  });

  it.each([
    ['eprom-27c64', 13, { pgm: 'vcc' }],
    ['eprom-27c256', 15, {}],
    ['eprom-27c512', 16, {}],
  ] as const)('%s: verilen içerik okunur, silinmiş baytlar FF olur', (model, bits, nets) => {
    const run = parallel(
      model,
      bits,
      'for (int i = 0; i < 5; i++) { Serial.print(get(i), HEX); Serial.print(\' \'); } Serial.println();',
      { ce: 'ce', ...nets },
      { contents: '3E 01, 0xD3 7f' },
    ).tran(4e-3);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run)).toEqual(['3E 1 D3 7F FF ']);
  });
});

describe('başlangıç içeriği', () => {
  it('Intel HEX ve düz onaltılık metin okunur, geçersiz metin reddedilir', () => {
    expect([...parseContents(':0300000002000AF1\n:00000001FF', 16)!.slice(0, 4)]).toEqual([2, 0, 10, 255]);
    expect([...parseContents('0x12 34,56', 16)!]).toEqual([0x12, 0x34, 0x56]);
    expect([...parseContents('cafe', 16)!]).toEqual([0xca, 0xfe]);
    expect(parseContents('zz', 16)).toBeNull();
    expect(parseContents('00 11 22', 2)).toBeNull();
  });
});
