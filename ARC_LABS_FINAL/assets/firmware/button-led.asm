; Arc Labs — sayısal giriş okuma (D4, iç çekme dirençli giriş -> D13)
        ldi   r16, (1 << 5)
        out   DDRB, r16          ; PB5 (D13) çıkış
        sbi   PORTD, 4           ; D4: giriş + iç çekme direnci
loop:   sbic  PIND, 4
        rjmp  one
        cbi   PORTB, 5
        rjmp  loop
one:    sbi   PORTB, 5
        rjmp  loop
