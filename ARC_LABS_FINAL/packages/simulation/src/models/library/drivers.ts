/**
 * Motor sürücü tümdevreleri: L293D (dörtlü yarım H köprü) ve L298 (çift tam köprü).
 *
 * Her kanal bir `HalfBridgeOutput` elemanıdır (src/models/elements/driver.ts): veri sayfasının
 * işlev tablosu (EN = H: Y = A; EN = L: Y kapalı), tek yönlü kaynak/batan çıkış katı ve durum
 * başına durgun besleme akımları. L293D'nin iç kenetleme diyotları ayrı diyot elemanlarıdır.
 *
 * Kaynaklar
 *   L293D: Texas Instruments, "L293x Quadruple Half-H Drivers", SLRS008D (Ocak 2016):
 *          §5 bacak işlevleri, §6.1 mutlak en büyük değerler, §6.3 önerilen çalışma koşulları,
 *          §6.5 elektriksel özellikler, §6.6 anahtarlama özellikleri, §8.4 işlev tablosu.
 *   L298:  STMicroelectronics, "L298 Dual full-bridge driver", DS0218 Rev 5 (Ekim 2023):
 *          Tablo 1 mutlak en büyük değerler, Tablo 3 bacak işlevleri, Tablo 4 elektriksel özellikler.
 *
 * Veri sayfasında olmayan hiçbir sayı varsayılan değer yapılmamıştır; bir modelleme seçimi
 * gerektiğinde (L293D'nin tek test noktalı doyma gerilimi, eşiğin garanti aralığındaki yeri)
 * bu seçim `limitations` içinde açıkça yazılıdır.
 */

import { Diode } from '../elements/diode.ts';
import { HalfBridgeOutput, type HalfBridgeParameters } from '../elements/driver.ts';
import { IdealShort } from '../elements/passive.ts';
import type { AnalogBuildContext, ComponentSimulationModel, ParamReader, RatingCheckContext } from '../types.ts';
import { numberParam, optionalPin, pin, validated } from './helpers.ts';

const DRIVER_TESTS = 'tests/models/drivers.test.ts';

/** Isıl gerilim kT/q, 25 °C (kenetleme diyodunun veri sayfası noktasına uydurulması için). */
const VT_25C = (1.380649e-23 * 298.15) / 1.602176634e-19;

interface ChannelSpec {
  input: string;
  enable: string;
  output: string;
}

/** Kanalın mantık girişi bağlı değilse: mantık toprağına bağlanır (alçak) ve uyarı verilir. */
function logicNode(ctx: AnalogBuildContext, pinId: string, ground: number): number {
  if (ctx.isConnected(pinId)) return ctx.node(pinId);
  ctx.diagnostics.add('DIG_FLOATING_INPUT', {
    params: { componentId: ctx.componentId, pinId },
    componentIds: [ctx.componentId],
    dedupeKey: `driver-floating|${ctx.componentId}|${pinId}`,
  });
  return ground;
}

function supplyWarning(ctx: AnalogBuildContext, detail: string, key: string): void {
  ctx.diagnostics.add('ELEC_SUPPLY_INVALID', {
    params: { componentId: ctx.componentId, detail },
    componentIds: [ctx.componentId],
    dedupeKey: `driver-supply|${ctx.componentId}|${key}`,
  });
}

function rating(ctx: RatingCheckContext, code: 'ELEC_OVERCURRENT' | 'ELEC_OVERVOLTAGE', value: string, limit: string, key: string): void {
  ctx.diagnostics.add(code, {
    params: { componentId: ctx.componentId, value, limit },
    componentIds: [ctx.componentId],
    time: ctx.time,
    dedupeKey: `driver-rating|${ctx.componentId}|${key}`,
  });
}

const format = (value: number, unit: string): string => `${Number(value.toPrecision(3))} ${unit}`;

/* ------------------------------------------------------------------ */
/* L293D                                                                */
/* ------------------------------------------------------------------ */

const L293D_CHANNELS: ChannelSpec[] = [
  { input: 'in1', enable: 'en12', output: 'out1' },
  { input: 'in2', enable: 'en12', output: 'out2' },
  { input: 'in3', enable: 'en34', output: 'out3' },
  { input: 'in4', enable: 'en34', output: 'out4' },
];
const L293D_GROUNDS = ['gnd1', 'gnd2', 'gnd3', 'gnd4'];

