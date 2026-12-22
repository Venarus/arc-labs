/**
 * I²C ve SPI algılayıcıları: sıcaklık, nem, basınç, ivme, dönü, manyetik alan, ışık, renk, uzaklık, nabız ve
 * hava kalitesi. Kayıt haritaları, durum bitleri ve dönüşüm süreleri veri sayfalarındaki gibidir; kalibrasyon
 * katsayıları okunabilir ve sıkıştırma formülleri tersine çözülür, böylece gerçek kitaplıkların yaptığı hesap
 * ayarlanan büyüklüğü geri verir.
 */

import type { I2cTarget, SpiTarget } from '../../digital/buses.ts';
import { registerTarget, serveI2c, type RegisterMap } from '../../digital/protocols/i2c.ts';
import { serveSpi } from '../../digital/protocols/spi.ts';
import type { ComponentSimulationModel, ParameterSpec } from '../types.ts';
import type { ChipIo } from '../../digital/chipDevice.ts';
import { booleanParam, clamp, enumParam, live, numberParam } from './helpers.ts';
import { chip, type PartBuilder } from './part.ts';
import { probe, signed, twos } from './converters.ts';
import { ACCELERATION_PARAMS } from './modules.ts';

const TESTS = ['tests/models/bus-sensors.test.ts'];
const MS = 1e9;
const NOISE = 'Ölçüm gürültüsü, kaçıklık ve sıcaklık sürüklenmesi modellenmez: okunan değer ayarlanan değerdir.';

/* ------------------------------------------------------------------ */
/* Ortak yardımcılar                                                     */
/* ------------------------------------------------------------------ */

export const BUS_PULL = numberParam('busPullUp', 'Ω', 'Kart üzerindeki SDA ve SCL çekme dirençleri (0: kartta yok).', { default: 0, min: 0 });

export function busPulls(p: PartBuilder, rail: string, pins: readonly string[] = ['sda', 'scl']): void {
  const ohms = p.num('busPullUp');
  if (!(ohms > 0) || !p.connected(rail)) return;
  for (const pin of pins) if (p.connected(pin)) p.r(`pull_${pin}`, rail, pin, ohms);
}

/** Adres bacağı bağlı değilken geçerli olan adres: kart üzerindeki lehim köprüsünün seçimi. */
const strapAddress = (whenLow: string, whenHigh: string): ParameterSpec =>
  enumParam('i2cAddress', [whenLow, whenHigh], whenLow, 'Adres bacağı bağlı değilken geçerli adres (bacak bağlıysa adresi bacak belirler).');

const strappedHigh = (io: ChipIo, pin: string, whenHigh: string): boolean =>
  (io.connected(pin) ? io.high(pin) : io.text('i2cAddress') === whenHigh);

/** Tek yönlü (artan ya da azalan) bir fonksiyonda hedefi veren tam sayı. */
export function invert(target: number, low: number, high: number, f: (raw: number) => number): number {
  const rising = f(high) > f(low);
  let [a, b] = [low, high];
  while (b - a > 1) {
    const middle = Math.floor((a + b) / 2);
    if (f(middle) < target === rising) a = middle;
    else b = middle;
  }
  return Math.abs(f(a) - target) <= Math.abs(f(b) - target) ? a : b;
}

/** CRC-8 (en anlamlı bit önce). */
export function crc8(bytes: readonly number[], polynomial: number, initial = 0): number {
  let crc = initial;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc & 0x80) !== 0 ? ((crc << 1) ^ polynomial) & 0xff : (crc << 1) & 0xff;
  }
  return crc;
}

interface CommandMap {
  address(): number;
  /** Her bayttan sonra çağrılır; `data` komutun ardından gelen baytlardır. */
  write?(command: number, data: readonly number[]): boolean | void;
  /** Okuma başlarken yanıt baytları; `null` adresi onaylamaz (dönüşüm sürüyor). */
  read(command: number): readonly number[] | null;
}

/** "Komut baytı, sonra veri" düzenindeki birim; okuma her zaman yanıtın ilk baytından başlar. */
export function commandTarget(map: CommandMap): I2cTarget {
  let command = 0;
  let expectCommand = false;
  let data: number[] = [];
  let reply: readonly number[] = [];
  let index = 0;
  return {
    matches: (address) => address === map.address(),
    start(read) {
      if (!read) {
        expectCommand = true;
        data = [];
        return true;
      }
      const next = map.read(command);
      if (next === null) return false;
      reply = next;
      index = 0;
      return true;
    },
    write(byte) {
      if (expectCommand) {
        command = byte;
        expectCommand = false;
      } else data.push(byte);
      return map.write?.(command, data);
    },
    read: () => reply[index++] ?? 0xff,
  };
}

/** Kayıtları düz bellekte duran birim: `special` verdiği kayıtları hesaplar, gerisi yazıldığı gibi okunur. */
function memoryTarget(memory: Uint8Array, map: Omit<RegisterMap, 'read'> & { special(register: number): number | undefined }): I2cTarget {
  return registerTarget({
    ...map,
    read: (register) => map.special(register) ?? memory[register % memory.length] ?? 0,
    write(register, value) {
      if (map.write?.(register, value) === false) return false;
      memory[register % memory.length] = value;
      return true;
    },
  });
}

const high = (word: number): number => (word >> 8) & 0xff;
const low = (word: number): number => word & 0xff;
const word = (value: number): number => twos(value, 16);
const little = (values: readonly number[]): number[] => values.flatMap((value) => [low(word(value)), high(word(value))]);
const big = (values: readonly number[]): number[] => values.flatMap((value) => [high(word(value)), low(word(value))]);

const HUMIDITY = live(numberParam('humidity', '%', 'Bağıl nem (etkileşimli).', { default: 50, min: 0, max: 100 }));
const PRESSURE = live(numberParam('pressure', 'Pa', 'Hava basıncı (etkileşimli).', { default: 101325, min: 30000, max: 110000 }));
const axis = (id: string, unit: string, tr: string, range: number, value = 0): ParameterSpec =>
  live(numberParam(id, unit, `${tr} (etkileşimli).`, { default: value, min: -range, max: range }));
const ROTATION_PARAMS = [
  axis('rotationX', '°/s', 'X ekseninde açısal hız', 2000),
  axis('rotationY', '°/s', 'Y ekseninde açısal hız', 2000),
  axis('rotationZ', '°/s', 'Z ekseninde açısal hız', 2000),
];
const MAGNETIC_PARAMS = [
  axis('magneticX', 'µT', 'X ekseninde manyetik alan', 4900, 22),
  axis('magneticY', 'µT', 'Y ekseninde manyetik alan', 4900),
  axis('magneticZ', 'µT', 'Z ekseninde manyetik alan', 4900, 42),
];

/* ------------------------------------------------------------------ */
/* Sıcaklık                                                              */
/* ------------------------------------------------------------------ */

const ds1621 = chip({
  id: 'ds1621',
  tr: 'Sayısal termometre ve termostat (DS1621)',
  en: 'Digital thermometer and thermostat (DS1621)',
  category: 'sensor',
  pins: 'sda:c scl:c tout:o gnd:g a2:i- a1:i- a0:i- vdd=vcc:p',
  supply: [2.7, 5, 1e-3],
  environment: ['temperatureC'],
  limits: ['Yüksek çözünürlük sayaçları (A8h, A9h) 0,5 °C\'lik değere göre üretilir.', NOISE],
  check: 'Okunan sıcaklık, TH/TL ile TOUT histerezisi',
  tests: TESTS,
  program(io) {
    const conversion = io.timer();
    let config = 0x08;
    let limits = [150, 100];
    let raw = -120;
    let running = false;
    let output = false;
    let flags = 0;
    serveI2c(io, commandTarget({
      address: () => 0x48 | io.num(['a0', 'a1', 'a2']),
      write(command, data) {
        if (command === 0xee && data.length === 0) {
          running = true;
          conversion.start(0.75);
        } else if (command === 0x22) running = false;
        else if (command === 0xac && data.length === 1) {
          config = (data[0] as number) & 0x03;
          flags &= data[0] as number;
        } else if ((command === 0xa1 || command === 0xa2) && data.length === 2) {
          limits[command - 0xa1] = signed(((data[0] as number) << 1) | ((data[1] as number) >> 7), 9);
        }
      },
      read(command) {
        const frame = (half: number): number[] => [(half >> 1) & 0xff, (half & 1) << 7];
        if (command === 0xaa) return frame(raw);
        if (command === 0xa1 || command === 0xa2) return frame(limits[command - 0xa1] as number);
        if (command === 0xac) return [(conversion.active ? 0 : 0x80) | flags | 0x08 | config];
        return [command === 0xa8 ? 0 : 0x10];
      },
    }));
    const drive = (): void => io.set('tout', output === ((config & 2) !== 0));
    return {
      reset() {
        config = 0x08;
        limits = [150, 100];
        raw = -120;
        flags = 0;
        running = false;
        output = false;
        drive();
      },
      step() {
        if (conversion.due()) {
          raw = Math.round(clamp(io.number('temperatureC'), -55, 125) * 2);
          if (raw >= (limits[0] as number)) {
            output = true;
            flags |= 0x40;
          }
          if (raw <= (limits[1] as number)) {
            output = false;
            flags |= 0x20;
          }
          if (running && (config & 1) === 0) conversion.start(0.75);
        }
        drive();
      },
      describe: () => ({ reading: raw / 2, thermostat: output }),
    };
  },
});

