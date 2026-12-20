/**
 * Küçük AVR (ATmega328P) çevirici (assembler).
 *
 * Amaç: derleme araç zinciri (avr-gcc) gerektirmeden özgün, okunabilir test ve
 * örnek aygıt yazılımları üretmek. Yalnızca aşağıdaki komut alt kümesini ve
 * `.org`, `.equ`, `.db` yönergelerini destekler; makro ve bağlayıcı yoktur.
 * Komut kodlamaları Atmel/Microchip "AVR Instruction Set Manual" belgesindeki
 * işlem kodu tablolarına göre yazılmıştır. Üretilen makine kodu, bağımsız bir
 * işlemci emülatöründe (avr8js) çalıştırılarak sınanır.
 *
 * Desteklenen komutlar: nop, ldi, mov, add, adc, sub, sbc, and, or, eor, cp, cpc,
 * cpi, subi, sbci, andi, ori, inc, dec, com, neg, lsr, asr, ror, swap, lsl, rol,
 * clr, tst, ser, push, pop, in, out, sbi, cbi, sbic, sbis, sbrc, sbrs, rjmp, rcall,
 * jmp, call, ret, reti, breq, brne, brcs, brcc, brlo, brsh, brmi, brpl, brge, brlt,
 * sei, cli, lds, sts, adiw, sbiw, sleep, wdr, ld (X, X+), st (X, X+), lpm (Z, Z+).
 */

import { toIntelHex } from './intelHex.ts';

export class AssemblyError extends Error {
  readonly line: number;
  constructor(line: number, message: string) {
    super(`satır ${line}: ${message}`);
    this.name = 'AssemblyError';
    this.line = line;
  }
}

export interface AssemblyResult {
  /** Program belleği (16 bit sözcükler). */
  words: Uint16Array;
  /** Küçük uçlu bayt dizisi. */
  bytes: Uint8Array;
  /** Intel HEX metni. */
  hex: string;
  /** Etiket ve sabitler (etiketler sözcük adresidir). */
  symbols: Map<string, number>;
}

/** ATmega328P kaydedici adresleri. G/Ç kaydedicileri (0x00–0x3F) in/out/sbi/cbi ile, diğerleri lds/sts ile kullanılır. */
export const ATMEGA328P_SYMBOLS: Readonly<Record<string, number>> = Object.freeze({
  PINB: 0x03, DDRB: 0x04, PORTB: 0x05, PINC: 0x06, DDRC: 0x07, PORTC: 0x08, PIND: 0x09, DDRD: 0x0a, PORTD: 0x0b,
  TIFR0: 0x15, TIFR1: 0x16, TIFR2: 0x17, EIFR: 0x1c, EIMSK: 0x1d, TCCR0A: 0x24, TCCR0B: 0x25, TCNT0: 0x26, OCR0A: 0x27, OCR0B: 0x28,
  SPL: 0x3d, SPH: 0x3e, SREG: 0x3f,
  EICRA: 0x69, TIMSK0: 0x6e, TIMSK1: 0x6f, TIMSK2: 0x70, ADCL: 0x78, ADCH: 0x79, ADCSRA: 0x7a, ADCSRB: 0x7b, ADMUX: 0x7c,
  TCCR1A: 0x80, TCCR1B: 0x81, TCCR1C: 0x82, TCNT1L: 0x84, TCNT1H: 0x85, ICR1L: 0x86, ICR1H: 0x87, OCR1AL: 0x88, OCR1AH: 0x89, OCR1BL: 0x8a, OCR1BH: 0x8b,
  TCCR2A: 0xb0, TCCR2B: 0xb1, TCNT2: 0xb2, OCR2A: 0xb3, OCR2B: 0xb4,
  UCSR0A: 0xc0, UCSR0B: 0xc1, UCSR0C: 0xc2, UBRR0L: 0xc4, UBRR0H: 0xc5, UDR0: 0xc6,
  RAMEND: 0x08ff,
  XL: 26, XH: 27, YL: 28, YH: 29, ZL: 30, ZH: 31,
});