function l293dChannelParameters(p: ParamReader): HalfBridgeParameters {
  const resistance = p.num('outputResistance');
  const test = p.num('saturationTestCurrent');
  return {
    inputThreshold: p.num('inputThreshold'),
    minLogicSupply: p.num('minLogicSupply'),
    // Doyma gerilimi test akımında veri sayfasının tipik değerine eşit olacak biçimde: V0 = V_doyma − R·I_test.
    sourceDrop: Math.max(0, p.num('sourceSaturationVoltage') - resistance * test),
    sourceResistance: resistance,
    sinkDrop: Math.max(0, p.num('sinkSaturationVoltage') - resistance * test),
    sinkResistance: resistance,
    transitionTime: p.num('transitionTime'),
    // Veri sayfası değerleri dört kanalın birlikte aynı durumda olduğu ölçümlerdir: kanal başına dörtte biri.
    logicCurrent: { high: p.num('logicSupplyCurrentHigh') / 4, low: p.num('logicSupplyCurrentLow') / 4, off: p.num('logicSupplyCurrentOff') / 4 },
    supplyCurrent: { high: p.num('outputSupplyCurrentHigh') / 4, low: p.num('outputSupplyCurrentLow') / 4, off: p.num('outputSupplyCurrentOff') / 4 },
  };
}

