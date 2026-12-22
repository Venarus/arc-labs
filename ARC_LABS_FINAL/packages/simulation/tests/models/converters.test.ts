import { describe, expect, it } from 'vitest';
import { bench } from '../helpers/bench.ts';
import { I2C, dc, problems, pullUps, r, serialOf, sink, stateOf, uno } from '../helpers/parts.ts';

const SPI = { D13: 'sck', D11: 'mosi', D12: 'miso', D10: 'cs' };

/** MCP3008 düzeninde tek okuma yapan program. */
const READ_THREE = (first: string, second: string, mask: string) => `
#include <SPI.h>
int read(int channel) {
  digitalWrite(10, LOW);
  SPI.transfer(${first});
  int high = SPI.transfer(${second}) & ${mask};
  int low = SPI.transfer(0);
  digitalWrite(10, HIGH);
  return (high << 8) | low;
}
void setup() {
  Serial.begin(115200);
  pinMode(10, OUTPUT);
  digitalWrite(10, HIGH);
  SPI.begin();
  for (int channel = 0; channel < 2; channel++) Serial.println(read(channel));
}
void loop() {}`;

describe('seri ADC’ler', () => {
  it('MCP3008 iki kanalı 10 bit çevirir', () => {
    const run = bench({
      V1: dc('vcc', 5),
      V2: dc('a', 1.25),
      V3: dc('b', 3.7),
      U1: uno(READ_THREE('1', '(8 + channel) << 4', '3'), SPI),
      U2: ['mcp3008', { ch0: 'a', ch1: 'b', dgnd: '0', agnd: '0', vref: 'vcc', vdd: 'vcc', clk: 'sck', din: 'mosi', dout: 'miso', ncs_shdn: 'cs' }],
    }).tran(3e-3);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run)).toEqual(['256', '757']);
  });

  it('MCP3208 12 bit, MCP3201 ise ayarsız okunur', () => {
    const run = bench({
      V1: dc('vcc', 5),
      V2: dc('a', 1.25),
      V3: dc('b', 3.7),
      U1: uno(READ_THREE('6 | (channel >> 2)', 'channel << 6', '15'), SPI),
      U2: ['mcp3208', { ch0: 'a', ch1: 'b', dgnd: '0', agnd: '0', vref: 'vcc', vdd: 'vcc', clk: 'sck', din: 'mosi', dout: 'miso', ncs_shdn: 'cs' }],
    }).tran(3e-3);
    expect(serialOf(run)).toEqual(['1024', String(Math.floor((3.7 / 5) * 4096))]);

    const single = bench({
      V1: dc('vcc', 5),
      V2: dc('a', 2),
      U1: uno(
        `#include <SPI.h>
         void setup() {
           Serial.begin(115200);
           pinMode(10, OUTPUT); digitalWrite(10, HIGH); SPI.begin();
           digitalWrite(10, LOW);
           int value = (SPI.transfer(0) & 31) << 7;
           value |= SPI.transfer(0) >> 1;
           digitalWrite(10, HIGH);
           Serial.println(value);
         }
         void loop() {}`,
        SPI,
      ),
      U2: ['mcp3201', { vref: 'vcc', inp: 'a', inn: '0', vss: '0', ncs_shdn: 'cs', dout: 'miso', clk: 'sck', vdd: 'vcc' }],
    }).tran(3e-3);
    expect(serialOf(single)).toEqual([String(Math.floor((2 / 5) * 4096))]);
  });

  it('ADC0832 iki kopyayı aynı değerle gönderir', () => {
    const run = bench({
      V1: dc('vcc', 5),
      V2: dc('a', 2.5),
      V3: dc('b', 1),
      U1: uno(
        `const int CS = 10, CLK = 13, DIO = 11;
         byte readChannel(int channel) {
           pinMode(DIO, OUTPUT);
           digitalWrite(CLK, LOW); digitalWrite(CS, LOW);
           digitalWrite(DIO, HIGH); digitalWrite(CLK, HIGH); digitalWrite(CLK, LOW);
           digitalWrite(DIO, HIGH); digitalWrite(CLK, HIGH); digitalWrite(CLK, LOW);
           digitalWrite(DIO, channel); digitalWrite(CLK, HIGH); digitalWrite(CLK, LOW);
           pinMode(DIO, INPUT);
           byte first = 0, second = 0;
           for (int i = 0; i < 8; i++) { digitalWrite(CLK, HIGH); digitalWrite(CLK, LOW); first = (first << 1) | digitalRead(DIO); }
           for (int i = 0; i < 8; i++) { second |= digitalRead(DIO) << i; digitalWrite(CLK, HIGH); digitalWrite(CLK, LOW); }
           digitalWrite(CS, HIGH);
           return first == second ? first : 255;
         }
         void setup() {
           Serial.begin(115200);
           pinMode(CS, OUTPUT); digitalWrite(CS, HIGH); pinMode(CLK, OUTPUT);
           Serial.println(readChannel(0));
           Serial.println(readChannel(1));
         }
         void loop() {}`,
        { D10: 'cs', D13: 'clk', D11: 'dio' },
      ),
      U2: ['adc0832', { ncs: 'cs', ch0: 'a', ch1: 'b', gnd: '0', di: 'dio', do: 'dio', clk: 'clk', vcc_vref: 'vcc' }],
    }).tran(4e-3);
    expect(serialOf(run)).toEqual(['128', '51']);
  });

  it('TLC549 bir önceki dönüşümü verir', () => {
    const run = bench({
      V1: dc('vcc', 5),
      V2: dc('a', 3),
      U1: uno(
        `#include <SPI.h>
         byte read() { digitalWrite(10, LOW); byte value = SPI.transfer(0); digitalWrite(10, HIGH); delayMicroseconds(20); return value; }
         void setup() { Serial.begin(115200); pinMode(10, OUTPUT); digitalWrite(10, HIGH); SPI.begin(); read(); Serial.println(read()); }
         void loop() {}`,
        SPI,
      ),
      U2: ['tlc549', { refp: 'vcc', refn: '0', analog_in: 'a', gnd: '0', ncs: 'cs', data_out: 'miso', i_o_clock: 'sck', vcc: 'vcc' }],
    }).tran(3e-3);
    expect(serialOf(run)).toEqual(['153']);
  });
});

