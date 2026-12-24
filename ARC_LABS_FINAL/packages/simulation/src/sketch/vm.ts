/**
 * Derlenmiş programı çalıştıran yığın makinesi.
 *
 * Bellek tek bir göz dizisidir: [0: boş işaretçi | genel değişkenler | geçici metinler | yığın | kesme
 * yığını | öbek]. Zaman, yürütülen komut sayısından hesaplanır; yerli işlevler `time` alanını ilerletir.
 * Ana program ile kesme işlevleri ayrı "iplik"lerde yürür: kesme, ana programın zamanını kendi süresi
 * kadar öteler.
 */

import type { Compiled } from './compiler.ts';
import { SketchError } from './lexer.ts';
import type { SourcePosition } from './lexer.ts';
import { Pending, SketchFault } from './runtime.ts';
import type { Native, Wait } from './runtime.ts';

const TEXT_SLOTS = 4096;
const STACK_SLOTS = 8192;
const INTERRUPT_SLOTS = 2048;
const HEAP_SLOTS = 400_000;
const CALL_DEPTH = 1500;
/** Tek kesme işlevinin en çok komut sayısı. */
const INTERRUPT_OPS = 2_000_000;

/** İşlem numarasına (opcodes.ts, 33–42) göre türe kırpma. */
function wrap(op: number, value: number): number {
  switch (op) {
    case 0: return value;
    case 33: return (value << 24) >> 24;
    case 34: return value & 0xff;
    case 35: return (value << 16) >> 16;
    case 36: return value & 0xffff;
    case 37: return value | 0;
    case 38: return value >>> 0;
    case 39: return Number.isSafeInteger(value) ? value : Number(BigInt.asIntN(64, BigInt(Math.trunc(value))));
    case 40: return value >= 0 && Number.isSafeInteger(value) ? value : Number(BigInt.asUintN(64, BigInt(Math.trunc(value))));
    case 41: return Math.fround(value);
    default: return value ? 1 : 0;
  }
}

function wide(op: number, signed: boolean, a: number, b: number): number {
  const x = BigInt(Math.trunc(a));
  const y = BigInt(Math.trunc(b));
  const result = op === 0 ? x & y : op === 1 ? x | y : op === 2 ? x ^ y : op === 3 ? x << (y & 63n) : op === 4 ? x >> (y & 63n) : ~y;
  return Number(signed ? BigInt.asIntN(64, result) : BigInt.asUintN(64, result));
}

interface Fiber {
  readonly stack: number[];
  readonly calls: number[];
  readonly base: number;
  readonly limit: number;
  pc: number;
  sp: number;
  cp: number;
  fp: number;
  top: number;
  pending: Pending | null;
}

type Outcome = 'time' | 'wait' | 'halted' | 'returned' | 'break';

/** Hata ayıklayıcının durma noktası: asıl komutun yerine yazılır, derleyici üretmez. */
const BREAK = 255;

/** Çağrı zincirindeki bir halka: yürütülen konum ve yerel değişkenlerin başladığı göz. */
export interface Frame {
  readonly pc: number;
  readonly fp: number;
}

export interface MachineOptions {
  readonly natives: Readonly<Record<string, Native>>;
  /** Bir komutun süresi (ps). */
  readonly opPs: number;
  /** Bölme işleminin ek süresi (komut). */
  readonly divideOps: number;
}

/** Ana programın bir andaki tam durumu. */
export interface Snapshot {
  readonly mem: number[];
  readonly stack: number[];
  readonly calls: number[];
  readonly pc: number;
  readonly cp: number;
  readonly fp: number;
  readonly top: number;
  readonly time: number;
  readonly executed: number;
  readonly textAt: number;
  readonly free: ReadonlyMap<number, readonly number[]>;
  readonly blocks: ReadonlyMap<number, number>;
  readonly seed: number;
  readonly masked: boolean;
}

