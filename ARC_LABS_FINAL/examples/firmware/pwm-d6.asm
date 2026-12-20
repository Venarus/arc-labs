; Arc Labs — Timer0 hızlı PWM (OC0A = D6), görev oranı (63 + 1) / 256
        ldi   r16, (1 << 6)
        out   DDRD, r16          ; PD6 çıkış
        ldi   r16, 63
        out   OCR0A, r16
        ldi   r16, 0x83          ; COM0A1 | WGM01 | WGM00: hızlı PWM, evirmeyen
        out   TCCR0A, r16
        ldi   r16, 0x01          ; CS00: ön bölücü yok
        out   TCCR0B, r16
idle:   rjmp  idle
