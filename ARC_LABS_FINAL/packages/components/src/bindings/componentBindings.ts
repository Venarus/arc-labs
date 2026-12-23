/**
 * Cross-module identity bindings of the component library.
 *
 * A component of this library is one physical part. This table says which simulation model
 * (@notreda/simulation), which schematic symbol and which PCB footprint (@notreda/pcb-schematic)
 * stand for that part, and how the pins and parameters of those models map to the pin and
 * parameter IDs of the library. The pin IDs of the library are the canonical electrical pin IDs
 * of the whole application: every other module reaches its own names through these maps.
 *
 *   simulation.pinMap     model pin ID      -> library pin ID
 *   simulation.parameters library parameter -> model parameter (instance value or, for a
 *                                              characteristic, the value of the definition)
 *   simulation.fixed      model parameter   -> value fixed by this part
 *   simulation.transforms library parameter -> named value conversion (see contract.ts)
 *   simulation.environment library parameter -> environment input of the simulation
 *   simulation.ratings    rating field of the simulation -> library rating parameter
 *   schematic.pinMap      symbol pin ID     -> library pin ID
 *   pcb.match             "exact": the footprint is the package of this part;
 *                         "compatible": usable, with the stated difference
 *
 * Nothing here is taken on trust: tests/integration/bindings.test.ts checks every entry against
 * the model registry, the symbol library and the footprint library of the packages themselves.
 * A component without an entry for a module is not supported by that module, and the
 * application says so.
 */
import type { ComponentBinding } from './types.js';

/** Pin map of a model whose pins carry the names of the library pins ("d0..13" stands for d0, d1, … d13). */
function samePins(list: string, renamed: Readonly<Record<string, string>> = {}): Record<string, string> {
  const pins: Record<string, string> = {};
  for (const token of list.trim().split(/\s+/)) {
    const range = /^(\D+)(\d+)\.\.(\d+)$/.exec(token);
    if (range === null) {
      pins[token] = token;
      continue;
    }
    for (let index = Number(range[2]); index <= Number(range[3]); index++) pins[`${range[1]}${index}`] = `${range[1]}${index}`;
  }
  return { ...pins, ...renamed };
}

const SKETCH_NOTE = {
  tr: 'Kart, Arduino diliyle yazılan programı ("Kod" sekmesi) yorumlayarak çalıştırır; derlenmiş makine kodu (HEX/UF2/BIN) yüklenmez.',
  en: 'The board runs a program written in the Arduino language (the "Code" tab) through an interpreter; compiled machine code (HEX/UF2/BIN) is not loaded.',
};