export class Machine {
  readonly program: Compiled;
  /** Yerli işlevlerin çalıştığı ortam (kart). */
  host: unknown = null;
  /** Bellek gözleri: sayı, metin ya da nesne tutar; hesap kolaylığı için sayı dizisi olarak anılır. */
  mem: number[];
  /** Rastgele sayı üretecinin durumu. */
  seed = 1;
  /** noInterrupts(): kesmeler bekletiliyor. */
  masked = false;
  /** Programın bulunduğu an (ps). */
  time = 0;
  /** Son sıfırlama anı: millis() buradan sayar. */
  epoch = 0;
  /** Durduran çalışma hatası. */
  fault: SketchError | null = null;
  /** Yürütülen komut sayısı. */
  executed = 0;
  /** Kesme işlevi yürütülüyor. */
  inInterrupt = false;

  private readonly options: MachineOptions;
  private readonly table: Native[];
  private readonly textBase: number;
  private readonly heapBase: number;
  private readonly main: Fiber;
  private readonly side: Fiber;
  private textAt = 0;
  /** Ana programın yürüttüğü kod; durma noktası varken programın kopyasıdır. */
  private code: number[];
  private stops: ReadonlySet<number> = new Set();
  private readonly free = new Map<number, number[]>();
  private readonly blocks = new Map<number, number>();

  constructor(program: Compiled, options: MachineOptions) {
    this.program = program;
    this.code = program.code;
    this.options = options;
    this.table = program.natives.map((name) => {
      const native = options.natives[name];
      if (native === undefined) throw new Error(`Yerli işlev yok: ${name}`);
      return native;
    });
    this.textBase = program.image.length;
    const stack = this.textBase + TEXT_SLOTS;
    const interrupt = stack + STACK_SLOTS;
    this.heapBase = interrupt + INTERRUPT_SLOTS;
    this.mem = new Array<number>(this.heapBase).fill(0);
    this.main = this.fiber(stack, interrupt);
    this.side = this.fiber(interrupt, this.heapBase);
    this.reset(0);
  }

  private fiber(base: number, limit: number): Fiber {
    return { stack: [], calls: [], base, limit, pc: 0, sp: 0, cp: 0, fp: base, top: base, pending: null };
  }

  /** Programı baştan başlatır. */
  reset(timePs: number): void {
    const { mem, program, main } = this;
    mem.length = this.heapBase;
    mem.fill(0);
    for (let i = 0; i < program.image.length; i++) mem[i] = program.image[i] as number;
    this.free.clear();
    this.blocks.clear();
    this.textAt = 0;
    main.pc = program.entry;
    main.sp = 0;
    main.cp = 0;
    main.fp = main.base;
    main.top = main.base;
    main.pending = null;
    this.time = timePs;
    this.epoch = timePs;
    this.fault = null;
    this.executed = 0;
    this.inInterrupt = false;
    this.seed = 1;
    this.masked = false;
  }

  /** Ana programın durumunu saklar; program bir beklemenin ortasındayken null. */
  snapshot(): Snapshot | null {
    const { main } = this;
    if (main.pending !== null || this.fault !== null) return null;
    return {
      mem: this.mem.slice(),
      stack: main.stack.slice(0, main.sp),
      calls: main.calls.slice(0, main.cp),
      pc: main.pc,
      cp: main.cp,
      fp: main.fp,
      top: main.top,
      time: this.time,
      executed: this.executed,
      textAt: this.textAt,
      free: new Map([...this.free].map(([size, list]) => [size, list.slice()])),
      blocks: new Map(this.blocks),
      seed: this.seed,
      masked: this.masked,
    };
  }

