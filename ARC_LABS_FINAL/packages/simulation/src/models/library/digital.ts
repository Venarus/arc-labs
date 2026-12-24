/**
 * Sayısal bileşen modelleri: genel kapılar ve flip-floplar, 74HC serisi ve
 * CD4017. Aynı modeller saf sayısal analizde ve karma sinyal analizinde kullanılır.
 *
 * Gecikme ve elektriksel arayüz değerleri tipik büyüklük mertebeleridir ve
 * yapılandırılabilir; belirli bir üreticinin veri sayfası sınırlarını temsil
 * ettiği iddia edilmez.
 */

import type { DigitalBuildContext } from '../../digital/buildContext.ts';
import {
  BinaryCounter,
  ClockSource,
  DFlipFlop,
  DecadeCounter4017,
  JkFlipFlop,
  LogicGate,
  LogicInput,
  ShiftRegister595,
  parseLogicLevel,
} from '../../digital/devices.ts';
import type { GateFunction } from '../../digital/devices.ts';
import { secondsToPs } from '../../digital/kernel.ts';
import { LOGIC_HIGH, LOGIC_HIGH_Z, LOGIC_LOW, LOGIC_UNKNOWN } from '../../shared/constants.ts';
import type { LogicValue } from '../../shared/constants.ts';
import type { ComponentSimulationModel, LogicFamily, ModelPinSpec, ParamReader, ParameterSpec } from '../types.ts';
import { booleanParam, enumParam, numberParam, validated } from './helpers.ts';

const GATE_TESTS = 'tests/digital/gates.test.ts';
const SEQUENTIAL_TESTS = 'tests/digital/sequential.test.ts';
const MIXED_TESTS = 'tests/mixed/mixed.test.ts';

/* ------------------------------------------------------------------ */
/* Mantık aileleri                                                      */
/* ------------------------------------------------------------------ */

export const FAMILY_PARAMETERS: ParameterSpec[] = [
  numberParam('propagationDelay', 's', 'Yayılma gecikmesi (tipik).', { min: 0 }),
  numberParam('outputResistance', 'Ω', 'Çıkış sürücü direnci (karma sinyal analizi).', { min: 0, exclusiveMin: true }),
  numberParam('transitionTime', 's', 'Çıkış yükselme/düşme süresi (karma sinyal analizi).', { min: 0, exclusiveMin: true }),
  numberParam('vilRatio', '', 'Giriş alçak eşiği / besleme gerilimi.', { min: 0, max: 1 }),
  numberParam('vihRatio', '', 'Giriş yüksek eşiği / besleme gerilimi.', { min: 0, max: 1 }),
  numberParam('minSupply', 'V', 'Çalışma için en düşük besleme gerilimi.', { min: 0 }),
  numberParam('nominalSupply', 'V', 'Saf sayısal analizde varsayılan besleme gerilimi.', { default: 5, min: 0, exclusiveMin: true }),
];

export interface FamilyDefaults {
  name: string;
  propagationDelay: number;
  outputResistance: number;
  transitionTime: number;
  vilRatio: number;
  vihRatio: number;
  minSupply: number;
  /** Yüksek seviyeyi başka bir katla süren tümdevreler (ör. CD4511'in emetör izleyicisi). */
  outputResistanceHigh?: number;
  outputDropHigh?: number;
}

/** 74HC ailesi: CMOS eşikleri 0,3·VCC / 0,7·VCC; tipik değerler 4,5–5 V besleme içindir. */
export const HC_DEFAULTS: FamilyDefaults = {
  name: '74HC',
  propagationDelay: 10e-9,
  outputResistance: 50,
  transitionTime: 6e-9,
  vilRatio: 0.3,
  vihRatio: 0.7,
  minSupply: 2,
};

/** CD4000 ailesi: yavaş ve yüksek çıkış dirençli CMOS (5 V'ta tipik büyüklükler). */
export const CD4000_DEFAULTS: FamilyDefaults = {
  name: 'CD4000',
  propagationDelay: 250e-9,
  outputResistance: 400,
  transitionTime: 100e-9,
  vilRatio: 0.3,
  vihRatio: 0.7,
  minSupply: 3,
};

export function familyOf(defaults: FamilyDefaults): (params: ParamReader) => LogicFamily {
  return (params: ParamReader): LogicFamily => {
    const resistance = params.numOr('outputResistance', defaults.outputResistance);
    return {
      name: defaults.name,
      vilRatio: params.numOr('vilRatio', defaults.vilRatio),
      vihRatio: params.numOr('vihRatio', defaults.vihRatio),
      outputResistanceHigh: defaults.outputResistanceHigh ?? resistance,
      ...(defaults.outputDropHigh === undefined ? {} : { outputDropHigh: defaults.outputDropHigh }),
      outputResistanceLow: resistance,
      transitionTime: params.numOr('transitionTime', defaults.transitionTime),
      minSupply: params.numOr('minSupply', defaults.minSupply),
    };
  };
}

