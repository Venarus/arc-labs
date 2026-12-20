/**
 * Built-in footprint library.
 *
 * Every pad pattern is ORIGINAL geometry generated from the dimensions below.
 * A footprint is marked "verified" only when its pad positions, pad sizes and
 * hole sizes were compared in this build with the cited manufacturer or
 * standard document. Two check methods were used on 2026-12-02:
 *   PDF      – the values were read from the manufacturer PDF (its text or,
 *              where the dimensions are part of a drawing, the rendered page)
 *   RESEARCH – the values were reported by a web research summary that cites
 *              the listed documents (the PDF itself was not opened)
 * Checked on 2026-12-05:
 *   - the two round LED patterns and the 0.56" seven-segment display against the drawings and the
 *     "Recommended PCB Layout" of the Kingbright data sheets (PDF);
 *   - the Arduino Nano and ESP32-DevKitC sockets against the dimension drawings of Arduino and
 *     Espressif (PDF);
 *   - the Arduino Uno shield headers against the positions in the board file of the Uno R3 itself
 *     (CAD – the values were read from the manufacturer's own layout file).
 * Checked on 2026-12-12:
 *   - the SIP-9 resistor network against the dimensions in the text of the Bourns 4600X data sheet
 *     (PDF; the data sheet has no land pattern, hole and pad follow from the lead cross-section).
 * "unverified" footprints are usable for experiments but MUST be checked against
 * the real part before a board is ordered.
 */
import {
  chipFootprint,
  defineFootprint,
  dipFootprint,
  fabRect,
  moduleSocketFootprint,
  npthPad,
  silkCircle,
  silkLine,
  silkRect,
  singleRowFootprint,
  smdPad,
  soicFootprint,
  thtPad,
  twoPinThroughHole,
} from './builders';
import type { FootprintDefinition, FootprintPad, FootprintSource, FootprintVerification } from './types';

function verified(method: 'PDF' | 'RESEARCH' | 'CAD', note: string, ...sources: FootprintSource[]): FootprintVerification {
  return { status: 'verified', sources, note: `${method}: ${note}` };
}

function unverified(note: string, ...sources: FootprintSource[]): FootprintVerification {
  return { status: 'unverified', sources, note };
}

