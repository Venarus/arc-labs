/**
 * Kardeş modellerin referans devreleri: aynı çekirdeği kullanan ama bacak düzeni, çözünürlüğü veya
 * çerçevesi farklı olan parçalar. Her biri kendi bacak adlarıyla gerçek bir devrede okunur; böylece
 * bir ailede tek üyenin çalışması, öbürlerinin de doğru bağlandığı anlamına getirilmez.
 */
import { describe, expect, it } from 'vitest';
import { bench } from '../helpers/bench.ts';
import { I2C, dc, problems, pullUps, r, serialOf, sink, stateOf, uno, visualOf } from '../helpers/parts.ts';

const SPI = { D13: 'sck', D11: 'mosi', D12: 'miso', D10: 'cs' };

/** Üç baytlık çerçeveyle her kanalı bir kez okuyan program. */
const readThree = (channels: number, first: string, second: string, mask: string) => `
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
  for (int channel = 0; channel < ${channels}; channel++) Serial.println(read(channel));
}
void loop() {}`;

/** Kanal gerilimleri; hiçbiri öbürüyle karışmayacak kadar farklı. */
const LEVELS = [1.25, 3.7, 0.6, 4.4];
const codes = (channels: number, bits: number) => LEVELS.slice(0, channels).map((volts) => String(Math.floor((volts / 5) * 2 ** bits)));
const inputs = Object.fromEntries(LEVELS.map((volts, channel) => [`VC${channel}`, dc(`ch${channel}`, volts)]));

describe('MCP300x / MCP320x ailesi', () => {
  it('MCP3002 iki baytlık çerçeveyle 10 bit okunur', () => {
    const run = bench({
      V1: dc('vcc', 5),
      ...inputs,
      U1: uno(
        `#include <SPI.h>
         int read(int channel) {
           digitalWrite(10, LOW);
           int high = SPI.transfer(0x68 | channel << 4) & 3;
           int low = SPI.transfer(0);
           digitalWrite(10, HIGH);
           return (high << 8) | low;
         }
         void setup() {
           Serial.begin(115200);
           pinMode(10, OUTPUT); digitalWrite(10, HIGH); SPI.begin();
           Serial.println(read(0)); Serial.println(read(1));
         }
         void loop() {}`,
        SPI,
      ),
      U2: ['mcp3002', { ncs_shdn: 'cs', ch0: 'ch0', ch1: 'ch1', vss: '0', din: 'mosi', dout: 'miso', clk: 'sck', vdd_vref: 'vcc' }],
    }).tran(3e-3);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run)).toEqual(codes(2, 10));
  });

  it('MCP3202 iki kanalı 12 bit verir', () => {
    const run = bench({
      V1: dc('vcc', 5),
      ...inputs,
      U1: uno(readThree(2, '1', '(2 + channel) << 6 | 0x20', '15'), SPI),
      U2: ['mcp3202', { ncs_shdn: 'cs', ch0: 'ch0', ch1: 'ch1', vss: '0', din: 'mosi', dout: 'miso', clk: 'sck', vdd_vref: 'vcc' }],
    }).tran(3e-3);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run)).toEqual(codes(2, 12));
  });

  it.each([
    ['mcp3004', 10, '1', '(8 + channel) << 4', '3'],
    ['mcp3204', 12, '6', 'channel << 6', '15'],
  ] as const)('%s dört kanalı %d bit verir', (model, bits, first, second, mask) => {
    const run = bench({
      V1: dc('vcc', 5),
      ...inputs,
      U1: uno(readThree(4, first, second, mask), SPI),
      U2: [
        model,
        { ch0: 'ch0', ch1: 'ch1', ch2: 'ch2', ch3: 'ch3', dgnd: '0', agnd: '0', vref: 'vcc', vdd: 'vcc', clk: 'sck', din: 'mosi', dout: 'miso', ncs_shdn: 'cs' },
      ],
    }).tran(4e-3);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run)).toEqual(codes(4, bits));
  });
});

