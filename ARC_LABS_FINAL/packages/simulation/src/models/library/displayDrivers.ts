/**
 * LED göstergeleri süren tümdevreler ve bunlarla kurulu hazır modüller.
 *
 *   MAX7219, TM1637   Çoklama (tarama) gerçekten yapılır: hane ve segment uçları sırayla sürülür, takılı
 *                     LED'ler akımla yanar. Göstergesi üzerinde olan modüllerde tarama atlanır, görüntü
 *                     doğrudan yazmaçlardan üretilir.
 *   WS2811 / WS2812B  Tek telli adreslenebilir LED zinciri; yonga başına üç PWM kanalı ortalamasıyla modellenir.
 */

import type { ComponentVisualState } from '../../shared/types.ts';
import { Ramp, softplus } from '../elements/functional.ts';
import type { ChipIo, ChipPart } from '../../digital/chipDevice.ts';
import { servePixels } from '../../digital/protocols/pixels.ts';
import type { ComponentSimulationModel } from '../types.ts';
import { segmentCharacter } from './discretes.ts';
import { clamp, numberParam } from './helpers.ts';
import { chip } from './part.ts';
import type { PartBuilder } from './part.ts';
import { Screen } from './screens.ts';

const TESTS = ['tests/models/display-drivers.test.ts'];

/** Tarama sırasında hane ve segment geçişlerinin süresi (s). */
const EDGE = 1e-6;
const LETTERS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'] as const;

/* ------------------------------------------------------------------ */
/* Ortak: programın belirlediği besleme akımı                            */
/* ------------------------------------------------------------------ */

/** LED'lerin çektiği ortalama akım; sayısal bölüm `amps` alanına yazar. */
export interface Drawn {
  amps: number;
}

/** Besleme ile toprak arasına, değeri sayısal bölümden gelen bir yük koyar (ör. gösterge LED'leri). */
export function variableLoad(p: PartBuilder, supply: string, ground: string): Drawn {
  const drawn: Drawn = { amps: 0 };
  if (!p.connected(supply) || !p.connected(ground)) return drawn;
  p.f('leds', 'led-supply', [supply, ground], () => {
    const ramp = new Ramp(10e-6);
    return {
      currents: (f) => f.load(0, 1, f.level(ramp), 1),
      update: (_volts, time, immediate) => ramp.go(drawn.amps, time, immediate),
      ramps: [ramp],
    };
  });
  return drawn;
}

/* ------------------------------------------------------------------ */
/* Ortak: taramalı LED sürücüsü                                          */
/* ------------------------------------------------------------------ */

interface Scan {
  /** Etkin hane (−1: hiçbiri). */
  digit: number;
  /** Etkin segmentler; bit n, `segments[n]` bacağıdır. */
  segments: number;
  /** Segment akımının ayarlı değere oranı (parlaklık). */
  duty: number;
}

interface ScanWiring {
  supply: string;
  ground: string;
  digits: readonly string[];
  segments: readonly string[];
  /** Ortak katot: haneler toprağa çeker, segmentler akım verir. Ortak anot: tersi. */
  common: 'cathode' | 'anode';
  digitOhms: number;
  /** Segmentin tepe akımı (A). */
  peak(volts: Float64Array): number;
  /** Tepe akımı ölçmek için eklenen uç (MAX7219 ISET). */
  extra?: string;
}

