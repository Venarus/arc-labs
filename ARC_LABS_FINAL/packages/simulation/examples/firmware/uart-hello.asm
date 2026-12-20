; NOTREDA Labs — USART0 metin gönderimi (9600 8N1 @ 16 MHz)
        ldi   r16, 103
        sts   UBRR0L, r16
        ldi   r16, 0
        sts   UBRR0H, r16
        ldi   r16, (1 << 3)      ; TXEN0
        sts   UCSR0B, r16
        ldi   r16, 0x06          ; 8 veri biti, 1 dur biti
        sts   UCSR0C, r16
        ldi   ZL, low(message * 2)
        ldi   ZH, high(message * 2)
next:   lpm   r17, Z+
        cpi   r17, 0
        breq  done
wait:   lds   r18, UCSR0A
        sbrs  r18, 5             ; UDRE0: gönderme tamponu boş mu
        rjmp  wait
        sts   UDR0, r17
        rjmp  next
done:   rjmp  done
message: .db "NOTREDA", 10, 0
