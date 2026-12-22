/**
 * Dönüştürücüler: paralel ve seri analog-dijital çeviriciler, dijital-analog çeviriciler, yük hücresi yükselteci
 * ve akım ölçen I²C yongaları. Hepsi gerçek veri yolu düzeyinde çalışır; kayıtlar veri sayfalarındaki gibidir.
 */

import { serveI2c, wordRegisterTarget } from '../../digital/protocols/i2c.ts';
import { frameTarget, serveSpi } from '../../digital/protocols/spi.ts';
import type { SpiTarget } from '../../digital/buses.ts';
import type { ChipIo } from '../../digital/chipDevice.ts';
import type { ComponentSimulationModel, ParameterSpec } from '../types.ts';
import { smoothStep } from '../elements/functional.ts';
import { clamp, numberParam } from './helpers.ts';
import { chip, part } from './part.ts';

const TESTS = ['tests/models/converters.test.ts'];
const NONLINEARITY = 'Doğrusallık hatası, gürültü ve giriş örnekleme kondansatörünün yüklemesi modellenmez: dönüşüm idealdir.';

/** Bacak gerilimini okur; bağlı olmayan bacak 0 V sayılır. */
export function probe(io: ChipIo, pin: string): () => number {
  const read = io.sense(pin);
  return () => {
    const volts = read();
    return Number.isFinite(volts) ? volts : 0;
  };
}

/** Bağlı değilse yedek değeri veren gerilim okuyucusu (açık bırakılabilen referans uçları). */
export function probeOr(io: ChipIo, pin: string, fallback: () => number): () => number {
  const read = probe(io, pin);
  return () => (io.connected(pin) ? read() : fallback());
}

/** İkiye tümleyen değeri `bits` bitlik alana sığdırır. */
export const twos = (value: number, bits: number): number => {
  const half = 2 ** (bits - 1);
  return (clamp(Math.round(value), -half, half - 1) + 2 ** bits) % 2 ** bits;
};

export const signed = (value: number, bits: number): number => (value >= 2 ** (bits - 1) ? value - 2 ** bits : value);

/* ------------------------------------------------------------------ */
/* Seri ADC'ler                                                          */
/* ------------------------------------------------------------------ */

interface SerialAdcOptions {
  /** Dönüşümden önce başlangıç biti beklenir. */
  start: boolean;
  configBits: number;
  /** Ayar bitlerinden sonra, sıfır bitinden önceki boş saat sayısı. */
  idle: number;
  bits: number;
  convert(config: number): number;
  /** En anlamsız bit önce gönderilen ikinci kopya. */
  mirrored(config: number): boolean;
}

function serialAdc(options: SerialAdcOptions): SpiTarget {
  const { start, configBits, idle, bits } = options;
  let started = false;
  let received = 0;
  let config = 0;
  let position = -1;
  let result = 0;
  const begin = (): void => {
    result = options.convert(config);
    position = 0;
  };
  return {
    select() {
      started = !start;
      received = 0;
      config = 0;
      position = -1;
      if (started && configBits === 0) begin();
    },
    clock(mosi) {
      if (position >= 0) {
        position++;
      } else if (!started) {
        started = mosi === 1;
      } else {
        config = (config << 1) | mosi;
        if (++received === configBits) begin();
      }
    },
    miso() {
      const index = position < 0 ? -1 : position - idle;
      if (index < 0) return -1;
      if (index === 0) return 0;
      if (index <= bits) return ((result >> (bits - index)) & 1) as 0 | 1;
      const mirrored = index - bits;
      return options.mirrored(config) && mirrored < bits ? (((result >> mirrored) & 1) as 0 | 1) : 0;
    },
  };
}

function multiChannelAdc(modelId: string, channels: 2 | 4 | 8, bits: 10 | 12): ComponentSimulationModel {
  const two = channels === 2;
  return chip({
    id: modelId,
    tr: `${channels} kanallı ${bits} bit SPI ADC`,
    en: `${channels}-channel ${bits}-bit SPI ADC`,
    category: 'mixed-signal',
    pins: two
      ? 'ncs_shdn=cs|ncs:i ch0..1:a vss=gnd:g din:i dout:z clk:i vdd_vref=vdd|vcc:p'
      : `ch0..${channels - 1}:a dgnd=gnd|vss:g ncs_shdn=cs|ncs:i din:i dout:z clk:i agnd:a? vref:a vdd=vcc:p`,
    supply: [2.7, 5, 400e-6],
    params: [],
    limits: [NONLINEARITY, 'Örnek, ayar bitlerinin sonuncusunda alınır; en yüksek saat hızı denetlenmez.'],
    check: 'Bilinen gerilimlerde kod: tek uçlu ve fark girişleri, Arduino programıyla okuma',
    tests: TESTS,
    program(io) {
      const inputs = Array.from({ length: channels }, (_, index) => probe(io, `ch${index}`));
      const reference = two ? () => io.supply() : probe(io, 'vref');
      let code = 0;
      let channel = 0;
      serveSpi(
        io,
        { sck: 'clk', mosi: 'din', miso: 'dout', cs: 'ncs_shdn' },
        serialAdc({
          start: true,
          configBits: two ? 3 : 4,
          idle: two ? 0 : 1,
          bits,
          mirrored: (config) => two && (config & 1) === 0,
          convert(config) {
            const single = two ? (config & 4) !== 0 : (config & 8) !== 0;
            const select = two ? (config >> 1) & 1 : config & (channels - 1);
            channel = select;
            const plus = (inputs[select] as () => number)();
            const minus = single ? 0 : (inputs[select ^ 1] as () => number)();
            const full = reference();
            code = full <= 0 ? 0 : clamp(Math.floor(((plus - minus) / full) * 2 ** bits + 1e-6), 0, 2 ** bits - 1);
            return code;
          },
        }),
      );
      return { reset: () => void (code = 0), describe: () => ({ code, channel }) };
    },
  });
}