  /** Saklanan duruma döner. */
  restore(from: Snapshot): void {
    const { main } = this;
    this.mem = from.mem;
    from.stack.forEach((value, index) => {
      main.stack[index] = value;
    });
    main.sp = from.stack.length;
    from.calls.forEach((value, index) => {
      main.calls[index] = value;
    });
    main.pc = from.pc;
    main.cp = from.cp;
    main.fp = from.fp;
    main.top = from.top;
    main.pending = null;
    this.time = from.time;
    this.executed = from.executed;
    this.textAt = from.textAt;
    this.free.clear();
    from.free.forEach((list, size) => this.free.set(size, list.slice()));
    this.blocks.clear();
    from.blocks.forEach((size, address) => this.blocks.set(address, size));
    this.seed = from.seed;
    this.masked = from.masked;
    this.fault = null;
  }

  /** Programın bulunduğu satır. */
  get position(): SourcePosition {
    return this.positionOf(this.main.pc);
  }

  /** Programın beklediği koşul; beklemiyorsa null. */
  get waiting(): Wait | null {
    return this.main.pending?.wait ?? null;
  }

  /** Bekleyen işlemi sürdürür; ardından `run()` çağrılmalıdır. */
  resume(met: boolean): void {
    const { main } = this;
    const { pending } = main;
    if (pending === null) return;
    main.pending = null;
    try {
      this.deliver(main, pending.resume(met));
    } catch (error) {
      this.stop(error, main.pc);
    }
  }

  private deliver(fiber: Fiber, value: unknown): void {
    if (value instanceof Pending) fiber.pending = value;
    else fiber.stack[fiber.sp++] = (value ?? 0) as number;
  }

  /**
   * Ana programı `limitPs` anına, bir beklemeye ya da bir durma noktasına kadar yürütür. `leave`:
   * üzerinde durulan nokta bir kez geçilir.
   */
  run(limitPs: number, leave = false): Outcome {
    if (this.fault !== null) return 'halted';
    const { main } = this;
    if (main.pending !== null) return 'wait';
    if (leave && this.stops.has(main.pc)) {
      const at = main.pc;
      this.code[at] = this.program.code[at] as number;
      const outcome = this.execute(main, this.time + this.options.opPs);
      this.code[at] = BREAK;
      if (outcome !== 'time' || this.time >= limitPs) return outcome;
    }
    return this.execute(main, limitPs);
  }

  /** Ana programın durduğu kod konumları; kesme işlevleri ve geri çağrılar durmaz. */
  setStops(stops: ReadonlySet<number>): void {
    this.stops = stops;
    if (stops.size === 0) {
      this.code = this.program.code;
      return;
    }
    this.code = this.program.code.slice();
    for (const pc of stops) this.code[pc] = BREAK;
  }

  /** Ana programın çağrı zinciri, içteki işlevden dışarıya. */
  frames(): Frame[] {
    const { main } = this;
    const frames: Frame[] = [{ pc: main.pc, fp: main.fp }];
    for (let at = main.cp - 2; at >= 0; at -= 2) frames.push({ pc: main.calls[at] as number, fp: main.calls[at + 1] as number });
    return frames;
  }

  /**
   * İşlev işaretçisini hemen çalıştırır (kesme ya da kitaplık geri çağrısı). İçindeki beklemeler
   * beklenmeden sonuçlanır: gerçek kartta da kesme içinde delay() çalışmaz.
   */
  call(target: number, args: readonly number[], atPs: number): number {
    if (this.fault !== null || target <= 0 || this.inInterrupt) return 0;
    const { side } = this;
    const main = this.time;
    side.sp = 0;
    side.cp = 0;
    side.fp = side.base;
    side.top = side.base;
    side.pending = null;
    args.forEach((value) => {
      side.stack[side.sp++] = value;
    });
    this.inInterrupt = true;
    this.time = atPs;
    try {
      this.enter(side, target - 1);
      let left = INTERRUPT_OPS;
      while (this.fault === null) {
        const before = this.executed;
        const outcome = this.execute(side, this.time + 1000 * this.options.opPs);
        left -= this.executed - before;
        if (outcome === 'returned' || outcome === 'halted') break;
        if (outcome === 'wait') {
          const pending = side.pending as unknown as Pending;
          side.pending = null;
          this.deliver(side, pending.resume(false));
          left -= 10;
        }
        if (left <= 0) throw new SketchFault('Kesme işlevi bitmiyor (sonsuz döngü).');
      }
    } catch (error) {
      this.stop(error, side.pc);
    }
    this.inInterrupt = false;
    // Ana program bir beklemenin içindeyse (delay) bekleme uzamaz; değilse kesme süresi kadar ötelenir.
    this.time = Math.max(main, this.time);
    return side.sp > 0 ? (side.stack[0] as number) : 0;
  }