function scanDriver(p: PartBuilder, wiring: ScanWiring): Scan {
  const scan: Scan = { digit: -1, segments: 0, duty: 0 };
  if (!p.connected(wiring.supply) || !p.connected(wiring.ground)) return scan;
  const sink = wiring.common === 'cathode';
  const present = (names: readonly string[]) => names.map((name, bit) => ({ name, bit, ramp: new Ramp(EDGE) })).filter(({ name }) => p.connected(name));
  const digits = present(wiring.digits);
  const segments = present(wiring.segments);
  const extra = wiring.extra !== undefined && p.connected(wiring.extra) ? [wiring.extra] : [];
  const terminals = [wiring.supply, wiring.ground, ...digits.map(({ name }) => name), ...segments.map(({ name }) => name), ...extra];
  p.f('scan', 'display-scan', terminals, () => {
    const amps = new Ramp(EDGE);
    const firstSegment = 2 + digits.length;
    let peak = 0;
    return {
      currents(f) {
        const current = f.level(amps);
        digits.forEach(({ ramp }, index) => {
          const pin = 2 + index;
          f.switch(pin, sink ? 1 : 0, f.level(ramp), wiring.digitOhms);
          f.resistor(pin, sink ? 0 : 1, 10e3);
        });
        segments.forEach(({ ramp }, index) => {
          const pin = firstSegment + index;
          const headroom = sink ? f.v(0, pin) : f.v(pin, 1);
          const flow = current * f.level(ramp) * Math.tanh(softplus(headroom, 0.05) / 0.25);
          if (sink) f.flow(0, pin, flow);
          else f.flow(pin, 1, flow);
          f.resistor(pin, sink ? 1 : 0, 100e3);
        });
        if (extra.length > 0) f.source(terminals.length - 1, 1, ISET_VOLTS, ISET_OHMS);
      },
      update(volts, time, immediate) {
        const now = wiring.peak(volts);
        if (Math.abs(now - peak) > 0.01 * Math.max(peak, 1e-4)) peak = now;
        let changed = amps.go(peak * scan.duty, time, immediate);
        for (const { ramp, bit } of digits) changed = ramp.go(scan.digit === bit ? 1 : 0, time, immediate) || changed;
        for (const { ramp, bit } of segments) changed = ramp.go((scan.segments >> bit) & 1, time, immediate) || changed;
        return changed;
      },
      ramps: [amps, ...digits.map(({ ramp }) => ramp), ...segments.map(({ ramp }) => ramp)],
      quantities: () => ({ segmentCurrent: peak * scan.duty }),
    };
  });
  return scan;
}

/* ------------------------------------------------------------------ */
/* MAX7219                                                               */
/* ------------------------------------------------------------------ */

const ISET_VOLTS = 1.2;
const ISET_OHMS = 200;

/** Code B yazı tipi (bit 6 = A … bit 0 = G): 0–9, −, E, H, L, P, boş. */
const CODE_B = [0x7e, 0x30, 0x6d, 0x79, 0x33, 0x5b, 0x5f, 0x70, 0x7f, 0x7b, 0x01, 0x4f, 0x37, 0x0e, 0x67, 0x00];

class Max7219 {
  private readonly digits = new Uint8Array(8);
  private decode = 0;
  private test = false;
  on = false;
  intensity = 0;
  /** Taranan son hane (0–7). */
  last = 0;
  revision = 0;

  reset(): void {
    this.digits.fill(0);
    this.decode = 0;
    this.test = false;
    this.on = false;
    this.intensity = 0;
    this.last = 0;
    this.revision++;
  }

  write(word: number): void {
    const data = word & 0xff;
    const register = (word >> 8) & 15;
    if (register >= 1 && register <= 8) this.digits[register - 1] = data;
    else if (register === 9) this.decode = data;
    else if (register === 10) this.intensity = data & 15;
    else if (register === 11) this.last = data & 7;
    else if (register === 12) this.on = (data & 1) !== 0;
    else if (register === 15) this.test = (data & 1) !== 0;
    else return;
    this.revision++;
  }

  /** Hanenin yanan segmentleri: bit 7 DP, bit 6 A … bit 0 G. */
  pattern(digit: number): number {
    if (this.test) return 0xff;
    if (!this.on || digit > this.last) return 0;
    const data = this.digits[digit] as number;
    return ((this.decode >> digit) & 1) === 0 ? data : (data & 0x80) | (CODE_B[data & 15] as number);
  }

  get lit(): boolean {
    return this.on || this.test;
  }

  get scanned(): number {
    return this.test ? 8 : this.last + 1;
  }

  /** Segment akımının etkin olduğu süre oranı: (2n + 1) / 32. */
  get duty(): number {
    return this.test ? 31 / 32 : (2 * this.intensity + 1) / 32;
  }

