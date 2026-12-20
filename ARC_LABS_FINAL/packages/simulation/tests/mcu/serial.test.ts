/**
 * USART0 seri hattı: seri monitör altyapısı.
 *
 * Bağımsız referanslar:
 *  - Bit hızı: ATmega328P veri sayfası, "USART0 – Baud Rate Calculation": eşzamansız normal kip
 *    f_osc / (16·(UBRR0 + 1)), çift hız (U2X0) f_osc / (8·(UBRR0 + 1)).
 *  - Çerçeve biçimi: UCSR0C yazmacı (UPM0, USBS0, UCSZ0) ve UCSR0B (UCSZ02) bit tanımları.
 *  - Halka tampon: elle sayılan bayt dizileri.
 */

import { describe, expect, it } from 'vitest';
import { Atmega328p, ByteHistory, ProjectBuilder, assembleAvr } from '../../src/index.ts';
import type { Project, SimulationResult } from '../../src/index.ts';
import { buildHex, uartSource } from '../../examples/firmware/sources.ts';
import { runDigital } from '../helpers/digital.ts';

function board(firmware: string): Project {
  return new ProjectBuilder('serial').add('U1', 'arduino-uno', { firmware }).add('P13', 'logic-probe').connect('d13', ['U1.D13', 'P13.in']).build();
}

function stateOf(result: SimulationResult): Record<string, string | number | boolean> {
  const component = result.components.U1;
  if (component === undefined) throw new Error('U1 sonucu yok');
  return component.state;
}

/**
 * 2 Mbit/s (UBRR0 = 0, U2X0 = 1) ile sürekli sayaç gönderir: k. bayt k mod 256'dır.
 * Bir bayt 10 bit = 80 işlemci çevrimi (5 µs) sürer.
 */
const counterSource = `; Arc Labs — sürekli sayaç gönderimi (2 Mbit/s)
        ldi   r16, 0x02          ; U2X0
        sts   UCSR0A, r16
        ldi   r16, 0
        sts   UBRR0H, r16
        sts   UBRR0L, r16
        ldi   r16, (1 << 3)      ; TXEN0
        sts   UCSR0B, r16
        ldi   r16, 0x06          ; 8N1
        sts   UCSR0C, r16
        clr   r17
wait:   lds   r18, UCSR0A
        sbrs  r18, 5             ; UDRE0
        rjmp  wait
        sts   UDR0, r17
        inc   r17
        rjmp  wait
`;

/** 7 veri biti, çift eşlik, 2 dur biti; U2X0 ile UBRR0 = 16 (Arduino'nun 115200 ayarı). */
const sevenE2Source = `; Arc Labs — 7E2, çift hız
        ldi   r16, 0x02          ; U2X0
        sts   UCSR0A, r16
        ldi   r16, 16
        sts   UBRR0L, r16
        ldi   r16, 0x18          ; RXEN0 | TXEN0
        sts   UCSR0B, r16
        ldi   r16, 0x2C          ; UPM01 (çift eşlik) | USBS0 (2 dur biti) | UCSZ01 (7 bit)
        sts   UCSR0C, r16
idle:   rjmp  idle
`;

describe('ByteHistory: son baytları tutan halka tampon', () => {
  it('kapasiteyi aşınca en eskiyi atar, toplamı ve atılanları sayar', () => {
    const history = new ByteHistory(4);
    for (const value of [1, 2, 3]) history.push(value);
    expect(history.toArray()).toEqual([1, 2, 3]);
    expect(history.dropped).toBe(0);
    for (const value of [4, 5, 6, 0x141]) history.push(value);
    expect(history.toArray()).toEqual([4, 5, 6, 0x41]);
    expect(history.length).toBe(4);
    expect(history.total).toBe(7);
    expect(history.dropped).toBe(3);
    expect(history.text()).toBe('\u0004\u0005\u0006A');
    expect(() => new ByteHistory(0)).toThrow(RangeError);
  });
});

