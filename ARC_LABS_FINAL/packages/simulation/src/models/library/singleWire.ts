/**
 * Tek hatlı algılayıcılar: DHT11/DHT22 nem ve sıcaklık, DS18B20 sıcaklık, kızılötesi kumanda alıcısı.
 * Hat her zaman bit düzeyinde çözülür; zamanlamalar veri sayfalarındaki gibidir.
 */

import { crc8Maxim, serveOneWire } from '../../digital/protocols/oneWire.ts';
import { secondsToPs } from '../../digital/kernel.ts';
import type { ComponentSimulationModel } from '../types.ts';
import { clamp, enumParam, live, numberParam } from './helpers.ts';
import { chip, type PartBuilder } from './part.ts';

const TESTS = ['tests/models/single-wire.test.ts'];

const LINE_PULL = numberParam('linePullUp', 'Ω', 'Kart üzerindeki veri hattı çekme direnci (0: kartta yok).', { default: 0, min: 0 });

function linePull(p: PartBuilder, rail: string, line: string): void {
  const ohms = p.num('linePullUp');
  if (ohms > 0 && p.connected(rail) && p.connected(line)) p.r('pull', rail, line, ohms);
}

/* ------------------------------------------------------------------ */
/* DHT11 / DHT22                                                         */
/* ------------------------------------------------------------------ */

function humiditySensor(options: { id: string; aliases: string[]; name: string; start: number; integers: boolean; period: number; temperature: [number, number]; humidity: [number, number] }): ComponentSimulationModel {
  return chip({
    id: options.id,
    aliases: options.aliases,
    tr: `Nem ve sıcaklık algılayıcısı (${options.name})`,
    en: `Humidity and temperature sensor (${options.name})`,
    category: 'sensor',
    pins: 'vdd=vcc|p:p data=dq|out|s|dat|sda:c nc:n? gnd=n|g:g',
    supply: [3, 5, 1e-3],
    environment: ['temperatureC'],
    params: [
      live(numberParam('humidity', '%', 'Bağıl nem (etkileşimli).', { default: 50, min: 0, max: 100 })),
      numberParam('samplingPeriod', 's', 'İki yeni ölçüm arasındaki en kısa süre.', { default: options.period, min: 0 }),
      LINE_PULL,
    ],
    limits: [
      `Başlatma darbesi en az ${options.start * 1000} ms olmalıdır; örnekleme süresinden sık sorulursa önceki ölçüm yinelenir.`,
      `Ölçüm ${options.temperature.join('…')} °C ve %${options.humidity.join('…')} aralığıyla sınırlanır${options.integers ? ', tam sayıya yuvarlanır' : ''}; doğruluk hatası ve ısınma süresi modellenmez.`,
    ],
    check: 'Veri sayfasındaki 40 bitlik çerçeve, sağlama ve zamanlama',
    tests: TESTS,
    build: (p) => linePull(p, 'vdd', 'data'),
    program(io) {
      let lowSince = -1;
      let busyUntil = -1;
      let measuredAt = -1;
      let reads = 0;
      let frame = [0, 0, 0, 0, 0];
      const measure = (): void => {
        const humidity = clamp(io.number('humidity'), ...options.humidity);
        const celsius = clamp(io.number('temperatureC'), ...options.temperature);
        const magnitude = Math.abs(celsius);
        const sign = celsius < 0 ? 0x80 : 0;
        if (options.integers) {
          frame = [Math.round(humidity), 0, Math.round(magnitude), sign];
        } else {
          const [h, t] = [Math.round(humidity * 10), Math.round(magnitude * 10)];
          frame = [h >> 8, h & 0xff, (t >> 8) | sign, t & 0xff];
        }
        frame.push(frame.reduce((sum, byte) => sum + byte, 0) & 0xff);
      };
      const answer = (): void => {
        const now = io.timePs;
        if (measuredAt < 0 || now - measuredAt >= secondsToPs(io.number('samplingPeriod'))) {
          measure();
          measuredAt = now;
        }
        reads++;
        let at = now + secondsToPs(30e-6);
        const pulse = (low: number, high: number): void => {
          io.setAt('data', false, at);
          at += secondsToPs(low * 1e-6);
          io.setAt('data', true, at);
          at += secondsToPs(high * 1e-6);
        };
        pulse(80, 80);
        for (const byte of frame) for (let bit = 7; bit >= 0; bit--) pulse(50, ((byte >> bit) & 1) === 1 ? 70 : 26);
        pulse(50, 0);
        busyUntil = at;
      };
      return {
        reset() {
          lowSince = -1;
          busyUntil = -1;
          measuredAt = -1;
          io.set('data', true);
        },
        step() {
          if (io.timePs <= busyUntil) return;
          if (io.fell('data')) lowSince = io.timePs;
          else if (io.rose('data') && lowSince >= 0) {
            const width = io.timePs - lowSince;
            lowSince = -1;
            if (width >= secondsToPs(options.start * 0.9)) answer();
          }
        },
        describe: () => ({ humidity: io.number('humidity'), temperature: io.number('temperatureC'), reads }),
      };
    },
  });
}