const mcp3201 = chip({
  id: 'mcp3201',
  tr: 'Tek kanallı 12 bit SPI ADC',
  en: 'Single-channel 12-bit SPI ADC',
  category: 'mixed-signal',
  pins: 'vref:a inp:a inn:a vss=gnd:g ncs_shdn=cs|ncs:i dout:z clk:i vdd=vcc:p',
  supply: [2.7, 5, 300e-6],
  limits: [NONLINEARITY],
  check: 'Fark girişinin kodu ve ters sıralı ikinci kopya',
  tests: TESTS,
  program(io) {
    const [plus, minus, reference] = [probe(io, 'inp'), probe(io, 'inn'), probe(io, 'vref')];
    let code = 0;
    serveSpi(
      io,
      { sck: 'clk', miso: 'dout', cs: 'ncs_shdn' },
      serialAdc({
        start: false,
        configBits: 0,
        idle: 2,
        bits: 12,
        mirrored: () => true,
        convert() {
          const full = reference();
          code = full <= 0 ? 0 : clamp(Math.floor(((plus() - minus()) / full) * 4096 + 1e-6), 0, 4095);
          return code;
        },
      }),
    );
    return { reset: () => void (code = 0), describe: () => ({ code }) };
  },
});

const adc0832 = chip({
  id: 'adc0832',
  tr: 'İki kanallı 8 bit seri ADC',
  en: 'Two-channel 8-bit serial ADC',
  category: 'mixed-signal',
  pins: 'ncs=cs:i ch0..1:a gnd:g di:i do=dout:z clk:i vcc_vref=vcc|vdd:p',
  supply: [4.5, 5, 2.5e-3],
  logic: { vil: 0.16, vih: 0.4 },
  limits: [NONLINEARITY],
  check: 'İki kanalın kodu ve ters sıralı ikinci kopya',
  tests: TESTS,
  program(io) {
    const inputs = [probe(io, 'ch0'), probe(io, 'ch1')];
    let code = 0;
    serveSpi(
      io,
      { sck: 'clk', mosi: 'di', miso: 'do', cs: 'ncs' },
      serialAdc({
        start: true,
        configBits: 2,
        idle: 0,
        bits: 8,
        mirrored: () => true,
        convert(config) {
          const plus = (inputs[config & 1] as () => number)();
          const minus = (config & 2) !== 0 ? 0 : (inputs[(config & 1) ^ 1] as () => number)();
          code = clamp(Math.floor(((plus - minus) / Math.max(io.supply(), 1e-3)) * 256 + 1e-6), 0, 255);
          return code;
        },
      }),
    );
    return { reset: () => void (code = 0), describe: () => ({ code }) };
  },
});

const tlc549 = chip({
  id: 'tlc549',
  aliases: ['tlc548'],
  tr: 'Tek kanallı 8 bit seri ADC',
  en: 'Single-channel 8-bit serial ADC',
  category: 'mixed-signal',
  pins: 'refp:a analog_in=ain:a refn:a gnd:g ncs=cs:i data_out=dout:z i_o_clock=clk:i vcc:p',
  supply: [3, 5, 1.9e-3],
  limits: [NONLINEARITY, 'Okunan bayt bir önceki dönüşümün sonucudur (gerçek yongadaki gibi); açılıştan sonraki ilk okuma 0 verir.'],
  check: 'İkinci okumada giriş geriliminin kodu',
  tests: TESTS,
  program(io) {
    const [input, high, low] = [probe(io, 'analog_in'), probe(io, 'refp'), probe(io, 'refn')];
    let result = 0;
    let output = 0;
    let position = 0;
    serveSpi(
      io,
      { sck: 'i_o_clock', miso: 'data_out', cs: 'ncs' },
      {
        select() {
          position = 0;
          output = result;
        },
        clock() {
          if (++position !== 8) return;
          const span = high() - low();
          result = span <= 0 ? 0 : clamp(Math.floor(((input() - low()) / span) * 256 + 1e-6), 0, 255);
        },
        miso: () => (position < 8 ? (((output >> (7 - position)) & 1) as 0 | 1) : 0),
      },
    );
    return {
      reset() {
        result = 0;
        output = 0;
        position = 0;
      },
      describe: () => ({ code: result }),
    };
  },
});

/* ------------------------------------------------------------------ */
/* Paralel ADC'ler                                                       */
/* ------------------------------------------------------------------ */