describe('ATmega328P USART0 (doğrudan)', () => {
  it('tampon son baytları tutar; gönderilen toplam bayt sayısı ayrıca sayılır', () => {
    const message = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcd';
    const mcu = new Atmega328p(16e6, 16);
    mcu.loadProgram(assembleAvr(uartSource(message)).bytes);
    // 41 karakter (satır sonu dahil) × 10 bit × 16·104 çevrim / bit < 700 000 çevrim.
    mcu.runUntil(800_000, 800_000);
    const sent = `${message}\n`;
    expect(mcu.serialTransmitted).toBe(sent.length);
    expect(mcu.serialText()).toBe(sent.slice(-16));
    expect(mcu.serialOutput).toHaveLength(16);
    expect(mcu.serialOverflow).toBe(true);
  });

  it('hat ayarı yazmaçlardan okunur: 9600 8N1 (UBRR0 = 103)', () => {
    const mcu = new Atmega328p();
    mcu.loadProgram(assembleAvr(uartSource('x')).bytes);
    mcu.runUntil(200, 200);
    const port = mcu.serialConfig();
    expect(port.transmitter).toBe(true);
    expect(port.receiver).toBe(false);
    expect(port.mode).toBe('async');
    expect(port.ubrr).toBe(103);
    expect(port.doubleSpeed).toBe(false);
    expect(port.baud).toBeCloseTo(16e6 / (16 * 104), 9);
    expect([port.dataBits, port.parity, port.stopBits]).toEqual([8, 'none', 1]);
  });

  it('hat ayarı: 7E2, çift hız, UBRR0 = 16 → 117 647 bit/s', () => {
    const mcu = new Atmega328p();
    mcu.loadProgram(assembleAvr(sevenE2Source).bytes);
    mcu.runUntil(200, 200);
    const port = mcu.serialConfig();
    expect(port.receiver).toBe(true);
    expect(port.doubleSpeed).toBe(true);
    expect(port.baud).toBeCloseTo(16e6 / (8 * 17), 6);
    expect([port.dataBits, port.parity, port.stopBits]).toEqual([7, 'even', 2]);
  });

  it('açılışta verici ve alıcı kapalıdır (veri sayfası sıfırlama değerleri)', () => {
    const port = new Atmega328p().serialConfig();
    expect(port.transmitter).toBe(false);
    expect(port.receiver).toBe(false);
    expect(port.dataBits).toBe(8);
  });
});

describe('Arduino Uno seri hattı (sayısal analiz)', () => {
  it('kart durumu bit hızını ve çerçeve biçimini raporlar', async () => {
    const result = await runDigital(board(buildHex(uartSource('OK'))), 5e-3);
    const state = stateOf(result);
    expect(state.serialOutput).toBe('OK\n');
    expect(state.serialBytes).toBe(3);
    expect(state.serialBaud).toBeCloseTo(9615.384615, 5);
    expect(state.serialFormat).toBe('8N1');
    expect(state.serialMode).toBe('async');
    expect(state.serialReceiver).toBe(false);
    expect(state.serialPending).toBe(0);
  });

  it('sürekli yazan program: son 4096 bayt tutulur, toplam bayt sayısı ve son baytın değeri tutarlıdır', async () => {
    const result = await runDigital(board(buildHex(counterSource)), 30e-3);
    const state = stateOf(result);
    const total = state.serialBytes as number;
    const text = state.serialOutput as string;
    // Bayt süresi 80 çevrimdir (5 µs): en çok 30 ms / 5 µs = 6000 bayt. avr8js UDRE0 bayrağını bayt
    // süresi dolunca kurar (gönderme tamponu tek katlıdır), yoklama döngüsü bayt başına birkaç
    // çevrim ekler: en az 30 ms / (90 çevrim · 62,5 ns) ≈ 5333 bayt.
    expect(total).toBeGreaterThan(5333);
    expect(total).toBeLessThanOrEqual(6000);
    expect(text).toHaveLength(4096);
    // k. gönderilen baytın değeri k mod 256: tampondaki son bayt (toplam − 1) mod 256 olmalıdır.
    expect(text.charCodeAt(text.length - 1)).toBe((total - 1) & 0xff);
    for (let index = 1; index < text.length; index++) {
      expect(text.charCodeAt(index)).toBe((text.charCodeAt(index - 1) + 1) & 0xff);
    }
  });

  it('alıcı kapalıyken gelen baytlar kuyrukta bekler; kuyruk sınırını aşanlar sayılır', async () => {
    const result = await runDigital(board(buildHex(uartSource('A'))), 3e-3, {
      events: [{ time: 1e-3, componentId: 'U1', state: { serialInput: 'x'.repeat(5000) } }],
    });
    const state = stateOf(result);
    expect(state.serialPending).toBe(4096);
    expect(state.serialInputDropped).toBe(5000 - 4096);
  });
});
