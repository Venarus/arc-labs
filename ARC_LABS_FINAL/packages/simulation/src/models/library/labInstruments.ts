/**
 * Laboratuvar aletleri: el tipi multimetre, dört kanallı osiloskop, iki kanallı üreteç, panel ölçerler,
 * mantık çözümleyici ve USB programlayıcı kartları.
 *
 * Şebekeden beslenen aletlerin şasesi topraklıdır: osiloskop ve üretecin toprağı, ayrı bir toprak ucu
 * bağlanmamışsa devrenin toprağıdır.
 */

import { Resistor } from '../elements/passive.ts';
import { VoltageSource } from '../elements/sources.ts';
import { Oscilloscope, scopeSettingsFrom, type SweepSync } from '../elements/meters.ts';
import { GROUND_NODE } from '../../solver/circuit.ts';
import type { AnalogBuildContext, ComponentSimulationModel } from '../types.ts';
import type { ComponentVisualState } from '../../shared/types.ts';
import { SEGMENT_PATTERNS } from './devices.ts';
import { GENERATOR_WAVEFORMS, addMultimeter, benchFunctionGeneratorModel, benchMultimeterModel, benchOscilloscopeModel, generatorWaveform } from './extended.ts';
import { booleanParam, clamp, enumParam, live, numberParam, optionalPin, validated } from './helpers.ts';
import { chip, part } from './part.ts';
import { Screen } from './screens.ts';
import { element, volt } from './switching.ts';

const TESTS = ['tests/models/lab-instruments.test.ts'];

/** Devre toprağı ya da aletin bağlanmış toprak ucu. */
const chassis = (ctx: AnalogBuildContext): number => (ctx.isConnected('gnd') ? ctx.node('gnd') : GROUND_NODE);

/* ------------------------------------------------------------------ */
/* El tipi multimetre                                                   */
/* ------------------------------------------------------------------ */

const handheldMultimeter: ComponentSimulationModel = {
  ...benchMultimeterModel,
  modelId: 'multimeter-handheld',
  aliases: ['multimeter-4-jack'],
  displayName: { tr: 'El tipi multimetre (dört yuvalı)', en: 'Hand-held multimeter (four jacks)' },
  pins: [...benchMultimeterModel.pins, optionalPin('ma', ['milliamp'])],
  parameters: [
    ...benchMultimeterModel.parameters,
    numberParam('milliShuntResistance', 'Ω', 'mA yuvasının şönt direnci.', { default: 1, min: 0, exclusiveMin: true }),
    numberParam('milliMaxCurrent', 'A', 'mA yuvasının sigorta değeri.', { default: 0.4, min: 0, exclusiveMin: true }),
  ],
  limitations: [
    ...benchMultimeterModel.limitations,
    'mA yuvasına kablo takılıysa akım oradan (1 Ω şönt, 0,4 A sigorta) ölçülür; A yuvası bu sırada yalnızca 0,1 Ω\'luk bir şönttür.',
  ],
  validation: validated('Gerilim, akım ve direnç okumaları; mA ve A yuvalarının şönt düşümü', ...TESTS),
  buildAnalog(ctx) {
    const p = ctx.params;
    const amps = { pin: 'a', shuntResistance: p.num('shuntResistance'), maxCurrent: p.num('maxCurrent') };
    if (!ctx.isConnected('ma')) {
      addMultimeter(ctx, amps);
      return;
    }
    addMultimeter(ctx, { pin: 'ma', shuntResistance: p.num('milliShuntResistance'), maxCurrent: p.num('milliMaxCurrent') });
    if (ctx.isConnected('a')) {
      ctx.add(new Resistor(ctx.elementId('a-shunt'), ctx.componentId, ctx.node('a'), ctx.node('com'), amps.shuntResistance, ['a', 'com']));
    }
  },
};

/* ------------------------------------------------------------------ */
/* Dört kanallı osiloskop                                               */
/* ------------------------------------------------------------------ */

