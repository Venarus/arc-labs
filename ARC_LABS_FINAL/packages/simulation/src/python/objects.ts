/**
 * Python değerlerinin JavaScript karşılıkları ve dilin değerler üzerindeki kuralları.
 *
 * Tam sayı `number` (güvenli aralığın dışında `bigint`), kesirli sayı `Float`, metin `string`, mantıksal değer
 * `boolean`, None `null`dır; ötekiler bu dosyadaki sınıflardır. Kesirli sayılar, kartlardaki MicroPython gibi
 * 32 bitliktir.
 */

import type { Code } from './compiler.ts';
import type { PythonMachine } from './vm.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */
export type Value = any;

export class Float {
  readonly v: number;
  constructor(value: number) {
    this.v = Math.fround(value);
  }
}

export class List {
  items: Value[];
  constructor(items: Value[] = []) {
    this.items = items;
  }
}

export class Tuple {
  readonly items: readonly Value[];
  /** namedtuple: öğe adları ve türün adı. */
  readonly fields: readonly string[] | null;
  readonly type: string;
  constructor(items: readonly Value[], fields: readonly string[] | null = null, type = 'tuple') {
    this.items = items;
    this.fields = fields;
    this.type = type;
  }
}

export class Dict {
  readonly map = new Map<unknown, [Value, Value]>();
  get(key: Value): Value | undefined {
    return this.map.get(hash(key))?.[1];
  }
  has(key: Value): boolean {
    return this.map.has(hash(key));
  }
  set(key: Value, value: Value): this {
    const id = hash(key);
    const known = this.map.get(id);
    if (known === undefined) this.map.set(id, [key, value]);
    else known[1] = value;
    return this;
  }
  delete(key: Value): boolean {
    return this.map.delete(hash(key));
  }
}

export class PySet {
  readonly map = new Map<unknown, Value>();
  constructor(items: Iterable<Value> = []) {
    for (const item of items) this.map.set(hash(item), item);
  }
}

export class Bytes {
  data: Uint8Array;
  readonly mutable: boolean;
  constructor(data: Uint8Array, mutable = false) {
    this.data = data;
    this.mutable = mutable;
  }
  /** Veri yollarının kullandığı bayt dizesi. */
  get text(): string {
    let text = '';
    for (const byte of this.data) text += String.fromCharCode(byte);
    return text;
  }
  static of(text: string, mutable = false): Bytes {
    return new Bytes(Uint8Array.from(text, (letter) => letter.charCodeAt(0) & 0xff), mutable);
  }
}

export class Range {
  readonly start: number;
  readonly stop: number;
  readonly step: number;
  constructor(start: number, stop: number, step: number) {
    this.start = start;
    this.stop = stop;
    this.step = step;
  }
  get length(): number {
    return Math.max(0, Math.ceil((this.stop - this.start) / this.step));
  }
}

export class Slice {
  readonly a: Value;
  readonly b: Value;
  readonly c: Value;
  constructor(a: Value, b: Value, c: Value) {
    this.a = a;
    this.b = b;
    this.c = c;
  }
  /** Uzunluğu `length` olan dizide seçilen yerler. */
  indices(length: number): number[] {
    const step = this.c === null ? 1 : toInt(this.c);
    if (step === 0) return raise('ValueError', 'slice step cannot be zero');
    const clamp = (value: Value, fallback: number): number => {
      if (value === null) return fallback;
      const at = toInt(value);
      return step > 0 ? Math.max(0, Math.min(length, at < 0 ? at + length : at)) : Math.max(-1, Math.min(length - 1, at < 0 ? at + length : at));
    };
    const [from, to] = step > 0 ? [clamp(this.a, 0), clamp(this.b, length)] : [clamp(this.a, length - 1), clamp(this.b, -1)];
    const found: number[] = [];
    for (let at = from; step > 0 ? at < to : at > to; at += step) found.push(at);
    return found;
  }
}

/** Sıradaki değeri veren nesne; bitince `STOP`. */
export const STOP = Symbol('stop');
export class Iter {
  readonly next: () => Value;
  readonly name: string;
  constructor(next: () => Value, name = 'iterator') {
    this.next = next;
    this.name = name;
  }
}

