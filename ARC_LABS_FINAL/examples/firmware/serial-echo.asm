; Arc Labs — seri yankı (USART0, 9600 bit/s, 8N1): a–z → A–Z, her baytta D13 terslenir
        ldi   r16, high(RAMEND)
        out   SPH, r16           ; yığın SRAM'in sonunda (alt yordamlar için)
        ldi   r16, low(RAMEND)
        out   SPL, r16
        ldi   r16, 103           ; UBRR0 = 16 MHz / (16 · 9600) − 1 = 103 → 9615 bit/s (+0,16 %)
        sts   UBRR0L, r16
        ldi   r16, 0
        sts   UBRR0H, r16
        ldi   r16, (1 << 5)
        out   DDRB, r16          ; PB5 (D13) çıkış
        ldi   r16, 0x18          ; RXEN0 | TXEN0: alıcı ve verici açık
        sts   UCSR0B, r16
        ldi   r16, 0x06          ; 8N1
        sts   UCSR0C, r16
        ldi   ZL, low(hello * 2)
        ldi   ZH, high(hello * 2)
        rcall puts
loop:   lds   r18, UCSR0A
        sbrs  r18, 7             ; RXC0: bayt alındı mı
        rjmp  loop
        lds   r17, UDR0
        sbi   PINB, 5            ; D13'ü tersle
        cpi   r17, 'a'
        brlo  send
        cpi   r17, 'z' + 1
        brsh  send
        subi  r17, 0x20          ; küçük harf → büyük harf (ASCII)
send:   rcall putc
        rjmp  loop

; --- alt yordamlar ---------------------------------------------------------------
; putc: r17'yi gönderir (gönderme tamponu boşalana kadar bekler)
putc:   lds   r18, UCSR0A
        sbrs  r18, 5             ; UDRE0
        rjmp  putc
        sts   UDR0, r17
        ret
; puts: Z'nin gösterdiği, 0 ile biten metni gönderir (program belleğinden)
puts:   lpm   r17, Z+
        cpi   r17, 0
        breq  puts_end
        rcall putc
        rjmp  puts
puts_end:
        ret
; metin (UTF-8: ı = C4 B1)
hello:  .db "Yank", 0xC4, 0xB1, " haz", 0xC4, 0xB1, "r. Yaz", 0xC4, 0xB1, "lan geri gelir (a-z -> A-Z).", 13, 10, 0
