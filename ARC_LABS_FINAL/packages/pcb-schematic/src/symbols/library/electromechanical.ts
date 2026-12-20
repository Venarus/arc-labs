/**
 * Sources, switches, relays, transducers, motors and connectors.
 */
import type { PinElectricalType } from '../../shared/types';
import type { SymbolGraphic, SymbolPin } from '../types';
import {
  arcPoints,
  arrowHead,
  boxUnit,
  definePart,
  g,
  PARAM,
  pin,
  quadPoints,
  unit,
  unverified,
  type BoxPinSpec,
  type DefinedPart,
} from '../builders';

const P: PinElectricalType = 'passive';

function sourcePins(positiveType: PinElectricalType = 'power_out'): SymbolPin[] {
  return [
    pin('POS', '1', 0, -7.5, 'up', positiveType, { name: '+', length: 2.5, hideName: true }),
    pin('NEG', '2', 0, 7.5, 'down', P, { name: '-', length: 2.5, hideName: true }),
  ];
}

const plusMinus: SymbolGraphic[] = [
  g.line(-1, -2.6, 1, -2.6),
  g.line(0, -3.6, 0, -1.6),
  g.line(-1, 2.6, 1, 2.6),
];

function header(count: number): DefinedPart {
  const pins: BoxPinSpec[] = [];
  for (let index = 1; index <= count; index += 1) {
    pins.push([String(index), String(index), P, String(index)]);
  }
  const padded = String(count).padStart(2, '0');
  return definePart({
    id: `conn_01x${padded}`,
    name: { tr: `Pin Başlığı 1x${count}`, en: `Pin Header 1x${count}` },
    category: 'connector',
    prefix: 'J',
    value: `1x${count}`,
    footprints: [`pinheader_1x${padded}`],
    units: [boxUnit({ right: pins, minWidth: 5 })],
    keywords: ['konnektör', 'pin başlığı', 'header', 'soket'],
    aliases: [`pin_header_1x${count}`, `header_1x${padded}`],
  });
}

function screwTerminal(count: number): DefinedPart {
  const pins: BoxPinSpec[] = [];
  for (let index = 1; index <= count; index += 1) {
    pins.push([String(index), String(index), P, String(index)]);
  }
  return definePart({
    id: `screw_terminal_${count}`,
    name: { tr: `Klemens ${count}'li (5.08 mm)`, en: `Screw Terminal ${count}-pos (5.08 mm)` },
    category: 'connector',
    prefix: 'J',
    value: `KLEMENS-${count}`,
    footprints: [`screw_terminal_1x${String(count).padStart(2, '0')}_p5.08`],
    units: [boxUnit({ right: pins, minWidth: 5 })],
    keywords: ['klemens', 'terminal', 'vidalı'],
    aliases: [`terminal_block_${count}`],
  });
}