export const l293dModel: ComponentSimulationModel = {
  modelId: 'l293d',
  aliases: ['l293dne', 'l293dn', 'l293d-dip16'],
  displayName: { tr: 'L293D dörtlü yarım H köprü sürücüsü', en: 'L293D quadruple half-H driver' },
  category: 'analog-ic',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'behavioral',
  pins: [
    optionalPin('en12', ['1', '1,2en', 'en1,2', 'enable1']),
    optionalPin('in1', ['2', '1a']),
    optionalPin('out1', ['3', '1y']),
    optionalPin('gnd1', ['4', 'gnd_4', 'gnd'], 'ground'),
    optionalPin('gnd2', ['5', 'gnd_5'], 'ground'),
    optionalPin('out2', ['6', '2y']),
    optionalPin('in2', ['7', '2a']),
    pin('vcc2', ['8', 'vs', 'vcc_2'], 'power'),
    optionalPin('en34', ['9', '3,4en', 'en3,4', 'enable2']),
    optionalPin('in3', ['10', '3a']),
    optionalPin('out3', ['11', '3y']),
    optionalPin('gnd3', ['12', 'gnd_12'], 'ground'),
    optionalPin('gnd4', ['13', 'gnd_13'], 'ground'),
    optionalPin('out4', ['14', '4y']),
    optionalPin('in4', ['15', '4a']),
    pin('vcc1', ['16', 'vss', 'vcc_1'], 'power'),
  ],
  parameters: [
    numberParam('inputThreshold', 'V', 'A ve EN girişlerinin modeldeki eşiği. Veri sayfası V_IL ≤ 1,5 V ve V_IH ≥ 2,3 V garanti eder; model bu aralığın ortasını kullanır.', { default: 1.9, min: 1.5, max: 2.3 }),
    numberParam('minLogicSupply', 'V', 'Çıkışların çalıştığı en küçük VCC1 (önerilen çalışma koşulu: 4,5 V).', { default: 4.5, min: 0 }),
    numberParam('sourceSaturationVoltage', 'V', 'VCC2 − V_OH, I_OH = −0,6 A (tipik 1,4 V; en çok 1,8 V).', { default: 1.4, min: 0 }),
    numberParam('sinkSaturationVoltage', 'V', 'V_OL, I_OL = 0,6 A (tipik 1,2 V; en çok 1,8 V).', { default: 1.2, min: 0 }),
    numberParam('saturationTestCurrent', 'A', 'Doyma gerilimlerinin ölçüldüğü akım (veri sayfası: 0,6 A).', { default: 0.6, min: 0, exclusiveMin: true }),
    numberParam('outputResistance', 'Ω', 'Doyma geriliminin akımla değişimi için seri direnç. Veri sayfası tek bir test noktası verir; eğim belirtilmez (modelleme seçimi, bkz. sınırlamalar).', { default: 0.05, min: 0, exclusiveMin: true }),
    numberParam('clampVoltage', 'V', 'Çıkış kenetleme diyodunun 0,6 A’deki ileri gerilimi (V_OKH − VCC2 ve |V_OKL|, tipik 1,3 V).', { default: 1.3, min: 0, exclusiveMin: true }),
    numberParam('transitionTime', 's', 'Çıkış geçiş süresi (t_TLH = t_THL, tipik 300 ns, L293DNE).', { default: 300e-9, min: 0 }),
    numberParam('logicSupplyCurrentHigh', 'A', 'I_CC1, bütün çıkışlar yüksek (tipik 13 mA).', { default: 13e-3, min: 0 }),
    numberParam('logicSupplyCurrentLow', 'A', 'I_CC1, bütün çıkışlar alçak (tipik 35 mA).', { default: 35e-3, min: 0 }),
    numberParam('logicSupplyCurrentOff', 'A', 'I_CC1, bütün çıkışlar kapalı (tipik 8 mA).', { default: 8e-3, min: 0 }),
    numberParam('outputSupplyCurrentHigh', 'A', 'I_CC2, bütün çıkışlar yüksek (tipik 14 mA).', { default: 14e-3, min: 0 }),
    numberParam('outputSupplyCurrentLow', 'A', 'I_CC2, bütün çıkışlar alçak (tipik 2 mA).', { default: 2e-3, min: 0 }),
    numberParam('outputSupplyCurrentOff', 'A', 'I_CC2, bütün çıkışlar kapalı (tipik 2 mA).', { default: 2e-3, min: 0 }),
  ],
  limitations: [
    'İşlev tablosu (TI SLRS008D §8.4): EN = H iken Y = A; EN = L iken çıkış kapalıdır (yüksek empedans). Eşik, garanti edilen ' +
      'V_IL ≤ 1,5 V / V_IH ≥ 2,3 V aralığının ortasında (1,9 V) tek bir değerdir; gerçek eşik bu aralıkta herhangi bir yerdedir ve histerezis yoktur.',
    'Çıkış katı tek yönlüdür: kaynak katı akım çekemez, batan katı akım veremez. Doyma gerilimi test akımında (0,6 A) veri sayfasının ' +
      'tipik değerine (1,4 V / 1,2 V) eşittir; veri sayfası tek nokta verdiği için akımla değişimi 0,05 Ω’luk seri dirençle temsil edilir ' +
      '(modelleme seçimi). Dirsek 5 mV ile yumuşatılmıştır: çok hafif yükte çıkış birkaç on mV yükselir.',
    'Kenetleme diyotları (Y → VCC2, GND → Y) ideal (n = 1) diyot olarak, veri sayfasının tek noktasına (0,6 A’de 1,3 V) uydurulmuştur; ' +
      'düşük akımda gerçek diyottan daha yüksek ileri gerilim verir.',
    'Besleme akımları veri sayfasının "bütün çıkışlar yüksek / alçak / kapalı" tipik değerlerinin kanal başına dörtte biridir; karışık ' +
      'durumlarda toplanır. Giriş akımları (µA mertebesi) modellenmez.',
    'Modellenmeyenler: yayılım gecikmesi (t_PLH = 800 ns, t_PHL = 400 ns; yalnızca 300 ns geçiş süresi), ısıl koruma ve ısınma, ' +
      'tepe akımı süresi, VCC1 < 4,5 V altındaki davranış (çıkışlar kapalı sayılır ve uyarı verilir). Bağlı olmayan A / EN girişi alçak sayılır ve uyarı verilir.',
    'Dört toprak bacağı (4, 5, 12, 13) kılıfın içinde aynı düğümdür: bağlı olanlar model içinde birleştirilir. Kartta hepsinin toprağa ' +
      'bağlanması gerekir (ısı yayma).',
  ],
  validation: validated('İşlev tablosu, test akımında V_OH / V_OL, kenetleme diyodu (endüktif yük), durgun besleme akımları ve tam köprüyle DC motor yön değiştirme analitik/bağımsız çözümleri', DRIVER_TESTS),
  ratings: {
    maxCurrent: 0.6,
    maxVoltage: 36,
    source: 'TI SLRS008D §6.1: sürekli çıkış akımı ±600 mA (L293D), VCC1 ve VCC2 en çok 36 V, giriş gerilimi en çok 7 V',
  },
  buildAnalog(ctx: AnalogBuildContext): void {
    const grounds = L293D_GROUNDS.filter((id) => ctx.isConnected(id));
    if (grounds.length === 0) {
      supplyWarning(ctx, 'toprak bacaklarından (4, 5, 12, 13) hiçbiri bağlı değil; sürücü çalışmıyor', 'ground');
      return;
    }
    const groundPin = grounds[0] as string;
    const ground = ctx.node(groundPin);
    // Kılıfın içinde birleşik toprak bacakları.
    for (const other of grounds.slice(1)) {
      if (ctx.node(other) !== ground) ctx.add(new IdealShort(ctx.elementId(`gnd.${other}`), ctx.componentId, ground, ctx.node(other), [groundPin, other]));
    }
    if (!ctx.isConnected('vcc1')) supplyWarning(ctx, 'VCC1 (16) bağlı değil: mantık beslemesi yok, çıkışlar kapalı', 'vcc1');
    if (!ctx.isConnected('vcc2')) supplyWarning(ctx, 'VCC2 (8) bağlı değil: çıkış katının beslemesi yok', 'vcc2');
    const logic = ctx.isConnected('vcc1') ? ctx.node('vcc1') : ground;
    const supply = ctx.isConnected('vcc2') ? ctx.node('vcc2') : ground;
    const parameters = l293dChannelParameters(ctx.params);
    // Kenetleme diyodu: I = I_s·(e^(V/V_T) − 1), 0,6 A’de V = clampVoltage.
    const clampIs = 0.6 / Math.expm1(ctx.params.num('clampVoltage') / VT_25C);
    L293D_CHANNELS.forEach((channel, index) => {
      if (!ctx.isConnected(channel.output)) return;
      const k = index + 1;
      const input = logicNode(ctx, channel.input, ground);
      const enable = logicNode(ctx, channel.enable, ground);
      const out = ctx.node(channel.output);
      ctx.add(
        new HalfBridgeOutput(
          ctx.elementId(`ch${k}`),
          ctx.componentId,
          [input, enable, out, supply, ground, ground, logic],
          [ctx.isConnected(channel.input) ? channel.input : null, ctx.isConnected(channel.enable) ? channel.enable : null, channel.output, ctx.isConnected('vcc2') ? 'vcc2' : null, groundPin, groundPin, ctx.isConnected('vcc1') ? 'vcc1' : null],
          parameters,
        ),
      );
      // Üst kenetleme diyodu VCC2 bacağına gider; VCC2 bağlı değilse diyodun bağlanacağı bir düğüm yoktur.
      if (ctx.isConnected('vcc2')) {
        ctx.add(new Diode(ctx.elementId(`ch${k}.dh`), ctx.componentId, out, supply, { is: clampIs, n: 1 }, [channel.output, 'vcc2']));
      }
      ctx.add(new Diode(ctx.elementId(`ch${k}.dl`), ctx.componentId, ground, out, { is: clampIs, n: 1 }, [groundPin, channel.output]));
    });
  },
  describeState(ctx) {
    const state: Record<string, string | number | boolean> = {};
    const quantities: Record<string, number> = {};
    L293D_CHANNELS.forEach((_channel, index) => {
      const k = index + 1;
      const level = ctx.quantities[`ch${k}.state`];
      if (level === undefined) return;
      state[`ch${k}`] = level > 0 ? 'high' : level < 0 ? 'low' : 'off';
      quantities[`ch${k}.outputCurrent`] = ctx.quantities[`ch${k}.outputCurrent`] ?? 0;
    });
    return { state, quantities };
  },
  currentRatingPins: ['out1', 'out2', 'out3', 'out4'],
  checkRatings(ctx) {
    const ground = Math.min(...L293D_GROUNDS.map((id) => ctx.pinVoltages[id]).filter((v): v is number => v !== undefined), Number.POSITIVE_INFINITY);
    const reference = Number.isFinite(ground) ? ground : 0;
    const logic = (ctx.pinVoltages.vcc1 ?? reference) - reference;
    if (ctx.pinVoltages.vcc1 !== undefined && (logic < 4.5 || logic > 7)) {
      supplyRange(ctx, `VCC1 = ${format(logic, 'V')}; önerilen çalışma aralığı 4,5 … 7 V (TI SLRS008D §6.3)${logic < 4.5 ? '; model çıkışları kapalı sayar' : ''}`, 'vcc1-range');
    }
    for (const id of ['in1', 'in2', 'in3', 'in4', 'en12', 'en34']) {
      const v = (ctx.pinVoltages[id] ?? reference) - reference;
      if (ctx.pinVoltages[id] !== undefined && v > 7) rating(ctx, 'ELEC_OVERVOLTAGE', `${format(v, 'V')} (${id})`, '7 V (giriş, mutlak en büyük)', `input-${id}`);
    }
  },
};