const lm75a = chip({
  id: 'lm75a',
  aliases: ['lm75'],
  tr: 'Sayısal sıcaklık algılayıcısı (LM75A)',
  en: 'Digital temperature sensor (LM75A)',
  category: 'sensor',
  pins: 'sda:c scl:c os:d gnd:g a2:i- a1:i- a0:i- vcc=vdd:p',
  supply: [2.8, 3.3, 0.1e-3],
  environment: ['temperatureC'],
  limits: ['OS çıkışı karşılaştırıcı kipinde çalışır; kesme kipi ve arıza kuyruğu modellenmez.', NOISE],
  check: '0,125 °C adım, OS eşiği ve histerezisi',
  tests: TESTS,
  program(io) {
    const sample = io.timer();
    let config = 0;
    let words = [0, 0, 75 << 8, 80 << 8];
    let active = false;
    serveI2c(io, commandTarget({
      address: () => 0x48 | io.num(['a0', 'a1', 'a2']),
      write(register, data) {
        if (register === 1 && data.length === 1) config = data[0] as number;
        if ((register === 2 || register === 3) && data.length === 2) words[register] = ((data[0] as number) << 8) | (data[1] as number);
      },
      read: (register) => (register === 1 ? [config] : big([signed(words[register & 3] as number, 16)])),
    }));
    return {
      reset() {
        config = 0;
        words = [0, 0, 75 << 8, 80 << 8];
        active = false;
        sample.start(1e-3);
      },
      step() {
        if (sample.due()) {
          if ((config & 1) === 0) {
            words[0] = word(Math.round(clamp(io.number('temperatureC'), -55, 125) * 8) * 32);
            const reading = signed(words[0], 16);
            if (reading >= signed(words[3] as number, 16)) active = true;
            else if (reading <= signed(words[2] as number, 16)) active = false;
          }
          sample.start(0.1);
        }
        io.set('os', active === ((config & 4) !== 0));
      },
      describe: () => ({ reading: signed(words[0] as number, 16) / 256, alarm: active }),
    };
  },
});

const infraredThermometer = chip({
  id: 'mlx90614',
  tr: 'Temassız kızılötesi termometre (MLX90614)',
  en: 'Contactless infrared thermometer (MLX90614)',
  category: 'sensor',
  pins: 'vdd=vcc|vin:p gnd=vss:g scl:c sda:c',
  supply: [2.6, 3.3, 1.5e-3],
  environment: ['temperatureC'],
  params: [live(numberParam('objectTemperature', '°C', 'Bakılan nesnenin sıcaklığı (etkileşimli).', { default: 36.6, min: -70, max: 380 })), BUS_PULL],
  limits: ['PWM çıkış kipi, uyku kipi ve yayınımla (emissivity) düzeltme modellenmez.', NOISE],
  check: '0,02 K adım ve SMBus PEC baytı',
  tests: TESTS,
  build: (p) => busPulls(p, 'vdd'),
  program(io) {
    const kelvin = (celsius: number): number => Math.round((celsius + 273.15) / 0.02) & 0x7fff;
    const eeprom = new Map<number, number>([[0x24, 0xffff], [0x25, 0x9fb4], [0x2e, 0xbe5a]]);
    const address = (): number => (eeprom.get(0x2e) as number) & 0x7f;
    serveI2c(io, commandTarget({
      address,
      write(command, data) {
        if ((command & 0xe0) === 0x20 && data.length === 2) eeprom.set(command, ((data[1] as number) << 8) | (data[0] as number));
      },
      read(command) {
        let value = eeprom.get(command) ?? 0;
        if (command === 0x06) value = kelvin(io.number('temperatureC'));
        else if (command === 0x07 || command === 0x08) value = kelvin(io.number('objectTemperature'));
        const bytes = [low(value), high(value)];
        return [...bytes, crc8([address() << 1, command, (address() << 1) | 1, ...bytes], 0x07)];
      },
    }));
    return { describe: () => ({ ambient: io.number('temperatureC'), objectTemperature: io.number('objectTemperature') }) };
  },
});

/* ------------------------------------------------------------------ */
/* Termoçift çeviricileri                                                */
/* ------------------------------------------------------------------ */

/** K tipi termoçiftin oda sıcaklığı çevresindeki eğimi (V/°C). */
const TYPE_K = 41.276e-6;

function thermocoupleConverter(id: 'max6675' | 'max31855'): ComponentSimulationModel {
  const wide = id === 'max31855';
  return chip({
    id,
    tr: `K tipi termoçift çevirici (${id.toUpperCase()})`,
    en: `Type K thermocouple converter (${id.toUpperCase()})`,
    category: 'sensor',
    pins: 'gnd:g tn:a? tp:a? vcc=vdd|vin:p sck=clk|sclk:i ncs=cs:i so=do|dout|miso:z nc=dnc:n?',
    supply: wide ? [3, 3.3, 0.9e-3] : [3, 5, 0.7e-3],
    environment: ['temperatureC'],
    params: [live(numberParam('probeTemperature', '°C', 'Termoçift bağlanmamışsa uç sıcaklığı (etkileşimli).', { default: 25, min: -270, max: 1800 }))],
    limits: [
      `T+ ve T- bağlıysa gerilim 41,276 µV/°C doğrusal eğimle çevrilir; bağlı değilse uç sıcaklığı parametreden okunur.`,
      wide ? 'Arıza bitleri (kısa devre, açık uç) üretilmez.' : 'Açık termoçift biti üretilmez.',
    ],
    check: `${wide ? '32' : '16'} bitlik çerçevede 0,25 °C adım`,
    tests: TESTS,
    program(io) {
      const conversion = io.timer();
      const wired = io.connected('tp') && io.connected('tn');
      const [positive, negative] = [probe(io, 'tp'), probe(io, 'tn')];
      const time = wide ? 0.1 : 0.22;
      const bits = wide ? 32 : 16;
      let value = 0;
      let position = 0;
      let celsius = 0;
      const convert = (): void => {
        const ambient = io.number('temperatureC');
        celsius = wired ? (positive() - negative()) / TYPE_K + ambient : io.number('probeTemperature');
        value = wide
          ? twos(clamp(celsius, -270, 1800) * 4, 14) * 2 ** 18 + twos(clamp(ambient, -55, 125) * 16, 12) * 16
          : clamp(Math.round(celsius * 4), 0, 4095) << 3;
      };
      const target: SpiTarget = {
        select() {
          position = 0;
          conversion.stop();
        },
        deselect: () => conversion.start(time),
        clock() {
          position++;
        },
        miso: () => (position < bits ? Math.floor(value / 2 ** (bits - 1 - position)) % 2 : 0),
      };
      serveSpi(io, { sck: 'sck', miso: 'so', cs: 'ncs' }, target);
      return {
        reset() {
          value = 0;
          conversion.start(1e-3);
        },
        step() {
          if (!conversion.due()) return;
          convert();
          conversion.start(time);
        },
        describe: () => ({ reading: celsius }),
      };
    },
  });
}

/* ------------------------------------------------------------------ */
/* Nem                                                                   */
/* ------------------------------------------------------------------ */

