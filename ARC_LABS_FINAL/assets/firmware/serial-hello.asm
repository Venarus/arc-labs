; Arc Labs — seri port: selamlama ve sayaç (USART0, 9600 bit/s, 8N1, 16 MHz)
        ldi   r16, high(RAMEND)
        out   SPH, r16           ; yığın SRAM'in sonunda (alt yordamlar için)
        ldi   r16, low(RAMEND)
        out   SPL, r16
        ldi   r16, 103           ; UBRR0 = 16 MHz / (16 · 9600) − 1 = 103 → 9615 bit/s (+0,16 %)
        sts   UBRR0L, r16
        ldi   r16, 0
        sts   UBRR0H, r16
        ldi   r16, (1 << 3)      ; TXEN0: verici açık
        sts   UCSR0B, r16
        ldi   r16, 0x06          ; 8 veri biti, eşliksiz, 1 dur biti
        sts   UCSR0C, r16
        ldi   ZL, low(hello * 2)
        ldi   ZH, high(hello * 2)
        rcall puts
        clr   r28                ; sayaç Y = r29:r28
        clr   r29
loop:   ldi   ZL, low(label * 2)
        ldi   ZH, high(label * 2)
        rcall puts
        mov   r24, r28
        mov   r25, r29
        rcall print_u16
        ldi   r17, 13            ; CR LF
        rcall putc
        ldi   r17, 10
        rcall putc
        adiw  r28, 1
        rcall wait100ms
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
; print_u16: r25:r24'teki sayıyı (0–65535) ondalık yazar, baştaki sıfırlar yazılmaz
print_u16:
        ldi   r20, 0             ; henüz basamak yazılmadı
        ldi   r22, low(10000)
        ldi   r23, high(10000)
        rcall digit
        ldi   r22, low(1000)
        ldi   r23, high(1000)
        rcall digit
        ldi   r22, 100
        ldi   r23, 0
        rcall digit
        ldi   r22, 10
        ldi   r23, 0
        rcall digit
        ldi   r20, 1             ; birler basamağı her zaman yazılır
        ldi   r22, 1
        ldi   r23, 0
        rcall digit
        ret
; digit: r23:r22, r25:r24'ün içinde kaç kez varsa o basamağı yazar ve çıkarır
digit:  ldi   r21, '0'
digit_loop:
        cp    r24, r22
        cpc   r25, r23
        brlo  digit_done
        sub   r24, r22
        sbc   r25, r23
        inc   r21
        rjmp  digit_loop
digit_done:
        cpi   r21, '0'
        brne  digit_put
        cpi   r20, 0
        breq  digit_skip         ; baştaki sıfır
digit_put:
        ldi   r20, 1
        mov   r17, r21
        rcall putc
digit_skip:
        ret
; wait100ms: 8 × (49 999 × 4 + 4) = 1 600 000 çevrim = 100 ms (16 MHz)
wait100ms:
        ldi   r20, 8
wait_outer:
        ldi   r24, low(49999)
        ldi   r25, high(49999)
wait_inner:
        sbiw  r24, 1
        brne  wait_inner
        dec   r20
        brne  wait_outer
        ret
; metinler (UTF-8: ı = C4 B1, ç = C3 A7)
hello:  .db "Arc Labs seri port haz", 0xC4, 0xB1, "r (9600 bit/s, 8N1)", 13, 10, 0
label:  .db "Saya", 0xC3, 0xA7, ": ", 0
