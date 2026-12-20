#!/usr/bin/env node
/**
 * Example firmware for the microcontroller boards of the simulation workspace.
 *
 * Every program is original AVR assembly (written for Arc Labs; no third-party code),
 * translated to Intel HEX with the assembler of @notreda/simulation. The sources are stored
 * next to the images, so a user can read what the board is doing.
 *
 *   node scripts/build-example-firmware.mjs          writes examples/firmware/ (copied to assets/firmware by assets:sync)
 *   node scripts/build-example-firmware.mjs --check  fails when the stored files differ
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assembleAvr, parseIntelHex } from '@notreda/simulation';

const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputDir = path.join(workspaceRoot, 'examples', 'firmware');
const check = process.argv.includes('--check');

/** CPU clock of the supported boards (Arduino Uno R3, Arduino Nano). */
const CLOCK_HZ = 16_000_000;

const PROGRAMS = [
  {
    id: 'blink-1hz',
    name: { tr: 'Yanıp sönen LED (D13, yaklaşık 1 Hz)', en: 'Blinking LED (D13, about 1 Hz)' },
    description: {
      tr: 'D13 pinini yarım saniyede bir tersler; kart üzerindeki L LED’i ve D13’e bağlı LED saniyede bir yanıp söner.',
      en: 'Toggles pin D13 every half second; the on-board L LED and an LED on D13 blink once per second.',
    },
    pins: ['d13'],
    source: `; Arc Labs — D13 yaklaşık 1 Hz yanıp sönme (16 MHz)
; Gecikme: 41 x (48750 x 4 + 4) çevrim = 7 995 164 çevrim = 0,4997 s
        ldi   r16, (1 << 5)
        out   DDRB, r16          ; PB5 (D13) çıkış
loop:   sbi   PINB, 5            ; PINx'e 1 yazmak PORTx bitini tersler
        ldi   r20, 41
outer:  ldi   r24, low(48750)
        ldi   r25, high(48750)
inner:  sbiw  r24, 1             ; 2 çevrim
        brne  inner              ; 2 çevrim (son turda 1)
        dec   r20
        brne  outer
        rjmp  loop
`,
  },
  {
    id: 'blink-fast',
    name: { tr: 'Hızlı kare dalga (D13, yaklaşık 1 kHz)', en: 'Fast square wave (D13, about 1 kHz)' },
    description: {
      tr: 'D13 pinini yaklaşık 0,5 ms aralıkla tersler. Osiloskop ve lojik analizörle incelemek için uygundur.',
      en: 'Toggles pin D13 about every 0.5 ms. Suited for the oscilloscope and the logic analyzer.',
    },
    pins: ['d13'],
    source: `; Arc Labs — D13 hızlı kare dalga
; Kenar aralığı = 4 x 2000 + 5 = 8005 çevrim = 0,5003 ms
        ldi   r16, (1 << 5)
        out   DDRB, r16          ; PB5 (D13) çıkış
loop:   sbi   PINB, 5
        ldi   r24, low(2000)
        ldi   r25, high(2000)
wait:   sbiw  r24, 1
        brne  wait
        rjmp  loop
`,
  },
  {
    id: 'button-led',
    name: { tr: 'Buton ile LED (D4 girişi, D13 çıkışı)', en: 'Button and LED (input D4, output D13)' },
    description: {
      tr: 'D4 pini iç çekme dirençli giriştir. Buton D4’ü GND’ye bağladığında D13 söner, bırakıldığında yanar.',
      en: 'Pin D4 is an input with the internal pull-up. D13 goes low while a button connects D4 to GND and high when it is released.',
    },
    pins: ['d4', 'd13'],
    source: `; Arc Labs — sayısal giriş okuma (D4, iç çekme dirençli giriş -> D13)
        ldi   r16, (1 << 5)
        out   DDRB, r16          ; PB5 (D13) çıkış
        sbi   PORTD, 4           ; D4: giriş + iç çekme direnci
loop:   sbic  PIND, 4
        rjmp  one
        cbi   PORTB, 5
        rjmp  loop
one:    sbi   PORTB, 5
        rjmp  loop
`,
  },
  {
    id: 'pwm-d6',
    name: { tr: 'PWM çıkışı (D6, %25 görev oranı)', en: 'PWM output (D6, 25 % duty cycle)' },
    description: {
      tr: 'Timer0 hızlı PWM kipinde D6 pininden 62,5 kHz, %25 görev oranlı kare dalga üretir.',
      en: 'Timer0 in fast PWM mode drives pin D6 with a 62.5 kHz square wave of 25 % duty cycle.',
    },
    pins: ['d6'],
    source: `; Arc Labs — Timer0 hızlı PWM (OC0A = D6), görev oranı (63 + 1) / 256
        ldi   r16, (1 << 6)
        out   DDRD, r16          ; PD6 çıkış
        ldi   r16, 63
        out   OCR0A, r16
        ldi   r16, 0x83          ; COM0A1 | WGM01 | WGM00: hızlı PWM, evirmeyen
        out   TCCR0A, r16
        ldi   r16, 0x01          ; CS00: ön bölücü yok
        out   TCCR0B, r16
idle:   rjmp  idle
`,
  },
  {
    id: 'adc-threshold',
    name: { tr: 'Analog eşik (A0 > 2,5 V ise D13 yanar)', en: 'Analog threshold (D13 on when A0 > 2.5 V)' },
    description: {
      tr: 'A0 gerilimini sürekli ölçer; 2,5 V üzerindeyse D13’ü yüksek yapar. Potansiyometre veya sensör bölücüsüyle denenebilir.',
      en: 'Measures the voltage on A0 continuously and drives D13 high above 2.5 V. Try it with a potentiometer or a sensor divider.',
    },
    pins: ['a0', 'd13'],
    source: `; Arc Labs — ADC eşik karşılaştırma (A0 -> D13)
        ldi   r16, (1 << 5)
        out   DDRB, r16
        ldi   r16, 0x60          ; REFS0 (AVCC) | ADLAR, kanal 0
        sts   ADMUX, r16
loop:   ldi   r16, 0xC7          ; ADEN | ADSC | ön bölücü 128
        sts   ADCSRA, r16
wait:   lds   r17, ADCSRA
        sbrc  r17, 6             ; ADSC temizlenene kadar bekle
        rjmp  wait
        lds   r18, ADCH
        cpi   r18, 128
        brsh  above
        cbi   PORTB, 5
        rjmp  loop
above:  sbi   PORTB, 5
        rjmp  loop
`,
  },
  {
    id: 'traffic-light',
    name: { tr: 'Trafik ışığı (D8 kırmızı, D9 sarı, D10 yeşil)', en: 'Traffic light (D8 red, D9 yellow, D10 green)' },
    description: {
      tr: 'Kırmızı 1 s, kırmızı + sarı 0,25 s, yeşil 1 s, sarı 0,25 s: 2,5 saniyelik çevrim sürekli yinelenir. Bekleme bir alt programdır.',
      en: 'Red 1 s, red + yellow 0.25 s, green 1 s, yellow 0.25 s: the 2.5 second cycle repeats. The delay is a subroutine.',
    },
    pins: ['d8', 'd9', 'd10'],
    source: `; Arc Labs — trafik ışığı (D8 = PB0 kırmızı, D9 = PB1 sarı, D10 = PB2 yeşil)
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
`,
  },
  {
    id: 'binary-counter',
    name: { tr: 'İkili sayıcı (D8–D11, 0,1 s’de bir artar)', en: 'Binary counter (D8-D11, one count every 0.1 s)' },
    description: {
      tr: 'D8–D11 pinlerine bağlı dört LED 0’dan 15’e ikili olarak sayar; D8 en düşük anlamlı bittir.',
      en: 'Four LEDs on pins D8-D11 count from 0 to 15 in binary; D8 is the least significant bit.',
    },
    pins: ['d8', 'd9', 'd10', 'd11'],
    source: `; Arc Labs — 4 bit ikili sayıcı (D8..D11 = PB0..PB3)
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
`,
  },
  {
    id: 'running-light',
    name: { tr: 'Yürüyen ışık (D2–D7)', en: 'Running light (D2-D7)' },
    description: {
      tr: 'D2–D7 pinlerindeki altı LED’den biri yanar; ışık 0,1 saniyede bir yana kayar ve uçlardan geri döner.',
      en: 'One of six LEDs on pins D2-D7 is lit; the light moves one place every 0.1 s and turns round at the ends.',
    },
    pins: ['d2', 'd3', 'd4', 'd5', 'd6', 'd7'],
    source: `; Arc Labs — yürüyen ışık (D2..D7 = PD2..PD7), kaydırma komutlarıyla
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
`,
  },
  {
    id: 'tone-440',
    name: { tr: 'Ton üretme (D6, 440 Hz)', en: 'Tone (D6, 440 Hz)' },
    description: {
      tr: 'Timer0, karşılaştırma eşleşmesinde D6 pinini tersler: 16 MHz / (2 · 256 · 71) = 440,1 Hz. Pasif buzzer ya da hoparlörle dinlenir.',
      en: 'Timer0 toggles pin D6 on compare match: 16 MHz / (2 x 256 x 71) = 440.1 Hz. For a passive buzzer or a speaker.',
    },
    pins: ['d6'],
    source: `; Arc Labs — Timer0 CTC kipinde ton (OC0A = D6): f = 16 MHz / (2 x 256 x (70 + 1)) = 440,1 Hz
        ldi   r16, (1 << 6)
        out   DDRD, r16          ; PD6 çıkış
        ldi   r16, 70
        out   OCR0A, r16
        ldi   r16, 0x42          ; COM0A0 (eşleşmede tersle) | WGM01 (CTC)
        out   TCCR0A, r16
        ldi   r16, 0x04          ; CS02: ön bölücü 256
        out   TCCR0B, r16
idle:   rjmp  idle
`,
  },
  {
    id: 'servo-button',
    name: { tr: 'Servo kontrolü (D9 işaret, D4 buton)', en: 'Servo control (signal D9, button D4)' },
    description: {
      tr: 'Timer1 D9 pininden 20 ms’de bir darbe üretir: buton bırakılmışken 1,0 ms, D4 GND’ye bağlıyken 2,0 ms. Servo iki konum arasında döner.',
      en: 'Timer1 drives pin D9 with one pulse every 20 ms: 1.0 ms while the button is released, 2.0 ms while D4 is connected to GND. The servo turns between two positions.',
    },
    pins: ['d4', 'd9'],
    source: `; Arc Labs — servo işareti (OC1A = D9): Timer1 hızlı PWM, tepe ICR1, ön bölücü 8 (0,5 µs / sayım)
; Periyot (39999 + 1) x 0,5 µs = 20 ms; darbe (OCR1A + 1) x 0,5 µs
        ldi   r16, (1 << 1)
        out   DDRB, r16          ; PB1 (D9) çıkış
        sbi   PORTD, 4           ; D4: giriş + iç çekme direnci
        ldi   r16, high(39999)
        sts   ICR1H, r16
        ldi   r16, low(39999)
        sts   ICR1L, r16
        ldi   r16, 0x82          ; COM1A1 | WGM11
        sts   TCCR1A, r16
        ldi   r16, 0x1A          ; WGM13 | WGM12 | CS11
        sts   TCCR1B, r16
loop:   sbic  PIND, 4
        rjmp  up
        ldi   r17, high(3999)    ; buton basılı: 2,0 ms
        ldi   r16, low(3999)
        rjmp  set
up:     ldi   r17, high(1999)    ; buton bırakılmış: 1,0 ms
        ldi   r16, low(1999)
set:    sts   OCR1AH, r17
        sts   OCR1AL, r16
        rjmp  loop
`,
  },
  {
    id: 'adc-to-pwm',
    name: { tr: 'Analog okuma ile PWM (A0 → D6)', en: 'Analog input to PWM (A0 -> D6)' },
    description: {
      tr: 'A0 gerilimini 8 bit olarak okur ve D6 pinindeki PWM’in görev oranı yapar: potansiyometre LED parlaklığını ayarlar. PWM frekansı 977 Hz.',
      en: 'Reads the voltage on A0 with 8 bits and makes it the duty cycle of the PWM on pin D6: a potentiometer dims an LED. The PWM frequency is 977 Hz.',
    },
    pins: ['a0', 'd6'],
    source: `; Arc Labs — ADC (A0) -> Timer0 hızlı PWM (OC0A = D6), görev oranı (ADCH + 1) / 256
        ldi   r16, (1 << 6)
        out   DDRD, r16          ; PD6 çıkış
        ldi   r16, 0x83          ; COM0A1 | WGM01 | WGM00: hızlı PWM, evirmeyen
        out   TCCR0A, r16
        ldi   r16, 0x03          ; CS01 | CS00: ön bölücü 64 -> 16 MHz / 64 / 256 = 976,6 Hz
        out   TCCR0B, r16
        ldi   r16, 0x60          ; REFS0 (AVCC) | ADLAR, kanal 0
        sts   ADMUX, r16
loop:   ldi   r16, 0xC7          ; ADEN | ADSC | ön bölücü 128
        sts   ADCSRA, r16
wait:   lds   r17, ADCSRA
        sbrc  r17, 6             ; dönüşüm bitene kadar bekle
        rjmp  wait
        lds   r18, ADCH          ; üst 8 bit
        out   OCR0A, r18
        rjmp  loop
`,
  },
];

