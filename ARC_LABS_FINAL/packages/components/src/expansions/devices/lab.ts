/** Laboratuvar aletleri: multimetreler, osiloskoplar, üreteçler, panel ölçerler, programlayıcılar. */
import type { ParameterValue } from '../../shared/types.js';
import type { DeviceRow } from './types.js';

const CURRENT_JACKS = 'Akım, prob akım yuvasındayken ölçülür: yuva seçimi gerçek aletteki gibidir ve ölçüm kademesi "Ölçüm" denetiminden seçilir.';

/** Multimetrelerin yuva adları: parça adı -> modelin uçları (v, a, ma). */
const MULTIMETERS: readonly (readonly [slug: string, pins: Record<string, string>, detail: string])[] = [
  ['dt830b', { '10adc': 'a', vohmma: 'v' }, 'Akım 10ADC yuvasından ölçülür; VΩmA yuvasının mA kademeleri modellenmez.'],
  ['dt9205a', { '20a': 'a', ma: 'ma', vohm: 'v' }, CURRENT_JACKS],
  ['fluke-117', { a: 'a', vohm: 'v' }, CURRENT_JACKS],
  ['fluke-87v', { a: 'a', maua: 'ma', vohm: 'v' }, CURRENT_JACKS],
  ['ut61e', { a: 'a', uama: 'ma', vohmhz: 'v' }, CURRENT_JACKS],
];

/** Bir osiloskobun ön panel denetimleri: her kanalın ölçeği, zaman tabanı ve tetik. */
const scopeInputs = (channels: 2 | 4): Record<string, ParameterValue> => ({
  timeDiv: '0.001',
  voltsDiv1: '1',
  voltsDiv2: '1',
  ...(channels === 4 ? { voltsDiv3: '1', voltsDiv4: '1', triggerSource4: '1' } : { triggerSource: '1' }),
  triggerLevel: 0,
  running: true,
});

const generatorChannel = (channel: 1 | 2, waveform: string, frequency: number, on: boolean): Record<string, ParameterValue> => ({
  [`waveform${channel}`]: waveform,
  [`frequency${channel}`]: frequency,
  [`amplitude${channel}`]: 1,
  [`offset${channel}`]: 0,
  [`dutyCycle${channel}`]: 0.5,
  [`output${channel}`]: on,
});

export const LAB_DEVICES: readonly DeviceRow[] = [
  ...MULTIMETERS.map(
    ([slug, pins, detail]): DeviceRow => ({
      match: new RegExp(`^${slug}$`),
      family: 'instrument',
      model: 'multimeter-handheld',
      pins,
      values: (value) => ({ maxCurrent: value('dc_i_max') ?? 10, maxResistance: value('r_max') ?? 40e6 }),
      inputs: { meterMode: 'dc-voltage' },
      ratings: { maxVoltage: ['dc_v_max'] },
      detail,
    }),
  ),
  {
    match: /^ds1054z$/,
    family: 'instrument',
    model: 'oscilloscope-4-channel',
    inputs: scopeInputs(4),
    detail: 'Kanal girişleri devrenin toprağına göre 1 MΩ\'dur; ekran izi zaman analizinde ve canlı simülasyonda oluşur.',
  },
  {
    match: /^(sds1202x-e|tbs1052b)$/,
    family: 'instrument',
    model: 'oscilloscope-4-channel',
    pins: { ext_trig: 'ext' },
    inputs: scopeInputs(2),
    detail: 'Kanal girişleri devrenin toprağına göre 1 MΩ\'dur; ekran izi zaman analizinde ve canlı simülasyonda oluşur. Dış tetik girişi yalnızca yüktür.',
  },
  {
    match: /^(dg1022z|fy6900-60m)$/,
    family: 'instrument',
    model: 'function-generator-2-channel',
    pins: { ext_in: 'ext' },
    inputs: { ...generatorChannel(1, 'sine', 1000, true), ...generatorChannel(2, 'square', 1000, false) },
    detail: 'Çıkışlar devrenin toprağına göredir ve 50 Ω çıkış direnci taşır. Ayar değişince canlı simülasyon yeniden başlar.',
  },
  {
    match: /^dps5005$/,
    family: 'dc-dc-module',
    model: 'dc-dc-module',
    values: (value) => ({ topology: 'buck', minimumInput: value('vin_min') ?? 6, minimumOutput: 0, maximumOutput: value('vout_max') ?? 50, dropout: 1.1 }),
    inputs: { setVoltage: 5, setCurrent: 1 },
    detail: 'Gerilim ve akım sınırı ön panelden ayarlanır; akım sınıra gelince alet sabit akıma geçer. Çıkış, girişten en az 1,1 V düşük kalır.',
  },
  {
    match: /^85c1-v-30v$/,
    family: 'panel-meter',
    model: 'panel-meter',
    fixed: { quantity: 'voltage' },
    values: (value) => ({ fullScale: value('range_max') ?? 30 }),
  },
  {
    match: /^85c1-a-5a$/,
    family: 'panel-meter',
    model: 'panel-meter',
    fixed: { quantity: 'current' },
    values: (value) => ({ fullScale: value('range_max') ?? 5 }),
    detail: 'Ampermetre devreye seri bağlanır; paralel bağlanırsa kaynağı kısa devre eder.',
  },
  {
    match: /^panel-voltmeter-0_56in$/,
    family: 'panel-meter',
    model: 'panel-voltmeter',
    values: (value) => ({ range: value('range_max') ?? 100, minimumSupply: value('vcc_min') ?? 4.5 }),
    detail: 'Kırmızı uç besleme, siyah uç toprak, üçüncü uç ölçüm girişidir.',
  },
  {
    match: /^logic-analyzer-8ch-24mhz$/,
    family: 'instrument',
    model: 'logic-analyzer',
    skip: ['clk'],
    inputs: { timeDiv: '0.001' },
    detail: 'USB\'den beslenir. Ekran 1. kanalın yükselen kenarına hizalanır; CLK girişi kullanılmaz.',
  },
  {
    match: /^(usbasp|st-link-v2-mini)$/,
    family: 'programmer',
    model: 'usb-programmer',
    pins: { vcc: 'v5', '5_0v': 'v5', '3_3v': 'v3' },
    inputs: { plugged: true },
    detail: 'Kartın kodu "Kod" sekmesinden verilir: programlayıcının devreye etkisi yalnızca beslemesidir.',
  },
];
