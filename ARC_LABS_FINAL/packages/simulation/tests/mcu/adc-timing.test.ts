/**
 * ADC örnekle-tut anı (ATmega328P veri sayfası, "ADC Conversion Time"): normal dönüşümde giriş
 * başlangıçtan 1,5 ADC saati, ADC açıldıktan sonraki ilk dönüşümde 13,5 ADC saati sonra
 * örneklenir. Ön bölücü 128 ile: 192 ve 1728 işlemci çevrimi.
 */

import { describe, expect, it } from 'vitest';
import { Atmega328p, assembleAvr } from '../../src/index.ts';

/** ADC'yi açar ve hemen bir dönüşüm başlatır; sonra bekler. Dönüşüm ADCSRA yazımında başlar. */
const firstConversion = `
        ldi   r16, 0x40          ; REFS0 (AVCC), sağa hizalı, kanal 0
        sts   ADMUX, r16
        ldi   r16, 0xC7          ; ADEN | ADSC | ön bölücü 128
        sts   ADCSRA, r16
idle:   rjmp  idle
`;

/** İlk dönüşümü bitirir, sonra ikinci (normal) dönüşümü başlatır. */
const secondConversion = `
        ldi   r16, 0x40
        sts   ADMUX, r16
        ldi   r16, 0xC7
        sts   ADCSRA, r16
wait:   lds   r17, ADCSRA
        sbrc  r17, 6
        rjmp  wait
        ldi   r16, 0xC7          ; ikinci dönüşüm
        sts   ADCSRA, r16
idle:   rjmp  idle
`;

function result(mcu: Atmega328p): number {
  return (mcu.cpu.data[0x78] as number) | (((mcu.cpu.data[0x79] as number) & 0x03) << 8);
}

/** Programı çalıştırır; `switchAt` çevriminde A0 gerilimini 1,0 V'tan 2,5 V'a çıkarır. */
function convert(source: string, switchAt: number, end: number): Atmega328p {
  const mcu = new Atmega328p();
  mcu.loadProgram(assembleAvr(source).bytes);
  mcu.setAnalogInput(0, 1.0);
  mcu.runUntil(switchAt, switchAt);
  mcu.setAnalogInput(0, 2.5);
  mcu.runUntil(end, end);
  return mcu;
}

describe('ADC örnekle-tut anı', () => {
  // ADCSRA yazımı 5. çevrimde biter (ldi 1 + sts 2 + ldi 1 + sts 2).
  it('ilk dönüşüm girişi başlangıçtan 13,5 ADC saati (1728 çevrim) sonra örnekler', () => {
    // Gerilim örnekleme anından önce değişir: yeni değer okunur (2,5 / 5 · 1024 = 512).
    expect(result(convert(firstConversion, 1700, 5000))).toBe(512);
    // Gerilim örnekleme anından sonra değişir: eski değer okunur (1,0 / 5 · 1024 = 204,8 → 204).
    expect(result(convert(firstConversion, 1760, 5000))).toBe(204);
  });

  it('normal dönüşüm girişi başlangıçtan 1,5 ADC saati (192 çevrim) sonra örnekler', () => {
    // İlk dönüşüm 5 + 3200 çevrimde biter; ikinci dönüşüm yoklama döngüsünden birkaç çevrim sonra başlar.
    const firstEnd = 5 + 25 * 128;
    const before = convert(secondConversion, firstEnd + 150, 9000);
    const after = convert(secondConversion, firstEnd + 230, 9000);
    expect(result(before)).toBe(512);
    expect(result(after)).toBe(204);
  });
});