export const COMPONENT_BINDINGS: Readonly<Record<string, ComponentBinding>> = {
  'resistor-axial': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'resistor',
      pinMap: { a: '1', b: '2' },
      parameters: { resistance: 'resistance' },
      ratings: { maxPower: 'powerRating', maxVoltage: 'maxVoltage' },
    },
    schematic: {
      symbolId: 'resistor',
      pinMap: { '1': '1', '2': '2' },
    },
    pcb: {
      footprintId: 'r_axial_p10.16',
      match: 'exact',
    },
  },
  'resistor-smd-0805': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'resistor',
      pinMap: { a: '1', b: '2' },
      parameters: { resistance: 'resistance' },
      ratings: { maxPower: 'powerRating' },
    },
    schematic: {
      symbolId: 'resistor',
      pinMap: { '1': '1', '2': '2' },
    },
    pcb: {
      footprintId: 'chip_0805',
      match: 'exact',
    },
  },
  'resistor-network-sip9': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'resistor-network-bussed',
      pinMap: { com: 'p1', r1: 'p2', r2: 'p3', r3: 'p4', r4: 'p5', r5: 'p6', r6: 'p7', r7: 'p8', r8: 'p9' },
      parameters: { resistance: 'resistance' },
    },
    pcb: {
      footprintId: 'r_array_sip9',
      match: 'exact',
    },
  },
  'trimmer-pot-3362p': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'potentiometer',
      pinMap: { a: 'p1', wiper: 'p2', b: 'p3' },
      parameters: { resistance: 'resistance', position: 'position' },
      ratings: { maxPower: 'powerRating' },
    },
    schematic: {
      symbolId: 'potentiometer',
      pinMap: { '1': 'p1', '2': 'p2', '3': 'p3' },
    },
  },
  'potentiometer-rotary-9mm': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'potentiometer',
      pinMap: { a: 'p1', wiper: 'p2', b: 'p3' },
      parameters: { resistance: 'resistance', position: 'position' },
      ratings: { maxPower: 'powerRating' },
      note: { tr: 'Doğrusal (linear) kayma modellenir; \'audio\' eğrisi simülasyonda uygulanmaz.' },
    },
    schematic: {
      symbolId: 'potentiometer',
      pinMap: { '1': 'p1', '2': 'p2', '3': 'p3' },
    },
  },
  'capacitor-ceramic-disc': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'capacitor',
      pinMap: { pos: '1', neg: '2' },
      parameters: { capacitance: 'capacitance' },
      ratings: { maxVoltage: 'ratedVoltage' },
    },
    schematic: {
      symbolId: 'capacitor',
      pinMap: { '1': '1', '2': '2' },
    },
    pcb: {
      footprintId: 'c_disc_p5.08',
      match: 'compatible',
      note: { tr: 'Bacak aralığı 5,00 mm; ayak izi 5,08 mm ızgarasındadır.' },
    },
  },
  'capacitor-mlcc-0805': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'capacitor',
      pinMap: { pos: '1', neg: '2' },
      parameters: { capacitance: 'capacitance' },
      ratings: { maxVoltage: 'ratedVoltage' },
    },
    schematic: {
      symbolId: 'capacitor',
      pinMap: { '1': '1', '2': '2' },
    },
    pcb: {
      footprintId: 'chip_0805',
      match: 'exact',
    },
  },
  'capacitor-electrolytic-radial': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'capacitor',
      pinMap: { pos: 'pos', neg: 'neg' },
      parameters: { capacitance: 'capacitance', esr: 'esr' },
      fixed: { polarized: true },
      ratings: { maxVoltage: 'ratedVoltage' },
    },
    schematic: {
      symbolId: 'capacitor_polarized',
      pinMap: { '1': 'pos', '2': 'neg' },
    },
    pcb: {
      footprintId: 'cp_radial_d6.3_p2.5',
      match: 'exact',
    },
  },
  'capacitor-tantalum-radial': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'capacitor',
      pinMap: { pos: 'pos', neg: 'neg' },
      parameters: { capacitance: 'capacitance' },
      fixed: { polarized: true },
      ratings: { maxVoltage: 'ratedVoltage' },
    },
    schematic: {
      symbolId: 'capacitor_polarized',
      pinMap: { '1': 'pos', '2': 'neg' },
    },
    pcb: {
      footprintId: 'cp_radial_d6.3_p2.5',
      match: 'compatible',
      note: { tr: 'Gövde çapı 5,5 mm; ayak izi 6,3 mm gövde için çizilmiştir, bacak aralığı (2,5 mm) aynıdır.' },
    },
  },
  'capacitor-film-box': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'capacitor',
      pinMap: { pos: '1', neg: '2' },
      parameters: { capacitance: 'capacitance' },
      ratings: { maxVoltage: 'ratedVoltage' },
    },
    schematic: {
      symbolId: 'capacitor',
      pinMap: { '1': '1', '2': '2' },
    },
    pcb: {
      footprintId: 'c_disc_p5.08',
      match: 'compatible',
      note: { tr: 'Bacak aralığı 5,00 mm; ayak izi 5,08 mm ızgarasındadır, gövde ana hattı farklıdır.' },
    },
  },
  'capacitor-variable-trimmer': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'capacitor',
      pinMap: { pos: '1', neg: '2' },
      parameters: { capacitance: 'capacitance' },
      ratings: { maxVoltage: 'ratedVoltage' },
    },
    schematic: {
      symbolId: 'capacitor',
      pinMap: { '1': '1', '2': '2' },
    },
    pcb: {
      footprintId: 'c_disc_p5.08',
      match: 'compatible',
      note: { tr: 'Bacak aralığı 5,00 mm; ayak izi 5,08 mm ızgarasındadır.' },
    },
  },
  'inductor-axial': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'inductor',
      pinMap: { a: '1', b: '2' },
      parameters: { inductance: 'inductance', dcResistance: 'seriesResistance' },
      ratings: { maxCurrent: 'ratedCurrent' },
    },
    schematic: {
      symbolId: 'inductor',
      pinMap: { '1': '1', '2': '2' },
    },
  },
  'inductor-radial': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'inductor',
      pinMap: { a: '1', b: '2' },
      parameters: { inductance: 'inductance', dcResistance: 'seriesResistance' },
      ratings: { maxCurrent: 'ratedCurrent' },
    },
    schematic: {
      symbolId: 'inductor',
      pinMap: { '1': '1', '2': '2' },
    },
    pcb: {
      footprintId: 'radial_p5.08',
      match: 'compatible',
      note: { tr: 'Bacak aralığı 5,00 mm; ayak izi 5,08 mm ızgarasındadır.' },
    },
  },
  'inductor-smd-power': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'inductor',
      pinMap: { a: '1', b: '2' },
      parameters: { inductance: 'inductance', dcResistance: 'seriesResistance' },
      ratings: { maxCurrent: 'ratedCurrent' },
    },
    schematic: {
      symbolId: 'inductor',
      pinMap: { '1': '1', '2': '2' },
    },
  },
  'choke-common-mode': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'common-mode-choke',
      pinMap: { l1in: 'p1', l1out: 'p2', l2in: 'p4', l2out: 'p3' },
      parameters: { inductance: 'inductance', coupling: 'coupling', dcResistance: 'resistance' },
      ratings: { maxCurrent: 'ratedCurrent' },
      note: { tr: 'İki sargı bağlaşık endüktans olarak çözülür; çekirdek doyması ve frekansa bağlı kayıp modellenmez.' },
    },
  },
  'diode-rectifier-1n4007': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'diode-rectifier',
      pinMap: { anode: 'anode', cathode: 'cathode' },
      fixed: { preset: '1n4007' },
      ratings: { maxCurrent: 'maxForwardCurrent', maxReverseVoltage: 'peakReverseVoltage' },
    },
    schematic: {
      symbolId: 'diode',
      pinMap: { A: 'anode', K: 'cathode' },
    },
    pcb: {
      footprintId: 'd_do41_p10.16',
      match: 'exact',
    },
  },
  'diode-signal-1n4148': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'diode-small-signal',
      pinMap: { anode: 'anode', cathode: 'cathode' },
      fixed: { preset: '1n4148' },
      ratings: { maxCurrent: 'maxForwardCurrent', maxReverseVoltage: 'peakReverseVoltage' },
    },
    schematic: {
      symbolId: 'diode_1n4148',
      pinMap: { A: 'anode', K: 'cathode' },
    },
    pcb: {
      footprintId: 'd_do35_p7.62',
      match: 'exact',
    },
  },
  'diode-schottky-1n5819': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'diode-schottky',
      pinMap: { anode: 'anode', cathode: 'cathode' },
      fixed: { preset: '1n5819' },
      ratings: { maxCurrent: 'maxForwardCurrent', maxReverseVoltage: 'peakReverseVoltage' },
    },
    schematic: {
      symbolId: 'diode_schottky',
      pinMap: { A: 'anode', K: 'cathode' },
    },
    pcb: {
      footprintId: 'd_do41_p10.16',
      match: 'exact',
    },
  },
  'diode-zener-1n4733a': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'diode-zener',
      pinMap: { anode: 'anode', cathode: 'cathode' },
      parameters: { zenerVoltage: 'zenerVoltage', testCurrent: 'testCurrent' },
      ratings: { maxPower: 'powerRating' },
    },
    schematic: {
      symbolId: 'diode_zener',
      pinMap: { A: 'anode', K: 'cathode' },
    },
    pcb: {
      footprintId: 'd_do41_p10.16',
      match: 'exact',
    },
  },
  'diode-tvs-p6ke6v8a': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'diode-zener',
      pinMap: { anode: 'anode', cathode: 'cathode' },
      parameters: { breakdownVoltage: 'zenerVoltage' },
      note: { tr: 'Tek yönlü TVS, kırılma gerilimli zener diyot olarak basitleştirilir; darbe gücü ve kenetleme dinamiği modellenmez.' },
    },
    schematic: {
      symbolId: 'diode_zener',
      pinMap: { A: 'anode', K: 'cathode' },
      note: { tr: 'TVS için ayrı sembol yok; zener sembolü kullanılır.' },
    },
  },
  'photodiode-bpw34': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'photodiode',
      pinMap: { anode: 'anode', cathode: 'cathode' },
      // Kütüphane değeri 1 klx için kısa devre akımıdır (70 µA); model lüks başına amper ister.
      fixed: { sensitivity: 70e-9 },
      environment: { illuminance: 'illuminanceLux' },
      ratings: { maxVoltage: 'reverseVoltage' },
      note: { tr: 'Işık akımı aydınlıkla doğrusaldır; spektral duyarlılık ve tepki süresi modellenmez.' },
    },
    schematic: {
      symbolId: 'photodiode',
      pinMap: { A: 'anode', K: 'cathode' },
    },
    pcb: {
      footprintId: 'c_disc_p5.08',
      match: 'compatible',
      note: { tr: 'Bacak aralığı 5,08 mm; desen kutup işareti taşımaz, katot (ped 1) serigrafiyle belirtilmelidir.' },
    },
  },
  'bridge-rectifier-db107': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'bridge-rectifier',
      pinMap: { ac1: 'ac1', ac2: 'ac2', pos: 'pos', neg: 'neg' },
      parameters: { forwardVoltage: 'forwardVoltage' },
      ratings: { maxCurrent: 'maxForwardCurrent', maxVoltage: 'peakReverseVoltage' },
      note: { tr: 'Dört özdeş diyot; ileri gerilim 1 A içindir. Ters kırılma modellenmez.' },
    },
    schematic: {
      symbolId: 'bridge_rectifier',
      pinMap: { AC1: 'ac1', AC2: 'ac2', POS: 'pos', NEG: 'neg' },
    },
  },
  'led-5mm': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'led',
      pinMap: { anode: 'anode', cathode: 'cathode' },
      parameters: { forwardVoltage: 'forwardVoltage', color: 'color' },
      transforms: { color: 'led-color' },
      ratings: { maxCurrent: 'maxForwardCurrent', maxReverseVoltage: 'reverseVoltage' },
    },
    schematic: {
      symbolId: 'led',
      pinMap: { A: 'anode', K: 'cathode' },
    },
    pcb: {
      footprintId: 'led_5mm',
      match: 'exact',
    },
  },
  'led-rgb-5mm': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'rgb-led',
      pinMap: { red: 'red', common: 'common', green: 'green', blue: 'blue' },
      parameters: { forwardVoltageRed: 'redForwardVoltage', forwardVoltageGreen: 'greenForwardVoltage', forwardVoltageBlue: 'blueForwardVoltage' },
      fixed: { commonType: 'cathode' },
      ratings: { maxCurrent: 'maxForwardCurrent' },
    },
    schematic: {
      symbolId: 'led_rgb',
      pinMap: { R: 'red', G: 'green', B: 'blue', K: 'common' },
    },
    pcb: {
      footprintId: 'pinheader_1x04',
      match: 'compatible',
      note: { tr: 'Dört bacak 2,54 mm aralıklı tek sıradadır; delikler 1,0 mm’dir (LED bacağı 0,5 mm).' },
    },
  },
  'transistor-npn-2n3904': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'bjt-npn',
      pinMap: { collector: 'c', base: 'b', emitter: 'e' },
      parameters: { beta: 'bf' },
      fixed: { preset: '2n3904' },
      ratings: { maxCurrent: 'icMax', maxVoltage: 'vceo', maxPower: 'powerRating' },
    },
    schematic: {
      symbolId: '2n3904',
      pinMap: { B: 'b', C: 'c', E: 'e' },
    },
    pcb: {
      footprintId: 'to92_wide_p2.54',
      match: 'exact',
    },
  },
  'transistor-pnp-2n3906': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'bjt-pnp',
      pinMap: { collector: 'c', base: 'b', emitter: 'e' },
      parameters: { beta: 'bf' },
      fixed: { preset: '2n3906' },
      ratings: { maxCurrent: 'icMax', maxVoltage: 'vceo', maxPower: 'powerRating' },
    },
    schematic: {
      symbolId: '2n3906',
      pinMap: { B: 'b', C: 'c', E: 'e' },
    },
    pcb: {
      footprintId: 'to92_wide_p2.54',
      match: 'exact',
    },
  },
  'mosfet-n-irlz44n': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'mosfet-n',
      pinMap: { drain: 'd', gate: 'g', source: 's' },
      parameters: { thresholdVoltage: 'vto' },
      fixed: { preset: 'irlz44n' },
      ratings: { maxCurrent: 'idMax', maxVoltage: 'vdss' },
    },
    schematic: {
      symbolId: 'irlz44n',
      pinMap: { G: 'g', D: 'd', S: 's' },
    },
    pcb: {
      footprintId: 'to220_vertical',
      match: 'exact',
    },
  },
  'mosfet-p-irf9540n': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'mosfet-p',
      pinMap: { drain: 'd', gate: 'g', source: 's' },
      parameters: { thresholdVoltage: 'vto' },
      fixed: { preset: 'irf9540n' },
      transforms: { thresholdVoltage: 'magnitude' },
      ratings: { maxCurrent: 'idMax', maxVoltage: 'vdss' },
    },
    schematic: {
      symbolId: 'irf9540n',
      pinMap: { G: 'g', D: 'd', S: 's' },
    },
    pcb: {
      footprintId: 'to220_vertical',
      match: 'exact',
    },
  },
  'jfet-n-2n5457': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'jfet-n',
      pinMap: { d: 'd', g: 'g', s: 's' },
      parameters: { idss: 'idss', pinchOffVoltage: 'pinchOffVoltage' },
      ratings: { maxVoltage: 'vds' },
    },
    schematic: {
      symbolId: 'jfet_n',
      pinMap: { G: 'g', D: 'd', S: 's' },
    },
    pcb: {
      footprintId: 'to92_wide_p2.54',
      match: 'exact',
    },
  },
  'scr-bt151': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'scr',
      pinMap: { anode: 'a', cathode: 'k', gate: 'g' },
      parameters: { gateTriggerCurrent: 'gateTriggerCurrent', holdingCurrent: 'holdingCurrent' },
      ratings: { maxVoltage: 'vdrm', maxCurrent: 'itRms' },
      note: { tr: 'Kilitlenen anahtar modeli; dv/dt ile tetikleme ve kırılma gerilimi modellenmez.' },
    },
    schematic: {
      symbolId: 'scr',
      pinMap: { A: 'a', K: 'k', G: 'g' },
    },
    pcb: {
      footprintId: 'to220_vertical',
      match: 'exact',
    },
  },
  'triac-bt136': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'triac',
      pinMap: { mt2: 'mt2', mt1: 'mt1', gate: 'g' },
      parameters: { gateTriggerCurrent: 'gateTriggerCurrent', holdingCurrent: 'holdingCurrent' },
      ratings: { maxVoltage: 'vdrm', maxCurrent: 'itRms' },
      note: { tr: 'İki yönlü kilitlenen anahtar modeli; tetikleme çeyreklerine göre duyarlılık farkı modellenmez.' },
    },
    schematic: {
      symbolId: 'triac',
      pinMap: { MT1: 'mt1', MT2: 'mt2', G: 'g' },
    },
    pcb: {
      footprintId: 'to220_vertical',
      match: 'exact',
    },
  },
  'optocoupler-pc817': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'optocoupler',
      pinMap: { anode: 'p1', cathode: 'p2', emitter: 'p3', collector: 'p4' },
      parameters: { ctr: 'ctr', forwardVoltage: 'forwardVoltage' },
      ratings: { maxCurrent: 'ifMax', maxVoltage: 'vceo' },
      note: { tr: 'Sabit akım aktarım oranı; CTR\'nin akıma ve sıcaklığa bağlılığı ile anahtarlama süreleri modellenmez.' },
    },
    schematic: {
      symbolId: 'pc817',
      pinMap: { A: 'p1', K: 'p2', C: 'p4', E: 'p3' },
    },
    pcb: {
      footprintId: 'dip4',
      match: 'exact',
    },
  },
  'ic-ne555-dip8': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'ne555',
      pinMap: { gnd: 'p1', trig: 'p2', out: 'p3', reset: 'p4', ctrl: 'p5', thr: 'p6', dis: 'p7', vcc: 'p8' },
    },
    schematic: {
      symbolId: 'ne555',
      pinMap: { TRIG: 'p2', THR: 'p6', RESET: 'p4', CTRL: 'p5', OUT: 'p3', DIS: 'p7', VCC: 'p8', GND: 'p1' },
    },
    pcb: {
      footprintId: 'dip8',
      match: 'exact',
    },
  },
  'ic-lm358-dip8': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'lm358',
      pinMap: { out1: 'p1', 'in1-': 'p2', 'in1+': 'p3', out2: 'p7', 'in2-': 'p6', 'in2+': 'p5', 'v+': 'p8', 'v-': 'p4' },
    },
    schematic: {
      symbolId: 'lm358',
      pinMap: { INA_P: 'p3', INA_N: 'p2', OUTA: 'p1', INB_P: 'p5', INB_N: 'p6', OUTB: 'p7', VCC: 'p8', VEE: 'p4' },
    },
    pcb: {
      footprintId: 'dip8',
      match: 'exact',
    },
  },
  'ic-lm324-dip14': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'lm324',
      pinMap: { out1: 'p1', 'in1-': 'p2', 'in1+': 'p3', out2: 'p7', 'in2-': 'p6', 'in2+': 'p5', out3: 'p8', 'in3-': 'p9', 'in3+': 'p10', out4: 'p14', 'in4-': 'p13', 'in4+': 'p12', 'v+': 'p4', 'v-': 'p11' },
    },
    schematic: {
      symbolId: 'lm324',
      pinMap: { IN1_P: 'p3', IN1_N: 'p2', OUT1: 'p1', IN2_P: 'p5', IN2_N: 'p6', OUT2: 'p7', IN3_P: 'p10', IN3_N: 'p9', OUT3: 'p8', IN4_P: 'p12', IN4_N: 'p13', OUT4: 'p14', VCC: 'p4', VEE: 'p11' },
    },
    pcb: {
      footprintId: 'dip14',
      match: 'exact',
    },
  },
  'ic-lm393-dip8': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'lm393',
      pinMap: { out1: 'p1', 'in1-': 'p2', 'in1+': 'p3', out2: 'p7', 'in2-': 'p6', 'in2+': 'p5', 'v+': 'p8', 'v-': 'p4' },
    },
    schematic: {
      symbolId: 'lm393',
      pinMap: { INA_P: 'p3', INA_N: 'p2', OUTA: 'p1', INB_P: 'p5', INB_N: 'p6', OUTB: 'p7', VCC: 'p8', VEE: 'p4' },
    },
    pcb: {
      footprintId: 'dip8',
      match: 'exact',
    },
  },
  'ic-lm741-dip8': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'lm741',
      pinMap: { out1: 'p6', 'in1-': 'p2', 'in1+': 'p3', 'v+': 'p7', 'v-': 'p4', offset1: 'p1', offset2: 'p5', nc: 'p8' },
    },
    schematic: {
      symbolId: 'lm741',
      pinMap: { IN_P: 'p3', IN_N: 'p2', OUT: 'p6', VCC: 'p7', VEE: 'p4', NULL1: 'p1', NULL2: 'p5' },
    },
    pcb: {
      footprintId: 'dip8',
      match: 'exact',
    },
  },
  'ic-74hc00-dip14': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: '74hc00',
      pinMap: { '1A': 'p1', '1B': 'p2', '1Y': 'p3', '2A': 'p4', '2B': 'p5', '2Y': 'p6', '3A': 'p9', '3B': 'p10', '3Y': 'p8', '4A': 'p12', '4B': 'p13', '4Y': 'p11', VCC: 'p14', GND: 'p7' },
    },
    schematic: {
      symbolId: '74hc00',
      pinMap: { '1A': 'p1', '1B': 'p2', '1Y': 'p3', '2A': 'p4', '2B': 'p5', '2Y': 'p6', '3A': 'p9', '3B': 'p10', '3Y': 'p8', '4A': 'p12', '4B': 'p13', '4Y': 'p11', VCC: 'p14', GND: 'p7' },
    },
    pcb: {
      footprintId: 'dip14',
      match: 'exact',
    },
  },
  'ic-74hc04-dip14': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: '74hc04',
      pinMap: { '1A': 'p1', '1Y': 'p2', '2A': 'p3', '2Y': 'p4', '3A': 'p5', '3Y': 'p6', '4A': 'p9', '4Y': 'p8', '5A': 'p11', '5Y': 'p10', '6A': 'p13', '6Y': 'p12', VCC: 'p14', GND: 'p7' },
    },
    schematic: {
      symbolId: '74hc04',
      pinMap: { '1A': 'p1', '1Y': 'p2', '2A': 'p3', '2Y': 'p4', '3A': 'p5', '3Y': 'p6', '4A': 'p9', '4Y': 'p8', '5A': 'p11', '5Y': 'p10', '6A': 'p13', '6Y': 'p12', VCC: 'p14', GND: 'p7' },
    },
    pcb: {
      footprintId: 'dip14',
      match: 'exact',
    },
  },
  'ic-74hc08-dip14': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: '74hc08',
      pinMap: { '1A': 'p1', '1B': 'p2', '1Y': 'p3', '2A': 'p4', '2B': 'p5', '2Y': 'p6', '3A': 'p9', '3B': 'p10', '3Y': 'p8', '4A': 'p12', '4B': 'p13', '4Y': 'p11', VCC: 'p14', GND: 'p7' },
    },
    schematic: {
      symbolId: '74hc08',
      pinMap: { '1A': 'p1', '1B': 'p2', '1Y': 'p3', '2A': 'p4', '2B': 'p5', '2Y': 'p6', '3A': 'p9', '3B': 'p10', '3Y': 'p8', '4A': 'p12', '4B': 'p13', '4Y': 'p11', VCC: 'p14', GND: 'p7' },
    },
    pcb: {
      footprintId: 'dip14',
      match: 'exact',
    },
  },
  'ic-74hc32-dip14': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: '74hc32',
      pinMap: { '1A': 'p1', '1B': 'p2', '1Y': 'p3', '2A': 'p4', '2B': 'p5', '2Y': 'p6', '3A': 'p9', '3B': 'p10', '3Y': 'p8', '4A': 'p12', '4B': 'p13', '4Y': 'p11', VCC: 'p14', GND: 'p7' },
    },
    schematic: {
      symbolId: '74hc32',
      pinMap: { '1A': 'p1', '1B': 'p2', '1Y': 'p3', '2A': 'p4', '2B': 'p5', '2Y': 'p6', '3A': 'p9', '3B': 'p10', '3Y': 'p8', '4A': 'p12', '4B': 'p13', '4Y': 'p11', VCC: 'p14', GND: 'p7' },
    },
    pcb: {
      footprintId: 'dip14',
      match: 'exact',
    },
  },
  'ic-74hc86-dip14': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: '74hc86',
      pinMap: { '1A': 'p1', '1B': 'p2', '1Y': 'p3', '2A': 'p4', '2B': 'p5', '2Y': 'p6', '3A': 'p9', '3B': 'p10', '3Y': 'p8', '4A': 'p12', '4B': 'p13', '4Y': 'p11', VCC: 'p14', GND: 'p7' },
    },
    schematic: {
      symbolId: '74hc86',
      pinMap: { '1A': 'p1', '1B': 'p2', '1Y': 'p3', '2A': 'p4', '2B': 'p5', '2Y': 'p6', '3A': 'p9', '3B': 'p10', '3Y': 'p8', '4A': 'p12', '4B': 'p13', '4Y': 'p11', VCC: 'p14', GND: 'p7' },
    },
    pcb: {
      footprintId: 'dip14',
      match: 'exact',
    },
  },
  'ic-74hc74-dip14': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: '74hc74',
      pinMap: { '1CLR': 'p1', '1D': 'p2', '1CLK': 'p3', '1PRE': 'p4', '1Q': 'p5', '1Qn': 'p6', '2Qn': 'p8', '2Q': 'p9', '2PRE': 'p10', '2CLK': 'p11', '2D': 'p12', '2CLR': 'p13', VCC: 'p14', GND: 'p7' },
    },
    schematic: {
      symbolId: '74hc74',
      pinMap: { '1D': 'p2', '1CLK': 'p3', '1PRE': 'p4', '1CLR': 'p1', '1Q': 'p5', '1QN': 'p6', '2D': 'p12', '2CLK': 'p11', '2PRE': 'p10', '2CLR': 'p13', '2Q': 'p9', '2QN': 'p8', VCC: 'p14', GND: 'p7' },
    },
    pcb: {
      footprintId: 'dip14',
      match: 'exact',
    },
  },
  'ic-74hc595-dip16': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: '74hc595',
      pinMap: { QB: 'p1', QC: 'p2', QD: 'p3', QE: 'p4', QF: 'p5', QG: 'p6', QH: 'p7', QHs: 'p9', SRCLR: 'p10', SRCLK: 'p11', RCLK: 'p12', OE: 'p13', SER: 'p14', QA: 'p15', VCC: 'p16', GND: 'p8' },
    },
    schematic: {
      symbolId: '74hc595',
      pinMap: { SER: 'p14', SRCLK: 'p11', RCLK: 'p12', SRCLR: 'p10', OE: 'p13', QA: 'p15', QB: 'p1', QC: 'p2', QD: 'p3', QE: 'p4', QF: 'p5', QG: 'p6', QH: 'p7', QHS: 'p9', VCC: 'p16', GND: 'p8' },
    },
    pcb: {
      footprintId: 'dip16',
      match: 'exact',
    },
  },
  'ic-cd4017-dip16': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'cd4017',
      pinMap: { Q5: 'p1', Q1: 'p2', Q0: 'p3', Q2: 'p4', Q6: 'p5', Q7: 'p6', Q3: 'p7', Q8: 'p9', Q4: 'p10', Q9: 'p11', CO: 'p12', INH: 'p13', CLK: 'p14', RST: 'p15', VDD: 'p16', VSS: 'p8' },
    },
    schematic: {
      symbolId: 'cd4017',
      pinMap: { CLK: 'p14', INH: 'p13', RST: 'p15', Q0: 'p3', Q1: 'p2', Q2: 'p4', Q3: 'p7', Q4: 'p10', Q5: 'p1', Q6: 'p5', Q7: 'p6', Q8: 'p9', Q9: 'p11', CO: 'p12', VDD: 'p16', VSS: 'p8' },
    },
    pcb: {
      footprintId: 'dip16',
      match: 'exact',
    },
  },
  'ic-lm386-dip8': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'lm386',
      pinMap: { gain1: 'p1', 'in-': 'p2', 'in+': 'p3', gnd: 'p4', out: 'p5', vs: 'p6', bypass: 'p7', gain8: 'p8' },
    },
    schematic: {
      symbolId: 'lm386',
      pinMap: { IN_P: 'p3', IN_N: 'p2', GAIN1: 'p1', GAIN8: 'p8', BYPASS: 'p7', OUT: 'p5', VS: 'p6', GND: 'p4' },
    },
    pcb: {
      footprintId: 'dip8',
      match: 'exact',
    },
  },
  'ic-uln2003a-dip16': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'uln2003a',
      pinMap: { in1: 'p1', in2: 'p2', in3: 'p3', in4: 'p4', in5: 'p5', in6: 'p6', in7: 'p7', gnd: 'p8', com: 'p9', out1: 'p16', out2: 'p15', out3: 'p14', out4: 'p13', out5: 'p12', out6: 'p11', out7: 'p10' },
    },
    schematic: {
      symbolId: 'uln2003a',
      pinMap: { IN1: 'p1', IN2: 'p2', IN3: 'p3', IN4: 'p4', IN5: 'p5', IN6: 'p6', IN7: 'p7', OUT1: 'p16', OUT2: 'p15', OUT3: 'p14', OUT4: 'p13', OUT5: 'p12', OUT6: 'p11', OUT7: 'p10', COM: 'p9', GND: 'p8' },
    },
    pcb: {
      footprintId: 'dip16',
      match: 'exact',
    },
  },
  'board-arduino-uno-r3': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'arduino-uno',
      pinMap: { D0: 'd0', D1: 'd1', D2: 'd2', D3: 'd3', D4: 'd4', D5: 'd5', D6: 'd6', D7: 'd7', D8: 'd8', D9: 'd9', D10: 'd10', D11: 'd11', D12: 'd12', D13: 'd13', A0: 'a0', A1: 'a1', A2: 'a2', A3: 'a3', A4: 'a4', A5: 'a5', '5V': '5v', '3V3': '3v3', GND: 'gnd', GND2: 'gnd', GND3: 'gnd', VIN: 'vin', RESET: 'reset', AREF: 'aref', IOREF: 'ioref' },
      parameters: { usbPowered: 'usbPowered', clockFrequency: 'clockFrequency', resetPressed: 'resetPressed' },
    },
    schematic: {
      symbolId: 'arduino_uno',
      pinMap: { IOREF: 'ioref', RESET: 'reset', '3V3': '3v3', '5V': '5v', GND: 'gnd', VIN: 'vin', A0: 'a0', A1: 'a1', A2: 'a2', A3: 'a3', A4: 'a4', A5: 'a5', AREF: 'aref', D0: 'd0', D1: 'd1', D2: 'd2', D3: 'd3', D4: 'd4', D5: 'd5', D6: 'd6', D7: 'd7', D8: 'd8', D9: 'd9', D10: 'd10', D11: 'd11', D12: 'd12', D13: 'd13' },
    },
    pcb: {
      footprintId: 'arduino_uno_shield',
      match: 'exact',
    },
  },
  'board-arduino-nano': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'arduino-nano',
      pinMap: { D0: 'd0', D1: 'd1', D2: 'd2', D3: 'd3', D4: 'd4', D5: 'd5', D6: 'd6', D7: 'd7', D8: 'd8', D9: 'd9', D10: 'd10', D11: 'd11', D12: 'd12', D13: 'd13', A0: 'a0', A1: 'a1', A2: 'a2', A3: 'a3', A4: 'a4', A5: 'a5', '5V': '5v', '3V3': '3v3', GND: 'gnd', GND2: 'gnd', GND3: 'gnd', VIN: 'vin', RESET: 'reset', AREF: 'aref' },
      unconnectedModelPins: ['IOREF'],
      parameters: { usbPowered: 'usbPowered', clockFrequency: 'clockFrequency', resetPressed: 'resetPressed' },
    },
    schematic: {
      symbolId: 'arduino_nano',
      pinMap: { D13: 'd13', '3V3': '3v3', AREF: 'aref', A0: 'a0', A1: 'a1', A2: 'a2', A3: 'a3', A4: 'a4', A5: 'a5', A6: 'a6', A7: 'a7', '5V': '5v', RST: 'reset', GND: 'gnd', VIN: 'vin', D12: 'd12', D11: 'd11', D10: 'd10', D9: 'd9', D8: 'd8', D7: 'd7', D6: 'd6', D5: 'd5', D4: 'd4', D3: 'd3', D2: 'd2', D0: 'd0', D1: 'd1' },
    },
    pcb: {
      footprintId: 'arduino_nano_socket',
      match: 'exact',
    },
  },
  'board-arduino-mega-2560': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'arduino-mega-2560',
      pinMap: samePins('d0..53 a0..15 vin 5v 3v3 gnd reset aref ioref'),
      parameters: { usbPowered: 'usbPowered', resetPressed: 'resetPressed' },
      note: SKETCH_NOTE,
    },
  },
  'board-arduino-leonardo': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'arduino-leonardo',
      pinMap: samePins('d0..13 a0..5 miso sck mosi vin 5v 3v3 gnd reset aref ioref'),
      parameters: { usbPowered: 'usbPowered', resetPressed: 'resetPressed' },
      note: SKETCH_NOTE,
    },
  },
  'board-arduino-micro': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'arduino-micro',
      pinMap: samePins('d0..13 a0..5 miso sck mosi ss vin 5v 3v3 gnd reset aref'),
      parameters: { usbPowered: 'usbPowered', resetPressed: 'resetPressed' },
      note: SKETCH_NOTE,
    },
  },
  'board-esp32-devkitc': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'esp32',
      pinMap: samePins('3v3 5v gnd en gpio0..19 gpio21..23 gpio25..27 gpio32..36 gpio39'),
      unconnectedModelPins: ['vin'],
      parameters: { usbPowered: 'usbPowered', enPressed: 'resetPressed', bootPressed: 'buttonPressed' },
      note: SKETCH_NOTE,
    },
    schematic: {
      symbolId: 'esp32_devkitc',
      pinMap: { '3V3': '3v3', EN: 'en', VP: 'gpio36', VN: 'gpio39', IO34: 'gpio34', IO35: 'gpio35', IO32: 'gpio32', IO33: 'gpio33', IO25: 'gpio25', IO26: 'gpio26', IO27: 'gpio27', IO14: 'gpio14', IO12: 'gpio12', GND: 'gnd', IO13: 'gpio13', SD2: 'gpio9', SD3: 'gpio10', CMD: 'gpio11', '5V': '5v', IO23: 'gpio23', IO22: 'gpio22', TX: 'gpio1', RX: 'gpio3', IO21: 'gpio21', IO19: 'gpio19', IO18: 'gpio18', IO5: 'gpio5', IO17: 'gpio17', IO16: 'gpio16', IO4: 'gpio4', IO0: 'gpio0', IO2: 'gpio2', IO15: 'gpio15', SD1: 'gpio8', SD0: 'gpio7', CLK: 'gpio6' },
    },
    pcb: {
      footprintId: 'esp32_devkitc_socket',
      match: 'exact',
    },
  },
  'board-esp8266-nodemcu': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'esp8266',
      pinMap: samePins('3v3 vin gnd en rst a0 d0..8 rx tx sd0 sd1 cmd clk', { s2: 'sd2', s3: 'sd3', rsv: 'rsv1' }),
      unconnectedModelPins: ['5v'],
      parameters: { usbPowered: 'usbPowered', rstPressed: 'resetPressed', flashPressed: 'buttonPressed' },
      note: SKETCH_NOTE,
    },
  },
  'board-stm32-nucleo-f401re': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'stm32-nucleo-f401re',
      pinMap: samePins('3v3 5v vin gnd agnd ioref vdd e5v u5v vbat avdd boot0 nrst pa0..15 pb0..10 pb12..15 pc0..15 pd2 ph0 ph1'),
      parameters: { usbPowered: 'usbPowered', resetPressed: 'resetPressed', userPressed: 'buttonPressed' },
      note: SKETCH_NOTE,
    },
  },
  'board-raspberry-pi-pico': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'raspberry-pi-pico',
      pinMap: samePins('3v3 3v3_en vsys vbus gnd agnd adc_vref run gp0..22 gp26..28'),
      unconnectedModelPins: ['swclk', 'swdio'],
      parameters: { usbPowered: 'usbPowered' },
      note: SKETCH_NOTE,
    },
  },
  'board-raspberry-pi-pico-w': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'raspberry-pi-pico-w',
      pinMap: samePins('3v3 3v3_en vsys vbus gnd agnd adc_vref run gp0..22 gp26..28'),
      parameters: { usbPowered: 'usbPowered' },
      note: SKETCH_NOTE,
    },
  },
  'photoresistor-gl5528': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'photoresistor',
      pinMap: { a: '1', b: '2' },
      parameters: { resistanceAt10Lux: 'resistanceAt10Lux', gamma: 'gamma', darkResistance: 'darkResistance' },
      environment: { illuminance: 'illuminanceLux' },
      ratings: { maxPower: 'powerRating', maxVoltage: 'maxVoltage' },
    },
    schematic: {
      symbolId: 'ldr',
      pinMap: { '1': '1', '2': '2' },
    },
    pcb: {
      footprintId: 'c_disc_p2.54',
      match: 'compatible',
      note: { tr: 'Bacaklar 2,54 mm aralığa bükülerek takılır.' },
    },
  },
  'thermistor-ntc-10k': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'thermistor',
      pinMap: { a: '1', b: '2' },
      parameters: { resistanceAt25C: 'resistance25', beta: 'beta' },
      environment: { temperature: 'temperatureC' },
      ratings: { maxPower: 'powerRating' },
    },
    schematic: {
      symbolId: 'thermistor_ntc',
      pinMap: { '1': '1', '2': '2' },
    },
    pcb: {
      footprintId: 'c_disc_p2.54',
      match: 'compatible',
      note: { tr: 'Bacak aralığı 2,54 mm; disk kondansatör deseniyle aynı delik düzeni.' },
    },
  },
  'thermistor-ptc': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'thermistor-ptc',
      pinMap: { a: '1', b: '2' },
      parameters: { resistanceAt25C: 'resistance25', switchingTemperature: 'switchingTemperature' },
      environment: { temperature: 'temperatureC' },
      ratings: { maxVoltage: 'maxVoltage' },
      note: { tr: 'İki bölgeli model: geçiş sıcaklığının altında sabit direnç, üstünde üstel artış. Kendi kendine ısınma modellenmez.' },
    },
    schematic: {
      symbolId: 'thermistor_ptc',
      pinMap: { '1': '1', '2': '2' },
    },
    pcb: {
      footprintId: 'c_disc_p5.08',
      match: 'compatible',
      note: { tr: 'Bacak aralığı 5,08 mm; disk kondansatör deseniyle aynı delik düzeni.' },
    },
  },
  'sensor-tmp36': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'tmp36',
      pinMap: { vs: 'vs', out: 'vout', gnd: 'gnd' },
      parameters: { scaleFactor: 'scale', offsetVoltage: 'offset' },
      environment: { temperature: 'temperatureC' },
    },
    schematic: {
      symbolId: 'lm35',
      pinMap: { VOUT: 'vout', VS: 'vs', GND: 'gnd' },
      note: { tr: 'TMP36 için ayrı sembol yok; aynı bacak dizilimli LM35 sembolü kullanılır.' },
    },
    pcb: {
      footprintId: 'to92_wide_p2.54',
      match: 'exact',
    },
  },
  'sensor-lm35': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'lm35',
      pinMap: { vs: 'vs', out: 'vout', gnd: 'gnd' },
      parameters: { scaleFactor: 'scale' },
      environment: { temperature: 'temperatureC' },
    },
    schematic: {
      symbolId: 'lm35',
      pinMap: { VOUT: 'vout', VS: 'vs', GND: 'gnd' },
    },
    pcb: {
      footprintId: 'to92_wide_p2.54',
      match: 'exact',
    },
  },
  'sensor-dht11': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'dht11',
      pinMap: { vdd: 'vdd', data: 'data', nc: 'nc', gnd: 'gnd' },
      parameters: { humidity: 'humidity', samplingPeriod: 'samplingPeriod' },
      environment: { temperature: 'temperatureC' },
      note: { tr: 'Tek telli yanıt bit bit üretilir; DATA hattına çekme direnci (ör. 10 kΩ) bağlanmalıdır.' },
    },
    schematic: {
      symbolId: 'dht11',
      pinMap: { DATA: 'data', VDD: 'vdd', GND: 'gnd' },
    },
    pcb: {
      footprintId: 'pinheader_1x04',
      match: 'compatible',
      note: { tr: '2,54 mm aralıklı 4 bacak; gövde ana hattı ayak izinde yoktur.' },
    },
  },
  'sensor-dht22': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'dht22',
      pinMap: { vdd: 'vdd', data: 'data', nc: 'nc', gnd: 'gnd' },
      parameters: { humidity: 'humidity', samplingPeriod: 'samplingPeriod' },
      environment: { temperature: 'temperatureC' },
      note: { tr: 'Tek telli yanıt bit bit üretilir; DATA hattına çekme direnci (ör. 10 kΩ) bağlanmalıdır.' },
    },
    schematic: {
      symbolId: 'dht11',
      pinMap: { DATA: 'data', VDD: 'vdd', GND: 'gnd' },
      note: { tr: 'DHT22 için ayrı sembol yok; aynı bacak dizilimli DHT11 sembolü kullanılır.' },
    },
    pcb: {
      footprintId: 'pinheader_1x04',
      match: 'compatible',
      note: { tr: '2,54 mm aralıklı 4 bacak; gövde ana hattı ayak izinde yoktur.' },
    },
  },
  'sensor-ds18b20': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'ds18b20',
      pinMap: { vdd: 'vdd', dq: 'dq', gnd: 'gnd' },
      parameters: { resolution: 'resolution' },
      environment: { temperature: 'temperatureC' },
      note: { tr: '1-Wire iletişimi gerçek zamanlamasıyla yürür; DQ hattına 4,7 kΩ çekme direnci bağlanmalıdır.' },
    },
    schematic: {
      symbolId: 'ds18b20',
      pinMap: { DQ: 'dq', VDD: 'vdd', GND: 'gnd' },
    },
    pcb: {
      footprintId: 'to92_wide_p2.54',
      match: 'exact',
    },
  },
  'sensor-hc-sr04': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'ultrasonic-hc-sr04',
      pinMap: { vcc: 'vcc', trig: 'trig', echo: 'echo', gnd: 'gnd' },
      parameters: { triggerPulse: 'triggerPulse', soundSpeed: 'soundSpeed' },
      environment: { distance: 'distanceM' },
      note: { tr: 'Yankı darbesi 2·d/c sürer; mesafe bileşenin "Mesafe" değeridir. Ses yayılımı modellenmez.' },
    },
    schematic: {
      symbolId: 'hc_sr04',
      pinMap: { TRIG: 'trig', ECHO: 'echo', VCC: 'vcc', GND: 'gnd' },
    },
    pcb: {
      footprintId: 'pinheader_1x04',
      match: 'exact',
    },
  },
  'sensor-pir-hc-sr501': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'pir-sensor',
      pinMap: { vcc: 'vcc', gnd: 'gnd', out: 'out' },
      parameters: { motionDetected: 'motionDetected', outputHighVoltage: 'outputHighVoltage' },
      note: { tr: 'Çıkış "hareket algılandı" durumunu izler; tutma süresi ve algılama alanı modellenmez.' },
    },
    schematic: {
      symbolId: 'pir_hc_sr501',
      pinMap: { OUT: 'out', VCC: 'vcc', GND: 'gnd' },
    },
    pcb: {
      footprintId: 'pinheader_1x03',
      match: 'exact',
    },
  },
  'sensor-bmp280-breakout': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'bmp280',
      pinMap: { vdd: 'vcc', gnd: 'gnd', scl: 'scl', sda: 'sda', csb: 'csb', sdo: 'sdo' },
      parameters: { pressure: 'pressure', i2cAddress: 'i2cAddress' },
      environment: { temperature: 'temperatureC' },
      fixed: { busPullUp: 10000 },
      note: { tr: 'I²C arabirimi modellenir; SDO bağlıysa adresi o bacak belirler. SDA ve SCL çekme dirençleri (10 kΩ) karttadır.' },
    },
    pcb: {
      footprintId: 'pinheader_1x06',
      match: 'exact',
      note: { tr: 'Kartın 1×6 pin başlığının deseni; modül karta bu başlıkla oturur.' },
    },
  },
  'sensor-mpu6050-breakout': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'mpu6050',
      pinMap: { vcc: 'vcc', gnd: 'gnd', scl: 'scl', sda: 'sda', xda: 'xda', xcl: 'xcl', ad0: 'ad0', int: 'int' },
      parameters: {
        i2cAddress: 'i2cAddress',
        accelerationX: 'accelerationX', accelerationY: 'accelerationY', accelerationZ: 'accelerationZ',
        rotationX: 'rotationX', rotationY: 'rotationY', rotationZ: 'rotationZ',
      },
      environment: { temperature: 'temperatureC' },
      fixed: { busPullUp: 4700 },
      note: { tr: 'Ölçüm aralıklarını devredeki program seçer (kayıt 0x1B ve 0x1C). Hareket işlemcisi (DMP) modellenmez.' },
    },
    schematic: {
      symbolId: 'mpu6050_gy521',
      pinMap: { SCL: 'scl', SDA: 'sda', XDA: 'xda', XCL: 'xcl', AD0: 'ad0', INT: 'int', VCC: 'vcc', GND: 'gnd' },
    },
    pcb: {
      footprintId: 'pinheader_1x08',
      match: 'exact',
    },
  },
  'sensor-ir-receiver-tsop38238': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'ir-receiver',
      pinMap: { vs: 'vs', gnd: 'gnd', out: 'out' },
      parameters: { irSignalPresent: 'irSignalPresent' },
      note: { tr: 'Çıkış etkin alçaktır; taşıyıcı süzgeci ve kod çözme zamanlaması modellenmez.' },
    },
    pcb: {
      footprintId: 'to92_wide_p2.54',
      match: 'compatible',
      note: { tr: 'Üç bacak 2,54 mm aralıklı tek sıradadır; TO-92 deseniyle aynı delik düzeni.' },
    },
  },
  'sensor-hall-a3144': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'hall-sensor',
      pinMap: { vcc: 'vcc', gnd: 'gnd', out: 'out' },
      parameters: { operatePoint: 'operatePoint', releasePoint: 'releasePoint' },
      environment: { magneticField: 'magneticFieldT' },
      note: { tr: 'Açık kollektör çıkış: dışarıdan çekme direnci gerekir. Manyetik alan bileşenin değeridir.' },
    },
    pcb: {
      footprintId: 'to92_wide_p2.54',
      match: 'compatible',
      note: { tr: 'UA kılıfının 1,27 mm aralıklı bacakları 2,54 mm’ye açılarak takılır.' },
    },
  },
  'sensor-soil-moisture-capacitive': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'soil-moisture-sensor',
      pinMap: { vcc: 'vcc', gnd: 'gnd', aout: 'aout' },
      parameters: { soilMoisture: 'soilMoisture', outputVoltageDry: 'outputVoltageDry', outputVoltageWet: 'outputVoltageWet' },
      note: { tr: 'Çıkış gerilimi nemle doğrusal değişir; gerçek sensörün eğrisi doğrusal değildir.' },
    },
  },
  'display-7segment-056': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'seven-segment',
      pinMap: { a: 'p7', b: 'p6', c: 'p4', d: 'p2', e: 'p1', f: 'p9', g: 'p10', dp: 'p5', com: 'p3', com2: 'p8' },
      parameters: { forwardVoltage: 'forwardVoltage' },
      fixed: { commonType: 'cathode' },
      ratings: { maxCurrent: 'maxSegmentCurrent' },
    },
    schematic: {
      symbolId: 'seven_segment_cc',
      pinMap: { A: 'p7', B: 'p6', C: 'p4', D: 'p2', E: 'p1', F: 'p9', G: 'p10', DP: 'p5', CC1: 'p3', CC2: 'p8' },
    },
    pcb: {
      footprintId: 'seven_segment_0.56',
      match: 'exact',
    },
  },
  'display-lcd-1602': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'lcd-1602',
      pinMap: { vss: 'vss', vdd: 'vdd', v0: 'v0', rs: 'rs', rw: 'rw', e: 'e', d0: 'd0', d1: 'd1', d2: 'd2', d3: 'd3', d4: 'd4', d5: 'd5', d6: 'd6', d7: 'd7', a: 'a', k: 'k' },
      parameters: { backlightCurrent: 'backlightCurrent' },
      note: { tr: 'HD44780 yazma arayüzü (4 ve 8 bit) modellenir; okuma (meşgul bayrağı) yoktur, R/W toprağa bağlanmalıdır.' },
    },
    schematic: {
      symbolId: 'lcd1602',
      pinMap: { RS: 'rs', RW: 'rw', E: 'e', D0: 'd0', D1: 'd1', D2: 'd2', D3: 'd3', D4: 'd4', D5: 'd5', D6: 'd6', D7: 'd7', VO: 'v0', LED_A: 'a', LED_K: 'k', VDD: 'vdd', VSS: 'vss' },
    },
    pcb: {
      footprintId: 'pinheader_1x16',
      match: 'exact',
    },
  },
  'display-oled-ssd1306': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'oled-ssd1306',
      pinMap: { gnd: 'gnd', vcc: 'vcc', scl: 'scl', sda: 'sda' },
      parameters: { supplyVoltage: 'nominalSupply', i2cAddress: 'i2cAddress' },
      note: {
        tr: 'SSD1306 komut kümesi ve görüntü belleği modellenir: ekrandaki her nokta, kodun gönderdiği baytlardan gelir. Donanımın kaydırma (scroll) komutları kabul edilir ama görüntüyü oynatmaz.',
      },
    },
    schematic: {
      symbolId: 'oled_ssd1306_i2c',
      pinMap: { SCL: 'scl', SDA: 'sda', VCC: 'vcc', GND: 'gnd' },
    },
    pcb: {
      footprintId: 'pinheader_1x04',
      match: 'exact',
    },
  },
  'motor-dc-130': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'dc-motor',
      pinMap: { pos: 'pos', neg: 'neg' },
      parameters: { windingResistance: 'resistance', loadTorque: 'loadTorque' },
      // Mabuchi FA-130RA-2270 veri sayfasının 1,5 V'taki üç çalışma noktasından (boşta 9100 dev/dk – 0,20 A;
      // en yüksek verim 6990 dev/dk – 0,66 A – 0,59 mN·m; kilitli rotor 2,55 mN·m – 2,20 A):
      //   R   = 1,5 V / 2,20 A                      = 0,68 Ω   (parçanın sargı direnci parametresi)
      //   k_t = 2,55 mN·m / (2,20 A − 0,20 A)       = 1,275 mN·m/A
      //   T_s = k_t · 0,20 A                        = 0,255 mN·m  (sabit sürtünme: boşta akımı)
      //   k_e = (1,5 V − 0,20 A · R) / 952,95 rad/s = 1,4313 mV·s/rad
      // Üç nokta doğrusal modelle tutarlıdır (6990 dev/dk'da tork 0,591 mN·m, akım 0,664 A çıkar).
      // Rotor ataleti veri sayfasında yoktur: yaklaşık 6 g'lık, 6 mm yarıçaplı dolu silindir kabulüyle 1·10⁻⁷ kg·m² (tahmin).
      fixed: { torqueConstant: 1.275e-3, backEmfConstant: 1.4313e-3, frictionTorque: 2.55e-4, viscousFriction: 0, inertia: 1e-7 },
      ratings: { maxVoltage: 'ratedVoltageMax' },
      note: {
        tr: 'Motor sabitleri Mabuchi FA-130RA-2270 veri sayfasındaki çalışma noktalarından türetilmiştir (1,5 V: boşta 9100 dev/dk ve 0,20 A, kilitli rotorda 2,55 mN·m ve 2,20 A). Rotor ataleti ve sargı endüktansı veri sayfasında verilmez; kalkış süresi yaklaşıktır. "Mil yükü" parametresi mile uygulanan sabit frenleme torkudur.',
      },
    },
    schematic: {
      symbolId: 'dc_motor',
      pinMap: { '1': 'pos', '2': 'neg' },
    },
  },
  'motor-servo-sg90': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'servo-motor',
      pinMap: { vcc: 'vcc', gnd: 'gnd', signal: 'signal' },
      parameters: { angle: 'angle', pulseMin: 'pulseMin', pulseMax: 'pulseMax' },
      note: { tr: 'Kol açısı işaret darbesinin genişliğinden hesaplanır (0,5 ms → −90°, 2,4 ms → +90°); yük torku modellenmez.' },
    },
    schematic: {
      symbolId: 'servo',
      pinMap: { SIG: 'signal', VCC: 'vcc', GND: 'gnd' },
    },
    pcb: {
      footprintId: 'pinheader_1x03',
      match: 'compatible',
      note: { tr: 'Servo kablo fişi için 1x3 erkek başlık.' },
    },
  },
  'motor-stepper-28byj48': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'stepper-motor',
      // Fazlar elektriksel sırayla: mavi, pembe, sarı, turuncu; kırmızı ortak uçtur.
      pinMap: { common: 'red', a: 'blue', b: 'pink', c: 'yellow', d: 'orange' },
      parameters: { coilResistance: 'coilResistance', stepsPerRevolution: 'halfStepsPerRevolution' },
      note: { tr: 'Mil açısı faz akımlarının dizisinden hesaplanır (yarım adım = 360° / 4096); yük torku modellenmez.' },
    },
    schematic: {
      symbolId: 'stepper_28byj48',
      pinMap: { A: 'blue', B: 'pink', C: 'yellow', D: 'orange', COM: 'red' },
    },
    pcb: {
      footprintId: 'pinheader_1x05',
      match: 'exact',
      mounting: 'off-board',
      note: { tr: 'Motorun 5 pinli fişinin takıldığı başlık; motor kartın üzerinde durmaz.' },
    },
  },
  'buzzer-piezo-passive': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'buzzer-passive',
      pinMap: { pos: '1', neg: '2' },
      parameters: { capacitance: 'capacitance' },
      ratings: { maxVoltage: 'maxVoltage' },
      note: { tr: 'Ses frekansı uçlardaki işaretten ölçülür; mekanik rezonans ve ses düzeyi modellenmez.' },
    },
    schematic: {
      symbolId: 'buzzer',
      pinMap: { '1': '1', '2': '2' },
    },
    pcb: {
      footprintId: 'c_disc_p5.08',
      match: 'compatible',
      note: { tr: 'Bacak aralığı 5,00 mm; ayak izi 5,08 mm ızgarasındadır. Gövde (Ø12,6 mm) desenin dışına taşar.' },
    },
  },
  'buzzer-active': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'buzzer',
      pinMap: { pos: 'pos', neg: 'neg' },
      parameters: { toneFrequency: 'frequency', supplyCurrent: 'ratedCurrent' },
      ratings: { maxVoltage: 'ratedVoltageMax' },
    },
    schematic: {
      symbolId: 'buzzer',
      pinMap: { '1': 'pos', '2': 'neg' },
    },
    pcb: {
      footprintId: 'buzzer_12mm_p7.6',
      match: 'exact',
    },
  },
  'button-tactile-6mm': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'push-button-4pin',
      pinMap: { a1: 'p1', a2: 'p2', b1: 'p3', b2: 'p4' },
      parameters: { pressed: 'pressed', contactResistance: 'onResistance' },
      ratings: { maxCurrent: 'maxCurrent', maxVoltage: 'maxVoltage' },
    },
    schematic: {
      symbolId: 'push_button',
      pinMap: { '1': 'p1', '2': 'p3' },
      note: { tr: 'Sembol iki uçludur; p2 ve p4 bacakları gövde içinde p1 ve p3 ile aynı düğümdür.' },
    },
    pcb: {
      footprintId: 'tact_6x6',
      match: 'compatible',
      note: { tr: '3B model breadboard için 7,62 x 5,08 mm bacak aralığıyla çizilmiştir; ayak izi veri sayfasındaki 6,5 x 4,5 mm kalıbı kullanır.' },
    },
  },
  'switch-toggle-spdt': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'switch-spdt',
      pinMap: { common: 'p2', a: 'p1', b: 'p3' },
      parameters: { position: 'position' },
      transforms: { position: 'spdt-position' },
      ratings: { maxCurrent: 'maxCurrent', maxVoltage: 'maxVoltage' },
    },
    schematic: {
      symbolId: 'switch_spdt',
      pinMap: { '2': 'p2', '1': 'p1', '3': 'p3' },
    },
  },
  'switch-slide-spdt': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'switch-spdt',
      pinMap: { common: 'p2', a: 'p1', b: 'p3' },
      parameters: { position: 'position' },
      transforms: { position: 'spdt-position' },
      ratings: { maxCurrent: 'maxCurrent', maxVoltage: 'maxVoltage' },
    },
    schematic: {
      symbolId: 'switch_spdt',
      pinMap: { '2': 'p2', '1': 'p1', '3': 'p3' },
    },
    pcb: {
      footprintId: 'pinheader_1x03',
      match: 'compatible',
      note: { tr: 'Üç bacak 2,54 mm aralıklı tek sıradadır; gövdeyi tutan ayrı bir tırnak deliği yoktur.' },
    },
  },
  'switch-dip-4': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'dip-switch-4',
      // Her anahtar karşılıklı iki bacağı birleştirir: 1–8, 2–7, 3–6, 4–5.
      pinMap: { a1: 'p1', b1: 'p8', a2: 'p2', b2: 'p7', a3: 'p3', b3: 'p6', a4: 'p4', b4: 'p5' },
      parameters: { switch1: 'switch1', switch2: 'switch2', switch3: 'switch3', switch4: 'switch4' },
      ratings: { maxCurrent: 'maxCurrent', maxVoltage: 'maxVoltage' },
    },
    schematic: {
      symbolId: 'dip_switch_4',
      pinMap: { '1': 'p1', '2': 'p2', '3': 'p3', '4': 'p4', '5': 'p5', '6': 'p6', '7': 'p7', '8': 'p8' },
    },
    pcb: {
      footprintId: 'dip8',
      match: 'exact',
    },
  },
  'encoder-rotary-ec11': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'rotary-encoder',
      pinMap: { a: 'a', b: 'b', c: 'c', s1: 's1', s2: 's2' },
      parameters: { angle: 'angle', pressed: 'pressed', pulsesPerRevolution: 'pulsesPerRevolution' },
      ratings: { maxCurrent: 'maxCurrent' },
      note: { tr: 'A ve B kontakları mil açısına göre açılıp kapanan ideal anahtarlardır; kontak sıçraması modellenmez.' },
    },
    schematic: {
      symbolId: 'rotary_encoder',
      pinMap: { A: 'a', B: 'b', C: 'c', S1: 's1', S2: 's2' },
    },
  },
  'switch-reed': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'switch-spst',
      pinMap: { a: '1', b: '2' },
      parameters: { magnetPresent: 'closed', contactResistance: 'onResistance' },
      ratings: { maxCurrent: 'maxCurrent', maxVoltage: 'maxVoltage', maxPower: 'maxPower' },
    },
    schematic: {
      symbolId: 'switch_spst',
      pinMap: { '1': '1', '2': '2' },
    },
  },
  'relay-spdt-5v': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'relay',
      pinMap: { coil1: 'coil1', coil2: 'coil2', com: 'com', no: 'no', nc: 'nc' },
      parameters: { coilResistance: 'coilResistance', pickupVoltage: 'pickupVoltage', dropoutVoltage: 'dropoutVoltage' },
    },
    schematic: {
      symbolId: 'relay_spdt',
      pinMap: { COIL1: 'coil1', COIL2: 'coil2', COM: 'com', NC: 'nc', NO: 'no' },
    },
  },
  'switch-rocker-spst': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'switch-spst',
      pinMap: { a: 'p1', b: 'p2' },
      parameters: { closed: 'closed' },
      ratings: { maxCurrent: 'maxCurrent', maxVoltage: 'maxVoltage' },
    },
    schematic: {
      symbolId: 'switch_spst',
      pinMap: { '1': 'p1', '2': 'p2' },
    },
  },
  'battery-aa': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'battery',
      pinMap: { pos: 'pos', neg: 'neg' },
      parameters: { voltage: 'voltage', internalResistance: 'internalResistance' },
    },
    schematic: {
      symbolId: 'battery',
      pinMap: { POS: 'pos', NEG: 'neg' },
    },
  },
  'battery-9v': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'battery',
      pinMap: { pos: 'pos', neg: 'neg' },
      parameters: { voltage: 'voltage', internalResistance: 'internalResistance' },
    },
    schematic: {
      symbolId: 'battery',
      pinMap: { POS: 'pos', NEG: 'neg' },
    },
  },
  'battery-coin-cr2032': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'battery',
      pinMap: { pos: 'pos', neg: 'neg' },
      parameters: { voltage: 'voltage', internalResistance: 'internalResistance' },
    },
    schematic: {
      symbolId: 'battery',
      pinMap: { POS: 'pos', NEG: 'neg' },
    },
  },
  'battery-holder-2aa': {
    role: 'part',
    simulation: {
      kind: 'connectivity',
    },
  },
  'instrument-multimeter': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'multimeter',
      pinMap: { v: 'v', com: 'com', a: 'a' },
      parameters: { mode: 'mode', inputResistance: 'inputResistance', shuntResistance: 'shuntResistance', maxCurrent: 'maxCurrent' },
      note: { tr: 'Alet devrenin parçasıdır: 10 MΩ giriş direnci ve 0,1 Ω akım şöntü devreyi yükler. Otomatik kademe varsayılır.' },
    },
    schematic: {
      symbolId: 'multimeter',
      pinMap: { V: 'v', COM: 'com', A: 'a' },
      note: { tr: 'Ölçü aleti şemada devrenin parçası olarak gösterilir; karta aktarılmaz.' },
    },
  },
  'instrument-oscilloscope': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'oscilloscope',
      pinMap: { ch1: 'ch1', ch2: 'ch2', gnd: 'gnd' },
      parameters: { timeDiv: 'timeDiv', voltsDiv1: 'voltsDiv1', voltsDiv2: 'voltsDiv2', triggerLevel: 'triggerLevel', running: 'running', inputResistance: 'inputResistance' },
      transforms: { timeDiv: 'number', voltsDiv1: 'number', voltsDiv2: 'number' },
      note: { tr: 'Kanal girişleri toprağa göre 1 MΩ\'dur; iki kanalın toprağı ortaktır. İz yalnızca zaman analizinde ve canlı simülasyonda oluşur.' },
    },
    schematic: {
      symbolId: 'oscilloscope',
      pinMap: { CH1: 'ch1', CH2: 'ch2', GND: 'gnd' },
      note: { tr: 'Ölçü aleti şemada devrenin parçası olarak gösterilir; karta aktarılmaz.' },
    },
  },
  'instrument-function-generator': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'bench-function-generator',
      pinMap: { out: 'out', gnd: 'gnd' },
      parameters: { waveform: 'waveform', dial: 'dial', range: 'range', amplitude: 'amplitude', offset: 'offset', outputEnabled: 'outputEnabled', outputResistance: 'outputResistance' },
      transforms: { range: 'number' },
      note: { tr: 'İdeal dalga biçimi kaynağı ve 50 Ω çıkış direnci; frekans = kadran × kademe.' },
    },
    schematic: {
      symbolId: 'ac_source',
      pinMap: { POS: 'out', NEG: 'gnd' },
      note: { tr: 'Şemada AC gerilim kaynağı simgesiyle gösterilir; karta aktarılmaz.' },
    },
  },
  'power-supply-lab': {
    role: 'part',
    simulation: {
      kind: 'model',
      modelId: 'lab-power-supply',
      pinMap: { pos: 'pos', neg: 'neg' },
      parameters: { voltage: 'voltage', currentLimit: 'currentLimit', outputEnabled: 'enabled' },
      note: { tr: 'Koruma topraklaması (gnd) ucu simülasyon modelinde yoktur.' },
    },
    schematic: {
      symbolId: 'dc_source',
      pinMap: { POS: 'pos', NEG: 'neg' },
    },
  },
  'breadboard-full-830': {
    role: 'prototyping',
    simulation: {
      kind: 'connectivity',
    },
  },
  'breadboard-half-400': {
    role: 'prototyping',
    simulation: {
      kind: 'connectivity',
    },
  },
  'breadboard-mini-170': {
    role: 'prototyping',
    simulation: {
      kind: 'connectivity',
    },
  },
  'jumper-wire-mm': {
    role: 'prototyping',
    simulation: {
      kind: 'connectivity',
    },
  },
  'jumper-wire-ff': {
    role: 'prototyping',
    simulation: {
      kind: 'connectivity',
    },
  },
  'jumper-wire-mf': {
    role: 'prototyping',
    simulation: {
      kind: 'connectivity',
    },
  },
  'pin-header-1x40': {
    role: 'prototyping',
    simulation: {
      kind: 'connectivity',
    },
  },
};