const oscilloscope4: ComponentSimulationModel = {
  ...benchOscilloscopeModel,
  modelId: 'oscilloscope-4-channel',
  aliases: ['scope-4-channel'],
  displayName: { tr: 'Osiloskop (2–4 kanal)', en: 'Oscilloscope (2–4 channels)' },
  pins: ['ch1', 'ch2', 'ch3', 'ch4', 'ext', 'gnd'].map((name) => optionalPin(name)),
  parameters: [
    ...benchOscilloscopeModel.parameters
      .filter((spec) => spec.name !== 'triggerSource')
      .map((spec) => (spec.name === 'inputResistance' ? spec : live(spec))),
    live(numberParam('voltsDiv3', 'V', 'Kanal 3 düşey ölçeği (volt/bölme).', { default: 1, min: 0, exclusiveMin: true })),
    live(numberParam('voltsDiv4', 'V', 'Kanal 4 düşey ölçeği (volt/bölme).', { default: 1, min: 0, exclusiveMin: true })),
    live(numberParam('triggerSource', '', 'Tetik kaynağı kanalı (1–4).', { default: 1, min: 1, max: 4 })),
  ],
  limitations: [
    ...benchOscilloscopeModel.limitations,
    'Bütün kanallar aynı tetikle süpürülür. Dış tetik (EXT) girişi yalnızca 1 MΩ\'luk bir yüktür, tetik kaynağı olarak seçilemez.',
    'Toprak ucu olmayan alette ölçüm devrenin toprağına göredir.',
  ],
  validation: validated('Dört kanalda tepe-tepe, etkin değer ve frekans; ortak tetikle hizalı izler', ...TESTS),
  buildAnalog(ctx) {
    const p = ctx.params;
    const ground = chassis(ctx);
    const inputResistance = p.num('inputResistance');
    const sync: SweepSync = { count: 0, start: 0, triggered: false };
    const pairs = [1, 3] as const;
    const used = pairs.filter((first) => first === 1 || ctx.isConnected('ch3') || ctx.isConnected('ch4'));
    // Tetiği üreten çift önce eklenir; öteki çift aynı adımda onu izler.
    const leader = p.num('triggerSource') >= 2.5 && used.includes(3) ? 3 : 1;
    for (const first of [...used].sort((a, b) => Number(b === leader) - Number(a === leader))) {
      const names = [`ch${first}`, `ch${first + 1}`] as const;
      const settings = {
        timeDiv: p.num('timeDiv'),
        voltsDiv1: p.num(`voltsDiv${first}`),
        voltsDiv2: p.num(`voltsDiv${first + 1}`),
        triggerLevel: p.num('triggerLevel'),
        triggerSource: Math.round(p.num('triggerSource')),
        running: p.bool('running'),
      };
      ctx.add(
        new Oscilloscope(
          ctx.elementId(names[0]),
          ctx.componentId,
          [ctx.node(names[0]), ctx.node(names[1]), ground],
          [...names, ctx.isConnected('gnd') ? 'gnd' : null],
          {
            inputResistance,
            channel1Connected: ctx.isConnected(names[0]),
            channel2Connected: ctx.isConnected(names[1]),
            firstChannel: first,
            sync,
          },
          scopeSettingsFrom(ctx.state, settings, first),
        ),
      );
    }
    if (ctx.isConnected('ext')) {
      ctx.add(new Resistor(ctx.elementId('ext'), ctx.componentId, ctx.node('ext'), ground, inputResistance, ['ext', null]));
    }
  },
};

/* ------------------------------------------------------------------ */
/* İki kanallı üreteç                                                   */
/* ------------------------------------------------------------------ */

const GENERATOR_CHANNELS = [1, 2] as const;

