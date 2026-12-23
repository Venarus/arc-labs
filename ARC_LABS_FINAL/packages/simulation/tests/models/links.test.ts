/** Hat sürücüleri: RS-232, RS-485, CAN ve USB - seri dönüştürücüler. */

import { describe, expect, it } from 'vitest';
import { crc15, frameBits, stuffed } from '../../src/digital/protocols/can.ts';
import { bench } from '../helpers/bench.ts';
import type { BenchPart } from '../helpers/bench.ts';
import { c, dc, problems, r, serialOf, stateOf, uno } from '../helpers/parts.ts';
import { recordAccuracy } from '../helpers/harness.ts';

const pump = (rail = 'vcc'): Record<string, BenchPart> => ({
  C1: c('c1p', 'c1n', 1e-6),
  C2: c('c2p', 'c2n', 1e-6),
  C3: c('vsp', rail, 1e-6),
  C4: c('0', 'vsn', 1e-6),
});
const PUMP_PINS = { c1p: 'c1p', c1n: 'c1n', c2p: 'c2p', c2n: 'c2n', vsp: 'vsp', vsn: 'vsn' };

describe('RS-232', () => {
  it.each([
    ['max232', 5, 7.0, 0.6],
    ['max3232', 3.3, 5.3, 0.3],
  ] as const)('%s ters çevirerek hat düzeyi üretir ve geri okur', (model, supply, level, tolerance) => {
    const circuit = (input: number) =>
      bench({
        V1: dc('vcc', supply),
        V2: dc('in', input),
        U1: [model, { ...PUMP_PINS, vcc: 'vcc', gnd: '0', t1in: 'in', t1out: 'line', r1in: 'line', r1out: 'back' }],
        ...pump(),
        R1: r('line', '0', 7.5e3),
        R2: r('back', '0', 1e5),
      }).dc();
    const low = circuit(0);
    const high = circuit(supply);
    // 7,5 kΩ ile alıcının 5 kΩ girişi 3 kΩ yük eder.
    expect(low.v('line')).toBeGreaterThan(level - tolerance);
    expect(low.v('line')).toBeLessThan(level + tolerance);
    expect(high.v('line')).toBeLessThan(-(level - tolerance));
    expect(low.v('back')).toBeLessThan(0.1);
    expect(high.v('back')).toBeGreaterThan(supply - 0.1);
    recordAccuracy('links', `${model} 3 kΩ yükte sürücü çıkışı`, level, low.v('line'), { absolute: tolerance, unit: 'V', source: 'Veri sayfası, tipik' });
  });

  it('pompa kondansatörü yoksa eksi hat düzeyi oluşmaz', () => {
    const circuit = bench({
      V1: dc('vcc', 5),
      U1: ['max232', { vcc: 'vcc', gnd: '0', t1in: 'vcc', t1out: 'line' }],
      R1: r('line', '0', 3e3),
    }).dc();
    expect(Math.abs(circuit.v('line'))).toBeLessThan(0.2);
    expect(circuit.output.snapshot?.components.U1?.quantities['pump.negativeRail']).toBeGreaterThan(-0.1);
  });

  it('iki kart RS-232 hattı üzerinden konuşur', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno('void setup(){ Serial.begin(9600); Serial.print("merhaba\\n"); } void loop(){}', { D1: 'tx' }),
      U2: ['max232', { ...PUMP_PINS, vcc: 'vcc', gnd: '0', t1in: 'tx', t1out: 'line' }],
      ...pump(),
      U3: ['max3232', { c1p: 'd1', c1n: 'd2', c2p: 'd3', c2n: 'd4', vsp: 'd5', vsn: 'd6', vcc: 'vcc', gnd: '0', r2in: 'line', r2out: 'rx' }],
      C5: c('d1', 'd2', 1e-7),
      C6: c('d3', 'd4', 1e-7),
      C7: c('d5', '0', 1e-7),
      C8: c('d6', '0', 1e-7),
      U4: uno('void setup(){ Serial.begin(9600); } void loop(){ if (Serial.available()) { char c = Serial.read(); if (c == 10) Serial.println("aldim"); } }', { D0: 'rx' }),
    }).tran(14e-3);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run, 'U4')).toEqual(['aldim']);
  });
});