const aht10 = chip({
  id: 'aht10',
  aliases: ['aht20'],
  tr: 'Nem ve sıcaklık algılayıcısı (AHT10)',
  en: 'Humidity and temperature sensor (AHT10)',
  category: 'sensor',
  pins: 'vdd=vcc|vin:p gnd:g scl:c sda:c',
  supply: [1.8, 3.3, 0.25e-3],
  environment: ['temperatureC'],
  params: [HUMIDITY, BUS_PULL],
  limits: ['AHT20\'nin sağlama baytı (7. bayt) da gönderilir; AHT10 kitaplıkları onu okumaz.', NOISE],
  check: '20 bitlik nem ve sıcaklık sözcükleri, 75 ms dönüşüm',
  tests: TESTS,
  build: (p) => busPulls(p, 'vdd'),
  program(io) {
    let busyUntil = 0;
    let calibrated = true;
    let data = [0, 0, 0, 0, 0];
    serveI2c(io, commandTarget({
      address: () => 0x38,
      write(command, bytes) {
        if (command === 0xba) {
          busyUntil = io.timePs + 20 * MS;
          data = [0, 0, 0, 0, 0];
        } else if ((command === 0xe1 || command === 0xbe) && bytes.length === 2) calibrated = true;
        else if (command === 0xac && bytes.length === 2) {
          const humidity = Math.min(Math.round((clamp(io.number('humidity'), 0, 100) / 100) * 2 ** 20), 2 ** 20 - 1);
          const temperature = Math.round(((clamp(io.number('temperatureC'), -40, 85) + 50) / 200) * 2 ** 20);
          data = [humidity >> 12, (humidity >> 4) & 0xff, ((humidity & 0x0f) << 4) | (temperature >> 16), (temperature >> 8) & 0xff, temperature & 0xff];
          busyUntil = io.timePs + 75 * MS;
        }
      },
      read() {
        const frame = [(io.timePs < busyUntil ? 0x80 : 0) | (calibrated ? 0x08 : 0) | 0x10, ...data];
        return [...frame, crc8(frame, 0x31, 0xff)];
      },
    }));
    return { describe: () => ({ humidity: io.number('humidity'), temperature: io.number('temperatureC') }) };
  },
});

const htu21d = chip({
  id: 'htu21d',
  aliases: ['si7021', 'sht21'],
  tr: 'Nem ve sıcaklık algılayıcısı (HTU21D)',
  en: 'Humidity and temperature sensor (HTU21D)',
  category: 'sensor',
  pins: 'vdd=vcc|vin:p gnd:g scl:c sda:c',
  supply: [1.5, 3.3, 0.45e-3],
  environment: ['temperatureC'],
  params: [HUMIDITY, BUS_PULL],
  limits: ['Bekletmeli okumada (E3h, E5h) saat hattı tutulmaz; sonuç hemen verilir. Beklemesiz okumada dönüşüm bitene kadar adres onaylanmaz.', NOISE],
  check: 'Veri sayfası dönüşüm formülleri ve CRC-8',
  tests: TESTS,
  build: (p) => busPulls(p, 'vdd'),
  program(io) {
    let settings = 0x02;
    let readyAt = 0;
    const measured = (humidity: boolean): number[] => {
      const raw = humidity ? ((io.number('humidity') + 6) / 125) * 65536 : ((io.number('temperatureC') + 46.85) / 175.72) * 65536;
      const value = (clamp(Math.round(raw), 0, 65532) & 0xfffc) | (humidity ? 2 : 0);
      const bytes = [high(value), low(value)];
      return [...bytes, crc8(bytes, 0x31)];
    };
    serveI2c(io, commandTarget({
      address: () => 0x40,
      write(command, data) {
        if (command === 0xf3) readyAt = io.timePs + 50 * MS;
        else if (command === 0xf5) readyAt = io.timePs + 16 * MS;
        else if (command === 0xfe) settings = 0x02;
        else if (command === 0xe6 && data.length === 1) settings = data[0] as number;
      },
      read(command) {
        if (command === 0xe7) return [settings];
        if ((command === 0xf3 || command === 0xf5) && io.timePs < readyAt) return null;
        return measured(command === 0xe5 || command === 0xf5);
      },
    }));
    return { describe: () => ({ humidity: io.number('humidity'), temperature: io.number('temperatureC') }) };
  },
});

/* ------------------------------------------------------------------ */
/* Basınç                                                                */
/* ------------------------------------------------------------------ */

/** Veri sayfasındaki örnek kalibrasyon (T1…T3, P1…P9). */
const T = [27504, 26435, -1000] as const;
const P = [36477, -10685, 3024, 2855, 140, -7, 15500, -14600, 6000] as const;
const H = [75, 362, 0, 313, 50, 30] as const;

const fineTemperature = (raw: number): number => (raw / 16384 - T[0] / 1024) * T[1] + (raw / 131072 - T[0] / 8192) ** 2 * T[2];

function pressureOf(raw: number, fine: number): number {
  let a = fine / 2 - 64000;
  let b = (a * a * P[5]) / 32768 + a * P[4] * 2;
  b = b / 4 + P[3] * 65536;
  a = ((P[2] * a * a) / 524288 + P[1] * a) / 524288;
  a = (1 + a / 32768) * P[0];
  const p = ((1048576 - raw - b / 4096) * 6250) / a;
  return p + ((P[8] * p * p) / 2147483648 + (p * P[7]) / 32768 + P[6]) / 16;
}

function humidityOf(raw: number, fine: number): number {
  const h = fine - 76800;
  const value = (raw - (H[3] * 64 + (H[4] / 16384) * h)) * ((H[1] / 65536) * (1 + (H[5] / 67108864) * h * (1 + (H[2] / 67108864) * h)));
  return value * (1 - (H[0] * value) / 524288);
}

function boschEnvironment(id: 'bmp280' | 'bme280'): ComponentSimulationModel {
  const humid = id === 'bme280';
  return chip({
    id,
    tr: humid ? 'Nem, basınç ve sıcaklık algılayıcısı (BME280)' : 'Basınç ve sıcaklık algılayıcısı (BMP280)',
    en: humid ? 'Humidity, pressure and temperature sensor (BME280)' : 'Pressure and temperature sensor (BMP280)',
    category: 'sensor',
    pins: 'vdd=vcc|vin|3v3:p gnd:g scl=sck:c sda=sdi:c csb=cs|ncs:i+ sdo=addr|ad0:i-',
    supply: [1.7, 3.3, 0.35e-3],
    environment: ['temperatureC'],
    params: [...(humid ? [HUMIDITY] : []), PRESSURE, strapAddress('0x76', '0x77'), BUS_PULL],
    limits: ['Yalnızca I²C arabirimi modellenir; CSB alçaksa yonga yanıt vermez. SDO alçakken adres 0x76, yüksekken 0x77\'dir.', 'IIR süzgeci uygulanmaz.', NOISE],
    check: 'Veri sayfası kalibrasyonu ve sıkıştırma formülleriyle sıcaklık, basınç ve nem',
    tests: TESTS,
    build: (p) => busPulls(p, 'vdd'),
    program(io) {
      const memory = new Uint8Array(256);
      let measuringUntil = 0;
      let results = [0x80, 0, 0, 0x80, 0, 0, 0x80, 0];
      const calibrate = (): void => {
        memory.fill(0);
        // P1 işaretsizdir; aynı bitleri taşıyan işaretli karşılığı yazılır.
        memory.set(little([...T, ...P].map((value) => (value > 0x7fff ? value - 0x10000 : value))), 0x88);
        memory[0xa1] = H[0];
        memory.set([low(H[1]), high(H[1]), H[2], H[3] >> 4, (H[3] & 0x0f) | ((H[4] & 0x0f) << 4), H[4] >> 4, H[5]], 0xe1);
        results = [0x80, 0, 0, 0x80, 0, 0, 0x80, 0];
      };
      calibrate();
      const duration = (): number => {
        const control = memory[0xf4] as number;
        const samples = (code: number): number => (code === 0 ? 0 : 2 ** Math.min(code - 1, 4));
        return (1.25 + 2.3 * (samples(control >> 5) + samples((control >> 2) & 7) + samples((memory[0xf2] as number) & 7)) + 1.1) * MS;
      };
      const measure = (): void => {
        const control = memory[0xf4] as number;
        const temperature = invert(clamp(io.number('temperatureC'), -40, 85) * 5120, 0, 2 ** 20 - 1, fineTemperature);
        const fine = fineTemperature(temperature);
        const pressure = invert(clamp(io.number('pressure'), 30000, 110000), 0, 2 ** 20 - 1, (raw) => pressureOf(raw, fine));
        const twenty = (raw: number, on: boolean): number[] => (on ? [raw >> 12, (raw >> 4) & 0xff, (raw & 0x0f) << 4] : [0x80, 0, 0]);
        const humidity = humid && ((memory[0xf2] as number) & 7) !== 0 ? invert(clamp(io.number('humidity'), 0, 100), 0, 65535, (raw) => humidityOf(raw, fine)) : 0x8000;
        results = [...twenty(pressure, ((control >> 2) & 7) !== 0), ...twenty(temperature, control >> 5 !== 0), high(humidity), low(humidity)];
      };
      const settle = (): void => {
        const mode = (memory[0xf4] as number) & 3;
        if (measuringUntil > 0 && io.timePs >= measuringUntil) {
          measure();
          measuringUntil = 0;
          if (mode !== 3) memory[0xf4] = (memory[0xf4] as number) & 0xfc;
        } else if (measuringUntil === 0 && mode === 3) measure();
      };
      serveI2c(io, memoryTarget(memory, {
        address: () => (io.low('csb') ? -1 : strappedHigh(io, 'sdo', '0x77') ? 0x77 : 0x76),
        start(read) {
          if (read) settle();
        },
        special(register) {
          if (register === 0xd0) return humid ? 0x60 : 0x58;
          if (register === 0xf3) return measuringUntil > 0 ? 0x08 : 0;
          return register >= 0xf7 && register <= 0xfe ? results[register - 0xf7] : undefined;
        },
        write(register, value) {
          if (register === 0xe0 && value === 0xb6) calibrate();
          if (register === 0xf4 && (value & 3) !== 0) {
            memory[register] = value;
            measuringUntil = io.timePs + duration();
          }
          return register === 0xe0 || (register >= 0xf2 && register <= 0xf5);
        },
      }));
      return {
        reset() {
          calibrate();
          measuringUntil = 0;
        },
        describe: () => ({
          temperature: io.number('temperatureC'),
          pressure: io.number('pressure'),
          ...(humid ? { humidity: io.number('humidity') } : {}),
          mode: ['sleep', 'forced', 'forced', 'normal'][(memory[0xf4] as number) & 3] as string,
        }),
      };
    },
  });
}

