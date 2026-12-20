/**
 * Mikrodenetleyici emülasyonu: Intel HEX yükleyici, AVR çevirici kodlamaları ve
 * ATmega328P (Arduino Uno / Nano) üzerinde GERÇEK aygıt yazılımı yürütme.
 *
 * Bağımsız referanslar:
 *  - Komut kodlamaları: Atmel/Microchip "AVR Instruction Set Manual" işlem kodu
 *    tablolarından elle hesaplanan sözcükler (avr-gcc çıktılarıyla aynı).
 *  - Zamanlama: komut çevrim sayılarından (veri sayfası) elle hesaplanan süreler;
 *    Timer0/Timer1 için ATmega328P veri sayfası frekans formülleri.
 *  - LED akımı: aynı LED'in ideal kaynak + dirençle bağımsız DC çözümü.
 */

import { describe, expect, it } from 'vitest';
import {
  ATMEGA328P_FLASH_BYTES,
  AssemblyError,
  Atmega328p,
  FirmwareError,
  ProjectBuilder,
  assembleAvr,
  parseIntelHex,
  toIntelHex,
} from '../../src/index.ts';
import type { Project, SimulationResult } from '../../src/index.ts';
import {
  adcThresholdSource,
  blinkSource,
  buildHex,
  followInputSource,
  interruptSource,
  pwmSource,
  serialEchoSource,
  timer1ToggleSource,
  uartSource,
} from '../../examples/firmware/sources.ts';
import { diagnosticCodes, edgesTo, levelAt, runDigital, transitions } from '../helpers/digital.ts';
import { codes, recordAccuracy, solveDc, solveTransient } from '../helpers/harness.ts';

const SUITE = 'microcontroller';
/** 16 MHz işlemci çevrimi (s). */
const CYCLE = 62.5e-9;

function words(source: string): number[] {
  return Array.from(assembleAvr(source).words);
}

describe('Intel HEX yükleyici', () => {
  // Elle hesaplanmış kayıt: 4 bayt, adres 0, veri 0C 94 00 00 → toplam 0x04+0x0C+0x94 = 0xA4 → sağlama 0x5C
  const SAMPLE = ':040000000C9400005C\n:00000001FF\n';

  it('geçerli kaydı okur ve yazılmayan baytları 0xFF bırakır', () => {
    const image = parseIntelHex(SAMPLE, { flashBytes: 64 });
    expect(Array.from(image.bytes.subarray(0, 6))).toEqual([0x0c, 0x94, 0x00, 0x00, 0xff, 0xff]);
    expect(image.size).toBe(4);
    expect(image.records).toBe(1);
  });

  it('gidiş-dönüş: üretilen HEX aynı baytlara geri okunur', () => {
    const bytes = new Uint8Array(1000);
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 37 + 11) & 0xff;
    const text = toIntelHex(bytes);
    const image = parseIntelHex(text, { flashBytes: ATMEGA328P_FLASH_BYTES });
    expect(image.size).toBe(1000);
    expect(Array.from(image.bytes.subarray(0, 1000))).toEqual(Array.from(bytes));
    expect(text.trim().endsWith(':00000001FF')).toBe(true);
  });

  it('genişletilmiş doğrusal adres (tür 04) ve CRLF satır sonları', () => {
    // 0x02 + 0x10 + 0x12 + 0x34 = 0x58 → sağlama 0xA8
    const image = parseIntelHex(':020000040000FA\r\n:020010001234A8\r\n:00000001FF\r\n', { flashBytes: 64 });
    expect(image.bytes[0x10]).toBe(0x12);
    expect(image.bytes[0x11]).toBe(0x34);
  });

  it.each([
    ['sağlama toplamı hatalı', ':040000000C9400005D\n:00000001FF\n', /sağlama/],
    ['dosya sonu kaydı eksik', ':040000000C9400005C\n', /dosya sonu/],
    ['":" ile başlamayan kayıt', '040000000C9400005C\n:00000001FF\n', /":"/],
    ['onaltılık olmayan karakter', ':04000000ZZ9400005C\n:00000001FF\n', /onaltılık/],
    ['uzunluk uyuşmazlığı', ':050000000C9400005C\n:00000001FF\n', /uzunluğu/],
    ['program belleği taşması', ':04FFFE000C940000' + 'XX', /./],
    ['veri içermeyen dosya', ':00000001FF\n', /veri içermiyor/],
    ['desteklenmeyen kayıt türü', ':0000000AF6\n:00000001FF\n', /desteklenmeyen/],
  ])('reddeder: %s', (_name, text, pattern) => {
    expect(() => parseIntelHex(text, { flashBytes: 32768 })).toThrow(FirmwareError);
    expect(() => parseIntelHex(text, { flashBytes: 32768 })).toThrow(pattern);
  });

  it('adres sınırı ve metin boyutu sınırı uygulanır', () => {
    // Adres 0x0040, 4 bayt: 64 baytlık belleğin dışında. Sağlama: 0x04+0x40+0x0C+0x94 = 0xE4 → 0x1C
    expect(() => parseIntelHex(':040040000C9400001C\n:00000001FF\n', { flashBytes: 64 })).toThrow(/sınırını aşıyor/);
    expect(() => parseIntelHex(SAMPLE, { flashBytes: 64, maxTextBytes: 8 })).toThrow(/çok büyük/);
  });
});