describe('RS-485', () => {
  it.each([
    ['max485', 5, 2.5],
    ['sn75176b', 5, 2.5],
    ['max3485', 3.3, 2.3],
    ['sp3485', 3.3, 2.3],
  ] as const)('%s 54 Ω yükü farkla sürer, kapalıyken hattı bırakır', (model, supply, difference) => {
    const circuit = (enable: number, data: number) =>
      bench({
        V1: dc('vcc', supply),
        V2: dc('de', enable),
        V3: dc('di', data),
        U1: [model, { vcc: 'vcc', gnd: '0', ro: 'ro', re: '0', de: 'de', di: 'di', a: 'a', b: 'b' }],
        R1: r('a', 'b', 54),
        R2: r('ro', '0', 100e3),
      }).dc();
    const one = circuit(supply, supply);
    const zero = circuit(supply, 0);
    const idle = circuit(0, supply);
    expect(one.v('a') - one.v('b')).toBeCloseTo(difference, 1);
    expect(zero.v('b') - zero.v('a')).toBeCloseTo(difference, 1);
    expect(one.v('ro')).toBeGreaterThan(supply - 0.1);
    expect(zero.v('ro')).toBeLessThan(0.1);
    expect(Math.abs(idle.v('a') - idle.v('b'))).toBeLessThan(0.05);
    // Açık (sürülmeyen) hat boşta, yani 1 okunur.
    expect(idle.v('ro')).toBeGreaterThan(supply - 0.1);
  });

  it('iki modül aynı hatta sırayla konuşur', () => {
    const module = (n: number): BenchPart => ['max485-module', { vcc: 'vcc', gnd: '0', ro: `rx${n}`, re: `en${n}`, de: `en${n}`, di: `tx${n}`, a: 'a', b: 'b' }];
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(
        `void setup(){ pinMode(2, OUTPUT); digitalWrite(2, HIGH); Serial.begin(38400); Serial.write('A'); Serial.flush(); digitalWrite(2, LOW); }
         void loop(){ if (Serial.available() && Serial.read() == 'B') { digitalWrite(13, HIGH); } }`,
        { D0: 'rx1', D1: 'tx1', D2: 'en1', D13: 'ok' },
      ),
      U2: module(1),
      U3: module(2),
      U4: uno(
        `void setup(){ pinMode(2, OUTPUT); digitalWrite(2, LOW); pinMode(13, OUTPUT); Serial.begin(38400); }
         void loop(){ if (Serial.available() && Serial.read() == 'A') { digitalWrite(2, HIGH); Serial.write('B'); Serial.flush(); digitalWrite(2, LOW); } }`,
        { D0: 'rx2', D1: 'tx2', D2: 'en2' },
      ),
      R1: r('ok', '0', 1e4),
    }).tran(2e-3);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run, 'U4')).toEqual(['B']);
    expect(run.at('v(a)', 1e-4) - run.at('v(b)', 1e-4)).not.toBe(0);
  });

  it('A ve B ters bağlanırsa veri ters okunur', () => {
    const circuit = bench({
      V1: dc('vcc', 5),
      U1: ['max485', { vcc: 'vcc', gnd: '0', re: 'vcc', de: 'vcc', di: 'vcc', a: 'a', b: 'b' }],
      U2: ['max485', { vcc: 'vcc', gnd: '0', ro: 'ro', re: '0', de: '0', di: '0', a: 'b', b: 'a' }],
      R1: r('a', 'b', 120),
      R2: r('ro', '0', 1e5),
    }).dc();
    expect(circuit.v('ro')).toBeLessThan(0.1);
  });
});

describe('CAN alıcı-vericileri', () => {
  it.each([
    ['mcp2551', 5, 'rs', 3.6, 1.4, 2.5],
    ['tja1050', 5, 's', 3.6, 1.4, 2.5],
    ['sn65hvd230', 3.3, 'rs', 2.65, 0.65, 2.3],
  ] as const)('%s baskın ve çekinik düzeyleri', (model, supply, mode, high, low, idle) => {
    const circuit = (data: number, select: number) =>
      bench({
        V1: dc('vcc', supply),
        V2: dc('txd', data),
        V3: dc('mode', select),
        U1: [model, { vcc: 'vcc', gnd: '0', txd: 'txd', rxd: 'rxd', canh: 'h', canl: 'l', [mode]: 'mode' }],
        R1: r('h', 'l', 60),
        R2: r('rxd', '0', 1e5),
      }).dc();
    const dominant = circuit(0, 0);
    const recessive = circuit(supply, 0);
    const silent = circuit(0, supply);
    expect(dominant.v('h')).toBeCloseTo(high, 1);
    expect(dominant.v('l')).toBeCloseTo(low, 1);
    expect(dominant.v('rxd')).toBeLessThan(0.1);
    expect(recessive.v('h')).toBeCloseTo(idle, 1);
    expect(recessive.v('h') - recessive.v('l')).toBeLessThan(0.05);
    expect(recessive.v('rxd')).toBeGreaterThan(supply - 0.1);
    expect(silent.v('h') - silent.v('l')).toBeLessThan(0.05);
  });
});

