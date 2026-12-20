/**
 * Integrated circuits: timers, amplifiers, regulators, microcontrollers,
 * drivers, memories and logic.
 *
 * Pin numbers are those of the DIP / TO-92 / TO-220 package named in each
 * definition. Verification status is attached in ../verification.ts: a part
 * counts as "datasheet" only when the mapping was checked against the cited
 * manufacturer document; everything else is reported as "unverified".
 */
import type { PinDefinition } from '../../shared/types';
import {
  boxUnit,
  definePart,
  gateUnit,
  opampUnit,
  powerUnit,
  unverified,
  type BoxPinSpec,
  type BoxSpec,
  type DefinedPart,
  type GateKind,
} from '../builders';

const SPECIFIC = unverified('Pin mapping entered from the manufacturer datasheet by memory; not re-checked in this build.');

interface IcOptions {
  value?: string;
  footprints?: string[];
  keywords?: string[];
  aliases?: string[];
  hiddenPins?: PinDefinition[];
  prefix?: string;
}

function ic(id: string, tr: string, en: string, category: string, box: BoxSpec, options: IcOptions = {}): DefinedPart {
  return definePart({
    id,
    name: { tr, en },
    category,
    prefix: options.prefix ?? 'U',
    value: options.value ?? id.toUpperCase(),
    footprints: options.footprints ?? [],
    units: [boxUnit(box)],
    hiddenPins: options.hiddenPins,
    keywords: options.keywords ?? [],
    aliases: options.aliases ?? [],
    verification: SPECIFIC,
  });
}

function dualOpamp(id: string, tr: string, en: string, outputType: 'output' | 'open_collector', negativeName: string): DefinedPart {
  return definePart({
    id,
    name: { tr, en },
    category: 'opamp',
    prefix: 'U',
    value: id.toUpperCase(),
    footprints: ['dip8', 'soic8'],
    units: [
      opampUnit({ inP: ['3', 'INA_P', 'input', '+'], inN: ['2', 'INA_N', 'input', '-'], out: ['1', 'OUTA', outputType, 'OUT A'] }, 'A'),
      opampUnit({ inP: ['5', 'INB_P', 'input', '+'], inN: ['6', 'INB_N', 'input', '-'], out: ['7', 'OUTB', outputType, 'OUT B'] }, 'B'),
      powerUnit(['8', 'VCC', 'power_in', 'V+'], ['4', 'VEE', 'power_in', negativeName], 'C'),
    ],
    keywords: ['opamp', 'işlemsel yükselteç', 'karşılaştırıcı'],
    verification: SPECIFIC,
  });
}

function quadGate(id: string, tr: string, en: string, kind: GateKind, layout: 'in-in-out' | 'out-in-in'): DefinedPart {
  // [input a, input b, output] package pins for gates 1..4
  const pinsByGate: Array<[string, string, string]> =
    layout === 'in-in-out'
      ? [
          ['1', '2', '3'],
          ['4', '5', '6'],
          ['9', '10', '8'],
          ['12', '13', '11'],
        ]
      : [
          ['2', '3', '1'],
          ['5', '6', '4'],
          ['8', '9', '10'],
          ['11', '12', '13'],
        ];
  const units = pinsByGate.map(([a, b, y], index) => {
    const gate = index + 1;
    return gateUnit(
      kind,
      [
        [a, `${gate}A`, 'input'],
        [b, `${gate}B`, 'input'],
      ],
      [y, `${gate}Y`, 'output'],
      String.fromCharCode(65 + index),
    );
  });
  units.push(powerUnit(['14', 'VCC', 'power_in', 'VCC'], ['7', 'GND', 'power_in', 'GND'], 'E'));
  return definePart({
    id,
    name: { tr, en },
    category: 'logic',
    prefix: 'U',
    value: id.toUpperCase(),
    footprints: ['dip14', 'soic14'],
    units,
    keywords: ['lojik', 'kapı', 'logic', kind],
    aliases: [id.replace('74hc', '74ls'), id.replace('74hc', '74')],
    verification: SPECIFIC,
  });
}