const REGISTER_PAIR: Record<string, [number, number, number]> = {
  // [rr komutları taban işlem kodu]: 0000 11rd dddd rrrr biçimi
  add: [0x0c00, 0, 0], adc: [0x1c00, 0, 0], sub: [0x1800, 0, 0], sbc: [0x0800, 0, 0], and: [0x2000, 0, 0], or: [0x2800, 0, 0],
  eor: [0x2400, 0, 0], cp: [0x1400, 0, 0], cpc: [0x0400, 0, 0], mov: [0x2c00, 0, 0],
};
const IMMEDIATE: Record<string, number> = { ldi: 0xe000, cpi: 0x3000, subi: 0x5000, sbci: 0x4000, andi: 0x7000, ori: 0x6000 };
const SINGLE_REGISTER: Record<string, number> = { com: 0x9400, neg: 0x9401, swap: 0x9402, inc: 0x9403, asr: 0x9405, lsr: 0x9406, ror: 0x9407, dec: 0x940a, push: 0x920f, pop: 0x900f };
const NO_OPERAND: Record<string, number> = { nop: 0x0000, ret: 0x9508, reti: 0x9518, sei: 0x9478, cli: 0x94f8, sleep: 0x9588, wdr: 0x95a8 };
const BRANCH: Record<string, number> = {
  breq: 0xf001, brne: 0xf401, brcs: 0xf000, brlo: 0xf000, brcc: 0xf400, brsh: 0xf400, brmi: 0xf002, brpl: 0xf402, brlt: 0xf004, brge: 0xf404,
};
const IO_BIT: Record<string, number> = { cbi: 0x9800, sbic: 0x9900, sbi: 0x9a00, sbis: 0x9b00 };
/** Kendi kendisiyle işlem yapan kısaltmalar. */
const SELF_ALIAS: Record<string, string> = { lsl: 'add', rol: 'adc', clr: 'eor', tst: 'and' };

/** Güvenli ifade değerlendirici: sayılar, simgeler, + - * / << >> & | ~ ( ) low() high(). */
function evaluate(expression: string, symbols: Map<string, number>, line: number, allowUnknown: boolean): number {
  const tokens = expression.match(/0x[0-9a-fA-F]+|0b[01]+|\d+|'.'|[A-Za-z_.][A-Za-z0-9_.]*|<<|>>|[-+*/&|~()]/g) ?? [];
  if (tokens.join('').length !== expression.replace(/\s+/g, '').length) throw new AssemblyError(line, `ifade çözümlenemedi: "${expression}"`);
  let position = 0;
  const peek = (): string | undefined => tokens[position];
  const next = (): string | undefined => tokens[position++];
  const primary = (): number => {
    const token = next();
    if (token === undefined) throw new AssemblyError(line, `ifade eksik: "${expression}"`);
    if (token === '(') {
      const value = bitOr();
      if (next() !== ')') throw new AssemblyError(line, `")" bekleniyor: "${expression}"`);
      return value;
    }
    if (token === '-') return -primary();
    if (token === '~') return ~primary();
    if (/^0x/i.test(token)) return Number.parseInt(token.slice(2), 16);
    if (/^0b/i.test(token)) return Number.parseInt(token.slice(2), 2);
    if (/^\d/.test(token)) return Number.parseInt(token, 10);
    if (/^'.'$/.test(token)) return token.charCodeAt(1);
    const lower = token.toLowerCase();
    if ((lower === 'low' || lower === 'high') && peek() === '(') {
      next();
      const value = bitOr();
      if (next() !== ')') throw new AssemblyError(line, `")" bekleniyor: "${expression}"`);
      return lower === 'low' ? value & 0xff : (value >> 8) & 0xff;
    }
    const symbol = symbols.get(token) ?? symbols.get(token.toUpperCase());
    if (symbol !== undefined) return symbol;
    if (allowUnknown) return 0;
    throw new AssemblyError(line, `tanımsız simge: "${token}"`);
  };
  const product = (): number => {
    let value = primary();
    while (peek() === '*' || peek() === '/') {
      const operator = next();
      const right = primary();
      value = operator === '*' ? value * right : Math.trunc(value / right);
    }
    return value;
  };
  const sum = (): number => {
    let value = product();
    while (peek() === '+' || peek() === '-') value = next() === '+' ? value + product() : value - product();
    return value;
  };
  const shift = (): number => {
    let value = sum();
    while (peek() === '<<' || peek() === '>>') value = next() === '<<' ? value << sum() : value >> sum();
    return value;
  };
  const bitAnd = (): number => {
    let value = shift();
    while (peek() === '&') {
      next();
      value &= shift();
    }
    return value;
  };
  function bitOr(): number {
    let value = bitAnd();
    while (peek() === '|') {
      next();
      value |= bitAnd();
    }
    return value;
  }
  const result = bitOr();
  if (position !== tokens.length) throw new AssemblyError(line, `ifade sonunda beklenmeyen "${tokens[position]}"`);
  return result;
}