const B = { ac1: 408, ac2: -72, ac3: -14383, ac4: 32741, ac5: 32757, ac6: 23153, b1: 6190, b2: 4, mb: -32768, mc: -8711, md: 2868 };

const bmp180Fine = (raw: number): number => {
  const x = ((raw - B.ac6) * B.ac5) / 32768;
  return x + (B.mc * 2048) / (x + B.md);
};

function bmp180Pressure(raw: number, fine: number, oversampling: number): number {
  const b6 = fine - 4000;
  const x3 = (B.b2 * ((b6 * b6) / 4096)) / 2048 + (B.ac2 * b6) / 2048;
  const b3 = ((B.ac1 * 4 + x3) * 2 ** oversampling + 2) / 4;
  const y = ((B.ac3 * b6) / 8192 + (B.b1 * ((b6 * b6) / 4096)) / 65536 + 2) / 4;
  const b4 = (B.ac4 * (y + 32768)) / 32768;
  const p = (((raw - b3) * (50000 / 2 ** oversampling)) * 2) / b4;
  return p + (((p / 256) ** 2 * 3038) / 65536 + (-7357 * p) / 65536 + 3791) / 16;
}

const bmp180 = chip({
  id: 'bmp180',
  aliases: ['bmp085'],
  tr: 'Basınç ve sıcaklık algılayıcısı (BMP180)',
  en: 'Pressure and temperature sensor (BMP180)',
  category: 'sensor',
  pins: 'vdd=vcc|vin:p gnd:g scl:c sda:c',
  supply: [1.8, 3.3, 0.03e-3],
  environment: ['temperatureC'],
  params: [PRESSURE, BUS_PULL],
  limits: [NOISE],
  check: 'Veri sayfasındaki örnek kalibrasyonla sıcaklık ve basınç',
  tests: TESTS,
  build: (p) => busPulls(p, 'vdd'),
  program(io) {
    let control = 0;
    let readyAt = 0;
    let data = [0x80, 0, 0];
    const calibration = big(Object.values(B));
    serveI2c(io, registerTarget({
      address: () => 0x77,
      read(register) {
        if (register === 0xd0) return 0x55;
        if (register >= 0xaa && register < 0xaa + calibration.length) return calibration[register - 0xaa] as number;
        if (register === 0xf4) return control | (io.timePs < readyAt ? 0x20 : 0);
        return register >= 0xf6 && register <= 0xf8 ? (data[register - 0xf6] as number) : 0;
      },
      write(register, value) {
        if (register !== 0xf4) return register === 0xe0;
        control = value & 0xdf;
        const temperature = invert(clamp(io.number('temperatureC'), -40, 85) * 160, 20400, 65535, bmp180Fine);
        if ((value & 0x1f) === 0x0e) {
          data = [high(temperature), low(temperature), 0];
          readyAt = io.timePs + 4.5 * MS;
          return true;
        }
        const oversampling = value >> 6;
        const raw = invert(clamp(io.number('pressure'), 30000, 110000), 0, 2 ** (16 + oversampling) - 1, (code) => bmp180Pressure(code, bmp180Fine(temperature), oversampling));
        const shifted = raw * 2 ** (8 - oversampling);
        data = [(shifted >> 16) & 0xff, (shifted >> 8) & 0xff, shifted & 0xff];
        readyAt = io.timePs + ([4.5, 7.5, 13.5, 25.5][oversampling] as number) * MS;
        return true;
      },
    }));
    return { describe: () => ({ temperature: io.number('temperatureC'), pressure: io.number('pressure') }) };
  },
});

/** BME680 kalibrasyonu (tipik bir parçanın katsayıları). */
const G = { t1: 26041, t2: 26469, t3: 3, p1: 36673, p2: -10515, p3: 88, p4: 7310, p5: -129, p6: 30, p7: 46, p8: -1978, p9: -2420, p10: 30, h1: 795, h2: 1021, h3: 0, h4: 45, h5: 20, h6: 120, h7: -100 };

const bme680Fine = (raw: number): number => (raw / 16384 - G.t1 / 1024) * G.t2 + (raw / 131072 - G.t1 / 8192) ** 2 * (G.t3 * 16);

function bme680Pressure(raw: number, fine: number): number {
  let a = fine / 2 - 64000;
  let b = a * a * (G.p6 / 131072) + a * G.p5 * 2;
  b = b / 4 + G.p4 * 65536;
  a = ((G.p3 * a * a) / 16384 + G.p2 * a) / 524288;
  a = (1 + a / 32768) * G.p1;
  const p = ((1048576 - raw - b / 4096) * 6250) / a;
  return p + ((G.p9 * p * p) / 2147483648 + p * (G.p8 / 32768) + (p / 256) ** 3 * (G.p10 / 131072) + G.p7 * 128) / 16;
}

function bme680Humidity(raw: number, fine: number): number {
  const celsius = fine / 5120;
  const a = raw - (G.h1 * 16 + (G.h3 / 2) * celsius);
  const b = a * ((G.h2 / 262144) * (1 + (G.h4 / 16384) * celsius + (G.h5 / 1048576) * celsius * celsius));
  return b + (G.h6 / 16384 + (G.h7 / 2097152) * celsius) * b * b;
}

