; NOTREDA Labs — Timer1 CTC, OC1A tersleme (D9)
        ldi   r16, (1 << 1)
        out   DDRB, r16          ; PB1 çıkış
        ldi   r16, high(999)
        sts   OCR1AH, r16
        ldi   r16, low(999)
        sts   OCR1AL, r16
        ldi   r16, 0x40          ; COM1A0: karşılaştırma eşleşmesinde tersle
        sts   TCCR1A, r16
        ldi   r16, 0x0A          ; WGM12 (CTC) | CS11 (ön bölücü 8)
        sts   TCCR1B, r16
idle:   rjmp  idle