export interface Cell {
  v: Value;
}

export class Func {
  readonly code: Code;
  readonly globals: Map<string, Value>;
  readonly defaults: readonly Value[];
  readonly keywordDefaults: ReadonlyMap<string, Value>;
  readonly closure: readonly Cell[];
  /** İçinde tanımlandığı sınıf (super() için). */
  owner: Class | null = null;
  constructor(code: Code, globals: Map<string, Value>, defaults: readonly Value[], keywordDefaults: ReadonlyMap<string, Value>, closure: readonly Cell[]) {
    this.code = code;
    this.globals = globals;
    this.defaults = defaults;
    this.keywordDefaults = keywordDefaults;
    this.closure = closure;
  }
}

export type Keywords = ReadonlyMap<string, Value>;
export type NativeCall = (vm: PythonMachine, args: Value[], keywords: Keywords) => unknown;

export class Native {
  readonly name: string;
  readonly call: NativeCall;
  constructor(name: string, call: NativeCall) {
    this.name = name;
    this.call = call;
  }
}

/** Nesnesine bağlanmış işlev. */
export class Bound {
  readonly self: Value;
  readonly fn: Value;
  constructor(self: Value, fn: Value) {
    this.self = self;
    this.fn = fn;
  }
}

export class Class {
  readonly name: string;
  readonly bases: readonly Class[];
  readonly dict: Map<string, Value>;
  /** Yerleşik sınıf: nesnesini kendisi kurar. */
  readonly make: NativeCall | null;
  constructor(name: string, bases: readonly Class[] = [], dict = new Map<string, Value>(), make: NativeCall | null = null) {
    this.name = name;
    this.bases = bases;
    this.dict = dict;
    this.make = make ?? bases.find((base) => base.make !== null)?.make ?? null;
  }
  /** Sınıfta ya da atalarında, soldan sağa derinlemesine arar. */
  find(name: string): Value | undefined {
    const own = this.dict.get(name);
    if (own !== undefined) return own;
    for (const base of this.bases) {
      const found = base.find(name);
      if (found !== undefined) return found;
    }
    return undefined;
  }
  isA(other: Class): boolean {
    return this === other || this.bases.some((base) => base.isA(other));
  }
}

export class Obj {
  readonly cls: Class;
  readonly dict = new Map<string, Value>();
  /** Yerleşik sınıfların kendi verisi. */
  native: Value = null;
  constructor(cls: Class) {
    this.cls = cls;
  }
}

/** super(): aramaya sınıfın atalarından başlar. */
export class Super {
  readonly cls: Class;
  readonly self: Obj;
  constructor(cls: Class, self: Obj) {
    this.cls = cls;
    this.self = self;
  }
}

export class Module {
  readonly name: string;
  readonly dict: Map<string, Value>;
  constructor(name: string, dict: Map<string, Value> | Record<string, Value>) {
    this.name = name;
    this.dict = dict instanceof Map ? dict : new Map(Object.entries(dict));
  }
}

/* ------------------------------ istisnalar ------------------------------ */

export const EXCEPTIONS = new Map<string, Class>();
const exception = (name: string, base?: string): Class => {
  const made = new Class(name, base === undefined ? [] : [EXCEPTIONS.get(base) as Class]);
  EXCEPTIONS.set(name, made);
  return made;
};
exception('BaseException');
exception('Exception', 'BaseException');
for (const name of ['SystemExit', 'KeyboardInterrupt', 'GeneratorExit']) exception(name, 'BaseException');
for (const name of ['ArithmeticError', 'AssertionError', 'AttributeError', 'EOFError', 'ImportError', 'LookupError', 'MemoryError', 'NameError', 'OSError', 'RuntimeError', 'StopIteration', 'SyntaxError', 'TypeError', 'ValueError']) exception(name, 'Exception');
exception('IndexError', 'LookupError');
exception('KeyError', 'LookupError');
exception('OverflowError', 'ArithmeticError');
exception('ZeroDivisionError', 'ArithmeticError');
exception('NotImplementedError', 'RuntimeError');
exception('UnicodeError', 'ValueError');