const files = new Map();
const index = {
  formatVersion: '1.0.0',
  generator: 'scripts/build-example-firmware.mjs (assembler of @notreda/simulation)',
  clockHz: CLOCK_HZ,
  boards: ['arduino-uno', 'arduino-nano'],
  programs: [],
};

for (const program of PROGRAMS) {
  const assembled = assembleAvr(program.source);
  // The image must be readable by the loader the emulator uses.
  const image = parseIntelHex(assembled.hex, { flashBytes: 32768 });
  files.set(`${program.id}.asm`, program.source);
  files.set(`${program.id}.hex`, assembled.hex.endsWith('\n') ? assembled.hex : `${assembled.hex}\n`);
  index.programs.push({
    id: program.id,
    name: program.name,
    description: program.description,
    pins: program.pins,
    hex: `${program.id}.hex`,
    source: `${program.id}.asm`,
    bytes: image.size,
  });
}
files.set('index.json', `${JSON.stringify(index, null, 2)}\n`);

let stale = 0;
await mkdir(outputDir, { recursive: true });
for (const [name, content] of files) {
  const target = path.join(outputDir, name);
  if (check) {
    const current = await readFile(target, 'utf8').catch(() => null);
    if (current !== content) {
      stale += 1;
      console.error(`stale: examples/firmware/${name}`);
    }
  } else {
    await writeFile(target, content, 'utf8');
  }
}
if (check && stale > 0) {
  console.error(`${stale} firmware file(s) differ from their sources. Run: npm run firmware`);
  process.exit(1);
}
console.log(`${check ? 'checked' : 'wrote'} ${files.size} files in examples/firmware (${index.programs.length} programs)`);
