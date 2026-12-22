/**
 * Radyo, kart okuyucu, bellek kartı, ses ve sinyal üreteci modülleri. Çipler Uno programından, veri
 * sayfalarındaki yazmaç sırasıyla sürülür.
 */
import { describe, expect, it } from 'vitest';
import { bench } from '../helpers/bench.ts';
import { c, dc, problems, r, serialOf, stateOf, uno } from '../helpers/parts.ts';

const SPI_LINES = { D13: 'sck', D11: 'mosi', D12: 'miso', D10: 'cs' };
const other = (nets: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(nets).map(([pin, net]) => [pin, `${net}2`]));

describe('LoRa radyosu (rfm95w)', () => {
  const DRIVER = `
#include <SPI.h>
void put(byte reg, byte value) { digitalWrite(10, LOW); SPI.transfer(reg | 0x80); SPI.transfer(value); digitalWrite(10, HIGH); }
byte get(byte reg) { digitalWrite(10, LOW); SPI.transfer(reg); byte value = SPI.transfer(0); digitalWrite(10, HIGH); return value; }
void start(byte spreading) {
  Serial.begin(115200); pinMode(10, OUTPUT); digitalWrite(10, HIGH); SPI.begin();
  put(0x01, 0x80); put(0x01, 0x81); put(0x06, 0xD9); put(0x07, 0x06); put(0x08, 0x66);
  put(0x1E, spreading << 4 | 4); put(0x0E, 0); put(0x0F, 0);
}`;
  const pair = (spreading: number) => bench({
    V1: dc('vcc', 3.3),
    U1: uno(`${DRIVER}
void setup() {
  start(7); delay(20);
  put(0x0D, 0); put(0x00, 'O'); put(0x00, 'K'); put(0x22, 2); put(0x40, 0x40);
  put(0x01, 0x83);
  while (digitalRead(2) == LOW) {}
  Serial.println(get(0x12), HEX); Serial.println(get(0x42), HEX);
}
void loop() {}`, { ...SPI_LINES, D2: 'bitti' }),
    U2: ['rfm95w', { vcc: 'vcc', gnd: '0', sck: 'sck', mosi: 'mosi', miso: 'miso', nss: 'cs', dio0: 'bitti' }, {}],
    U3: uno(`${DRIVER}
void setup() { start(${spreading}); put(0x01, 0x85); }
void loop() {
  if (get(0x12) & 0x40) {
    put(0x12, 0xFF); byte count = get(0x13); put(0x0D, get(0x10));
    for (byte i = 0; i < count; i++) Serial.write(get(0x00));
    Serial.println(); Serial.println(get(0x1A) - 157);
  }
}`, other(SPI_LINES)),
    U4: ['rfm95w', { vcc: 'vcc', gnd: '0', sck: 'sck2', mosi: 'mosi2', miso: 'miso2', nss: 'cs2' }, { linkRssi: -72 }],
  }).tran(0.09);

  it('paketi gönderir, aynı ayardaki alıcı FIFO’dan okur', () => {
    const run = pair(7);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run, 'U1')).toEqual(['8', '12']);
    expect(serialOf(run, 'U3')).toEqual(['OK', '-72']);
    expect(stateOf(run, 'U2')).toMatchObject({ packetsSent: 1, mode: 'standby' });
    expect(stateOf(run, 'U4')).toMatchObject({ packetsReceived: 1, mode: 'rx' });
  });

  it('yayılma katsayısı farklı alıcı paketi duymaz', () => {
    expect(serialOf(pair(9), 'U3')).toEqual([]);
  });
});

describe('433 MHz verici ve alıcı (rf-transmitter-433, rf-receiver-433)', () => {
  it('verici ucundaki darbeyi alıcı çıkışında yineler', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno('void setup() { pinMode(12, OUTPUT); }\nvoid loop() { digitalWrite(12, HIGH); delayMicroseconds(400); digitalWrite(12, LOW); delayMicroseconds(1200); }', { D12: 'veri' }),
      U2: ['rf-transmitter-433', { vcc: 'vcc', gnd: '0', data: 'veri' }, {}],
      U3: ['rf-receiver-433', { vcc: 'vcc', gnd: '0', data: 'alinan' }, {}],
      U4: uno('void setup() { Serial.begin(115200); }\nvoid loop() { Serial.println(pulseIn(3, HIGH, 5000)); }', { D3: 'alinan' }),
    }).tran(0.012);
    expect(problems(run)).toEqual([]);
    const widths = serialOf(run, 'U4').map(Number);
    expect(widths.length).toBeGreaterThan(2);
    for (const width of widths) expect(Math.abs(width - 400)).toBeLessThan(25);
  });
});