describe('paralel ADC’ler', () => {
  it('ADC0804 kendi kendine çalışan bağlantıda döner', () => {
    const outputs = Object.fromEntries(Array.from({ length: 8 }, (_, bit) => [`db${bit}`, `d${bit}`]));
    const run = bench({
      V1: dc('vcc', 5),
      V2: dc('a', 2),
      U1: ['adc0804', { ncs: '0', nrd: '0', nwr: 'intr', nintr: 'intr', vinp: 'a', vinn: '0', dgnd: '0', vcc: 'vcc', ...outputs }],
      R1: r('d1', '0', 10_000),
      R2: r('d2', '0', 10_000),
    }).tran(0.5e-3);
    expect(stateOf(run, 'U1').code).toBe(Math.round((2 / 5) * 256));
    expect(run.at('v(d1)', 0.45e-3)).toBeGreaterThan(4.5);
    expect(run.at('v(d0)', 0.45e-3)).toBeLessThan(0.5);
  });

  it('ADC0809 adreslenen kanalı 64 saatte çevirir', () => {
    const run = bench({
      V1: dc('vcc', 5),
      V2: dc('a', 3.5),
      CLK: ['dc-voltage-source', { pos: 'clk', neg: '0' }, { waveform: 'pulse', low: 0, high: 5, period: 2e-6, width: 1e-6, riseTime: 20e-9, fallTime: 20e-9 }],
      ST: ['dc-voltage-source', { pos: 'start', neg: '0' }, { waveform: 'pulse', low: 0, high: 5, delay: 10e-6, period: 1, width: 5e-6, riseTime: 20e-9, fallTime: 20e-9 }],
      U1: [
        'adc0809',
        { in5: 'a', start: 'start', ale: 'start', eoc: 'eoc', oe: 'vcc', clock: 'clk', vcc: 'vcc', vrefp: 'vcc', vrefn: '0', gnd: '0', add_c: 'vcc', add_b: '0', add_a: 'vcc', d0: 'd0' },
      ],
      R1: r('eoc', '0', 10_000),
    }).tran(180e-6);
    expect(run.at('v(eoc)', 100e-6)).toBeLessThan(0.5);
    expect(run.at('v(eoc)', 170e-6)).toBeGreaterThan(4.5);
    expect(stateOf(run, 'U1')).toMatchObject({ channel: 5, code: Math.round(0.7 * 256) });
  });
});