const SRC = {
  vishayChip: {
    title: 'Vishay D/CRCW e3 thick film chip resistors (doc. 20035): dimensions and "Recommended solder pad dimensions", reflow',
    url: 'https://www.vishay.com/docs/20035/dcrcwe3.pdf',
  },
  diodesSot23: {
    title: 'Diodes Incorporated SOT23 package information (rev. 2017-01-30): outline and "Suggested pad layout"',
    url: 'https://www.diodes.com/assets/Package-Files/SOT23.pdf',
  },
  diodesSot223: {
    title: 'Diodes Incorporated SOT223 package information (rev. 2017-03-06): outline and "Suggested pad layout"',
    url: 'https://www.diodes.com/assets/Package-Files/SOT223.pdf',
  },
  tiSoic8: {
    title: 'Texas Instruments LM358 datasheet (SLOS068): D0008A drawing 4214825/C, outline and land pattern example',
    url: 'https://www.ti.com/lit/ds/symlink/lm358.pdf',
  },
  tiSoic14: {
    title: 'Texas Instruments SN74HC04 datasheet (SCLS078): D0014A drawing 4220718/A, outline and land pattern example',
    url: 'https://www.ti.com/lit/ds/symlink/sn74hc04.pdf',
  },
  tiDipLayout: {
    title: 'Texas Instruments LM358 datasheet (SLOS068): JG0008A drawing 4230036/A, land pattern example (7.62 mm rows, 2.54 mm pitch, 1.0 mm hole, 1.6 mm pad)',
    url: 'https://www.ti.com/lit/ds/symlink/lm358.pdf',
  },
  jedecDip: {
    title: 'JEDEC MS-001 PDIP lead dimensions as shown in Microchip package outline drawing C04-00005',
    url: 'https://ww1.microchip.com/downloads/aemDocuments/documents/package-outline-drawings/c04-00005b.pdf',
  },
  onsemiTo92: {
    title: 'onsemi TO-92 (TO-226) case 29-11 mechanical case outline, straight and bent lead versions',
    url: 'https://www.onsemi.com/download/package-drawing/pdf/29-11.pdf',
  },
  diodesTo220: {
    title: 'Diodes Incorporated TO220AB mechanical data',
    url: 'https://www.diodes.com/assets/Package-Files/TO220AB.pdf',
  },
  microchipTo220: {
    title: 'Microchip 3-lead TO-220 (AB) package outline C04-00034',
    url: 'https://ww1.microchip.com/downloads/en/DeviceDoc/3L_TO-220_AB_C04-00034c.pdf',
  },
  yageoAxial: {
    title: 'Yageo CFR / MFR leaded resistor datasheet (CFR-25 / MFR-25 body and lead dimensions)',
    url: 'https://yageogroup.com/content/datasheet/asset/file/yageo-cfr_datasheet',
  },
  vishay1n4148: { title: 'Vishay 1N4148 datasheet (DO-35 outline)', url: 'https://www.vishay.com/docs/81857/1n4148.pdf' },
  do204: { title: 'JEDEC DO-204 outline family (DO-204AH = DO-35, DO-204AL = DO-41)', url: 'https://en.wikipedia.org/wiki/DO-204' },
  vishayK: { title: 'Vishay K series radial leaded multilayer ceramic capacitors', url: 'https://www.vishay.com/docs/45171/kseries.pdf' },
  murataRde: {
    title: 'Murata RDE series radial leaded capacitors',
    url: 'https://media.digikey.com/pdf/Data%20Sheets/Murata%20PDFs/RDE%20Series.pdf',
  },
  panasonicFr: {
    title: 'Panasonic aluminium electrolytic capacitors, FR series (lead spacing F and lead diameter d per case size)',
    url: 'https://media.digikey.com/pdf/Data%20Sheets/Panasonic%20Electronic%20Components/EEU-FR_Series.pdf',
  },
  vishayHc49: { title: 'Vishay XT49S low profile holder type crystal units', url: 'https://www.vishay.com/docs/35014/xt49s.pdf' },
  kingbrightT134: {
    title: 'Kingbright WP7113ID T-1 3/4 (5 mm) solid state lamp, spec. DSAF0012 rev. V.14A: package dimensions and "Recommended PCB Layout"',
    url: 'https://www.kingbrightusa.com/images/catalog/SPEC/wp7113id.pdf',
  },
  kingbrightT1: {
    title: 'Kingbright WP710A10ID T-1 (3 mm) solid state lamp, spec. DSAL0505 rev. V.12A: package dimensions and "Recommended PCB Layout"',
    url: 'https://www.kingbrightusa.com/images/catalog/SPEC/WP710A10ID.pdf',
  },
  omronB3f: {
    title: 'OMRON B3F tactile switch datasheet: "PCB processing dimensions (top view)"',
    url: 'https://omronfs.omron.com/en_US/ecb/products/pdf/en-b3f.pdf',
  },
  harwinM20: { title: 'Harwin M20 series 2.54 mm pin headers', url: 'https://www.farnell.com/datasheets/5481.pdf' },
  samtecTsw: { title: 'Samtec TSW series through-hole .025" square post header', url: 'https://suddendocs.samtec.com/catalog_english/tsw_th.pdf' },
  phoenixMkds: {
    title: 'Phoenix Contact MKDS 1,5/2-5,08 (1715721) PCB terminal block data sheet',
    url: 'https://www.phoenixcontact.com/en-us/products/printed-circuit-board-terminal-mkds-15-2-508-1715721',
  },
  arduinoUno: { title: 'Arduino UNO R3 documentation (board outline, mounting holes)', url: 'https://docs.arduino.cc/hardware/uno-rev3' },
  arduinoUnoCad: {
    title: 'Arduino UNO R3 CAD files, Eagle board UNO-TH_Rev3e.brd: positions of the headers POWER, AD, IOL, IOH, their signals and the mounting holes',
    url: 'https://docs.arduino.cc/static/6bb7a3ca51ebee82a252f60c0b418787/A000066-cad-files.zip',
  },
  arduinoNano: {
    title: 'Arduino Nano data sheet A000005: "Mechanical dimensions of Arduino Nano" (drawing of 2020/11/19) and pinout diagram',
    url: 'https://docs.arduino.cc/resources/datasheets/A000005-datasheet.pdf',
  },
  espressif: {
    title: 'Espressif ESP32-DevKitC V4 user guide (header J2/J3 pin order)',
    url: 'https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32/esp32-devkitc/user_guide.html',
  },
  espressifDimensions: {
    title: 'Espressif ESP32-DevKitC V4 dimensions (drawing with the pin labels of both rows)',
    url: 'https://dl.espressif.com/dl/schematics/esp32_devkitc_v4_dimensions.pdf',
  },
  bournsSip: {
    title: 'Bourns 4600X series thick film conformal SIPs data sheet (rev. 10/1/20): "Product Dimensions"',
    url: 'https://www.bourns.com/docs/product-datasheets/4600x.pdf',
  },
  kingbrightSc56: {
    title: 'Kingbright SC56-11EWA 14.22 mm (0.56 inch) single digit display, spec. DSAP6671 rev. V.1A: package dimensions, internal circuit and "Recommended PCB Layout"',
    url: 'https://www.kingbrightusa.com/images/catalog/SPEC/SC56-11EWA.pdf',
  },
};

const DIP_LEADS = 'Row spacing 7.62 mm and pitch 2.54 mm; leads up to 0.56 x 0.38 mm; 1.0 mm finished hole and 1.6 mm pad as in the TI example layout.';

function dip(pins: number, bodyLength: number, compatible: string[] = []): FootprintDefinition {
  return dipFootprint({
    id: pins === 28 ? 'dip28_narrow' : `dip${pins}`,
    name: { tr: `DIP-${pins} (7.62 mm)`, en: `DIP-${pins} (7.62 mm)` },
    packageName: `DIP-${pins}`,
    pins,
    pitch: 2.54,
    rowSpacing: 7.62,
    drill: 1.0,
    pad: 1.6,
    bodyWidth: 6.35,
    bodyLength,
    bodyHeight: 3.8,
    compatibleComponents: compatible,
    verification: verified('PDF', DIP_LEADS, SRC.tiDipLayout, SRC.jedecDip),
  });
}

function header(pins: number): FootprintDefinition {
  const padded = String(pins).padStart(2, '0');
  return singleRowFootprint({
    id: `pinheader_1x${padded}`,
    name: { tr: `Pin Başlığı 1x${pins} (2.54 mm)`, en: `Pin Header 1x${pins} (2.54 mm)` },
    packageName: `PinHeader-1x${padded}-P2.54`,
    pins,
    pitch: 2.54,
    drill: 1.0,
    pad: 1.7,
    bodyDepth: 2.54,
    bodyHeight: 8.5,
    verification: verified(
      'RESEARCH',
      '0.64 mm square pins on a 2.54 mm pitch; 1.0 mm (Harwin) / 1.02 mm (Samtec) recommended hole.',
      SRC.harwinM20,
      SRC.samtecTsw,
    ),
  });
}