const bme680 = chip({
  id: 'bme680',
  aliases: ['bme688', 'cjmcu-680'],
  tr: 'Gaz, nem, basınç ve sıcaklık algılayıcısı (BME680)',
  en: 'Gas, humidity, pressure and temperature sensor (BME680)',
  category: 'sensor',
  pins: 'vdd=vcc|vin:p gnd:g scl:c sda:c sdo=addr:i- cs=csb:i+',
  supply: [1.7, 3.3, 3.7e-3],
  environment: ['temperatureC'],
  params: [HUMIDITY, PRESSURE, live(numberParam('gasResistance', 'Ω', 'Gaz algılayıcısının direnci (etkileşimli; temiz havada yüksektir).', { default: 50e3, min: 1e3, max: 10e6 })), BUS_PULL],
  limits: ['Isıtıcı sıcaklığı direnci değiştirmez; hava kalitesi dizini (BSEC) hesaplanmaz. SPI arabirimi modellenmez.', NOISE],
  check: 'Bosch sürücüsünün formülleriyle sıcaklık, basınç, nem ve gaz direnci',
  tests: TESTS,
  build: (p) => busPulls(p, 'vdd'),
  program(io) {
    const memory = new Uint8Array(256);
    let measuringUntil = 0;
    let fresh = false;
    const calibrate = (): void => {
      memory.fill(0);
      memory.set(little([G.t2]), 0x8a);
      memory[0x8c] = twos(G.t3, 8);
      memory.set(little([G.p1, G.p2]), 0x8e);
      memory[0x92] = twos(G.p3, 8);
      memory.set(little([G.p4, G.p5]), 0x94);
      memory.set([twos(G.p7, 8), twos(G.p6, 8)], 0x98);
      memory.set(little([G.p8, G.p9]), 0x9c);
      memory[0xa0] = G.p10;
      memory.set([G.h2 >> 4, ((G.h2 & 0x0f) << 4) | (G.h1 & 0x0f), G.h1 >> 4, G.h3, G.h4, G.h5, G.h6, twos(G.h7, 8)], 0xe1);
      memory.set(little([G.t1]), 0xe9);
      memory[0xd0] = 0x61;
    };
    calibrate();
    const measure = (): void => {
      const temperature = invert(clamp(io.number('temperatureC'), -40, 85) * 5120, 0, 2 ** 20 - 1, bme680Fine);
      const fine = bme680Fine(temperature);
      const pressure = invert(clamp(io.number('pressure'), 30000, 110000), 0, 2 ** 20 - 1, (raw) => bme680Pressure(raw, fine));
      const humidity = invert(clamp(io.number('humidity'), 0, 100), 0, 65535, (raw) => bme680Humidity(raw, fine));
      const ohms = io.number('gasResistance');
      const range = clamp(Math.ceil(Math.log2(8e6 / ohms / 1.38)), 0, 15);
      const gas = clamp(Math.round((8e6 / (ohms * 2 ** range) - 1) * 1340 + 512), 0, 1023);
      const twenty = (raw: number): number[] => [raw >> 12, (raw >> 4) & 0xff, (raw & 0x0f) << 4];
      memory.set([...twenty(pressure), ...twenty(temperature), high(humidity), low(humidity)], 0x1f);
      memory.set([gas >> 2, ((gas & 3) << 6) | 0x30 | range], 0x2a);
      fresh = true;
    };
    serveI2c(io, memoryTarget(memory, {
      address: () => (io.low('cs') ? -1 : io.high('sdo') ? 0x77 : 0x76),
      start(read) {
        if (!read || measuringUntil === 0 || io.timePs < measuringUntil) return;
        measuringUntil = 0;
        memory[0x74] = (memory[0x74] as number) & 0xfc;
        measure();
      },
      special: (register) => (register === 0x1d ? (fresh ? 0x80 : 0) | (measuringUntil > 0 ? 0x20 : 0) : undefined),
      write(register, value) {
        if (register === 0xe0 && value === 0xb6) calibrate();
        if (register === 0x74 && (value & 3) !== 0) {
          fresh = false;
          measuringUntil = io.timePs + 40 * MS + (((memory[0x71] as number) & 0x10) !== 0 ? 150 * MS : 0);
        }
        return register < 0x80 && register >= 0x50;
      },
    }));
    return {
      reset() {
        calibrate();
        measuringUntil = 0;
        fresh = false;
      },
      describe: () => ({ temperature: io.number('temperatureC'), humidity: io.number('humidity'), pressure: io.number('pressure'), gasResistance: io.number('gasResistance') }),
    };
  },
});

/* ------------------------------------------------------------------ */
/* İvme, dönü ve manyetik alan                                           */
/* ------------------------------------------------------------------ */

function inertialUnit(id: 'mpu6050' | 'mpu9250'): ComponentSimulationModel {
  const compass = id === 'mpu9250';
  return chip({
    id,
    aliases: compass ? ['mpu-9250', 'gy-9250'] : ['mpu-6050', 'gy-521'],
    tr: compass ? '9 eksenli ivme, dönü ve manyetik alan algılayıcısı (MPU-9250)' : '6 eksenli ivme ve dönü algılayıcısı (MPU-6050)',
    en: compass ? '9-axis accelerometer, gyroscope and magnetometer (MPU-9250)' : '6-axis accelerometer and gyroscope (MPU-6050)',
    category: 'sensor',
    pins: `vcc=vdd|vin:p gnd:g scl:c sda:c xda=eda:n? xcl=ecl:n? ad0=addr|sdo:i- int:o${compass ? ' ncs=cs:i+ fsync:i-' : ''}`,
    supply: [2.375, 3.3, 3.8e-3],
    environment: ['temperatureC'],
    params: [...ACCELERATION_PARAMS, ...ROTATION_PARAMS, ...(compass ? MAGNETIC_PARAMS : []), strapAddress('0x68', '0x69'), BUS_PULL],
    limits: [
      'Hareket işlemcisi (DMP), öz sınama ve sayısal alçak geçiren süzgecin gecikmesi modellenmez. FIFO, etkinleştirilen algılayıcılarla dolmaz.',
      compass ? 'Manyetometreye (AK8963, 0x0C) köprü kipiyle ulaşılır; yonganın kendi I²C ana birimi ve SPI arabirimi modellenmez.' : 'Yardımcı I²C hattı (XDA, XCL) modellenmez.',
      NOISE,
    ],
    check: 'Uyku biti, ölçek seçimi ve işaretli 16 bitlik ölçümler',
    tests: TESTS,
    build: (p) => busPulls(p, 'vcc'),
    program(io) {
      const memory = new Uint8Array(128);
      const magnetometer = { mode: 0, wide: false, ready: false };
      const sample = io.timer();
      let status = 0;
      const reset = (): void => {
        memory.fill(0);
        memory[0x6b] = compass ? 0x01 : 0x40;
        magnetometer.mode = 0;
        status = 0;
      };
      reset();
      const asleep = (): boolean => ((memory[0x6b] as number) & 0x40) !== 0;
      let burst: number[] = [];
      const measure = (): number[] => {
        if (asleep()) return new Array<number>(14).fill(0);
        const accelScale = 16384 / 2 ** (((memory[0x1c] as number) >> 3) & 3);
        const gyroScale = 131.072 / 2 ** (((memory[0x1b] as number) >> 3) & 3);
        const celsius = io.number('temperatureC');
        return big([
          ...['accelerationX', 'accelerationY', 'accelerationZ'].map((name) => io.number(name) * accelScale),
          compass ? (celsius - 21) * 333.87 : (celsius - 36.53) * 340,
          ...['rotationX', 'rotationY', 'rotationZ'].map((name) => io.number(name) * gyroScale),
        ]);
      };
      const address = (): number => (strappedHigh(io, 'ad0', '0x69') ? 0x69 : 0x68);
      const motion = memoryTarget(memory, {
        address,
        start(read) {
          if (read) burst = measure();
        },
        special(register) {
          if (register === 0x75) return compass ? 0x71 : 0x68;
          if (register === 0x3a) {
            const flags = status | (asleep() ? 0 : 1);
            status = 0;
            return flags;
          }
          return register >= 0x3b && register <= 0x48 ? burst[register - 0x3b] : undefined;
        },
        write(register, value) {
          if (register === 0x6b && (value & 0x80) !== 0) {
            reset();
            return false;
          }
          return register !== 0x75;
        },
      });
      const field = registerTarget({
        address: () => 0x0c,
        read(register) {
          const scale = magnetometer.wide ? 0.15 : 0.6;
          if (register === 0x00) return 0x48;
          if (register === 0x02) return magnetometer.mode === 0 ? 0 : 1;
          if (register >= 0x03 && register <= 0x08) return little(['magneticX', 'magneticY', 'magneticZ'].map((name) => io.number(name) / scale))[register - 3] as number;
          if (register === 0x09) return magnetometer.wide ? 0x10 : 0;
          if (register === 0x0a) return magnetometer.mode | (magnetometer.wide ? 0x10 : 0);
          return register >= 0x10 && register <= 0x12 ? 128 : 0;
        },
        write(register, value) {
          if (register !== 0x0a) return;
          magnetometer.mode = value & 0x0f;
          magnetometer.wide = (value & 0x10) !== 0;
        },
      });
      let selected: I2cTarget = motion;
      const bypass = (): boolean => compass && ((memory[0x37] as number) & 2) !== 0 && ((memory[0x6a] as number) & 0x20) === 0;
      serveI2c(io, {
        matches: (candidate) => !(compass && io.low('ncs')) && (candidate === address() || (candidate === 0x0c && bypass())),
        start(read, candidate) {
          selected = candidate === 0x0c ? field : motion;
          return selected.start?.(read, candidate);
        },
        write: (byte) => selected.write(byte),
        read: () => selected.read(),
        stop: () => selected.stop?.(),
      });
      const period = (): number => (1 + (memory[0x19] as number)) / (((memory[0x1a] as number) & 7) === 0 ? 8000 : 1000);
      return {
        reset,
        step() {
          const enabled = ((memory[0x38] as number) & 1) !== 0 && !asleep();
          const [activeLow, latched] = [((memory[0x37] as number) & 0x80) !== 0, ((memory[0x37] as number) & 0x20) !== 0];
          if (!enabled) {
            sample.stop();
            io.set('int', activeLow);
            return;
          }
          if (sample.due()) {
            status |= 1;
            io.set('int', !activeLow);
            if (!latched) io.setAfter('int', activeLow, 50e-6);
          }
          if (latched && status === 0) io.set('int', activeLow);
          if (!sample.active) sample.start(period());
        },
        describe: () => ({
          sleeping: asleep(),
          accelerationX: io.number('accelerationX'),
          accelerationY: io.number('accelerationY'),
          accelerationZ: io.number('accelerationZ'),
          rotationX: io.number('rotationX'),
          rotationY: io.number('rotationY'),
          rotationZ: io.number('rotationZ'),
        }),
      };
    },
  });
}

