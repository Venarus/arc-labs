; Arc Labs — yürüyen ışık (D2..D7 = PD2..PD7), kaydırma komutlarıyla
        ldi   r16, high(RAMEND)
        out   SPH, r16
        ldi   r16, low(RAMEND)
        out   SPL, r16
        ldi   r16, 0xFC
        out   DDRD, r16          ; PD2..PD7 çıkış
        ldi   r17, 0x04          ; D2
left:   out   PORTD, r17
        rcall wait
        lsl   r17                ; bir sola
        cpi   r17, 0x80
        brne  left               ; D7'ye gelene kadar
right:  out   PORTD, r17
        rcall wait
        lsr   r17                ; bir sağa
        cpi   r17, 0x04
        brne  right              ; D2'ye gelene kadar
        rjmp  left
; 8 x 50000 x 4 çevrim = 0,1 s
wait:   ldi   r21, 8
w1:     ldi   r24, low(50000)
        ldi   r25, high(50000)
w2:     sbiw  r24, 1
        brne  w2
        dec   r21
        brne  w1
        ret