describe('AVR çevirici: komut kodlamaları (AVR Instruction Set Manual)', () => {
  it.each<[string, number[]]>([
    ['ldi r16, 0x20', [0xe200]],
    ['ldi r24, 0xFF', [0xef8f]],
    ['out 0x04, r16', [0xb904]],
    ['out DDRB, r16', [0xb904]],
    ['in r16, 0x3f', [0xb70f]],
    ['sbi 0x05, 5', [0x9a2d]],
    ['cbi PORTB, 5', [0x982d]],
    ['sbic PIND, 4', [0x994c]],
    ['sbis PIND, 4', [0x9b4c]],
    ['sbrs r24, 5', [0xff85]],
    ['sbrc r17, 6', [0xfd16]],
    ['dec r24', [0x958a]],
    ['inc r16', [0x9503]],
    ['com r16', [0x9500]],
    ['neg r16', [0x9501]],
    ['swap r16', [0x9502]],
    ['asr r16', [0x9505]],
    ['lsr r16', [0x9506]],
    ['ror r16', [0x9507]],
    ['push r16', [0x930f]],
    ['pop r16', [0x910f]],
    ['sbiw r24, 1', [0x9701]],
    ['adiw r24, 1', [0x9601]],
    ['eor r1, r1', [0x2411]],
    ['add r24, r25', [0x0f89]],
    ['adc r16, r17', [0x1f01]],
    ['sub r16, r17', [0x1b01]],
    ['sbc r16, r17', [0x0b01]],
    ['and r16, r17', [0x2301]],
    ['or r16, r17', [0x2b01]],
    ['cp r16, r17', [0x1701]],
    ['cpc r16, r17', [0x0701]],
    ['mov r16, r17', [0x2f01]],
    ['cpi r17, 0', [0x3010]],
    ['subi r16, 1', [0x5001]],
    ['sbci r16, 1', [0x4001]],
    ['andi r16, 0x0F', [0x700f]],
    ['ori r16, 0x80', [0x6800]],
    ['lsl r16', [0x0f00]],
    ['rol r16', [0x1f00]],
    ['clr r16', [0x2700]],
    ['tst r16', [0x2300]],
    ['ser r16', [0xef0f]],
    ['jmp 0', [0x940c, 0x0000]],
    ['call 0x100', [0x940e, 0x0100]],
    ['lds r24, 0xC0', [0x9180, 0x00c0]],
    ['sts 0xC6, r24', [0x9380, 0x00c6]],
    ['lpm r17, Z+', [0x9115]],
    ['lpm r16, Z', [0x9104]],
    ['ld r16, X', [0x910c]],
    ['ld r16, X+', [0x910d]],
    ['st X, r16', [0x930c]],
    ['st X+, r16', [0x930d]],
    ['ret', [0x9508]],
    ['reti', [0x9518]],
    ['sei', [0x9478]],
    ['cli', [0x94f8]],
    ['nop', [0x0000]],
    ['sleep', [0x9588]],
    ['wdr', [0x95a8]],
  ])('%s', (source, expected) => {
    expect(words(source)).toEqual(expected);
  });

  it('göreli atlama ve dallanmalar', () => {
    expect(words('self: rjmp self')).toEqual([0xcfff]);
    expect(words('l: dec r24\n brne l')).toEqual([0x958a, 0xf7f1]);
    expect(words('rjmp fwd\n nop\n nop\nfwd: nop')).toEqual([0xc002, 0, 0, 0]);
    expect(words('rcall sub\n nop\nsub: ret')).toEqual([0xd001, 0, 0x9508]);
    // Hedef bir sonraki komut (k = 0): yalnızca işlem kodu bitleri kalır.
    const zero = (mnemonic: string): number => words(`${mnemonic} next\nnext: nop`)[0] as number;
    expect(['breq', 'brne', 'brcs', 'brlo', 'brcc', 'brsh', 'brmi', 'brpl', 'brlt', 'brge'].map(zero)).toEqual([
      0xf001, 0xf401, 0xf000, 0xf000, 0xf400, 0xf400, 0xf002, 0xf402, 0xf004, 0xf404,
    ]);
  });

  it('yönergeler: .equ, .org, .db, ifadeler ve etiketler', () => {
    const result = assembleAvr('.equ VALUE = (1 << 5) | 3\n ldi r16, VALUE\n.org 4\ndata: .db "AB", 10, 0\n ldi r17, low(data * 2)');
    expect(result.words[0]).toBe(0xe203);
    expect(result.symbols.get('data')).toBe(4);
    // Baytlar küçük uçlu sözcüklere paketlenir: 'A' 'B' | 10 0
    expect(Array.from(result.bytes.subarray(8, 12))).toEqual([0x41, 0x42, 10, 0]);
    expect(result.words[6]).toBe(0xe018);
    expect(parseIntelHex(result.hex, { flashBytes: ATMEGA328P_FLASH_BYTES }).size).toBe(14);
  });

  it.each([
    ['bilinmeyen komut', 'foo r1, r2'],
    ['tanımsız simge', 'ldi r16, UNKNOWN_SYMBOL'],
    ['ldi için geçersiz kaydedici (r0–r15)', 'ldi r3, 1'],
    ['erim dışı dallanma', `breq far\n${' nop\n'.repeat(100)}far: nop`],
    ['G/Ç adresi erim dışı', 'sbi 0x40, 1'],
    ['yinelenen etiket', 'a: nop\na: nop'],
  ])('hata: %s', (_name, source) => {
    expect(() => assembleAvr(source)).toThrow(AssemblyError);
  });
});

describe('ATmega328P çekirdeği (doğrudan)', () => {
  it('program yükler, çevrim bütçesine uyar ve bacak değişikliklerini çevrim damgasıyla bildirir', () => {
    const mcu = new Atmega328p();
    mcu.loadProgram(assembleAvr(blinkSource(10)).bytes);
    expect(mcu.runUntil(1_000_000, 100)).toBeLessThanOrEqual(102);
    const executed = mcu.cpu.cycles;
    expect(executed).toBeGreaterThanOrEqual(100);
    // DDRB yazımı (çevrim 1) → çıkış alçak; ilk sbi (çevrim 2) → yüksek; sonra her 45 çevrimde tersleme.
    const pb5 = mcu.changes.filter((change) => change.port === 'B' && change.bit === 5);
    expect(pb5.slice(0, 4).map((change) => change.drive)).toEqual(['low', 'high', 'low', 'high']);
    expect((pb5[2] as { cycle: number }).cycle - (pb5[1] as { cycle: number }).cycle).toBe(4 * 10 + 5);
    expect(mcu.drive('B', 5)).toBe(pb5[pb5.length - 1]?.drive);
  });

  it('program yokken yürütmez; program sayacı gerçek aygıttaki gibi 14 bite sarılır', () => {
    const empty = new Atmega328p();
    expect(empty.runUntil(1000, 1000)).toBe(0);
    // Silinmiş bellek (0xFFFF) boyunca ilerleyen program sayacı belleğin sonunda başa sarar.
    const erased = new Atmega328p();
    erased.loadProgram(new Uint8Array([0x00, 0x00]));
    expect(erased.runUntil(100_000, 100_000)).toBeGreaterThanOrEqual(100_000);
    expect(erased.fault).toBeNull();
    expect(erased.cpu.pc).toBeLessThan(ATMEGA328P_FLASH_BYTES / 2);
    // jmp 0x5000: 14 bitlik program sayacında 0x1000 adresine gider; orada D13 yüksek yapılır.
    const program = new Uint16Array(0x1003);
    program.set([0x940c, 0x5000], 0);
    program.set(assembleAvr('sbi DDRB, 5\n sbi PORTB, 5\nself: rjmp self').words, 0x1000);
    const mcu = new Atmega328p();
    mcu.loadProgram(new Uint8Array(program.buffer));
    mcu.runUntil(100, 100);
    expect(mcu.fault).toBeNull();
    expect(mcu.drive('B', 5)).toBe('high');
  });

  it('emülatör çekirdeğinden gelen beklenmeyen hata yürütmeyi durdurur ve bildirilir', () => {
    const mcu = new Atmega328p();
    mcu.loadProgram(assembleAvr('lds r16, 0x0100\nself: rjmp self').bytes);
    mcu.cpu.readHooks[0x0100] = () => {
      throw new Error('sınama hatası');
    };
    mcu.runUntil(100, 100);
    expect(mcu.fault).toMatch(/sınama hatası/);
    expect(mcu.runUntil(1000, 100)).toBe(0);
  });

  it('sıfırlama program belleğini korur, kaydedicileri ve zamanlayıcıları açılış durumuna getirir', () => {
    const mcu = new Atmega328p();
    mcu.loadProgram(assembleAvr(pwmSource(63)).bytes);
    mcu.runUntil(5000, 5000);
    expect(mcu.cpu.data[0x44]).toBe(0x83); // TCCR0A
    const cycles = mcu.cpu.cycles;
    mcu.reset();
    expect(mcu.cpu.pc).toBe(0);
    expect(mcu.cpu.data[0x44]).toBe(0);
    expect(mcu.cpu.cycles).toBe(cycles);
    expect(mcu.drive('D', 6)).toBe('input');
    expect(mcu.cpu.progMem[0]).toBe(0xe400);
    expect(() => new Atmega328p(0)).toThrow(RangeError);
    expect(() => mcu.loadProgram(new Uint8Array(ATMEGA328P_FLASH_BYTES + 2))).toThrow(RangeError);
  });
});