describe('RFID okuyucu (rc522)', () => {
  const DRIVER = `
#include <SPI.h>
void put(byte reg, byte value) { digitalWrite(10, LOW); SPI.transfer(reg << 1); SPI.transfer(value); digitalWrite(10, HIGH); }
byte get(byte reg) { digitalWrite(10, LOW); SPI.transfer(0x80 | (reg << 1)); byte value = SPI.transfer(0); digitalWrite(10, HIGH); return value; }
int talk(byte *data, byte count, byte lastBits) {
  put(0x01, 0); put(0x04, 0x7F); put(0x0A, 0x80);
  for (byte i = 0; i < count; i++) put(0x09, data[i]);
  put(0x0D, lastBits); put(0x01, 0x0C); put(0x0D, 0x80 | lastBits);
  for (int i = 0; i < 60; i++) {
    byte irq = get(0x04);
    if (irq & 0x30) return get(0x0A);
    if (irq & 0x01) return -1;
    delay(1);
  }
  return -2;
}
void setup() {
  Serial.begin(115200); pinMode(10, OUTPUT); digitalWrite(10, HIGH); SPI.begin();
  put(0x01, 0x0F); delay(1);
  put(0x2A, 0x80); put(0x2B, 0xA9); put(0x2C, 0x03); put(0x2D, 0xE8); put(0x15, 0x40); put(0x11, 0x3D); put(0x14, 0x83);
  Serial.println(get(0x37), HEX);
  byte wake[1] = { 0x26 };
  Serial.println(talk(wake, 1, 7));
  byte select[2] = { 0x93, 0x20 };
  int count = talk(select, 2, 0);
  Serial.println(count);
  for (int i = 0; i < count; i++) { Serial.print(get(0x09), HEX); Serial.print(' '); }
  Serial.println();
}
void loop() {}`;
  const reader = (cardPresent: boolean) => bench({
    V1: dc('vcc', 3.3),
    U1: uno(DRIVER, { ...SPI_LINES, D9: 'rst' }),
    U2: ['rc522', { vcc: 'vcc', gnd: '0', sck: 'sck', mosi: 'mosi', miso: 'miso', nss: 'cs', rst: 'vcc' }, { cardPresent, cardNumber: 1 }],
  }).tran(0.12);

  it('kartın yanıtını ve çakışma önleme numarasını okur', () => {
    const run = reader(true);
    expect(problems(run)).toEqual([]);
    const [version, answer, count, number = ''] = serialOf(run);
    expect([version, answer, count]).toEqual(['92', '2', '5']);
    const bytes = number.trim().split(' ').map((part) => Number.parseInt(part, 16));
    // Son bayt öteki dördünün XOR'udur (ISO/IEC 14443-3).
    expect(bytes.slice(0, 4).reduce((sum, byte) => sum ^ byte, 0)).toBe(bytes[4]);
  });

  it('kart yokken zaman aşımı verir', () => {
    expect(serialOf(reader(false)).slice(0, 2)).toEqual(['92', '-1']);
  });
});

describe('microSD modülü (microsd-module)', () => {
  it('SPI kipinde açılır, blok yazıp geri okur', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(`
#include <SPI.h>
byte command(byte index, unsigned long argument, byte crc) {
  SPI.transfer(0xFF); SPI.transfer(0x40 | index);
  for (int shift = 24; shift >= 0; shift -= 8) SPI.transfer(argument >> shift);
  SPI.transfer(crc);
  byte answer = 0xFF;
  for (int i = 0; i < 10 && (answer & 0x80); i++) answer = SPI.transfer(0xFF);
  return answer;
}
void setup() {
  Serial.begin(115200); pinMode(10, OUTPUT); digitalWrite(10, HIGH); SPI.begin();
  for (int i = 0; i < 10; i++) SPI.transfer(0xFF);
  digitalWrite(10, LOW);
  Serial.println(command(0, 0, 0x95));
  Serial.println(command(8, 0x1AA, 0x87));
  for (int i = 0; i < 4; i++) { Serial.print(SPI.transfer(0xFF), HEX); Serial.print(' '); }
  Serial.println();
  byte ready = 1;
  for (int i = 0; i < 2000 && ready; i++) { command(55, 0, 1); ready = command(41, 0x40000000, 1); }
  Serial.println(ready);
  Serial.println(command(24, 7, 1));
  SPI.transfer(0xFE);
  for (int i = 0; i < 512; i++) SPI.transfer(i * 3);
  SPI.transfer(0xFF); SPI.transfer(0xFF);
  Serial.println(SPI.transfer(0xFF) & 0x1F);
  while (SPI.transfer(0xFF) != 0xFF) {}
  Serial.println(command(17, 7, 1));
  while (SPI.transfer(0xFF) != 0xFE) {}
  bool same = true;
  for (int i = 0; i < 512; i++) if (SPI.transfer(0xFF) != (byte)(i * 3)) same = false;
  Serial.println(same ? "ayni" : "farkli");
}
void loop() {}`, SPI_LINES),
      U2: ['microsd-module', { vcc: 'vcc', gnd: '0', sck: 'sck', mosi: 'mosi', miso: 'miso', cs: 'cs' }, {}],
    }).tran(0.5);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run)).toEqual(['1', '1', '0 0 1 AA ', '0', '0', '5', '0', 'ayni']);
  });
});