/** Python istisnası, JavaScript'te taşınırken. */
export class Raised extends Error {
  readonly value: Obj;
  /** Atıldığı satırlar, içtekinden dışarıya. */
  readonly trace: { name: string; line: number; file: string }[] = [];
  constructor(value: Obj) {
    super(value.cls.name);
    this.value = value;
  }
}

export function exceptionOf(name: string, ...args: Value[]): Obj {
  const made = new Obj(EXCEPTIONS.get(name) as Class);
  made.dict.set('args', new Tuple(args));
  return made;
}

export function raise(name: string, ...args: Value[]): never {
  throw new Raised(exceptionOf(name, ...args));
}

/** Kartlardaki hata numaraları. */
const ERRNO: Readonly<Record<number, string>> = { 1: 'EPERM', 2: 'ENOENT', 5: 'EIO', 11: 'EAGAIN', 12: 'ENOMEM', 19: 'ENODEV', 22: 'EINVAL', 110: 'ETIMEDOUT', 111: 'ECONNREFUSED', 113: 'EHOSTUNREACH' };
export const osError = (number: number): never => raise('OSError', number);

export function describeException(value: Obj): string {
  const args = (value.dict.get('args') as Tuple | undefined)?.items ?? [];
  if (args.length === 0) return value.cls.name;
  const first = args[0];
  if (value.cls.name === 'OSError' && typeof first === 'number' && args.length === 1) return `OSError: [Errno ${first}] ${ERRNO[first] ?? ''}`.trimEnd();
  return `${value.cls.name}: ${args.length === 1 ? (value.cls.name === 'KeyError' ? repr(first) : str(first)) : repr(new Tuple(args))}`;
}

/* ------------------------------ tür adları ve karma ------------------------------ */

export function typeName(value: Value): string {
  if (value === null || value === undefined) return 'NoneType';
  switch (typeof value) {
    case 'number':
    case 'bigint':
      return 'int';
    case 'boolean':
      return 'bool';
    case 'string':
      return 'str';
    default:
  }
  if (value instanceof Float) return 'float';
  if (value instanceof List) return 'list';
  if (value instanceof Tuple) return value.type;
  if (value instanceof Dict) return 'dict';
  if (value instanceof PySet) return 'set';
  if (value instanceof Bytes) return value.mutable ? 'bytearray' : 'bytes';
  if (value instanceof Range) return 'range';
  if (value instanceof Slice) return 'slice';
  if (value instanceof Obj) return value.cls.name;
  if (value instanceof Class) return 'type';
  if (value instanceof Module) return 'module';
  if (value instanceof Bound) return 'bound_method';
  if (value instanceof Func || value instanceof Native) return 'function';
  if (value instanceof Iter) return value.name;
  return 'generator';
}

/** Sözlük ve küme anahtarı: 1, 1.0 ve True aynı anahtardır. */
export function hash(value: Value): unknown {
  switch (typeof value) {
    case 'number':
      return value;
    case 'boolean':
      return value ? 1 : 0;
    case 'string':
      return `s${value}`;
    case 'bigint':
      return `i${value}`;
    default:
  }
  if (value === null) return 'none';
  if (value instanceof Float) return Number.isInteger(value.v) ? value.v : `f${value.v}`;
  if (value instanceof Tuple) return `t(${value.items.map((item) => `${typeof hash(item)}:${String(hash(item))}`).join(',')})`;
  if (value instanceof Bytes && !value.mutable) return `b${value.text}`;
  if (value instanceof List || value instanceof Dict || value instanceof PySet || value instanceof Bytes) return raise('TypeError', `unhashable type: '${typeName(value)}'`);
  return value;
}

/* ------------------------------ sayılar ------------------------------ */

export const isInt = (value: Value): boolean => typeof value === 'number' || typeof value === 'bigint' || typeof value === 'boolean';
export const isNumber = (value: Value): boolean => isInt(value) || value instanceof Float;

/** Sayının JavaScript değeri. */
export function toNumber(value: Value): number {
  if (typeof value === 'number') return value;
  if (value instanceof Float) return value.v;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'bigint') return Number(value);
  return raise('TypeError', `can't convert ${typeName(value)} to float`);
}

