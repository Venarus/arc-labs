; Arc Labs — ADC (A0) -> Timer0 hızlı PWM (OC0A = D6), görev oranı (ADCH + 1) / 256
        ldi   r16, (1 << 6)
        out   DDRD, r16          ; PD6 çıkış
        ldi   r16, 0x83          ; COM0A1 | WGM01 | WGM00: hızlı PWM, evirmeyen
        out   TCCR0A, r16
        ldi   r16, 0x03          ; CS01 | CS00: ön bölücü 64 -> 16 MHz / 64 / 256 = 976,6 Hz
        out   TCCR0B, r16
        ldi   r16, 0x60          ; REFS0 (AVCC) | ADLAR, kanal 0
        sts   ADMUX, r16
loop:   ldi   r16, 0xC7          ; ADEN | ADSC | ön bölücü 128
        sts   ADCSRA, r16
wait:   lds   r17, ADCSRA
        sbrc  r17, 6             ; dönüşüm bitene kadar bekle
        rjmp  wait
        lds   r18, ADCH          ; üst 8 bit
        out   OCR0A, r18
        rjmp  loop
