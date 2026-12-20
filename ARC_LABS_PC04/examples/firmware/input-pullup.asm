; NOTREDA Labs — sayısal giriş okuma (D4, INPUT_PULLUP → D13)
        ldi   r16, (1 << 5)
        out   DDRB, r16
        sbi   PORTD, 4           ; D4: giriş + iç çekme direnci
loop:   sbic  PIND, 4
        rjmp  one
        cbi   PORTB, 5
        rjmp  loop
one:    sbi   PORTB, 5
        rjmp  loop