export const ELECTROMECHANICAL_PARTS: DefinedPart[] = [
  // ------------------------------------------------------------------ sources
  definePart({
    id: 'battery',
    name: { tr: 'Pil', en: 'Battery' },
    category: 'source',
    prefix: 'BT',
    value: '9V',
    parameters: [PARAM.voltage(9)],
    units: [
      unit(
        [
          g.line(-3, -1.5, 3, -1.5),
          g.line(-1.5, -0.5, 1.5, -0.5),
          g.line(-3, 0.5, 3, 0.5),
          g.line(-1.5, 1.5, 1.5, 1.5),
          g.line(-4.6, -3.4, -3.2, -3.4),
          g.line(-3.9, -4.1, -3.9, -2.7),
        ],
        [
          pin('POS', '1', 0, -7.5, 'up', 'power_out', { name: '+', length: 6, hideName: true }),
          pin('NEG', '2', 0, 7.5, 'down', P, { name: '-', length: 6, hideName: true }),
        ],
      ),
    ],
    keywords: ['pil', 'batarya', 'battery'],
    aliases: ['battery_9v', 'battery_aa'],
    verification: { status: 'generic', sources: [], note: 'Pin 1 is the positive terminal. No footprint: decide how the battery connects to the board.' },
  }),
  definePart({
    id: 'dc_source',
    name: { tr: 'DC Gerilim Kaynağı', en: 'DC Voltage Source' },
    category: 'source',
    prefix: 'V',
    role: 'virtual',
    value: '5V',
    parameters: [PARAM.voltage(5)],
    units: [unit([g.circle(0, 0, 5, 'body'), ...plusMinus], sourcePins())],
    keywords: ['gerilim kaynağı', 'dc', 'güç'],
    aliases: ['voltage_source', 'vdc'],
  }),
  definePart({
    id: 'ac_source',
    name: { tr: 'AC Gerilim Kaynağı', en: 'AC Voltage Source' },
    category: 'source',
    prefix: 'V',
    role: 'virtual',
    value: '1V 1kHz',
    parameters: [PARAM.voltage(1), PARAM.frequency(1000)],
    units: [
      unit(
        [g.circle(0, 0, 5, 'body'), g.poly([...quadPoints(-3, 0, -1.5, -3.4, 0, 0, 8), ...quadPoints(0, 0, 1.5, 3.4, 3, 0, 8).slice(2)])],
        sourcePins(),
      ),
    ],
    keywords: ['ac', 'sinüs', 'gerilim kaynağı'],
    aliases: ['vac', 'signal_generator'],
  }),
  definePart({
    id: 'multimeter',
    name: { tr: 'Multimetre', en: 'Multimeter' },
    category: 'source',
    prefix: 'MM',
    role: 'virtual',
    value: 'DMM',
    units: [
      boxUnit({
        left: [
          ['1', 'V', P, 'VΩ'],
          ['2', 'A', P, 'A'],
        ],
        right: [['3', 'COM', P, 'COM']],
        label: 'DMM',
      }),
    ],
    keywords: ['multimetre', 'ölçü aleti', 'voltmetre', 'ampermetre', 'ohmmetre'],
    verification: { status: 'generic', sources: [], note: 'A bench instrument: it is part of the circuit while it measures and never goes onto a board.' },
  }),
  definePart({
    id: 'oscilloscope',
    name: { tr: 'Osiloskop (2 kanal)', en: 'Oscilloscope (2 channels)' },
    category: 'source',
    prefix: 'OSC',
    role: 'virtual',
    value: 'OSC',
    units: [
      boxUnit({
        left: [
          ['1', 'CH1', 'input', 'CH1'],
          ['2', 'CH2', 'input', 'CH2'],
        ],
        right: [['3', 'GND', P, 'GND']],
        label: 'OSC',
      }),
    ],
    keywords: ['osiloskop', 'ölçü aleti', 'scope'],
    verification: { status: 'generic', sources: [], note: 'A bench instrument: both channels share the ground terminal; it never goes onto a board.' },
  }),
  definePart({
    id: 'pulse_source',
    name: { tr: 'Darbe Kaynağı', en: 'Pulse Source' },
    category: 'source',
    prefix: 'V',
    role: 'virtual',
    value: '5V 1kHz',
    parameters: [PARAM.voltage(5), PARAM.frequency(1000)],
    units: [unit([g.circle(0, 0, 5, 'body'), g.poly([-3, 1.5, -1.5, 1.5, -1.5, -1.5, 1.5, -1.5, 1.5, 1.5, 3, 1.5])], sourcePins())],
    keywords: ['darbe', 'kare dalga', 'pulse'],
    aliases: ['vpulse'],
  }),
  definePart({
    id: 'current_source',
    name: { tr: 'Akım Kaynağı', en: 'Current Source' },
    category: 'source',
    prefix: 'I',
    role: 'virtual',
    value: '10mA',
    parameters: [PARAM.current(0.01)],
    units: [unit([g.circle(0, 0, 5, 'body'), g.line(0, 3, 0, -1.6), arrowHead(0, -3.2, 0, -1, 1.8)], sourcePins('passive'))],
    keywords: ['akım kaynağı', 'current'],
    aliases: ['idc'],
  }),
  // ----------------------------------------------------------------- switches
  definePart({
    id: 'switch_spst',
    name: { tr: 'Anahtar (SPST)', en: 'Switch (SPST)' },
    category: 'switch',
    prefix: 'SW',
    value: 'SPST',
    units: [
      unit(
        [g.circle(-2.5, 0, 0.6), g.circle(2.5, 0, 0.6), g.line(-1.9, -0.2, 2.6, -2.6)],
        [
          pin('1', '1', -7.5, 0, 'left', P, { length: 4.4, hideName: true }),
          pin('2', '2', 7.5, 0, 'right', P, { length: 4.4, hideName: true }),
        ],
      ),
    ],
    keywords: ['anahtar', 'switch', 'spst'],
    aliases: ['switch', 'toggle_switch'],
  }),
  definePart({
    id: 'switch_spdt',
    name: { tr: 'Anahtar (SPDT)', en: 'Switch (SPDT)' },
    category: 'switch',
    prefix: 'SW',
    value: 'SPDT',
    units: [
      unit(
        [g.circle(-2.5, 0, 0.6), g.circle(2.5, -2.5, 0.6), g.circle(2.5, 2.5, 0.6), g.line(-1.9, -0.2, 2.2, -2)],
        [
          pin('2', '2', -7.5, 0, 'left', P, { name: 'COM', length: 4.4, hideName: true }),
          pin('1', '1', 7.5, -2.5, 'right', P, { length: 4.4, hideName: true }),
          pin('3', '3', 7.5, 2.5, 'right', P, { length: 4.4, hideName: true }),
        ],
      ),
    ],
    keywords: ['anahtar', 'sürgülü', 'spdt'],
    aliases: ['slide_switch'],
    verification: { status: 'generic', sources: [], note: 'Pin 2 is the common contact (centre pin of a 3-pin slide switch).' },
  }),
  definePart({
    id: 'dip_switch_4',
    name: { tr: 'DIP Anahtar (4\'lü)', en: 'DIP Switch (4 positions)' },
    category: 'switch',
    prefix: 'SW',
    value: 'DIP-4',
    footprints: ['dip8'],
    units: [
      boxUnit({
        // Each switch joins the two pins that face each other: 1-8, 2-7, 3-6, 4-5.
        left: [
          ['1', '1', P, '1'],
          ['2', '2', P, '2'],
          ['3', '3', P, '3'],
          ['4', '4', P, '4'],
        ],
        right: [
          ['8', '8', P, '8'],
          ['7', '7', P, '7'],
          ['6', '6', P, '6'],
          ['5', '5', P, '5'],
        ],
        label: 'DIP SW',
      }),
    ],
    keywords: ['dip anahtar', 'dip switch', 'anahtar'],
    verification: { status: 'generic', sources: [], note: 'Four independent SPST switches in a DIP-8 body; switch n joins pin n and pin 9 - n.' },
  }),
  definePart({
    id: 'rotary_encoder',
    name: { tr: 'Döner Kodlayıcı (butonlu)', en: 'Rotary Encoder (with push switch)' },
    category: 'switch',
    prefix: 'SW',
    value: 'EC11',
    units: [
      boxUnit({
        left: [
          ['A', 'A', P, 'A'],
          ['C', 'C', P, 'C'],
          ['B', 'B', P, 'B'],
        ],
        right: [
          ['1', 'S1', P, 'S1'],
          ['2', 'S2', P, 'S2'],
        ],
        label: 'ENC',
      }),
    ],
    keywords: ['kodlayıcı', 'enkoder', 'encoder', 'ec11'],
    verification: { status: 'generic', sources: [], note: 'Quadrature contacts A and B against the common C, and a separate push switch S1-S2.' },
  }),
  definePart({
    id: 'push_button',
    name: { tr: 'Buton (Tact 6x6)', en: 'Push Button (Tact 6x6)' },
    category: 'switch',
    prefix: 'SW',
    value: 'BUTON',
    footprints: ['tact_6x6'],
    units: [
      unit(
        [
          g.circle(-2.5, 0, 0.6),
          g.circle(2.5, 0, 0.6),
          g.line(-3.2, -1.6, 3.2, -1.6),
          g.line(0, -1.6, 0, -3.4),
          g.line(-1.2, -3.4, 1.2, -3.4),
        ],
        [
          pin('1', '1', -7.5, 0, 'left', P, { length: 4.4, hideName: true }),
          pin('2', '2', 7.5, 0, 'right', P, { length: 4.4, hideName: true }),
        ],
      ),
    ],
    keywords: ['buton', 'düğme', 'tact', 'push button'],
    aliases: ['pushbutton', 'button', 'tactile_switch'],
    verification: { status: 'generic', sources: [], note: 'Normally open. The 6x6 mm footprint has two pads per contact.' },
  }),
  definePart({
    id: 'relay_spdt',
    name: { tr: 'Röle (SPDT)', en: 'Relay (SPDT)' },
    category: 'relay',
    prefix: 'K',
    value: '5V',
    parameters: [PARAM.voltage(5)],
    units: [
      unit(
        [
          g.rect(-7.5, -5, 15, 10, 'body'),
          g.rect(-6, -2.5, 3, 5, 'none'),
          g.line(-6, 2.5, -3, -2.5),
          g.circle(2.5, 0, 0.5),
          g.circle(5.5, -2.5, 0.5),
          g.circle(5.5, 2.5, 0.5),
          g.line(2.9, -0.2, 5.4, -1.9),
        ],
        [
          pin('COIL1', '1', -5, -10, 'up', P, { name: 'A1', length: 5 }),
          pin('COIL2', '2', -5, 10, 'down', P, { name: 'A2', length: 5 }),
          pin('COM', '3', 2.5, 10, 'down', P, { name: 'COM', length: 5 }),
          pin('NC', '4', 12.5, -2.5, 'right', P, { name: 'NC', length: 5 }),
          pin('NO', '5', 12.5, 2.5, 'right', P, { name: 'NO', length: 5 }),
        ],
      ),
    ],
    keywords: ['röle', 'relay'],
    aliases: ['relay', 'relay_5v'],
    verification: unverified('Pin numbers are placeholders; relay pin layouts are manufacturer specific. No footprint is assigned.'),
  }),
  // -------------------------------------------------------------- transducers
  definePart({
    id: 'buzzer',
    name: { tr: 'Buzzer', en: 'Buzzer' },
    category: 'transducer',
    prefix: 'BZ',
    value: '5V',
    footprints: ['buzzer_12mm_p7.6'],
    units: [
      unit(
        [g.poly([-2.5, -4, -2.5, 4, ...arcPoints(-2.5, 0, 4, 90, -90, 12).slice(2)], true, 'body'), g.line(-4.4, -3.2, -3.4, -3.2), g.line(-3.9, -3.7, -3.9, -2.7)],
        [
          pin('1', '1', -5, -2.5, 'left', P, { name: '+', length: 2.5, hideName: true }),
          pin('2', '2', -5, 2.5, 'left', P, { name: '-', length: 2.5, hideName: true }),
        ],
      ),
    ],
    keywords: ['buzzer', 'zil', 'sesli uyarı'],
    aliases: ['buzzer_active', 'piezo'],
    verification: { status: 'generic', sources: [], note: 'Pin 1 is the positive terminal.' },
  }),
  definePart({
    id: 'speaker',
    name: { tr: 'Hoparlör', en: 'Speaker' },
    category: 'transducer',
    prefix: 'LS',
    value: '8Ω',
    units: [
      unit(
        [g.rect(-2.5, -2.5, 2, 5, 'body'), g.poly([-0.5, -2.5, 2.5, -5, 2.5, 5, -0.5, 2.5], true, 'body')],
        [
          pin('1', '1', -5, -2.5, 'left', P, { name: '+', length: 2.5, hideName: true }),
          pin('2', '2', -5, 2.5, 'left', P, { name: '-', length: 2.5, hideName: true }),
        ],
      ),
    ],
    keywords: ['hoparlör', 'speaker'],
  }),
  definePart({
    id: 'microphone',
    name: { tr: 'Mikrofon (Elektret)', en: 'Microphone (Electret)' },
    category: 'transducer',
    prefix: 'MK',
    value: 'MIC',
    units: [
      unit(
        [g.circle(0, 0, 3.5, 'body'), g.line(3.5, -3.5, 3.5, 3.5)],
        [
          pin('1', '1', -7.5, -2.5, 'left', P, { name: '+', length: 4.9, hideName: true }),
          pin('2', '2', -7.5, 2.5, 'left', P, { name: '-', length: 4.9, hideName: true }),
        ],
      ),
    ],
    keywords: ['mikrofon', 'microphone'],
  }),
  // ------------------------------------------------------------------- motors
  definePart({
    id: 'dc_motor',
    name: { tr: 'DC Motor', en: 'DC Motor' },
    category: 'motor',
    prefix: 'M',
    value: 'DC',
    units: [
      unit(
        [g.circle(0, 0, 5, 'body'), g.text(0, 0, 'M', 3, 'middle')],
        [
          pin('1', '1', 0, -7.5, 'up', P, { name: '+', length: 2.5, hideName: true }),
          pin('2', '2', 0, 7.5, 'down', P, { name: '-', length: 2.5, hideName: true }),
        ],
      ),
    ],
    keywords: ['motor', 'dc motor'],
    aliases: ['motor', 'motor_dc'],
  }),
  definePart({
    id: 'servo',
    name: { tr: 'Servo Motor (SG90)', en: 'Servo Motor (SG90)' },
    category: 'motor',
    prefix: 'M',
    value: 'SG90',
    footprints: ['pinheader_1x03'],
    units: [
      boxUnit({
        left: [
          ['3', 'SIG', 'input', 'PWM'],
          ['2', 'VCC', 'power_in', 'V+'],
          ['1', 'GND', 'power_in', 'GND'],
        ],
        label: 'SERVO',
      }),
    ],
    keywords: ['servo', 'sg90'],
    aliases: ['servo_sg90', 'servo_motor'],
    verification: unverified('Connector order GND (brown) / V+ (red) / PWM (orange) is the usual SG90 wiring; check the actual servo.'),
  }),
  definePart({
    id: 'stepper_28byj48',
    name: { tr: 'Step Motor (28BYJ-48)', en: 'Stepper Motor (28BYJ-48)' },
    category: 'motor',
    prefix: 'M',
    value: '28BYJ-48',
    footprints: ['pinheader_1x05'],
    units: [
      boxUnit({
        left: [
          ['1', 'A', P, 'A'],
          ['2', 'B', P, 'B'],
          ['3', 'C', P, 'C'],
          ['4', 'D', P, 'D'],
          ['5', 'COM', P, 'COM'],
        ],
        label: 'STEP',
      }),
    ],
    keywords: ['step motor', 'stepper', '28byj'],
    verification: unverified('Coil to connector pin order differs between suppliers; check the motor before wiring.'),
  }),
  // --------------------------------------------------------------- connectors
  header(2),
  header(3),
  header(4),
  header(5),
  header(6),
  header(8),
  header(10),
  screwTerminal(2),
  screwTerminal(3),
  definePart({
    id: 'barrel_jack',
    name: { tr: 'DC Güç Jakı', en: 'DC Barrel Jack' },
    category: 'connector',
    prefix: 'J',
    value: 'DC-005',
    units: [
      boxUnit({
        right: [
          ['1', 'TIP', P, 'UÇ (+)'],
          ['2', 'SLEEVE', P, 'GÖVDE'],
          ['3', 'SWITCH', P, 'ANAHTAR', 'o'],
        ],
      }),
    ],
    keywords: ['güç jakı', 'dc jack', 'barrel'],
    aliases: ['dc_jack', 'power_jack'],
    verification: unverified('Pin numbering and polarity depend on the connector and adapter; no footprint is assigned.'),
  }),
];
