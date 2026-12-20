; NOTREDA Labs — ADC eşik karşılaştırma (A0 → D13)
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
