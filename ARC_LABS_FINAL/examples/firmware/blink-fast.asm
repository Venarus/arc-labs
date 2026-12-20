; Arc Labs — D13 hızlı kare dalga
; Kenar aralığı = 4 x 2000 + 5 = 8005 çevrim = 0,5003 ms
        ldi   r16, (1 << 5)
        out   DDRB, r16          ; PB5 (D13) çıkış
loop:   sbi   PINB, 5
        ldi   r24, low(2000)
        ldi   r25, high(2000)
wait:   sbiw  r24, 1
        brne  wait
        rjmp  loop