function delayPs(params: ParamReader, defaults: FamilyDefaults): number {
  return secondsToPs(params.numOr('propagationDelay', defaults.propagationDelay));
}

function initialLevel(params: ParamReader): LogicValue {
  const mode = params.strOr('initialState', 'low');
  return mode === 'high' ? LOGIC_HIGH : mode === 'unknown' ? LOGIC_UNKNOWN : LOGIC_LOW;
}

export const INITIAL_STATE_PARAMETER = enumParam(
  'initialState',
  ['low', 'high', 'unknown'],
  'low',
  'Güç verildiğindeki iç durum. Gerçek aygıtlarda belirsizdir; varsayılan "low" eğitim amaçlı bir basitleştirmedir.',
);

function powerPins(supply: string, ground: string, supplyNumber: string, groundNumber: string): ModelPinSpec[] {
  return [
    {
      id: supply,
      aliases: [supplyNumber, 'vdd', 'v+', 'vcc'].filter((alias) => alias.toLowerCase() !== supply.toLowerCase()),
      role: 'power',
    },
    {
      id: ground,
      aliases: [groundNumber, 'vss', 'gnd'].filter((alias) => alias.toLowerCase() !== ground.toLowerCase()),
      role: 'ground',
    },
  ];
}

function inputPin(id: string, number: string): ModelPinSpec {
  return { id, aliases: [number], digital: { direction: 'input' } };
}

function outputPin(id: string, number: string, drive: 'push-pull' | 'tri-state' = 'push-pull'): ModelPinSpec {
  return { id, aliases: [number], digital: { direction: 'output', drive } };
}

export const DIGITAL_LIMITATIONS = [
  'Davranışsal mantık modeli: işlev tablosu + tek yayılma gecikmesi. Gecikmenin besleme gerilimi, yük ve ' +
    'sıcaklığa bağımlılığı modellenmez.',
  'Karma sinyal analizinde girişler ideal eşik algılayıcı (giriş akımı ve kapasitesi yok), çıkışlar besleme ' +
    'raylarından beslenen dirençli sürücüdür; kısa devre akımı sınırı ve koruma diyotları modellenmez.',
  'Saf sayısal analizde besleme bacakları denetlenmez (bileşen beslenmiş kabul edilir).',
];

/* ------------------------------------------------------------------ */
/* 74HC kapı tümdevreleri                                               */
/* ------------------------------------------------------------------ */

function quadGateModel(
  modelId: string,
  aliases: string[],
  title: string,
  kind: GateFunction,
): ComponentSimulationModel {
  // 14 bacaklı standart dörtlü iki girişli kapı dizilimi (74xx00/08/32/86).
  const gates: [string, string, string, string, string, string][] = [
    ['1A', '1', '1B', '2', '1Y', '3'],
    ['2A', '4', '2B', '5', '2Y', '6'],
    ['3A', '9', '3B', '10', '3Y', '8'],
    ['4A', '12', '4B', '13', '4Y', '11'],
  ];
  const pins: ModelPinSpec[] = [];
  for (const [a, an, b, bn, y, yn] of gates) pins.push(inputPin(a, an), inputPin(b, bn), outputPin(y, yn));
  pins.push(...powerPins('VCC', 'GND', '14', '7'));
  return {
    modelId,
    aliases,
    displayName: { tr: title, en: title },
    category: 'logic-ic',
    domain: 'digital',
    capability: 'validated-simplified',
    fidelity: 'behavioral',
    pins,
    parameters: FAMILY_PARAMETERS,
    limitations: DIGITAL_LIMITATIONS,
    validation: validated('Eksiksiz doğruluk tablosu (X/Z dahil), yayılma gecikmesi ve karma sinyal seviye testleri', GATE_TESTS, MIXED_TESTS),
    digitalInterface: { supplyPin: 'VCC', groundPin: 'GND', family: familyOf(HC_DEFAULTS) },
    buildDigital(ctx: DigitalBuildContext): void {
      const delay = delayPs(ctx.params, HC_DEFAULTS);
      gates.forEach(([a, , b, , y], index) => {
        ctx.add(
          new LogicGate(ctx.elementId(`g${index + 1}`), ctx.componentId, kind, [ctx.input(a), ctx.input(b)], ctx.output(y), {
            riseDelayPs: delay,
            fallDelayPs: delay,
          }),
        );
      });
    },
  };
}

export const hc00Model = quadGateModel('74hc00', ['74hc00n', 'sn74hc00', '7400'], '74HC00 dörtlü NAND', 'nand');
export const hc08Model = quadGateModel('74hc08', ['74hc08n', 'sn74hc08', '7408'], '74HC08 dörtlü AND', 'and');
export const hc32Model = quadGateModel('74hc32', ['74hc32n', 'sn74hc32', '7432'], '74HC32 dörtlü OR', 'or');
export const hc86Model = quadGateModel('74hc86', ['74hc86n', 'sn74hc86', '7486'], '74HC86 dörtlü XOR', 'xor');

