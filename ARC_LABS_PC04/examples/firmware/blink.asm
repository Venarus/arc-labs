; NOTREDA Labs — D13 yanıp sönme
.equ DELAY = 2000
        ldi   r16, (1 << 5)
        out   DDRB, r16          ; PB5 (D13) çıkış
loop:   sbi   PINB, 5            ; PINx'e 1 yazmak PORTx bitini tersler (2 çevrim)
        ldi   r24, low(DELAY)
        ldi   r25, high(DELAY)
wait:   sbiw  r24, 1             ; 2 çevrim
        brne  wait               ; 2 çevrim (son turda 1)
        rjmp  loop               ; 2 çevrim
