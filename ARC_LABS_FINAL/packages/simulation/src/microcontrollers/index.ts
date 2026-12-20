/**
 * Mikrodenetleyici emülasyon altyapısı. Desteklenen kartlar, çevre birimleri ve
 * sınırlamalar: MICROCONTROLLER_SUPPORT.md
 */

export { ATMEGA328P_FLASH_BYTES, Atmega328p, ByteHistory } from './atmega328p.ts';
export type { AvrPinChange, AvrPinDrive, AvrPort, SerialPortConfig } from './atmega328p.ts';
export { ATMEGA328P_SYMBOLS, AssemblyError, assembleAvr } from './avrAssembler.ts';
export type { AssemblyResult } from './avrAssembler.ts';
export { AvrBoardDevice, MICROCONTROLLER_MODELS, arduinoNanoModel, arduinoUnoModel } from './boards.ts';
export { FirmwareError, parseIntelHex, toIntelHex } from './intelHex.ts';
export type { FirmwareImage, FirmwareLimits } from './intelHex.ts';