const adxl345 = chip({
  id: 'adxl345',
  aliases: ['gy-291'],
  tr: '3 eksenli ivmeölçer (ADXL345)',
  en: '3-axis accelerometer (ADXL345)',
  category: 'sensor',
  pins: 'gnd:g vcc=vdd|vin|vs:p cs=ncs:i+ int1:o int2:o sdo=addr|alt:i- sda:c scl:c',
  supply: [2, 3.3, 0.14e-3],
  params: [...ACCELERATION_PARAMS, BUS_PULL],
  limits: ['Dokunma, serbest düşme ve hareketsizlik algılama ile FIFO modellenmez; kesme uçlarına yalnızca "veri hazır" yönlendirilir. SPI arabirimi modellenmez.', NOISE],
  check: 'Ölçüm biti, ±2…±16 g ölçekleri ve küçük uçlu sözcükler',
  tests: TESTS,
  build: (p) => busPulls(p, 'vcc'),
  program(io) {
    const memory = new Uint8Array(64);
    const sample = io.timer();
    let burst: number[] = [];
    let ready = false;
    const reset = (): void => {
      memory.fill(0);
      memory[0x2c] = 0x0a;
      ready = false;
    };
    reset();
    const measuring = (): boolean => ((memory[0x2d] as number) & 8) !== 0;
    serveI2c(io, memoryTarget(memory, {
      address: () => (io.low('cs') ? -1 : io.high('sdo') ? 0x1d : 0x53),
      start(read) {
        if (!read) return;
        const format = memory[0x31] as number;
        const full = (format & 8) !== 0;
        const limit = full ? 512 * 2 ** (format & 3) : 512;
        const scale = full ? 256 : 256 / 2 ** (format & 3);
        const values = ['accelerationX', 'accelerationY', 'accelerationZ'].map((name) => clamp(Math.round(io.number(name) * scale), -limit, limit - 1));
        burst = measuring() ? little((format & 4) !== 0 ? values.map((value) => value * (full ? 2 ** (3 - (format & 3)) : 64)) : values) : new Array<number>(6).fill(0);
      },
      special(register) {
        if (register === 0x00) return 0xe5;
        if (register === 0x30) return measuring() ? 0x83 : 0x02;
        if (register >= 0x32 && register <= 0x37) {
          ready = false;
          return burst[register - 0x32];
        }
        return undefined;
      },
      write: (register) => register >= 0x1d,
    }));
    return {
      reset,
      step() {
        const enabled = ((memory[0x2e] as number) & 0x80) !== 0 && measuring();
        if (!enabled) {
          sample.stop();
          ready = false;
        } else if (sample.due()) ready = true;
        if (enabled && !sample.active) sample.start(1 / (3200 / 2 ** (15 - ((memory[0x2c] as number) & 0x0f))));
        const inverted = ((memory[0x31] as number) & 0x20) !== 0;
        const second = ((memory[0x2f] as number) & 0x80) !== 0;
        io.set('int1', (ready && !second) !== inverted);
        io.set('int2', (ready && second) !== inverted);
      },
      describe: () => ({ measuring: measuring(), accelerationX: io.number('accelerationX'), accelerationY: io.number('accelerationY'), accelerationZ: io.number('accelerationZ') }),
    };
  },
});

const HMC_GAINS = [1370, 1090, 820, 660, 440, 390, 330, 230] as const;

const hmc5883l = chip({
  id: 'hmc5883l',
  aliases: ['gy-271'],
  tr: '3 eksenli manyetik alan algılayıcısı (HMC5883L)',
  en: '3-axis magnetometer (HMC5883L)',
  category: 'sensor',
  pins: 'vcc=vdd|vin:p gnd:g scl:c sda:c drdy:o',
  supply: [2.16, 3.3, 0.1e-3],
  params: [...MAGNETIC_PARAMS, BUS_PULL],
  limits: ['Kart üzerinde QMC5883L bulunan sürümler farklı adres ve kayıt kullanır; bu model gerçek HMC5883L\'dir (0x1E).', NOISE],
  check: 'Kazanç seçimi, X-Z-Y kayıt sırası ve "H43" kimliği',
  tests: TESTS,
  build: (p) => busPulls(p, 'vcc'),
  program(io) {
    let registers = [0x10, 0x20, 0x01];
    let data = [0, 0, 0, 0, 0, 0];
    const sample = io.timer();
    const measure = (): void => {
      const gain = HMC_GAINS[(registers[1] as number) >> 5] as number;
      data = big(['magneticX', 'magneticZ', 'magneticY'].map((name) => {
        const counts = Math.round((io.number(name) / 100) * gain);
        return Math.abs(counts) > 2047 ? -4096 : counts;
      }));
    };
    serveI2c(io, registerTarget({
      address: () => 0x1e,
      next: (register) => (register === 8 ? 3 : register === 12 ? 0 : register + 1),
      start(read) {
        if (read && (registers[2] as number) % 4 === 0) measure();
      },
      read(register) {
        if (register < 3) return registers[register] as number;
        if (register < 9) return data[register - 3] as number;
        return [1, 0x48, 0x34, 0x33][register - 9] ?? 0;
      },
      write(register, value) {
        if (register > 2) return;
        registers[register] = value;
        if (register === 2 && (value & 3) === 1) {
          measure();
          io.setAfter('drdy', false, 6e-3);
          io.setAfter('drdy', true, 6.25e-3);
        }
      },
    }));
    return {
      reset() {
        registers = [0x10, 0x20, 0x01];
        data = [0, 0, 0, 0, 0, 0];
        io.set('drdy', true);
      },
      step() {
        if (((registers[2] as number) & 3) !== 0) {
          sample.stop();
          return;
        }
        if (sample.due()) {
          io.set('drdy', false);
          io.setAfter('drdy', true, 250e-6);
        }
        if (!sample.active) sample.start(1 / ([0.75, 1.5, 3, 7.5, 15, 30, 75, 15][((registers[0] as number) >> 2) & 7] as number));
      },
      describe: () => ({ magneticX: io.number('magneticX'), magneticY: io.number('magneticY'), magneticZ: io.number('magneticZ') }),
    };
  },
});

/* ------------------------------------------------------------------ */
/* Işık ve renk                                                          */
/* ------------------------------------------------------------------ */

const bh1750 = chip({
  id: 'bh1750',
  aliases: ['gy-302'],
  tr: 'Ortam ışığı algılayıcısı (BH1750)',
  en: 'Ambient light sensor (BH1750)',
  category: 'sensor',
  pins: 'vcc=vdd|vin:p gnd:g scl:c sda:c addr=add:i- dvi:i+',
  supply: [2.4, 3.3, 0.12e-3],
  environment: ['illuminanceLux'],
  params: [BUS_PULL],
  limits: [NOISE],
  check: 'lüks = okunan / 1,2 ve ölçüm süresi ayarı',
  tests: TESTS,
  build: (p) => busPulls(p, 'vcc'),
  program(io) {
    let mode = 0;
    let time = 69;
    let readyAt = 0;
    let value = 0;
    const measure = (): void => {
      const gain = (mode & 0x0f) === 1 ? 2 : 1;
      const step = (mode & 0x0f) === 3 ? 4 : 1;
      value = clamp(Math.floor((io.number('illuminanceLux') * 1.2 * gain * time) / 69 / step) * step, 0, 65535);
    };
    serveI2c(io, commandTarget({
      address: () => (io.high('addr') ? 0x5c : 0x23),
      write(command, data) {
        if (data.length > 0) return;
        if (command === 0) mode = 0;
        else if (command === 7) value = 0;
        else if ((command & 0xf8) === 0x40) time = (time & 0x1f) | ((command & 7) << 5);
        else if ((command & 0xe0) === 0x60) time = (time & 0xe0) | (command & 0x1f);
        else if ((command & 0x30) !== 0) {
          mode = command;
          readyAt = io.timePs + ((command & 0x0f) === 3 ? 16 : 120) * MS * (time / 69);
        }
      },
      read() {
        if (mode !== 0 && io.timePs >= readyAt) {
          measure();
          if ((mode & 0x20) !== 0) mode = 0;
        }
        return [high(value), low(value)];
      },
    }));
    return {
      reset() {
        mode = 0;
        time = 69;
        value = 0;
      },
      describe: () => ({ illuminance: io.number('illuminanceLux'), reading: value / 1.2 }),
    };
  },
});