  private stop(error: unknown, pc: number): void {
    if (!(error instanceof SketchFault) && !(error instanceof SketchError)) throw error;
    this.fault = error instanceof SketchError ? error : new SketchError(error.message, this.positionOf(pc));
  }

  /** Kod konumunun kaynak satırı. */
  private positionOf(pc: number): SourcePosition {
    const { lines } = this.program;
    let low = 0;
    let high = lines.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if ((lines[middle] as { pc: number }).pc < pc) low = middle;
      else high = middle - 1;
    }
    return lines[low]?.at ?? { file: '', line: 1, column: 1 };
  }

  /* ------------------------------ Bellek ------------------------------ */

  /** Öbekten `slots` göz ayırır (sıfırlanmış). */
  allocate(slots: number): number {
    const size = Math.max(1, Math.floor(slots));
    const reused = this.free.get(size)?.pop();
    const address = reused ?? this.mem.length;
    if (reused === undefined) {
      if (address + size - this.heapBase > HEAP_SLOTS) throw new SketchFault('Bellek doldu: new / malloc ile ayrılan alanlar geri verilmiyor olabilir.');
      for (let i = 0; i < size; i++) this.mem.push(0);
    } else this.mem.fill(0, address, address + size);
    this.blocks.set(address, size);
    return address;
  }

  release(address: number): void {
    if (address === 0) return;
    const size = this.blocks.get(address);
    if (size === undefined) throw new SketchFault('delete / free: bu adres new ya da malloc ile ayrılmamış ya da zaten geri verilmiş.');
    this.blocks.delete(address);
    const list = this.free.get(size);
    if (list === undefined) this.free.set(size, [address]);
    else list.push(address);
  }

  check(address: number, count = 1): number {
    if (!(address > 0) || address + count > this.mem.length) {
      throw new SketchFault(address === 0 ? 'Boş işaretçi (NULL) kullanıldı.' : 'Geçersiz bellek adresi: dizi sınırı aşılmış ya da işaretçi yanlış.');
    }
    return address;
  }

  /** C dizesini (0 ile biten) okur. */
  text(address: number): string {
    let at = this.check(address);
    let out = '';
    for (; at < this.mem.length; at++) {
      const code = this.mem[at] as number;
      if (code === 0) return out;
      out += String.fromCharCode(code & 0xff);
    }
    throw new SketchFault('Metnin sonunda 0 karakteri yok.');
  }

  /** Metni 0 ile bitirerek yazar; `room` verilirse sığdığı kadarını. */
  putText(address: number, value: string, room = Number.POSITIVE_INFINITY): void {
    const count = Math.min(value.length, room - 1);
    if (count < 0) return;
    this.check(address, count + 1);
    for (let i = 0; i < count; i++) this.mem[address + i] = (value.charCodeAt(i) << 24) >> 24;
    this.mem[address + count] = 0;
  }

  /** Metnin geçici kopyası (String::c_str): halka biçiminde yeniden kullanılan alanda durur. */
  temporaryText(value: string): number {
    if (value.length + 1 > TEXT_SLOTS) {
      const address = this.allocate(value.length + 1);
      this.putText(address, value);
      return address;
    }
    if (this.textAt + value.length + 1 > TEXT_SLOTS) this.textAt = 0;
    const address = this.textBase + this.textAt;
    this.textAt += value.length + 1;
    this.putText(address, value);
    return address;
  }

  /** `count` gözü bayt dizisi olarak okur. */
  bytes(address: number, count: number): Uint8Array {
    const out = new Uint8Array(Math.max(0, count));
    if (count <= 0) return out;
    this.check(address, count);
    for (let i = 0; i < count; i++) out[i] = this.mem[address + i] as number;
    return out;
  }

  /** Nesnenin ilk gözündeki JavaScript karşılığı. */
  object<T>(address: number): T {
    const value = this.mem[this.check(address)] as unknown;
    if (typeof value !== 'object' || value === null) throw new SketchFault('Nesne kurulmadan kullanıldı.');
    return value as T;
  }

  setObject(address: number, value: object): void {
    this.mem[this.check(address)] = value as unknown as number;
  }

  /** Fazladan süre (µs). */
  spend(microseconds: number): void {
    this.time += Math.round(microseconds * 1e6);
  }

  get micros(): number {
    return Math.floor((this.time - this.epoch) / 1e6);
  }

  /* ------------------------------ Yürütme ------------------------------ */

  private enter(fiber: Fiber, index: number): void {
    const fn = this.program.functions[index];
    if (fn === undefined) throw new SketchFault('Boş ya da geçersiz işlev işaretçisi çağrıldı.');
    const { stack, calls } = fiber;
    const base = fiber.top;
    if (base + fn.frame > fiber.limit || fiber.cp > CALL_DEPTH * 2) {
      throw new SketchFault(`Yığın taştı: "${fn.name}" işlevi kendini durmadan çağırıyor ya da çok büyük yerel dizi var.`);
    }
    fiber.sp -= fn.params;
    calls[fiber.cp++] = fiber.pc;
    calls[fiber.cp++] = fiber.fp;
    for (let i = 0; i < fn.params; i++) this.mem[base + i] = stack[fiber.sp + i] as number;
    fiber.fp = base;
    fiber.top = base + fn.frame;
    fiber.pc = fn.entry;
  }

  private execute(fiber: Fiber, limit: number): Outcome {
    const { mem, program, table } = this;
    const code = fiber === this.main ? this.code : program.code;
    const { sites, constants, images, switches, vtables } = program;
    const { opPs, divideOps } = this.options;
    const { stack, calls } = fiber;
    let { pc, sp, fp } = fiber;
    let budget = Math.max(1, Math.ceil((limit - this.time) / opPs));
    let left = budget;
    let a = 0;
    let b = 0;
    try {
      for (;;) {
        if (left <= 0) {
          this.time += (budget - left) * opPs;
          this.executed += budget - left;
          fiber.pc = pc;
          fiber.sp = sp;
          return 'time';
        }
        left--;
        switch (code[pc++]) {
          case 0: // CONST
            stack[sp++] = constants[code[pc++] as number] as number;
            break;
          case 1: // INT
            stack[sp++] = code[pc++] as number;
            break;
          case 2: // LDL
            stack[sp++] = mem[fp + (code[pc++] as number)] as number;
            break;
          case 3: // STL
            mem[fp + (code[pc++] as number)] = stack[--sp] as number;
            break;
          case 4: // LDG
            stack[sp++] = mem[code[pc++] as number] as number;
            break;
          case 5: // STG
            mem[code[pc++] as number] = stack[--sp] as number;
            break;
          case 6: // LAL
            stack[sp++] = fp + (code[pc++] as number);
            break;
          case 7: // LD
            a = stack[sp - 1] as number;
            if (!(a > 0 && a < mem.length)) this.check(a);
            stack[sp - 1] = mem[a] as number;
            break;
          case 8: // ST
            b = stack[--sp] as number;
            a = stack[--sp] as number;
            if (!(a > 0 && a < mem.length)) this.check(a);
            mem[a] = b;
            if (code[pc++] !== 0) stack[sp++] = b;
            break;
          case 9: // POP
            sp--;
            break;
          case 10: // DUP
            stack[sp] = stack[sp - 1] as number;
            sp++;
            break;
          case 11: // SWAP
            a = stack[sp - 1] as number;
            stack[sp - 1] = stack[sp - 2] as number;
            stack[sp - 2] = a;
            break;
          case 12: // ADD (metinlerde birleştirme)
            b = stack[--sp] as number;
            stack[sp - 1] = (stack[sp - 1] as number) + b;
            break;
          case 13: // SUB
            b = stack[--sp] as number;
            stack[sp - 1] = (stack[sp - 1] as number) - b;
            break;
          case 14: // MUL
            b = stack[--sp] as number;
            stack[sp - 1] = (stack[sp - 1] as number) * b;
            break;
          case 15: // DIVI
            b = stack[--sp] as number;
            if (b === 0) throw new SketchFault('Sıfıra bölme.');
            stack[sp - 1] = Math.trunc((stack[sp - 1] as number) / b);
            left -= divideOps;
            break;
          case 16: // MODI
            b = stack[--sp] as number;
            if (b === 0) throw new SketchFault('Sıfıra bölme (%).');
            stack[sp - 1] = (stack[sp - 1] as number) % b;
            left -= divideOps;
            break;
          case 17: // DIVF
            b = stack[--sp] as number;
            stack[sp - 1] = (stack[sp - 1] as number) / b;
            left -= divideOps;
            break;
          case 18: // NEG
            stack[sp - 1] = 0 - (stack[sp - 1] as number);
            break;
          case 19: // NOT
            stack[sp - 1] = ~(stack[sp - 1] as number);
            break;
          case 20: // LNOT
            stack[sp - 1] = stack[sp - 1] ? 0 : 1;
            break;
          case 21: // AND
            b = stack[--sp] as number;
            stack[sp - 1] = (stack[sp - 1] as number) & b;
            break;
          case 22: // OR
            b = stack[--sp] as number;
            stack[sp - 1] = (stack[sp - 1] as number) | b;
            break;
          case 23: // XOR
            b = stack[--sp] as number;
            stack[sp - 1] = (stack[sp - 1] as number) ^ b;
            break;
          case 24: // SHL
            b = stack[--sp] as number;
            stack[sp - 1] = b > 31 ? 0 : (stack[sp - 1] as number) << b;
            break;
          case 25: // SHR
            b = stack[--sp] as number;
            stack[sp - 1] = (stack[sp - 1] as number) >> (b > 31 ? 31 : b);
            break;
          case 26: // USHR
            b = stack[--sp] as number;
            stack[sp - 1] = b > 31 ? 0 : (stack[sp - 1] as number) >>> b;
            break;
          case 27: // EQ
            b = stack[--sp] as number;
            stack[sp - 1] = stack[sp - 1] === b ? 1 : 0;
            break;
          case 28: // NE
            b = stack[--sp] as number;
            stack[sp - 1] = stack[sp - 1] === b ? 0 : 1;
            break;
          case 29: // LT
            b = stack[--sp] as number;
            stack[sp - 1] = (stack[sp - 1] as number) < b ? 1 : 0;
            break;
          case 30: // LE
            b = stack[--sp] as number;
            stack[sp - 1] = (stack[sp - 1] as number) <= b ? 1 : 0;
            break;
          case 31: // GT
            b = stack[--sp] as number;
            stack[sp - 1] = (stack[sp - 1] as number) > b ? 1 : 0;
            break;
          case 32: // GE
            b = stack[--sp] as number;
            stack[sp - 1] = (stack[sp - 1] as number) >= b ? 1 : 0;
            break;
          case 33: // W8
            stack[sp - 1] = ((stack[sp - 1] as number) << 24) >> 24;
            break;
          case 34: // W8U
            stack[sp - 1] = (stack[sp - 1] as number) & 0xff;
            break;
          case 35: // W16
            stack[sp - 1] = ((stack[sp - 1] as number) << 16) >> 16;
            break;
          case 36: // W16U
            stack[sp - 1] = (stack[sp - 1] as number) & 0xffff;
            break;
          case 37: // W32
            stack[sp - 1] = (stack[sp - 1] as number) | 0;
            break;
          case 38: // W32U
            stack[sp - 1] = (stack[sp - 1] as number) >>> 0;
            break;
          case 39: // W64
          case 40: // W64U
          case 41: // WF32
          case 42: // WBOOL
            stack[sp - 1] = wrap(code[pc - 1] as number, stack[sp - 1] as number);
            break;
          case 43: // TRUNC
            a = stack[sp - 1] as number;
            stack[sp - 1] = Number.isFinite(a) ? Math.trunc(a) : 0;
            break;
          case 44: // JMP
            pc = code[pc] as number;
            break;
          case 45: // JZ
            pc = stack[--sp] ? pc + 1 : (code[pc] as number);
            break;
          case 46: // JNZ
            pc = stack[--sp] ? (code[pc] as number) : pc + 1;
            break;
          case 47: // CALL
            fiber.pc = pc + 1;
            fiber.sp = sp;
            fiber.fp = fp;
            this.enter(fiber, code[pc] as number);
            pc = fiber.pc;
            sp = fiber.sp;
            fp = fiber.fp;
            break;
          case 48: // RET
          case 49: // RETV
            a = code[pc - 1] === 49 ? (stack[--sp] as number) : 0;
            fiber.top = fp;
            fp = calls[--fiber.cp] as number;
            pc = calls[--fiber.cp] as number;
            stack[sp++] = a;
            fiber.fp = fp;
            if (fiber.cp === 0 && fiber === this.side) {
              this.time += (budget - left) * opPs;
              this.executed += budget - left;
              fiber.sp = sp;
              return 'returned';
            }
            break;
          case 50: { // CALLP
            const count = code[pc] as number;
            a = stack[sp - count - 1] as number;
            fiber.pc = pc + 1;
            fiber.sp = sp;
            fiber.fp = fp;
            this.enter(fiber, a - 1);
            pc = fiber.pc;
            fp = fiber.fp;
            // İşaretçinin kendisi değerlerin altında duruyordu.
            sp = fiber.sp - 1;
            break;
          }
          case 51: { // CALLV
            const self = stack[sp - (code[pc + 1] as number) + (code[pc + 2] as number)] as number;
            const index = vtables[mem[this.check(self)] as number]?.[code[pc] as number] ?? -1;
            if (index < 0) throw new SketchFault('Saf sanal (= 0) işlev çağrıldı.');
            fiber.pc = pc + 3;
            fiber.sp = sp;
            fiber.fp = fp;
            this.enter(fiber, index);
            pc = fiber.pc;
            sp = fiber.sp;
            fp = fiber.fp;
            break;
          }
          case 52: { // NAT
            const count = code[pc + 1] as number;
            const site = sites[code[pc + 2] as number] as (typeof sites)[number];
            sp -= count;
            const args = stack.slice(sp, sp + count);
            this.time += (budget - left) * opPs;
            this.executed += budget - left;
            budget = 0;
            left = 0;
            const native = table[code[pc] as number] as Native;
            pc += 3;
            const value = native(this, args, site);
            if (value instanceof Pending) {
              fiber.pc = pc;
              fiber.sp = sp;
              fiber.pending = value;
              return 'wait';
            }
            stack[sp++] = (value ?? 0) as number;
            budget = Math.ceil((limit - this.time) / opPs);
            left = budget;
            break;
          }
          case 53: { // COPY
            const count = code[pc++] as number;
            b = stack[--sp] as number;
            a = stack[--sp] as number;
            this.check(a, count);
            this.check(b, count);
            if (a !== b) mem.copyWithin(b, a, a + count);
            left -= count >> 1;
            break;
          }
          case 54: // INCL
          case 55: // INCG
          case 56: { // INCA
            const op = code[pc - 1] as number;
            a = op === 56 ? this.check(stack[--sp] as number) : (code[pc++] as number) + (op === 54 ? fp : 0);
            const old = mem[a] as number;
            const value = wrap(code[pc + 1] as number, old + (code[pc] as number));
            mem[a] = value;
            const mode = code[pc + 2];
            pc += 3;
            if (mode === 1) stack[sp++] = value;
            else if (mode === 2) stack[sp++] = old;
            break;
          }
          case 57: // IDX
            b = stack[--sp] as number;
            stack[sp - 1] = (stack[sp - 1] as number) + b * (code[pc++] as number);
            break;
          case 58: // ADDI
            stack[sp - 1] = (stack[sp - 1] as number) + (code[pc++] as number);
            break;
          case 59: { // TOS
            const kind = code[pc++];
            a = stack[sp - 1] as number;
            const made = kind === 4 ? this.text(a) : kind === 3 ? formatFloat(a, 2) : kind === 2 ? String.fromCharCode(a & 0xff) : String(a);
            stack[sp - 1] = made as unknown as number;
            left -= 20;
            break;
          }
          case 60: { // SIDX
            b = stack[--sp] as number;
            const symbol = (stack[sp - 1] as unknown as string).charCodeAt(b);
            stack[sp - 1] = Number.isNaN(symbol) ? 0 : (symbol << 24) >> 24;
            break;
          }
          case 61: // MUL32
            b = stack[--sp] as number;
            stack[sp - 1] = Math.imul(stack[sp - 1] as number, b);
            break;
          case 62: // MUL32U
            b = stack[--sp] as number;
            stack[sp - 1] = Math.imul(stack[sp - 1] as number, b) >>> 0;
            break;
          case 63: // WIDE
            b = stack[--sp] as number;
            if (code[pc] === 5) stack[sp++] = wide(5, code[pc + 1] !== 0, 0, b);
            else stack[sp - 1] = wide(code[pc] as number, code[pc + 1] !== 0, stack[sp - 1] as number, b);
            pc += 2;
            break;
          case 64: { // ZERO
            const count = code[pc++] as number;
            a = this.check(stack[--sp] as number, count);
            mem.fill(0, a, a + count);
            break;
          }
          case 65: { // BLIT
            const values = images[code[pc++] as number] as number[];
            a = this.check(stack[--sp] as number, values.length);
            for (let i = 0; i < values.length; i++) mem[a + i] = values[i] as number;
            break;
          }
          case 66: { // SWITCH
            const chosen = switches[code[pc] as number] as (typeof switches)[number];
            pc = chosen.cases.get(stack[--sp] as number) ?? chosen.other;
            left -= 4;
            break;
          }
          case 67: // ALLOC
            a = stack[sp - 1] as number;
            if (a < 0) throw new SketchFault('new: dizi boyu eksi olamaz.');
            stack[sp - 1] = this.allocate(a * (code[pc++] as number));
            left -= 40;
            break;
          case 68: // FREE
            this.release(stack[--sp] as number);
            break;
          case BREAK:
            // Komut yürütülmedi: geri verilir ve konum onun üzerinde kalır.
            left++;
            this.time += (budget - left) * opPs;
            this.executed += budget - left;
            fiber.pc = pc - 1;
            fiber.sp = sp;
            return 'break';
          default:
            throw new Error(`Bilinmeyen komut: ${code[pc - 1]}`);
        }
      }
    } catch (error) {
      this.time += (budget - left) * opPs;
      this.executed += budget - left;
      fiber.pc = pc;
      fiber.sp = sp;
      this.stop(error, pc);
      return 'halted';
    }
  }
}

/** Arduino'nun kesirli sayı yazımı: sabit basamak, "nan", "inf", "ovf". */
export function formatFloat(value: number, digits: number): string {
  if (Number.isNaN(value)) return 'nan';
  if (!Number.isFinite(value)) return value > 0 ? 'inf' : '-inf';
  if (Math.abs(value) > 4294967040) return 'ovf';
  return value.toFixed(Math.min(20, Math.max(0, digits)));
}