  /** Bütün hanelerde yanan segment sayısı. */
  count(): number {
    let total = 0;
    for (let digit = 0; digit < 8; digit++) for (let bits = this.pattern(digit); bits !== 0; bits &= bits - 1) total++;
    return total;
  }

  describe(): Record<string, number | boolean> {
    return { shutdown: !this.on, displayTest: this.test, intensity: this.intensity, scannedDigits: this.scanned };
  }
}

/** 16 bitlik kaydırma yazmacı: CLK yükselişinde DIN girer, düşüşünde DOUT değişir, LOAD yükselişinde yüklenir. */
function max7219Port(io: ChipIo, latch: (word: number) => void): ChipPart {
  let shift = 0;
  return {
    reset() {
      shift = 0;
      io.set('dout', false);
    },
    step() {
      if (io.rose('clk')) shift = ((shift << 1) | (io.high('din') ? 1 : 0)) & 0xffff;
      if (io.fell('clk')) io.set('dout', (shift & 0x8000) !== 0);
      if (io.rose('load')) latch(shift);
    },
  };
}

const MAX_LIMITS = [
  'DIN’den gelen bitler LOAD yükselişinde yazmaca geçer; MAX7221’in CS seçimi ve eğim denetimi modellenmez.',
  'Parlaklık (1/32 … 31/32 PWM) ortalama akım olarak uygulanır; 1/32’lik dilimler tek tek üretilmez.',
];

const max7219 = chip<Scan>({
  id: 'max7219',
  aliases: ['max7221'],
  tr: '8 haneli LED gösterge sürücüsü (MAX7219)',
  en: '8-digit LED display driver (MAX7219)',
  category: 'digital-ic',
  pins:
    'din:i dig0:a? dig4:a? gnd:g dig6:a? dig2:a? dig3:a? dig7:a? dig5:a? dig1:a? load=load_cs|cs|ncs:i clk:i ' +
    'seg_a=a:a? seg_f=f:a? seg_b=b:a? seg_g=g:a? iset:a? vp=v|vcc:p seg_c=c:a? seg_e=e:a? seg_dp=dp:a? seg_d=d:a? dout:o',
  supply: [4, 5, 8e-3],
  logic: { vil: 0.16, vih: 0.7, ohms: 100 },
  params: [
    numberParam('scanRate', 'Hz', 'Sekiz hanenin tarama hızı. Gerçek yonga yaklaşık 800 Hz tarar; daha düşük değer benzetimi hızlandırır.', {
      default: 100,
      min: 10,
      max: 2000,
    }),
  ],
  limits: [
    ...MAX_LIMITS,
    'Tepe segment akımı ISET direncinden \\( 40\\,\\text{mA}\\,(11{,}8\\,\\text{k}\\Omega / R_{SET})^{0{,}8} \\) ile bulunur (veri sayfası tablosuna ±%5).',
    'Tarama hızı parametredir (varsayılan 100 Hz); akım ortalamaları bundan etkilenmez.',
  ],
  check: 'R_SET tablosu, Code B çözümü, tarama sınırı, parlaklık oranı ve DOUT zinciri denendi.',
  tests: TESTS,
  build: (p) =>
    scanDriver(p, {
      supply: 'vp',
      ground: 'gnd',
      digits: ['dig0', 'dig1', 'dig2', 'dig3', 'dig4', 'dig5', 'dig6', 'dig7'],
      segments: ['seg_g', 'seg_f', 'seg_e', 'seg_d', 'seg_c', 'seg_b', 'seg_a', 'seg_dp'],
      common: 'cathode',
      digitOhms: 1,
      extra: 'iset',
      peak(volts) {
        if (!p.connected('iset')) return 0;
        const iset = volts[volts.length - 1] as number;
        const ground = volts[1] as number;
        const amps = (iset - ground - ISET_VOLTS) / ISET_OHMS;
        const drop = (volts[0] as number) - iset;
        return amps <= 1e-7 || drop <= 0.1 ? 0 : Math.min(0.1, 0.04 * ((11.8e3 * amps) / drop) ** 0.8);
      },
    }),
  program(io, scan) {
    const core = new Max7219();
    io.attach(max7219Port(io, (word) => core.write(word)));
    const tick = io.timer();
    let digit = 0;
    const show = (): void => {
      scan.digit = core.lit ? digit : -1;
      scan.segments = core.pattern(digit);
      scan.duty = core.duty;
    };
    return {
      reset() {
        core.reset();
        digit = 0;
        show();
      },
      step() {
        if (tick.due()) digit = digit + 1 >= core.scanned ? 0 : digit + 1;
        if (core.lit && !tick.active) tick.start(1 / (8 * io.number('scanRate')));
        show();
      },
      describe: () => core.describe(),
    };
  },
});