const generator2: ComponentSimulationModel = {
  ...benchFunctionGeneratorModel,
  modelId: 'function-generator-2-channel',
  aliases: ['dds-generator-2-channel'],
  displayName: { tr: 'Fonksiyon üreteci (iki kanal)', en: 'Function generator (two channels)' },
  pins: ['ch1', 'ch2', 'ext', 'gnd'].map((name) => optionalPin(name)),
  parameters: [
    ...GENERATOR_CHANNELS.flatMap((channel) => [
      enumParam(`waveform${channel}`, [...GENERATOR_WAVEFORMS], 'sine', `Kanal ${channel} dalga biçimi.`),
      numberParam(`frequency${channel}`, 'Hz', `Kanal ${channel} frekansı.`, { default: 1000, min: 0, exclusiveMin: true, max: 60e6 }),
      numberParam(`amplitude${channel}`, 'V', `Kanal ${channel} tepe genliği (yüksüz).`, { default: 1, min: 0, max: 10 }),
      numberParam(`offset${channel}`, 'V', `Kanal ${channel} DC ofseti.`, { default: 0, min: -10, max: 10 }),
      numberParam(`dutyCycle${channel}`, '', `Kanal ${channel} kare dalga görev oranı (0..1).`, { default: 0.5, min: 0, max: 1 }),
      booleanParam(`output${channel}`, `Kanal ${channel} çıkışı açık mı.`, true),
    ]),
    numberParam('outputResistance', 'Ω', 'Çıkış empedansı.', { default: 50, min: 0, exclusiveMin: true }),
    numberParam('offResistance', 'Ω', 'Çıkış kapalıyken direnç.', { default: 1e9, min: 0, exclusiveMin: true }),
  ],
  limitations: [
    'İdeal dalga biçimi kaynağı ve 50 Ω çıkış direnci: genlik yüksüz tepe değeridir, yük altında bölünür. Bozulma, örnekleme basamakları ve bant genişliği modellenmez.',
    'Kanalların toprağı ortaktır ve devrenin toprağına bağlıdır. Kipleme, süpürme ve keyfî dalga biçimi yoktur; dış giriş (EXT) yalnızca yüktür.',
    'AC (frekans) taramasında giriş kaynağı olarak tek kanallı üreteç ya da AC gerilim kaynağı kullanılır.',
    'Ayarlar çalışırken değiştirilirse canlı simülasyon yeni değerlerle yeniden başlar.',
  ],
  validation: validated('Her kanalda tepe, etkin değer, frekans, görev oranı ve 50 Ω yük bölücüsü', ...TESTS),
  sourceTerminals: undefined,
  buildAnalog(ctx) {
    const p = ctx.params;
    const ground = chassis(ctx);
    const reference = ctx.isConnected('gnd') ? 'gnd' : null;
    for (const channel of GENERATOR_CHANNELS) {
      const name = `ch${channel}`;
      if (!ctx.isConnected(name)) continue;
      const id = ctx.elementId(name);
      if (!p.bool(`output${channel}`)) {
        ctx.add(new Resistor(id, ctx.componentId, ctx.node(name), ground, p.num('offResistance'), [name, reference]));
        continue;
      }
      const waveform = generatorWaveform(p.str(`waveform${channel}`), {
        offset: p.num(`offset${channel}`),
        amplitude: p.num(`amplitude${channel}`),
        frequency: p.num(`frequency${channel}`),
        dutyCycle: p.num(`dutyCycle${channel}`),
      });
      ctx.add(new VoltageSource(id, ctx.componentId, ctx.node(name), ground, { waveform, seriesResistance: p.num('outputResistance') }, [name, reference]));
    }
    if (ctx.isConnected('ext')) ctx.add(new Resistor(ctx.elementId('ext'), ctx.componentId, ctx.node('ext'), ground, 1e6, ['ext', reference]));
  },
  describeState(ctx) {
    const state: Record<string, string | number | boolean> = {};
    for (const channel of GENERATOR_CHANNELS) {
      state[`output${channel}`] = ctx.params.bool(`output${channel}`);
      state[`waveform${channel}`] = ctx.params.str(`waveform${channel}`);
      state[`frequency${channel}`] = ctx.params.num(`frequency${channel}`);
    }
    return { state };
  },
};

/* ------------------------------------------------------------------ */
/* Panel ölçerler                                                       */
/* ------------------------------------------------------------------ */

