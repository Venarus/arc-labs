/**
 * Passive components, diodes and transistors.
 * Pin numbers follow the usual through-hole footprint convention:
 * diodes / LEDs: pad 1 = cathode (K), pad 2 = anode (A).
 */
import type { PinElectricalType } from '../../shared/types';
import type { SymbolGraphic, SymbolPin, SymbolUnit } from '../types';
import { arcPoints, arrowHead, definePart, g, GENERIC, PARAM, pin, unit, unverified, type DefinedPart } from '../builders';

const P: PinElectricalType = 'passive';

function twoPins(reach: number, bodyHalf: number, names: [string, string] = ['1', '2']): SymbolPin[] {
  return [
    pin('1', '1', -reach, 0, 'left', P, { name: names[0], length: reach - bodyHalf, hideName: true }),
    pin('2', '2', reach, 0, 'right', P, { name: names[1], length: reach - bodyHalf, hideName: true }),
  ];
}

const resistorBody: SymbolGraphic[] = [g.rect(-3.75, -1.5, 7.5, 3)];

function inductorBumps(): SymbolGraphic[] {
  return [-3.75, -1.25, 1.25, 3.75].map((cx) => g.arc(cx, 0, 1.25, 180, 360));
}

function diodeCore(): SymbolGraphic[] {
  return [g.poly([-2.5, -2.5, -2.5, 2.5, 2.5, 0], true, 'body')];
}

function diodePins(): SymbolPin[] {
  return [
    pin('A', '2', -7.5, 0, 'left', P, { name: 'A', length: 5, hideName: true }),
    pin('K', '1', 7.5, 0, 'right', P, { name: 'K', length: 5, hideName: true }),
  ];
}

function lightArrows(outward: boolean): SymbolGraphic[] {
  const out: SymbolGraphic[] = [];
  for (const dx of [0, 1.9]) {
    const x1 = -0.6 + dx;
    const y1 = -3.4;
    const x2 = 1 + dx;
    const y2 = -5.6;
    out.push(g.line(x1, y1, x2, y2));
    out.push(outward ? arrowHead(x2, y2, x2 - x1, y2 - y1, 1) : arrowHead(x1, y1, x1 - x2, y1 - y2, 1));
  }
  return out;
}

interface TransistorPinNumbers {
  first: string;
  second: string;
  third: string;
}

function bjtUnit(kind: 'npn' | 'pnp', numbers: { B: string; C: string; E: string }): SymbolUnit {
  const graphics: SymbolGraphic[] = [
    g.circle(0.6, 0, 5.4, 'body'),
    g.line(-2.5, -3.75, -2.5, 3.75),
    g.line(-2.5, -1.25, 2.5, -5),
    g.line(-2.5, 1.25, 2.5, 5),
  ];
  if (kind === 'npn') {
    graphics.push(arrowHead(2.5, 5, 5, 3.75, 1.5));
  } else {
    graphics.push(arrowHead(-1.3, 2.15, -5, -3.75, 1.5));
  }
  return unit(graphics, [
    pin('B', numbers.B, -7.5, 0, 'left', 'input', { name: 'B', length: 5, hideName: true }),
    pin('C', numbers.C, 2.5, -7.5, 'up', P, { name: 'C', length: 2.5, hideName: true }),
    pin('E', numbers.E, 2.5, 7.5, 'down', P, { name: 'E', length: 2.5, hideName: true }),
  ]);
}

function mosfetUnit(kind: 'n' | 'p', numbers: { G: string; D: string; S: string }): SymbolUnit {
  const graphics: SymbolGraphic[] = [
    g.circle(0.6, 0, 5.4, 'body'),
    g.line(-2.5, -2.5, -2.5, 2.5),
    g.line(-1.25, -3.4, -1.25, -1.6),
    g.line(-1.25, -0.9, -1.25, 0.9),
    g.line(-1.25, 1.6, -1.25, 3.4),
    g.poly([-1.25, -2.5, 2.5, -2.5, 2.5, -5]),
    g.poly([-1.25, 2.5, 2.5, 2.5, 2.5, 5]),
    g.poly([-1.25, 0, 2.5, 0, 2.5, 2.5]),
  ];
  graphics.push(kind === 'n' ? arrowHead(-1.25, 0, -1, 0, 1.4) : arrowHead(1.4, 0, 1, 0, 1.4));
  return unit(graphics, [
    pin('G', numbers.G, -7.5, 2.5, 'left', 'input', { name: 'G', length: 5, hideName: true }),
    pin('D', numbers.D, 2.5, -7.5, 'up', P, { name: 'D', length: 2.5, hideName: true }),
    pin('S', numbers.S, 2.5, 7.5, 'down', P, { name: 'S', length: 2.5, hideName: true }),
  ]);
}

