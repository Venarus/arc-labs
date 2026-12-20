; Arc Labs — Timer0 CTC kipinde ton (OC0A = D6): f = 16 MHz / (2 x 256 x (70 + 1)) = 440,1 Hz
        ldi   r16, (1 << 6)
        out   DDRD, r16          ; PD6 çıkış
        ldi   r16, 70
        out   OCR0A, r16
        ldi   r16, 0x42          ; COM0A0 (eşleşmede tersle) | WGM01 (CTC)
        out   TCCR0A, r16
        ldi   r16, 0x04          ; CS02: ön bölücü 256
        out   TCCR0B, r16
idle:   rjmp  idle