describe('I²S yükselteci (max98357a)', () => {
  it('kare dalga örneklerini hoparlörde simetrik gerilime çevirir', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(`
// D2 = LRC, D3 = BCLK, D4 = DIN: 16 bitlik örnek, iki kanal
void word16(int value, byte select) {
  for (int i = 15; i >= 0; i--) {
    byte bits = select | (bitRead(value, i) ? 0x10 : 0);
    PORTD = bits; PORTD = bits | 0x08;
    if (i == 1) select ^= 0x04;
  }
}
void setup() { DDRD |= 0x1C; }
void loop() {
  static int count = 0;
  int sample = (count++ & 32) ? 12000 : -12000;
  word16(sample, 0); word16(sample, 0x04);
}`, { D2: 'lrc', D3: 'bclk', D4: 'din' }),
      U2: ['max98357a', { vin: 'vcc', gnd: '0', lrc: 'lrc', bclk: 'bclk', din: 'din', sd: 'vcc', spkp: 'h1', spkn: 'h2' }, {}],
      RL: r('h1', 'h2', 8),
    }).tran(0.02);
    expect(problems(run)).toEqual([]);
    const samples = Array.from({ length: 200 }, (_, index) => run.at('v(h1)', 0.01 + index * 5e-5) - run.at('v(h2)', 0.01 + index * 5e-5));
    expect(Math.max(...samples)).toBeGreaterThan(1);
    expect(Math.min(...samples)).toBeCloseTo(-Math.max(...samples), 1);
  });
});

describe('Sinyal üreteci (ad9833)', () => {
  it('25 MHz saatte frekans sözcüğünün sinüsünü verir', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(`
#include <SPI.h>
void word16(unsigned int value) { digitalWrite(10, LOW); SPI.transfer16(value); digitalWrite(10, HIGH); }
void setup() {
  pinMode(10, OUTPUT); digitalWrite(10, HIGH); SPI.begin();
  SPI.beginTransaction(SPISettings(8000000, MSBFIRST, SPI_MODE2));
  unsigned long tuning = (unsigned long)(1000.0 * 268435456.0 / 25e6);
  word16(0x2100); word16(0x4000 | (tuning & 0x3FFF)); word16(0x4000 | (tuning >> 14)); word16(0xC000); word16(0x2000);
}
void loop() {}`, { D13: 'sck', D11: 'mosi', D10: 'cs' }),
      U2: ['ad9833', { vcc: 'vcc', dgnd: '0', agnd: '0', sdata: 'mosi', sclk: 'sck', fsync: 'cs', out: 'cikis' }, {}],
      R1: r('cikis', '0', 1e5),
    }).tran(0.006);
    expect(problems(run)).toEqual([]);
    const samples = Array.from({ length: 401 }, (_, index) => run.at('v(cikis)', 0.002 + index * 1e-5));
    const middle = (Math.max(...samples) + Math.min(...samples)) / 2;
    // Veri sayfası: çıkış 38 mV ile 650 mV arasında, 0,6 V tepe-tepe.
    expect(Math.max(...samples) - Math.min(...samples)).toBeCloseTo(0.6, 1);
    const rising = samples.filter((value, index) => index > 0 && value >= middle && (samples[index - 1] as number) < middle).length;
    expect(rising).toBe(4);
  });
});

describe('Seviye çeviriciler (logic-level-converter, txs0108e)', () => {
  it('BSS138 modülü iki yönde çevirir', () => {
    const nets = { lv: 'v3', hv: 'v5', gnd: '0', lv1: 'a', hv1: 'b' };
    const from = (name: string, volts: number) => bench({ V1: dc('v3', 3.3), V2: dc('v5', 5), VS: dc('surucu', volts), RS: r('surucu', name, 100), U1: ['logic-level-converter', nets, {}] }).dc();
    expect(from('a', 0).v('b')).toBeLessThan(0.4);
    expect(from('a', 3.3).v('b')).toBeCloseTo(5, 1);
    expect(from('b', 0).v('a')).toBeLessThan(0.7);
    expect(from('b', 5).v('a')).toBeCloseTo(3.3, 1);
  });

  it('TXS0108E OE yüksekken bağlar, alçakken ayırır', () => {
    const level = (oe: string, volts: number) => bench({
      V1: dc('v3', 3.3), V2: dc('v5', 5), VS: dc('surucu', volts), RS: r('surucu', 'a', 100),
      U1: ['txs0108e', { vcca: 'v3', vccb: 'v5', gnd: '0', oe, a1: 'a', b1: 'b' }, {}],
      RL: r('b', '0', 1e6), CL: c('b', '0', 1e-11),
    }).dc().v('b');
    expect(level('v3', 0)).toBeLessThan(0.4);
    expect(level('v3', 3.3)).toBeGreaterThan(4.7);
    expect(level('0', 3.3)).toBeLessThan(1);
  });
});