function supplyRange(ctx: RatingCheckContext, detail: string, key: string): void {
  ctx.diagnostics.add('ELEC_SUPPLY_INVALID', {
    params: { componentId: ctx.componentId, detail },
    componentIds: [ctx.componentId],
    time: ctx.time,
    dedupeKey: `driver-range|${ctx.componentId}|${key}`,
  });
}

/* ------------------------------------------------------------------ */
/* L298                                                                 */
/* ------------------------------------------------------------------ */

const L298_CHANNELS: (ChannelSpec & { sense: string })[] = [
  { input: 'in1', enable: 'ena', output: 'out1', sense: 'sensea' },
  { input: 'in2', enable: 'ena', output: 'out2', sense: 'sensea' },
  { input: 'in3', enable: 'enb', output: 'out3', sense: 'senseb' },
  { input: 'in4', enable: 'enb', output: 'out4', sense: 'senseb' },
];

/** İki noktadan doğru: V(I) = V0 + R·I, 1 A ve 2 A’deki tipik değerlerden. */
function twoPoint(at1A: number, at2A: number): { drop: number; resistance: number } {
  const resistance = at2A - at1A;
  return { drop: at1A - resistance, resistance };
}

function l298ChannelParameters(p: ParamReader): HalfBridgeParameters {
  const source = twoPoint(p.num('sourceSaturationVoltage1A'), p.num('sourceSaturationVoltage2A'));
  const sink = twoPoint(p.num('sinkSaturationVoltage1A'), p.num('sinkSaturationVoltage2A'));
  return {
    inputThreshold: p.num('inputThreshold'),
    minLogicSupply: p.num('minLogicSupply'),
    sourceDrop: Math.max(0, source.drop),
    sourceResistance: Math.max(source.resistance, 1e-3),
    sinkDrop: Math.max(0, sink.drop),
    sinkResistance: Math.max(sink.resistance, 1e-3),
    transitionTime: p.num('transitionTime'),
    logicCurrent: { high: p.num('logicSupplyCurrentHigh') / 4, low: p.num('logicSupplyCurrentLow') / 4, off: p.num('logicSupplyCurrentOff') / 4 },
    supplyCurrent: { high: p.num('outputSupplyCurrentHigh') / 4, low: p.num('outputSupplyCurrentLow') / 4, off: p.num('outputSupplyCurrentOff') / 4 },
  };
}