/** Göstergesi üzerinde olan MAX7219 modülü: görüntü yazmaçlardan, besleme akımı yanan LED sayısından. */
function max7219Module(options: {
  id: string;
  aliases: string[];
  tr: string;
  en: string;
  check: string;
  view(core: Max7219): { visual: () => ComponentVisualState; state?: () => Record<string, string | number | boolean> };
}): ComponentSimulationModel {
  return chip<Drawn>({
    id: options.id,
    aliases: options.aliases,
    tr: options.tr,
    en: options.en,
    category: 'display',
    pins: 'vcc=vp|v:p gnd=g:g din:i load=cs|load_cs:i clk:i dout:o',
    supply: [4, 5, 8e-3],
    logic: { vil: 0.16, vih: 0.7, ohms: 100 },
    params: [
      numberParam('segmentCurrent', 'A', 'Kart üzerindeki R_SET ile ayarlı tepe segment akımı (10 kΩ ≈ 45 mA).', { default: 0.04, min: 0, max: 0.1 }),
    ],
    limits: [...MAX_LIMITS, 'Tarama tek tek üretilmez: görüntü yazmaçlardan, besleme akımı yanan LED sayısından hesaplanır.'],
    check: options.check,
    tests: TESTS,
    build: (p) => variableLoad(p, 'vcc', 'gnd'),
    program(io, drawn) {
      const core = new Max7219();
      const view = options.view(core);
      const refresh = (): void => {
        drawn.amps = (io.number('segmentCurrent') * core.duty * core.count()) / core.scanned;
      };
      io.attach(
        max7219Port(io, (word) => {
          core.write(word);
          refresh();
        }),
      );
      return {
        reset() {
          core.reset();
          refresh();
        },
        describe: () => ({ ...core.describe(), ...view.state?.() }),
        visual: view.visual,
      };
    },
  });
}

/** Hanenin segment seviyeleri: MAX7219 bit düzeni (bit 7 DP, bit 6 A … bit 0 G) → a, b, … g, dp. */
const maxLevels = (pattern: number): number[] => LETTERS.map((_, index) => (pattern >> (index === 7 ? 7 : 6 - index)) & 1);

/** Hane dizisini hem segment hem metin olarak sunar; `digits`, soldan sağa segment seviyeleridir. */
function digitView(digits: readonly number[][], brightness: number): { segments: Record<string, number>; text: string } {
  const segments: Record<string, number> = {};
  let text = '';
  digits.forEach((levels, position) => {
    levels.forEach((level, index) => {
      segments[`${position + 1}${LETTERS[index]}`] = level * brightness;
    });
    text += segmentCharacter(levels);
  });
  return { segments, text };
}

/** PWM oranının gözle görülen parlaklığa karşılığı: en kısık ayar da seçilebilsin. */
const visible = (duty: number): number => 0.25 + 0.75 * clamp(duty, 0, 1);

const digitModule = max7219Module({
  id: 'max7219-digit-module',
  aliases: ['max7219-8-digit-display'],
  tr: '8 haneli 7 segment gösterge modülü (MAX7219)',
  en: '8-digit 7-segment display module (MAX7219)',
  check: 'LedControl ile sayı ve karakter yazma, zincirleme iki modül denendi.',
  view(core) {
    // Hane 0 en sağdadır.
    const read = () => digitView([7, 6, 5, 4, 3, 2, 1, 0].map((digit) => maxLevels(core.pattern(digit))), visible(core.duty));
    return { visual: () => ({ segments: read().segments }), state: () => ({ characters: read().text }) };
  },
});

