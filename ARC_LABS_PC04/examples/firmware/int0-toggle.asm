; NOTREDA Labs — INT0 dış kesmesi (D2 ↑ → D13 tersle)
        rjmp  start              ; 0x0000: sıfırlama vektörü
        nop
        rjmp  isr                ; 0x0002: INT0 vektörü
start:  ldi   r16, low(RAMEND)
        out   SPL, r16
        ldi   r16, high(RAMEND)
        out   SPH, r16
        ldi   r16, (1 << 5)
        out   DDRB, r16
        ldi   r16, 0x03          ; ISC01 | ISC00: yükselen kenar
        sts   EICRA, r16
        ldi   r16, 0x01          ; INT0 etkin
        out   EIMSK, r16
        sei
idle:   rjmp  idle
isr:    sbi   PINB, 5
        reti