/**
 * Junction FET: a channel bar with drain and source at its ends and the gate arrow at the source
 * side - pointing at the channel for an N-channel part, away from it for a P-channel part.
 */
function jfetUnit(kind: 'n' | 'p', numbers: { G: string; D: string; S: string }): SymbolUnit {
  const graphics: SymbolGraphic[] = [
    g.circle(0.6, 0, 5.4, 'body'),
    g.line(-1.25, -3.4, -1.25, 3.4),
    g.poly([-1.25, -2.5, 2.5, -2.5, 2.5, -5]),
    g.poly([-1.25, 2.5, 2.5, 2.5, 2.5, 5]),
    g.line(-2.5, 2.5, -1.25, 2.5),
  ];
  graphics.push(kind === 'n' ? arrowHead(-1.25, 2.5, 1, 0, 1.4) : arrowHead(-3.4, 2.5, -1, 0, 1.4));
  return unit(graphics, [
    pin('G', numbers.G, -7.5, 2.5, 'left', 'input', { name: 'G', length: 5, hideName: true }),
    pin('D', numbers.D, 2.5, -7.5, 'up', P, { name: 'D', length: 2.5, hideName: true }),
    pin('S', numbers.S, 2.5, 7.5, 'down', P, { name: 'S', length: 2.5, hideName: true }),
  ]);
}

/** Thyristor (SCR): a diode whose cathode side carries the gate lead. */
function scrUnit(numbers: { A: string; K: string; G: string }): SymbolUnit {
  return unit(
    [...diodeCore(), g.line(2.5, -2.5, 2.5, 2.5), g.line(2.5, 1.4, 5, 5)],
    [
      pin('A', numbers.A, -7.5, 0, 'left', P, { name: 'A', length: 5, hideName: true }),
      pin('K', numbers.K, 7.5, 0, 'right', P, { name: 'K', length: 5, hideName: true }),
      pin('G', numbers.G, 5, 7.5, 'down', 'input', { name: 'G', length: 2.5, hideName: true }),
    ],
  );
}

/** Triac: two thyristors back to back between the main terminals, with one gate. */
function triacUnit(numbers: { MT1: string; MT2: string; G: string }): SymbolUnit {
  return unit(
    [
      g.line(-3.5, -2, 3.5, -2),
      g.line(-3.5, 2, 3.5, 2),
      g.poly([-3.5, -2, 0, -2, -1.75, 2], true, 'body'),
      g.poly([0, 2, 3.5, 2, 1.75, -2], true, 'body'),
      g.line(-2.5, 2, -5, 5),
    ],
    [
      pin('MT2', numbers.MT2, 0, -7.5, 'up', P, { name: 'MT2', length: 5.5, hideName: true }),
      pin('MT1', numbers.MT1, 0, 7.5, 'down', P, { name: 'MT1', length: 5.5, hideName: true }),
      pin('G', numbers.G, -7.5, 5, 'left', 'input', { name: 'G', length: 2.5, hideName: true }),
    ],
  );
}

function bjtPart(
  id: string,
  kind: 'npn' | 'pnp',
  nameTr: string,
  nameEn: string,
  order: TransistorPinNumbers & { map: [string, string, string] },
  footprints: string[],
  generic = false,
): DefinedPart {
  // order.map lists the function of package pins 1, 2, 3 – for example ['C', 'B', 'E'].
  const numbers = { B: '', C: '', E: '' } as { B: string; C: string; E: string };
  order.map.forEach((role, index) => {
    numbers[role as 'B' | 'C' | 'E'] = String(index + 1);
  });
  return definePart({
    id,
    name: { tr: nameTr, en: nameEn },
    category: 'transistor',
    prefix: 'Q',
    value: generic ? kind.toUpperCase() : id.toUpperCase().replace('BJT_', ''),
    footprints,
    units: [bjtUnit(kind, numbers)],
    keywords: ['transistör', 'transistor', 'bjt', kind],
    verification: generic
      ? { status: 'generic', sources: [], note: 'Generic symbol: pad numbering 1=E, 2=B, 3=C is a placeholder; pick a specific part before PCB layout.' }
      : unverified('Package pin order entered from the manufacturer datasheet by memory; not re-checked.'),
  });
}