describe('MCP4922', () => {
  it('iki kanalı ayrı sürer; ikisi de LDAC ile aynı anda güncellenir', () => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: uno(
        `#include <SPI.h>
         void send(unsigned int word) { digitalWrite(10, LOW); SPI.transfer16(word); digitalWrite(10, HIGH); }
         void setup() {
           pinMode(10, OUTPUT); digitalWrite(10, HIGH);
           pinMode(9, OUTPUT); digitalWrite(9, HIGH);
           SPI.begin();
           send(0x3000 | 1024); send(0xB000 | 3072);
           delay(1);
           digitalWrite(9, LOW);
         }
         void loop() {}`,
        { ...SPI, D9: 'ldac' },
      ),
      U2: ['mcp4922', { vdd: 'vcc', ncs: 'cs', sck: 'sck', sdi: 'mosi', nldac: 'ldac', nshdn: 'vcc', avss: '0', vrefa: 'vcc', vrefb: 'vcc', vouta: 'a', voutb: 'b' }],
      R1: r('a', '0', 10_000),
      R2: r('b', '0', 10_000),
    }).tran(3e-3);
    expect(run.at('v(a)', 0.8e-3)).toBeLessThan(0.05);
    expect(run.at('v(b)', 0.8e-3)).toBeLessThan(0.05);
    expect(run.at('v(a)', 2.9e-3)).toBeCloseTo(1.25, 2);
    expect(run.at('v(b)', 2.9e-3)).toBeCloseTo(3.75, 2);
  });
});