describe('I²C dönüştürücüler', () => {
  it('ADS1115 tek uçlu ve fark ölçer', () => {
    const run = bench({
      V1: dc('vcc', 5),
      V2: dc('a', 1.5),
      V3: dc('b', 1.2),
      ...pullUps(),
      U1: uno(
        `#include <Wire.h>
         int measure(unsigned int config) {
           Wire.beginTransmission(0x48); Wire.write(1); Wire.write(config >> 8); Wire.write(config & 255); Wire.endTransmission();
           delay(2);
           Wire.beginTransmission(0x48); Wire.write(0); Wire.endTransmission();
           Wire.requestFrom(0x48, 2);
           return (Wire.read() << 8) | Wire.read();
         }
         void setup() {
           Serial.begin(115200); Wire.begin();
           Serial.println(measure(0xC3E3));
           Serial.println(measure(0x8BE3));
         }
         void loop() {}`,
        I2C,
      ),
      U2: ['ads1115', { gnd: '0', vdd: 'vcc', sda: 'sda', scl: 'scl', ain0: 'a', ain1: 'b' }],
    }).tran(12e-3);
    expect(problems(run)).toEqual([]);
    const [single, difference] = serialOf(run).map(Number);
    expect(single).toBeCloseTo((1.5 / 4.096) * 32768, -0.5);
    expect(difference).toBeCloseTo((0.3 / 0.256) * 32768 > 32767 ? 32767 : 0, -1);
  });

  it('PCF8591 kanalları okur ve AOUT’u sürer', () => {
    const run = bench({
      V1: dc('vcc', 5),
      V2: dc('a', 1),
      V3: dc('b', 4),
      ...pullUps(),
      U1: uno(
        `#include <Wire.h>
         void setup() {
           Serial.begin(115200); Wire.begin();
           Wire.beginTransmission(0x48); Wire.write(0x44); Wire.write(128); Wire.endTransmission();
           Wire.requestFrom(0x48, 3); Wire.read();
           Serial.println(Wire.read()); Serial.println(Wire.read());
         }
         void loop() {}`,
        I2C,
      ),
      U2: ['pcf8591', { ain0: 'a', ain1: 'b', a0: '0', a1: '0', a2: '0', vss: '0', sda: 'sda', scl: 'scl', agnd: '0', vref: 'vcc', aout: 'out', vdd: 'vcc' }],
      R1: r('out', '0', 100_000),
    }).tran(6e-3);
    expect(serialOf(run)).toEqual(['51', '204']);
    expect(run.at('v(out)', 5.9e-3)).toBeCloseTo(2.5, 1);
  });

  it('MCP4725 çıkışı koda göre ayarlanır', () => {
    const run = bench({
      V1: dc('vcc', 5),
      ...pullUps(),
      U1: uno(
        `#include <Wire.h>
         void setup() { Wire.begin(); Wire.beginTransmission(0x60); Wire.write(0x40); Wire.write(3000 >> 4); Wire.write((3000 & 15) << 4); Wire.endTransmission(); }
         void loop() {}`,
        I2C,
      ),
      U2: ['mcp4725', { vout: 'out', vss: '0', vdd: 'vcc', sda: 'sda', scl: 'scl', a0: '0' }],
      R1: r('out', '0', 10_000),
    }).tran(3e-3);
    expect(run.at('v(out)', 0.02e-3)).toBeCloseTo(2.5, 2);
    expect(run.at('v(out)', 2.9e-3)).toBeCloseTo((5 * 3000) / 4096, 2);
  });
});