const matrixModule = max7219Module({
  id: 'max7219-matrix-module',
  aliases: ['max7219-dot-matrix-module'],
  tr: '8×8 LED matris modülü (MAX7219)',
  en: '8×8 LED matrix module (MAX7219)',
  check: 'Satır/sütun yerleşimi ve parlaklık LedControl ile denendi.',
  view(core) {
    const screen = new Screen(8, 8, 'gray');
    const pixels = new Uint8Array(64);
    let drawn = -1;
    return {
      visual() {
        const changed = drawn !== core.revision;
        drawn = core.revision;
        return {
          screen: screen.image(
            changed,
            () => {
              for (let row = 0; row < 8; row++) {
                const pattern = core.pattern(row);
                for (let column = 0; column < 8; column++) pixels[row * 8 + column] = ((pattern >> (7 - column)) & 1) * 255;
              }
              return pixels;
            },
            { color: '#ff3b30', brightness: core.lit ? visible(core.duty) : 0 },
          ),
        };
      },
      state: () => ({ litPixels: core.count() }),
    };
  },
});

/* ------------------------------------------------------------------ */
/* TM1637                                                                */
/* ------------------------------------------------------------------ */

const TM_DUTY = [1, 2, 4, 10, 11, 12, 13, 14].map((part) => part / 16);

class Tm1637 {
  readonly digits = new Uint8Array(6);
  on = false;
  level = 0;

  reset(): void {
    this.digits.fill(0);
    this.on = false;
    this.level = 0;
  }

  get duty(): number {
    return TM_DUTY[this.level] as number;
  }
}

/**
 * İki telli hat (I²C'ye benzer, adressiz): CLK yüksekken DIO düşerse başlar, yükselirse biter. Baytlar LSB
 * önce gelir; 8. saatin düşüşünde yonga DIO'yu alçağa çeker, 9. saatin düşüşünde bırakır.
 */
function tm1637Port(io: ChipIo, core: Tm1637, keys: () => number, changed: () => void): ChipPart {
  let active = false;
  let command = true;
  let acknowledging = false;
  let reading = false;
  let fixed = false;
  let address = 0;
  let value = 0;
  let bits = 0;
  const release = (): void => io.set('dio', true);
  const accept = (byte: number): void => {
    if (command) {
      command = false;
      const kind = byte >> 6;
      if (kind === 1) {
        fixed = (byte & 4) !== 0;
        reading = (byte & 2) !== 0;
      } else if (kind === 2) {
        core.on = (byte & 8) !== 0;
        core.level = byte & 7;
      } else if (kind === 3) address = byte & 7;
    } else if (!reading) {
      if (address < 6) core.digits[address] = byte;
      if (!fixed) address++;
    }
    changed();
  };
  return {
    reset() {
      active = false;
      acknowledging = false;
      reading = false;
      fixed = false;
      release();
    },
    step() {
      if (io.high('clk') && !io.rose('clk')) {
        if (io.fell('dio')) {
          active = true;
          command = true;
          acknowledging = false;
          reading = false;
          bits = 0;
          value = 0;
          return;
        }
        if (io.rose('dio')) active = false;
      }
      if (!active) return;
      const sending = reading && !command;
      if (io.rose('clk') && !acknowledging) {
        if (!sending && io.high('dio')) value |= 1 << bits;
        bits++;
      } else if (io.fell('clk')) {
        if (acknowledging) {
          acknowledging = false;
          bits = 0;
          value = 0;
          io.set('dio', !sending || (keys() & 1) !== 0);
        } else if (bits === 8) {
          acknowledging = true;
          if (!sending) accept(value);
          io.set('dio', false);
        } else if (sending) io.set('dio', ((keys() >> bits) & 1) !== 0);
      }
    },
  };
}