/** Conformal single in-line resistor network: one row of flat leads on a 2.54 mm pitch. */
function resistorNetworkSip(pins: number): FootprintDefinition {
  const base = singleRowFootprint({
    id: `r_array_sip${pins}`,
    name: { tr: `Direnç Ağı SIP-${pins} (2.54 mm)`, en: `Resistor Network SIP-${pins} (2.54 mm)` },
    packageName: `SIP-${pins}-P2.54`,
    pins,
    pitch: 2.54,
    drill: 0.9,
    pad: 1.6,
    bodyDepth: 2.49,
    bodyHeight: 5.08,
    verification: verified(
      'PDF',
      'Pin spacing 2.54 mm; leads 0.50 +/- 0.10 x 0.254 +/- 0.050 mm (largest diagonal 0.67 mm); body 2.49 mm thick, 5.08 mm high and 2.54 mm x pins - 0.05 mm long at most. The data sheet shows no land pattern: the 0.9 mm hole is the largest lead diagonal plus 0.2 mm, the 1.6 mm pad leaves an annular ring of 0.35 mm.',
      SRC.bournsSip,
    ),
  });
  return {
    ...base,
    body: { ...base.body, shape: 'box', width: pins * 2.54 - 0.05 },
    orientation: 'Pins in a row along X; pin 1 - the common pin of a bussed network - at the left (square pad, marked with a bar).',
    keywords: ['direnç ağı', 'sip', 'tht'],
  };
}

function screwTerminal(pins: number): FootprintDefinition {
  const padded = String(pins).padStart(2, '0');
  const base = singleRowFootprint({
    id: `screw_terminal_1x${padded}_p5.08`,
    name: { tr: `Klemens ${pins}'li (5.08 mm)`, en: `Screw Terminal ${pins}-pos (5.08 mm)` },
    packageName: `TerminalBlock-1x${padded}-P5.08`,
    pins,
    pitch: 5.08,
    drill: 1.3,
    pad: 2.6,
    bodyDepth: 9.8,
    bodyHeight: 13.8,
    verification: verified(
      'RESEARCH',
      'Pitch 5.08 mm, 1.3 mm drill hole, body 9.8 mm deep and 13.8 mm high. Body position relative to the pins is approximate (silkscreen only).',
      SRC.phoenixMkds,
    ),
  });
  return { ...base, body: { ...base.body, shape: 'terminal_block' } };
}

function unoShield(): FootprintDefinition {
  // Arduino Uno R3 coordinates in mils from the board's bottom-left corner (+Y up),
  // converted to a centre-origin, +Y down footprint frame.
  const width = 68.58;
  const height = 53.34;
  const at = (xMil: number, yMil: number): [number, number] => [xMil * 0.0254 - width / 2, height / 2 - yMil * 0.0254];
  const pads: FootprintPad[] = [];
  const row = (labels: string[], firstXMil: number, yMil: number, step: number): void => {
    labels.forEach((label, index) => {
      const [x, y] = at(firstXMil + index * step, yMil);
      pads.push(thtPad(label, x, y, 1.0, 1.7));
    });
  };
  // Lower edge: power header (NC pad has no pin) and analog header.
  row(['', 'IOREF', 'RESET', '3V3', '5V', 'GND', 'GND', 'VIN'], 1100, 100, 100);
  row(['A0', 'A1', 'A2', 'A3', 'A4', 'A5'], 2000, 100, 100);
  // Upper edge: SCL/SDA duplicate A5/A4 on the Uno R3 itself.
  row(['A5', 'A4', 'AREF', 'GND', 'D13', 'D12', 'D11', 'D10', 'D9', 'D8'], 740, 2000, 100);
  row(['D7', 'D6', 'D5', 'D4', 'D3', 'D2', 'D1', 'D0'], 1800, 2000, 100);
  for (const [xMil, yMil] of [
    [550, 100],
    [600, 2000],
    [2600, 300],
    [2600, 1400],
  ] as Array<[number, number]>) {
    const [x, y] = at(xMil, yMil);
    pads.push(npthPad(x, y, 3.2));
  }
  return defineFootprint({
    id: 'arduino_uno_shield',
    name: { tr: 'Arduino Uno R3 Shield Başlıkları', en: 'Arduino Uno R3 Shield Headers' },
    packageName: 'Arduino-Uno-R3-Shield',
    compatibleComponents: ['arduino_uno'],
    pads,
    graphics: [silkRect(-width / 2, -height / 2, width / 2, height / 2), fabRect(-width / 2, -height / 2, width / 2, height / 2)],
    body: { shape: 'box', width, length: height, height: 14, standoff: 11 },
    orientation: 'Uno seen from above with the USB connector at the left; digital headers along the top edge.',
    internallyConnectedPads: true,
    verification: verified(
      'CAD',
      'All 32 header positions - four rows on a 2.54 mm grid with 4.064 mm (160 mil) between D7 and D8 -, the signal on each of them and the four 3.2 mm mounting holes agree with the board file of the Uno R3; outline 68.58 x 53.34 mm. The shield carries pin headers: 1.0 mm holes for 0.64 mm square posts.',
      SRC.arduinoUnoCad,
      SRC.arduinoUno,
    ),
    keywords: ['arduino', 'uno', 'shield'],
  });
}