const tcs34725 = chip({
  id: 'tcs34725',
  tr: 'Renk algılayıcısı (TCS34725)',
  en: 'Colour sensor (TCS34725)',
  category: 'sensor',
  pins: 'led:i+ int:d sda:c scl:c 3v3=vo:a? gnd:g vin=vdd|vcc:p',
  supply: [2.7, 3.3, 0.25e-3],
  environment: ['illuminanceLux'],
  params: [
    live(numberParam('red', '%', 'Yüzeyin kırmızı yansıtması (etkileşimli).', { default: 60, min: 0, max: 100 })),
    live(numberParam('green', '%', 'Yüzeyin yeşil yansıtması (etkileşimli).', { default: 60, min: 0, max: 100 })),
    live(numberParam('blue', '%', 'Yüzeyin mavi yansıtması (etkileşimli).', { default: 60, min: 0, max: 100 })),
    BUS_PULL,
  ],
  limits: ['Sayımlar aydınlanma ve yansıtmayla doğrusaldır: 1000 lx, %100 yansıtma, 1× kazanç ve 100 ms\'de her kanal 2000 sayar. Beyaz LED açıkken (LED ucu yüksek) yüzeye 1000 lx eklenir.', NOISE],
  check: 'Kimlik, kazanç ve toplama süresiyle ölçeklenen sayımlar',
  tests: TESTS,
  build: (p) => busPulls(p, 'vin'),
  program(io) {
    const memory = new Uint8Array(32);
    const rail = io.source('3v3', { resistance: 1 });
    let pointer = 0;
    let increment = true;
    let enabledAt = 0;
    let expect = false;
    let burst: number[] = [];
    const time = (): number => (256 - (memory[1] as number)) * 2.4;
    const measure = (): number[] => {
      const light = io.number('illuminanceLux') + (io.high('led') ? 1000 : 0);
      const gain = [1, 4, 16, 60][(memory[0x0f] as number) & 3] as number;
      const limit = Math.min(65535, (256 - (memory[1] as number)) * 1024);
      const count = (share: number): number => clamp(Math.round((light / 1000) * (share / 100) * 2000 * gain * (time() / 100)), 0, limit);
      const channels = ['red', 'green', 'blue'].map((name) => count(io.number(name)));
      const clear = clamp(channels.reduce((sum, value) => sum + value, 0), 0, limit);
      return [clear, ...channels].flatMap((value) => [low(value), high(value)]);
    };
    serveI2c(io, {
      matches: (address) => address === 0x29,
      start(read) {
        expect = !read;
        if (read && (memory[0] as number) % 4 === 3 && io.timePs >= enabledAt + time() * MS) burst = measure();
      },
      write(byte) {
        if (expect) {
          expect = false;
          pointer = byte & 0x1f;
          increment = (byte & 0x60) === 0x20;
          return;
        }
        if (pointer === 0 && (byte & 3) === 3 && ((memory[0] as number) & 3) !== 3) enabledAt = io.timePs;
        memory[pointer] = byte;
        if (increment) pointer = (pointer + 1) & 0x1f;
      },
      read() {
        const register = pointer;
        // Komut baytı kendiliğinden artırmasa da ardışık okuma kitaplıklarda artırmalı kiple yapılır.
        pointer = (pointer + 1) & 0x1f;
        if (register === 0x12) return 0x44;
        if (register === 0x13) return burst.length > 0 ? 0x11 : 0;
        if (register >= 0x14 && register <= 0x1b) return burst[register - 0x14] ?? 0;
        return memory[register] as number;
      },
    });
    return {
      reset() {
        memory.fill(0);
        memory[1] = 0xff;
        burst = [];
      },
      step() {
        rail.set(Math.min(3.3, io.supply()));
        io.set('int', true);
      },
      describe: () => ({ red: io.number('red'), green: io.number('green'), blue: io.number('blue'), ledOn: io.high('led') }),
      visual: () => ({ ledIntensity: io.high('led') ? 1 : 0 }),
    };
  },
});

/* ------------------------------------------------------------------ */
/* Uzaklık                                                               */
/* ------------------------------------------------------------------ */

function timeOfFlight(id: 'vl53l0x' | 'vl53l1x'): ComponentSimulationModel {
  const long = id === 'vl53l1x';
  const reach = long ? 4 : 2;
  return chip({
    id,
    tr: `Lazerli uzaklık algılayıcısı (${id.toUpperCase()})`,
    en: `Laser distance sensor (${id.toUpperCase()})`,
    category: 'sensor',
    pins: 'vin=vdd|vcc:p gnd:g scl:c sda:c gpio1=int:d xshut=shut|nxshut:i+',
    supply: [2.6, 3.3, 19e-3],
    environment: ['distanceM'],
    params: [BUS_PULL],
    limits: [
      `Ölçüm başlatma, hazır biti ve uzaklık kayıtları modellenir; üretici sürücüsünün kalibrasyon ve ayar kayıtları yalnızca yazıldığı gibi geri okunur. Menzil ${reach} m'dir.`,
      'Yansıtma oranı, ortam ışığı ve ölçüm sapması modellenmez.',
    ],
    check: 'Başlat, hazır bitini bekle, milimetre oku',
    tests: TESTS,
    build: (p) => busPulls(p, 'vin'),
    program(io) {
      const memory = new Uint8Array(long ? 1024 : 256);
      let address = 0x29;
      let continuous = false;
      let ready = false;
      let millimetres = 0;
      const ranging = io.timer();
      const period = long ? 50e-3 : 33e-3;
      const [start, clear, identity] = long ? [0x0087, 0x0086, 0x010f] : [0x00, 0x0b, 0xc0];
      const inRange = (): boolean => millimetres < 8190;
      const target = memoryTarget(memory, {
        address: () => (io.low('xshut') ? -1 : address),
        pointerBytes: long ? 2 : 1,
        special(register) {
          if (register === identity) return long ? 0xea : 0xee;
          if (register === identity + 1) return long ? 0xcc : 0xaa;
          if (register === identity + 2) return 0x10;
          if (long) {
            if (register === 0x00e5) return 0x03;
            // GPIO1 varsayılan olarak alçakta etkindir: veri hazırken bit 0 = 0.
            if (register === 0x0031) return ready ? 0 : 1;
            if (register === 0x0089) return inRange() ? 9 : 2;
            if (register === 0x0096) return high(millimetres);
            if (register === 0x0097) return low(millimetres);
          } else {
            if (register === 0x00) return ranging.active && !continuous ? 1 : 0;
            if (register === 0x13) return ready ? 0x07 : 0;
            if (register === 0x14) return inRange() ? 0x5d : 0x0a;
            if (register === 0x1e) return high(millimetres);
            if (register === 0x1f) return low(millimetres);
            // Üretici sürücüsünün beklediği "hazır" işareti.
            if (register === 0x83) return 0x10;
          }
          return undefined;
        },
        write(register, value) {
          if (register === start) {
            const stop = long ? value === 0 : value === 0x01 && continuous;
            continuous = long ? value === 0x40 : (value & 0x02) !== 0;
            if (stop) ranging.stop();
            else ranging.start(period);
          } else if (register === clear && value !== 0) ready = false;
          else if (register === (long ? 0x0001 : 0x8a)) address = value & 0x7f;
        },
      });
      serveI2c(io, target);
      return {
        reset() {
          memory.fill(0);
          address = 0x29;
          continuous = false;
          ready = false;
          millimetres = 0;
        },
        step() {
          if (io.low('xshut')) {
            ranging.stop();
            ready = false;
          }
          if (ranging.due()) {
            const metres = io.number('distanceM');
            millimetres = metres >= 0 && metres <= reach ? Math.round(metres * 1000) : 8190;
            ready = true;
            if (continuous) ranging.start(period);
          }
          io.set('gpio1', !ready);
        },
        describe: () => ({ distance: io.number('distanceM'), reading: millimetres / 1000 }),
      };
    },
  });
}

/* ------------------------------------------------------------------ */
/* Nabız ve kan oksijeni                                                 */
/* ------------------------------------------------------------------ */