function register(text: string, line: number, symbols: Map<string, number>, minimum = 0, maximum = 31): number {
  const match = /^r(\d{1,2})$/i.exec(text.trim());
  const value = match ? Number.parseInt(match[1] as string, 10) : symbols.get(text.trim().toUpperCase());
  if (value === undefined || !Number.isInteger(value) || value < minimum || value > maximum) {
    throw new AssemblyError(line, `geçersiz kaydedici "${text.trim()}" (r${minimum}–r${maximum} bekleniyor).`);
  }
  return value;
}

function splitOperands(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  let quoted = false;
  for (const character of text) {
    if (character === '"') quoted = !quoted;
    if (!quoted && character === '(') depth++;
    if (!quoted && character === ')') depth--;
    if (!quoted && character === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
    } else current += character;
  }
  if (current.trim().length > 0) parts.push(current.trim());
  return parts;
}

interface Statement {
  line: number;
  address: number;
  mnemonic: string;
  operands: string[];
}

function sizeOf(mnemonic: string, operands: string[], line: number): number {
  if (mnemonic === 'jmp' || mnemonic === 'call' || mnemonic === 'lds' || mnemonic === 'sts') return 2;
  if (mnemonic === '.db') {
    let bytes = 0;
    for (const operand of operands) bytes += operand.startsWith('"') ? operand.length - 2 : 1;
    return Math.ceil(bytes / 2);
  }
  if (mnemonic.startsWith('.')) throw new AssemblyError(line, `bilinmeyen yönerge "${mnemonic}"`);
  return 1;
}