describe('SPI ve akım çıkışlı DAC’lar', () => {
  const write = (word: number, bits = 16) => `
    #include <SPI.h>
    void setup() { pinMode(10, OUTPUT); digitalWrite(10, HIGH); SPI.begin(); digitalWrite(10, LOW); SPI.transfer16(${word}); digitalWrite(10, HIGH); }
    void loop() {} // ${bits}`;

  it('MCP4921 dış, MCP4822 iç referansla çalışır', () => {
    const run = bench({
      V1: dc('vcc', 5),
      V2: dc('ref', 2.5),
      U1: uno(write(0x3000 | 1024), SPI),
      U2: ['mcp4921', { vdd: 'vcc', ncs: 'cs', sck: 'sck', sdi: 'mosi', nldac: '0', vref: 'ref', avss: '0', vout: 'x' }],
      U3: ['mcp4822', { vdd: 'vcc', ncs: 'cs', sck: 'sck', sdi: 'mosi', nldac: '0', vss: '0', vouta: 'y' }],
      R1: r('x', '0', 10_000),
      R2: r('y', '0', 10_000),
    }).tran(1e-3);
    expect(run.at('v(x)', 0.9e-3)).toBeCloseTo(0.625, 3);
    expect(run.at('v(y)', 0.9e-3)).toBeCloseTo(0.512, 3);
  });

  it('TLC5615 kazancı ikidir', () => {
    const run = bench({
      V1: dc('vcc', 5),
      V2: dc('ref', 2.048),
      U1: uno(write(512 << 2), SPI),
      U2: ['tlc5615', { din: 'mosi', sclk: 'sck', ncs: 'cs', agnd: '0', refin: 'ref', out: 'x', vdd: 'vcc' }],
      R1: r('x', '0', 10_000),
    }).tran(1e-3);
    expect(run.at('v(x)', 0.9e-3)).toBeCloseTo(2.048, 2);
  });

  it('DAC0808 referans akımının kod oranını çeker', () => {
    const solution = bench({
      V1: dc('vcc', 5),
      V2: dc('vee', -15),
      R1: r('vcc', 'refp', 2490),
      R2: r('out', '0', 1000),
      U1: ['dac0808', { gnd: '0', vee: 'vee', io: 'out', a1: 'vcc', a2: '0', a3: 'vcc', a4: '0', a5: '0', a6: '0', a7: '0', a8: '0', vcc: 'vcc', vrefp: 'refp', vrefn: '0' }],
    }).dc();
    expect(solution.v('out')).toBeCloseTo(-(5 / 2500) * (160 / 256) * 1000, 2);
  });
});

describe('yük hücresi ve akım ölçümü', () => {
  it('HX711 köprü gerilimini 24 bit verir', () => {
    const run = bench({
      V1: dc('vcc', 5),
      V2: dc('p', 2.505),
      V3: dc('n', 2.5),
      U1: uno(
        `void setup() {
           Serial.begin(115200); pinMode(3, OUTPUT);
           while (digitalRead(2) == HIGH) {}
           unsigned long value = 0;
           for (int i = 0; i < 24; i++) { digitalWrite(3, HIGH); value = (value << 1) | digitalRead(2); digitalWrite(3, LOW); }
           digitalWrite(3, HIGH); digitalWrite(3, LOW);
           Serial.println(value);
         }
         void loop() {}`,
        { D2: 'dt', D3: 'clk' },
      ),
      U2: ['hx711', { avdd: 'vcc', agnd: '0', inap: 'p', inan: 'n', pd_sck: 'clk', dout: 'dt', rate: 'vcc', dvdd: 'vcc' }],
    }).tran(20e-3);
    const expected = ((0.005 * 128) / 2.5) * 2 ** 23;
    expect(Math.abs(Number(serialOf(run)[0]) - expected) / expected).toBeLessThan(1e-3);
  });

  it('INA219 akımı, bara gerilimini ve gücü ölçer', () => {
    const run = bench({
      V1: dc('vcc', 5),
      VB: dc('bus', 12),
      I1: sink('load', 0.5),
      ...pullUps(),
      U1: uno(
        `#include <Wire.h>
         int reg(byte address) {
           Wire.beginTransmission(0x40); Wire.write(address); Wire.endTransmission();
           Wire.requestFrom(0x40, 2);
           return (Wire.read() << 8) | Wire.read();
         }
         void setup() {
           Serial.begin(115200); Wire.begin();
           Wire.beginTransmission(0x40); Wire.write(5); Wire.write(4096 >> 8); Wire.write(0); Wire.endTransmission();
           Serial.println(reg(1)); Serial.println((reg(2) >> 3) * 4); Serial.println(reg(4)); Serial.println(reg(3));
         }
         void loop() {}`,
        I2C,
      ),
      U2: ['ina219-module', { vs: 'vcc', gnd: '0', scl: 'scl', sda: 'sda', inp: 'bus', inn: 'load' }],
    }).tran(8e-3);
    const [shunt, volts, current, power] = serialOf(run).map(Number) as [number, number, number, number];
    expect(shunt / 5000).toBeCloseTo(1, 2);
    expect(Math.abs(volts - 11950)).toBeLessThanOrEqual(4);
    expect(current / 5000).toBeCloseTo(1, 2);
    expect(Math.abs((power * 2) / 1000 - 0.5 * 11.95)).toBeLessThan(0.02);
  });
});
