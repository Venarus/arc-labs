; Arc Labs — 4 bit ikili sayıcı (D8..D11 = PB0..PB3)
; Sayma aralığı: 8 x 50000 x 4 çevrim = 1 600 000 çevrim = 0,1 s
        ldi   r16, 0x0F
        out   DDRB, r16          ; PB0..PB3 çıkış
        clr   r17
loop:   out   PORTB, r17
        inc   r17
        andi  r17, 0x0F          ; 15'ten sonra 0
        ldi   r21, 8
w1:     ldi   r24, low(50000)
        ldi   r25, high(50000)
w2:     sbiw  r24, 1
        brne  w2
        dec   r21
        brne  w1
        rjmp  loop
