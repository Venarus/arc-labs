; NOTREDA Labs — USART0 yankı (alınan bayt + 1)
        ldi   r16, 103
        sts   UBRR0L, r16
        ldi   r16, 0
        sts   UBRR0H, r16
        ldi   r16, 0x18          ; RXEN0 | TXEN0
        sts   UCSR0B, r16
        ldi   r16, 0x06
        sts   UCSR0C, r16
loop:   lds   r18, UCSR0A
        sbrs  r18, 7             ; RXC0: bayt alındı mı
        rjmp  loop
        lds   r17, UDR0
        inc   r17
wait:   lds   r18, UCSR0A
        sbrs  r18, 5             ; UDRE0
        rjmp  wait
        sts   UDR0, r17
        rjmp  loop