export function toInt(value: Value): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'bigint') return Number(value);
  return raise('TypeError', `can't convert ${typeName(value)} to int`);
}

const big = (value: Value): bigint => (typeof value === 'bigint' ? value : BigInt(toInt(value)));
/** Büyük sonuç, sığdığı anda yine `number` olur. */
const whole = (value: bigint): number | bigint => (value >= -9007199254740991n && value <= 9007199254740991n ? Number(value) : value);

function wholes(op: string, a: Value, b: Value): Value {
  if (typeof a === 'number' && typeof b === 'number') {
    switch (op) {
      case '+':
      case '-':
      case '*': {
        const result = op === '+' ? a + b : op === '-' ? a - b : a * b;
        if (Number.isSafeInteger(result)) return result;
        break;
      }
      case '//':
        if (b === 0) return raise('ZeroDivisionError', 'divide by zero');
        return Math.floor(a / b);
      case '%': {
        if (b === 0) return raise('ZeroDivisionError', 'divide by zero');
        const rest = a % b;
        return rest !== 0 && rest < 0 !== b < 0 ? rest + b : rest === 0 ? 0 : rest;
      }
      case '&':
      case '|':
      case '^':
        if ((a | 0) === a && (b | 0) === b) return op === '&' ? a & b : op === '|' ? a | b : a ^ b;
        break;
      case '>>':
        if (b < 0) return raise('ValueError', 'negative shift count');
        return b > 60 ? (a < 0 ? -1 : 0) : Math.floor(a / 2 ** b);
      case '<<':
        if (b < 0) return raise('ValueError', 'negative shift count');
        if (b < 52 && Number.isSafeInteger(a * 2 ** b)) return a * 2 ** b;
        break;
      default:
    }
  }
  const [x, y] = [big(a), big(b)];
  switch (op) {
    case '+': return whole(x + y);
    case '-': return whole(x - y);
    case '*': return whole(x * y);
    case '&': return whole(x & y);
    case '|': return whole(x | y);
    case '^': return whole(x ^ y);
    case '<<': return whole(x << y);
    case '>>': return whole(x >> y);
    case '**': return y < 0n ? new Float(Number(x) ** Number(y)) : y > 4096n ? raise('OverflowError', 'overflow converting long int to machine word') : whole(x ** y);
    default: {
      if (y === 0n) return raise('ZeroDivisionError', 'divide by zero');
      const rest = ((x % y) + y) % y;
      return whole(op === '%' ? rest : (x - rest) / y);
    }
  }
}

/** Sayılar arasındaki işlem; sayı olmayanlar için `undefined`. */
export function arithmetic(op: string, a: Value, b: Value): Value | undefined {
  if (!isNumber(a) || !isNumber(b)) return undefined;
  if (op === '/') {
    const divisor = toNumber(b);
    return divisor === 0 ? raise('ZeroDivisionError', 'divide by zero') : new Float(toNumber(a) / divisor);
  }
  if (isInt(a) && isInt(b)) return typeof a === 'boolean' && typeof b === 'boolean' && '&|^'.includes(op) ? wholes(op, toInt(a), toInt(b)) !== 0 : wholes(op, typeof a === 'boolean' ? toInt(a) : a, typeof b === 'boolean' ? toInt(b) : b);
  const [x, y] = [toNumber(a), toNumber(b)];
  switch (op) {
    case '+': return new Float(x + y);
    case '-': return new Float(x - y);
    case '*': return new Float(x * y);
    case '**': return new Float(x ** y);
    case '//': return y === 0 ? raise('ZeroDivisionError', 'divide by zero') : new Float(Math.floor(x / y));
    case '%': return y === 0 ? raise('ZeroDivisionError', 'divide by zero') : new Float(x - Math.floor(x / y) * y);
    default: return undefined;
  }
}

/* ------------------------------ yazım ------------------------------ */

export function floatText(value: number): string {
  if (Number.isNaN(value)) return 'nan';
  if (!Number.isFinite(value)) return value > 0 ? 'inf' : '-inf';
  const text = general(value, 7);
  return /[.e]/.test(text) ? text : `${text}.0`;
}