const panelMeter = part({
  id: 'panel-meter',
  tr: 'İbreli panel ölçer (DC)',
  en: 'Moving-coil panel meter (DC)',
  category: 'instrument',
  pins: 'p=pos|plus:a n=neg|minus:a',
  params: [
    enumParam('quantity', ['voltage', 'current'], 'voltage', 'Ölçülen büyüklük: gerilim ya da akım.'),
    numberParam('fullScale', '', 'Tam skala (V ya da A).', { default: 30, min: 0, exclusiveMin: true }),
    numberParam('movementCurrent', 'A', 'Voltmetrede ibreyi sonuna götüren bobin akımı.', { default: 1e-3, min: 0, exclusiveMin: true }),
    numberParam('shuntDrop', 'V', 'Ampermetrede tam skaladaki gerilim düşümü.', { default: 75e-3, min: 0, exclusiveMin: true }),
    numberParam('settling', 's', 'İbrenin yerine oturma zaman sabiti.', { default: 0.15, min: 0, exclusiveMin: true }),
  ],
  limits: [
    'Bobin, tam skala akımından (voltmetre) ya da 75 mV\'luk şöntten (ampermetre) hesaplanan bir dirençtir. İbre birinci dereceden gecikmeyle yerine oturur; salınım ve skala hatası (% 2,5 sınıfı) yoktur.',
    'İbre ters akımda sola, tam skalanın üstünde sağa dayanır.',
  ],
  check: 'Voltmetrenin çektiği akım, ampermetrenin gerilim düşümü ve ibre konumu',
  tests: TESTS,
  build(p) {
    const fullScale = p.num('fullScale');
    const ohms = p.text('quantity') === 'current' ? p.num('shuntDrop') / fullScale : fullScale / p.num('movementCurrent');
    const settling = p.num('settling');
    element(p, 'movement', 'panel-meter', ['p', 'n'], (t) => {
      let needle: number | null = null;
      const share = (volts: Parameters<typeof volt>[0]): number => {
        const across = volt(volts, t.p, t.n);
        const reading = p.text('quantity') === 'current' ? across / ohms : across;
        return clamp(reading / fullScale, -0.05, 1.05);
      };
      return {
        currents: (f) => f.resistor(t.p, t.n, ohms),
        accept(volts, _time, dt) {
          const target = share(volts);
          needle = needle === null || !(dt > 0) ? target : needle + (target - needle) * (1 - Math.exp(-dt / settling));
        },
        state: (volts) => {
          const position = needle ?? share(volts);
          return { reading: position * fullScale, needle: position, fullScale };
        },
      };
    });
  },
});

/** Yedi parçalı rakamların yanan parçaları. */
const DIGIT_SEGMENTS: Readonly<Record<string, string>> = {
  ...Object.fromEntries(Object.entries(SEGMENT_PATTERNS).map(([pattern, character]) => [character, pattern])),
  '-': 'g',
  ' ': '',
};

/** Üç haneli göstergede okumanın yazılışı: noktadan sonraki basamak sayısı büyüklüğe göre değişir. */
export function panelDigits(volts: number, range: number): string {
  if (volts > range * 1.01) return '---';
  const value = Math.max(0, volts);
  if (value < 9.995) return value.toFixed(2);
  if (value < 99.95) return value.toFixed(1);
  return value.toFixed(0);
}

function segmentsOf(shown: string): Record<string, number> {
  const segments: Record<string, number> = {};
  let digit = 0;
  for (const character of shown) {
    if (character === '.') {
      segments[`${digit}dp`] = 1;
      continue;
    }
    digit += 1;
    for (const segment of DIGIT_SEGMENTS[character] ?? '') segments[`${digit}${segment}`] = 1;
  }
  return segments;
}

const panelVoltmeter = part({
  id: 'panel-voltmeter',
  tr: 'Dijital panel voltmetre (3 telli)',
  en: 'Digital panel voltmeter (3-wire)',
  category: 'instrument',
  pins: 'vcc=vp|red:a gnd=black:a in=white|yellow:a',
  params: [
    numberParam('range', 'V', 'Ölçüm aralığının üst sınırı.', { default: 100, min: 0, exclusiveMin: true }),
    numberParam('minimumSupply', 'V', 'Çalışmaya başladığı besleme gerilimi.', { default: 4.5, min: 0 }),
    numberParam('supplyCurrent', 'A', 'Besleme akımı.', { default: 0.02, min: 0 }),
    numberParam('inputResistance', 'Ω', 'Ölçüm girişinin direnci.', { default: 100e3, min: 0, exclusiveMin: true }),
    numberParam('refresh', 's', 'Göstergenin yenilenme aralığı.', { default: 0.3, min: 0, exclusiveMin: true }),
  ],
  limits: ['Üç haneli gösterge 10 V altında iki, 100 V altında bir ondalık basamak verir. Ölçüm 0,3 s\'de bir yenilenir; doğruluk sınıfı ve ayar trimpotu yoktur.'],
  check: 'Ondalık basamak geçişleri, besleme alt sınırı, aralık aşımı ve giriş direnci',
  tests: TESTS,
  build(p) {
    const [range, lowest, amps] = [p.num('range'), p.num('minimumSupply'), p.num('supplyCurrent')];
    element(p, 'meter', 'panel-voltmeter', ['vcc', 'gnd', 'in'], (t) => {
      let shown: string | null = null;
      let shownAt = 0;
      const read = (volts: Parameters<typeof volt>[0]): string =>
        volt(volts, t.vcc, t.gnd) >= lowest ? panelDigits(volt(volts, t.in, t.gnd), range) : '';
      return {
        currents(f) {
          f.load(t.vcc, t.gnd, amps, 1.5);
          f.resistor(t.in, t.gnd, p.num('inputResistance'));
        },
        accept(volts, time) {
          const next = read(volts);
          if (shown !== null && next !== '' && shown !== '' && time - shownAt < p.num('refresh')) return;
          shown = next;
          shownAt = time;
        },
        state: (volts) => ({ reading: volt(volts, t.in, t.gnd), displayText: shown ?? read(volts) }),
        visual: (volts): Partial<ComponentVisualState> => ({ segments: segmentsOf(shown ?? read(volts)) }),
      };
    });
  },
});

