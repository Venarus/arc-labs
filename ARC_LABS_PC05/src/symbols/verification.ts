import type { SymbolVerification } from './types';

/**
 * Pin mappings that were checked against manufacturer documentation.
 *
 * An entry here upgrades a symbol from "unverified" to "datasheet". Only add a
 * part after comparing EVERY pin number/name of the symbol with the cited
 * document. The check date and method are recorded in ASSET_PROVENANCE.json;
 * tests/libraries.test.ts re-checks the tables against an independent fixture
 * (tests/fixtures/datasheet-pinouts.json).
 *
 * The check covers the pin number -> function mapping of the package named in
 * the note. It does not cover other packages or second-source parts.
 */
function datasheet(title: string, url: string, note: string): SymbolVerification {
  return { status: 'datasheet', sources: [{ title, url }], note };
}

const TI = 'https://www.ti.com/lit/ds/symlink/';
const NEXPERIA = 'https://assets.nexperia.com/documents/data-sheet/';
const ONSEMI = 'https://www.onsemi.com/pdf/datasheet/';

export const SYMBOL_VERIFICATION: Record<string, SymbolVerification> = {
  ne555: datasheet('Texas Instruments NE555 datasheet (SLFS022)', `${TI}ne555.pdf`, '8-pin D / P package.'),
  lm358: datasheet('Texas Instruments LM358 datasheet (SLOS068)', `${TI}lm358.pdf`, '8-pin D / P package.'),
  tl072: datasheet('Texas Instruments TL072 datasheet (SLOS080)', `${TI}tl072.pdf`, '8-pin D / P package.'),
  lm741: datasheet('Texas Instruments LM741 datasheet (SNOSC25)', `${TI}lm741.pdf`, '8-pin PDIP. Pin 8 (NC) is not drawn.'),
  lm386: datasheet('Texas Instruments LM386 datasheet (SNAS545)', `${TI}lm386.pdf`, '8-pin PDIP / SOIC.'),
  lm324: datasheet('Texas Instruments LM324 datasheet (SLOS066)', `${TI}lm324.pdf`, '14-pin D / N package.'),
  lm393: datasheet('Texas Instruments LM393 datasheet (SLCS005)', `${TI}lm393.pdf`, '8-pin D / P package.'),
  '74hc00': datasheet('Nexperia 74HC00; 74HCT00 datasheet', `${NEXPERIA}74HC_HCT00.pdf`, '14-pin DIP / SO.'),
  '74hc08': datasheet('Nexperia 74HC08; 74HCT08 datasheet', `${NEXPERIA}74HC_HCT08.pdf`, '14-pin DIP / SO.'),
  '74hc32': datasheet('Nexperia 74HC32; 74HCT32 datasheet', `${NEXPERIA}74HC_HCT32.pdf`, '14-pin DIP / SO.'),
  '74hc86': datasheet('Nexperia 74HC86; 74HCT86 datasheet', `${NEXPERIA}74HC_HCT86.pdf`, '14-pin DIP / SO.'),
  '74hc02': datasheet('Texas Instruments SN74HC02 datasheet (SCLS076)', `${TI}sn74hc02.pdf`, '14-pin D / N package.'),
  '74hc04': datasheet('Texas Instruments SN74HC04 datasheet (SCLS078)', `${TI}sn74hc04.pdf`, '14-pin D / N package.'),
  '74hc14': datasheet('Texas Instruments SN74HC14 datasheet (SCLS085)', `${TI}sn74hc14.pdf`, '14-pin D / N package.'),
  '74hc74': datasheet('Texas Instruments SN74HC74 datasheet (SCLS094)', `${TI}sn74hc74.pdf`, '14-pin D / N package.'),
  '74hc595': datasheet('Texas Instruments SN74HC595 datasheet (SCLS041)', `${TI}sn74hc595.pdf`, '16-pin D / N package.'),
  '74hc138': datasheet('Texas Instruments SN74HC138 datasheet (SCLS107)', `${TI}sn74hc138.pdf`, '16-pin D / N package.'),
  cd4017: datasheet('Texas Instruments CD4017B datasheet (SCHS027)', `${TI}cd4017b.pdf`, '16-pin PDIP / SOIC.'),
  cd4511: datasheet('Texas Instruments CD4511B datasheet (SCHS072)', `${TI}cd4511b.pdf`, '16-pin PDIP / SOIC.'),
  atmega328p: datasheet(
    'Microchip ATmega48A/PA/88A/PA/168A/PA/328/P datasheet (DS40002061)',
    'https://ww1.microchip.com/downloads/en/DeviceDoc/ATmega48A-PA-88A-PA-168A-PA-328-P-DS-DS40002061B.pdf',
    '28-pin PDIP only. Alternate pin functions are abbreviated.',
  ),
  attiny85: datasheet(
    'Atmel ATtiny25/45/85 datasheet (2586)',
    'https://ww1.microchip.com/downloads/en/DeviceDoc/Atmel-2586-AVR-8-bit-Microcontroller-ATtiny25-ATtiny45-ATtiny85_Datasheet.pdf',
    '8-pin PDIP / SOIC.',
  ),
  bc547: datasheet('onsemi BC546 / BC547 / BC548 / BC549 / BC550 datasheet', `${ONSEMI}bc550-d.pdf`, 'TO-92: 1 collector, 2 base, 3 emitter.'),
  '2n2222': datasheet(
    'onsemi PN2222A datasheet',
    `${ONSEMI}pn2222a-d.pdf`,
    'TO-92 PN2222A: 1 emitter, 2 base, 3 collector. The P2N2222A variant is mirrored (C-B-E) and the metal-can 2N2222 uses a TO-18 package: check the actual part.',
  ),
  '2n3906': datasheet('onsemi 2N3906 datasheet', `${ONSEMI}2n3906-d.pdf`, 'TO-92: 1 emitter, 2 base, 3 collector.'),
  tip120: datasheet('onsemi TIP120 / TIP121 / TIP122 datasheet', `${ONSEMI}tip120-d.pdf`, 'TO-220: 1 base, 2 collector, 3 emitter.'),
  lm7805: datasheet('Texas Instruments LM340 / LM7805 datasheet (SNOSBT0)', `${TI}lm340.pdf`, 'TO-220: 1 input, 2 ground, 3 output.'),
  lm317: datasheet('Texas Instruments LM317 datasheet (SLVS044)', `${TI}lm317.pdf`, 'TO-220 (KCS / KCT): 1 adjust, 2 output, 3 input.'),
  pc817: datasheet(
    'Diodes Incorporated DPC817 series datasheet (PC817 compatible)',
    'https://www.diodes.com/assets/Datasheets/DPC817_Series.pdf',
    '4-pin DIP. Checked against the pin-compatible DPC817; the original Sharp PC817 document was not re-read.',
  ),
  uln2003a: datasheet('Texas Instruments ULN2003A datasheet (SLRS027)', `${TI}uln2003a.pdf`, '16-pin D / N package.'),
  l293d: datasheet('Texas Instruments L293 / L293D datasheet (SLRS008)', `${TI}l293d.pdf`, '16-pin PDIP (NE).'),
  '24lc256': datasheet(
    'Microchip 24AA256 / 24LC256 / 24FC256 datasheet (DS20001203)',
    'https://ww1.microchip.com/downloads/en/DeviceDoc/24AA256-24LC256-24FC256-Data-Sheet-20001203W.pdf',
    '8-pin PDIP / SOIC.',
  ),
  lm35: datasheet('Texas Instruments LM35 datasheet (SNIS159)', `${TI}lm35.pdf`, 'TO-92 (LP) package: 1 +VS, 2 VOUT, 3 GND.'),
  esp32_devkitc: datasheet(
    'Espressif ESP32-DevKitC V4 getting started guide',
    'https://docs.espressif.com/projects/esp-idf/en/latest/esp32/hw-reference/esp32/get-started-devkitc.html',
    'Header pin names and order (J2 / J3) of the 38-pin ESP32-DevKitC V4. Clone boards differ.',
  ),
  arduino_nano: datasheet(
    'Arduino Nano product reference manual (A000005)',
    'https://docs.arduino.cc/resources/datasheets/A000005-datasheet.pdf',
    'Header pin names and order of the original Arduino Nano.',
  ),
};