const adc0804 = chip({
  id: 'adc0804',
  aliases: ['adc0803', 'adc0801'],
  tr: '8 bit paralel ADC',
  en: '8-bit parallel ADC',
  category: 'mixed-signal',
  pins: 'ncs=cs:i nrd=rd:i nwr=wr:i clk_in:a? nintr=intr:o vinp:a vinn:a agnd:a? vref_2:a? dgnd=gnd:g db0..7=d0..7:z clk_r:a? vcc:p',
  supply: [4.5, 5, 1.5e-3],
  logic: { vil: 0.16, vih: 0.4 },
  params: [numberParam('conversionTime', 's', 'Dönüşüm süresi (640 kHz saatle yaklaşık 110 µs).', { default: 110e-6, min: 1e-6 })],
  limits: [
    NONLINEARITY,
    'CLK IN / CLK R uçlarındaki RC salıngacı çözülmez: dönüşüm süresi parametreden gelir.',
    'Açılışta ~INTR düşük başlar; ~WR–~INTR bağlantısıyla kendi kendine çalışan devre dışarıdan tetik istemeden döner.',
  ],
  check: 'Tek dönüşüm ve kendi kendine çalışan bağlantıda kod',
  tests: TESTS,
  program(io) {
    const [plus, minus] = [probe(io, 'vinp'), probe(io, 'vinn')];
    const half = probeOr(io, 'vref_2', () => io.supply() / 2);
    const conversion = io.timer();
    let code = 0;
    let busy = false;
    let armed = false;
    return {
      reset() {
        code = 0;
        busy = false;
        armed = false;
        io.set('nintr', false);
      },
      step() {
        const selected = io.low('ncs');
        const writing = selected && io.low('nwr');
        const reading = selected && io.low('nrd');
        if (writing) {
          armed = true;
          busy = false;
          conversion.stop();
          io.set('nintr', true);
        } else if (armed) {
          armed = false;
          busy = true;
          conversion.start(io.number('conversionTime'));
        }
        if (conversion.due() && busy) {
          busy = false;
          const full = 2 * half();
          code = full <= 0 ? 0 : clamp(Math.round(((plus() - minus()) / full) * 256), 0, 255);
          io.set('nintr', false);
        } else if (selected && io.fell('nrd')) {
          io.set('nintr', true);
        }
        for (let bit = 0; bit < 8; bit++) {
          if (reading) io.set(`db${bit}`, ((code >> bit) & 1) === 1);
          else io.release([`db${bit}`]);
        }
      },
      describe: () => ({ code, busy }),
    };
  },
});

const adc0809 = chip({
  id: 'adc0809',
  aliases: ['adc0808'],
  tr: '8 kanallı 8 bit paralel ADC',
  en: '8-channel 8-bit parallel ADC',
  category: 'mixed-signal',
  pins: 'in0..7:a start:i eoc:o oe:i clock=clk:i vcc:p vrefp:a gnd:g vrefn:a d0..7:z ale:i add_c=c:i add_b=b:i add_a=a:i',
  supply: [4.5, 5, 300e-6],
  limits: [NONLINEARITY, 'Dönüşüm, START düştükten sonraki 64 saat darbesinde biter; örnek o anda alınır.'],
  check: 'Adresle seçilen kanalın kodu, EOC süresi',
  tests: TESTS,
  program(io) {
    const inputs = Array.from({ length: 8 }, (_, index) => probe(io, `in${index}`));
    const [high, low] = [probe(io, 'vrefp'), probe(io, 'vrefn')];
    let channel = 0;
    let code = 0;
    let remaining = 0;
    let armed = false;
    return {
      reset() {
        channel = 0;
        code = 0;
        remaining = 0;
        armed = false;
        io.set('eoc', true);
      },
      step() {
        if (io.rose('ale') || (io.settling && io.high('ale'))) channel = io.num(['add_a', 'add_b', 'add_c']) & 7;
        if (io.high('start')) {
          armed = true;
          remaining = 0;
        } else if (armed) {
          armed = false;
          remaining = 64;
          io.set('eoc', false);
        } else if (remaining > 0 && io.rose('clock') && --remaining === 0) {
          const span = high() - low();
          const volts = (inputs[channel] as () => number)() - low();
          code = span <= 0 ? 0 : clamp(Math.round((volts / span) * 256), 0, 255);
          io.set('eoc', true);
        }
        for (let bit = 0; bit < 8; bit++) {
          if (io.high('oe')) io.set(`d${bit}`, ((code >> bit) & 1) === 1);
          else io.release([`d${bit}`]);
        }
      },
      describe: () => ({ code, channel, busy: remaining > 0 }),
    };
  },
});

/* ------------------------------------------------------------------ */
/* I²C ADC'ler                                                           */
/* ------------------------------------------------------------------ */

const FULL_SCALE = [6.144, 4.096, 2.048, 1.024, 0.512, 0.256, 0.256, 0.256];
const MUX: readonly (readonly [number, number])[] = [[0, 1], [0, 3], [1, 3], [2, 3], [0, -1], [1, -1], [2, -1], [3, -1]];