/* ------------------------------------------------------------------ */
/* Mantık çözümleyici                                                   */
/* ------------------------------------------------------------------ */

const PROBES = Array.from({ length: 8 }, (_, index) => `ch${index + 1}`);
/** Saklanan geçiş sayısı (kanal başına). */
const DEPTH = 1024;
const VIEW = { width: 240, row: 10 } as const;

/** Bir kanalın son geçişleri (halka bellek). */
class EdgeLog {
  private readonly at = new Float64Array(DEPTH);
  private readonly to = new Int8Array(DEPTH);
  count = 0;
  level = 0;

  push(ps: number, level: number): void {
    this.at[this.count % DEPTH] = ps;
    this.to[this.count % DEPTH] = level;
    this.count += 1;
    this.level = level;
  }

  /** Eskiden yeniye saklanan geçişler. */
  *edges(): Generator<{ at: number; level: number }> {
    for (let index = Math.max(0, this.count - DEPTH); index < this.count; index++) {
      yield { at: this.at[index % DEPTH] as number, level: this.to[index % DEPTH] as number };
    }
  }

  /** Son yükselen kenarlardan frekans; işaret durduysa 0. */
  frequency(now: number): number {
    const rises = [...this.edges()].filter((edge) => edge.level === 1).slice(-33);
    const [first, last] = [rises[0], rises.at(-1)];
    if (first === undefined || last === undefined || rises.length < 2) return 0;
    const period = (last.at - first.at) / (rises.length - 1);
    return now - last.at > 3 * period ? 0 : 1e12 / period;
  }
}