export const hc04Model: ComponentSimulationModel = (() => {
  const inverters: [string, string, string, string][] = [
    ['1A', '1', '1Y', '2'],
    ['2A', '3', '2Y', '4'],
    ['3A', '5', '3Y', '6'],
    ['4A', '9', '4Y', '8'],
    ['5A', '11', '5Y', '10'],
    ['6A', '13', '6Y', '12'],
  ];
  const pins: ModelPinSpec[] = [];
  for (const [a, an, y, yn] of inverters) pins.push(inputPin(a, an), outputPin(y, yn));
  pins.push(...powerPins('VCC', 'GND', '14', '7'));
  return {
    modelId: '74hc04',
    aliases: ['74hc04n', 'sn74hc04', '7404'],
    displayName: { tr: '74HC04 altılı evirici', en: '74HC04 hex inverter' },
    category: 'logic-ic',
    domain: 'digital',
    capability: 'validated-simplified',
    fidelity: 'behavioral',
    pins,
    parameters: FAMILY_PARAMETERS,
    limitations: DIGITAL_LIMITATIONS,
    validation: validated('Eksiksiz doğruluk tablosu ve yayılma gecikmesi testleri', GATE_TESTS, MIXED_TESTS),
    digitalInterface: { supplyPin: 'VCC', groundPin: 'GND', family: familyOf(HC_DEFAULTS) },
    buildDigital(ctx: DigitalBuildContext): void {
      const delay = delayPs(ctx.params, HC_DEFAULTS);
      inverters.forEach(([a, , y], index) => {
        ctx.add(
          new LogicGate(ctx.elementId(`g${index + 1}`), ctx.componentId, 'not', [ctx.input(a)], ctx.output(y), {
            riseDelayPs: delay,
            fallDelayPs: delay,
          }),
        );
      });
    },
  };
})();

/* ------------------------------------------------------------------ */
/* 74HC74, 74HC595, CD4017                                               */
/* ------------------------------------------------------------------ */

export const hc74Model: ComponentSimulationModel = {
  modelId: '74hc74',
  aliases: ['74hc74n', 'sn74hc74', '7474'],
  displayName: { tr: '74HC74 çift D flip-flop', en: '74HC74 dual D flip-flop' },
  category: 'logic-ic',
  domain: 'digital',
  capability: 'validated-simplified',
  fidelity: 'behavioral',
  pins: [
    { id: '1CLR', aliases: ['1', '~1CLR'], digital: { direction: 'input' } },
    inputPin('1D', '2'),
    inputPin('1CLK', '3'),
    { id: '1PRE', aliases: ['4', '~1PRE'], digital: { direction: 'input' } },
    outputPin('1Q', '5'),
    { id: '1Qn', aliases: ['6', '~1Q'], digital: { direction: 'output', drive: 'push-pull' } },
    { id: '2Qn', aliases: ['8', '~2Q'], digital: { direction: 'output', drive: 'push-pull' } },
    outputPin('2Q', '9'),
    { id: '2PRE', aliases: ['10', '~2PRE'], digital: { direction: 'input' } },
    inputPin('2CLK', '11'),
    inputPin('2D', '12'),
    { id: '2CLR', aliases: ['13', '~2CLR'], digital: { direction: 'input' } },
    ...powerPins('VCC', 'GND', '14', '7'),
  ],
  parameters: [
    ...FAMILY_PARAMETERS,
    numberParam('setupTime', 's', 'Kurulum süresi (0: denetlenmez).', { default: 0, min: 0 }),
    numberParam('holdTime', 's', 'Tutma süresi (0: denetlenmez).', { default: 0, min: 0 }),
    INITIAL_STATE_PARAMETER,
  ],
  limitations: [
    ...DIGITAL_LIMITATIONS,
    'PRE ve CLR birlikte bırakıldığında durum belirsiz (X) olur. Yarı kararlılık (metastability) modellenmez; ' +
      'kurulum/tutma ihlalleri yalnızca uyarı olarak bildirilir.',
  ],
  validation: validated('74HC74 işlev tablosu (eşzamansız kur/sil dahil) ve saat→çıkış gecikmesi testleri', SEQUENTIAL_TESTS, MIXED_TESTS),
  digitalInterface: { supplyPin: 'VCC', groundPin: 'GND', family: familyOf(HC_DEFAULTS) },
  buildDigital(ctx: DigitalBuildContext): void {
    const delay = secondsToPs(ctx.params.numOr('propagationDelay', 20e-9));
    for (const unit of ['1', '2']) {
      const flop = new DFlipFlop(
        ctx.elementId(`ff${unit}`),
        ctx.componentId,
        {
          d: ctx.input(`${unit}D`),
          clock: ctx.input(`${unit}CLK`),
          preset: ctx.input(`${unit}PRE`),
          clear: ctx.input(`${unit}CLR`),
          q: ctx.output(`${unit}Q`),
          qBar: ctx.output(`${unit}Qn`),
        },
        {
          clockDelayPs: delay,
          asyncDelayPs: delay,
          setupPs: secondsToPs(ctx.params.numOr('setupTime', 0)),
          holdPs: secondsToPs(ctx.params.numOr('holdTime', 0)),
          initialState: initialLevel(ctx.params),
        },
      );
      flop.onViolation = (_id, componentId, detail, timePs) => {
        ctx.diagnostics.add('DIG_TIMING_VIOLATION', {
          params: { componentId, detail },
          componentIds: [componentId],
          time: timePs / 1e12,
          dedupeKey: `timing|${componentId}|${detail.slice(0, 12)}`,
        });
      };
      ctx.add(flop);
    }
  },
};

