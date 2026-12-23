/**
 * Arduino çekirdeği: her programın önüne eklenen C++ bildirimleri ve bunların saf (karta dokunmayan)
 * yerli karşılıkları — metin, matematik, biçimlendirme, bellek işlevleri.
 *
 * Gövdesiz bildirilen işlevler JavaScript'te yazılmıştır; gövdesi olanlar programla birlikte derlenir.
 */

import type { CallSite } from './compiler.ts';
import type { Native, Values } from './runtime.ts';
import { SketchFault } from './runtime.ts';
import { slotsOf } from './types.ts';
import type { Architecture, Type } from './types.ts';
import { formatFloat } from './vm.ts';
import type { Machine } from './vm.ts';

/* ------------------------------ Dönüşümler ------------------------------ */

/** `double` 4 baytlık kartlarda sonuç tek duyarlıklıdır. */
function real(vm: Machine, value: number): number {
  return vm.program.arch.doubleSize === 4 ? Math.fround(value) : value;
}

/** İşaretçi ya da dizinin gösterdiği tür; değilse null. */
export function pointee(type: Type | undefined): Type | null {
  if (type === undefined) return null;
  if (type.kind === 'ptr') return type.to;
  if (type.kind === 'arr') return type.of;
  if (type.kind === 'ref') return pointee(type.to);
  return null;
}

function plain(type: Type | undefined): Type | undefined {
  return type?.kind === 'ref' ? type.to : type;
}

function unsignedText(value: number, base: number): string {
  return (value < 0 ? value + 2 ** 32 : value).toString(base).toUpperCase();
}

/**
 * Print sınıfının yazdığı metin. `format`: tam sayılarda taban, kesirli sayılarda basamak sayısı;
 * -1 öntanımlı.
 */
export function printable(vm: Machine, value: unknown, of: Type | undefined, format = -1): string {
  if (typeof value === 'string') return value;
  const type = plain(of);
  const number = value as number;
  if (type === undefined) return String(number);
  switch (type.kind) {
    case 'string':
      return String(value);
    case 'float':
      return formatFloat(number, format < 0 ? 2 : format);
    case 'bool':
      return number ? '1' : '0';
    case 'int':
      if (type.char === true && format < 0) return String.fromCharCode(number & 0xff);
      if (format === 0) return String.fromCharCode(number & 0xff);
      if (format < 2 || format === 10) return String(number);
      return unsignedText(number, format);
    case 'ptr':
    case 'arr': {
      const target = pointee(type);
      if (target?.kind === 'int' && target.size === 1) return vm.text(number);
      throw new SketchFault('print: bu işaretçi türü yazdırılamaz (metin için char dizisi ya da String kullanın).');
    }
    default:
      throw new SketchFault('print: bu türdeki değer yazdırılamaz.');
  }
}

/** Metin bekleyen String yöntemlerinin değeri: karakter, C dizesi ya da String. */
function wording(vm: Machine, value: unknown, type: Type | undefined): string {
  return printable(vm, value, type);
}

function parseLeadingInteger(source: string, base = 10): { value: number; used: number } {
  const match = /^[\s]*([+-]?)(0[xX])?/.exec(source);
  let at = match === null ? 0 : match[0].length;
  const negative = match?.[1] === '-';
  let radix = base;
  if (match?.[2] !== undefined) {
    if (base === 16 || base === 0) radix = 16;
    else at -= 1;
  } else if (base === 0) {
    radix = source[at] === '0' ? 8 : 10;
  }
  let value = 0;
  let digits = 0;
  for (; at < source.length; at++, digits++) {
    const digit = Number.parseInt(source[at] as string, 36);
    if (Number.isNaN(digit) || digit >= radix) break;
    value = value * radix + digit;
  }
  if (digits === 0) return { value: 0, used: 0 };
  return { value: negative ? -value : value, used: at };
}

function parseLeadingFloat(source: string): { value: number; used: number } {
  const match = /^\s*[+-]?(\d+\.?\d*([eE][+-]?\d+)?|\.\d+([eE][+-]?\d+)?)/.exec(source);
  return match === null ? { value: 0, used: 0 } : { value: Number(match[0]), used: match[0].length };
}

const long = (value: number): number => value | 0;

/* ------------------------------ printf ------------------------------ */