describe('I²C kardeşleri', () => {
  it('ADS1015 sonucu 12 bit, sola yaslı verir', () => {
    const run = bench({
      V1: dc('vcc', 5),
      V2: dc('a', 1.5),
      V3: dc('d', 3.3),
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
           Serial.println(measure(0xC3E3));                      // AIN0, ±4,096 V
           Serial.println(measure(0xF3E3));                      // AIN3, ±4,096 V
         }
         void loop() {}`,
        I2C,
      ),
      U2: ['ads1015', { gnd: '0', vdd: 'vcc', sda: 'sda', scl: 'scl', ain0: 'a', ain3: 'd' }],
    }).tran(12e-3);
    expect(problems(run)).toEqual([]);
    const readings = serialOf(run).map(Number);
    expect(readings.map((value) => value % 16)).toEqual([0, 0]);
    expect(Math.abs(readings[0]! - (1.5 / 4.096) * 32768)).toBeLessThanOrEqual(16);
    expect(Math.abs(readings[1]! - (3.3 / 4.096) * 32768)).toBeLessThanOrEqual(16);
  });

  /** Yük akımı 0,5 A, şönt 0,1 Ω: 50 mV düşer, yük tarafı 11,95 V olur. */
  const monitored = (chip: string, pins: Record<string, string>, body: string) =>
    bench({
      V1: dc('vcc', 5),
      VB: dc('bus', 12),
      RS: r('bus', 'load', 0.1),
      I1: sink('load', 0.5),
      ...pullUps(),
      U1: uno(
        `#include <Wire.h>
         unsigned int reg(byte address) {
           Wire.beginTransmission(0x40); Wire.write(address); Wire.endTransmission();
           Wire.requestFrom(0x40, 2);
           unsigned int high = Wire.read();
           return (high << 8) | Wire.read();
         }
         void setup() { Serial.begin(115200); Wire.begin(); delay(3); ${body} }
         void loop() {}`,
        I2C,
      ),
      U2: [chip, { vs: 'vcc', gnd: '0', a0: '0', a1: '0', scl: 'scl', sda: 'sda', inp: 'bus', inn: 'load', ...pins }],
    }).tran(12e-3);

  it('INA219 yongası dışarıdaki şönt üzerinden ölçer', () => {
    const run = monitored('ina219', {}, 'Serial.println(reg(1)); Serial.println((reg(2) >> 3) * 4);');
    expect(problems(run)).toEqual([]);
    const [shunt, volts] = serialOf(run).map(Number) as [number, number];
    expect(shunt / 5000).toBeCloseTo(1, 2);
    expect(Math.abs(volts - 11_950)).toBeLessThanOrEqual(4);
  });

  it('INA226 kimliğini, 2,5 µV’luk şönt ve 1,25 mV’luk bara adımlarını verir', () => {
    const run = monitored('ina226', { vbus: 'load' }, 'Serial.println(reg(0xFE), HEX); Serial.println(reg(1)); Serial.println(reg(2));');
    expect(problems(run)).toEqual([]);
    const [identity, shunt, volts] = serialOf(run) as [string, string, string];
    expect(identity).toBe('5449');
    expect(Number(shunt) / 20_000).toBeCloseTo(1, 2);
    expect(Math.abs(Number(volts) * 1.25 - 11_950)).toBeLessThanOrEqual(2.5);
  });

  it('DS1307 modülü pili ve kristaliyle ayarlı gelir', () => {
    const run = bench({
      V1: dc('vcc', 5),
      ...pullUps(),
      U1: uno(
        `#include <Wire.h>
         void setup() {
           Serial.begin(115200); Wire.begin(); delay(1500);
           Wire.beginTransmission(0x68); Wire.write(0); Wire.endTransmission();
           Wire.requestFrom(0x68, 7);
           while (Wire.available()) { Serial.print(Wire.read(), HEX); Serial.print(' '); }
           Serial.println();
         }
         void loop() {}`,
        I2C,
      ),
      U2: ['ds1307-module', { vcc: 'vcc', gnd: '0', sda: 'sda', scl: 'scl' }, { clockSet: true, initialTime: '2026-12-23T23:59:59' }],
    }).tran(1.6);
    expect(problems(run)).toEqual([]);
    expect(serialOf(run)).toEqual(['0 0 0 5 24 12 26 ']);
    expect(stateOf(run, 'U2')).toMatchObject({ running: true });
  });
});

describe('iki kanallı optokuplörler', () => {
  it.each(['optocoupler-base-dual', 'opto-gate-dual'])('%s: yalnızca LED’i yanan kanal çıkışını indirir', (model) => {
    const outputs = (first: number, second: number) => {
      const solution = bench({
        V1: dc('vcc', 5),
        R1: r('vcc', 'l1', first),
        R2: r('vcc', 'l2', second),
        U1: [model, { a1: 'l1', k1: '0', a2: 'l2', k2: '0', gnd: '0', out1: 'o1', out2: 'o2', vcc: 'vcc' }],
        R3: r('vcc', 'o1', 4_700),
        R4: r('vcc', 'o2', 4_700),
      }).dc();
      return [solution.v('o1') < 0.6, solution.v('o2') < 0.6];
    };
    expect(outputs(220, 10e6)).toEqual([true, false]);
    expect(outputs(10e6, 220)).toEqual([false, true]);
    expect(outputs(220, 220)).toEqual([true, true]);
  });
});

describe('ayrık bacaklı RGB LED', () => {
  it('her renk kendi anot-katot çiftinden, kendi iletim gerilimiyle yanar', () => {
    const run = bench({
      V1: dc('vcc', 5),
      R1: r('vcc', 'r', 150),
      R2: r('vcc', 'g', 95),
      U1: ['rgb-led-discrete', { ar: 'r', kr: '0', ag: 'g', kg: '0', ab: '0', kb: '0' }],
    }).tran(1e-3);
    expect(problems(run)).toEqual([]);
    expect(run.at('v(r)', 0.9e-3)).toBeCloseTo(2, 1);
    expect(run.at('v(g)', 0.9e-3)).toBeCloseTo(3.1, 1);
    const { rgb } = visualOf(run, 'U1') as { rgb: { r: number; g: number; b: number } };
    expect(rgb.r).toBeGreaterThan(0.8);
    expect(rgb.g).toBeGreaterThan(0.8);
    expect(rgb.b).toBe(0);
  });
});

describe('TTP223 dokunmatik anahtar', () => {
  const touches = [
    { time: 0.1, componentId: 'U1', state: { touched: true } },
    { time: 0.3, componentId: 'U1', state: { touched: false } },
    { time: 0.5, componentId: 'U1', state: { touched: true } },
    { time: 0.7, componentId: 'U1', state: { touched: false } },
  ];
  /** 0,05 / 0,25 / 0,45 / 0,65 / 0,85 s anlarında çıkışın yüksek olup olmadığı. */
  const levels = (parameters: Record<string, boolean>) => {
    const run = bench({
      V1: dc('vcc', 5),
      U1: ['touch-switch', { gnd: '0', out: 'out', vcc: 'vcc' }, parameters],
      R1: r('out', '0', 10_000),
    }).tran(0.9, { events: touches });
    expect(problems(run)).toEqual([]);
    return [0.05, 0.25, 0.45, 0.65, 0.85].map((time) => run.at('v(out)', time) > 2.5);
  };

  it('doğrudan kipte dokunuldukça, kilitli kipte her dokunuşta değişir', () => {
    expect(levels({})).toEqual([false, true, false, true, false]);
    expect(levels({ activeLow: true })).toEqual([true, false, true, false, true]);
    expect(levels({ toggleMode: true })).toEqual([false, true, true, false, false]);
  });
});