const max30102 = chip({
  id: 'max30102',
  aliases: ['max30105', 'max30100'],
  tr: 'Nabız ve kan oksijeni algılayıcısı (MAX30102)',
  en: 'Heart rate and blood oxygen sensor (MAX30102)',
  category: 'sensor',
  pins: 'vin=vdd|vcc:p scl:c sda:c int:d ird:n? rd:n? gnd:g',
  supply: [1.7, 3.3, 1.2e-3],
  environment: ['temperatureC'],
  params: [
    live(numberParam('heartRate', '1/min', 'Nabız (etkileşimli).', { default: 72, min: 30, max: 220 })),
    live(numberParam('bloodOxygen', '%', 'Kan oksijen doygunluğu (etkileşimli).', { default: 97, min: 60, max: 100 })),
    live(booleanParam('fingerPresent', 'Algılayıcıda parmak var mı (etkileşimli).', true)),
    BUS_PULL,
  ],
  limits: [
    'Nabız dalgası sabit biçimlidir (keskin sistol tepesi ve çentik); doygunluk R = (110 − SpO₂)/25 bağıntısıyla kırmızı ve kızılötesi genliklerine dağıtılır. Tıbbi doğruluk taşımaz.',
    'Kesme ucu yalnızca "yeni örnek" (PPG_RDY) ve "FIFO neredeyse dolu" bayraklarını izler.',
  ],
  check: 'FIFO işaretçileri, 18 bitlik örnekler, nabız periyodu',
  tests: TESTS,
  build: (p) => busPulls(p, 'vin'),
  program(io) {
    const memory = new Uint8Array(256);
    let startedAt = 0;
    let taken = 0;
    let bytes: number[] = [];
    const reset = (): void => {
      memory.fill(0);
      startedAt = 0;
      taken = 0;
      bytes = [];
    };
    const mode = (): number => (memory[0x09] as number) & 7;
    const running = (): boolean => mode() >= 2 && ((memory[0x09] as number) & 0x80) === 0;
    const rate = (): number => ([50, 100, 200, 400, 800, 1000, 1600, 3200][((memory[0x0a] as number) >> 2) & 7] as number) / 2 ** Math.min((memory[0x08] as number) >> 5, 5);
    const produced = (): number => (running() ? Math.floor(((io.timePs - startedAt) / 1e12) * rate()) : 0);
    const waiting = (): number => {
      const count = produced() - taken;
      if (count > 32) taken = produced() - 32;
      return Math.min(count, 32);
    };
    /** Kalp atışının ışık soğurma dalgası (0…1). */
    const pulse = (phase: number): number => Math.exp(-(((phase - 0.16) / 0.07) ** 2)) + 0.35 * Math.exp(-(((phase - 0.42) / 0.1) ** 2));
    const sampleBytes = (index: number): number[] => {
      const beat = (((index / rate()) * io.number('heartRate')) / 60) % 1;
      const finger = io.flag('fingerPresent');
      const ratio = (110 - io.number('bloodOxygen')) / 25;
      const channel = (register: number, depth: number): number => {
        const current = (memory[register] as number) / 0x1f;
        return clamp(Math.round((finger ? 110000 * (1 - depth * pulse(beat)) : 900) * current), 0, 0x3ffff);
      };
      const values = mode() === 2 ? [channel(0x0c, 0.02 * ratio)] : [channel(0x0c, 0.02 * ratio), channel(0x0d, 0.02)];
      return values.flatMap((value) => [value >> 16, (value >> 8) & 0xff, value & 0xff]);
    };
    serveI2c(io, memoryTarget(memory, {
      address: () => 0x57,
      next: (register) => (register === 0x07 ? 0x07 : register + 1),
      special(register) {
        if (register === 0xff) return 0x15;
        if (register === 0xfe) return 0x03;
        if (register === 0x00) return waiting() > 0 ? 0x40 : 0;
        if (register === 0x04) return (taken + waiting()) & 31;
        if (register === 0x06) return taken & 31;
        if (register === 0x07) {
          if (bytes.length === 0 && waiting() > 0) bytes = sampleBytes(taken++);
          return bytes.shift() ?? 0;
        }
        if (register === 0x1f) return twos(Math.floor(io.number('temperatureC')), 8);
        if (register === 0x20) return Math.round((io.number('temperatureC') - Math.floor(io.number('temperatureC'))) * 16) & 0x0f;
        return undefined;
      },
      write(register, value) {
        if (register === 0x09 && (value & 0x40) !== 0) {
          reset();
          return false;
        }
        if (register === 0x09 || register === 0x0a || register === 0x08 || (register === 0x04 && value === 0)) {
          memory[register] = value;
          startedAt = io.timePs;
          taken = 0;
          bytes = [];
        }
        return register < 0xfe;
      },
    }));
    const tick = io.timer();
    return {
      reset,
      step() {
        const enabled = running() && ((memory[0x02] as number) & 0xc0) !== 0;
        if (!enabled) tick.stop();
        else if (!tick.active) tick.start(1 / rate());
        tick.due();
        const full = waiting() >= 32 - ((memory[0x08] as number) & 0x0f);
        const pending = (((memory[0x02] as number) & 0x40) !== 0 && waiting() > 0) || (((memory[0x02] as number) & 0x80) !== 0 && full);
        io.set('int', !(enabled && pending));
      },
      describe: () => ({ heartRate: io.number('heartRate'), bloodOxygen: io.number('bloodOxygen'), measuring: running() }),
    };
  },
});

/* ------------------------------------------------------------------ */
/* Hava kalitesi (CCS811)                                                */
/* ------------------------------------------------------------------ */

const ccs811 = chip({
  id: 'ccs811',
  aliases: ['cjmcu-811'],
  tr: 'Hava kalitesi algılayıcısı (CCS811)',
  en: 'Air quality sensor (CCS811)',
  category: 'sensor',
  pins: 'vcc=vdd|vin:p gnd:g scl:c sda:c wak=wake|nwake:i int=nint:d rst=nreset|reset:i+ add=addr:i-',
  supply: [1.8, 3.3, 26e-3],
  params: [
    live(numberParam('co2', 'ppm', 'Eşdeğer CO₂ (etkileşimli).', { default: 600, min: 400, max: 8192 })),
    live(numberParam('tvoc', 'ppb', 'Uçucu organik bileşikler (etkileşimli).', { default: 40, min: 0, max: 1187 })),
    BUS_PULL,
  ],
  limits: ['Isınma süresi (20 dakika) ve taban çizgisi öğrenmesi modellenmez; ENV_DATA düzeltmesi uygulanmaz.', 'WAKE ucu alçak olmadan yonga adresini onaylamaz.'],
  check: 'Uygulama kipine geçiş, veri hazır biti, eCO₂ ve TVOC sözcükleri',
  tests: TESTS,
  build: (p) => busPulls(p, 'vcc'),
  program(io) {
    const tick = io.timer();
    let application = false;
    let mode = 0;
    let ready = false;
    let data = [0, 0, 0, 0];
    const status = (): number => (application ? 0x80 : 0) | 0x10 | (ready ? 0x08 : 0);
    const reset = (): void => {
      application = false;
      mode = 0;
      ready = false;
      data = [0, 0, 0, 0];
      tick.stop();
    };
    const period = (): number => [0, 1, 10, 60, 0.25][(mode >> 4) & 7] ?? 0;
    serveI2c(io, commandTarget({
      address: () => (io.low('wak') && !io.low('rst') ? (io.high('add') ? 0x5b : 0x5a) : -1),
      write(register, bytes) {
        if (register === 0xf4) application = true;
        else if (register === 0xff && bytes.length === 4) reset();
        else if (register === 0x01 && bytes.length === 1) {
          mode = bytes[0] as number;
          tick.stop();
        }
      },
      read(register) {
        if (register === 0x20) return [0x81];
        if (register === 0x21) return [0x12];
        if (register === 0x00) return [status()];
        if (register === 0x01) return [mode];
        if (register === 0x02) {
          const frame = [...data, status(), 0, 0x15, 0x9f];
          ready = false;
          return frame;
        }
        return register === 0x11 ? [0x84, 0x7b] : [0, 0];
      },
    }));
    return {
      reset,
      step() {
        if (io.low('rst')) reset();
        if (tick.due()) {
          data = big([io.number('co2'), io.number('tvoc')]);
          ready = true;
        }
        if (application && period() > 0 && !tick.active) tick.start(period());
        io.set('int', !(ready && (mode & 8) !== 0));
      },
      describe: () => ({ co2: io.number('co2'), tvoc: io.number('tvoc'), measuring: application && period() > 0 }),
    };
  },
});

export const BUS_SENSOR_MODELS: ComponentSimulationModel[] = [
  ds1621,
  lm75a,
  infraredThermometer,
  thermocoupleConverter('max6675'),
  thermocoupleConverter('max31855'),
  aht10,
  htu21d,
  boschEnvironment('bmp280'),
  boschEnvironment('bme280'),
  bmp180,
  bme680,
  inertialUnit('mpu6050'),
  inertialUnit('mpu9250'),
  adxl345,
  hmc5883l,
  bh1750,
  tcs34725,
  timeOfFlight('vl53l0x'),
  timeOfFlight('vl53l1x'),
  max30102,
  ccs811,
];