describe('CAN çerçevesi', () => {
  it('CRC-15 kendi üstüne eklenince sıfırlanır', () => {
    const bits = frameBits({ id: 0x123, extended: false, remote: false, data: [0xaa, 0x55], length: 2 });
    expect(bits).toHaveLength(19 + 16 + 15);
    expect(crc15(bits)).toBe(0);
  });

  it('beş eşit bitten sonra ters bit eklenir', () => {
    expect(stuffed([0, 0, 0, 0, 0, 1])).toEqual([0, 0, 0, 0, 0, 1, 1]);
    // Eklenen bit de yeni dizinin ilk bitidir.
    expect(stuffed([0, 0, 0, 0, 0, 1, 1, 1, 1])).toEqual([0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 0]);
    expect(stuffed([1, 0, 1, 0])).toEqual([1, 0, 1, 0]);
  });
});

/** MCP2515'i yazmaç düzeyinde kullanan kısa yardımcılar; 8 MHz kristalle 500 kbit/s. */
const CAN_SKETCH = `
#include <SPI.h>
void put(byte a, byte v) { digitalWrite(10, LOW); SPI.transfer(0x02); SPI.transfer(a); SPI.transfer(v); digitalWrite(10, HIGH); }
byte get(byte a) { digitalWrite(10, LOW); SPI.transfer(0x03); SPI.transfer(a); byte v = SPI.transfer(0); digitalWrite(10, HIGH); return v; }
void change(byte a, byte m, byte v) { digitalWrite(10, LOW); SPI.transfer(0x05); SPI.transfer(a); SPI.transfer(m); SPI.transfer(v); digitalWrite(10, HIGH); }
void begin(byte cnf1, byte mode) {
  pinMode(10, OUTPUT); digitalWrite(10, HIGH);
  SPI.begin(); SPI.beginTransaction(SPISettings(8000000, MSBFIRST, SPI_MODE0));
  digitalWrite(10, LOW); SPI.transfer(0xC0); digitalWrite(10, HIGH);
  delayMicroseconds(10);
  put(0x2A, cnf1); put(0x29, 0x90); put(0x28, 0x82);
  put(0x60, 0x64); put(0x70, 0x60);
  change(0x0F, 0xE0, mode);
}
void frame(byte base, unsigned long id, bool ext, byte n, const byte *d) {
  if (ext) { put(base + 1, id >> 21); put(base + 2, ((id >> 13) & 0xE0) | 8 | ((id >> 16) & 3)); put(base + 3, id >> 8); put(base + 4, id); }
  else { put(base + 1, id >> 3); put(base + 2, id << 5); }
  put(base + 5, n);
  for (byte k = 0; k < n; k++) put(base + 6 + k, d[k]);
}
void send(byte buffers) { digitalWrite(10, LOW); SPI.transfer(0x80 | buffers); digitalWrite(10, HIGH); }
void show(byte base) {
  unsigned long id = ((unsigned long)get(base + 1) << 3) | (get(base + 2) >> 5);
  if (get(base + 2) & 8) id = (id << 18) | ((unsigned long)(get(base + 2) & 3) << 16) | ((unsigned int)get(base + 3) << 8) | get(base + 4);
  Serial.print(id, HEX); Serial.print(':');
  byte n = get(base + 5) & 15;
  for (byte k = 0; k < n; k++) { Serial.print(get(base + 6 + k)); Serial.print(k + 1 < n ? "," : ""); }
  Serial.println();
}
`;
const receiver = `${CAN_SKETCH}
void setup() { Serial.begin(500000); begin(0, 0); }
void loop() {
  byte flags = get(0x2C);
  if (flags & 1) { show(0x60); change(0x2C, 1, 0); }
  if (flags & 2) { show(0x70); change(0x2C, 2, 0); }
}`;

const board = (sketch: string, n: number): BenchPart => uno(sketch, { D13: `sck${n}`, D11: `si${n}`, D12: `so${n}`, D10: `cs${n}`, D2: `int${n}` });
const module = (n: number): BenchPart => [
  'mcp2515-can-module',
  { vcc: 'vcc', gnd: '0', sck: `sck${n}`, si: `si${n}`, so: `so${n}`, cs: `cs${n}`, int: `int${n}`, canh: 'h', canl: 'l' },
];