/** C'nin %g biçimi. */
function general(value: number, digits: number): string {
  if (value === 0) return Object.is(value, -0) ? '-0' : '0';
  const exponent = Number(value.toExponential(Math.max(0, digits - 1)).split('e')[1]);
  if (exponent < -4 || exponent >= digits) {
    const [mantissa, power] = value.toExponential(Math.max(0, digits - 1)).split('e') as [string, string];
    const short = mantissa.includes('.') ? mantissa.replace(/\.?0+$/, '') : mantissa;
    return `${short}e${power[0]}${power.slice(1).padStart(2, '0')}`;
  }
  const fixed = value.toFixed(Math.max(0, digits - 1 - exponent));
  return fixed.includes('.') ? fixed.replace(/\.?0+$/, '') : fixed;
}

const quoted = (text: string): string => {
  const mark = text.includes("'") && !text.includes('"') ? '"' : "'";
  const body = text.replace(/[\\\n\r\t\x00-\x1f\x7f]/g, (letter) => (letter === '\\' ? '\\\\' : letter === '\n' ? '\\n' : letter === '\r' ? '\\r' : letter === '\t' ? '\\t' : `\\x${letter.charCodeAt(0).toString(16).padStart(2, '0')}`));
  return `${mark}${mark === "'" ? body.replace(/'/g, "\\'") : body}${mark}`;
};

/** Kullanıcı sınıflarının __repr__ / __str__ işlevini çağıran makine; makine kurulurken verilir. */
let speak: ((value: Obj, method: '__repr__' | '__str__') => string | null) | null = null;
export const setSpeaker = (speaker: typeof speak): void => {
  speak = speaker;
};

export function repr(value: Value): string {
  if (value === null || value === undefined) return 'None';
  switch (typeof value) {
    case 'boolean':
      return value ? 'True' : 'False';
    case 'number':
    case 'bigint':
      return String(value);
    case 'string':
      return quoted(value);
    default:
  }
  if (value instanceof Float) return floatText(value.v);
  if (value instanceof List) return `[${value.items.map(repr).join(', ')}]`;
  if (value instanceof Tuple) {
    if (value.fields !== null) return `${value.type}(${value.items.map((item, index) => `${(value.fields as string[])[index]}=${repr(item)}`).join(', ')})`;
    return `(${value.items.map(repr).join(', ')}${value.items.length === 1 ? ',' : ''})`;
  }
  if (value instanceof Dict) return `{${[...value.map.values()].map(([key, item]) => `${repr(key)}: ${repr(item)}`).join(', ')}}`;
  if (value instanceof PySet) return value.map.size === 0 ? 'set()' : `{${[...value.map.values()].map(repr).join(', ')}}`;
  if (value instanceof Bytes) {
    const body = Array.from(value.data, (byte) => (byte === 0x5c ? '\\\\' : byte === 0x27 ? "\\'" : byte === 0x0a ? '\\n' : byte === 0x0d ? '\\r' : byte === 0x09 ? '\\t' : byte >= 32 && byte < 127 ? String.fromCharCode(byte) : `\\x${byte.toString(16).padStart(2, '0')}`)).join('');
    return value.mutable ? `bytearray(b'${body}')` : `b'${body}'`;
  }
  if (value instanceof Range) return `range(${value.start}, ${value.stop}${value.step === 1 ? '' : `, ${value.step}`})`;
  if (value instanceof Class) return `<class '${value.name}'>`;
  if (value instanceof Module) return `<module '${value.name}'>`;
  if (value instanceof Func) return `<function ${value.code.name}>`;
  if (value instanceof Native) return `<function ${value.name}>`;
  if (value instanceof Bound) return '<bound_method>';
  if (value instanceof Obj) {
    const own = speak?.(value, '__repr__');
    if (typeof own === 'string') return own;
    if (value.dict.has('args') && value.cls.isA(EXCEPTIONS.get('BaseException') as Class)) return `${value.cls.name}(${(value.dict.get('args') as Tuple).items.map(repr).join(', ')}${(value.dict.get('args') as Tuple).items.length === 1 ? ',' : ''})`;
    return `<${value.cls.name} object>`;
  }
  return `<${typeName(value)}>`;
}

