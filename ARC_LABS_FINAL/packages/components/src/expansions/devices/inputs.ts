/**
 * The inputs devices offer while a circuit runs. An input has one meaning, one unit and one range in
 * the whole library: a humidity is a humidity, whichever sensor measures it.
 */
import type { DeviceInput } from './types.js';

const CELSIUS = { unit: 'degC', unitSymbol: '°C' } as const;
const PERCENT = { unit: 'percent', unitSymbol: '%' } as const;

export const DEVICE_INPUTS: Readonly<Record<string, DeviceInput>> = {
  /* ---- environment */
  temperature: { name: { tr: 'Sıcaklık', en: 'Temperature' }, ...CELSIUS, min: -55, max: 150, environment: 'temperatureC' },
  illuminance: { name: { tr: 'Aydınlatma şiddeti', en: 'Illuminance' }, unit: 'lx', unitSymbol: 'lx', min: 0, max: 100000, environment: 'illuminanceLux' },
  distance: { name: { tr: 'Mesafe', en: 'Distance' }, unit: 'm', unitSymbol: 'm', min: 0, max: 12, environment: 'distanceM' },
  magneticField: { name: { tr: 'Manyetik akı yoğunluğu', en: 'Magnetic flux density' }, unit: 'T', unitSymbol: 'T', min: -0.5, max: 0.5, environment: 'magneticFieldT' },

  /* ---- controls */
  pressed: { name: { tr: 'Basılı', en: 'Pressed' } },
  touched: { name: { tr: 'Dokunuluyor', en: 'Touched' } },
  angle: { name: { tr: 'Mil açısı', en: 'Shaft angle' }, unit: 'deg', unitSymbol: '°', min: -3600, max: 3600 },
  x: { name: { tr: 'X ekseni', en: 'X axis' }, unit: 'ratio', min: -1, max: 1, note: '−1: sol uç, 0: orta, 1: sağ uç.' },
  y: { name: { tr: 'Y ekseni', en: 'Y axis' }, unit: 'ratio', min: -1, max: 1, note: '−1: alt uç, 0: orta, 1: üst uç.' },
  key: {
    name: { tr: 'Basılı tuş', en: 'Pressed key' },
    choices: ['none', '1', '2', '3', 'A', '4', '5', '6', 'B', '7', '8', '9', 'C', '*', '0', '#', 'D'],
    note: 'none: hiçbir tuşa basılmıyor.',
  },

  /* ---- sound */
  soundLevel: { name: { tr: 'Ses düzeyi', en: 'Sound level' }, unit: 'dB', unitSymbol: 'dB', min: 0, max: 130 },
  soundFrequency: { name: { tr: 'Ses frekansı', en: 'Sound frequency' }, unit: 'Hz', unitSymbol: 'Hz', min: 20, max: 20000, model: 'frequency' },

  /* ---- values of a series part */
  wiperStart: { name: { tr: 'Başlangıç konumu', en: 'Start position' }, ...PERCENT, min: 0, max: 100 },
};