export const hc595Model: ComponentSimulationModel = {
  modelId: '74hc595',
  aliases: ['74hc595n', 'sn74hc595', '595'],
  displayName: { tr: '74HC595 kaydırmalı kaydedici', en: '74HC595 shift register' },
  category: 'logic-ic',
  domain: 'digital',
  capability: 'validated-simplified',
  fidelity: 'behavioral',
  pins: [
    outputPin('QB', '1', 'tri-state'),
    outputPin('QC', '2', 'tri-state'),
    outputPin('QD', '3', 'tri-state'),
    outputPin('QE', '4', 'tri-state'),
    outputPin('QF', '5', 'tri-state'),
    outputPin('QG', '6', 'tri-state'),
    outputPin('QH', '7', 'tri-state'),
    { id: 'QHs', aliases: ['9', "QH'", 'QH7S'], digital: { direction: 'output', drive: 'push-pull' } },
    { id: 'SRCLR', aliases: ['10', 'MR', '~SRCLR', '~MR'], digital: { direction: 'input' } },
    { id: 'SRCLK', aliases: ['11', 'SHCP'], digital: { direction: 'input' } },
    { id: 'RCLK', aliases: ['12', 'STCP'], digital: { direction: 'input' } },
    { id: 'OE', aliases: ['13', '~OE'], digital: { direction: 'input' } },
    { id: 'SER', aliases: ['14', 'DS'], digital: { direction: 'input' } },
    outputPin('QA', '15', 'tri-state'),
    ...powerPins('VCC', 'GND', '16', '8'),
  ],
  parameters: [...FAMILY_PARAMETERS, INITIAL_STATE_PARAMETER],
  limitations: [
    ...DIGITAL_LIMITATIONS,
    'SRCLK ve RCLK aynı hatta bağlanırsa tutucu, kaydırmalı yazmacın kenardan önceki içeriğini alır: çıkışlar ' +
      'veri sayfasındaki gibi bir saat geriden gelir. Kaydırma saati ile tutucu saati arasındaki kurulum süresi denetlenmez.',
  ],
  validation: validated('Seri yükleme, tutucu, sıfırlama, çıkış etkinleştirme ve seri çıkış işlev testleri', SEQUENTIAL_TESTS),
  digitalInterface: { supplyPin: 'VCC', groundPin: 'GND', family: familyOf(HC_DEFAULTS) },
  buildDigital(ctx: DigitalBuildContext): void {
    const names = ['QA', 'QB', 'QC', 'QD', 'QE', 'QF', 'QG', 'QH'];
    ctx.add(
      new ShiftRegister595(
        ctx.elementId(),
        ctx.componentId,
        {
          serial: ctx.input('SER'),
          shiftClock: ctx.input('SRCLK'),
          latchClock: ctx.input('RCLK'),
          clear: ctx.input('SRCLR'),
          outputEnable: ctx.input('OE'),
          outputs: names.map((name) => ctx.output(name, { drive: 'tri-state' })),
          serialOut: ctx.output('QHs'),
        },
        secondsToPs(ctx.params.numOr('propagationDelay', 20e-9)),
        initialLevel(ctx.params),
      ),
    );
  },
};