describe('MCP2515', () => {
  it('iki kart CAN hattında standart ve genişletilmiş çerçeve alıp verir', () => {
    const sender = `${CAN_SKETCH}
      byte data[] = {1, 2, 200};
      void setup() {
        begin(0, 0);
        frame(0x30, 0x123, false, 3, data);
        frame(0x40, 0x1ABCDEF5, true, 2, data);
        send(1);
        while (get(0x30) & 8);
        send(2);
      }
      void loop() {}`;
    const run = bench({ V1: dc('vcc', 5), U1: board(sender, 1), U2: module(1), U3: module(2), U4: board(receiver, 2) }).tran(3e-3);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run, 'U4')).toEqual(['123:1,2,200', '1ABCDEF5:1,2']);
    expect(stateOf(run, 'U2')).toMatchObject({ mode: 'normal', bitRate: 500000, messagesSent: 2, transmitErrors: 0 });
    expect(stateOf(run, 'U3')).toMatchObject({ messagesReceived: 2, receiveErrors: 0, lastId: '1ABCDEF5' });
  });

  it('aynı anda gönderilen çerçevelerde küçük kimlik hattı kazanır, öbürü tekrar dener', () => {
    const sender = (id: string, value: number): string => `${CAN_SKETCH}
      byte data[] = {${value}};
      void setup() { begin(0, 0); frame(0x30, ${id}, false, 1, data); pinMode(3, INPUT); while (micros() < 900); send(1); }
      void loop() {}`;
    const run = bench({
      V1: dc('vcc', 5),
      U1: board(sender('0x200', 7), 1),
      U2: module(1),
      U3: board(sender('0x100', 9), 3),
      U4: module(3),
      U5: module(2),
      U6: board(receiver, 2),
    }).tran(3e-3);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run, 'U6').toSorted()).toEqual(['100:9', '200:7']);
    expect(stateOf(run, 'U5')).toMatchObject({ messagesReceived: 2, receiveErrors: 0 });
  });

  it('hatta tek başına kalan düğüm onay alamaz ve edilgen hata durumuna geçer', () => {
    const sender = `${CAN_SKETCH}
      byte data[] = {5};
      void setup() { Serial.begin(500000); begin(0, 0); frame(0x30, 0x55, false, 1, data); send(1); delay(3); Serial.println(get(0x1C)); Serial.println(get(0x2D), HEX); Serial.println(get(0x30) & 0x18, HEX); }
      void loop() {}`;
    const run = bench({ V1: dc('vcc', 5), U1: board(sender, 1), U2: module(1) }).tran(4e-3);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run)).toEqual(['128', '15', '18']);
    expect(stateOf(run, 'U2')).toMatchObject({ messagesSent: 0, transmitErrors: 128, busOff: false });
  });

  it('süzgeç ve maske yalnızca istenen kimlikleri alır', () => {
    const sender = `${CAN_SKETCH}
      byte data[] = {4};
      void setup() {
        begin(0, 0);
        frame(0x30, 0x321, false, 1, data); send(1); while (get(0x30) & 8);
        frame(0x30, 0x322, false, 1, data); send(1); while (get(0x30) & 8);
        frame(0x30, 0x329, false, 1, data); send(1);
      }
      void loop() {}`;
    const filtering = receiver.replace(
      'begin(0, 0);',
      `begin(0, 0x80); put(0x60, 0); put(0x70, 0);
       put(0x20, 0xFF); put(0x21, 0xE0); put(0x24, 0xFF); put(0x25, 0xE0);
       put(0x00, 0x329 >> 3); put(0x01, (0x329 << 5) & 0xE0); put(0x04, 0x329 >> 3); put(0x05, (0x329 << 5) & 0xE0);
       put(0x08, 0x322 >> 3); put(0x09, (0x322 << 5) & 0xE0);
       change(0x0F, 0xE0, 0);`,
    );
    const run = bench({ V1: dc('vcc', 5), U1: board(sender.replace('begin(0, 0);', 'begin(0, 0); delayMicroseconds(300);'), 1), U2: module(1), U3: module(2), U4: board(filtering, 2) }).tran(4e-3);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run, 'U4')).toEqual(['322:4', '329:4']);
  });

  it('geri döngü kipinde hat kullanılmadan kendi çerçevesini alır', () => {
    const sketch = `${CAN_SKETCH}
      byte data[] = {42};
      void setup() { Serial.begin(500000); begin(0, 0x40); frame(0x30, 0x7F, false, 1, data); send(1); delayMicroseconds(300); Serial.println(get(0x0E), HEX); show(0x60); }
      void loop() {}`;
    const run = bench({ V1: dc('vcc', 5), U1: board(sketch, 1), U2: module(1) }).tran(3e-3);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run)).toEqual(['40', '7F:42']);
    expect(Math.max(...Array.from(run.wave('v(h)')))).toBeLessThan(2.7);
  });

  it('ayrı yongalarla (MCP2515 + MCP2551) kurulan düğüm modülle konuşur ve kesme verir', () => {
    const sender = `${CAN_SKETCH}
      byte data[] = {17, 18};
      void setup() { begin(0, 0); frame(0x50, 0x2A, false, 2, data); send(4); }
      void loop() {}`;
    const interrupting = `${CAN_SKETCH}
      volatile bool ready = false;
      void onFrame() { ready = true; }
      void setup() { Serial.begin(500000); begin(0, 0); put(0x2B, 1); attachInterrupt(digitalPinToInterrupt(2), onFrame, FALLING); }
      void loop() { if (ready) { ready = false; show(0x60); change(0x2C, 1, 0); Serial.println(digitalRead(2)); } }`;
    const run = bench({
      V1: dc('vcc', 5),
      U1: board(sender, 1),
      U2: ['mcp2515', { vcc: 'vcc', gnd: '0', sck: 'sck1', si: 'si1', so: 'so1', cs: 'cs1', txcan: 'txc', rxcan: 'rxc', reset: 'vcc', osc1: 'x1', osc2: 'x2' }, { crystalFrequency: 8e6 }],
      Y1: ['crystal', { a: 'x1', b: 'x2' }, { frequency: 8e6 }],
      U3: ['mcp2551', { txd: 'txc', rxd: 'rxc', vcc: 'vcc', gnd: '0', canh: 'h', canl: 'l', rs: '0' }],
      R1: r('h', 'l', 120),
      U4: module(2),
      U5: board(interrupting, 2),
    }).tran(3e-3);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run, 'U5')).toEqual(['2A:17,18', '1']);
  });
});