/** Adres ucunun bağlandığı yere göre 0 (GND), 1 (besleme), 2 (SDA) ya da 3 (SCL). */
export function addressStrap(io: ChipIo, pin: string): number {
  const net = io.net(pin);
  if (net >= 0 && net === io.net('sda')) return 2;
  if (net >= 0 && net === io.net('scl')) return 3;
  return io.high(pin) ? 1 : 0;
}

function ads1x15(modelId: string, bits: 12 | 16, rates: readonly number[]): ComponentSimulationModel {
  const shift = 16 - bits;
  return chip({
    id: modelId,
    tr: `4 kanallı ${bits} bit I²C ADC`,
    en: `4-channel ${bits}-bit I²C ADC`,
    category: 'mixed-signal',
    pins: 'addr:i- alert_rdy=alert|alrt|rdy:d gnd:g ain0..3=a0..3:a vdd=vcc|v:p sda:c scl:c',
    supply: [2, 3.3, 150e-6],
    limits: [NONLINEARITY, 'Adres ADDR ucuyla seçilir (GND 0x48, VDD 0x49, SDA 0x4A, SCL 0x4B); açık bırakılırsa 0x48.'],
    check: 'Tek uçlu ve fark ölçümünde kod, Adafruit_ADS1X15 kitaplığıyla okuma',
    tests: TESTS,
    program(io) {
      const inputs = [0, 1, 2, 3].map((index) => probe(io, `ain${index}`));
      const conversion = io.timer();
      const pulse = io.timer();
      let config = 0x8583;
      let result = 0;
      let low = 0x8000;
      let high = 0x7fff;
      let busy = false;
      let asserted = false;
      let streak = 0;
      const period = (): number => 1 / (rates[(config >> 5) & 7] as number);
      const measure = (): void => {
        const [plus, minus] = MUX[(config >> 12) & 7] as readonly [number, number];
        const limit = (volts: number): number => clamp(volts, -0.3, io.supply() + 0.3);
        const volts = limit((inputs[plus] as () => number)()) - (minus < 0 ? 0 : limit((inputs[minus] as () => number)()));
        const full = FULL_SCALE[(config >> 9) & 7] as number;
        result = (twos((volts / full) * 2 ** (bits - 1), bits) << shift) & 0xffff;
      };
      const alarm = (): void => {
        const mode = config & 3;
        if (mode === 3) {
          asserted = false;
        } else if ((high & 0x8000) !== 0 && (low & 0x8000) === 0) {
          asserted = true;
          if ((config & 0x100) === 0) pulse.start(8e-6);
        } else {
          const value = signed(result, 16);
          const above = value > signed(high, 16);
          const below = value < signed(low, 16);
          const window = (config & 0x10) !== 0;
          const triggered = above || (window && below);
          const cleared = window ? !above && !below : below;
          streak = triggered ? streak + 1 : 0;
          if (triggered && streak >= [1, 2, 4][mode]!) asserted = true;
          else if (cleared && (config & 4) === 0) asserted = false;
        }
      };
      const show = (): void => io.set('alert_rdy', (config & 8) !== 0 ? asserted : !asserted);
      serveI2c(
        io,
        wordRegisterTarget({
          address: () => 0x48 + addressStrap(io, 'addr'),
          read(register) {
            if (register === 0) {
              if ((config & 4) !== 0) asserted = false;
              return result;
            }
            if (register === 1) return (config & 0x7fff) | (busy && (config & 0x100) !== 0 ? 0 : 0x8000);
            return register === 2 ? low : high;
          },
          write(register, value) {
            if (register === 2) low = value;
            else if (register === 3) high = value;
            else if (register === 1) {
              config = value;
              if ((value & 0x100) === 0 || (value & 0x8000) !== 0) {
                busy = true;
                if ((high & 0x8000) !== 0) asserted = false;
                conversion.start(period());
              }
            }
          },
        }),
      );
      return {
        reset() {
          config = 0x8583;
          result = 0;
          low = 0x8000;
          high = 0x7fff;
          busy = false;
          asserted = false;
          streak = 0;
        },
        step() {
          if (pulse.due()) asserted = false;
          if (conversion.due() && busy) {
            measure();
            alarm();
            if ((config & 0x100) !== 0) busy = false;
            else conversion.again(period());
          }
          show();
        },
        describe: () => ({ code: signed(result, 16) >> shift, config, busy }),
      };
    },
  });
}

