; Arc Labs — servo işareti (OC1A = D9): Timer1 hızlı PWM, tepe ICR1, ön bölücü 8 (0,5 µs / sayım)
; Periyot (39999 + 1) x 0,5 µs = 20 ms; darbe (OCR1A + 1) x 0,5 µs
        ldi   r16, (1 << 1)
        out   DDRB, r16          ; PB1 (D9) çıkış
        sbi   PORTD, 4           ; D4: giriş + iç çekme direnci
        ldi   r16, high(39999)
        sts   ICR1H, r16
        ldi   r16, low(39999)
        sts   ICR1L, r16
        ldi   r16, 0x82          ; COM1A1 | WGM11
        sts   TCCR1A, r16
        ldi   r16, 0x1A          ; WGM13 | WGM12 | CS11
        sts   TCCR1B, r16
loop:   sbic  PIND, 4
        rjmp  up
        ldi   r17, high(3999)    ; buton basılı: 2,0 ms
        ldi   r16, low(3999)
        rjmp  set
up:     ldi   r17, high(1999)    ; buton bırakılmış: 1,0 ms
        ldi   r16, low(1999)
set:    sts   OCR1AH, r17
        sts   OCR1AL, r16
        rjmp  loop