/* ------------------------------------------------------------------ */
/* DS18B20                                                               */
/* ------------------------------------------------------------------ */

/** Bileşen kimliğinden türeyen, projede kararlı 48 bitlik seri numarası. */
function serialNumber(text: string): number[] {
  let hash = 0x811c9dc5;
  const bytes: number[] = [];
  for (let round = 0; round < 6; round++) {
    for (const character of `${text}#${round}`) hash = Math.imul(hash ^ character.charCodeAt(0), 0x01000193) >>> 0;
    bytes.push(hash & 0xff);
  }
  return bytes;
}

const ds18b20 = chip({
  id: 'ds18b20',
  aliases: ['dallas-temperature'],
  tr: '1-Wire sıcaklık algılayıcısı (DS18B20)',
  en: '1-Wire temperature sensor (DS18B20)',
  category: 'sensor',
  pins: 'vdd=vcc|p:p dq=data|out|s|sig:c gnd=n|g:g',
  supply: [3, 5, 1e-3],
  environment: ['temperatureC'],
  params: [numberParam('resolution', 'bit', 'Açılıştaki çözünürlük (9–12).', { default: 12, min: 9, max: 12 }), LINE_PULL],
  limits: [
    'Parazit (iki telli) besleme modellenmez: VDD bağlı olmalıdır.',
    'Ölçüm hatası modellenmez; seri numarası bileşenin projedeki kimliğinden türetilir. Dönüşüm süresi veri sayfasındaki en uzun süredir (12 bitte 750 ms).',
  ],
  check: 'ROM ve not defteri CRC\'leri, 85 °C açılış değeri, dönüşüm sonucu',
  tests: TESTS,
  build: (p) => linePull(p, 'vdd', 'dq'),
  program(io) {
    const rom = [0x28, ...serialNumber(io.componentId)];
    rom.push(crc8Maxim(rom));
    const conversion = io.timer();
    const initial = ((clamp(Math.round(io.number('resolution')), 9, 12) - 9) << 5) | 0x1f;
    const saved = [75, 70, initial];
    let settings = [...saved];
    let raw = 0x550;
    let command = 0;
    let received = 0;
    let queue: number[] = [];
    const bits = (): number => (((settings[2] as number) >> 5) & 3) + 9;
    const scratchpad = (): number[] => {
      const bytes = [raw & 0xff, (raw >> 8) & 0xff, ...settings, 0xff, 0x0c, 0x10];
      return [...bytes, crc8Maxim(bytes)];
    };
    const celsius = (): number => (raw >= 0x8000 ? raw - 0x10000 : raw) / 16;
    serveOneWire(io, 'dq', {
      rom: () => rom,
      alarm: () => Math.floor(celsius()) >= (settings[0] as number) || Math.floor(celsius()) <= (settings[1] as number),
      selected() {
        command = 0;
        queue = [];
      },
      busy: () => conversion.active,
      receive(byte) {
        if (command === 0x4e) {
          if (received < 3) settings[received++] = received === 3 ? (byte & 0x60) | 0x1f : byte;
          return;
        }
        command = byte;
        received = 0;
        if (byte === 0x44) conversion.start(0.75 / 2 ** (12 - bits()));
        else if (byte === 0xbe) queue = scratchpad();
        else if (byte === 0x48) saved.splice(0, 3, ...settings);
        else if (byte === 0xb8) settings = [...saved];
        else if (byte === 0xb4) queue = [0xff];
      },
      transmit: () => queue.shift() ?? -1,
    });
    return {
      reset() {
        raw = 0x550;
        settings = [...saved];
        command = 0;
        queue = [];
      },
      step() {
        if (!conversion.due()) return;
        const step = 2 ** (12 - bits());
        const counts = Math.round((clamp(io.number('temperatureC'), -55, 125) * 16) / step) * step;
        raw = (counts + 0x10000) & 0xffff;
      },
      describe: () => ({ reading: celsius(), converting: conversion.active, resolution: bits() }),
    };
  },
});