describe('USB - seri dönüştürücüler', () => {
  const echo = 'void setup(){ Serial.begin(9600); Serial.println("hazir"); } void loop(){ if (Serial.available()) { char c = Serial.read(); if (c == 10) Serial.println("ok"); } }';

  it('CH340C karttan geleni konsolda gösterir, yazılanı karta iletir', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(echo, { D0: 'rx', D1: 'tx' }),
      U2: ['ch340c', { vcc: 'vcc', gnd: '0', rxd: 'tx', txd: 'rx', v3: 'v3' }],
      C1: c('v3', '0', 1e-7),
      R1: r('v3', '0', 1e4),
    }).tran(25e-3, { events: [{ time: 8e-3, componentId: 'U2', state: { serialInput: 'a\n' } }] });
    expect(problems(run)).toEqual([]);
    expect(serialOf(run, 'U2')).toEqual(['hazir', 'ok']);
    expect(run.at('v(v3)', 20e-3)).toBeCloseTo(3.3, 1);
  });

  it('CH340G kristalsiz çalışmaz', () => {
    const circuit = (crystal: Record<string, BenchPart>, pins: Record<string, string>) =>
      bench({
        V1: dc('vcc', 5),
        U1: uno(echo, { D1: 'tx' }),
        U2: ['ch340g', { vcc: 'vcc', gnd: '0', rxd: 'tx', ...pins }],
        ...crystal,
      }).tran(8e-3);
    expect(serialOf(circuit({}, {}), 'U2')).toEqual([]);
    expect(serialOf(circuit({ Y1: ['crystal', { a: 'x1', b: 'x2' }, { frequency: 12e6 }] }, { xi: 'x1', xo: 'x2' }), 'U2')).toEqual(['hazir']);
  });

  it('FT232RL mantık düzeyini VCCIO\'dan alır, LED çıkışları trafikte yanar', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno('void setup(){ Serial.begin(9600); Serial.println("ft"); } void loop(){}', { D1: 'tx' }),
      U2: ['ft232rl', { vcc: 'vcc', vccio: 'v3', '3v3out': 'v3', gnd: '0', rxd: 'tx', txd: 'rx', cbus1: 'led' }],
      R1: r('rx', '0', 1e4),
      R2: r('led', 'v3', 1e3),
      C1: c('v3', '0', 1e-7),
    }).tran(30e-3);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run, 'U2')).toEqual(['ft']);
    expect(run.at('v(rx)', 1e-3)).toBeCloseTo(3.3, 1);
    expect(run.at('v(led)', 5e-3)).toBeLessThan(0.3);
    expect(run.at('v(led)', 29e-3)).toBeGreaterThan(3.1);
  });
});