export const cd4017Model: ComponentSimulationModel = {
  modelId: 'cd4017',
  aliases: ['cd4017b', 'cd4017be', '4017', 'hef4017'],
  displayName: { tr: 'CD4017 onlu sayıcı', en: 'CD4017 decade counter' },
  category: 'logic-ic',
  domain: 'digital',
  capability: 'validated-simplified',
  fidelity: 'behavioral',
  pins: [
    outputPin('Q5', '1'),
    outputPin('Q1', '2'),
    outputPin('Q0', '3'),
    outputPin('Q2', '4'),
    outputPin('Q6', '5'),
    outputPin('Q7', '6'),
    outputPin('Q3', '7'),
    outputPin('Q8', '9'),
    outputPin('Q4', '10'),
    outputPin('Q9', '11'),
    { id: 'CO', aliases: ['12', 'COUT'], digital: { direction: 'output', drive: 'push-pull' } },
    { id: 'INH', aliases: ['13', 'CKEN', 'CE', 'CLKINH', 'CLK_INH', '~CLKEN'], digital: { direction: 'input' } },
    { id: 'CLK', aliases: ['14', 'CP'], digital: { direction: 'input' } },
    { id: 'RST', aliases: ['15', 'MR', 'RESET', 'CLR'], digital: { direction: 'input' } },
    ...powerPins('VDD', 'VSS', '16', '8'),
  ],
  parameters: [...FAMILY_PARAMETERS, INITIAL_STATE_PARAMETER],
  limitations: [
    ...DIGITAL_LIMITATIONS,
    'CLK girişinin Schmitt tetikleyici histerezisi ayrıca modellenmez (karma analizde 0,3/0,7·VDD eşikleri kullanılır).',
  ],
  validation: validated('Sayma dizisi, sıfırlama, saat engelleme ve elde çıkışı işlev testleri', SEQUENTIAL_TESTS),
  digitalInterface: { supplyPin: 'VDD', groundPin: 'VSS', family: familyOf(CD4000_DEFAULTS) },
  buildDigital(ctx: DigitalBuildContext): void {
    const outputs = Array.from({ length: 10 }, (_, index) => ctx.output(`Q${index}`));
    ctx.add(
      new DecadeCounter4017(
        ctx.elementId(),
        ctx.componentId,
        { clock: ctx.input('CLK'), inhibit: ctx.input('INH'), reset: ctx.input('RST'), outputs, carry: ctx.output('CO') },
        // CD4017B (TI SCHS027): saat → çözülmüş çıkış, 5 V'ta tipik 325 ns.
        secondsToPs(ctx.params.numOr('propagationDelay', 325e-9)),
        ctx.params.strOr('initialState', 'low') !== 'unknown',
      ),
    );
  },
};

/* ------------------------------------------------------------------ */
/* Genel (aileden bağımsız) mantık öğeleri                               */
/* ------------------------------------------------------------------ */

const GENERIC_FAMILY: FamilyDefaults = { ...HC_DEFAULTS, name: 'generic-cmos', propagationDelay: 10e-9 };
const GENERIC_POWER: ModelPinSpec[] = [
  { id: 'vcc', aliases: ['vdd', 'v+'], role: 'power' },
  { id: 'gnd', aliases: ['vss', 'v-'], role: 'ground' },
];

const GENERIC_LIMITATIONS = [
  ...DIGITAL_LIMITATIONS,
  'Genel mantık öğesi belirli bir tümdevreyi temsil etmez. Karma sinyal analizinde vcc/gnd bacakları ' +
    'bağlanmazsa çıkış seviyeleri üretilemez.',
];

function genericGate(kind: GateFunction, name: { tr: string; en: string }): ComponentSimulationModel {
  const single = kind === 'not' || kind === 'buffer';
  const pins: ModelPinSpec[] = single
    ? [{ id: 'a', aliases: ['in', '1'], digital: { direction: 'input' } }]
    : ['a', 'b', 'c', 'd'].map((id, index) => ({ id, aliases: [`in${index + 1}`], digital: { direction: 'input' as const } }));
  pins.push({ id: 'y', aliases: ['out', 'q'], digital: { direction: 'output', drive: 'push-pull' } }, ...GENERIC_POWER);
  const parameters: ParameterSpec[] = [...FAMILY_PARAMETERS];
  if (!single) parameters.push(numberParam('inputs', '', 'Giriş sayısı (2–4).', { default: 2, min: 2, max: 4 }));
  return {
    modelId: `logic-${kind}`,
    aliases: [`gate-${kind}`, `${kind}-gate`],
    displayName: name,
    category: 'logic',
    domain: 'digital',
    capability: 'validated-simplified',
    fidelity: 'behavioral',
    pins,
    parameters,
    limitations: GENERIC_LIMITATIONS,
    validation: validated('Eksiksiz dört değerli doğruluk tablosu testleri', GATE_TESTS),
    digitalInterface: { supplyPin: 'vcc', groundPin: 'gnd', family: familyOf(GENERIC_FAMILY), internalSupply: true },
    buildDigital(ctx: DigitalBuildContext): void {
      const count = single ? 1 : Math.round(ctx.params.numOr('inputs', 2));
      const names = ['a', 'b', 'c', 'd'].slice(0, count);
      const delay = delayPs(ctx.params, GENERIC_FAMILY);
      ctx.add(
        new LogicGate(ctx.elementId(), ctx.componentId, kind, names.map((name) => ctx.input(name)), ctx.output('y'), {
          riseDelayPs: delay,
          fallDelayPs: delay,
        }),
      );
    },
  };
}

