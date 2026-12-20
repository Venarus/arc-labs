/**
 * Özgün ATmega328P örnek aygıt yazılımları (AVR çevirici dili).
 *
 * Bu kaynaklar NOTREDA Labs için yazılmıştır; üçüncü taraf kodu içermez. Yerleşik
 * çevirici (`assembleAvr`) ile Intel HEX biçimine çevrilir ve emülatörde gerçekten
 * yürütülür. Testler ve örnek devreler aynı kaynakları kullanır.
 */

import { assembleAvr } from '../../src/microcontrollers/avrAssembler.ts';

/** D13 (PB5) bacağını yazılım gecikmesiyle tersler. Kenar aralığı = 4·DELAY + 5 işlemci çevrimi. */
export function blinkSource(delay = 2000): string {
  return `; NOTREDA Labs — D13 yanıp sönme
.equ DELAY = ${delay}
        ldi   r16, (1 << 5)
        out   DDRB, r16          ; PB5 (D13) çıkış
loop:   sbi   PINB, 5            ; PINx'e 1 yazmak PORTx bitini tersler (2 çevrim)
        ldi   r24, low(DELAY)
        ldi   r25, high(DELAY)
wait:   sbiw  r24, 1             ; 2 çevrim
        brne  wait               ; 2 çevrim (son turda 1)
        rjmp  loop               ; 2 çevrim
`;
}

/** Timer0 hızlı PWM: D6 (PD6 / OC0A), 62,5 kHz, görev oranı (compare + 1)/256. */
export function pwmSource(compare = 63): string {
  return `; NOTREDA Labs — Timer0 hızlı PWM (OC0A = D6)
        ldi   r16, (1 << 6)
        out   DDRD, r16          ; PD6 çıkış
        ldi   r16, ${compare}
        out   OCR0A, r16
        ldi   r16, 0x83          ; COM0A1 | WGM01 | WGM00: hızlı PWM, evirmeyen
        out   TCCR0A, r16
        ldi   r16, 0x01          ; CS00: ön bölücü yok
        out   TCCR0B, r16
idle:   rjmp  idle
`;
}

/** USART0 üzerinden 9600 baud ile bir metin gönderir. */
export function uartSource(message = 'NOTREDA'): string {
  return `; NOTREDA Labs — USART0 metin gönderimi (9600 8N1 @ 16 MHz)
        ldi   r16, 103
        sts   UBRR0L, r16
        ldi   r16, 0
        sts   UBRR0H, r16
        ldi   r16, (1 << 3)      ; TXEN0
        sts   UCSR0B, r16
        ldi   r16, 0x06          ; 8 veri biti, 1 dur biti
        sts   UCSR0C, r16
        ldi   ZL, low(message * 2)
        ldi   ZH, high(message * 2)
next:   lpm   r17, Z+
        cpi   r17, 0
        breq  done
wait:   lds   r18, UCSR0A
        sbrs  r18, 5             ; UDRE0: gönderme tamponu boş mu
        rjmp  wait
        sts   UDR0, r17
        rjmp  next
done:   rjmp  done
message: .db "${message}", 10, 0
`;
}

/** A0 gerilimini ölçer; 2,5 V (ADCH ≥ 128) üzerindeyse D13'ü yüksek yapar. */
export const adcThresholdSource = `; NOTREDA Labs — ADC eşik karşılaştırma (A0 → D13)
        ldi   r16, (1 << 5)
        out   DDRB, r16
        ldi   r16, 0x60          ; REFS0 (AVCC) | ADLAR, kanal 0
        sts   ADMUX, r16
loop:   ldi   r16, 0xC7          ; ADEN | ADSC | ön bölücü 128
        sts   ADCSRA, r16
wait:   lds   r17, ADCSRA
        sbrc  r17, 6             ; ADSC temizlenene kadar bekle
        rjmp  wait
        lds   r18, ADCH
        cpi   r18, 128
        brsh  above
        cbi   PORTB, 5
        rjmp  loop
above:  sbi   PORTB, 5
        rjmp  loop
`;

/** INT0 (D2) yükselen kenar kesmesi her tetiklendiğinde D13'ü tersler. */
export const interruptSource = `; NOTREDA Labs — INT0 dış kesmesi (D2 ↑ → D13 tersle)
        rjmp  start              ; 0x0000: sıfırlama vektörü
        nop
        rjmp  isr                ; 0x0002: INT0 vektörü
start:  ldi   r16, low(RAMEND)
        out   SPL, r16
        ldi   r16, high(RAMEND)
        out   SPH, r16
        ldi   r16, (1 << 5)
        out   DDRB, r16
        ldi   r16, 0x03          ; ISC01 | ISC00: yükselen kenar
        sts   EICRA, r16
        ldi   r16, 0x01          ; INT0 etkin
        out   EIMSK, r16
        sei
idle:   rjmp  idle
isr:    sbi   PINB, 5
        reti
`;

/** D4 (iç çekme dirençli giriş) seviyesini D13'e kopyalar. */
export const followInputSource = `; NOTREDA Labs — sayısal giriş okuma (D4, INPUT_PULLUP → D13)
        ldi   r16, (1 << 5)
        out   DDRB, r16
        sbi   PORTD, 4           ; D4: giriş + iç çekme direnci
loop:   sbic  PIND, 4
        rjmp  one
        cbi   PORTB, 5
        rjmp  loop
one:    sbi   PORTB, 5
        rjmp  loop
`;

/** USART0 yankı: alınan her baytı 1 artırarak geri gönderir (alma + gönderme yolu). */
export const serialEchoSource = `; NOTREDA Labs — USART0 yankı (alınan bayt + 1)
        ldi   r16, 103
        sts   UBRR0L, r16
        ldi   r16, 0
        sts   UBRR0H, r16
        ldi   r16, 0x18          ; RXEN0 | TXEN0
        sts   UCSR0B, r16
        ldi   r16, 0x06
        sts   UCSR0C, r16
loop:   lds   r18, UCSR0A
        sbrs  r18, 7             ; RXC0: bayt alındı mı
        rjmp  loop
        lds   r17, UDR0
        inc   r17
wait:   lds   r18, UCSR0A
        sbrs  r18, 5             ; UDRE0
        rjmp  wait
        sts   UDR0, r17
        rjmp  loop
`;

/** Timer1 CTC: D9 (PB1 / OC1A) her (compare + 1)·8 çevrimde terslenir. */
export function timer1ToggleSource(compare = 999): string {
  return `; NOTREDA Labs — Timer1 CTC, OC1A tersleme (D9)
        ldi   r16, (1 << 1)
        out   DDRB, r16          ; PB1 çıkış
        ldi   r16, high(${compare})
        sts   OCR1AH, r16
        ldi   r16, low(${compare})
        sts   OCR1AL, r16
        ldi   r16, 0x40          ; COM1A0: karşılaştırma eşleşmesinde tersle
        sts   TCCR1A, r16
        ldi   r16, 0x0A          ; WGM12 (CTC) | CS11 (ön bölücü 8)
        sts   TCCR1B, r16
idle:   rjmp  idle
`;
}

/** Kaynağı çevirir ve Intel HEX metnini döndürür. */
export function buildHex(source: string): string {
  return assembleAvr(source).hex;
}