function hexInverter(id: string, tr: string, en: string, kind: GateKind): DefinedPart {
  const pairs: Array<[string, string]> = [
    ['1', '2'],
    ['3', '4'],
    ['5', '6'],
    ['9', '8'],
    ['11', '10'],
    ['13', '12'],
  ];
  const units = pairs.map(([a, y], index) =>
    gateUnit(kind, [[a, `${index + 1}A`, 'input']], [y, `${index + 1}Y`, 'output'], String.fromCharCode(65 + index)),
  );
  units.push(powerUnit(['14', 'VCC', 'power_in', 'VCC'], ['7', 'GND', 'power_in', 'GND'], 'G'));
  return definePart({
    id,
    name: { tr, en },
    category: 'logic',
    prefix: 'U',
    value: id.toUpperCase(),
    footprints: ['dip14', 'soic14'],
    units,
    keywords: ['lojik', 'değil', 'inverter'],
    aliases: [id.replace('74hc', '74ls'), id.replace('74hc', '74')],
    verification: SPECIFIC,
  });
}

function idealGate(id: string, tr: string, en: string, kind: GateKind, inputs: number): DefinedPart {
  const inputPins: BoxPinSpec[] = inputs === 1 ? [['1', 'A', 'input']] : [
    ['1', 'A', 'input'],
    ['2', 'B', 'input'],
  ];
  return definePart({
    id,
    name: { tr, en },
    category: 'logic',
    prefix: 'G',
    role: 'virtual',
    value: kind.toUpperCase(),
    units: [gateUnit(kind, inputPins, [inputs === 1 ? '2' : '3', 'Y', 'output'])],
    keywords: ['lojik', 'kapı', 'ideal', kind],
    verification: { status: 'generic', sources: [], note: 'Ideal simulation gate without a physical package.' },
  });
}

function gpio(number: string, id: string, name?: string): BoxPinSpec {
  return [number, id, 'bidirectional', name ?? id, 'o'];
}