export const GENERIC_GATE_MODELS: ComponentSimulationModel[] = [
  genericGate('and', { tr: 'VE kapısı', en: 'AND gate' }),
  genericGate('or', { tr: 'VEYA kapısı', en: 'OR gate' }),
  genericGate('not', { tr: 'DEĞİL kapısı', en: 'NOT gate' }),
  genericGate('nand', { tr: 'VE DEĞİL kapısı', en: 'NAND gate' }),
  genericGate('nor', { tr: 'VEYA DEĞİL kapısı', en: 'NOR gate' }),
  genericGate('xor', { tr: 'ÖZEL VEYA kapısı', en: 'XOR gate' }),
  genericGate('xnor', { tr: 'ÖZEL VEYA DEĞİL kapısı', en: 'XNOR gate' }),
  genericGate('buffer', { tr: 'Tampon', en: 'Buffer' }),
];

export const dFlipFlopModel: ComponentSimulationModel = {
  modelId: 'd-flip-flop',
  aliases: ['dff', 'flip-flop-d'],
  displayName: { tr: 'D flip-flop', en: 'D flip-flop' },
  category: 'logic',
  domain: 'digital',
  capability: 'validated-simplified',
  fidelity: 'behavioral',
  pins: [
    { id: 'd', digital: { direction: 'input' } },
    { id: 'clk', aliases: ['clock', 'cp'], digital: { direction: 'input' } },
    { id: 'pre', aliases: ['set'], digital: { direction: 'input' } },
    { id: 'clr', aliases: ['reset', 'rst'], digital: { direction: 'input' } },
    { id: 'q', digital: { direction: 'output', drive: 'push-pull' } },
    { id: 'qn', aliases: ['nq'], digital: { direction: 'output', drive: 'push-pull' } },
    ...GENERIC_POWER,
  ],
  parameters: [
    ...FAMILY_PARAMETERS,
    numberParam('setupTime', 's', 'Kurulum süresi (0: denetlenmez).', { default: 0, min: 0 }),
    numberParam('holdTime', 's', 'Tutma süresi (0: denetlenmez).', { default: 0, min: 0 }),
    INITIAL_STATE_PARAMETER,
  ],
  limitations: [...GENERIC_LIMITATIONS, 'pre ve clr etkin-düşüktür; bağlanmazlarsa pasif sayılırlar.'],
  validation: validated('D flip-flop işlev tablosu ve zamanlama testleri', SEQUENTIAL_TESTS),
  digitalInterface: { supplyPin: 'vcc', groundPin: 'gnd', family: familyOf(GENERIC_FAMILY), internalSupply: true },
  buildDigital(ctx: DigitalBuildContext): void {
    const delay = delayPs(ctx.params, GENERIC_FAMILY);
    const flop = new DFlipFlop(
      ctx.elementId(),
      ctx.componentId,
      {
        d: ctx.input('d'),
        clock: ctx.input('clk'),
        preset: ctx.isConnected('pre') ? ctx.input('pre') : -1,
        clear: ctx.isConnected('clr') ? ctx.input('clr') : -1,
        q: ctx.output('q'),
        qBar: ctx.output('qn'),
      },
      {
        clockDelayPs: delay,
        asyncDelayPs: delay,
        setupPs: secondsToPs(ctx.params.numOr('setupTime', 0)),
        holdPs: secondsToPs(ctx.params.numOr('holdTime', 0)),
        initialState: initialLevel(ctx.params),
      },
    );
    flop.onViolation = (_id, componentId, detail, timePs) => {
      ctx.diagnostics.add('DIG_TIMING_VIOLATION', {
        params: { componentId, detail },
        componentIds: [componentId],
        time: timePs / 1e12,
        dedupeKey: `timing|${componentId}|${detail.slice(0, 12)}`,
      });
    };
    ctx.add(flop);
  },
};

export const jkFlipFlopModel: ComponentSimulationModel = {
  modelId: 'jk-flip-flop',
  aliases: ['jkff', 'flip-flop-jk'],
  displayName: { tr: 'JK flip-flop', en: 'JK flip-flop' },
  category: 'logic',
  domain: 'digital',
  capability: 'validated-simplified',
  fidelity: 'behavioral',
  pins: [
    { id: 'j', digital: { direction: 'input' } },
    { id: 'k', digital: { direction: 'input' } },
    { id: 'clk', aliases: ['clock', 'cp'], digital: { direction: 'input' } },
    { id: 'q', digital: { direction: 'output', drive: 'push-pull' } },
    { id: 'qn', aliases: ['nq'], digital: { direction: 'output', drive: 'push-pull' } },
    ...GENERIC_POWER,
  ],
  parameters: [...FAMILY_PARAMETERS, INITIAL_STATE_PARAMETER],
  limitations: GENERIC_LIMITATIONS,
  validation: validated('JK flip-flop işlev tablosu (tut, kur, sil, değiştir) testleri', SEQUENTIAL_TESTS),
  digitalInterface: { supplyPin: 'vcc', groundPin: 'gnd', family: familyOf(GENERIC_FAMILY), internalSupply: true },
  buildDigital(ctx: DigitalBuildContext): void {
    ctx.add(
      new JkFlipFlop(
        ctx.elementId(),
        ctx.componentId,
        {
          j: ctx.input('j'),
          k: ctx.input('k'),
          clock: ctx.input('clk'),
          q: ctx.output('q'),
          qBar: ctx.output('qn'),
        },
        delayPs(ctx.params, GENERIC_FAMILY),
        initialLevel(ctx.params),
      ),
    );
  },
};