export const l298Model: ComponentSimulationModel = {
  modelId: 'l298',
  aliases: ['l298n', 'l298hn', 'l298p'],
  displayName: { tr: 'L298 çift tam köprü sürücüsü', en: 'L298 dual full-bridge driver' },
  category: 'analog-ic',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'behavioral',
  pins: [
    pin('sensea', ['1', 'sense_a', 'sense a', 'current sensing a']),
    optionalPin('out1', ['2', 'output 1']),
    optionalPin('out2', ['3', 'output 2']),
    pin('vs', ['4', 'supply voltage vs'], 'power'),
    optionalPin('in1', ['5', 'input 1']),
    optionalPin('ena', ['6', 'en_a', 'enable a']),
    optionalPin('in2', ['7', 'input 2']),
    pin('gnd', ['8', 'ground'], 'ground'),
    pin('vss', ['9', 'logic supply voltage vss'], 'power'),
    optionalPin('in3', ['10', 'input 3']),
    optionalPin('enb', ['11', 'en_b', 'enable b']),
    optionalPin('in4', ['12', 'input 4']),
    optionalPin('out3', ['13', 'output 3']),
    optionalPin('out4', ['14', 'output 4']),
    pin('senseb', ['15', 'sense_b', 'sense b', 'current sensing b']),
  ],
  parameters: [
    numberParam('inputThreshold', 'V', 'IN ve EN girişlerinin modeldeki eşiği. Veri sayfası V_iL ≤ 1,5 V ve V_iH ≥ 2,3 V verir; model aralığın ortasını kullanır.', { default: 1.9, min: 1.5, max: 2.3 }),
    numberParam('minLogicSupply', 'V', 'Çıkışların çalıştığı en küçük VSS (veri sayfası: 4,5 V).', { default: 4.5, min: 0 }),
    numberParam('sourceSaturationVoltage1A', 'V', 'V_CEsat(H), I_L = 1 A (tipik 1,35 V).', { default: 1.35, min: 0 }),
    numberParam('sourceSaturationVoltage2A', 'V', 'V_CEsat(H), I_L = 2 A (tipik 2,0 V).', { default: 2.0, min: 0 }),
    numberParam('sinkSaturationVoltage1A', 'V', 'V_CEsat(L), I_L = 1 A (tipik 1,2 V).', { default: 1.2, min: 0 }),
    numberParam('sinkSaturationVoltage2A', 'V', 'V_CEsat(L), I_L = 2 A (tipik 1,7 V).', { default: 1.7, min: 0 }),
    numberParam('transitionTime', 's', 'Çıkış geçiş süresi: en yavaş tipik akım yükselme/düşme süresi (kaynak akımı yükselme süresi T4 = 0,7 µs).', { default: 0.7e-6, min: 0 }),
    numberParam('logicSupplyCurrentHigh', 'A', 'I_SS, V_en = H, V_i = H (tipik 7 mA).', { default: 7e-3, min: 0 }),
    numberParam('logicSupplyCurrentLow', 'A', 'I_SS, V_en = H, V_i = L (tipik 24 mA).', { default: 24e-3, min: 0 }),
    numberParam('logicSupplyCurrentOff', 'A', 'I_SS, V_en = L (veri sayfası yalnızca en çok 6 mA verir).', { default: 6e-3, min: 0 }),
    numberParam('outputSupplyCurrentHigh', 'A', 'I_S, V_en = H, V_i = H (tipik 50 mA).', { default: 50e-3, min: 0 }),
    numberParam('outputSupplyCurrentLow', 'A', 'I_S, V_en = H, V_i = L (tipik 13 mA).', { default: 13e-3, min: 0 }),
    numberParam('outputSupplyCurrentOff', 'A', 'I_S, V_en = L (veri sayfası yalnızca en çok 4 mA verir).', { default: 4e-3, min: 0 }),
  ],
  limitations: [
    'İşlev (ST DS0218 §5.1.1): EN = H iken her çıkış kendi IN girişini izler; EN = L iken köprü kapalıdır. Eşik, V_iL ≤ 1,5 V / V_iH ≥ 2,3 V ' +
      'aralığının ortasında (1,9 V) tek bir değerdir; histerezis yoktur.',
    'Doyma gerilimleri veri sayfasının 1 A ve 2 A’deki tipik değerlerinden geçen doğrulardır: V_CEsat(H) = 0,70 V + 0,65 Ω·I, ' +
      'V_CEsat(L) = 0,70 V + 0,50 Ω·I. 1 A’in altı bu doğrunun uzatılmasıdır (veri sayfasının eğrisiyle karşılaştırılmadı).',
    'Alt transistörlerin emiterleri SENSE A / SENSE B bacaklarına bağlıdır: yük akımı bu bacaklardan akar. SENSE bacağı ' +
      'toprağa ya da bir algılama direncine bağlanmalıdır.',
    'L298’de kenetleme diyodu YOKTUR: endüktif yük için dışarıdan hızlı diyotlar gerekir (veri sayfası §5.3). Model diyot eklemez.',
    'Kapalı durumdaki durgun akımlar için veri sayfası yalnızca en büyük değer verir (I_S ≤ 4 mA, I_SS ≤ 6 mA); model bu sınırları kullanır.',
    'Modellenmeyenler: anahtarlama gecikmeleri (yalnızca 0,7 µs geçiş süresi), ısıl koruma ve ısınma, tepe akımı süresi, ' +
      'VSS < 4,5 V altındaki davranış (çıkışlar kapalı sayılır). Bağlı olmayan IN / EN girişi alçak sayılır ve uyarı verilir.',
  ],
  validation: validated('İşlev tablosu, 1 A ve 2 A’de V_CEsat(H)/V_CEsat(L), algılama direncinde yük akımı, durgun besleme akımları ve tam köprüyle DC motor yön değiştirme analitik/bağımsız çözümleri', DRIVER_TESTS),
  ratings: {
    maxCurrent: 2,
    maxVoltage: 46,
    source: 'ST DS0218 Rev 5: DC çıkış akımı kanal başına 2 A (Tablo 1); V_S çalışma koşulu en çok 46 V (Tablo 4); V_SS en çok 7 V; algılama gerilimi −1 … 2,3 V',
  },
  buildAnalog(ctx: AnalogBuildContext): void {
    if (!ctx.isConnected('gnd')) {
      supplyWarning(ctx, 'GND (8) bağlı değil; sürücü çalışmıyor', 'ground');
      return;
    }
    const ground = ctx.node('gnd');
    if (!ctx.isConnected('vss')) supplyWarning(ctx, 'VSS (9) bağlı değil: mantık beslemesi yok, çıkışlar kapalı', 'vss');
    if (!ctx.isConnected('vs')) supplyWarning(ctx, 'VS (4) bağlı değil: çıkış katının beslemesi yok', 'vs');
    const logic = ctx.isConnected('vss') ? ctx.node('vss') : ground;
    const supply = ctx.isConnected('vs') ? ctx.node('vs') : ground;
    const parameters = l298ChannelParameters(ctx.params);
    L298_CHANNELS.forEach((channel, index) => {
      if (!ctx.isConnected(channel.output)) return;
      const k = index + 1;
      if (!ctx.isConnected(channel.sense)) supplyWarning(ctx, `${channel.sense === 'sensea' ? 'SENSE A (1)' : 'SENSE B (15)'} bağlı değil: alt transistörlerin akım yolu yok`, channel.sense);
      const input = logicNode(ctx, channel.input, ground);
      const enable = logicNode(ctx, channel.enable, ground);
      const sense = ctx.isConnected(channel.sense) ? ctx.node(channel.sense) : ctx.internalNode(`${channel.sense}.open`);
      ctx.add(
        new HalfBridgeOutput(
          ctx.elementId(`ch${k}`),
          ctx.componentId,
          [input, enable, ctx.node(channel.output), supply, sense, ground, logic],
          [ctx.isConnected(channel.input) ? channel.input : null, ctx.isConnected(channel.enable) ? channel.enable : null, channel.output, ctx.isConnected('vs') ? 'vs' : null, ctx.isConnected(channel.sense) ? channel.sense : null, 'gnd', ctx.isConnected('vss') ? 'vss' : null],
          parameters,
        ),
      );
    });
  },
  describeState(ctx) {
    const state: Record<string, string | number | boolean> = {};
    const quantities: Record<string, number> = {};
    L298_CHANNELS.forEach((_channel, index) => {
      const k = index + 1;
      const level = ctx.quantities[`ch${k}.state`];
      if (level === undefined) return;
      state[`ch${k}`] = level > 0 ? 'high' : level < 0 ? 'low' : 'off';
      quantities[`ch${k}.outputCurrent`] = ctx.quantities[`ch${k}.outputCurrent`] ?? 0;
    });
    return { state, quantities };
  },
  currentRatingPins: ['out1', 'out2', 'out3', 'out4'],
  checkRatings(ctx) {
    const reference = ctx.pinVoltages.gnd ?? 0;
    const logic = (ctx.pinVoltages.vss ?? reference) - reference;
    if (ctx.pinVoltages.vss !== undefined && logic > 7) rating(ctx, 'ELEC_OVERVOLTAGE', `${format(logic, 'V')} (VSS)`, '7 V (VSS, mutlak en büyük)', 'vss');
    else if (ctx.pinVoltages.vss !== undefined && logic < 4.5) supplyRange(ctx, `VSS = ${format(logic, 'V')}; çalışma aralığı 4,5 … 7 V (ST DS0218 Tablo 4); model çıkışları kapalı sayar`, 'vss-range');
    for (const sense of ['sensea', 'senseb']) {
      const v = (ctx.pinVoltages[sense] ?? reference) - reference;
      if (ctx.pinVoltages[sense] !== undefined && v > 2) rating(ctx, 'ELEC_OVERVOLTAGE', `${format(v, 'V')} (${sense === 'sensea' ? 'SENSE A' : 'SENSE B'})`, '2 V (algılama gerilimi, çalışma)', sense);
    }
    for (const id of ['in1', 'in2', 'in3', 'in4', 'ena', 'enb']) {
      const v = (ctx.pinVoltages[id] ?? reference) - reference;
      if (ctx.pinVoltages[id] !== undefined && v > 7) rating(ctx, 'ELEC_OVERVOLTAGE', `${format(v, 'V')} (${id})`, '7 V (giriş, mutlak en büyük)', `input-${id}`);
    }
  },
};

export const DRIVER_MODELS: ComponentSimulationModel[] = [l293dModel, l298Model];