/** Bit 0 = A … bit 6 = G, bit 7 = DP. */
const tmLevels = (pattern: number): number[] => LETTERS.map((_, index) => (pattern >> index) & 1);

const TM_GRID_AMPS = 30e-3;

const tm1637 = chip<Scan>({
  id: 'tm1637',
  tr: '6 haneli LED sürücü ve tuş tarayıcı (TM1637)',
  en: '6-digit LED driver with key scan (TM1637)',
  category: 'digital-ic',
  pins:
    'gnd:g seg1=sg1|seg1_ks1:a? seg2=sg2:a? seg3=sg3:a? seg4=sg4:a? seg5=sg5:a? seg6=sg6:a? seg7=sg7:a? seg8=sg8:a? ' +
    'grid6:a? grid5:a? grid4:a? grid3:a? grid2:a? grid1:a? vdd=vcc:p dio:c clk:i k1:i+ k2:i+',
  supply: [3.3, 5, 1.5e-3],
  logic: { pull: 10e3, ohms: 80 },
  params: [
    numberParam('scanRate', 'Hz', 'Altı hanenin tarama hızı; düşük değer benzetimi hızlandırır.', { default: 100, min: 10, max: 2000 }),
  ],
  limits: [
    'Ortak anotlu göstergeler içindir: GRID uçları VDD’ye bağlar, SEG uçları 30 mA’e kadar toprağa çeker (veri sayfası orta değeri).',
    'Parlaklık (1/16 … 14/16) ortalama segment akımı olarak uygulanır.',
    'Tuşlar yalnız K1/K2 bağlıysa taranır; aynı anda basılan iki tuştan biri okunur.',
  ],
  check: 'Başla/bitir koşulları, onay biti, otomatik adres, parlaklık ve tuş kodları (0xF7 …) denendi.',
  tests: TESTS,
  build: (p) =>
    scanDriver(p, {
      supply: 'vdd',
      ground: 'gnd',
      digits: ['grid1', 'grid2', 'grid3', 'grid4', 'grid5', 'grid6'],
      segments: ['seg1', 'seg2', 'seg3', 'seg4', 'seg5', 'seg6', 'seg7', 'seg8'],
      common: 'anode',
      digitOhms: 5,
      peak: () => TM_GRID_AMPS,
    }),
  program(io, scan) {
    const core = new Tm1637();
    const tick = io.timer();
    const scansKeys = io.connected('k1') || io.connected('k2');
    let slot = 0;
    let seen = 0xff;
    let key = 0xff;
    const show = (): void => {
      if (slot < 6) {
        scan.digit = core.on ? slot : -1;
        scan.segments = core.on ? (core.digits[slot] as number) : 0;
        scan.duty = core.duty;
      } else {
        // Tuş taraması: haneler kapalı, segmentler sırayla alçak; basılı tuş K1/K2'yi alçağa çeker.
        scan.digit = -1;
        scan.segments = 1 << (slot - 6);
        scan.duty = 1;
      }
    };
    io.attach(tm1637Port(io, core, () => key, show));
    return {
      reset() {
        core.reset();
        slot = 0;
        seen = 0xff;
        key = 0xff;
        show();
      },
      step() {
        if (tick.due()) {
          if (slot >= 6) {
            if (io.low('k1')) seen = 0xf7 - (slot - 6);
            else if (io.low('k2')) seen = 0xef - (slot - 6);
          }
          slot++;
          if (slot >= (scansKeys ? 14 : 6)) {
            slot = 0;
            key = seen;
            seen = 0xff;
          }
          show();
        }
        if ((core.on || scansKeys) && !tick.active) tick.start(slot < 6 ? 1 / (6 * io.number('scanRate')) : 40e-6);
      },
      describe: () => ({ displayOn: core.on, brightness: core.level, keyCode: key }),
    };
  },
});