function board(firmware: string | null, extra: (builder: ProjectBuilder) => ProjectBuilder = (b) => b, parameters: Record<string, string | number> = {}): Project {
  const params: Record<string, string | number> = { ...parameters };
  if (firmware !== null) params.firmware = firmware;
  return extra(new ProjectBuilder('mcu').add('U1', 'arduino-uno', params).add('P13', 'logic-probe').connect('d13', ['U1.D13', 'P13.in'])).build();
}

function stateOf(result: SimulationResult, componentId = 'U1'): Record<string, string | number | boolean> {
  const component = result.components[componentId];
  if (component === undefined) throw new Error(`Bileşen sonucu yok: ${componentId}`);
  return component.state;
}

describe('Arduino Uno: aygıt yazılımı yürütme (sayısal analiz)', () => {
  it('D13 yanıp sönme: kenar aralığı komut çevrim sayılarından hesaplanan değere tam eşit', async () => {
    const result = await runDigital(board(buildHex(blinkSource(2000))), 5e-3);
    expect(result.status).toBe('completed');
    expect(result.analysis).toBe('digital');
    const list = transitions(result, 'd13');
    // t=0: giriş (Z); çevrim 1: DDRB → çıkış alçak; çevrim 2: ilk tersleme.
    expect(list.slice(0, 3).map((entry) => entry.level)).toEqual(['Z', 'L', 'H']);
    recordAccuracy(SUITE, 'DDRB yazımı: D13 çıkış alçak anı', 1 * CYCLE, (list[1] as { time: number }).time, { absolute: 1e-12, unit: 's', source: 'ldi = 1 çevrim (AVR komut kümesi)' });
    recordAccuracy(SUITE, 'İlk D13 yükselen kenarı', 2 * CYCLE, (list[2] as { time: number }).time, { absolute: 1e-12, unit: 's', source: 'ldi + out = 2 çevrim' });
    const expected = (4 * 2000 + 5) * CYCLE; // 500,3125 µs
    expect(list.length).toBeGreaterThanOrEqual(11);
    let worst = 0;
    for (let i = 3; i < list.length; i++) {
      worst = Math.max(worst, Math.abs((list[i] as { time: number }).time - (list[i - 1] as { time: number }).time - expected));
    }
    recordAccuracy(SUITE, 'Yanıp sönme kenar aralığı (DELAY=2000) en büyük sapma', 0, worst, { absolute: 1e-12, unit: 's', source: '(4·DELAY + 5) çevrim × 62,5 ns' });
    expect(stateOf(result).running).toBe(true);
    expect(result.digitalNodeLevels?.d13).toMatch(/[LH]/);
  });

  it('farklı gecikme sabiti farklı periyot verir (önceden tanımlı canlandırma değil)', async () => {
    const result = await runDigital(board(buildHex(blinkSource(500))), 1.5e-3);
    const rising = edgesTo(result, 'd13', 'H');
    expect(rising.length).toBeGreaterThanOrEqual(5);
    recordAccuracy(SUITE, 'Yanıp sönme periyodu (DELAY=500)', 2 * (4 * 500 + 5) * CYCLE, (rising[2] as number) - (rising[1] as number), { absolute: 1e-12, unit: 's', source: '2·(4·DELAY + 5) çevrim × 62,5 ns' });
  });

  it('saat frekansı parametresi zamanlamayı ölçekler (8 MHz)', async () => {
    const result = await runDigital(board(buildHex(blinkSource(500)), (b) => b, { clockFrequency: 8e6 }), 2e-3);
    const rising = edgesTo(result, 'd13', 'H');
    recordAccuracy(SUITE, 'Yanıp sönme periyodu (8 MHz)', 2 * (4 * 500 + 5) * 125e-9, (rising[2] as number) - (rising[1] as number), { absolute: 1e-12, unit: 's', source: '2·(4·DELAY + 5) çevrim × 125 ns' });
  });

  it('Timer0 hızlı PWM (D6): 62,5 kHz ve görev oranı (OCR0A + 1)/256', async () => {
    for (const compare of [63, 191]) {
      const project = new ProjectBuilder('pwm').add('U1', 'arduino-uno', { firmware: buildHex(pwmSource(compare)) }).add('P6', 'logic-probe').connect('d6', ['U1.D6', 'P6.in']).build();
      const result = await runDigital(project, 200e-6);
      const rising = edgesTo(result, 'd6', 'H');
      const falling = edgesTo(result, 'd6', 'L').filter((time) => time > (rising[0] as number));
      expect(rising.length).toBeGreaterThanOrEqual(10);
      const period = (rising[5] as number) - (rising[4] as number);
      const high = (falling.find((time) => time > (rising[4] as number)) as number) - (rising[4] as number);
      recordAccuracy(SUITE, `Timer0 PWM periyodu (OCR0A=${compare})`, 256 * CYCLE, period, { absolute: 1e-12, unit: 's', source: 'f = f_clk / (N·256), N = 1 (ATmega328P veri sayfası)' });
      recordAccuracy(SUITE, `Timer0 PWM görev oranı (OCR0A=${compare})`, (compare + 1) / 256, high / period, { absolute: 1e-9, source: '(OCR0A + 1)/256 (evirmeyen hızlı PWM)' });
    }
  });

  it('hızlı PWM, ön bölücü 8: görev oranı her OCR0A değerinde (OCR0A + 1)/256; uç değerler veri sayfasındaki gibi', async () => {
    // avr8js karşılaştırma çıkışını sayaç OCR'ye ULAŞTIĞI an değiştirir (görev oranı OCR/256). Gerçek aygıtta çıkış
    // bir sonraki zamanlayıcı saatinde değişir: OCR = 0 bir sayımlık iğne, OCR = 255 sürekli yüksek çıkış verir.
    const source = (compare: number, mode: number): string => `
        ldi   r16, (1 << 6)
        out   DDRD, r16
        ldi   r16, ${compare}
        out   OCR0A, r16
        ldi   r16, ${mode}
        out   TCCR0A, r16
        ldi   r16, 0x02          ; CS01: ön bölücü 8
        out   TCCR0B, r16
idle:   rjmp  idle
`;
    const measure = async (compare: number, mode = 0x83): Promise<{ period: number; high: number; rising: number[]; falling: number[] }> => {
      const project = new ProjectBuilder('pwm8').add('U1', 'arduino-uno', { firmware: buildHex(source(compare, mode)) }).add('P6', 'logic-probe').connect('d6', ['U1.D6', 'P6.in']).build();
      const result = await runDigital(project, 1.2e-3);
      const rising = edgesTo(result, 'd6', 'H');
      const falling = edgesTo(result, 'd6', 'L').filter((time) => time > (rising[0] ?? 0));
      const start = rising[3] as number;
      return { period: (rising[4] as number) - start, high: (falling.find((time) => time > start) as number) - start, rising, falling };
    };
    const tick = 8 * CYCLE;
    for (const compare of [0, 1, 63, 128, 200, 254]) {
      const measured = await measure(compare);
      recordAccuracy(SUITE, `Timer0 PWM (ön bölücü 8) periyodu (OCR0A=${compare})`, 256 * tick, measured.period, { absolute: 1e-12, unit: 's', source: 'f = f_clk / (8·256)' });
      // Kenarlar komut sınırlarında damgalanır: en çok 2 işlemci çevrimi (bir sayımın çeyreği) kayabilir.
      recordAccuracy(SUITE, `Timer0 PWM (ön bölücü 8) yüksek süre (OCR0A=${compare})`, (compare + 1) * tick, measured.high, { absolute: 2.1 * CYCLE, unit: 's', source: '(OCR0A + 1) zamanlayıcı saati (evirmeyen hızlı PWM, ATmega328P veri sayfası)' });
    }
    // OCR0A = 255 (TOP): çıkış sürekli yüksek; ilk yükselişten sonra hiç düşmez.
    const full = await measure(255);
    expect(full.rising.length).toBe(1);
    expect(full.falling).toHaveLength(0);
    // Eviren kip (COM0A = 3): çıkış eşleşmede yükselir, tabanda düşer → alçak süre (OCR0A + 1) saat.
    const inverted = await measure(63, 0xc3);
    recordAccuracy(SUITE, 'Timer0 eviren PWM (ön bölücü 8) yüksek süre (OCR0A=63)', (256 - 64) * tick, inverted.high, { absolute: 2.1 * CYCLE, unit: 's', source: '(255 − OCR0A) zamanlayıcı saati (eviren hızlı PWM)' });
  });

  it('Timer1 hızlı PWM (tepe ICR1): servo darbesi (OCR1A + 1) sayım, periyot (ICR1 + 1) sayım', async () => {
    const source = `
        ldi   r16, (1 << 1)
        out   DDRB, r16          ; PB1 (D9) çıkış
        ldi   r16, high(39999)
        sts   ICR1H, r16
        ldi   r16, low(39999)
        sts   ICR1L, r16
        ldi   r16, high(2999)
        sts   OCR1AH, r16
        ldi   r16, low(2999)
        sts   OCR1AL, r16
        ldi   r16, 0x82          ; COM1A1 | WGM11
        sts   TCCR1A, r16
        ldi   r16, 0x1A          ; WGM13 | WGM12 | CS11 (ön bölücü 8)
        sts   TCCR1B, r16
idle:   rjmp  idle
`;
    const project = new ProjectBuilder('servo-pwm').add('U1', 'arduino-uno', { firmware: buildHex(source) }).add('P9', 'logic-probe').connect('d9', ['U1.D9', 'P9.in']).build();
    const result = await runDigital(project, 70e-3);
    const rising = edgesTo(result, 'd9', 'H');
    const falling = edgesTo(result, 'd9', 'L');
    const start = rising[1] as number;
    recordAccuracy(SUITE, 'Timer1 PWM periyodu (ICR1 = 39999, ön bölücü 8)', 0.02, (rising[2] as number) - start, { absolute: 1e-12, unit: 's', source: '(ICR1 + 1)·8 / f_clk = 20 ms' });
    recordAccuracy(SUITE, 'Timer1 PWM darbe genişliği (OCR1A = 2999)', 1.5e-3, (falling.find((time) => time > start) as number) - start, { absolute: 2.1 * CYCLE, unit: 's', source: '(OCR1A + 1)·8 / f_clk = 1,5 ms' });
  });

  it('Timer1 CTC (D9): OC1A tersleme frekansı f_clk / (2·N·(1 + OCR1A))', async () => {
    const project = new ProjectBuilder('ctc').add('U1', 'arduino-uno', { firmware: buildHex(timer1ToggleSource(999)) }).add('P9', 'logic-probe').connect('d9', ['U1.D9', 'P9.in']).build();
    const result = await runDigital(project, 5e-3);
    const rising = edgesTo(result, 'd9', 'H');
    expect(rising.length).toBeGreaterThanOrEqual(4);
    recordAccuracy(SUITE, 'Timer1 CTC periyodu (OCR1A=999, N=8)', 2 * 8 * 1000 * CYCLE, (rising[3] as number) - (rising[2] as number), { absolute: 1e-12, unit: 's', source: 'f = f_clk / (2·N·(1 + OCR1A)) (veri sayfası)' });
  });

  it('USART0: gönderilen metin bileşen durumunda raporlanır', async () => {
    const result = await runDigital(board(buildHex(uartSource('NOTREDA'))), 12e-3);
    expect(result.status).toBe('completed');
    expect(stateOf(result).serialOutput).toBe('NOTREDA\n');
    expect(stateOf(result).serialBytes).toBe(8);
  });

  it('USART0 alma: serialInput ile verilen baytlar aygıt yazılımınca işlenip geri gönderilir', async () => {
    const result = await runDigital(board(buildHex(serialEchoSource)), 12e-3, {
      events: [{ time: 1e-3, componentId: 'U1', state: { serialInput: 'abc' } }],
    });
    expect(stateOf(result).serialOutput).toBe('bcd');
  });

  it('INT0 dış kesmesi: D2 yükselen kenarı D13 bacağını eşzamanlama aralığı içinde tersler', async () => {
    const project = board(buildHex(interruptSource), (b) => b.add('CLK', 'clock-source', { frequency: 2000, delay: 100e-6 }).connect('d2', ['CLK.out', 'U1.D2']));
    const result = await runDigital(project, 3e-3);
    const clockRising = edgesTo(result, 'd2', 'H');
    const toggles = transitions(result, 'd13').filter((entry) => entry.time > 50e-6);
    expect(clockRising.length).toBeGreaterThanOrEqual(5);
    expect(toggles.length).toBe(clockRising.length);
    let worst = 0;
    for (let i = 0; i < clockRising.length; i++) {
      const latency = (toggles[i] as { time: number }).time - (clockRising[i] as number);
      expect(latency).toBeGreaterThan(0);
      worst = Math.max(worst, latency);
    }
    // Giriş örnekleme gecikmesi ≤ eşzamanlama aralığı (20 µs) + kesme yanıtı (birkaç çevrim).
    recordAccuracy(SUITE, 'INT0 → D13 en büyük gecikme (üst sınır 21 µs)', 0, worst, { absolute: 21e-6, unit: 's', source: 'eşzamanlama aralığı 20 µs + kesme yanıtı ≤ 1 µs' });
    // Düşen kenarlar kesme üretmez: tersleme sayısı yalnızca yükselen kenar sayısına eşittir.
    expect(edgesTo(result, 'd2', 'L').length).toBeGreaterThanOrEqual(5);
  });

  it('eşzamanlama aralığı küçültülünce giriş gecikmesi küçülür', async () => {
    const project = board(buildHex(interruptSource), (b) => b.add('CLK', 'clock-source', { frequency: 2000, delay: 100e-6 }).connect('d2', ['CLK.out', 'U1.D2']), { syncInterval: 1e-6 });
    const result = await runDigital(project, 1.5e-3);
    const clockRising = edgesTo(result, 'd2', 'H');
    const toggles = transitions(result, 'd13').filter((entry) => entry.time > 50e-6);
    const latency = (toggles[0] as { time: number }).time - (clockRising[0] as number);
    expect(latency).toBeGreaterThan(0);
    expect(latency).toBeLessThan(2e-6);
  });

  it('iç çekme dirençli giriş: boşta H okunur, dış sürücü alçağa çekince L okunur', async () => {
    const project = board(buildHex(followInputSource), (b) => b.add('S1', 'logic-input', { level: 'Z' }).connect('d4', ['S1.out', 'U1.D4']));
    const result = await runDigital(project, 600e-6, {
      events: [
        { time: 200e-6, componentId: 'S1', state: { level: 'L' } },
        { time: 400e-6, componentId: 'S1', state: { level: 'Z' } },
      ],
    });
    expect(result.status).toBe('completed');
    // İç çekme direnci zayıf sürücüdür: düğüm H olur, güçlü L sürücüsü onu yener.
    expect(levelAt(result, 'd4', 150e-6)).toBe('H');
    expect(levelAt(result, 'd13', 150e-6)).toBe('H');
    expect(levelAt(result, 'd4', 300e-6)).toBe('L');
    expect(levelAt(result, 'd13', 300e-6)).toBe('L');
    expect(levelAt(result, 'd13', 550e-6)).toBe('H');
    expect(diagnosticCodes(result)).not.toContain('DIGITAL_CONFLICT');
  });

  it('RESET alçakken işlemci durur ve bacaklar yüksek empedansa geçer; bırakılınca program baştan başlar', async () => {
    const project = board(buildHex(blinkSource(500)), (b) => b.add('RST', 'logic-input', { level: 'H' }).connect('rst', ['RST.out', 'U1.RESET']));
    const result = await runDigital(project, 3e-3, {
      events: [
        { time: 1e-3, componentId: 'RST', state: { level: 'L' } },
        { time: 2e-3, componentId: 'RST', state: { level: 'H' } },
      ],
    });
    expect(levelAt(result, 'd13', 1.5e-3)).toBe('Z');
    const during = transitions(result, 'd13').filter((entry) => entry.time > 1.03e-3 && entry.time < 2e-3);
    expect(during.length).toBe(0);
    const after = transitions(result, 'd13').filter((entry) => entry.time >= 2e-3);
    // Yeniden başlatma: çıkış alçak (1 çevrim), ilk yükselen kenar (2 çevrim), sonra 2005 çevrimde bir tersleme.
    expect(after.slice(0, 3).map((entry) => entry.level)).toEqual(['L', 'H', 'L']);
    expect((after[0] as { time: number }).time - 2e-3).toBeLessThan(21e-6);
    recordAccuracy(SUITE, 'Sıfırlama sonrası ilk kenar aralığı', (4 * 500 + 5) * CYCLE, (after[2] as { time: number }).time - (after[1] as { time: number }).time, { absolute: 1e-12, unit: 's', source: '(4·DELAY + 5) çevrim × 62,5 ns' });
  });

  it('kart üzerindeki sıfırlama düğmesi: basılıyken işlemci durur, bırakılınca program baştan başlar', async () => {
    // RESET başlık bacağı boştadır: sıfırlama yalnızca düğmeden ("resetPressed" durum alanı) gelir.
    const result = await runDigital(board(buildHex(blinkSource(500))), 3e-3, {
      events: [
        { time: 1e-3, componentId: 'U1', state: { resetPressed: true } },
        { time: 2e-3, componentId: 'U1', state: { resetPressed: false } },
      ],
    });
    expect(result.status).toBe('completed');
    // Düğmeden önce program çalışır: ilk milisaniyede 2005 çevrimde bir (125,3 µs) kenar vardır.
    const before = transitions(result, 'd13').filter((entry) => entry.time < 1e-3);
    expect(before.length).toBeGreaterThanOrEqual(8);
    // Basılıyken bacak yüksek empedanstadır ve (eşzamanlama aralığı geçtikten sonra) hiç kenar yoktur.
    expect(levelAt(result, 'd13', 1.5e-3)).toBe('Z');
    const during = transitions(result, 'd13').filter((entry) => entry.time > 1.03e-3 && entry.time < 2e-3);
    expect(during.length).toBe(0);
    // Bırakılınca program ilk komuttan başlar: çıkış alçak (1 çevrim), ilk yükselen kenar (2 çevrim).
    const after = transitions(result, 'd13').filter((entry) => entry.time >= 2e-3);
    expect(after.slice(0, 3).map((entry) => entry.level)).toEqual(['L', 'H', 'L']);
    expect((after[0] as { time: number }).time - 2e-3).toBeLessThan(21e-6);
    recordAccuracy(SUITE, 'Sıfırlama düğmesi bırakıldıktan sonra ilk kenar aralığı', (4 * 500 + 5) * CYCLE, (after[2] as { time: number }).time - (after[1] as { time: number }).time, { absolute: 1e-12, unit: 's', source: '(4·DELAY + 5) çevrim × 62,5 ns' });
    expect(stateOf(result).inReset).toBe(false);
    expect(stateOf(result).running).toBe(true);
  });

  it('sıfırlama düğmesi basılı başlatılırsa program hiç çalışmaz; düğme basılı kaldıkça durum "sıfırlamada"dır', async () => {
    const held = await runDigital(board(buildHex(blinkSource(500)), (b) => b, { resetPressed: 1 }), 2e-3);
    expect(transitions(held, 'd13').filter((entry) => entry.level !== 'Z').length).toBe(0);
    expect(stateOf(held).inReset).toBe(true);
    expect(stateOf(held).running).toBe(false);
    expect(stateOf(held).cycles).toBe(0);
    // Aynı başlangıçtan düğme bırakılınca program çalışmaya başlar.
    const released = await runDigital(board(buildHex(blinkSource(500)), (b) => b, { resetPressed: 1 }), 2e-3, {
      events: [{ time: 1e-3, componentId: 'U1', state: { resetPressed: false } }],
    });
    expect(transitions(released, 'd13').filter((entry) => entry.time < 1e-3 && entry.level !== 'Z').length).toBe(0);
    expect(edgesTo(released, 'd13', 'H').filter((time) => time >= 1e-3).length).toBeGreaterThanOrEqual(3);
    expect(stateOf(released).inReset).toBe(false);
  });

  it('sıfırlama düğmesi daha önce alınmış seri veriyi yeniden göndermez', async () => {
    // Yankı yazılımı aldığı her baytı bir artırıp geri yollar. "abc" bir kez verilir; ardından
    // düğmeye basılıp bırakılır. Seri çıkışta yalnızca ilk yanıt bulunmalıdır.
    const result = await runDigital(board(buildHex(serialEchoSource)), 16e-3, {
      events: [
        { time: 1e-3, componentId: 'U1', state: { serialInput: 'abc' } },
        { time: 9e-3, componentId: 'U1', state: { resetPressed: true } },
        { time: 10e-3, componentId: 'U1', state: { resetPressed: false } },
      ],
    });
    expect(stateOf(result).serialOutput).toBe('bcd');
    expect(stateOf(result).inReset).toBe(false);
  });

  it('Arduino Nano aynı çekirdeği kullanır', async () => {
    const project = new ProjectBuilder('nano').add('U1', 'arduino-nano', { firmware: buildHex(blinkSource(500)) }).add('P13', 'logic-probe').connect('d13', ['U1.D13', 'P13.in']).build();
    const result = await runDigital(project, 1e-3);
    const rising = edgesTo(result, 'd13', 'H');
    expect((rising[2] as number) - (rising[1] as number)).toBeCloseTo(2 * 2005 * CYCLE, 12);
  });

  it('aygıt yazılımı verilmezse uyarı verir ve bacaklar yüksek empedansta kalır', async () => {
    const result = await runDigital(board(null), 1e-3);
    expect(result.status).toBe('completed');
    expect(diagnosticCodes(result)).toContain('MCU_FIRMWARE_MISSING');
    expect(transitions(result, 'd13').every((entry) => entry.level === 'Z')).toBe(true);
    expect(stateOf(result).running).toBe(false);
  });

  it('bozuk Intel HEX hata tanılaması üretir (sağlama toplamı)', async () => {
    const result = await runDigital(board(':040000000C9400005D\n:00000001FF\n'), 1e-3);
    const diagnostic = result.diagnostics.find((entry) => entry.code === 'MCU_FIRMWARE_INVALID');
    expect(diagnostic?.severity).toBe('error');
    expect(diagnostic?.componentIds).toEqual(['U1']);
    expect(diagnostic?.message).toMatch(/sağlama/);
    expect(result.status).toBe('failed');
  });

  it('çevrim sınırı (maxMcuCycles) yürütmeyi durdurur ve uyarı üretir', async () => {
    const result = await runDigital(board(buildHex(blinkSource(500))), 5e-3, { limits: { maxMcuCycles: 10_000 } });
    expect(diagnosticCodes(result)).toContain('MCU_CYCLE_LIMIT');
    const list = transitions(result, 'd13');
    // 10 000 çevrim = 625 µs: yalnızca ilk birkaç kenar oluşur.
    expect((list[list.length - 1] as { time: number }).time).toBeLessThan(10_100 * CYCLE);
    expect(stateOf(result).cycles).toBeLessThanOrEqual(10_002);
    expect(stateOf(result).running).toBe(false);
  });

});