/* ------------------------------------------------------------------ */
/* Kızılötesi kumanda alıcısı (NEC)                                      */
/* ------------------------------------------------------------------ */

/** Yaygın 21 tuşlu kumandanın NEC komut baytları. */
export const REMOTE_KEYS: Readonly<Record<string, number>> = {
  'CH-': 0x45, CH: 0x46, 'CH+': 0x47, PREV: 0x44, NEXT: 0x40, PLAY: 0x43, 'VOL-': 0x07, 'VOL+': 0x15, EQ: 0x09,
  '0': 0x16, '100+': 0x19, '200+': 0x0d, '1': 0x0c, '2': 0x18, '3': 0x5e, '4': 0x08, '5': 0x1c, '6': 0x5a, '7': 0x42, '8': 0x52, '9': 0x4a,
};

const irRemote = chip({
  id: 'ir-remote-receiver',
  aliases: ['tsop4838', 'ky-022'],
  tr: 'Kızılötesi kumanda alıcısı (38 kHz)',
  en: 'Infrared remote receiver (38 kHz)',
  category: 'sensor',
  pins: 'vs=vcc|p|vdd:p gnd=n|g:g out=s|sig|data:d+',
  supply: [2.5, 5, 0.45e-3],
  params: [
    live(enumParam('remoteKey', ['none', ...Object.keys(REMOTE_KEYS)], 'none', 'Basılı kumanda tuşu (etkileşimli).')),
    numberParam('remoteAddress', '', 'Kumandanın NEC adresi.', { default: 0, min: 0, max: 255 }),
  ],
  limits: [
    'Sinyal, benzetimdeki 21 tuşlu NEC kumandasından gelir: çözülmüş çerçeve doğrudan çıkışa verilir. Devredeki bir kızılötesi LED\'in ışığı algılanmaz.',
    'Tuş basılı kaldıkça 108 ms\'de bir yineleme kodu gönderilir.',
  ],
  check: 'NEC çerçevesi: 9 ms + 4,5 ms başlık, 32 bit, yineleme kodu',
  tests: TESTS,
  program(io) {
    const period = io.timer();
    let sent = 'none';
    let count = 0;
    const transmit = (key: string, repeat: boolean): void => {
      let at = io.timePs + 1000;
      const mark = (low: number, high: number): void => {
        io.setAt('out', false, at);
        at += secondsToPs(low * 1e-6);
        io.setAt('out', true, at);
        at += secondsToPs(high * 1e-6);
      };
      mark(9000, repeat ? 2250 : 4500);
      if (!repeat) {
        const address = clamp(Math.round(io.number('remoteAddress')), 0, 255);
        const command = REMOTE_KEYS[key] as number;
        for (const byte of [address, 255 - address, command, 255 - command]) {
          for (let bit = 0; bit < 8; bit++) mark(562.5, ((byte >> bit) & 1) === 1 ? 1687.5 : 562.5);
        }
        count++;
      }
      mark(562.5, 0);
    };
    return {
      reset() {
        sent = 'none';
        io.set('out', true);
        // Açılışta zaten basılı olan tuş da gönderilir.
        period.start(1e-3);
      },
      step() {
        const key = io.text('remoteKey');
        const ready = period.due() || !period.active;
        if (!ready) return;
        if (REMOTE_KEYS[key] === undefined) {
          sent = 'none';
          return;
        }
        transmit(key, key === sent);
        sent = key;
        period.start(108e-3);
      },
      describe: () => ({ remoteKey: io.text('remoteKey'), framesSent: count }),
    };
  },
});

export const SINGLE_WIRE_MODELS: ComponentSimulationModel[] = [
  humiditySensor({ id: 'dht11', aliases: [], name: 'DHT11', start: 18e-3, integers: true, period: 1, temperature: [0, 50], humidity: [20, 90] }),
  humiditySensor({ id: 'dht22', aliases: ['am2302'], name: 'DHT22', start: 0.8e-3, integers: false, period: 2, temperature: [-40, 80], humidity: [0, 100] }),
  ds18b20,
  irRemote,
];