const tm1637Module = chip<Drawn>({
  id: 'tm1637-module',
  aliases: ['tm1637-4-digit-display'],
  tr: '4 haneli gösterge modülü (TM1637)',
  en: '4-digit display module (TM1637)',
  category: 'display',
  pins: 'clk=scl:i+ dio=sda:c+ vcc=vdd:p gnd:g',
  supply: [3.3, 5, 1.5e-3],
  logic: { pull: 10e3, ohms: 80 },
  limits: [
    'Tarama tek tek üretilmez: görüntü yazmaçlardan, besleme akımı yanan LED sayısından hesaplanır.',
    'İkinci hanenin nokta biti (bit 7) saat göstergesindeki iki noktayı yakar.',
  ],
  check: 'TM1637Display kütüphanesiyle sayı, iki nokta ve parlaklık denendi.',
  tests: TESTS,
  build: (p) => variableLoad(p, 'vcc', 'gnd'),
  program(io, drawn) {
    const core = new Tm1637();
    const read = () =>
      digitView([0, 1, 2, 3].map((digit) => tmLevels(core.on ? (core.digits[digit] as number) & 0x7f : 0)), visible(core.duty));
    const colon = (): boolean => core.on && ((core.digits[1] as number) & 0x80) !== 0;
    const refresh = (): void => {
      let lit = 0;
      if (core.on) for (let digit = 0; digit < 4; digit++) for (let bits = core.digits[digit] as number; bits !== 0; bits &= bits - 1) lit++;
      drawn.amps = (lit * TM_GRID_AMPS * core.duty) / 6;
    };
    io.attach(tm1637Port(io, core, () => 0xff, refresh));
    return {
      reset() {
        core.reset();
        refresh();
      },
      describe: () => ({ displayOn: core.on, brightness: core.level, characters: read().text, colon: colon() }),
      visual: () => ({ segments: { ...read().segments, colon: colon() ? visible(core.duty) : 0 } }),
    };
  },
});

/* ------------------------------------------------------------------ */
/* Adreslenebilir LED'ler                                                */
/* ------------------------------------------------------------------ */

const WS2811_AMPS = 18.5e-3;

const ws2811 = chip<Uint8Array>({
  id: 'ws2811',
  tr: 'Adreslenebilir üç kanallı LED sürücü (WS2811)',
  en: 'Addressable three-channel LED driver (WS2811)',
  category: 'digital-ic',
  pins: 'outr=r:a? outg=g:a? outb=b:a? gnd:g do=dout:o din=di:i set:i- vdd=vcc:p',
  supply: [3.5, 5, 1e-3],
  limits: [
    'Her çıkış, 256 kademeli PWM’in ortalaması olan 0–18,5 mA akım çeker; 400 Hz’lik PWM dalgası üretilmez.',
    'Hızlı ve yavaş kip (SET) aynı eşikle çözülür: 0,56 µs’den uzun darbe 1’dir.',
  ],
  check: 'Çıkış akımları ve zincirde ikinci yongaya aktarılan bitler denendi.',
  tests: TESTS,
  build(p) {
    const levels = new Uint8Array(3);
    const outputs = ['outr', 'outg', 'outb'].map((name, index) => ({ name, index, ramp: new Ramp(EDGE) })).filter(({ name }) => p.connected(name));
    if (outputs.length > 0 && p.connected('gnd')) {
      p.f(
        'outputs',
        'led-sink',
        ['gnd', ...outputs.map(({ name }) => name)],
        () => ({
          currents(f) {
            outputs.forEach(({ ramp }, index) => {
              const pin = index + 1;
              f.flow(pin, 0, WS2811_AMPS * f.level(ramp) * Math.tanh(softplus(f.v(pin, 0), 0.05) / 0.2));
              f.resistor(pin, 0, 10e6);
            });
          },
          update(_volts, time, immediate) {
            let changed = false;
            for (const { ramp, index } of outputs) changed = ramp.go((levels[index] as number) / 255, time, immediate) || changed;
            return changed;
          },
          ramps: outputs.map(({ ramp }) => ramp),
        }),
      );
    }
    return levels;
  },
  program(io, levels) {
    servePixels(io, { din: 'din', dout: 'do', bytes: 3, latch: (data) => levels.set(data.subarray(0, 3)) });
    return {
      reset: () => void levels.fill(0),
      describe: () => ({ red: levels[0] as number, green: levels[1] as number, blue: levels[2] as number }),
    };
  },
});