function mosfetPart(
  id: string,
  kind: 'n' | 'p',
  nameTr: string,
  nameEn: string,
  map: [string, string, string],
  footprints: string[],
  generic = false,
): DefinedPart {
  const numbers = { G: '', D: '', S: '' } as { G: string; D: string; S: string };
  map.forEach((role, index) => {
    numbers[role as 'G' | 'D' | 'S'] = String(index + 1);
  });
  return definePart({
    id,
    name: { tr: nameTr, en: nameEn },
    category: 'transistor',
    prefix: 'Q',
    value: generic ? (kind === 'n' ? 'NMOS' : 'PMOS') : id.toUpperCase(),
    footprints,
    units: [mosfetUnit(kind, numbers)],
    keywords: ['mosfet', 'transistör', kind === 'n' ? 'n-kanal' : 'p-kanal'],
    verification: generic
      ? { status: 'generic', sources: [], note: 'Generic symbol: pad numbering 1=G, 2=D, 3=S is a placeholder; pick a specific part before PCB layout.' }
      : unverified('Package pin order entered from the manufacturer datasheet by memory; not re-checked.'),
  });
}

const noMap = { first: '1', second: '2', third: '3' };

export const DISCRETE_PARTS: DefinedPart[] = [
  // ----------------------------------------------------------------- passives
  definePart({
    id: 'resistor',
    name: { tr: 'Direnç', en: 'Resistor' },
    category: 'passive',
    prefix: 'R',
    value: '10k',
    parameters: [PARAM.resistance(10_000)],
    footprints: ['r_axial_p10.16', 'chip_0805', 'chip_0603', 'chip_1206'],
    units: [unit(resistorBody, twoPins(7.5, 3.75))],
    keywords: ['direnç', 'resistor', 'ohm'],
    aliases: ['resistor_axial', 'res'],
  }),
  definePart({
    id: 'potentiometer',
    name: { tr: 'Potansiyometre', en: 'Potentiometer' },
    category: 'passive',
    prefix: 'RV',
    value: '10k',
    parameters: [PARAM.resistance(10_000)],
    units: [
      unit(
        [...resistorBody, arrowHead(0, -1.5, 0, 1, 1.3)],
        [
          pin('1', '1', -7.5, 0, 'left', P, { length: 3.75, hideName: true }),
          pin('2', '2', 0, -5, 'up', P, { name: 'W', length: 2.4, hideName: true }),
          pin('3', '3', 7.5, 0, 'right', P, { length: 3.75, hideName: true }),
        ],
      ),
    ],
    keywords: ['potansiyometre', 'pot', 'ayarlı direnç'],
    aliases: ['pot', 'trimmer'],
    verification: { status: 'generic', sources: [], note: 'Pin 2 is the wiper. Package pin order depends on the part.' },
  }),
  definePart({
    id: 'ldr',
    name: { tr: 'Foto Direnç (LDR)', en: 'Photoresistor (LDR)' },
    category: 'sensor',
    prefix: 'R',
    value: 'LDR',
    footprints: ['radial_p5.08'],
    units: [unit([...resistorBody, g.circle(0, 0, 4.6), ...lightArrows(false).map((item) => shift(item, -3.4, 0.4))], twoPins(7.5, 3.75))],
    keywords: ['ldr', 'foto direnç', 'ışık sensörü'],
  }),
  definePart({
    id: 'thermistor_ntc',
    name: { tr: 'NTC Termistör', en: 'NTC Thermistor' },
    category: 'sensor',
    prefix: 'TH',
    value: '10k NTC',
    footprints: ['radial_p5.08'],
    units: [unit([...resistorBody, g.poly([-4.6, 3, -3.1, 3, 3.6, -3]), g.text(3.4, 3.6, '-t°', 1.4, 'middle')], twoPins(7.5, 3.75))],
    keywords: ['termistör', 'ntc', 'sıcaklık'],
  }),
  definePart({
    id: 'thermistor_ptc',
    name: { tr: 'PTC Termistör', en: 'PTC Thermistor' },
    category: 'sensor',
    prefix: 'TH',
    value: 'PTC',
    footprints: ['c_disc_p5.08'],
    units: [unit([...resistorBody, g.poly([-4.6, 3, -3.1, 3, 3.6, -3]), g.text(3.4, 3.6, '+t°', 1.4, 'middle')], twoPins(7.5, 3.75))],
    keywords: ['termistör', 'ptc', 'sıcaklık', 'sıfırlanan sigorta'],
    verification: { status: 'generic', sources: [], note: 'Generic two-terminal symbol; the leads of a PTC thermistor are interchangeable.' },
  }),
  definePart({
    id: 'capacitor',
    name: { tr: 'Kondansatör', en: 'Capacitor' },
    category: 'passive',
    prefix: 'C',
    value: '100n',
    parameters: [PARAM.capacitance(100e-9)],
    footprints: ['c_disc_p5.08', 'chip_0805', 'chip_0603', 'chip_1206', 'c_disc_p2.54'],
    units: [unit([g.line(-0.6, -3, -0.6, 3), g.line(0.6, -3, 0.6, 3)], twoPins(5, 0.6))],
    keywords: ['kondansatör', 'kapasitör', 'capacitor', 'seramik'],
    aliases: ['capacitor_ceramic', 'cap'],
  }),
  definePart({
    id: 'capacitor_polarized',
    name: { tr: 'Elektrolitik Kondansatör', en: 'Electrolytic Capacitor' },
    category: 'passive',
    prefix: 'C',
    value: '100u',
    parameters: [PARAM.capacitance(100e-6)],
    footprints: ['cp_radial_d5_p2', 'cp_radial_d6.3_p2.5', 'cp_radial_d8_p3.5', 'cp_radial_d10_p5'],
    units: [
      unit(
        [
          g.rect(-1.1, -3, 0.9, 6, 'none'),
          g.poly(arcPoints(4.4, 0, 3.9, 130, 230, 8)),
          g.line(-3.6, -2.2, -2.2, -2.2),
          g.line(-2.9, -2.9, -2.9, -1.5),
        ],
        twoPins(5, 0.6, ['+', '-']),
      ),
    ],
    keywords: ['elektrolitik', 'kondansatör', 'polarize'],
    aliases: ['capacitor_electrolytic'],
    verification: { status: 'generic', sources: [], note: 'Pin 1 is the positive terminal.' },
  }),
  definePart({
    id: 'inductor',
    name: { tr: 'Bobin', en: 'Inductor' },
    category: 'passive',
    prefix: 'L',
    value: '100u',
    parameters: [PARAM.inductance(100e-6)],
    footprints: ['r_axial_p10.16', 'radial_p5.08'],
    units: [unit(inductorBumps(), twoPins(7.5, 5))],
    keywords: ['bobin', 'endüktans', 'inductor'],
  }),
  definePart({
    id: 'transformer',
    name: { tr: 'Transformatör', en: 'Transformer' },
    category: 'passive',
    prefix: 'T',
    value: 'TR',
    units: [
      unit(
        [
          ...[-3.75, -1.25, 1.25, 3.75].map((cy) => g.arc(-2.5, cy, 1.25, -90, 90)),
          ...[-3.75, -1.25, 1.25, 3.75].map((cy) => g.arc(2.5, cy, 1.25, 90, 270)),
          g.line(-0.4, -5, -0.4, 5),
          g.line(0.4, -5, 0.4, 5),
        ],
        [
          pin('P1', '1', -7.5, -5, 'left', P, { length: 5 }),
          pin('P2', '2', -7.5, 5, 'left', P, { length: 5 }),
          pin('S1', '3', 7.5, -5, 'right', P, { length: 5 }),
          pin('S2', '4', 7.5, 5, 'right', P, { length: 5 }),
        ],
      ),
    ],
    keywords: ['trafo', 'transformatör'],
    verification: { status: 'generic', sources: [], note: 'Pin numbers are placeholders; no footprint is assigned.' },
  }),
  definePart({
    id: 'crystal',
    name: { tr: 'Kristal', en: 'Crystal' },
    category: 'passive',
    prefix: 'Y',
    value: '16MHz',
    parameters: [PARAM.frequency(16e6)],
    footprints: ['crystal_hc49'],
    units: [unit([g.rect(-1, -3, 2, 6, 'body'), g.line(-2, -2.2, -2, 2.2), g.line(2, -2.2, 2, 2.2)], twoPins(5, 2))],
    keywords: ['kristal', 'osilatör', 'crystal'],
  }),
  definePart({
    id: 'fuse',
    name: { tr: 'Sigorta', en: 'Fuse' },
    category: 'passive',
    prefix: 'F',
    value: '500mA',
    units: [unit([g.rect(-3.75, -1.25, 7.5, 2.5, 'none'), g.line(-3.75, 0, 3.75, 0)], twoPins(7.5, 3.75))],
    keywords: ['sigorta', 'fuse'],
  }),
  // ------------------------------------------------------------------- diodes
  definePart({
    id: 'diode',
    name: { tr: 'Diyot (1N4007)', en: 'Diode (1N4007)' },
    category: 'diode',
    prefix: 'D',
    value: '1N4007',
    footprints: ['d_do41_p10.16'],
    units: [unit([...diodeCore(), g.line(2.5, -2.5, 2.5, 2.5)], diodePins())],
    keywords: ['diyot', 'doğrultucu', '1n4007'],
    aliases: ['diode_1n4007', 'diode_rectifier'],
  }),
  definePart({
    id: 'diode_1n4148',
    name: { tr: 'Sinyal Diyodu (1N4148)', en: 'Signal Diode (1N4148)' },
    category: 'diode',
    prefix: 'D',
    value: '1N4148',
    footprints: ['d_do35_p7.62'],
    units: [unit([...diodeCore(), g.line(2.5, -2.5, 2.5, 2.5)], diodePins())],
    keywords: ['diyot', 'sinyal', '1n4148'],
    aliases: ['diode_signal'],
  }),
  definePart({
    id: 'diode_zener',
    name: { tr: 'Zener Diyot', en: 'Zener Diode' },
    category: 'diode',
    prefix: 'D',
    value: '5V1',
    parameters: [PARAM.voltage(5.1)],
    footprints: ['d_do35_p7.62'],
    units: [unit([...diodeCore(), g.poly([3.4, -2.5, 2.5, -2.5, 2.5, 2.5, 1.6, 2.5])], diodePins())],
    keywords: ['zener', 'diyot'],
  }),
  definePart({
    id: 'diode_schottky',
    name: { tr: 'Schottky Diyot (1N5819)', en: 'Schottky Diode (1N5819)' },
    category: 'diode',
    prefix: 'D',
    value: '1N5819',
    footprints: ['d_do41_p10.16'],
    units: [unit([...diodeCore(), g.poly([3.4, -1.6, 3.4, -2.5, 2.5, -2.5, 2.5, 2.5, 1.6, 2.5, 1.6, 1.6])], diodePins())],
    keywords: ['schottky', 'diyot', '1n5819'],
  }),
  definePart({
    id: 'led',
    name: { tr: 'LED', en: 'LED' },
    category: 'diode',
    prefix: 'D',
    value: 'Kırmızı',
    parameters: [PARAM.color('red'), { ...PARAM.voltage(2), id: 'forwardVoltage', name: { tr: 'İleri gerilim', en: 'Forward voltage' } }],
    footprints: ['led_5mm', 'led_3mm', 'led_0805'],
    units: [unit([...diodeCore(), g.line(2.5, -2.5, 2.5, 2.5), ...lightArrows(true)], diodePins())],
    keywords: ['led', 'ışık', 'diyot'],
    aliases: ['led_red', 'led_green', 'led_blue', 'led_yellow', 'led_white', 'led_5mm'],
  }),
  definePart({
    id: 'photodiode',
    name: { tr: 'Fotodiyot', en: 'Photodiode' },
    category: 'sensor',
    prefix: 'D',
    value: 'PD',
    footprints: ['led_5mm'],
    units: [unit([...diodeCore(), g.line(2.5, -2.5, 2.5, 2.5), ...lightArrows(false)], diodePins())],
    keywords: ['fotodiyot', 'ışık sensörü'],
  }),
  definePart({
    id: 'led_rgb',
    name: { tr: 'RGB LED (Ortak Katot)', en: 'RGB LED (Common Cathode)' },
    category: 'diode',
    prefix: 'D',
    value: 'RGB',
    units: [
      unit(
        [
          g.rect(-5, -5, 10, 10, 'body'),
          g.text(0, 0, 'RGB', 1.8, 'middle'),
        ],
        [
          pin('R', '1', -10, -2.5, 'left', P, { length: 5 }),
          pin('G', '3', -10, 0, 'left', P, { length: 5 }),
          pin('B', '4', -10, 2.5, 'left', P, { length: 5 }),
          pin('K', '2', 10, 0, 'right', P, { length: 5 }),
        ],
      ),
    ],
    keywords: ['rgb', 'led'],
    verification: unverified('Lead order (R, K, G, B) is common for 5 mm RGB LEDs but differs between manufacturers.'),
  }),
  definePart({
    id: 'bridge_rectifier',
    name: { tr: 'Köprü Diyot', en: 'Bridge Rectifier' },
    category: 'diode',
    prefix: 'BR',
    value: 'BR',
    units: [
      unit(
        [
          g.poly([0, -5, 5, 0, 0, 5, -5, 0], true, 'body'),
          g.poly([-1.2, -1.2, -1.2, 1.2, 1.2, 0], true, 'none'),
          g.line(1.2, -1.2, 1.2, 1.2),
        ],
        [
          pin('AC1', '3', 0, -7.5, 'up', P, { name: '~', length: 2.5 }),
          pin('AC2', '4', 0, 7.5, 'down', P, { name: '~', length: 2.5 }),
          pin('POS', '1', 7.5, 0, 'right', P, { name: '+', length: 2.5 }),
          pin('NEG', '2', -7.5, 0, 'left', P, { name: '-', length: 2.5 }),
        ],
      ),
    ],
    keywords: ['köprü', 'doğrultucu', 'bridge'],
    verification: { status: 'generic', sources: [], note: 'Pin numbers are placeholders; no footprint is assigned.' },
  }),
  // -------------------------------------------------------------- transistors
  bjtPart('bjt_npn', 'npn', 'NPN Transistör', 'NPN Transistor', { ...noMap, map: ['E', 'B', 'C'] }, [], true),
  bjtPart('bjt_pnp', 'pnp', 'PNP Transistör', 'PNP Transistor', { ...noMap, map: ['E', 'B', 'C'] }, [], true),
  bjtPart('bc547', 'npn', 'BC547 NPN Transistör', 'BC547 NPN Transistor', { ...noMap, map: ['C', 'B', 'E'] }, ['to92_wide_p2.54']),
  bjtPart('bc557', 'pnp', 'BC557 PNP Transistör', 'BC557 PNP Transistor', { ...noMap, map: ['C', 'B', 'E'] }, ['to92_wide_p2.54']),
  bjtPart('2n2222', 'npn', '2N2222 (PN2222A) NPN', '2N2222 (PN2222A) NPN', { ...noMap, map: ['E', 'B', 'C'] }, ['to92_wide_p2.54']),
  bjtPart('2n3904', 'npn', '2N3904 NPN Transistör', '2N3904 NPN Transistor', { ...noMap, map: ['E', 'B', 'C'] }, ['to92_wide_p2.54']),
  bjtPart('2n3906', 'pnp', '2N3906 PNP Transistör', '2N3906 PNP Transistor', { ...noMap, map: ['E', 'B', 'C'] }, ['to92_wide_p2.54']),
  bjtPart('tip120', 'npn', 'TIP120 Darlington NPN', 'TIP120 Darlington NPN', { ...noMap, map: ['B', 'C', 'E'] }, ['to220_vertical']),
  bjtPart('bc847', 'npn', 'BC847 NPN (SOT-23)', 'BC847 NPN (SOT-23)', { ...noMap, map: ['B', 'E', 'C'] }, ['sot23']),
  mosfetPart('mosfet_n', 'n', 'N-Kanal MOSFET', 'N-Channel MOSFET', ['G', 'D', 'S'], [], true),
  mosfetPart('mosfet_p', 'p', 'P-Kanal MOSFET', 'P-Channel MOSFET', ['G', 'D', 'S'], [], true),
  mosfetPart('2n7000', 'n', '2N7000 N-Kanal MOSFET', '2N7000 N-Channel MOSFET', ['S', 'G', 'D'], ['to92_wide_p2.54']),
  mosfetPart('bs170', 'n', 'BS170 N-Kanal MOSFET', 'BS170 N-Channel MOSFET', ['D', 'G', 'S'], ['to92_wide_p2.54']),
  mosfetPart('irf540n', 'n', 'IRF540N N-Kanal Güç MOSFET', 'IRF540N N-Channel Power MOSFET', ['G', 'D', 'S'], ['to220_vertical']),
  mosfetPart('irlz44n', 'n', 'IRLZ44N Lojik Seviye MOSFET', 'IRLZ44N Logic Level MOSFET', ['G', 'D', 'S'], ['to220_vertical']),
  mosfetPart('irf9540n', 'p', 'IRF9540N P-Kanal Güç MOSFET', 'IRF9540N P-Channel Power MOSFET', ['G', 'D', 'S'], ['to220_vertical']),
  mosfetPart('2n7002', 'n', '2N7002 N-Kanal (SOT-23)', '2N7002 N-Channel (SOT-23)', ['G', 'S', 'D'], ['sot23']),
  // ------------------------------------------------------ JFETs and thyristors
  definePart({
    id: 'jfet_n',
    name: { tr: 'N-Kanal JFET', en: 'N-Channel JFET' },
    category: 'transistor',
    prefix: 'Q',
    value: 'JFET N',
    footprints: ['to92_wide_p2.54'],
    units: [jfetUnit('n', { D: '1', S: '2', G: '3' })],
    keywords: ['jfet', 'transistör', 'n kanal', 'alan etkili'],
    verification: { status: 'generic', sources: [], note: 'Generic symbol: pad numbering 1 = drain, 2 = source, 3 = gate (the lead order of the 2N5457 in TO-92); check the part before PCB layout.' },
  }),
  definePart({
    id: 'jfet_p',
    name: { tr: 'P-Kanal JFET', en: 'P-Channel JFET' },
    category: 'transistor',
    prefix: 'Q',
    value: 'JFET P',
    footprints: ['to92_wide_p2.54'],
    units: [jfetUnit('p', { D: '1', S: '2', G: '3' })],
    keywords: ['jfet', 'transistör', 'p kanal', 'alan etkili'],
    verification: { status: 'generic', sources: [], note: 'Generic symbol: pad numbering 1 = drain, 2 = source, 3 = gate is a placeholder; check the part before PCB layout.' },
  }),
  definePart({
    id: 'scr',
    name: { tr: 'Tristör (SCR)', en: 'Thyristor (SCR)' },
    category: 'diode',
    prefix: 'Q',
    value: 'SCR',
    footprints: ['to220_vertical'],
    units: [scrUnit({ K: '1', A: '2', G: '3' })],
    keywords: ['tristör', 'scr', 'thyristor'],
    verification: { status: 'generic', sources: [], note: 'Generic symbol: pad numbering 1 = cathode, 2 = anode, 3 = gate (the lead order of the BT151 in TO-220); check the part before PCB layout.' },
  }),
  definePart({
    id: 'triac',
    name: { tr: 'Triyak', en: 'Triac' },
    category: 'diode',
    prefix: 'Q',
    value: 'TRIAC',
    footprints: ['to220_vertical'],
    units: [triacUnit({ MT1: '1', MT2: '2', G: '3' })],
    keywords: ['triyak', 'triac'],
    verification: { status: 'generic', sources: [], note: 'Generic symbol: pad numbering 1 = MT1, 2 = MT2, 3 = gate (the lead order of the BT136 in TO-220); check the part before PCB layout.' },
  }),
];

function shift(graphic: SymbolGraphic, dx: number, dy: number): SymbolGraphic {
  switch (graphic.type) {
    case 'line':
      return { ...graphic, x1: graphic.x1 + dx, y1: graphic.y1 + dy, x2: graphic.x2 + dx, y2: graphic.y2 + dy };
    case 'polyline':
      return { ...graphic, points: graphic.points.map((value, index) => value + (index % 2 === 0 ? dx : dy)) };
    case 'rect':
      return { ...graphic, x: graphic.x + dx, y: graphic.y + dy };
    case 'circle':
    case 'arc':
      return { ...graphic, cx: graphic.cx + dx, cy: graphic.cy + dy };
    default:
      return { ...graphic, x: graphic.x + dx, y: graphic.y + dy };
  }
}

export { GENERIC };
