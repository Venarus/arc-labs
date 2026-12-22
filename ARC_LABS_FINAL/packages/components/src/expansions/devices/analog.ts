/** Special analog circuits, audio amplifiers, references and current sensors. */
import type { DeviceRow } from './types.js';

const BRIDGE_DETAIL = 'Köprü çıkışlı D sınıfı yükselteç ortalama değer modeliyle çözülür: anahtarlama dalgası gösterilmez.';

export const ANALOG_DEVICES: readonly DeviceRow[] = [
  /* ---- references, current and multiplier circuits */
  { match: /^tl431$/, family: 'voltage-reference', model: 'shunt-reference', map: { v_ref: 'referenceVoltage' }, ratings: { maxCurrent: ['io_max'] } },
  { match: /^acs712$/, family: 'current-sensor', model: 'hall-current-sensor', map: { sensitivity: 'sensitivity' }, ratings: { maxCurrent: ['range_max'] } },
  { match: /^ina169$/, family: 'current-sensor', model: 'current-shunt-amplifier' },
  { match: /^ad633$/, family: 'analog-multiplier', model: 'analog-multiplier' },
  { match: /^mc1496$/, family: 'analog-multiplier', model: 'balanced-modulator' },
  { match: /^ca3080$/, family: 'opamp', model: 'ota', detail: 'Akım çıkışlı (OTA) yükselteç: geçiş iletkenliği kutuplama akımıyla ayarlanır.' },
  { match: /^lm13700$/, family: 'opamp', model: 'ota-dual', detail: 'İki akım çıkışlı yükselteç (OTA), doğrusallaştırma diyotları ve Darlington tamponlar.' },

  /* ---- comparators, converters between voltage and frequency, indicators */
  { match: /^lm311$/, family: 'comparator', model: 'lm311' },
  { match: /^lm331$/, family: 'voltage-to-frequency', model: 'voltage-to-frequency' },
  { match: /^lm567$/, family: 'tone-decoder', model: 'tone-decoder' },
  { match: /^lm3914$/, family: 'led-driver', model: 'led-bar-driver', fixed: { scale: 'linear' }, detail: 'Doğrusal ölçekli on basamaklı LED göstergesi.' },
  { match: /^lm3915$/, family: 'led-driver', model: 'led-bar-driver', fixed: { scale: 'log' }, detail: 'Basamakları 3 dB aralıklı on basamaklı LED göstergesi.' },
  { match: /^lm3916$/, family: 'led-driver', model: 'led-bar-driver', fixed: { scale: 'vu' }, detail: 'VU ölçekli on basamaklı LED göstergesi.' },

  /* ---- analog-to-digital and digital-to-analog converters */
  { match: /^adc080[1-4]$/, family: 'adc', model: 'adc0804' },
  { match: /^adc080[89]$/, family: 'adc', model: 'adc0809' },
  { match: /^adc0832$/, family: 'adc', model: 'adc0832' },
  { match: /^tlc549$/, family: 'adc', model: 'tlc549' },
  ...['mcp3002', 'mcp3004', 'mcp3008', 'mcp3201', 'mcp3202', 'mcp3204', 'mcp3208'].map(
    (model): DeviceRow => ({ match: new RegExp(`^${model}$`), family: 'adc', model }),
  ),
  { match: /^ads1115(-module)?$/, family: 'adc', model: 'ads1115' },
  { match: /^ads1015(-module)?$/, family: 'adc', model: 'ads1015' },
  { match: /^pcf8591$/, family: 'adc', model: 'pcf8591' },
  { match: /^mcp4725$/, family: 'dac', model: 'mcp4725' },
  { match: /^mcp4822$/, family: 'dac', model: 'mcp4822' },
  { match: /^mcp4921$/, family: 'dac', model: 'mcp4921' },
  { match: /^mcp4922$/, family: 'dac', model: 'mcp4922' },
  { match: /^tlc5615$/, family: 'dac', model: 'tlc5615' },
  { match: /^dac0808$/, family: 'dac', model: 'dac0808' },
  { match: /^hx711$/, family: 'adc', model: 'hx711' },
  { match: /^hx711-module$/, family: 'adc', model: 'hx711-module' },
  { match: /^ina219$/, family: 'current-sensor', model: 'ina219' },
  { match: /^ina226$/, family: 'current-sensor', model: 'ina226' },
  { match: /^ina219-module$/, family: 'current-sensor', model: 'ina219-module', map: { resistance: 'shuntResistance' }, ratings: { maxCurrent: ['i_rated'] } },

  /* ---- function generators, delay */
  { match: /^icl8038$/, family: 'function-generator-ic', model: 'icl8038' },
  { match: /^xr2206$/, family: 'function-generator-ic', model: 'xr2206' },
  { match: /^pt2399$/, family: 'delay-line', model: 'echo-processor' },

  /* ---- audio power */
  { match: /^lm386$/, family: 'audio-amplifier', model: 'lm386' },
  { match: /^lm1875$/, family: 'audio-amplifier', model: 'power-opamp', fixed: { outputCurrentLimit: 4, gainBandwidth: 5.5e6, slewRate: 8e6 } },
  { match: /^(tda2030|tda2050)$/, family: 'audio-amplifier', model: 'power-opamp', fixed: { outputCurrentLimit: 3.5 } },
  { match: /^tda2003$/, family: 'audio-amplifier', model: 'tda2003' },
  { match: /^tba820m$/, family: 'audio-amplifier', model: 'tba820m' },
  { match: /^tda2822m$/, family: 'audio-amplifier', model: 'tda2822m' },
  { match: /^tda7294$/, family: 'audio-amplifier', model: 'tda7294' },
  { match: /^pam8403$/, family: 'audio-amplifier', model: 'pam8403', detail: BRIDGE_DETAIL },
];