const pcf8591 = chip({
  id: 'pcf8591',
  tr: '4 kanallı 8 bit I²C ADC ve DAC',
  en: '4-channel 8-bit I²C ADC and DAC',
  category: 'mixed-signal',
  pins: 'ain0..3:a a0..2:i- vss=gnd:g sda:c scl:c osc:n ext:n agnd:a? vref:a aout:a vdd=vcc:p',
  supply: [2.5, 5, 450e-6],
  limits: [NONLINEARITY, 'Okunan ilk bayt bir önceki dönüşümün sonucudur (açılışta 0x80), gerçek yongadaki gibi.'],
  check: 'Kanal kodları, kendiliğinden artan kanal ve AOUT gerilimi',
  tests: TESTS,
  program(io) {
    const inputs = [0, 1, 2, 3].map((index) => probe(io, `ain${index}`));
    const [ground, reference] = [probe(io, 'agnd'), probe(io, 'vref')];
    const output = io.source('aout');
    let control = 0;
    let dac = 0;
    let previous = 0x80;
    let channel = 0;
    let received = 0;
    const span = (): number => reference() - ground();
    const code = (plus: number, minus: number | null): number => {
      const full = span();
      if (full <= 0) return 0;
      const volts = (inputs[plus] as () => number)();
      if (minus === null) return clamp(Math.floor(((volts - ground()) / full) * 256 + 1e-6), 0, 255);
      return twos(((volts - (inputs[minus] as () => number)()) / full) * 256, 8);
    };
    const convert = (): number => {
      const mode = (control >> 4) & 3;
      if (mode === 0) return code(channel, null);
      if (mode === 1) return code(Math.min(channel, 2), 3);
      if (mode === 2) return channel < 2 ? code(channel, null) : code(2, 3);
      return channel === 0 ? code(0, 1) : code(2, 3);
    };
    serveI2c(io, {
      matches: (address) => address === 0x48 + (io.num(['a0', 'a1', 'a2']) & 7),
      start(read) {
        received = 0;
        if (read) channel = control & 3;
      },
      write(byte) {
        if (received++ === 0) {
          control = byte;
          channel = byte & 3;
        } else {
          dac = byte;
        }
      },
      read() {
        const value = previous;
        previous = convert();
        if ((control & 4) !== 0) channel = (channel + 1) % [4, 3, 3, 2][(control >> 4) & 3]!;
        return value;
      },
    });
    return {
      reset() {
        control = 0;
        dac = 0;
        previous = 0x80;
        channel = 0;
        received = 0;
      },
      step: () => output.set((control & 0x40) === 0 ? null : ground() + (span() * dac) / 256, 100),
      describe: () => ({ control, dacCode: dac, code: previous }),
    };
  },
});

/* ------------------------------------------------------------------ */
/* DAC'lar                                                               */
/* ------------------------------------------------------------------ */

const mcp4725 = chip({
  id: 'mcp4725',
  tr: '12 bit I²C DAC',
  en: '12-bit I²C DAC',
  category: 'mixed-signal',
  pins: 'vout=out:a vss=gnd:g vdd=vcc:p sda:c scl:c a0:i-',
  supply: [2.7, 5, 210e-6],
  params: [numberParam('storedCode', '', 'EEPROM\'daki açılış kodu.', { default: 2048, min: 0, max: 4095 })],
  limits: ['Çıkış 1 Ω dirençli ideal bir kaynaktır; yerleşme süresi 6 µs yerine anlıktır.', 'EEPROM yazma süresi (25 ms) beklenmez.'],
  check: 'Hızlı ve olağan yazmada çıkış gerilimi',
  tests: TESTS,
  program(io) {
    const output = io.source('vout');
    let stored = clamp(Math.round(io.number('storedCode')), 0, 4095);
    let code = stored;
    let down = 0;
    let bytes: number[] = [];
    let readIndex = 0;
    serveI2c(io, {
      matches: (address) => address === (io.high('a0') ? 0x61 : 0x60),
      start() {
        bytes = [];
        readIndex = 0;
      },
      write(byte) {
        bytes.push(byte);
        const first = bytes[0] as number;
        if ((first & 0xc0) === 0) {
          if (bytes.length < 2) return;
          down = (first >> 4) & 3;
          code = ((first & 0x0f) << 8) | byte;
          bytes = [];
        } else if (bytes.length === 3) {
          down = (first >> 1) & 3;
          code = ((bytes[1] as number) << 4) | (byte >> 4);
          if ((first & 0x20) !== 0) stored = code;
          bytes = [];
        }
      },
      read() {
        const frame = [0xc0 | (down << 1), code >> 4, (code & 0x0f) << 4, stored >> 8, stored & 0xff];
        return frame[readIndex++ % 5] as number;
      },
    });
    return {
      reset() {
        code = stored;
        down = 0;
        bytes = [];
      },
      step() {
        if (down === 0) output.set((io.supply() * code) / 4096, 1);
        else output.set(0, [1, 1e3, 100e3, 500e3][down]);
      },
      describe: () => ({ code, storedCode: stored, powerDown: down !== 0 }),
    };
  },
});