const logicAnalyzer = chip({
  id: 'logic-analyzer',
  aliases: ['logic-analyzer-8'],
  tr: 'Mantık çözümleyici (8 kanal)',
  en: 'Logic analyzer (8 channels)',
  category: 'instrument',
  pins: 'ch1..8:i-? gnd:g usb:p?',
  supply: [4, 5, 0],
  energized: () => true,
  logic: { vil: 0.16, vih: 0.3, pull: 100e3 },
  params: [
    live(numberParam('timeDiv', 's', 'Zaman tabanı (saniye/bölme; ekran 10 bölmedir).', { default: 1e-3, min: 1e-7, max: 1 })),
    numberParam('sampleRate', 'Hz', 'Örnekleme hızı.', { default: 24e6, min: 0, exclusiveMin: true }),
  ],
  limits: [
    'Geçiş anları örnekleme dönemine (24 MHz\'te 41,7 ns) yuvarlanır; kanal başına son 1024 geçiş saklanır. Eşik 0,8 V / 1,5 V\'tur.',
    'Protokol çözme bilgisayardaki programın işidir ve yoktur. CLK girişi örneklemede kullanılmaz.',
    'Yakalama 1. kanalın yükselen kenarına hizalanır; kenar yoksa son ekran genişliği gösterilir.',
  ],
  check: 'Kare dalgaların frekansı, geçiş sayısı, kanal seviyeleri ve ekran izi',
  tests: TESTS,
  build(p) {
    p.v('usb-supply', 'usb', 'gnd', 5, 1);
  },
  program(io) {
    const logs = PROBES.map(() => new EdgeLog());
    const screen = new Screen(VIEW.width, PROBES.length * VIEW.row, 'mono');
    const period = 1e12 / io.number('sampleRate');

    /** Pencerenin başlangıcı: tetik kenarı ya da "şimdi − pencere". */
    const windowStart = (span: number): number => {
      const latest = io.timePs - span;
      let start = latest;
      for (const { at, level } of (logs[0] as EdgeLog).edges()) if (level === 1 && at <= latest) start = at;
      return start < latest - span ? latest : start;
    };

    const draw = (): Uint8Array => {
      const bytes = new Uint8Array((VIEW.width / 8) * PROBES.length * VIEW.row);
      const light = (x: number, y: number): void => {
        bytes[y * (VIEW.width / 8) + (x >> 3)] = (bytes[y * (VIEW.width / 8) + (x >> 3)] as number) | (0x80 >> (x & 7));
      };
      const span = io.number('timeDiv') * 10e12;
      const start = windowStart(span);
      const column = span / VIEW.width;
      logs.forEach((log, index) => {
        if (!io.connected(PROBES[index] as string)) return;
        const top = index * VIEW.row + 1;
        const bottom = top + VIEW.row - 3;
        const edges = [...log.edges()];
        let level = edges.length > 0 ? 1 - (edges[0] as { level: number }).level : log.level;
        let next = 0;
        for (let x = 0; x < VIEW.width; x++) {
          const until = start + (x + 1) * column;
          let crossed = false;
          while (next < edges.length && (edges[next] as { at: number }).at < until) {
            const edge = edges[next] as { at: number; level: number };
            crossed ||= edge.at >= until - column;
            level = edge.level;
            next += 1;
          }
          if (crossed) for (let y = top; y <= bottom; y++) light(x, y);
          else light(x, level === 1 ? top : bottom);
        }
      });
      return bytes;
    };

    return {
      step() {
        PROBES.forEach((probe, index) => {
          const log = logs[index] as EdgeLog;
          const level = io.high(probe) ? 1 : io.low(probe) ? 0 : log.level;
          if (level !== log.level) log.push(Math.floor(io.timePs / period) * period, level);
        });
      },
      describe: () => ({
        levels: PROBES.map((probe, index) => (io.connected(probe) ? (logs[index] as EdgeLog).level : '-')).join(''),
        ...Object.fromEntries(PROBES.flatMap((probe, index) => (io.connected(probe) ? [[`frequency${index + 1}`, (logs[index] as EdgeLog).frequency(io.timePs)], [`edges${index + 1}`, (logs[index] as EdgeLog).count]] : []))),
      }),
      visual: () => ({ screen: screen.image(true, draw, { color: '#6ee7a8' }) }),
    };
  },
});

/* ------------------------------------------------------------------ */
/* USB programlayıcı kartlar                                            */
/* ------------------------------------------------------------------ */

const usbProgrammer = part({
  id: 'usb-programmer',
  tr: 'USB programlayıcı kart',
  en: 'USB programmer dongle',
  category: 'instrument',
  pins: 'v5:a? v3:a? gnd:a rst:a? mosi:a? miso:a? sck:a? swdio:a? swclk:a? swim:a?',
  params: [booleanParam('plugged', 'USB\'ye takılı mı (besleme uçları gerilim verir).', true)],
  limits: [
    'Kartın devreye etkisi beslemesidir: USB\'den 5 V (0,5 A) ve düzenleyiciden 3,3 V (0,2 A). Programlama sinyalleri üretilmez, veri uçları yüksek dirençlidir.',
    'Denetleyicinin programı benzetimde "Kod" sekmesinden verilir; programlayıcıya gerek yoktur.',
  ],
  check: 'Besleme uçlarının gerilimi ve akım sınırı, veri uçlarının yüksek direnci',
  tests: TESTS,
  build(p) {
    const plugged = p.flag('plugged');
    const rails = [
      { pin: 'v5', volts: 5, limit: 0.5 },
      { pin: 'v3', volts: 3.3, limit: 0.2 },
    ] as const;
    for (const { pin, volts, limit } of rails) {
      if (!p.connected(pin)) continue;
      if (!plugged) {
        p.r(`${pin}-off`, pin, 'gnd', 100e3);
        continue;
      }
      element(p, `${pin}-supply`, 'usb-supply', [pin, 'gnd'], (t) => ({
        currents: (f) => {
          f.source(t[pin] as number, t.gnd as number, volts, 0.3, limit);
        },
      }));
    }
    for (const pin of ['rst', 'mosi', 'miso', 'sck', 'swdio', 'swclk', 'swim']) if (p.connected(pin)) p.r(`${pin}-leak`, pin, 'gnd', 1e6);
  },
});

export const LAB_INSTRUMENT_MODELS: ComponentSimulationModel[] = [handheldMultimeter, oscilloscope4, generator2, panelMeter, panelVoltmeter, logicAnalyzer, usbProgrammer];