export const binaryCounterModel: ComponentSimulationModel = {
  modelId: 'binary-counter-4bit',
  aliases: ['counter-4bit', 'binary-counter'],
  displayName: { tr: '4 bit ikili sayıcı', en: '4-bit binary counter' },
  category: 'logic',
  domain: 'digital',
  capability: 'validated-simplified',
  fidelity: 'behavioral',
  pins: [
    { id: 'clk', aliases: ['clock', 'cp'], digital: { direction: 'input' } },
    { id: 'rst', aliases: ['reset', 'clr'], digital: { direction: 'input' } },
    { id: 'en', aliases: ['enable', 'ce'], digital: { direction: 'input' } },
    { id: 'q0', digital: { direction: 'output', drive: 'push-pull' } },
    { id: 'q1', digital: { direction: 'output', drive: 'push-pull' } },
    { id: 'q2', digital: { direction: 'output', drive: 'push-pull' } },
    { id: 'q3', digital: { direction: 'output', drive: 'push-pull' } },
    ...GENERIC_POWER,
  ],
  parameters: [...FAMILY_PARAMETERS, INITIAL_STATE_PARAMETER],
  limitations: [...GENERIC_LIMITATIONS, 'rst etkin-yüksek ve eşzamansızdır; rst ve en bağlanmazsa sırasıyla pasif ve etkin sayılır.'],
  validation: validated('Sayma dizisi, taşma, sıfırlama ve izin girişi testleri', SEQUENTIAL_TESTS),
  digitalInterface: { supplyPin: 'vcc', groundPin: 'gnd', family: familyOf(GENERIC_FAMILY), internalSupply: true },
  buildDigital(ctx: DigitalBuildContext): void {
    ctx.add(
      new BinaryCounter(
        ctx.elementId(),
        ctx.componentId,
        {
          clock: ctx.input('clk'),
          reset: ctx.isConnected('rst') ? ctx.input('rst') : -1,
          enable: ctx.isConnected('en') ? ctx.input('en') : -1,
          outputs: ['q0', 'q1', 'q2', 'q3'].map((name) => ctx.output(name)),
        },
        delayPs(ctx.params, GENERIC_FAMILY),
        ctx.params.strOr('initialState', 'low') !== 'unknown',
      ),
    );
  },
};

export const clockSourceModel: ComponentSimulationModel = {
  modelId: 'clock-source',
  aliases: ['digital-clock', 'logic-clock'],
  displayName: { tr: 'Saat kaynağı', en: 'Clock source' },
  category: 'logic',
  domain: 'digital',
  capability: 'validated-simplified',
  fidelity: 'behavioral',
  pins: [{ id: 'out', aliases: ['clk', 'y'], digital: { direction: 'output', drive: 'push-pull' } }, ...GENERIC_POWER],
  parameters: [
    ...FAMILY_PARAMETERS,
    numberParam('frequency', 'Hz', 'Saat frekansı.', { default: 1000, min: 0, exclusiveMin: true }),
    numberParam('dutyCycle', '', 'Görev oranı (0..1).', { default: 0.5, min: 0, max: 1 }),
    numberParam('delay', 's', 'İlk kenardan önceki ek gecikme.', { default: 0, min: 0 }),
    booleanParam('startHigh', 'Saat yüksek seviyede başlasın mı.', false),
  ],
  limitations: [...GENERIC_LIMITATIONS, 'İdeal saat: seğirme (jitter) ve frekans kayması yoktur; periyot 1 ps çözünürlüğe yuvarlanır.'],
  validation: validated('Periyot, görev oranı ve başlangıç gecikmesi zamanlama testleri', SEQUENTIAL_TESTS),
  digitalInterface: { supplyPin: 'vcc', groundPin: 'gnd', family: familyOf(GENERIC_FAMILY), internalSupply: true },
  buildDigital(ctx: DigitalBuildContext): void {
    ctx.add(
      new ClockSource(ctx.elementId(), ctx.componentId, ctx.output('out'), {
        periodPs: secondsToPs(1 / ctx.params.num('frequency')),
        dutyCycle: ctx.params.numOr('dutyCycle', 0.5),
        delayPs: secondsToPs(ctx.params.numOr('delay', 0)),
        startHigh: ctx.params.bool('startHigh'),
      }),
    );
  },
};