function spiDac(modelId: string, outputs: 1 | 2, internal: boolean): ComponentSimulationModel {
  const names = outputs === 1 ? ['vout'] : ['vouta', 'voutb'];
  const references = internal ? [] : outputs === 1 ? ['vref'] : ['vrefa', 'vrefb'];
  return chip({
    id: modelId,
    tr: `${outputs === 1 ? 'Tek' : 'Çift'} çıkışlı 12 bit SPI DAC`,
    en: `${outputs === 1 ? 'Single' : 'Dual'} 12-bit SPI DAC`,
    category: 'mixed-signal',
    pins: [
      'vdd=vcc:p ncs=cs:i sck=clk:i sdi=din|mosi:i nldac=ldac:i',
      outputs === 2 && !internal ? 'nshdn=shdn:i+' : '',
      `${internal ? 'vss' : 'avss'}=gnd${internal ? '' : '|vss'}:g`,
      ...references.map((name) => `${name}:a`),
      ...names.map((name) => `${name}:a`),
    ].join(' '),
    supply: [2.7, 5, 350e-6],
    limits: ['Çıkış 1 Ω dirençli ideal bir kaynaktır, beslemeyle sınırlıdır; yerleşme süresi modellenmez.'],
    check: 'Kod, kazanç ve LDAC davranışına göre çıkış gerilimi',
    tests: TESTS,
    program(io) {
      const ports = names.map((name) => io.source(name));
      const sources = references.map((name) => probe(io, name));
      let pending: number[] = [];
      let active: number[] = [];
      serveSpi(
        io,
        { sck: 'sck', mosi: 'sdi', cs: 'ncs' },
        frameTarget((value, bits) => {
          if (bits < 16) return;
          const word = value & 0xffff;
          pending[outputs === 2 ? word >> 15 : 0] = word;
        }),
      );
      const volts = (word: number, index: number): number | null => {
        if ((word & 0x1000) === 0) return null;
        const full = internal ? 2.048 : (sources[index] as () => number)();
        const gain = (word & 0x2000) === 0 ? 2 : 1;
        return clamp((full * gain * (word & 0xfff)) / 4096, 0, io.supply());
      };
      return {
        reset() {
          pending = names.map(() => 0);
          active = names.map(() => 0);
        },
        step() {
          if (io.low('nldac') && io.high('ncs')) active = [...pending];
          const shutdown = outputs === 2 && !internal && io.low('nshdn');
          for (const [index, port] of ports.entries()) {
            port.set(shutdown ? null : volts(active[index] as number, index), 1);
          }
        },
        describe: () => Object.fromEntries(active.map((word, index) => [outputs === 1 ? 'code' : `code${'AB'[index]}`, word & 0xfff])),
      };
    },
  });
}

const tlc5615 = chip({
  id: 'tlc5615',
  tr: '10 bit seri DAC',
  en: '10-bit serial DAC',
  category: 'mixed-signal',
  pins: 'din:i sclk=sck|clk:i ncs=cs:i dout:o agnd=gnd:g refin=ref:a out=vout:a vdd=vcc:p',
  supply: [4.5, 5, 350e-6],
  limits: ['Çıkış 1 Ω dirençli ideal bir kaynaktır, beslemeyle sınırlıdır; yerleşme süresi modellenmez.'],
  check: 'V_OUT = 2·V_REF·kod/1024',
  tests: TESTS,
  program(io) {
    const reference = probe(io, 'refin');
    const output = io.source('out');
    let shift = 0;
    let code = 0;
    serveSpi(
      io,
      { sck: 'sclk', mosi: 'din', cs: 'ncs' },
      {
        clock: (mosi) => void (shift = ((shift << 1) | mosi) & 0xffff),
        miso: () => -1,
        deselect: () => void (code = (shift >> 2) & 0x3ff),
      },
    );
    return {
      reset() {
        shift = 0;
        code = 0;
      },
      step() {
        if (io.low('ncs') && io.fell('sclk')) io.set('dout', ((shift >> 15) & 1) === 1);
        output.set(clamp((2 * reference() * code) / 1024, 0, io.supply() - 0.02), 1);
      },
      describe: () => ({ code }),
    };
  },
});

const dac0808 = part({
  id: 'dac0808',
  aliases: ['dac0800', 'mc1408'],
  tr: '8 bit akım çıkışlı DAC',
  en: '8-bit current-output DAC',
  category: 'mixed-signal',
  pins: 'gnd:g vee:a io=iout:a a1=a1_msb:a a2..7:a a8=a8_lsb:a vcc:p vrefp:a vrefn:a comp:a?',
  params: [numberParam('threshold', 'V', 'Dijital giriş eşiği.', { default: 1.4, min: 0.1 })],
  limits: ['Çıkış akımı I_REF·kod/256 olarak V_EE\'ye çekilir; yerleşme süresi ve doğrusallık hatası modellenmez.'],
  check: 'Kod ve referans akımına göre çıkış akımı',
  tests: TESTS,
  build(p) {
    const inputs = Array.from({ length: 8 }, (_, index) => `a${index + 1}`);
    for (const name of [...inputs, 'vrefn', 'comp']) p.r(`bias_${name}`, name, 'gnd', 1e8);
    p.quiescent('vcc', 'vee', 10, 6e-3);
    const threshold = p.num('threshold');
    p.f('dac', 'dac0808', ['gnd', 'vee', 'io', 'vrefp', 'vrefn', ...inputs], (...nodes) => {
      const [gnd, vee, io, plus, minus, ...bits] = nodes as [number, number, number, number, number, ...number[]];
      return {
        currents(f) {
          const reference = Math.max(f.v(plus, minus), 0) / 10;
          f.flow(plus, vee, f.v(plus, minus) / 10);
          let weight = 0;
          for (const [index, bit] of bits.entries()) weight += smoothStep(f.v(bit, gnd) - threshold, 0.05) / 2 ** (index + 1);
          f.flow(io, vee, reference * weight * smoothStep(f.v(io, vee) - 0.5, 0.1));
        },
        state: (volts) => ({ referenceCurrent: Math.max((volts[plus] as number) - (volts[minus] as number), 0) / 10 }),
      };
    });
  },
});