const FORMAT = /%([-+ 0#]*)(\*|\d+)?(?:\.(\*|\d+))?(hh|h|ll|l|z|j|t|L)?([diuxXocsfFeEgGp%])/g;

/** C biçimlendirmesi. AVR kartlarda, gerçekte olduğu gibi, %f yerine "?" yazılır. */
export function formatText(vm: Machine, pattern: string, values: Values, types: readonly (Type | undefined)[]): string {
  const { arch } = vm.program;
  let next = 0;
  const take = (): { value: unknown; type: Type | undefined } => {
    if (next >= values.length) throw new SketchFault('printf: biçim metnindeki % sayısı kadar değer verilmemiş.');
    const index = next++;
    return { value: values[index], type: types[index] };
  };
  return pattern.replace(FORMAT, (_all, flags: string, widthText?: string, precisionText?: string, size?: string, kind?: string) => {
    if (kind === '%') return '%';
    let left = flags.includes('-');
    let width = widthText === '*' ? Number(take().value) : Number(widthText ?? 0);
    if (width < 0) {
      left = true;
      width = -width;
    }
    const precision = precisionText === '*' ? Number(take().value) : precisionText === undefined ? -1 : Number(precisionText);
    const { value, type } = take();
    let body = '';
    let sign = '';
    let numeric = true;
    if (kind === 's') {
      numeric = false;
      if (typeof value === 'string') throw new SketchFault('printf %s: String nesnesi verilmiş; .c_str() ekleyin.');
      const target = pointee(plain(type));
      if (type !== undefined && target === null) throw new SketchFault('printf %s: metin yerine sayı verilmiş.');
      body = value === 0 ? '(null)' : vm.text(value as number);
      if (precision >= 0) body = body.slice(0, precision);
    } else if (kind === 'c') {
      numeric = false;
      body = String.fromCharCode((value as number) & 0xff);
    } else if (kind === 'p') {
      body = `0x${(value as number).toString(16)}`;
    } else if ('fFeEgG'.includes(kind as string)) {
      if (arch.doubleSize === 4) {
        numeric = false;
        body = '?';
      } else {
        const number = value as number;
        const magnitude = Math.abs(number);
        const places = precision < 0 ? 6 : precision;
        if (!Number.isFinite(number)) body = Number.isNaN(number) ? 'nan' : 'inf';
        else if (kind === 'f' || kind === 'F') body = magnitude.toFixed(Math.min(100, places));
        else if (kind === 'e' || kind === 'E') body = magnitude.toExponential(Math.min(100, places)).replace(/e([+-])(\d)$/, 'e$10$2');
        else body = String(Number(magnitude.toPrecision(Math.max(1, Math.min(100, places)))));
        if (kind === 'E' || kind === 'G') body = body.toUpperCase();
        sign = number < 0 ? '-' : flags.includes('+') ? '+' : flags.includes(' ') ? ' ' : '';
      }
    } else {
      if (typeof value === 'string') throw new SketchFault('printf: sayı beklenen yere String verilmiş.');
      const bits = size === 'll' || size === 'j' ? 64 : size === 'l' ? 32 : size === 'hh' ? 8 : size === 'h' ? 16 : arch.intSize * 8;
      let number = Math.trunc(value as number);
      if (kind === 'd' || kind === 'i') {
        if (bits <= 32) number = (number << (32 - bits)) >> (32 - bits);
        body = String(Math.abs(number));
        sign = number < 0 ? '-' : flags.includes('+') ? '+' : flags.includes(' ') ? ' ' : '';
      } else {
        if (bits < 32) number &= 2 ** bits - 1;
        else if (bits === 32) number >>>= 0;
        else if (number < 0) number += 2 ** 64;
        body = number.toString(kind === 'o' ? 8 : kind === 'u' ? 10 : 16);
        if (kind === 'X') body = body.toUpperCase();
        if (flags.includes('#') && kind !== 'u') sign = kind === 'o' ? '0' : `0${kind}`;
      }
      if (precision >= 0) body = body.padStart(precision, '0');
    }
    const missing = width - sign.length - body.length;
    if (missing <= 0) return sign + body;
    if (left) return sign + body + ' '.repeat(missing);
    if (numeric && flags.includes('0') && precision < 0) return sign + '0'.repeat(missing) + body;
    return ' '.repeat(missing) + sign + body;
  });
}

/** Geri kalan değerlerle birlikte biçim metnini çözer. */
export function formatFrom(vm: Machine, args: Values, site: CallSite, at: number): string {
  return formatText(vm, vm.text(args[at] as number), args.slice(at + 1), site.types.slice(at + 1));
}

function scanText(vm: Machine, source: string, pattern: string, targets: Values, types: readonly (Type | undefined)[]): number {
  let at = 0;
  let next = 0;
  let found = 0;
  const skipSpace = (): void => {
    while (at < source.length && /\s/.test(source[at] as string)) at++;
  };
  for (let i = 0; i < pattern.length; i++) {
    const symbol = pattern[i] as string;
    if (/\s/.test(symbol)) {
      skipSpace();
      continue;
    }
    if (symbol !== '%') {
      if (source[at] !== symbol) return found;
      at++;
      continue;
    }
    const spec = /^%(\*)?(\d+)?(hh|h|ll|l)?([diuxXfgesc%])/.exec(pattern.slice(i));
    if (spec === null) return found;
    i += spec[0].length - 1;
    const [, skip, widthText, , kind] = spec;
    if (kind === '%') {
      if (source[at] !== '%') return found;
      at++;
      continue;
    }
    if (kind !== 'c') skipSpace();
    if (at >= source.length) return found === 0 ? -1 : found;
    const room = source.slice(at, widthText === undefined ? undefined : at + Number(widthText));
    let value: number | string = 0;
    let used = 0;
    if (kind === 's') {
      value = /^\S+/.exec(room)?.[0] ?? '';
      used = value.length;
    } else if (kind === 'c') {
      value = (room.charCodeAt(0) << 24) >> 24;
      used = 1;
    } else {
      const parsed = 'fge'.includes(kind as string) ? parseLeadingFloat(room) : parseLeadingInteger(room, 'xX'.includes(kind as string) ? 16 : 10);
      value = parsed.value;
      used = parsed.used;
    }
    if (used === 0) return found;
    at += used;
    if (skip === '*') continue;
    if (next >= targets.length) throw new SketchFault('sscanf: yeterli değişken adresi verilmemiş.');
    const address = targets[next] as number;
    const target = pointee(types[next]);
    next++;
    if (typeof value === 'string') vm.putText(address, value);
    else vm.mem[vm.check(address)] = target?.kind === 'float' ? Math.fround(value) : value;
    found++;
  }
  return found;
}

/* ------------------------------ Bellek işlevleri ------------------------------ */

/** memcpy/memset'in bayt sayısını göz sayısına çevirir: her göz bir değer tutar. */
function slotCount(vm: Machine, bytes: number, type: Type | undefined): number {
  const target = pointee(type);
  if (target === null || target.kind === 'void' || target.kind === 'any') return bytes;
  return Math.ceil((bytes * slotsOf(target)) / Math.max(1, bytesOf(target, vm.program.arch)));
}

/** Türün bellekte kapladığı bayt sayısı. */
export function bytesOf(type: Type, arch: Architecture): number {
  switch (type.kind) {
    case 'int':
    case 'float':
      return type.size;
    case 'bool':
      return 1;
    case 'ptr':
    case 'fn':
      return arch.pointerSize;
    case 'arr':
      return Math.max(0, type.count) * bytesOf(type.of, arch);
    case 'struct':
      return type.def.fields.reduce((sum, field) => sum + bytesOf(field.type, arch), 0);
    default:
      return 1;
  }
}

/** Bellekteki değeri, gerçek kartta duracağı biçimde (küçük uçlu) baytlara çevirir. */
export function serialize(vm: Machine, address: number, type: Type): number[] {
  const { arch } = vm.program;
  const out: number[] = [];
  const view = new DataView(new ArrayBuffer(8));
  const put = (at: number, of: Type): void => {
    switch (of.kind) {
      case 'int': {
        let value = vm.mem[vm.check(at)] as number;
        for (let i = 0; i < of.size; i++) {
          const byte = ((value % 256) + 256) % 256;
          out.push(byte);
          value = Math.floor((value - byte) / 256);
        }
        break;
      }
      case 'float':
        if (of.size === 4) view.setFloat32(0, vm.mem[vm.check(at)] as number, true);
        else view.setFloat64(0, vm.mem[vm.check(at)] as number, true);
        for (let i = 0; i < of.size; i++) out.push(view.getUint8(i));
        break;
      case 'bool':
        out.push(vm.mem[vm.check(at)] ? 1 : 0);
        break;
      case 'arr':
        for (let i = 0; i < of.count; i++) put(at + i * slotsOf(of.of), of.of);
        break;
      case 'struct':
        for (const field of of.def.fields) put(at + field.offset, field.type);
        break;
      default:
        for (let i = 0; i < bytesOf(of, arch); i++) out.push(0);
    }
  };
  put(address, type);
  return out;
}

/** `serialize`'ın tersi. */
export function deserialize(vm: Machine, address: number, type: Type, bytes: ArrayLike<number>): void {
  const { arch } = vm.program;
  const view = new DataView(new ArrayBuffer(8));
  let from = 0;
  const get = (at: number, of: Type): void => {
    switch (of.kind) {
      case 'int': {
        let value = 0;
        for (let i = of.size - 1; i >= 0; i--) value = value * 256 + ((bytes[from + i] as number | undefined) ?? 0xff);
        if (of.signed && value >= 2 ** (of.size * 8 - 1)) value -= 2 ** (of.size * 8);
        vm.mem[vm.check(at)] = value;
        from += of.size;
        break;
      }
      case 'float':
        for (let i = 0; i < of.size; i++) view.setUint8(i, (bytes[from + i] as number | undefined) ?? 0xff);
        vm.mem[vm.check(at)] = of.size === 4 ? view.getFloat32(0, true) : view.getFloat64(0, true);
        from += of.size;
        break;
      case 'bool':
        vm.mem[vm.check(at)] = ((bytes[from] as number | undefined) ?? 0xff) !== 0 ? 1 : 0;
        from += 1;
        break;
      case 'arr':
        for (let i = 0; i < of.count; i++) get(at + i * slotsOf(of.of), of.of);
        break;
      case 'struct':
        for (const field of of.def.fields) get(at + field.offset, field.type);
        break;
      default:
        from += bytesOf(of, arch);
    }
  };
  get(address, type);
}

/* ------------------------------ Yerli işlevler ------------------------------ */

const math = (work: (x: number, y: number) => number): Native => (vm, args) => real(vm, work(args[0] as number, args[1] as number));
const symbolTest = (pattern: RegExp): Native => (_vm, args) => (pattern.test(String.fromCharCode((args[0] as number) & 0xff)) ? 1 : 0);

const self = (vm: Machine, args: Values): string => vm.mem[vm.check(args[0] as number)] as unknown as string;
const assign = (vm: Machine, args: Values, value: string): void => {
  vm.mem[vm.check(args[0] as number)] = value as unknown as number;
};
const lower = (value: string): string => value.replace(/[A-Z]/g, (letter) => letter.toLowerCase());
const upper = (value: string): string => value.replace(/[a-z]/g, (letter) => letter.toUpperCase());
const order = (a: string, b: string): number => (a === b ? 0 : a < b ? -1 : 1);

function numberText(value: number, base: number): string {
  if (base === 10) return String(value);
  return (value < 0 ? value + 2 ** 32 : value).toString(base);
}

/** avr-libc'nin rastgele sayı üreteci: gerçek kartla aynı dizi. */
export function nextRandom(vm: Machine): number {
  let x = vm.seed === 0 ? 123459876 : vm.seed;
  const high = Math.trunc(x / 127773);
  const low = x % 127773;
  x = 16807 * low - 2836 * high;
  if (x < 0) x += 0x7fffffff;
  vm.seed = x;
  return x;
}

export const CORE_NATIVES: Readonly<Record<string, Native>> = {
  /* Matematik */
  sin: math(Math.sin),
  cos: math(Math.cos),
  tan: math(Math.tan),
  asin: math(Math.asin),
  acos: math(Math.acos),
  atan: math(Math.atan),
  atan2: math(Math.atan2),
  sinh: math(Math.sinh),
  cosh: math(Math.cosh),
  tanh: math(Math.tanh),
  sqrt: math(Math.sqrt),
  cbrt: math(Math.cbrt),
  hypot: math((x, y) => Math.hypot(x, y)),
  pow: math((x, y) => x ** y),
  exp: math(Math.exp),
  log: math(Math.log),
  log10: math(Math.log10),
  log2: math(Math.log2),
  fabs: math(Math.abs),
  floor: math(Math.floor),
  ceil: math(Math.ceil),
  trunc: math(Math.trunc),
  fmod: math((x, y) => x % y),
  lround: (_vm, args) => long(Math.sign(args[0]) * Math.floor(Math.abs(args[0]) + 0.5)),
  isnan: (_vm, args) => (Number.isNaN(args[0]) ? 1 : 0),
  isinf: (_vm, args) => (Math.abs(args[0]) === Number.POSITIVE_INFINITY ? 1 : 0),
  isfinite: (_vm, args) => (Number.isFinite(args[0]) ? 1 : 0),

  /* Rastgele sayı */
  random: (vm, args) => {
    if (args.length === 0) return nextRandom(vm);
    const low = args.length > 1 ? (args[0] as number) : 0;
    const high = args.length > 1 ? (args[1] as number) : (args[0] as number);
    if (args.length > 1 ? low >= high : high === 0) return args.length > 1 ? low : 0;
    return low + (nextRandom(vm) % (high - low));
  },
  rand: (vm) => nextRandom(vm) % (vm.program.arch.intSize === 2 ? 0x8000 : 0x7fffffff),
  randomSeed: (vm, args) => {
    if (args[0] !== 0) vm.seed = Math.max(1, (args[0] as number) % 0x7fffffff);
  },
  srand: (vm, args) => {
    vm.seed = Math.max(1, (args[0] as number) % 0x7fffffff);
  },
  esp_random: (vm) => (nextRandom(vm) * 2 + (nextRandom(vm) & 1)) >>> 0,

  /* C dizeleri */
  strlen: (vm, args) => vm.text(args[0]).length,
  strcpy: (vm, args) => {
    vm.putText(args[0], vm.text(args[1]));
    return args[0];
  },
  strncpy: (vm, args) => {
    const source = vm.text(args[1]);
    const count = args[2] as number;
    if (count > 0) vm.check(args[0], count);
    for (let i = 0; i < count; i++) vm.mem[args[0] + i] = i < source.length ? (source.charCodeAt(i) << 24) >> 24 : 0;
    return args[0];
  },
  strlcpy: (vm, args) => {
    const source = vm.text(args[1]);
    vm.putText(args[0], source, args[2]);
    return source.length;
  },
  strcat: (vm, args) => {
    vm.putText((args[0] as number) + vm.text(args[0]).length, vm.text(args[1]));
    return args[0];
  },
  strncat: (vm, args) => {
    vm.putText((args[0] as number) + vm.text(args[0]).length, vm.text(args[1]).slice(0, args[2]));
    return args[0];
  },
  strcmp: (vm, args) => order(vm.text(args[0]), vm.text(args[1])),
  strncmp: (vm, args) => order(vm.text(args[0]).slice(0, args[2]), vm.text(args[1]).slice(0, args[2])),
  strcasecmp: (vm, args) => order(lower(vm.text(args[0])), lower(vm.text(args[1]))),
  strncasecmp: (vm, args) => order(lower(vm.text(args[0]).slice(0, args[2])), lower(vm.text(args[1]).slice(0, args[2]))),
  strchr: (vm, args) => {
    const code = (args[1] as number) & 0xff;
    const source = vm.text(args[0]);
    const at = code === 0 ? source.length : source.indexOf(String.fromCharCode(code));
    return at < 0 ? 0 : (args[0] as number) + at;
  },
  strrchr: (vm, args) => {
    const at = vm.text(args[0]).lastIndexOf(String.fromCharCode((args[1] as number) & 0xff));
    return at < 0 ? 0 : (args[0] as number) + at;
  },
  strstr: (vm, args) => {
    const at = vm.text(args[0]).indexOf(vm.text(args[1]));
    return at < 0 ? 0 : (args[0] as number) + at;
  },
  atoi: (vm, args) => {
    const { value } = parseLeadingInteger(vm.text(args[0]));
    return vm.program.arch.intSize === 2 ? (value << 16) >> 16 : long(value);
  },
  atol: (vm, args) => long(parseLeadingInteger(vm.text(args[0])).value),
  atof: (vm, args) => real(vm, parseLeadingFloat(vm.text(args[0])).value),
  __strtol: (vm, args) => {
    const { value, used } = parseLeadingInteger(vm.text(args[0]), args[2]);
    if (args[1] !== 0) vm.mem[vm.check(args[1])] = (args[0] as number) + used;
    return value;
  },
  strtod: (vm, args) => {
    const { value, used } = parseLeadingFloat(vm.text(args[0]));
    if (args[1] !== 0) vm.mem[vm.check(args[1])] = (args[0] as number) + used;
    return real(vm, value);
  },
  __numberText: (vm, args) => {
    vm.putText(args[1], numberText(args[0], args[2]));
    return args[1];
  },
  dtostrf: (vm, args) => {
    const [value, width, digits, target] = args as [number, number, number, number];
    const body = Number.isFinite(value) ? value.toFixed(Math.max(0, Math.min(20, digits))) : formatFloat(value, digits);
    vm.putText(target, width < 0 ? body.padEnd(-width) : body.padStart(width));
    return target;
  },
  sprintf: (vm, args, site) => {
    const made = formatFrom(vm, args, site, 1);
    vm.putText(args[0], made);
    vm.spend(made.length * 4);
    return made.length;
  },
  snprintf: (vm, args, site) => {
    const made = formatFrom(vm, args, site, 2);
    vm.putText(args[0], made, args[1]);
    vm.spend(made.length * 4);
    return made.length;
  },
  __format: (vm, args, site) => formatFrom(vm, args, site, 0),
  sscanf: (vm, args, site) => scanText(vm, vm.text(args[0]), vm.text(args[1]), args.slice(2), site.types.slice(2)),

  /* Karakter sınıfları */
  isDigit: symbolTest(/[0-9]/),
  isAlpha: symbolTest(/[A-Za-z]/),
  isAlphaNumeric: symbolTest(/[A-Za-z0-9]/),
  isSpace: symbolTest(/[ \t\n\v\f\r]/),
  isUpperCase: symbolTest(/[A-Z]/),
  isLowerCase: symbolTest(/[a-z]/),
  isHexadecimalDigit: symbolTest(/[0-9A-Fa-f]/),
  isPunct: symbolTest(/[!-/:-@[-`{-~]/),
  isPrintable: symbolTest(/[ -~]/),
  isControl: (_vm, args) => (((args[0] as number) & 0xff) < 32 || ((args[0] as number) & 0xff) === 127 ? 1 : 0),
  toupper: (_vm, args) => (args[0] >= 97 && args[0] <= 122 ? args[0] - 32 : args[0]),
  tolower: (_vm, args) => (args[0] >= 65 && args[0] <= 90 ? args[0] + 32 : args[0]),

  /* Bellek */
  memcpy: (vm, args, site) => {
    const count = slotCount(vm, args[2], site.types[1]);
    if (count > 0) {
      vm.check(args[0], count);
      vm.check(args[1], count);
      vm.mem.copyWithin(args[0], args[1], (args[1] as number) + count);
      vm.spend(count * 0.5);
    }
    return args[0];
  },
  memset: (vm, args, site) => {
    const count = slotCount(vm, args[2], site.types[0]);
    const target = pointee(site.types[0]);
    const byte = (args[1] as number) & 0xff;
    let value = byte;
    if (byte !== 0 && target?.kind === 'int' && target.size > 1) value = Number(BigInt.asIntN(32, BigInt(`0x${byte.toString(16).padStart(2, '0').repeat(target.size)}`)));
    if (count > 0) {
      vm.check(args[0], count);
      vm.mem.fill(value, args[0], (args[0] as number) + count);
      vm.spend(count * 0.25);
    }
    return args[0];
  },
  memcmp: (vm, args, site) => {
    const count = slotCount(vm, args[2], site.types[0]);
    if (count <= 0) return 0;
    vm.check(args[0], count);
    vm.check(args[1], count);
    for (let i = 0; i < count; i++) {
      const difference = (vm.mem[args[0] + i] as number) - (vm.mem[args[1] + i] as number);
      if (difference !== 0) return Math.sign(difference);
    }
    return 0;
  },
  malloc: (vm, args) => vm.allocate(args[0]),
  calloc: (vm, args) => vm.allocate((args[0] as number) * (args[1] as number)),
  free: (vm, args) => {
    vm.release(args[0]);
  },
  qsort: (vm, args, site) => {
    const [base, count, , compare] = args as [number, number, number, number];
    const target = pointee(site.types[0]);
    const width = target === null ? 1 : slotsOf(target);
    vm.check(base, count * width);
    const spare = vm.allocate(2 * width);
    const items: number[][] = [];
    for (let i = 0; i < count; i++) items.push(vm.mem.slice(base + i * width, base + (i + 1) * width));
    const load = (item: number[], at: number): void => item.forEach((value, i) => {
      vm.mem[at + i] = value;
    });
    items.sort((a, b) => {
      load(a, spare);
      load(b, spare + width);
      return vm.call(compare, [spare, spare + width], vm.time);
    });
    items.forEach((item, i) => load(item, base + i * width));
    vm.release(spare);
  },

  /* String */
  String: (vm, args, site) => {
    const type = plain(site.types[0]);
    const format = args.length > 1 ? (args[1] as number) : -1;
    if (type?.kind === 'int' && format >= 2 && format !== 10) return numberText(args[0], format);
    return printable(vm, args[0], type, format);
  },
  'String::length': (vm, args) => self(vm, args).length,
  'String::isEmpty': (vm, args) => (self(vm, args).length === 0 ? 1 : 0),
  'String::charAt': (vm, args) => {
    const code = self(vm, args).charCodeAt(args[1]);
    return Number.isNaN(code) ? 0 : (code << 24) >> 24;
  },
  'String::setCharAt': (vm, args) => {
    const text = self(vm, args);
    const at = args[1] as number;
    if (at >= 0 && at < text.length) assign(vm, args, text.slice(0, at) + String.fromCharCode((args[2] as number) & 0xff) + text.slice(at + 1));
  },
  'String::substring': (vm, args) => {
    const text = self(vm, args);
    let from = args[1] as number;
    let to = args.length > 2 && args[2] >= 0 ? (args[2] as number) : text.length;
    if (from > to) [from, to] = [to, from];
    return text.slice(Math.max(0, from), to);
  },
  'String::indexOf': (vm, args, site) => self(vm, args).indexOf(wording(vm, args[1], site.types[1]), args[2] as number),
  'String::lastIndexOf': (vm, args, site) => self(vm, args).lastIndexOf(wording(vm, args[1], site.types[1]), args[2] < 0 ? undefined : (args[2] as number)),
  'String::startsWith': (vm, args) => (self(vm, args).startsWith(args[1], args[2]) ? 1 : 0),
  'String::endsWith': (vm, args) => (self(vm, args).endsWith(args[1]) ? 1 : 0),
  'String::equals': (vm, args) => (self(vm, args) === args[1] ? 1 : 0),
  'String::equalsIgnoreCase': (vm, args) => (lower(self(vm, args)) === lower(args[1]) ? 1 : 0),
  'String::compareTo': (vm, args) => order(self(vm, args), args[1]),
  'String::concat': (vm, args, site) => {
    assign(vm, args, self(vm, args) + printable(vm, args[1], site.types[1]));
    return 1;
  },
  'String::replace': (vm, args, site) => {
    const find = wording(vm, args[1], site.types[1]);
    if (find.length > 0) assign(vm, args, self(vm, args).split(find).join(wording(vm, args[2], site.types[2])));
  },
  'String::remove': (vm, args) => {
    const text = self(vm, args);
    const from = args[1] as number;
    if (from < text.length) assign(vm, args, text.slice(0, from) + (args[2] < 0 ? '' : text.slice(from + (args[2] as number))));
  },
  'String::toUpperCase': (vm, args) => assign(vm, args, upper(self(vm, args))),
  'String::toLowerCase': (vm, args) => assign(vm, args, lower(self(vm, args))),
  'String::trim': (vm, args) => assign(vm, args, self(vm, args).replace(/^[ \t\n\v\f\r]+|[ \t\n\v\f\r]+$/g, '')),
  'String::toInt': (vm, args) => long(parseLeadingInteger(self(vm, args)).value),
  'String::toFloat': (vm, args) => Math.fround(parseLeadingFloat(self(vm, args)).value),
  'String::toDouble': (vm, args) => real(vm, parseLeadingFloat(self(vm, args)).value),
  'String::c_str': (vm, args) => vm.temporaryText(self(vm, args)),
  'String::toCharArray': (vm, args) => vm.putText(args[1], self(vm, args).slice(args[3]), args[2]),
  'String::reserve': () => 1,
};

/* ------------------------------ C++ önsözü ------------------------------ */

export const CORE_SOURCE = `
#define HIGH 0x1
#define LOW 0x0
#define INPUT 0x0
#define OUTPUT 0x1
#define INPUT_PULLUP 0x2
#define INPUT_PULLDOWN 0x3
#define OUTPUT_OPEN_DRAIN 0x4
#define CHANGE 1
#define FALLING 2
#define RISING 3
#define LSBFIRST 0
#define MSBFIRST 1
#define DEC 10
#define HEX 16
#define OCT 8
#define BIN 2
#define PI 3.1415926535897932384626433832795
#define HALF_PI 1.5707963267948966192313216916398
#define TWO_PI 6.283185307179586476925286766559
#define M_PI 3.14159265358979323846
#define DEG_TO_RAD 0.017453292519943295769236907684886
#define RAD_TO_DEG 57.295779513082320876798154814105
#define EULER 2.718281828459045235360287471352
#define NAN (0.0 / 0.0)
#define INFINITY (1.0 / 0.0)
#define RAND_MAX 0x7FFFFFFF
#define INT8_MAX 127
#define INT8_MIN (-128)
#define UINT8_MAX 255
#define INT16_MAX 32767
#define INT16_MIN (-32768)
#define UINT16_MAX 65535U
#define INT32_MAX 2147483647L
#define INT32_MIN (-2147483647L - 1)
#define UINT32_MAX 4294967295UL
#define LONG_MAX 2147483647L
#define LONG_MIN (-2147483647L - 1)
#define ULONG_MAX 4294967295UL
#define NULL 0
#define PROGMEM
#define IRAM_ATTR
#define ICACHE_RAM_ATTR
#define DRAM_ATTR
#define F(text) (text)
#define PSTR(text) (text)
#define FPSTR(text) (text)
#define pgm_read_byte(address) ((uint8_t)(*(address)))
#define pgm_read_byte_near(address) ((uint8_t)(*(address)))
#define pgm_read_word(address) (*(address))
#define pgm_read_word_near(address) (*(address))
#define pgm_read_dword(address) (*(address))
#define pgm_read_float(address) (*(address))
#define pgm_read_ptr(address) (*(address))
#define strlen_P strlen
#define strcpy_P strcpy
#define strncpy_P strncpy
#define strcat_P strcat
#define strcmp_P strcmp
#define strstr_P strstr
#define memcpy_P memcpy
#define sprintf_P sprintf
#define snprintf_P snprintf
#define min(a, b) ((a) < (b) ? (a) : (b))
#define max(a, b) ((a) > (b) ? (a) : (b))
#define abs(x) ((x) > 0 ? (x) : -(x))
#define constrain(amt, low, high) ((amt) < (low) ? (low) : ((amt) > (high) ? (high) : (amt)))
#define round(x) ((x) >= 0 ? (long)((x) + 0.5) : (long)((x) - 0.5))
#define radians(deg) ((deg) * DEG_TO_RAD)
#define degrees(rad) ((rad) * RAD_TO_DEG)
#define sq(x) ((x) * (x))
#define lowByte(w) ((uint8_t)((w) & 0xff))
#define highByte(w) ((uint8_t)((w) >> 8))
#define word(...) makeWord(__VA_ARGS__)
#define bitRead(value, bit) (((value) >> (bit)) & 0x01)
#define bitSet(value, bit) ((value) |= (1UL << (bit)))
#define bitClear(value, bit) ((value) &= ~(1UL << (bit)))
#define bitToggle(value, bit) ((value) ^= (1UL << (bit)))
#define bitWrite(value, bit, bitvalue) ((bitvalue) ? bitSet(value, bit) : bitClear(value, bit))
#define bit(b) (1UL << (b))
#define _BV(b) (1 << (b))
#define clockCyclesPerMicrosecond() (F_CPU / 1000000L)
#define microsecondsToClockCycles(a) ((a) * (F_CPU / 1000000L))

typedef char __FlashStringHelper;
typedef void (*voidFuncPtr)(void);

double sin(double x);
double cos(double x);
double tan(double x);
double asin(double x);
double acos(double x);
double atan(double x);
double atan2(double y, double x);
double sinh(double x);
double cosh(double x);
double tanh(double x);
double sqrt(double x);
double cbrt(double x);
double hypot(double x, double y);
double pow(double base, double exponent);
double exp(double x);
double log(double x);
double log10(double x);
double log2(double x);
double fabs(double x);
double floor(double x);
double ceil(double x);
double trunc(double x);
double fmod(double x, double y);
long lround(double x);
bool isnan(double x);
bool isinf(double x);
bool isfinite(double x);
double fmin(double a, double b) { return a < b ? a : b; }
double fmax(double a, double b) { return a > b ? a : b; }
float sinf(float x) { return sin(x); }
float cosf(float x) { return cos(x); }
float tanf(float x) { return tan(x); }
float atan2f(float y, float x) { return atan2(y, x); }
float sqrtf(float x) { return sqrt(x); }
float powf(float b, float e) { return pow(b, e); }
float expf(float x) { return exp(x); }
float logf(float x) { return log(x); }
float fabsf(float x) { return fabs(x); }
float floorf(float x) { return floor(x); }
float ceilf(float x) { return ceil(x); }
float fmodf(float x, float y) { return fmod(x, y); }
long labs(long x) { return x < 0 ? -x : x; }
double square(double x) { return x * x; }

long random();
long random(long high);
long random(long low, long high);
void randomSeed(unsigned long seed);
int rand();
void srand(unsigned int seed);
long map(long value, long fromLow, long fromHigh, long toLow, long toHigh) {
  return (value - fromLow) * (toHigh - toLow) / (fromHigh - fromLow) + toLow;
}
unsigned int makeWord(unsigned int w) { return w; }
unsigned int makeWord(byte h, byte l) { return ((unsigned int)h << 8) | l; }

size_t strlen(const char* text);
char* strcpy(char* to, const char* from);
char* strncpy(char* to, const char* from, size_t count);
size_t strlcpy(char* to, const char* from, size_t size);
char* strcat(char* to, const char* from);
char* strncat(char* to, const char* from, size_t count);
int strcmp(const char* a, const char* b);
int strncmp(const char* a, const char* b, size_t count);
int strcasecmp(const char* a, const char* b);
int strncasecmp(const char* a, const char* b, size_t count);
char* strchr(const char* text, int symbol);
char* strrchr(const char* text, int symbol);
char* strstr(const char* text, const char* find);
int atoi(const char* text);
long atol(const char* text);
double atof(const char* text);
long long __strtol(const char* text, char** end, int base);
long strtol(const char* text, char** end, int base) { return __strtol(text, end, base); }
unsigned long strtoul(const char* text, char** end, int base) { return __strtol(text, end, base); }
double strtod(const char* text, char** end);
char* __numberText(long long value, char* buffer, int base);
char* itoa(int value, char* buffer, int base) { return __numberText(value, buffer, base); }
char* ltoa(long value, char* buffer, int base) { return __numberText(value, buffer, base); }
char* utoa(unsigned int value, char* buffer, int base) { return __numberText(value, buffer, base); }
char* ultoa(unsigned long value, char* buffer, int base) { return __numberText(value, buffer, base); }
char* dtostrf(double value, signed char width, unsigned char digits, char* buffer);
int sprintf(char* buffer, const char* format, ...);
int snprintf(char* buffer, size_t size, const char* format, ...);
int sscanf(const char* text, const char* format, ...);
String __format(const char* format, ...);
char* strtok_r(char* text, const char* separators, char** state) {
  char* at = text != 0 ? text : *state;
  if (at == 0) return 0;
  while (*at != 0 && strchr(separators, *at) != 0) at++;
  if (*at == 0) { *state = 0; return 0; }
  char* start = at;
  while (*at != 0 && strchr(separators, *at) == 0) at++;
  if (*at == 0) *state = 0;
  else { *at = 0; *state = at + 1; }
  return start;
}
char* strtok(char* text, const char* separators) {
  static char* state = 0;
  return strtok_r(text, separators, &state);
}
void* memcpy(void* to, const void* from, size_t count);
void* memmove(void* to, const void* from, size_t count) { return memcpy(to, from, count); }
void* memset(void* target, int value, size_t count);
int memcmp(const void* a, const void* b, size_t count);
void* malloc(size_t size);
void* calloc(size_t count, size_t size);
void free(void* address);
void qsort(void* base, size_t count, size_t size, int (*compare)(const void*, const void*));

bool isDigit(int c);
bool isAlpha(int c);
bool isAlphaNumeric(int c);
bool isSpace(int c);
bool isUpperCase(int c);
bool isLowerCase(int c);
bool isHexadecimalDigit(int c);
bool isPunct(int c);
bool isPrintable(int c);
bool isControl(int c);
int toupper(int c);
int tolower(int c);
bool isWhitespace(int c) { return c == ' ' || c == 9; }
int isdigit(int c) { return isDigit(c); }
int isalpha(int c) { return isAlpha(c); }
int isalnum(int c) { return isAlphaNumeric(c); }
int isspace(int c) { return isSpace(c); }
int isupper(int c) { return isUpperCase(c); }
int islower(int c) { return isLowerCase(c); }
int isxdigit(int c) { return isHexadecimalDigit(c); }
int ispunct(int c) { return isPunct(c); }
int isprint(int c) { return isPrintable(c); }

class __String {
 public:
  unsigned int length();
  bool isEmpty();
  char charAt(unsigned int index);
  void setCharAt(unsigned int index, char symbol);
  String substring(unsigned int from);
  String substring(unsigned int from, int to);
  int indexOf(any find, unsigned int from = 0);
  int lastIndexOf(any find, int from = -1);
  bool startsWith(String prefix, unsigned int offset = 0);
  bool endsWith(String suffix);
  bool equals(String other);
  bool equalsIgnoreCase(String other);
  int compareTo(String other);
  bool concat(any value);
  void replace(any find, any with);
  void remove(unsigned int index, int count = -1);
  void toUpperCase();
  void toLowerCase();
  void trim();
  long toInt();
  float toFloat();
  double toDouble();
  const char* c_str();
  void toCharArray(char* buffer, unsigned int size, unsigned int index = 0);
  void getBytes(byte* buffer, unsigned int size, unsigned int index = 0) { toCharArray((char*)buffer, size, index); }
  bool reserve(unsigned int size);
};
`;