export function str(value: Value): string {
  if (typeof value === 'string') return value;
  if (value instanceof Obj) {
    const own = speak?.(value, '__str__');
    if (typeof own === 'string') return own;
    const args = value.dict.get('args');
    if (args instanceof Tuple && value.cls.isA(EXCEPTIONS.get('BaseException') as Class)) {
      const described = describeException(value);
      return args.items.length === 0 ? '' : described.slice(value.cls.name.length + 2);
    }
  }
  return repr(value);
}

/** Biçim yazımı: [[doldurma]hiza][işaret][#][0][genişlik][,][.basamak][tür]. */
export function formatValue(value: Value, spec: string): string {
  if (spec === '') return str(value);
  const match = /^(?:(.)?([<>^=]))?([-+ ])?(#)?(0)?(\d+)?([,_])?(?:\.(\d+))?([bcdeEfFgGnosxX%])?$/su.exec(spec);
  if (match === null) return raise('ValueError', 'invalid format specifier');
  const [, fill, align, sign, alternate, zero, width, group, precision, type] = match;
  const digits = precision === undefined ? null : Number(precision);
  let body: string;
  let mark = '';
  if (isNumber(value) && type !== 's' && !(typeof value === 'boolean' && type === undefined)) {
    const floating = value instanceof Float || (type !== undefined && 'eEfFgG%'.includes(type));
    if (value instanceof Float && type !== undefined && 'bcdoxX'.includes(type)) return raise('ValueError', `unknown format code '${type}' for object of type 'float'`);
    const negative = floating ? toNumber(value) < 0 || Object.is(toNumber(value), -0) : value < 0;
    mark = negative ? '-' : sign === '+' || sign === ' ' ? sign : '';
    if (floating) {
      const size = Math.abs(toNumber(value));
      if (!Number.isFinite(size)) body = Number.isNaN(size) ? 'nan' : 'inf';
      else if (type === undefined) body = digits === null ? floatText(size) : general(size, Math.max(1, digits));
      else if (type === 'f' || type === 'F') body = size.toFixed(digits ?? 6);
      else if (type === '%') body = `${(size * 100).toFixed(digits ?? 6)}%`;
      else if (type === 'e' || type === 'E') body = size.toExponential(digits ?? 6).replace(/e([+-])(\d)$/, 'e$10$2');
      else body = general(size, Math.max(1, digits ?? 6));
      if (type === 'E' || type === 'G') body = body.toUpperCase();
    } else {
      const size = value < 0 ? -value : typeof value === 'boolean' ? toInt(value) : value;
      const radix = type === 'b' ? 2 : type === 'o' ? 8 : type === 'x' || type === 'X' ? 16 : 10;
      body = type === 'c' ? String.fromCodePoint(Number(size)) : size.toString(radix);
      if (type === 'X') body = body.toUpperCase();
      if (alternate !== undefined && radix !== 10) mark += radix === 2 ? '0b' : radix === 8 ? '0o' : type === 'X' ? '0X' : '0x';
    }
    if (group !== undefined) body = body.replace(/^\d+/, (head) => head.replace(/\B(?=(\d{3})+$)/g, group));
  } else {
    if (type !== undefined && type !== 's') return raise('ValueError', `unknown format code '${type}' for object of type '${typeName(value)}'`);
    body = str(value);
    if (digits !== null) body = body.slice(0, digits);
  }
  const room = Math.max(0, Number(width ?? 0) - mark.length - [...body].length);
  const pad = fill ?? (zero === undefined ? ' ' : '0');
  const side = align ?? (zero !== undefined && isNumber(value) ? '=' : isNumber(value) ? '>' : '<');
  if (side === '=') return mark + pad.repeat(room) + body;
  if (side === '<') return mark + body + pad.repeat(room);
  if (side === '>') return pad.repeat(room) + mark + body;
  return pad.repeat(Math.floor(room / 2)) + mark + body + pad.repeat(Math.ceil(room / 2));
}

/** `"%5.1f" % değer` */
export function percentFormat(text: string, given: Value): string {
  const values = given instanceof Tuple ? [...given.items] : [given];
  let used = 0;
  const made = text.replace(/%(?:\((\w+)\))?([-+ #0]*)(\*|\d+)?(?:\.(\d+))?([diouxXeEfFgGcrs%])/g, (_, key: string | undefined, flags: string, width: string | undefined, precision: string | undefined, type: string) => {
    if (type === '%') return '%';
    const take = (): Value => (used < values.length ? values[used++] : raise('TypeError', 'format string needs more arguments'));
    const room = width === '*' ? String(toInt(take())) : (width ?? '');
    const value = key === undefined ? take() : (given as Dict).get(key);
    const left = flags.includes('-') ? '<' : '';
    const sign = flags.includes('+') ? '+' : flags.includes(' ') ? ' ' : '';
    if (type === 's' || type === 'r') return formatValue(type === 'r' ? repr(value) : str(value), `${left === '' ? '>' : left}${room}${precision === undefined ? '' : `.${precision}`}`);
    if (type === 'c' && typeof value === 'string') return formatValue(value, `${left === '' ? '>' : left}${room}`);
    const kind = type === 'i' || type === 'u' ? 'd' : type;
    const number = 'dxXoc'.includes(kind) && value instanceof Float ? Math.trunc(value.v) : value;
    if (!isNumber(number)) return raise('TypeError', `can't convert ${typeName(value)} to ${'dxXoc'.includes(kind) ? 'int' : 'float'}`);
    return formatValue(number, `${left}${sign}${flags.includes('#') ? '#' : ''}${flags.includes('0') && left === '' ? '0' : ''}${room}${precision === undefined || 'dxXoc'.includes(kind) ? '' : `.${precision}`}${kind}`);
  });
  if (used < values.length && !(given instanceof Dict)) return raise('TypeError', 'format string didn\'t convert all arguments');
  return made;
}

/* ------------------------------ eşitlik ve sıra ------------------------------ */

export function equal(a: Value, b: Value): boolean {
  if (a === b) return true;
  if (isNumber(a) && isNumber(b)) return toNumber(a) === toNumber(b);
  if (a instanceof List && b instanceof List) return a.items.length === b.items.length && a.items.every((item, index) => equal(item, b.items[index]));
  if (a instanceof Tuple && b instanceof Tuple) return a.items.length === b.items.length && a.items.every((item, index) => equal(item, b.items[index]));
  if (a instanceof Bytes && b instanceof Bytes) return a.text === b.text;
  if (a instanceof Dict && b instanceof Dict) return a.map.size === b.map.size && [...a.map].every(([key, entry]) => b.map.has(key) && equal(entry[1], b.map.get(key)?.[1]));
  if (a instanceof PySet && b instanceof PySet) return a.map.size === b.map.size && [...a.map.keys()].every((key) => b.map.has(key));
  if (a instanceof Range && b instanceof Range) return a.start === b.start && a.length === b.length && a.step === b.step;
  return false;
}

/** a < b ise eksi, eşitse 0, büyükse artı; sıralanamayanlarda `null`. */
export function order(a: Value, b: Value): number | null {
  if (isNumber(a) && isNumber(b)) {
    if (typeof a === 'bigint' || typeof b === 'bigint') {
      const [x, y] = [a instanceof Float ? a.v : a, b instanceof Float ? b.v : b];
      return x < y ? -1 : x > y ? 1 : 0;
    }
    return toNumber(a) - toNumber(b);
  }
  if (typeof a === 'string' && typeof b === 'string') return a < b ? -1 : a > b ? 1 : 0;
  if (a instanceof Bytes && b instanceof Bytes) return a.text < b.text ? -1 : a.text > b.text ? 1 : 0;
  if ((a instanceof List && b instanceof List) || (a instanceof Tuple && b instanceof Tuple)) {
    for (let index = 0; index < Math.min(a.items.length, b.items.length); index++) {
      if (!equal(a.items[index], b.items[index])) return order(a.items[index], b.items[index]);
    }
    return a.items.length - b.items.length;
  }
  return null;
}