/* ------------------------------------------------------------------ */
/* HX711: 24 bit yük hücresi yükselteci                                  */
/* ------------------------------------------------------------------ */

const HX711_LIMITS = [
  'Gürültü, sıfır kayması ve sıcaklık sürüklenmesi modellenmez; ilk dönüşümler gerçek yongadaki gibi yerleşme beklemez.',
  'Dönüşüm hızı RATE ucuyla 10 ya da 80 örnek/s seçilir.',
];

function hx711Program(io: ChipIo, excitation: () => number, fast: () => boolean) {
  const [aPlus, aMinus, bPlus, bMinus] = [probe(io, 'inap'), probe(io, 'inan'), probe(io, 'inbp'), probe(io, 'inbn')];
  const ready = io.timer();
  const sleep = io.timer();
  const finish = io.timer();
  let gain = 128;
  let pulses = 0;
  let value = 0;
  let shift = 0;
  let waiting = true;
  let down = false;
  const period = (): number => (fast() ? 1 / 80 : 1 / 10);
  const convert = (): void => {
    const volts = gain === 32 ? bPlus() - bMinus() : aPlus() - aMinus();
    const full = excitation();
    value = full <= 0 ? 0 : clamp(Math.round(((volts * gain) / (0.5 * full)) * 2 ** 23), -(2 ** 23), 2 ** 23 - 1);
  };
  const wake = (): void => {
    gain = 128;
    pulses = 0;
    waiting = true;
    down = false;
    io.set('dout', true);
    ready.start(period());
  };
  return {
    reset: wake,
    step() {
      if (ready.due() && !down) {
        if (pulses === 0) {
          convert();
          waiting = false;
          io.set('dout', false);
        }
        ready.again(period());
      }
      if (sleep.due() && io.high('pd_sck')) {
        down = true;
        io.set('dout', true);
      }
      if (io.rose('pd_sck')) {
        sleep.start(60e-6);
        if (waiting && pulses === 0) return;
        if (pulses === 0) shift = value < 0 ? value + 2 ** 24 : value;
        pulses++;
        if (pulses <= 24) {
          io.set('dout', Math.floor(shift / 2 ** (24 - pulses)) % 2 === 1);
        } else {
          io.set('dout', true);
          gain = pulses === 25 ? 128 : pulses === 26 ? 32 : 64;
        }
      } else if (io.fell('pd_sck')) {
        sleep.stop();
        if (down) {
          wake();
        } else if (pulses >= 24) {
          // Okuma bitti; sayaç bir sonraki dönüşümün hazır olmasıyla değil, saat susunca sıfırlanır.
          waiting = true;
          finish.start(20e-6);
        }
      }
      if (finish.due() && io.low('pd_sck')) pulses = 0;
    },
    describe: () => ({ value, gain, powerDown: down }),
  };
}

const hx711 = chip({
  id: 'hx711',
  tr: '24 bit yük hücresi yükselteci',
  en: '24-bit load cell amplifier',
  category: 'mixed-signal',
  pins: 'vsup:a? base:a? avdd:a vfb:a? agnd=gnd:g vbg:a? inan:a? inap:a? inbn:a? inbp:a? pd_sck=sck|clk:i- dout=dt|data:o xo:n xi:a? rate:i- dvdd=vcc|vdd:p',
  supply: [2.6, 5, 1.5e-3],
  limits: [...HX711_LIMITS, 'Dahili AVDD regülatörü (VSUP, BASE, VFB) çalıştırılmaz: AVDD ucuna besleme verilmelidir.'],
  check: 'Bilinen köprü geriliminde 24 bit değer, HX711 kitaplığıyla okuma',
  tests: TESTS,
  program: (io) => hx711Program(io, probe(io, 'avdd'), () => io.high('rate')),
});

const hx711Module = chip({
  id: 'hx711-module',
  tr: 'HX711 yük hücresi modülü',
  en: 'HX711 load cell module',
  category: 'sensor',
  pins: 'ep:a? en:a? inan=an:a? inap=ap:a? inbn=bn:a? inbp=bp:a? gnd:g dout=dt|data:o pd_sck=sck|clk:i- vcc=vdd:p',
  supply: [2.7, 5, 1.6e-3],
  params: [numberParam('excitationDrop', 'V', 'Besleme ile E+ arasındaki gerilim düşümü (kart üzerindeki regülatör).', { default: 0.7, min: 0, max: 2 })],
  limits: [...HX711_LIMITS, 'Modülün RATE ucu kart üzerinde GND\'dedir: 10 örnek/s.'],
  check: 'Yük hücresiyle birlikte 24 bit değer, HX711 kitaplığıyla okuma',
  tests: TESTS,
  build: (p) => p.r('return', 'en', 'gnd', 0.01),
  program(io) {
    const supply = io.source('ep');
    const excitation = (): number => Math.min(Math.max(io.supply() - io.number('excitationDrop'), 0), 4.3);
    const behavior = hx711Program(io, excitation, () => false);
    return {
      ...behavior,
      step() {
        supply.set(excitation(), 0.2);
        behavior.step();
      },
    };
  },
});

/* ------------------------------------------------------------------ */
/* I²C akım ve güç ölçerler                                              */
/* ------------------------------------------------------------------ */