describe('Arduino Uno: karma sinyal (analog devreyle birlikte)', () => {
  function ledBoard(firmware: string, a0: number): Project {
    return new ProjectBuilder('uno-led')
      .add('U1', 'arduino-uno', { firmware })
      .add('VA', 'dc-voltage-source', { voltage: a0 })
      .add('R1', 'resistor', { resistance: 220 })
      .add('D1', 'led', { color: 'red' })
      .connect('a0', ['VA.pos', 'U1.A0'])
      .connect('d13', ['U1.D13', 'R1.a'])
      .connect('led', ['R1.b', 'D1.anode'])
      .ground(['VA.neg', 'U1.GND', 'D1.cathode'])
      .build();
  }

  it('ADC eşik yazılımı: A0 > 2,5 V iken D13 yüksek ve LED akımı bağımsız DC çözümüyle uyuşur', () => {
    const solution = solveTransient(ledBoard(buildHex(adcThresholdSource), 3.2), { stopTime: 2e-3 }, {
      probes: [
        { kind: 'node-voltage', nodeId: 'd13', id: 'd13' },
        { kind: 'component-current', componentId: 'D1', pinId: 'anode', id: 'iled' },
      ],
    });
    expect(solution.output.ok).toBe(true);
    // Bağımsız referans: 5 V ideal kaynak + (0,2 Ω besleme seri direnci + 25 Ω çıkış direnci + 220 Ω) + aynı LED.
    const reference = solveDc(
      new ProjectBuilder('ref')
        .add('V1', 'dc-voltage-source', { voltage: 5 })
        .add('R1', 'resistor', { resistance: 245.2 })
        .add('D1', 'led', { color: 'red' })
        .connect('a', ['V1.pos', 'R1.a'])
        .connect('b', ['R1.b', 'D1.anode'])
        .ground(['V1.neg', 'D1.cathode'])
        .build(),
    );
    const expected = reference.i('D1', 'anode');
    expect(expected).toBeGreaterThan(8e-3);
    expect(expected).toBeLessThan(15e-3);
    recordAccuracy(SUITE, 'D13 üzerinden LED akımı (aygıt yazılımı çıkışı yüksek)', expected, solution.at('iled', 1.9e-3), { relative: 1e-4, unit: 'A', source: 'ideal 5 V + 245,2 Ω + aynı LED modeli (DC)' });
    expect(solution.at('d13', 1.9e-3)).toBeGreaterThan(4.5);
  });

  it('ADC eşik yazılımı: A0 < 2,5 V iken D13 alçak ve LED sönük', () => {
    const solution = solveTransient(ledBoard(buildHex(adcThresholdSource), 1.8), { stopTime: 2e-3 }, {
      probes: [
        { kind: 'node-voltage', nodeId: 'd13', id: 'd13' },
        { kind: 'component-current', componentId: 'D1', pinId: 'anode', id: 'iled' },
      ],
    });
    expect(solution.output.ok).toBe(true);
    expect(Math.abs(solution.at('d13', 1.9e-3))).toBeLessThan(0.05);
    expect(Math.abs(solution.at('iled', 1.9e-3))).toBeLessThan(1e-6);
  });

  it('ADC ölçümü besleme gerilimine oranlıdır: yük altında düşen 5 V rayı bölücünün okumasını değiştirmez', () => {
    // 5V bacağından beslenen bölücü: oran 10 kΩ / 19,9 kΩ = 0,5025 → sayı = 514 → üst 8 bit 128 → D13 yüksek.
    // Aynı raya bağlı 20 Ω'luk yük rayı 5 V · 20 / 20,2 = 4,95 V'a düşürür. Sabit 5,000 V referansla okuma
    // 4,95 · 0,5025 / 5 · 1024 = 509 → 127 olur ve D13 yanlışlıkla alçak kalırdı.
    const project = new ProjectBuilder('uno-ratiometric')
      .add('U1', 'arduino-uno', { firmware: buildHex(adcThresholdSource) })
      .add('RA', 'resistor', { resistance: 9900 })
      .add('RB', 'resistor', { resistance: 10_000 })
      .add('RLOAD', 'resistor', { resistance: 20 })
      .add('P13', 'resistor', { resistance: 100_000 })
      .connect('rail', ['U1.5V', 'RA.a', 'RLOAD.a'])
      .connect('a0', ['RA.b', 'RB.a', 'U1.A0'])
      .connect('d13', ['U1.D13', 'P13.a'])
      .ground(['U1.GND', 'RB.b', 'RLOAD.b', 'P13.b'])
      .build();
    const solution = solveTransient(project, { stopTime: 2e-3 }, {
      probes: [
        { kind: 'node-voltage', nodeId: 'rail', id: 'rail' },
        { kind: 'node-voltage', nodeId: 'a0', id: 'a0' },
        { kind: 'node-voltage', nodeId: 'd13', id: 'd13' },
      ],
    });
    expect(solution.output.ok).toBe(true);
    const rail = (5 * 19.99) / (19.99 + 0.2); // 20 Ω ∥ 19,9 kΩ ≈ 19,98 Ω ile 0,2 Ω'luk kaynak direnci
    expect(solution.at('rail', 1.9e-3)).toBeCloseTo(rail, 2);
    recordAccuracy(SUITE, 'ADC girişi / besleme oranı (yük altında)', 10_000 / 19_900, solution.at('a0', 1.9e-3) / solution.at('rail', 1.9e-3), { relative: 1e-9, source: 'R_B / (R_A + R_B)' });
    // Mutlak gerilim 2,5 V'un ALTINDA, oran yarının ÜSTÜNDE: oranlı ölçüm D13'ü yüksek yapar.
    expect(solution.at('a0', 1.9e-3)).toBeLessThan(2.5);
    expect(solution.at('d13', 1.9e-3)).toBeGreaterThan(4.5);
  });

  it('yanıp sönme yazılımı LED akımını aygıt yazılımının hesaplanan zamanlamasıyla anahtarlar', () => {
    const solution = solveTransient(ledBoard(buildHex(blinkSource(2000)), 0), { stopTime: 2.2e-3 }, {
      probes: [{ kind: 'component-current', componentId: 'D1', pinId: 'anode', id: 'iled' }],
    });
    expect(solution.output.ok).toBe(true);
    const edge = (4 * 2000 + 5) * CYCLE;
    // Yüksek aralıkların ortası: akım var; alçak aralıkların ortası: akım yok.
    expect(solution.at('iled', 0.5 * edge)).toBeGreaterThan(8e-3);
    expect(Math.abs(solution.at('iled', 1.5 * edge))).toBeLessThan(1e-6);
    expect(solution.at('iled', 2.5 * edge)).toBeGreaterThan(8e-3);
    expect(Math.abs(solution.at('iled', 3.5 * edge))).toBeLessThan(1e-6);
    // Yükselen kenar anı (çevrim 2 + 2·kenar aralığı): akımın %50 geçişi geçiş süresi (5 ns) içinde.
    const time = solution.time;
    const current = solution.wave('iled');
    const high = solution.at('iled', 2.5 * edge);
    let crossing = Number.NaN;
    for (let i = 1; i < time.length; i++) {
      const t1 = time[i] as number;
      if (t1 < 1.5 * edge) continue;
      const a = current[i - 1] as number;
      const b = current[i] as number;
      if (a < high / 2 && b >= high / 2) {
        crossing = (time[i - 1] as number) + (((t1 - (time[i - 1] as number)) * (high / 2 - a)) / (b - a));
        break;
      }
    }
    recordAccuracy(SUITE, 'Karma analiz: LED akımı yükselen kenar anı', 2 * CYCLE + 2 * edge, crossing, { absolute: 20e-9, unit: 's', source: 'aygıt yazılımı çevrim sayımı (2 + 2·8005 çevrim)' });
  });

  it('sıfırlama düğmesi karma analizde: pikosaniye ızgarası dışındaki anlarda basılıp bırakılır, LED programı izler', () => {
    // Canlı simülasyonda düğme herhangi bir analog zamanda basılır; en küçük adım (bir saatlik
    // pencerede 0,36 ns) çekirdeğin pikosaniye yuvarlamasından büyüktür. Aynı koşul burada en küçük
    // adım 0,1 ns verilerek ve olaylar ızgaranın 0,6 ps ötesine konarak kurulur: düzeltmeden önce
    // analiz düğme bırakıldığı anda "zaman adımı çok küçük" hatasıyla bitiyordu.
    const press = 0.3e-3 + 0.6e-12;
    const release = 1.2e-3 + 0.6e-12;
    const solution = solveTransient(
      ledBoard(buildHex(blinkSource(2000)), 0),
      {
        stopTime: 2.2e-3,
        minStep: 1e-10,
        events: [
          { time: press, componentId: 'U1', state: { resetPressed: true } },
          { time: release, componentId: 'U1', state: { resetPressed: false } },
        ],
      },
      { probes: [{ kind: 'component-current', componentId: 'D1', pinId: 'anode', id: 'iled' }] },
    );
    expect(codes(solution.diagnostics)).not.toContain('NUM_TIMESTEP_TOO_SMALL');
    expect(solution.output.ok).toBe(true);
    // Program: D13 çevrim 2'de yükselir, sonra 8005 çevrimde (500,3 µs) bir terslenir.
    const lit = solution.at('iled', 0.2e-3);
    expect(lit).toBeGreaterThan(8e-3);
    // Basılıyken bacak giriştir: sıfırlanmamış program 0,4 ms'de de 1,1 ms'de de LED'i yakardı.
    expect(Math.abs(solution.at('iled', 0.4e-3))).toBeLessThan(1e-6);
    expect(Math.abs(solution.at('iled', 1.1e-3))).toBeLessThan(1e-6);
    // Bırakılınca program baştan başlar: 1,2 ms'den 1,7003 ms'ye kadar yanar (sıfırlanmamış program
    // 1,6 ms'de sönüktü), sonra söner.
    expect(solution.at('iled', 1.6e-3)).toBeCloseTo(lit, 9);
    expect(Math.abs(solution.at('iled', 1.9e-3))).toBeLessThan(1e-6);
    // Yeniden başlamanın ilk yükselen kenarı: bırakma anından sonraki ilk tam çevrim + 2 çevrim.
    const time = solution.time;
    const current = solution.wave('iled');
    let crossing = Number.NaN;
    for (let i = 1; i < time.length; i++) {
      const t1 = time[i] as number;
      if (t1 < release) continue;
      const a = current[i - 1] as number;
      const b = current[i] as number;
      if (a < lit / 2 && b >= lit / 2) {
        crossing = (time[i - 1] as number) + (((t1 - (time[i - 1] as number)) * (lit / 2 - a)) / (b - a));
        break;
      }
    }
    const firstCycle = Math.ceil((release - 1e-18) / CYCLE);
    recordAccuracy(SUITE, 'Karma analiz: sıfırlama düğmesi bırakıldıktan sonra LED akımının yükselen kenarı', (firstCycle + 2) * CYCLE, crossing, {
      absolute: 20e-9,
      unit: 's',
      source: 'bırakma anını izleyen ilk işlemci çevrimi + 2 çevrim (ldi + out)',
    });
  });

  it('işlemcinin eşzamanlama anının hemen öncesine düşen analog süreksizlik analizi durdurmaz', () => {
    // İşlemci 20 µs'de bir uyanır (çıkışı değişmeyen bir sayısal olay). Bir analog süreksizlik - burada
    // kapanan bir anahtar; canlı simülasyonda basılan bir buton ya da bir eşik geçişi - bu anın en küçük
    // adımdan kısa bir süre öncesine düşerse olaya minik bir adım atılır. Düzeltmeden önce o adımdan
    // türeyen öneri en küçük adımın altında kalıyor ve analiz "zaman adımı çok küçük" hatasıyla bitiyordu.
    const RS = 10e3;
    const RP = 10e3;
    const C = 10e-9;
    const R_ON = 0.01;
    const R_OFF = 1e9;
    for (const lead of [1e-12, 40e-12]) {
      const closeAt = 1e-3 - lead; // 1 ms = işlemcinin 50. uyanma anı
      const project = new ProjectBuilder('uno-switch')
        .add('U1', 'arduino-uno', { firmware: buildHex(blinkSource(2000)) })
        .add('R1', 'resistor', { resistance: 220 })
        .add('D1', 'led', { color: 'red' })
        .add('V1', 'dc-voltage-source', { voltage: 5 })
        .add('SW', 'switch-spst', { closed: false })
        .add('RS', 'resistor', { resistance: RS })
        .add('RP', 'resistor', { resistance: RP })
        .add('C1', 'capacitor', { capacitance: C })
        .connect('d13', ['U1.D13', 'R1.a'])
        .connect('led', ['R1.b', 'D1.anode'])
        .connect('vcc', ['V1.pos', 'SW.a'])
        .connect('sw', ['SW.b', 'RS.a'])
        .connect('rc', ['RS.b', 'C1.a', 'RP.a'])
        .ground(['U1.GND', 'D1.cathode', 'V1.neg', 'C1.b', 'RP.b'])
        .build();
      const solution = solveTransient(
        project,
        { stopTime: 1.6e-3, minStep: 1e-10, events: [{ time: closeAt, componentId: 'SW', state: { closed: true } }] },
        {
          probes: [
            { kind: 'node-voltage', nodeId: 'rc', id: 'rc' },
            { kind: 'component-current', componentId: 'D1', pinId: 'anode', id: 'iled' },
          ],
        },
      );
      expect(codes(solution.diagnostics), `süreksizlik uyanmadan ${lead} s önce`).not.toContain('NUM_TIMESTEP_TOO_SMALL');
      expect(solution.output.ok, `süreksizlik uyanmadan ${lead} s önce`).toBe(true);
      // RC devresi: Thévenin eşdeğeriyle birinci derece yanıt.
      const start = (5 * RP) / (R_OFF + RS + RP);
      const final = (5 * RP) / (R_ON + RS + RP);
      const tau = (((R_ON + RS) * RP) / (R_ON + RS + RP)) * C;
      const at = closeAt + 100e-6;
      const expected = final + (start - final) * Math.exp(-(at - closeAt) / tau);
      if (lead === 1e-12) {
        recordAccuracy(SUITE, 'Uyanma anından 1 ps önce kapanan anahtar: RC gerilimi, 100 µs sonra', expected, solution.at('rc', at), {
          relative: 2e-3,
          unit: 'V',
          source: 'V_th + (V_0 − V_th)·e^(−t/τ), τ = (R_S ∥ R_P)·C',
        });
      } else {
        expect(Math.abs(solution.at('rc', at) / expected - 1)).toBeLessThan(2e-3);
      }
      // İşlemci çalışmayı sürdürür: LED 1,0006 ms'de yeniden yanar.
      expect(Math.abs(solution.at('iled', 0.9e-3))).toBeLessThan(1e-6);
      expect(solution.at('iled', 1.3e-3)).toBeGreaterThan(8e-3);
    }
  });

  it("Arduino'nun yanında hızlı salınan NE555: canlı simülasyonun adım sınırlarıyla analiz durmaz", () => {
    // Canlı simülasyon bir saatlik pencereyle çalışır: en küçük adım 0,36 ns'dir. NE555'in her eşik
    // geçişi adım içinde konumlanır, yani analog zaman rastgele bir ana iner. Bu an, işlemcinin 20 µs'de
    // bir gelen uyanma olayının 0,36 ns'den kısa bir süre öncesine düştüğünde (olay başına olasılık
    // ≈ 0,36 ns / 20 µs) olaya minik bir adım atılır ve düzeltmeden önce ardından gelen adım önerisi
    // en küçük adımın altında kaldığı için analiz "zaman adımı çok küçük" hatasıyla bitiyordu:
    // bu devrede t = 0,134 s'de. Saniyede 31 000 salınımla bu, canlı simülasyonda arada bir görülen
    // nedensiz durmanın kendisidir.
    const RA = 1000;
    const RB = 10000;
    const C = 2.2e-9;
    const VCC = 5;
    const R_DISCHARGE = 10;
    const T_TRANSITION = 100e-9; // NE555 modelinin çıkış ve boşaltma geçiş süresi
    const project = new ProjectBuilder('uno-ne555')
      .add('U1', 'arduino-uno', { firmware: buildHex(blinkSource(2000)) })
      .add('R1', 'resistor', { resistance: 220 })
      .add('D1', 'led', { color: 'red' })
      .add('V1', 'dc-voltage-source', { voltage: VCC })
      .add('U2', 'ne555')
      .add('RA', 'resistor', { resistance: RA })
      .add('RB', 'resistor', { resistance: RB })
      .add('C1', 'capacitor', { capacitance: C, initialVoltage: 0 })
      .add('RL', 'resistor', { resistance: 10000 })
      .connect('d13', ['U1.D13', 'R1.a'])
      .connect('led', ['R1.b', 'D1.anode'])
      .connect('vcc', ['V1.pos', 'U2.vcc', 'U2.reset', 'RA.a'])
      .connect('dis', ['RA.b', 'RB.a', 'U2.dis'])
      .connect('cap', ['RB.b', 'C1.pos', 'U2.thr', 'U2.trig'])
      .connect('out', ['U2.out', 'RL.a'])
      .ground(['U1.GND', 'D1.cathode', 'V1.neg', 'U2.gnd', 'C1.neg', 'RL.b'])
      .build();
    // Son yarım milisaniye kaydedilir: 15 salınım ve Arduino programının bir kenarı.
    const solution = solveTransient(
      project,
      { stopTime: 0.15, minStep: 3.6e-10, recordStart: 0.1495 },
      {
        probes: [
          { kind: 'node-voltage', nodeId: 'out', id: 'out' },
          { kind: 'component-current', componentId: 'D1', pinId: 'anode', id: 'iled' },
        ],
      },
    );
    expect(codes(solution.diagnostics)).not.toContain('NUM_TIMESTEP_TOO_SMALL');
    expect(solution.output.ok).toBe(true);
    expect(solution.time[solution.time.length - 1]).toBeCloseTo(0.15, 9);

    // Salınım sürüyor ve periyodu analitik değerdedir. Model, çıkış ve boşaltma geçişini 100 ns'lik
    // doğrusal rampayla kurar: periyot ideal değerden uzundur, fark iki geçiş süresini aşmaz.
    const time = solution.time;
    const out = solution.wave('out');
    const rises: number[] = [];
    for (let i = 1; i < time.length; i++) {
      const a = out[i - 1] as number;
      const b = out[i] as number;
      if (a < 2 && b >= 2) rises.push((time[i - 1] as number) + ((((time[i] as number) - (time[i - 1] as number)) * (2 - a)) / (b - a)));
    }
    expect(rises.length).toBeGreaterThanOrEqual(14);
    const period = ((rises.at(-1) as number) - (rises[0] as number)) / (rises.length - 1);
    const tHigh = (RA + RB) * C * Math.LN2;
    const vth = (VCC * R_DISCHARGE) / (RA + R_DISCHARGE);
    const rth = (RA * R_DISCHARGE) / (RA + R_DISCHARGE);
    const tLow = (RB + rth) * C * Math.log(((2 / 3) * VCC - vth) / ((1 / 3) * VCC - vth));
    expect(period - (tHigh + tLow)).toBeGreaterThan(0);
    expect(period - (tHigh + tLow)).toBeLessThan(2 * T_TRANSITION);
    recordAccuracy(SUITE, "Arduino'nun yanındaki NE555 (C = 2,2 nF): salınım periyodu, 0,15 s sonra", tHigh + tLow, period, {
      relative: 1e-2,
      unit: 's',
      source: '(R_A + R_B)·C·ln 2 + (R_B + R_A∥R_on)·C·ln((⅔V − V_th)/(⅓V − V_th)); model her geçişe 100 ns ekler',
    });

    // Arduino programı da sürüyor: D13 çevrim 2'de yükselir, 8005 çevrimde (500,3125 µs) bir terslenir.
    // 298. aralık (yanık) 149,5936 ms'de biter, 299. aralık (sönük) başlar.
    const edge = (4 * 2000 + 5) * CYCLE;
    const toggle = 2 * CYCLE + 299 * edge;
    expect(toggle).toBeGreaterThan(0.14955);
    expect(toggle).toBeLessThan(0.1497);
    expect(solution.at('iled', 0.14955)).toBeGreaterThan(8e-3);
    expect(Math.abs(solution.at('iled', 0.1497))).toBeLessThan(1e-6);
  }, 60_000);
});