const LED_IDLE_AMPS = 0.6e-3;

const ws2812b = chip<Drawn>({
  id: 'ws2812b',
  aliases: ['ws2812', 'neopixel', 'sk6812', 'ws2812b-strip'],
  tr: 'Adreslenebilir RGB LED (WS2812B / SK6812)',
  en: 'Addressable RGB LED (WS2812B / SK6812)',
  category: 'display',
  pins: 'vdd=5v|5vdc|vcc|vp:p gnd=vss|g|n:g din=di|in:i dout=do|out:o',
  supply: [3.5, 5, LED_IDLE_AMPS],
  // V5 sürümü: V_IL = 0,7 V, V_IH = 2,7 V (5 V beslemede).
  logic: { vil: 0.14, vih: 0.54 },
  params: [
    numberParam('leds', '', 'Zincirdeki LED sayısı (halka, çubuk ve şeritler için).', { default: 1, min: 1, max: 256 }),
    numberParam('channelCurrent', 'A', 'Bir renk kanalının tam parlaklıktaki akımı.', { default: 12e-3, min: 0, max: 40e-3 }),
  ],
  limits: [
    'Renk kanalları ortalama akımla modellenir: \\( I = N_{LED}\\,(0{,}6\\,\\text{mA}) + \\sum I_{kanal}\\,d/255 \\); PWM dalgası üretilmez.',
    'Veri sırası yeşil–kırmızı–mavidir. 3,3 V’luk kartla 5 V beslemede çalışır (V_IH = 2,7 V), eski WS2812 sürümleri 3,5 V ister.',
    'SK6812’nin dört kanallı (RGBW) türü modellenmez.',
  ],
  check: 'Bit zamanlaması, zincirleme, çekilen akım ve 50 µs sıfırlama aralığı denendi.',
  tests: TESTS,
  build: (p) => variableLoad(p, 'vdd', 'gnd'),
  program(io, drawn) {
    const leds = Math.round(clamp(io.number('leds'), 1, 256));
    const data = new Uint8Array(3 * leds);
    const screen = new Screen(leds, 1, 'rgb');
    const pixels = new Uint8Array(3 * leds);
    let changed = true;
    const refresh = (): void => {
      let sum = 0;
      for (const value of data) sum += value;
      drawn.amps = (leds - 1) * LED_IDLE_AMPS + (sum / 255) * io.number('channelCurrent');
      changed = true;
    };
    servePixels(io, {
      din: 'din',
      dout: 'dout',
      bytes: data.length,
      latch(bytes) {
        data.set(bytes.subarray(0, data.length));
        refresh();
      },
    });
    return {
      reset() {
        data.fill(0);
        refresh();
      },
      describe() {
        const lit = data.reduce((count, _, index) => count + (index % 3 === 0 && (data[index] || data[index + 1] || data[index + 2]) ? 1 : 0), 0);
        return { leds, litLeds: lit, red: data[1] as number, green: data[0] as number, blue: data[2] as number };
      },
      visual() {
        const rgb = { r: (data[1] as number) / 255, g: (data[0] as number) / 255, b: (data[2] as number) / 255 };
        if (leds === 1) return { rgb, ledIntensity: Math.max(rgb.r, rgb.g, rgb.b) };
        const view = screen.image(changed, () => {
          for (let led = 0; led < leds; led++) {
            pixels[3 * led] = data[3 * led + 1] as number;
            pixels[3 * led + 1] = data[3 * led] as number;
            pixels[3 * led + 2] = data[3 * led + 2] as number;
          }
          return pixels;
        });
        changed = false;
        return { screen: view };
      },
    };
  },
});

export const DISPLAY_DRIVER_MODELS: ComponentSimulationModel[] = [max7219, digitModule, matrixModule, tm1637, tm1637Module, ws2811, ws2812b];
