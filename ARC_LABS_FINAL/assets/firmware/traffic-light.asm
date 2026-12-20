; Arc Labs — trafik ışığı (D8 = PB0 kırmızı, D9 = PB1 sarı, D10 = PB2 yeşil)
; Bekleme birimi: 20 x 50000 x 4 çevrim = 4 000 000 çevrim = 0,25 s
        ldi   r16, high(RAMEND)
        out   SPH, r16
        ldi   r16, low(RAMEND)
        out   SPL, r16           ; yığın: alt program çağrısı için
        ldi   r16, 0x07
        out   DDRB, r16          ; PB0..PB2 çıkış
loop:   ldi   r16, 0x01
        out   PORTB, r16         ; kırmızı
        ldi   r20, 4
        rcall wait
        ldi   r16, 0x03
        out   PORTB, r16         ; kırmızı + sarı
        ldi   r20, 1
        rcall wait
        ldi   r16, 0x04
        out   PORTB, r16         ; yeşil
        ldi   r20, 4
        rcall wait
        ldi   r16, 0x02
        out   PORTB, r16         ; sarı
        ldi   r20, 1
        rcall wait
        rjmp  loop
; r20 x 0,25 s bekler
wait:   ldi   r21, 20
w1:     ldi   r24, low(50000)
        ldi   r25, high(50000)
w2:     sbiw  r24, 1
        brne  w2
        dec   r21
        brne  w1
        dec   r20
        brne  wait
        ret
