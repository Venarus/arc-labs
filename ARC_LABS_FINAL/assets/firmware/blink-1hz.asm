; Arc Labs — D13 yaklaşık 1 Hz yanıp sönme (16 MHz)
; Gecikme: 41 x (48750 x 4 + 4) çevrim = 7 995 164 çevrim = 0,4997 s
        ldi   r16, (1 << 5)
        out   DDRB, r16          ; PB5 (D13) çıkış
loop:   sbi   PINB, 5            ; PINx'e 1 yazmak PORTx bitini tersler
        ldi   r20, 41
outer:  ldi   r24, low(48750)
        ldi   r25, high(48750)
inner:  sbiw  r24, 1             ; 2 çevrim
        brne  inner              ; 2 çevrim (son turda 1)
        dec   r20
        brne  outer
        rjmp  loop