const PRECISE = 'Ölçüm, yazmaç okunduğu anda alınır; ortalama alma ve dönüşüm süresi modellenmez.';

function powerMonitor(modelId: string, kind: 'ina219' | 'ina226', module: boolean): ComponentSimulationModel {
  const fine = kind === 'ina226';
  const params: ParameterSpec[] = module
    ? [numberParam('shuntResistance', 'Ω', 'Kart üzerindeki ölçü direnci.', { default: 0.1, min: 1e-4 })]
    : [];
  return chip({
    id: modelId,
    tr: `${kind.toUpperCase()} I²C akım ve güç ölçer${module ? ' modülü' : ''}`,
    en: `${kind.toUpperCase()} I²C current and power monitor${module ? ' module' : ''}`,
    category: 'mixed-signal',
    pins: `a1:i? a0:i? ${fine ? 'alert:d vbus:a? ' : ''}sda:c scl:c vs=vcc|vdd:p gnd:g inn=vinn:a? inp=vinp:a?`,
    supply: [fine ? 2.7 : 3, 3.3, fine ? 330e-6 : 700e-6],
    params,
    limits: [PRECISE, 'Kazanç ve bara aralığı yazmaçları ölçüm sınırını belirler; eşik uyarısı (ALERT) üretilmez.'],
    check: 'Bilinen ölçü direnci geriliminde akım, gerilim ve güç yazmaçları',
    tests: TESTS,
    build(p) {
      if (module) p.r('shunt', 'inp', 'inn', p.num('shuntResistance'));
      p.r('biasp', 'inp', 'gnd', 1e7);
      p.r('biasn', 'inn', 'gnd', 1e7);
    },
    program(io) {
      const [plus, minus] = [probe(io, 'inp'), probe(io, 'inn')];
      const bus = fine ? probeOr(io, 'vbus', minus) : minus;
      const initial = fine ? 0x4127 : 0x399f;
      let config = initial;
      let calibration = 0;
      let mask = 0;
      let limit = 0;
      const shunt = (): number => {
        const volts = plus() - minus();
        if (fine) return clamp(Math.round(volts / 2.5e-6), -32768, 32767);
        const range = 4000 * 2 ** ((config >> 11) & 3);
        return clamp(Math.round(volts / 10e-6), -range, range);
      };
      const busCode = (): number => {
        const volts = Math.max(bus(), 0);
        return fine ? clamp(Math.round(volts / 1.25e-3), 0, 32767) : clamp(Math.round(volts / 4e-3), 0, (config & 0x2000) !== 0 ? 8000 : 4000);
      };
      const current = (): number => clamp(Math.trunc((shunt() * calibration) / (fine ? 2048 : 4096)), -32768, 32767);
      serveI2c(
        io,
        wordRegisterTarget({
          address: () => 0x40 | (addressStrap(io, 'a1') << 2) | addressStrap(io, 'a0'),
          read(register) {
            switch (register) {
              case 0:
                return config;
              case 1:
                return twos(shunt(), 16);
              case 2:
                return fine ? busCode() : (busCode() << 3) | 2;
              case 3:
                return Math.min(Math.trunc((Math.abs(current()) * busCode()) / (fine ? 20000 : 5000)), 0xffff);
              case 4:
                return twos(current(), 16);
              case 5:
                return calibration;
              case 6:
                return mask | 8;
              case 7:
                return limit;
              case 0xfe:
                return 0x5449;
              case 0xff:
                return 0x2260;
              default:
                return 0;
            }
          },
          write(register, value) {
            if (register === 0) {
              const restart = (value & 0x8000) !== 0;
              config = restart ? initial : value;
              if (restart) calibration = 0;
            } else if (register === 5) calibration = fine ? value & 0x7fff : value & 0xfffe;
            else if (register === 6) mask = value;
            else if (register === 7) limit = value;
          },
        }),
      );
      return {
        reset() {
          config = initial;
          calibration = 0;
          mask = 0;
          limit = 0;
        },
        describe: () => ({ shuntVoltage: plus() - minus(), busVoltage: bus() }),
      };
    },
  });
}

export const CONVERTER_MODELS: ComponentSimulationModel[] = [
  multiChannelAdc('mcp3002', 2, 10),
  multiChannelAdc('mcp3004', 4, 10),
  multiChannelAdc('mcp3008', 8, 10),
  multiChannelAdc('mcp3202', 2, 12),
  multiChannelAdc('mcp3204', 4, 12),
  multiChannelAdc('mcp3208', 8, 12),
  mcp3201,
  adc0832,
  tlc549,
  adc0804,
  adc0809,
  ads1x15('ads1115', 16, [8, 16, 32, 64, 128, 250, 475, 860]),
  ads1x15('ads1015', 12, [128, 250, 490, 920, 1600, 2400, 3300, 3300]),
  pcf8591,
  mcp4725,
  spiDac('mcp4921', 1, false),
  spiDac('mcp4922', 2, false),
  spiDac('mcp4822', 2, true),
  tlc5615,
  dac0808,
  hx711,
  hx711Module,
  powerMonitor('ina219', 'ina219', false),
  powerMonitor('ina226', 'ina226', false),
  powerMonitor('ina219-module', 'ina219', true),
];