export const BUILTIN_FOOTPRINTS: FootprintDefinition[] = [
  // ------------------------------------------------------- axial through-hole
  twoPinThroughHole({
    id: 'r_axial_p10.16',
    name: { tr: 'Eksenel Direnç 1/4 W (10.16 mm)', en: 'Axial Resistor 1/4 W (10.16 mm)' },
    packageName: 'Axial-DIN0207-P10.16',
    pitch: 10.16,
    drill: 0.8,
    pad: 1.6,
    bodyLength: 6.3,
    bodyWidth: 2.4,
    bodyHeight: 2.4,
    bodyShape: 'cylinder_axial',
    compatibleComponents: ['resistor', 'inductor'],
    verification: verified('RESEARCH', 'Body 6.3 x 2.4 mm, lead 0.55 mm -> 0.8 mm hole; 10.16 mm bend pitch is a layout choice.', SRC.yageoAxial),
    keywords: ['direnç', 'axial'],
  }),
  twoPinThroughHole({
    id: 'd_do35_p7.62',
    name: { tr: 'Diyot DO-35 (7.62 mm)', en: 'Diode DO-35 (7.62 mm)' },
    packageName: 'DO-35-P7.62',
    pitch: 7.62,
    drill: 0.8,
    pad: 1.6,
    bodyLength: 4.0,
    bodyWidth: 1.9,
    bodyHeight: 1.9,
    bodyShape: 'cylinder_axial',
    polarized: true,
    compatibleComponents: ['diode_1n4148', 'diode_zener'],
    verification: verified('RESEARCH', 'DO-35 lead 0.46-0.56 mm -> 0.8 mm hole; body up to 4.57 x 1.91 mm. Pad 1 = cathode.', SRC.vishay1n4148, SRC.do204),
    keywords: ['diyot', 'do-35'],
  }),
  twoPinThroughHole({
    id: 'd_do41_p10.16',
    name: { tr: 'Diyot DO-41 (10.16 mm)', en: 'Diode DO-41 (10.16 mm)' },
    packageName: 'DO-41-P10.16',
    pitch: 10.16,
    drill: 1.2,
    pad: 2.2,
    bodyLength: 5.2,
    bodyWidth: 2.7,
    bodyHeight: 2.7,
    bodyShape: 'cylinder_axial',
    polarized: true,
    compatibleComponents: ['diode', 'diode_schottky'],
    verification: verified('RESEARCH', 'DO-41 lead 0.71-0.864 mm -> 1.2 mm hole; body up to 5.21 x 2.72 mm. Pad 1 = cathode.', SRC.do204),
    keywords: ['diyot', 'do-41'],
  }),
  // ------------------------------------------------------ radial through-hole
  twoPinThroughHole({
    id: 'c_disc_p2.54',
    name: { tr: 'Seramik Kondansatör (2.54 mm)', en: 'Ceramic Capacitor (2.54 mm)' },
    packageName: 'C-Radial-P2.54',
    pitch: 2.54,
    drill: 0.9,
    pad: 1.6,
    bodyLength: 4.2,
    bodyWidth: 2.6,
    bodyHeight: 5,
    bodyShape: 'box',
    compatibleComponents: ['capacitor'],
    verification: verified('RESEARCH', 'Lead spacing 2.5 / 2.54 mm, lead 0.5-0.635 mm -> 0.9 mm hole. Body size varies with value.', SRC.vishayK, SRC.murataRde),
    keywords: ['kondansatör', 'seramik'],
  }),
  twoPinThroughHole({
    id: 'c_disc_p5.08',
    name: { tr: 'Seramik Kondansatör (5.08 mm)', en: 'Ceramic Capacitor (5.08 mm)' },
    packageName: 'C-Radial-P5.08',
    pitch: 5.08,
    drill: 0.9,
    pad: 1.6,
    bodyLength: 7.2,
    bodyWidth: 2.6,
    bodyHeight: 6,
    bodyShape: 'box',
    compatibleComponents: ['capacitor'],
    verification: verified('RESEARCH', 'Lead spacing 5.0 / 5.08 mm, lead 0.5-0.635 mm -> 0.9 mm hole. Body size varies with value.', SRC.vishayK, SRC.murataRde),
    keywords: ['kondansatör', 'seramik'],
  }),
  twoPinThroughHole({
    id: 'radial_p5.08',
    name: { tr: 'Genel Radyal 2 Bacak (5.08 mm)', en: 'Generic Radial 2-Lead (5.08 mm)' },
    packageName: 'Radial-2Pin-P5.08',
    pitch: 5.08,
    drill: 0.9,
    pad: 1.8,
    bodyLength: 6,
    bodyWidth: 5,
    bodyHeight: 6,
    bodyShape: 'box',
    compatibleComponents: ['ldr', 'thermistor_ntc', 'inductor'],
    verification: unverified('Generic two-lead pattern. Lead spacing and lead diameter of the actual part must be checked.'),
    keywords: ['radyal'],
  }),
  ...(
    [
      ['cp_radial_d5_p2', 5, 2.0, 0.8, 1.3, 11],
      ['cp_radial_d6.3_p2.5', 6.3, 2.5, 0.8, 1.6, 11.2],
      ['cp_radial_d8_p3.5', 8, 3.5, 0.9, 1.8, 11.5],
      ['cp_radial_d10_p5', 10, 5.0, 0.9, 2.0, 16],
    ] as Array<[string, number, number, number, number, number]>
  ).map(([id, diameter, pitch, drill, pad, height]) =>
    twoPinThroughHole({
      id,
      name: { tr: `Elektrolitik Kondansatör Ø${diameter} (${pitch} mm)`, en: `Electrolytic Capacitor D${diameter} (${pitch} mm)` },
      packageName: `CP-Radial-D${diameter}-P${pitch}`,
      pitch,
      drill,
      pad,
      bodyLength: diameter,
      bodyWidth: diameter,
      bodyHeight: height,
      bodyShape: 'cylinder_vertical',
      polarized: true,
      compatibleComponents: ['capacitor_polarized'],
      verification: verified(
        'RESEARCH',
        `Case diameter ${diameter} mm: lead spacing ${pitch} mm, lead ${drill === 0.8 ? '0.5' : '0.6'} mm -> ${drill} mm hole. Pad 1 (square) = positive. Can height varies.`,
        SRC.panasonicFr,
      ),
      keywords: ['elektrolitik', 'kondansatör'],
    }),
  ),
  twoPinThroughHole({
    id: 'crystal_hc49',
    name: { tr: 'Kristal HC-49/S (4.88 mm)', en: 'Crystal HC-49/S (4.88 mm)' },
    packageName: 'Crystal-HC49S-P4.88',
    pitch: 4.88,
    drill: 0.8,
    pad: 1.5,
    bodyLength: 11.05,
    bodyWidth: 4.65,
    bodyHeight: 3.5,
    bodyShape: 'box',
    compatibleComponents: ['crystal'],
    verification: verified('RESEARCH', 'Lead spacing 4.88 mm, lead 0.45 mm -> 0.8 mm hole; body 11.05 x 4.65 x 3.5 mm max.', SRC.vishayHc49),
    keywords: ['kristal'],
  }),
  twoPinThroughHole({
    id: 'led_5mm',
    name: { tr: 'LED 5 mm', en: 'LED 5 mm' },
    packageName: 'LED-D5.0-P2.54',
    pitch: 2.54,
    drill: 0.9,
    pad: 1.6,
    bodyLength: 5.9,
    bodyWidth: 5.9,
    bodyHeight: 8.6,
    bodyShape: 'led',
    polarized: true,
    compatibleComponents: ['led', 'photodiode'],
    verification: verified(
      'PDF',
      'Recommended PCB layout: two 0.9 mm holes 2.54 mm apart. Leads 0.5 mm square (+0.25 / -0.1), lens 5.0 mm, flange 5.9 mm, body 8.6 mm high. The cathode is the shorter lead at the flat of the flange. Pad 1 (square) = cathode.',
      SRC.kingbrightT134,
    ),
    keywords: ['led'],
  }),
  twoPinThroughHole({
    id: 'led_3mm',
    name: { tr: 'LED 3 mm', en: 'LED 3 mm' },
    packageName: 'LED-D3.0-P2.54',
    pitch: 2.54,
    drill: 0.9,
    pad: 1.6,
    bodyLength: 3.8,
    bodyWidth: 3.8,
    bodyHeight: 5.4,
    bodyShape: 'led',
    polarized: true,
    compatibleComponents: ['led'],
    verification: verified(
      'PDF',
      'Recommended PCB layout: two 0.9 mm holes 2.54 mm apart. Leads 0.5 mm square (+0.25 / -0.1), lens 2.9 mm, body 5.4 mm high. The flange of this part is 3.2 mm; the outline is drawn 3.8 mm wide for parts with a wider flange. The cathode is the shorter lead. Pad 1 (square) = cathode.',
      SRC.kingbrightT1,
    ),
    keywords: ['led'],
  }),
  twoPinThroughHole({
    id: 'buzzer_12mm_p7.6',
    name: { tr: 'Buzzer Ø12 (7.6 mm)', en: 'Buzzer D12 (7.6 mm)' },
    packageName: 'Buzzer-D12-P7.6',
    pitch: 7.6,
    drill: 1.0,
    pad: 2.0,
    bodyLength: 12,
    bodyWidth: 12,
    bodyHeight: 9.5,
    bodyShape: 'cylinder_vertical',
    polarized: true,
    compatibleComponents: ['buzzer'],
    verification: unverified('Body 12 x 9.5 mm confirmed (RESEARCH); sources give 7.5 or 7.6 mm pin pitch and no pin diameter.'),
    keywords: ['buzzer'],
  }),
  // ------------------------------------------------------------------ chips
  chipFootprint({
    id: 'chip_0603',
    name: { tr: 'Çip 0603 (1608 metrik)', en: 'Chip 0603 (1608 metric)' },
    packageName: '0603',
    gap: 0.75,
    padLength: 0.75,
    padWidth: 1.0,
    bodyLength: 1.55,
    bodyWidth: 0.85,
    bodyHeight: 0.45,
    compatibleComponents: ['resistor', 'capacitor'],
    verification: verified('PDF', 'Reflow pattern G 0.75 / Y 0.75 / X 1.00 / Z 2.25 mm for a 1.55 x 0.85 mm chip resistor. Capacitors of the same size code use the same pattern here; check the capacitor datasheet for tall parts.', SRC.vishayChip),
  }),
  chipFootprint({
    id: 'chip_0805',
    name: { tr: 'Çip 0805 (2012 metrik)', en: 'Chip 0805 (2012 metric)' },
    packageName: '0805',
    gap: 1.0,
    padLength: 0.95,
    padWidth: 1.45,
    bodyLength: 2.0,
    bodyWidth: 1.25,
    bodyHeight: 0.5,
    compatibleComponents: ['resistor', 'capacitor'],
    verification: verified('PDF', 'Reflow pattern G 1.00 / Y 0.95 / X 1.45 / Z 2.90 mm for a 2.0 x 1.25 mm chip resistor.', SRC.vishayChip),
  }),
  chipFootprint({
    id: 'chip_1206',
    name: { tr: 'Çip 1206 (3216 metrik)', en: 'Chip 1206 (3216 metric)' },
    packageName: '1206',
    gap: 1.5,
    padLength: 1.05,
    padWidth: 1.8,
    bodyLength: 3.2,
    bodyWidth: 1.6,
    bodyHeight: 0.55,
    compatibleComponents: ['resistor', 'capacitor'],
    verification: verified('PDF', 'Reflow pattern G 1.50 / Y 1.05 / X 1.80 / Z 3.60 mm for a 3.2 x 1.6 mm chip resistor.', SRC.vishayChip),
  }),
  chipFootprint({
    id: 'led_0805',
    name: { tr: 'LED 0805', en: 'LED 0805' },
    packageName: 'LED-0805',
    gap: 1.0,
    padLength: 0.95,
    padWidth: 1.45,
    bodyLength: 2.0,
    bodyWidth: 1.25,
    bodyHeight: 0.8,
    polarized: true,
    compatibleComponents: ['led'],
    verification: unverified('Uses the verified 0805 chip resistor pattern; LED packages of this size differ between manufacturers. Pad 1 (marked) = cathode.', SRC.vishayChip),
  }),
  // ----------------------------------------------------------- small outline
  defineFootprint({
    id: 'sot23',
    name: { tr: 'SOT-23', en: 'SOT-23' },
    packageName: 'SOT-23',
    compatibleComponents: ['bc847', '2n7002'],
    pads: [smdPad('1', -0.95, 1.0, 0.8, 0.9), smdPad('2', 0.95, 1.0, 0.8, 0.9), smdPad('3', 0, -1.0, 0.8, 0.9)],
    graphics: [silkLine(-1.45, -0.3, -1.45, 0.3), silkLine(1.45, -0.3, 1.45, 0.3), silkLine(-1.45, -0.3, -0.6, -0.3), silkLine(0.6, -0.3, 1.45, -0.3)],
    body: { shape: 'box', width: 2.9, length: 1.3, height: 1.0, standoff: 0.05 },
    orientation: 'Pins 1 and 2 on the lower edge (pin 1 left), pin 3 centred on the upper edge.',
    verification: verified('PDF', 'Suggested pad layout C 2.0 / X 0.8 / Y 0.9 / Y1 2.9 mm, pads on a 0.95 mm half pitch; body 2.9 x 1.3 mm.', SRC.diodesSot23),
    keywords: ['sot-23', 'smd'],
  }),
  defineFootprint({
    id: 'sot223',
    name: { tr: 'SOT-223', en: 'SOT-223' },
    packageName: 'SOT-223',
    compatibleComponents: ['ams1117_3v3'],
    pads: [
      smdPad('1', -2.3, 3.2, 1.2, 1.6),
      smdPad('2', 0, 3.2, 1.2, 1.6),
      smdPad('3', 2.3, 3.2, 1.2, 1.6),
      smdPad('2', 0, -3.2, 3.3, 1.6),
    ],
    graphics: [silkLine(-3.4, -1.9, -3.4, 1.9), silkLine(3.4, -1.9, 3.4, 1.9), silkLine(-3.4, -1.9, -1.9, -1.9), silkLine(1.9, -1.9, 3.4, -1.9)],
    body: { shape: 'box', width: 6.5, length: 3.5, height: 1.6, standoff: 0.05 },
    orientation: 'Pins 1-3 on the lower edge (pin 1 left); the wide tab on the upper edge carries pad number 2.',
    internallyConnectedPads: true,
    verification: verified('PDF', 'Suggested pad layout C 2.30 / C1 6.40 / X 1.20 / X1 3.30 / Y 1.60 / Y2 8.00 mm; body 6.5 x 3.5 mm. The tab is connected to pin 2 inside the package.', SRC.diodesSot223),
    keywords: ['sot-223', 'smd'],
  }),
  soicFootprint({
    id: 'soic8',
    name: { tr: 'SOIC-8 (3.9 mm)', en: 'SOIC-8 (3.9 mm)' },
    packageName: 'SOIC-8',
    pins: 8,
    pitch: 1.27,
    rowSpacing: 5.4,
    padLength: 1.55,
    padWidth: 0.6,
    bodyWidth: 3.9,
    bodyLength: 4.9,
    bodyHeight: 1.75,
    verification: verified('PDF', 'Land pattern 8 x 1.55 x 0.6 mm, 1.27 mm pitch, 5.4 mm row spacing; body 4.9 x 3.9 mm.', SRC.tiSoic8),
  }),
  soicFootprint({
    id: 'soic14',
    name: { tr: 'SOIC-14 (3.9 mm)', en: 'SOIC-14 (3.9 mm)' },
    packageName: 'SOIC-14',
    pins: 14,
    pitch: 1.27,
    rowSpacing: 5.4,
    padLength: 1.55,
    padWidth: 0.6,
    bodyWidth: 3.9,
    bodyLength: 8.65,
    bodyHeight: 1.75,
    verification: verified('PDF', 'Land pattern 14 x 1.55 x 0.6 mm, 1.27 mm pitch, 5.4 mm row spacing; body 8.65 x 3.9 mm.', SRC.tiSoic14),
  }),
  soicFootprint({
    id: 'soic16',
    name: { tr: 'SOIC-16 (3.9 mm)', en: 'SOIC-16 (3.9 mm)' },
    packageName: 'SOIC-16',
    pins: 16,
    pitch: 1.27,
    rowSpacing: 5.4,
    padLength: 1.55,
    padWidth: 0.6,
    bodyWidth: 3.9,
    bodyLength: 9.9,
    bodyHeight: 1.75,
    verification: unverified('Same pad geometry as the verified SOIC-8 / SOIC-14 patterns (JEDEC MS-012 family), but the 16-lead drawing itself was not opened.', SRC.tiSoic8, SRC.tiSoic14),
  }),
  // -------------------------------------------------------------------- DIP
  dip(4, 4.6, ['pc817']),
  dip(8, 9.3),
  dip(14, 19.0),
  dip(16, 19.2),
  dip(28, 34.7, ['atmega328p']),
  // ------------------------------------------------------------ transistors
  defineFootprint({
    id: 'to92_wide_p2.54',
    name: { tr: 'TO-92 (bacaklar 2.54 mm açılmış)', en: 'TO-92 (leads formed to 2.54 mm)' },
    packageName: 'TO-92-P2.54',
    pads: [thtPad('1', -2.54, 0, 1.0, 1.7, 'rect'), thtPad('2', 0, 0, 1.0, 1.7), thtPad('3', 2.54, 0, 1.0, 1.7)],
    graphics: [
      silkLine(-2.3, 1.75, 2.3, 1.75),
      { type: 'arc', layer: 'silk', cx: 0, cy: 0, r: 2.9, startDeg: 217, endDeg: 323, width: 0.15 },
    ],
    body: { shape: 'cylinder_vertical', width: 4.8, length: 4.8, height: 7.5, standoff: 2.5 },
    orientation: 'Flat face towards +Y (bottom of the drawing), pin 1 at the left when looking at the flat face.',
    verification: verified(
      'PDF',
      'Bent-lead version: lead pitch 2.40-2.80 mm (2.54 nominal), lead 0.40-0.54 x 0.39-0.50 mm -> 1.0 mm hole; body diameter 4.45-5.20 mm.',
      SRC.onsemiTo92,
    ),
    keywords: ['to-92', 'transistör'],
  }),
  defineFootprint({
    id: 'to220_vertical',
    name: { tr: 'TO-220 (dik)', en: 'TO-220 (vertical)' },
    packageName: 'TO-220-3-Vertical',
    pads: [thtPad('1', -2.54, 0, 1.3, 1.9, 'rect', 2.6), thtPad('2', 0, 0, 1.3, 1.9, 'oval', 2.6), thtPad('3', 2.54, 0, 1.3, 1.9, 'oval', 2.6)],
    graphics: [silkRect(-5.1, -3.2, 5.1, 1.5), silkLine(-5.1, -2.0, 5.1, -2.0)],
    body: { shape: 'box', width: 10.2, length: 4.6, height: 16, offsetY: -0.85 },
    orientation: 'Pin 1 at the left when the metal tab is at the back (-Y).',
    verification: verified(
      'RESEARCH',
      'Lead pitch 2.54 mm; leads up to 1.01 x 0.61 mm (diagonal 1.18 mm) -> 1.3 mm hole; tab width about 10 mm. Height above the board depends on how deep the leads are inserted.',
      SRC.diodesTo220,
      SRC.microchipTo220,
    ),
    keywords: ['to-220', 'regülatör', 'mosfet'],
  }),
  // -------------------------------------------------------- switches, misc
  defineFootprint({
    id: 'tact_6x6',
    name: { tr: 'Tact Buton 6x6 mm', en: 'Tactile Switch 6x6 mm' },
    packageName: 'SW-Tact-6x6-THT',
    compatibleComponents: ['push_button'],
    pads: [
      thtPad('1', -3.25, -2.25, 1.0, 1.8),
      thtPad('1', 3.25, -2.25, 1.0, 1.8),
      thtPad('2', -3.25, 2.25, 1.0, 1.8),
      thtPad('2', 3.25, 2.25, 1.0, 1.8),
    ],
    graphics: [silkRect(-3, -3, 3, 3), silkCircle(0, 0, 1.75)],
    body: { shape: 'box', width: 6, length: 6, height: 4.3 },
    orientation: 'Legs on the left and right faces. Each contact has two legs, 6.5 mm apart across the body.',
    internallyConnectedPads: true,
    verification: verified(
      'PDF',
      'PCB processing dimensions 6.5 x 4.5 mm with four 1.0 mm holes; body 6 x 6 x 4.3 mm. The pairing of legs (the two legs 6.5 mm apart belong to one contact) follows common practice and is not printed as text in the datasheet: measure with a multimeter if unsure.',
      SRC.omronB3f,
    ),
    keywords: ['buton', 'tact'],
  }),
  resistorNetworkSip(9),
  header(2),
  header(3),
  header(4),
  header(5),
  header(6),
  header(8),
  header(10),
  header(16),
  screwTerminal(2),
  screwTerminal(3),
  // ---------------------------------------------------------------- modules
  unoShield(),
  moduleSocketFootprint({
    id: 'arduino_nano_socket',
    name: { tr: 'Arduino Nano Soketi', en: 'Arduino Nano Socket' },
    packageName: 'Arduino-Nano-Socket',
    compatibleComponents: ['arduino_nano'],
    left: ['D13', '3V3', 'AREF', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', '5V', 'RST', 'GND', 'VIN'],
    right: ['D12', 'D11', 'D10', 'D9', 'D8', 'D7', 'D6', 'D5', 'D4', 'D3', 'D2', 'GND', 'RST', 'D0', 'D1'],
    rowSpacing: 15.24,
    pitch: 2.54,
    drill: 1.0,
    pad: 1.7,
    boardWidth: 18,
    boardLength: 43.2,
    verification: verified(
      'PDF',
      'Board 43.2 x 18 mm; two rows of 15 pins at 2.54 mm pitch, 15.24 mm apart (in line with the 1.8 mm corner holes, which are 40.64 mm apart). Pin order as in the pinout diagram of the data sheet, USB connector at the top: D13 ... VIN on the left, D12 ... D1/TX on the right. 1.0 mm holes for 0.64 mm square posts.',
      SRC.arduinoNano,
    ),
  }),
  moduleSocketFootprint({
    id: 'esp32_devkitc_socket',
    name: { tr: 'ESP32 DevKitC Soketi (38 pin)', en: 'ESP32 DevKitC Socket (38 pin)' },
    packageName: 'ESP32-DevKitC-V4-Socket',
    compatibleComponents: ['esp32_devkitc'],
    left: ['3V3', 'EN', 'VP', 'VN', 'IO34', 'IO35', 'IO32', 'IO33', 'IO25', 'IO26', 'IO27', 'IO14', 'IO12', 'GND', 'IO13', 'SD2', 'SD3', 'CMD', '5V'],
    right: ['GND', 'IO23', 'IO22', 'TX', 'RX', 'IO21', 'GND', 'IO19', 'IO18', 'IO5', 'IO17', 'IO16', 'IO4', 'IO0', 'IO2', 'IO15', 'SD1', 'SD0', 'CLK'],
    rowSpacing: 25.4,
    pitch: 2.54,
    drill: 1.0,
    pad: 1.7,
    boardWidth: 27.94,
    boardLength: 48.26,
    usbEnd: 'bottom',
    overhangTop: { length: 6.04, width: 18 },
    verification: verified(
      'PDF',
      'Two rows of 19 pins at 2.54 mm pitch, 25.40 mm apart; board 48.26 x 27.94 mm, the antenna of the module reaches 6.04 mm beyond the board edge. Pin order as labelled in the drawing, antenna at the top: 3V3 ... 5V on the left (J2), GND ... CLK on the right (J3). This is the Espressif board; boards of other makers with 22.86 mm between the rows do not fit.',
      SRC.espressifDimensions,
      SRC.espressif,
    ),
  }),
  moduleSocketFootprint({
    id: 'bluepill_socket',
    name: { tr: 'STM32 Blue Pill Soketi', en: 'STM32 Blue Pill Socket' },
    packageName: 'BluePill-Socket',
    compatibleComponents: ['stm32_bluepill'],
    left: ['VB', 'PC13', 'PC14', 'PC15', 'PA0', 'PA1', 'PA2', 'PA3', 'PA4', 'PA5', 'PA6', 'PA7', 'PB0', 'PB1', 'PB10', 'PB11', 'R', '3V3', 'GND', 'GND'],
    right: ['3V3', 'GND', '5V', 'PB9', 'PB8', 'PB7', 'PB6', 'PB5', 'PB4', 'PB3', 'PA15', 'PA12', 'PA11', 'PA10', 'PA9', 'PA8', 'PB15', 'PB14', 'PB13', 'PB12'],
    rowSpacing: 15.24,
    pitch: 2.54,
    drill: 1.0,
    pad: 1.7,
    boardWidth: 23,
    boardLength: 53,
    verification: unverified('Third-party board without an official drawing: pin order and 15.24 mm row spacing are from common clones and were not confirmed.'),
  }),
  defineFootprint({
    id: 'seven_segment_0.56',
    name: { tr: '7 Segment Gösterge 0.56"', en: '7-Segment Display 0.56"' },
    packageName: '7Segment-0.56in',
    compatibleComponents: ['seven_segment_cc'],
    pads: [
      ...[1, 2, 3, 4, 5].map((pin, index) => thtPad(String(pin), -5.08 + index * 2.54, 7.62, 1.0, 1.7, index === 0 ? 'rect' : 'circle')),
      ...[10, 9, 8, 7, 6].map((pin, index) => thtPad(String(pin), -5.08 + index * 2.54, -7.62, 1.0, 1.7)),
    ],
    graphics: [silkRect(-6.35, -9.525, 6.35, 9.525)],
    body: { shape: 'box', width: 12.7, length: 19.05, height: 8 },
    orientation: 'Display seen from the front: pins 1-5 along the lower edge (pin 1 left), pins 10-6 along the upper edge.',
    verification: verified(
      'PDF',
      'Recommended PCB layout: ten 1.0 mm holes, 2.54 mm pitch, 15.24 mm between the rows; body 12.7 x 19.05 x 8 mm, leads 0.5 mm. Pins 1-5 along the lower edge, 10-6 along the upper edge; 3 and 8 are the common pins. The same pattern and pin order are used by the 5161AS / 5161BS displays.',
      SRC.kingbrightSc56,
    ),
    keywords: ['7 segment', 'gösterge'],
  }),
];
