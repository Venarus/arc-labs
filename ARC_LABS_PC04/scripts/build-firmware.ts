/**
 * Özgün örnek aygıt yazılımlarını yerleşik AVR çeviriciyle derler ve Intel HEX
 * dosyalarını yazar: examples/firmware/<ad>.hex (+ kaynak: <ad>.asm).
 * Derleme araç zinciri (avr-gcc) gerekmez.
 * Kullanım: node scripts/build-firmware.ts
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assembleAvr } from '../src/index.ts';
import {
  adcThresholdSource,
  blinkSource,
  followInputSource,
  interruptSource,
  pwmSource,
  serialEchoSource,
  timer1ToggleSource,
  uartSource,
} from '../examples/firmware/sources.ts';

const OUTPUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'examples', 'firmware');

const FIRMWARE: Record<string, string> = {
  blink: blinkSource(2000),
  'pwm-timer0': pwmSource(63),
  'timer1-toggle': timer1ToggleSource(999),
  'uart-hello': uartSource('NOTREDA'),
  'uart-echo': serialEchoSource,
  'adc-threshold': adcThresholdSource,
  'int0-toggle': interruptSource,
  'input-pullup': followInputSource,
};

mkdirSync(OUTPUT, { recursive: true });
for (const [name, source] of Object.entries(FIRMWARE)) {
  const result = assembleAvr(source);
  writeFileSync(join(OUTPUT, `${name}.asm`), source, 'utf8');
  writeFileSync(join(OUTPUT, `${name}.hex`), result.hex, 'utf8');
  console.log(`${name.padEnd(16)} ${String(result.bytes.length).padStart(4)} bayt → examples/firmware/${name}.hex`);
}