export const IC_PARTS: DefinedPart[] = [
  // ------------------------------------------------------------------- timers
  ic(
    'ne555',
    'NE555 Zamanlayıcı',
    'NE555 Timer',
    'timer',
    {
      left: [
        ['2', 'TRIG', 'input', 'TRIG'],
        ['6', 'THR', 'input', 'THR'],
        ['4', 'RESET', 'input', 'RESET', 'i'],
        ['5', 'CTRL', 'input', 'CTRL', 'o'],
      ],
      right: [
        ['3', 'OUT', 'output', 'OUT'],
        ['7', 'DIS', 'open_collector', 'DIS'],
      ],
      top: [['8', 'VCC', 'power_in', 'VCC']],
      bottom: [['1', 'GND', 'power_in', 'GND']],
      label: '555',
    },
    { footprints: ['dip8', 'soic8'], keywords: ['555', 'zamanlayıcı', 'timer', 'osilatör'], aliases: ['lm555', '555'] },
  ),
  // --------------------------------------------------------------- amplifiers
  definePart({
    id: 'opamp_ideal',
    name: { tr: 'İdeal Op-Amp', en: 'Ideal Op-Amp' },
    category: 'opamp',
    prefix: 'U',
    role: 'virtual',
    value: 'OPAMP',
    units: [opampUnit({ inP: ['1', 'IN_P', 'input', '+'], inN: ['2', 'IN_N', 'input', '-'], out: ['3', 'OUT', 'output', 'OUT'] })],
    keywords: ['opamp', 'ideal', 'işlemsel yükselteç'],
    verification: { status: 'generic', sources: [], note: 'Ideal simulation element without a physical package.' },
  }),
  definePart({
    id: 'lm741',
    name: { tr: 'LM741 Op-Amp', en: 'LM741 Op-Amp' },
    category: 'opamp',
    prefix: 'U',
    value: 'LM741',
    footprints: ['dip8', 'soic8'],
    units: [
      opampUnit({
        inP: ['3', 'IN_P', 'input', '+'],
        inN: ['2', 'IN_N', 'input', '-'],
        out: ['6', 'OUT', 'output', 'OUT'],
        vPos: ['7', 'VCC', 'power_in', 'V+'],
        vNeg: ['4', 'VEE', 'power_in', 'V-'],
        extraBottom: [
          ['1', 'NULL1', 'passive', 'N1', 'o'],
          ['5', 'NULL2', 'passive', 'N2', 'o'],
        ],
      }),
    ],
    hiddenPins: [{ id: 'NC', name: 'NC', number: '8', electricalType: 'no_connect', required: false }],
    keywords: ['opamp', '741', 'işlemsel yükselteç'],
    aliases: ['ua741', 'opamp_741'],
    verification: SPECIFIC,
  }),
  dualOpamp('lm358', 'LM358 Çift Op-Amp', 'LM358 Dual Op-Amp', 'output', 'GND'),
  dualOpamp('tl072', 'TL072 Çift JFET Op-Amp', 'TL072 Dual JFET Op-Amp', 'output', 'V-'),
  dualOpamp('lm393', 'LM393 Çift Karşılaştırıcı', 'LM393 Dual Comparator', 'open_collector', 'GND'),
  definePart({
    id: 'lm324',
    name: { tr: 'LM324 Dörtlü Op-Amp', en: 'LM324 Quad Op-Amp' },
    category: 'opamp',
    prefix: 'U',
    value: 'LM324',
    footprints: ['dip14', 'soic14'],
    units: [
      opampUnit({ inP: ['3', 'IN1_P', 'input', '+'], inN: ['2', 'IN1_N', 'input', '-'], out: ['1', 'OUT1', 'output', 'OUT 1'] }, 'A'),
      opampUnit({ inP: ['5', 'IN2_P', 'input', '+'], inN: ['6', 'IN2_N', 'input', '-'], out: ['7', 'OUT2', 'output', 'OUT 2'] }, 'B'),
      opampUnit({ inP: ['10', 'IN3_P', 'input', '+'], inN: ['9', 'IN3_N', 'input', '-'], out: ['8', 'OUT3', 'output', 'OUT 3'] }, 'C'),
      opampUnit({ inP: ['12', 'IN4_P', 'input', '+'], inN: ['13', 'IN4_N', 'input', '-'], out: ['14', 'OUT4', 'output', 'OUT 4'] }, 'D'),
      powerUnit(['4', 'VCC', 'power_in', 'V+'], ['11', 'VEE', 'power_in', 'GND'], 'E'),
    ],
    keywords: ['opamp', 'lm324', 'dörtlü'],
    verification: SPECIFIC,
  }),
  ic(
    'lm386',
    'LM386 Ses Yükselteci',
    'LM386 Audio Amplifier',
    'opamp',
    {
      left: [
        ['3', 'IN_P', 'input', '+IN'],
        ['2', 'IN_N', 'input', '-IN'],
        ['1', 'GAIN1', 'passive', 'GAIN', 'o'],
        ['8', 'GAIN8', 'passive', 'GAIN', 'o'],
        ['7', 'BYPASS', 'passive', 'BYP', 'o'],
      ],
      right: [['5', 'OUT', 'output', 'VOUT']],
      top: [['6', 'VS', 'power_in', 'VS']],
      bottom: [['4', 'GND', 'power_in', 'GND']],
    },
    { footprints: ['dip8', 'soic8'], keywords: ['ses', 'yükselteç', 'audio'] },
  ),
  // --------------------------------------------------------------- regulators
  ic(
    'lm7805',
    'LM7805 5V Regülatör',
    'LM7805 5 V Regulator',
    'regulator',
    {
      left: [['1', 'IN', 'power_in', 'IN']],
      right: [['3', 'OUT', 'power_out', 'OUT']],
      bottom: [['2', 'GND', 'power_in', 'GND']],
      label: '7805',
    },
    { footprints: ['to220_vertical'], keywords: ['regülatör', '7805', '5v'], aliases: ['l7805', '7805'] },
  ),
  ic(
    'lm317',
    'LM317 Ayarlı Regülatör',
    'LM317 Adjustable Regulator',
    'regulator',
    {
      left: [['3', 'IN', 'power_in', 'IN']],
      right: [['2', 'OUT', 'power_out', 'OUT']],
      bottom: [['1', 'ADJ', 'input', 'ADJ']],
      label: '317',
    },
    { footprints: ['to220_vertical'], keywords: ['regülatör', 'ayarlı', 'lm317'] },
  ),
  ic(
    'ams1117_3v3',
    'AMS1117-3.3 Regülatör',
    'AMS1117-3.3 Regulator',
    'regulator',
    {
      left: [['3', 'IN', 'power_in', 'VIN']],
      right: [['2', 'OUT', 'power_out', 'VOUT']],
      bottom: [['1', 'GND', 'power_in', 'GND']],
      label: '1117',
    },
    { footprints: ['sot223'], keywords: ['regülatör', '3.3v', 'ldo'], aliases: ['ams1117'] },
  ),
  // --------------------------------------------------------- microcontrollers
  ic(
    'atmega328p',
    'ATmega328P Mikrodenetleyici',
    'ATmega328P Microcontroller',
    'mcu',
    {
      left: [
        ['1', 'PC6', 'bidirectional', 'PC6/RESET', 'o'],
        gpio('2', 'PD0', 'PD0/RXD'),
        gpio('3', 'PD1', 'PD1/TXD'),
        gpio('4', 'PD2', 'PD2/INT0'),
        gpio('5', 'PD3', 'PD3/INT1'),
        gpio('6', 'PD4'),
        ['7', 'VCC', 'power_in', 'VCC'],
        ['8', 'GND', 'power_in', 'GND'],
        gpio('9', 'PB6', 'PB6/XTAL1'),
        gpio('10', 'PB7', 'PB7/XTAL2'),
        gpio('11', 'PD5'),
        gpio('12', 'PD6'),
        gpio('13', 'PD7'),
        gpio('14', 'PB0'),
      ],
      right: [
        gpio('28', 'PC5', 'PC5/SCL'),
        gpio('27', 'PC4', 'PC4/SDA'),
        gpio('26', 'PC3'),
        gpio('25', 'PC2'),
        gpio('24', 'PC1'),
        gpio('23', 'PC0'),
        ['22', 'GND2', 'power_in', 'GND'],
        ['21', 'AREF', 'passive', 'AREF', 'o'],
        ['20', 'AVCC', 'power_in', 'AVCC'],
        gpio('19', 'PB5', 'PB5/SCK'),
        gpio('18', 'PB4', 'PB4/MISO'),
        gpio('17', 'PB3', 'PB3/MOSI'),
        gpio('16', 'PB2', 'PB2/SS'),
        gpio('15', 'PB1'),
      ],
      label: 'ATmega328P',
      minWidth: 30,
    },
    { footprints: ['dip28_narrow'], keywords: ['mikrodenetleyici', 'avr', 'atmega', 'arduino'], aliases: ['atmega328'] },
  ),
  ic(
    'attiny85',
    'ATtiny85 Mikrodenetleyici',
    'ATtiny85 Microcontroller',
    'mcu',
    {
      left: [
        ['1', 'PB5', 'bidirectional', 'PB5/RESET', 'o'],
        gpio('2', 'PB3'),
        gpio('3', 'PB4'),
      ],
      right: [gpio('7', 'PB2', 'PB2/SCK'), gpio('6', 'PB1', 'PB1/MISO'), gpio('5', 'PB0', 'PB0/MOSI')],
      top: [['8', 'VCC', 'power_in', 'VCC']],
      bottom: [['4', 'GND', 'power_in', 'GND']],
      label: 'ATtiny85',
    },
    { footprints: ['dip8', 'soic8'], keywords: ['mikrodenetleyici', 'avr', 'attiny'] },
  ),
  // ---------------------------------------------------------- drivers / misc
  ic(
    'pc817',
    'PC817 Optokuplör',
    'PC817 Optocoupler',
    'ic',
    {
      left: [
        ['1', 'A', 'passive', 'A'],
        ['2', 'K', 'passive', 'K'],
      ],
      right: [
        ['4', 'C', 'passive', 'C'],
        ['3', 'E', 'passive', 'E'],
      ],
    },
    { footprints: ['dip4'], keywords: ['optokuplör', 'izolatör', 'optocoupler'] },
  ),
  ic(
    'uln2003a',
    'ULN2003A Darlington Sürücü',
    'ULN2003A Darlington Driver',
    'ic',
    {
      left: [1, 2, 3, 4, 5, 6, 7].map((n): BoxPinSpec => [String(n), `IN${n}`, 'input', `${n}B`, 'o']),
      right: [1, 2, 3, 4, 5, 6, 7].map((n): BoxPinSpec => [String(17 - n), `OUT${n}`, 'open_collector', `${n}C`, 'o']),
      top: [['9', 'COM', 'passive', 'COM', 'o']],
      bottom: [['8', 'GND', 'power_in', 'GND']],
    },
    { footprints: ['dip16', 'soic16'], keywords: ['sürücü', 'darlington', 'uln2003'], aliases: ['uln2003'] },
  ),
  ic(
    'l293d',
    'L293D Motor Sürücü',
    'L293D Motor Driver',
    'ic',
    {
      left: [
        ['1', 'EN12', 'input', 'EN1,2'],
        ['2', 'IN1', 'input', '1A'],
        ['7', 'IN2', 'input', '2A'],
        ['9', 'EN34', 'input', 'EN3,4'],
        ['10', 'IN3', 'input', '3A'],
        ['15', 'IN4', 'input', '4A'],
      ],
      right: [
        ['3', 'OUT1', 'output', '1Y'],
        ['6', 'OUT2', 'output', '2Y'],
        ['11', 'OUT3', 'output', '3Y'],
        ['14', 'OUT4', 'output', '4Y'],
      ],
      top: [
        ['16', 'VCC1', 'power_in', 'VCC1'],
        ['8', 'VCC2', 'power_in', 'VCC2'],
      ],
      bottom: [
        ['4', 'GND4', 'power_in', 'GND'],
        ['5', 'GND5', 'power_in', 'GND'],
        ['12', 'GND12', 'power_in', 'GND'],
        ['13', 'GND13', 'power_in', 'GND'],
      ],
      minWidth: 25,
    },
    { footprints: ['dip16'], keywords: ['motor sürücü', 'h köprü', 'l293'] },
  ),
  ic(
    '24lc256',
    '24LC256 I2C EEPROM',
    '24LC256 I2C EEPROM',
    'ic',
    {
      left: [
        ['1', 'A0', 'input', 'A0', 'o'],
        ['2', 'A1', 'input', 'A1', 'o'],
        ['3', 'A2', 'input', 'A2', 'o'],
        ['7', 'WP', 'input', 'WP', 'o'],
      ],
      right: [
        ['5', 'SDA', 'bidirectional', 'SDA'],
        ['6', 'SCL', 'input', 'SCL'],
      ],
      top: [['8', 'VCC', 'power_in', 'VCC']],
      bottom: [['4', 'VSS', 'power_in', 'VSS']],
    },
    { footprints: ['dip8', 'soic8'], keywords: ['eeprom', 'hafıza', 'i2c'] },
  ),
  ic(
    'ds1307',
    'DS1307 Gerçek Zaman Saati',
    'DS1307 Real-Time Clock',
    'ic',
    {
      left: [
        ['1', 'X1', 'passive', 'X1'],
        ['2', 'X2', 'passive', 'X2'],
        ['3', 'VBAT', 'power_in', 'VBAT'],
      ],
      right: [
        ['5', 'SDA', 'bidirectional', 'SDA'],
        ['6', 'SCL', 'input', 'SCL'],
        ['7', 'SQW', 'open_collector', 'SQW/OUT', 'o'],
      ],
      top: [['8', 'VCC', 'power_in', 'VCC']],
      bottom: [['4', 'GND', 'power_in', 'GND']],
    },
    { footprints: ['dip8', 'soic8'], keywords: ['rtc', 'saat', 'i2c'] },
  ),
  ic(
    'mcp3008',
    'MCP3008 8 Kanal ADC',
    'MCP3008 8-Channel ADC',
    'ic',
    {
      left: [0, 1, 2, 3, 4, 5, 6, 7].map((n): BoxPinSpec => [String(n + 1), `CH${n}`, 'input', `CH${n}`, 'o']),
      right: [
        ['13', 'CLK', 'input', 'CLK'],
        ['12', 'DOUT', 'tri_state', 'DOUT'],
        ['11', 'DIN', 'input', 'DIN'],
        ['10', 'CS', 'input', 'CS', 'i'],
      ],
      top: [
        ['16', 'VDD', 'power_in', 'VDD'],
        ['15', 'VREF', 'input', 'VREF'],
      ],
      bottom: [
        ['14', 'AGND', 'power_in', 'AGND'],
        ['9', 'DGND', 'power_in', 'DGND'],
      ],
    },
    { footprints: ['dip16', 'soic16'], keywords: ['adc', 'spi', 'analog'] },
  ),
  // -------------------------------------------------------------------- logic
  quadGate('74hc00', '74HC00 Dörtlü VE DEĞİL (NAND)', '74HC00 Quad NAND', 'nand', 'in-in-out'),
  quadGate('74hc02', '74HC02 Dörtlü VEYA DEĞİL (NOR)', '74HC02 Quad NOR', 'nor', 'out-in-in'),
  quadGate('74hc08', '74HC08 Dörtlü VE (AND)', '74HC08 Quad AND', 'and', 'in-in-out'),
  quadGate('74hc32', '74HC32 Dörtlü VEYA (OR)', '74HC32 Quad OR', 'or', 'in-in-out'),
  quadGate('74hc86', '74HC86 Dörtlü ÖZEL VEYA (XOR)', '74HC86 Quad XOR', 'xor', 'in-in-out'),
  hexInverter('74hc04', '74HC04 Altılı DEĞİL (NOT)', '74HC04 Hex Inverter', 'not'),
  hexInverter('74hc14', '74HC14 Altılı Schmitt DEĞİL', '74HC14 Hex Schmitt Inverter', 'schmitt_not'),
  definePart({
    id: '74hc74',
    name: { tr: '74HC74 Çift D Flip-Flop', en: '74HC74 Dual D Flip-Flop' },
    category: 'logic',
    prefix: 'U',
    value: '74HC74',
    footprints: ['dip14', 'soic14'],
    units: [
      boxUnit(
        {
          left: [
            ['2', '1D', 'input', 'D'],
            ['3', '1CLK', 'input', 'CLK', 'c'],
            ['4', '1PRE', 'input', 'PRE', 'i'],
            ['1', '1CLR', 'input', 'CLR', 'i'],
          ],
          right: [
            ['5', '1Q', 'output', 'Q'],
            ['6', '1QN', 'output', 'Q̅'],
          ],
        },
        'A',
      ),
      boxUnit(
        {
          left: [
            ['12', '2D', 'input', 'D'],
            ['11', '2CLK', 'input', 'CLK', 'c'],
            ['10', '2PRE', 'input', 'PRE', 'i'],
            ['13', '2CLR', 'input', 'CLR', 'i'],
          ],
          right: [
            ['9', '2Q', 'output', 'Q'],
            ['8', '2QN', 'output', 'Q̅'],
          ],
        },
        'B',
      ),
      powerUnit(['14', 'VCC', 'power_in', 'VCC'], ['7', 'GND', 'power_in', 'GND'], 'C'),
    ],
    keywords: ['flip-flop', 'lojik', 'd tipi'],
    aliases: ['74ls74', '7474'],
    verification: SPECIFIC,
  }),
  ic(
    '74hc595',
    '74HC595 Kaydırmalı Kaydedici',
    '74HC595 Shift Register',
    'logic',
    {
      left: [
        ['14', 'SER', 'input', 'SER'],
        ['11', 'SRCLK', 'input', 'SRCLK', 'c'],
        ['12', 'RCLK', 'input', 'RCLK', 'c'],
        ['10', 'SRCLR', 'input', 'SRCLR', 'i'],
        ['13', 'OE', 'input', 'OE', 'i'],
      ],
      right: [
        ['15', 'QA', 'tri_state', 'QA', 'o'],
        ['1', 'QB', 'tri_state', 'QB', 'o'],
        ['2', 'QC', 'tri_state', 'QC', 'o'],
        ['3', 'QD', 'tri_state', 'QD', 'o'],
        ['4', 'QE', 'tri_state', 'QE', 'o'],
        ['5', 'QF', 'tri_state', 'QF', 'o'],
        ['6', 'QG', 'tri_state', 'QG', 'o'],
        ['7', 'QH', 'tri_state', 'QH', 'o'],
        ['9', 'QHS', 'output', "QH'", 'o'],
      ],
      top: [['16', 'VCC', 'power_in', 'VCC']],
      bottom: [['8', 'GND', 'power_in', 'GND']],
    },
    { footprints: ['dip16', 'soic16'], keywords: ['shift register', 'kaydırmalı', '595'], aliases: ['74595'] },
  ),
  ic(
    '74hc138',
    '74HC138 3-8 Kod Çözücü',
    '74HC138 3-to-8 Decoder',
    'logic',
    {
      left: [
        ['1', 'A', 'input', 'A'],
        ['2', 'B', 'input', 'B'],
        ['3', 'C', 'input', 'C'],
        ['6', 'G1', 'input', 'G1'],
        ['4', 'G2A', 'input', 'G2A', 'i'],
        ['5', 'G2B', 'input', 'G2B', 'i'],
      ],
      right: [
        ['15', 'Y0', 'output', 'Y0', 'oi'],
        ['14', 'Y1', 'output', 'Y1', 'oi'],
        ['13', 'Y2', 'output', 'Y2', 'oi'],
        ['12', 'Y3', 'output', 'Y3', 'oi'],
        ['11', 'Y4', 'output', 'Y4', 'oi'],
        ['10', 'Y5', 'output', 'Y5', 'oi'],
        ['9', 'Y6', 'output', 'Y6', 'oi'],
        ['7', 'Y7', 'output', 'Y7', 'oi'],
      ],
      top: [['16', 'VCC', 'power_in', 'VCC']],
      bottom: [['8', 'GND', 'power_in', 'GND']],
    },
    { footprints: ['dip16', 'soic16'], keywords: ['kod çözücü', 'decoder', '138'] },
  ),
  ic(
    'cd4017',
    'CD4017 Onluk Sayıcı',
    'CD4017 Decade Counter',
    'logic',
    {
      left: [
        ['14', 'CLK', 'input', 'CLK', 'c'],
        ['13', 'INH', 'input', 'INH'],
        ['15', 'RST', 'input', 'RST'],
      ],
      right: [
        ['3', 'Q0', 'output', 'Q0', 'o'],
        ['2', 'Q1', 'output', 'Q1', 'o'],
        ['4', 'Q2', 'output', 'Q2', 'o'],
        ['7', 'Q3', 'output', 'Q3', 'o'],
        ['10', 'Q4', 'output', 'Q4', 'o'],
        ['1', 'Q5', 'output', 'Q5', 'o'],
        ['5', 'Q6', 'output', 'Q6', 'o'],
        ['6', 'Q7', 'output', 'Q7', 'o'],
        ['9', 'Q8', 'output', 'Q8', 'o'],
        ['11', 'Q9', 'output', 'Q9', 'o'],
        ['12', 'CO', 'output', 'CO', 'o'],
      ],
      top: [['16', 'VDD', 'power_in', 'VDD']],
      bottom: [['8', 'VSS', 'power_in', 'VSS']],
    },
    { footprints: ['dip16', 'soic16'], keywords: ['sayıcı', 'counter', '4017'], aliases: ['4017'] },
  ),
  ic(
    'cd4511',
    'CD4511 BCD - 7 Segment Sürücü',
    'CD4511 BCD to 7-Segment Driver',
    'logic',
    {
      left: [
        ['7', 'A', 'input', 'A'],
        ['1', 'B', 'input', 'B'],
        ['2', 'C', 'input', 'C'],
        ['6', 'D', 'input', 'D'],
        ['3', 'LT', 'input', 'LT', 'i'],
        ['4', 'BI', 'input', 'BI', 'i'],
        ['5', 'LE', 'input', 'LE'],
      ],
      right: [
        ['13', 'SEG_A', 'output', 'a', 'o'],
        ['12', 'SEG_B', 'output', 'b', 'o'],
        ['11', 'SEG_C', 'output', 'c', 'o'],
        ['10', 'SEG_D', 'output', 'd', 'o'],
        ['9', 'SEG_E', 'output', 'e', 'o'],
        ['15', 'SEG_F', 'output', 'f', 'o'],
        ['14', 'SEG_G', 'output', 'g', 'o'],
      ],
      top: [['16', 'VDD', 'power_in', 'VDD']],
      bottom: [['8', 'VSS', 'power_in', 'VSS']],
    },
    { footprints: ['dip16', 'soic16'], keywords: ['7 segment', 'sürücü', 'bcd', '4511'], aliases: ['4511'] },
  ),
  idealGate('gate_and', 'VE Kapısı (İdeal)', 'AND Gate (Ideal)', 'and', 2),
  idealGate('gate_or', 'VEYA Kapısı (İdeal)', 'OR Gate (Ideal)', 'or', 2),
  idealGate('gate_not', 'DEĞİL Kapısı (İdeal)', 'NOT Gate (Ideal)', 'not', 1),
  idealGate('gate_nand', 'VE DEĞİL Kapısı (İdeal)', 'NAND Gate (Ideal)', 'nand', 2),
  idealGate('gate_nor', 'VEYA DEĞİL Kapısı (İdeal)', 'NOR Gate (Ideal)', 'nor', 2),
  idealGate('gate_xor', 'ÖZEL VEYA Kapısı (İdeal)', 'XOR Gate (Ideal)', 'xor', 2),
  idealGate('gate_xnor', 'ÖZEL VEYA DEĞİL Kapısı (İdeal)', 'XNOR Gate (Ideal)', 'xnor', 2),
];