export const logicInputModel: ComponentSimulationModel = {
  modelId: 'logic-input',
  aliases: ['logic-switch', 'digital-switch', 'logic-source'],
  displayName: { tr: 'Mantık girişi / sayısal anahtar', en: 'Logic input / digital switch' },
  category: 'logic',
  domain: 'digital',
  capability: 'validated-simplified',
  fidelity: 'behavioral',
  pins: [{ id: 'out', aliases: ['y', 'q'], digital: { direction: 'output', drive: 'tri-state' } }, ...GENERIC_POWER],
  parameters: [
    ...FAMILY_PARAMETERS,
    { name: 'level', type: 'string', default: 'L', description: 'Çıkış seviyesi: L, H, X veya Z. Etkileşimli durum alanı "level" ile değiştirilir.' },
  ],
  limitations: GENERIC_LIMITATIONS,
  validation: validated('Seviye sürme ve zamanlanmış durum değişikliği testleri', GATE_TESTS),
  digitalInterface: { supplyPin: 'vcc', groundPin: 'gnd', family: familyOf(GENERIC_FAMILY), internalSupply: true },
  buildDigital(ctx: DigitalBuildContext): void {
    const initial = parseLogicLevel(ctx.state.level ?? ctx.params.strOr('level', 'L'), LOGIC_LOW);
    const input = new LogicInput(ctx.elementId(), ctx.componentId, ctx.output('out', { drive: 'tri-state' }), initial);
    ctx.add(input);
    ctx.onStateChange((state, kernel, timePs) => {
      if (state.level === undefined) return;
      input.setAt(kernel, parseLogicLevel(state.level, LOGIC_UNKNOWN), timePs);
    });
  },
};

function pullModel(modelId: string, name: { tr: string; en: string }, level: LogicValue): ComponentSimulationModel {
  return {
    modelId,
    displayName: name,
    category: 'logic',
    domain: 'digital',
    capability: 'validated-simplified',
    fidelity: 'behavioral',
    pins: [{ id: 'a', aliases: ['1', 'out'], digital: { direction: 'output', drive: 'push-pull' } }],
    parameters: [],
    limitations: [
      'Yalnızca saf sayısal analiz içindir: zayıf sürücü olarak modellenir. Karma sinyal analizinde gerçek bir ' +
        'direnç bileşeni kullanılmalıdır.',
    ],
    validation: validated('Zayıf/güçlü sürücü çözümleme testleri', GATE_TESTS),
    buildDigital(ctx: DigitalBuildContext): void {
      ctx.add(new LogicInput(ctx.elementId(), ctx.componentId, ctx.output('a', { strength: 'weak' }), level));
    },
  };
}

export const pullUpModel = pullModel('logic-pull-up', { tr: 'Çekme direnci (yukarı, sayısal)', en: 'Pull-up (digital)' }, LOGIC_HIGH);
export const pullDownModel = pullModel('logic-pull-down', { tr: 'Çekme direnci (aşağı, sayısal)', en: 'Pull-down (digital)' }, LOGIC_LOW);

export const logicProbeModel: ComponentSimulationModel = {
  modelId: 'logic-probe',
  aliases: ['digital-probe', 'logic-indicator'],
  displayName: { tr: 'Mantık sondası', en: 'Logic probe' },
  category: 'logic',
  domain: 'digital',
  capability: 'validated-simplified',
  fidelity: 'behavioral',
  pins: [{ id: 'in', aliases: ['a', '1'], digital: { direction: 'input' } }, ...GENERIC_POWER],
  parameters: FAMILY_PARAMETERS,
  limitations: ['Devreyi yüklemeyen ideal gözlem noktasıdır.'],
  validation: validated('Mantık seviyesi okuma testleri', GATE_TESTS),
  digitalInterface: { supplyPin: 'vcc', groundPin: 'gnd', family: familyOf(GENERIC_FAMILY), internalSupply: true },
  buildDigital(ctx: DigitalBuildContext): void {
    ctx.input('in'); // sinyali kaydet; aygıt davranışı yok
  },
};

/** Z değerini de içeren seviye sabiti (dışa aktarım kolaylığı). */
export const HIGH_Z: LogicValue = LOGIC_HIGH_Z;

export const DIGITAL_MODELS: ComponentSimulationModel[] = [
  hc00Model,
  hc04Model,
  hc08Model,
  hc32Model,
  hc86Model,
  hc74Model,
  hc595Model,
  cd4017Model,
  ...GENERIC_GATE_MODELS,
  dFlipFlopModel,
  jkFlipFlopModel,
  binaryCounterModel,
  clockSourceModel,
  logicInputModel,
  pullUpModel,
  pullDownModel,
  logicProbeModel,
];