/** AVR çevirici dili kaynağını makine koduna çevirir. `flashWords`: program belleği boyutu (sözcük). */
export function assembleAvr(source: string, flashWords = 0x4000): AssemblyResult {
  const symbols = new Map<string, number>(Object.entries(ATMEGA328P_SYMBOLS));
  const statements: Statement[] = [];
  let address = 0;
  let highest = 0;
  const lines = source.split(/\r?\n/);
  // 1. geçiş: etiketler ve adresler
  lines.forEach((raw, index) => {
    const line = index + 1;
    let text = raw;
    const comment = text.indexOf(';');
    if (comment >= 0) text = text.slice(0, comment);
    text = text.trim();
    for (;;) {
      const label = /^([A-Za-z_.][A-Za-z0-9_.]*)\s*:/.exec(text);
      if (!label) break;
      const name = label[1] as string;
      if (symbols.has(name)) throw new AssemblyError(line, `simge yeniden tanımlandı: "${name}"`);
      symbols.set(name, address);
      text = text.slice(label[0].length).trim();
    }
    if (text.length === 0) return;
    const space = text.search(/\s/);
    const mnemonic = (space < 0 ? text : text.slice(0, space)).toLowerCase();
    const rest = space < 0 ? '' : text.slice(space + 1).trim();
    if (mnemonic === '.org') {
      address = evaluate(rest, symbols, line, false);
      if (!Number.isInteger(address) || address < 0 || address >= flashWords) throw new AssemblyError(line, `.org adresi geçersiz: ${address}`);
      return;
    }
    if (mnemonic === '.equ' || mnemonic === '.set') {
      const match = /^([A-Za-z_.][A-Za-z0-9_.]*)\s*=\s*(.+)$/.exec(rest);
      if (!match) throw new AssemblyError(line, '.equ "ad = ifade" biçiminde olmalı.');
      symbols.set(match[1] as string, evaluate(match[2] as string, symbols, line, false));
      return;
    }
    const operands = splitOperands(rest);
    statements.push({ line, address, mnemonic, operands });
    address += sizeOf(mnemonic, operands, line);
    if (address > flashWords) throw new AssemblyError(line, 'program belleği sınırı aşıldı.');
    highest = Math.max(highest, address);
  });

  // 2. geçiş: kodlama
  const words = new Uint16Array(highest);
  const value = (text: string | undefined, line: number): number => {
    if (text === undefined) throw new AssemblyError(line, 'işlenen eksik.');
    return evaluate(text, symbols, line, false);
  };
  const range = (number: number, minimum: number, maximum: number, line: number, what: string): number => {
    if (!Number.isInteger(number) || number < minimum || number > maximum) throw new AssemblyError(line, `${what} aralık dışında: ${number} (${minimum}..${maximum}).`);
    return number;
  };
  const need = (operands: string[], count: number, line: number, mnemonic: string): void => {
    if (operands.length !== count) throw new AssemblyError(line, `"${mnemonic}" ${count} işlenen ister (${operands.length} verildi).`);
  };
  for (const statement of statements) {
    const { line, operands } = statement;
    let mnemonic = statement.mnemonic;
    let at = statement.address;
    const emit = (word: number): void => {
      words[at++] = word & 0xffff;
    };
    let ops = operands;
    if (SELF_ALIAS[mnemonic] !== undefined) {
      need(ops, 1, line, mnemonic);
      ops = [ops[0] as string, ops[0] as string];
      mnemonic = SELF_ALIAS[mnemonic] as string;
    } else if (mnemonic === 'ser') {
      need(ops, 1, line, mnemonic);
      ops = [ops[0] as string, '0xFF'];
      mnemonic = 'ldi';
    }
    if (NO_OPERAND[mnemonic] !== undefined) {
      need(ops, 0, line, mnemonic);
      emit(NO_OPERAND[mnemonic] as number);
    } else if (REGISTER_PAIR[mnemonic] !== undefined) {
      need(ops, 2, line, mnemonic);
      const d = register(ops[0] as string, line, symbols);
      const r = register(ops[1] as string, line, symbols);
      emit((REGISTER_PAIR[mnemonic] as [number, number, number])[0] | ((r & 0x10) << 5) | (d << 4) | (r & 0x0f));
    } else if (IMMEDIATE[mnemonic] !== undefined) {
      need(ops, 2, line, mnemonic);
      const d = register(ops[0] as string, line, symbols, 16, 31);
      const k = range(value(ops[1], line), -128, 255, line, 'sabit') & 0xff;
      emit((IMMEDIATE[mnemonic] as number) | ((k & 0xf0) << 4) | ((d - 16) << 4) | (k & 0x0f));
    } else if (SINGLE_REGISTER[mnemonic] !== undefined) {
      need(ops, 1, line, mnemonic);
      emit((SINGLE_REGISTER[mnemonic] as number) | (register(ops[0] as string, line, symbols) << 4));
    } else if (BRANCH[mnemonic] !== undefined) {
      need(ops, 1, line, mnemonic);
      const offset = range(value(ops[0], line) - (statement.address + 1), -64, 63, line, 'dallanma uzaklığı');
      emit((BRANCH[mnemonic] as number) | ((offset & 0x7f) << 3));
    } else if (IO_BIT[mnemonic] !== undefined) {
      need(ops, 2, line, mnemonic);
      const port = range(value(ops[0], line), 0, 31, line, 'G/Ç adresi');
      emit((IO_BIT[mnemonic] as number) | (port << 3) | range(value(ops[1], line), 0, 7, line, 'bit'));
    } else if (mnemonic === 'in' || mnemonic === 'out') {
      need(ops, 2, line, mnemonic);
      const reg = register(ops[mnemonic === 'in' ? 0 : 1] as string, line, symbols);
      const port = range(value(ops[mnemonic === 'in' ? 1 : 0], line), 0, 63, line, 'G/Ç adresi');
      emit((mnemonic === 'in' ? 0xb000 : 0xb800) | ((port & 0x30) << 5) | (reg << 4) | (port & 0x0f));
    } else if (mnemonic === 'sbrc' || mnemonic === 'sbrs') {
      need(ops, 2, line, mnemonic);
      emit((mnemonic === 'sbrc' ? 0xfc00 : 0xfe00) | (register(ops[0] as string, line, symbols) << 4) | range(value(ops[1], line), 0, 7, line, 'bit'));
    } else if (mnemonic === 'rjmp' || mnemonic === 'rcall') {
      need(ops, 1, line, mnemonic);
      const offset = range(value(ops[0], line) - (statement.address + 1), -2048, 2047, line, 'göreli atlama uzaklığı');
      emit((mnemonic === 'rjmp' ? 0xc000 : 0xd000) | (offset & 0x0fff));
    } else if (mnemonic === 'jmp' || mnemonic === 'call') {
      need(ops, 1, line, mnemonic);
      const target = range(value(ops[0], line), 0, 0x3fffff, line, 'adres');
      emit((mnemonic === 'jmp' ? 0x940c : 0x940e) | ((target >> 13) & 0x01f0) | ((target >> 16) & 1));
      emit(target & 0xffff);
    } else if (mnemonic === 'lds') {
      need(ops, 2, line, mnemonic);
      emit(0x9000 | (register(ops[0] as string, line, symbols) << 4));
      emit(range(value(ops[1], line), 0, 0xffff, line, 'adres'));
    } else if (mnemonic === 'sts') {
      need(ops, 2, line, mnemonic);
      emit(0x9200 | (register(ops[1] as string, line, symbols) << 4));
      emit(range(value(ops[0], line), 0, 0xffff, line, 'adres'));
    } else if (mnemonic === 'adiw' || mnemonic === 'sbiw') {
      need(ops, 2, line, mnemonic);
      const d = register(ops[0] as string, line, symbols, 24, 30);
      if (d % 2 !== 0) throw new AssemblyError(line, `"${mnemonic}" yalnızca r24, r26, r28, r30 ile kullanılır.`);
      const k = range(value(ops[1], line), 0, 63, line, 'sabit');
      emit((mnemonic === 'adiw' ? 0x9600 : 0x9700) | ((k & 0x30) << 2) | (((d - 24) / 2) << 4) | (k & 0x0f));
    } else if (mnemonic === 'ld' || mnemonic === 'st') {
      need(ops, 2, line, mnemonic);
      const pointer = (ops[mnemonic === 'ld' ? 1 : 0] as string).toUpperCase();
      const reg = register(ops[mnemonic === 'ld' ? 0 : 1] as string, line, symbols);
      if (pointer !== 'X' && pointer !== 'X+') throw new AssemblyError(line, `"${mnemonic}" yalnızca X ve X+ adreslemesini destekler.`);
      emit((mnemonic === 'ld' ? 0x9000 : 0x9200) | (reg << 4) | (pointer === 'X' ? 0x0c : 0x0d));
    } else if (mnemonic === 'lpm') {
      need(ops, 2, line, mnemonic);
      const pointer = (ops[1] as string).toUpperCase();
      if (pointer !== 'Z' && pointer !== 'Z+') throw new AssemblyError(line, '"lpm" yalnızca Z ve Z+ adreslemesini destekler.');
      emit(0x9000 | (register(ops[0] as string, line, symbols) << 4) | (pointer === 'Z' ? 0x04 : 0x05));
    } else if (mnemonic === '.db') {
      const data: number[] = [];
      for (const operand of ops) {
        if (operand.startsWith('"')) {
          if (!operand.endsWith('"') || operand.length < 2) throw new AssemblyError(line, 'kapanmamış metin.');
          for (const character of operand.slice(1, -1)) data.push(character.charCodeAt(0) & 0xff);
        } else data.push(range(value(operand, line), -128, 255, line, 'bayt') & 0xff);
      }
      if (data.length % 2 === 1) data.push(0);
      for (let k = 0; k < data.length; k += 2) emit((data[k] as number) | ((data[k + 1] as number) << 8));
    } else {
      throw new AssemblyError(line, `bilinmeyen komut "${mnemonic}"`);
    }
  }
  const bytes = new Uint8Array(words.length * 2);
  for (let k = 0; k < words.length; k++) {
    bytes[2 * k] = (words[k] as number) & 0xff;
    bytes[2 * k + 1] = (words[k] as number) >> 8;
  }
  return { words, bytes, hex: toIntelHex(bytes), symbols };
}
