/**
 * MicroPython programını yürüten makine. Karta, C++ defterlerinin makinesiyle (sketch/vm.ts) aynı yüzü gösterir:
 * zaman yürütülen komutlarla ilerler, yerleşik işlevler `Pending` dönerek programı bekletebilir.
 *
 * Farkı: programın geçmiş bir anına dönülemez (`snapshot` hep null), bu yüzden bacaklar her zaman devrenin o
 * anki durumundan okunur. Zamanlayıcı ve bacak kesmeleri, MicroPython'un zamanlayıcısı gibi iki komut arasında çalışır.
 */

import { SketchError } from '../sketch/lexer.ts';
import type { SourcePosition } from '../sketch/lexer.ts';
import { after, Pending, SketchFault } from '../sketch/runtime.ts';
import type { Wait } from '../sketch/runtime.ts';
import { builtinAttribute, BUILTINS, iterate, truthy } from './builtins.ts';
import { OP } from './compiler.ts';
import type { CallShape, ClassShape, Code, FunctionShape } from './compiler.ts';
import {
  arithmetic, Bound, Bytes, Class, describeException, Dict, equal, EXCEPTIONS, exceptionOf, Float, formatValue, Func, hash, isNumber, Iter, List, Module, Native, Obj,
  order, percentFormat, PySet, raise, Raised, Range, repr, setSpeaker, Slice, STOP, str, Super, toInt, toNumber, Tuple, typeName,
} from './objects.ts';
import type { Cell, Keywords, Value } from './objects.ts';

type After =
  | { kind: 'value' }
  | { kind: 'object'; value: Obj }
  | { kind: 'class'; shape: ClassShape; bases: readonly Class[] }
  | { kind: 'module'; module: Module }
  /** İç içe yürütmenin sonu: değer JavaScript'e döner. */
  | { kind: 'boundary' }
  | { kind: 'loop'; generator: Generator; target: number }
  | { kind: 'advance'; generator: Generator };

class Frame {
  pc = 0;
  readonly stack: Value[] = [];
  readonly blocks: { target: number; depth: number }[] = [];
  handling: Obj | null = null;
  after: After = { kind: 'value' };
  readonly code: Code;
  readonly locals: Value[];
  readonly globals: Map<string, Value>;
  /** Sınıf gövdesinin adları. */
  readonly names: Map<string, Value> | null;
  readonly fn: Func | null;
  constructor(code: Code, globals: Map<string, Value>, names: Map<string, Value> | null = null, fn: Func | null = null) {
    this.code = code;
    this.globals = globals;
    this.names = names;
    this.fn = fn;
    this.locals = new Array<Value>(code.slots.length).fill(undefined);
  }
}

export class Generator {
  readonly frame: Frame;
  state: 'ready' | 'running' | 'done' = 'ready';
  constructor(frame: Frame) {
    this.frame = frame;
  }
}

export type Outcome = 'time' | 'wait' | 'halted' | 'returned' | 'break';

export interface PythonMachineOptions {
  /** Bir komutun süresi (ps). */
  readonly opPs: number;
  /** import ile gelen modül; bilinmeyen ad için null. */
  readonly load: (vm: PythonMachine, name: string) => Module | Code | null;
}

const EMPTY: Keywords = new Map();
const MAX_DEPTH = 100;
/** Bir geri çağrının en çok komut sayısı. */
const CALLBACK_OPS = 4_000_000;

/** Sık yapılan yanlışların Türkçe açıklaması. */
const ADVICE: Readonly<Record<string, string>> = {
  NameError: 'Bu ad tanımlanmamış: yazımını ve gerekliyse "import" satırını denetleyin.',
  AttributeError: 'Bu nesnenin böyle bir özelliği yok.',
  IndexError: 'Dizide o sırada bir öğe yok.',
  KeyError: 'Sözlükte bu anahtar yok.',
  ZeroDivisionError: 'Sıfıra bölme.',
  ImportError: 'Bu modül benzetimde yok.',
};

const DUNDER: Readonly<Record<string, string>> = { '+': 'add', '-': 'sub', '*': 'mul', '/': 'truediv', '//': 'floordiv', '%': 'mod', '**': 'pow', '&': 'and', '|': 'or', '^': 'xor', '<<': 'lshift', '>>': 'rshift' };
const COMPARISONS: Readonly<Record<string, string>> = { '<': 'lt', '>': 'gt', '<=': 'le', '>=': 'ge', '==': 'eq', '!=': 'ne' };

export class PythonMachine {
  /** Yerleşik işlevlerin çalıştığı ortam (kart). */
  host: unknown = null;
  time = 0;
  epoch = 0;
  fault: SketchError | null = null;
  executed = 0;
  masked = false;
  inInterrupt = false;
  seed = 1;
  readonly globals = new Map<string, Value>();
  readonly modules = new Map<string, Module>();
  /** Bir satırda durulup durulmayacağı (hata ayıklayıcı); null: hiç durulmaz. */
  breaks: ((line: number, depth: number) => boolean) | null = null;
  /** Seri kapı: print(), input() ve yakalanmayan istisnanın dökümü. */
  port: { write(text: string): unknown; readLine(): unknown } | null = null;

  readonly program: Code;
  private readonly options: PythonMachineOptions;
  private frames: Frame[] = [];
  private pending: Pending | null = null;

  constructor(program: Code, options: PythonMachineOptions) {
    this.program = program;
    this.options = options;
    this.reset(0);
  }

  reset(timePs: number): void {
    this.time = timePs;
    this.epoch = timePs;
    this.fault = null;
    this.executed = 0;
    this.masked = false;
    this.inInterrupt = false;
    this.seed = 1;
    this.pending = null;
    this.globals.clear();
    this.globals.set('__name__', '__main__');
    this.modules.clear();
    this.frames = [new Frame(this.program, this.globals)];
  }

  snapshot(): null {
    return null;
  }
  restore(): void {
    // Kopya alınmadığı için dönülecek bir an da yoktur.
  }

  get position(): SourcePosition {
    return { file: '', line: this.line, column: 1 };
  }

  /** Kullanıcı programında bulunulan satır; hazır modülün içindeyken onu çağıran satır. */
  get line(): number {
    for (let at = this.frames.length - 1; at >= 0; at--) {
      const { code, pc } = this.frames[at] as Frame;
      if (code.file === '') return code.lines[Math.min(pc, code.lines.length - 1)] as number;
    }
    return 0;
  }

  /** İçteki kullanıcı işlevinden dışarıya: adı, satırı ve değişkenleri. */
  userFrames(): { name: string; line: number; locals: Map<string, Value> }[] {
    return this.frames
      .filter((frame) => frame.code.file === '')
      .reverse()
      .map(({ code, pc, locals }) => ({
        name: code.name,
        line: code.lines[Math.min(pc, code.lines.length - 1)] as number,
        locals: new Map(code.slots.flatMap((name, slot): [string, Value][] => {
          const cell = code.cells.includes(slot) || code.frees.includes(slot);
          const value = cell ? (locals[slot] as Cell | undefined)?.v : locals[slot];
          return value === undefined || name.startsWith('.') ? [] : [[name, value]];
        })),
      }));
  }

  get waiting(): Wait | null {
    return this.pending?.wait ?? null;
  }

  resume(met: boolean): void {
    const { pending } = this;
    if (pending === null) return;
    this.pending = null;
    try {
      this.deliver(pending.resume(met));
    } catch (error) {
      this.caught(error, 0);
    }
  }

  private deliver(value: unknown): void {
    if (value instanceof Pending) this.pending = value;
    else (this.frames[this.frames.length - 1] as Frame).stack.push(value === undefined ? null : value);
  }

  run(limitPs: number, leave = false): Outcome {
    if (this.fault !== null) return 'halted';
    if (this.pending !== null) return 'wait';
    this.listen();
    return this.execute(limitPs, 0, leave);
  }

  /** repr/str içinden bu makinenin sınıflarına ulaşılır; birden çok kart olabilir. */
  private listen(): void {
    setSpeaker((value, method) => {
      const fn = value.cls.find(method);
      return fn instanceof Func || fn instanceof Native ? str(this.callNow(new Bound(value, fn), [])) : null;
    });
  }

  output(text: string): unknown {
    return after(this.port?.write(text) ?? null, () => null);
  }
  readLine(): unknown {
    return this.port?.readLine() ?? raise('EOFError');
  }

  spend(microseconds: number): void {
    this.time += Math.max(0, microseconds) * 1e6;
  }
  get micros(): number {
    return Math.floor((this.time - this.epoch) / 1e6);
  }

  /* ------------------------------ çağrı ------------------------------ */

  /** Çağrılabilen bir değeri çağırır: ya hemen değer (ya da bekleme) döner ya da yeni bir çerçeve açılır (`undefined`). */
  private invoke(callee: Value, args: Value[], keywords: Keywords, after: After): unknown {
    if (callee instanceof Bound) return this.invoke(callee.fn, [callee.self, ...args], keywords, after);
    if (callee instanceof Native) return callee.call(this, args, keywords) ?? null;
    if (callee instanceof Func) {
      const frame = this.bind(callee, args, keywords);
      if (callee.code.generator) return new Generator(frame);
      frame.after = after;
      this.enter(frame);
      return undefined;
    }
    if (callee instanceof Class) {
      const init = callee.find('__init__');
      // Yerleşik sınıftan türetilen sınıfın kendi __init__'i, üst sınıfınkini super() ile çağırır.
      if (callee.make !== null && !(init instanceof Func)) return callee.make(this, [callee, ...args], keywords) ?? null;
      const made = new Obj(callee);
      const failure = callee.isA(EXCEPTIONS.get('BaseException') as Class);
      if (failure) made.dict.set('args', new Tuple(args));
      if (init instanceof Func) {
        const frame = this.bind(init, [made, ...args], keywords);
        frame.after = after.kind === 'boundary' ? after : { kind: 'object', value: made };
        this.enter(frame);
        // İç içe yürütmede nesne, __init__ bitince çağıran tarafından kullanılır.
        return after.kind === 'boundary' ? new Made(made) : undefined;
      }
      if (!failure && args.length + keywords.size > 0) return raise('TypeError', `function takes 0 positional arguments but ${args.length} were given`);
      return made;
    }
    if (callee instanceof Obj) {
      const method = callee.cls.find('__call__');
      if (method !== undefined) return this.invoke(new Bound(callee, method), args, keywords, after);
    }
    return raise('TypeError', `'${typeName(callee)}' object isn't callable`);
  }

  private enter(frame: Frame): void {
    if (this.frames.length >= MAX_DEPTH) raise('RuntimeError', 'maximum recursion depth exceeded');
    this.frames.push(frame);
  }

  /** Değerleri işlevin değişkenlerine dağıtır. */
  private bind(fn: Func, args: readonly Value[], keywords: Keywords): Frame {
    const { code } = fn;
    const frame = new Frame(code, fn.globals, null, fn);
    const { locals } = frame;
    const count = code.positional.length;
    const taken = Math.min(count, args.length);
    for (let at = 0; at < taken; at++) locals[at] = args[at];
    if (code.star >= 0) locals[code.star] = new Tuple(args.slice(count));
    else if (args.length > count) raise('TypeError', `function takes ${count} positional arguments but ${args.length} were given`);
    const rest = code.starStar >= 0 ? new Dict() : null;
    if (rest !== null) locals[code.starStar] = rest;
    for (const [name, value] of keywords) {
      const at = code.positional.indexOf(name);
      const slot = at >= 0 ? at : code.keywordOnly.includes(name) ? code.slots.indexOf(name) : -1;
      if (slot < 0) {
        if (rest === null) raise('TypeError', `unexpected keyword argument '${name}'`);
        else rest.set(name, value);
      } else if (locals[slot] !== undefined) raise('TypeError', `function got multiple values for argument '${name}'`);
      else locals[slot] = value;
    }
    const first = count - fn.defaults.length;
    for (let at = 0; at < count; at++) {
      if (locals[at] !== undefined) continue;
      if (at < first) raise('TypeError', `function missing required positional argument '${code.positional[at]}'`);
      locals[at] = fn.defaults[at - first];
    }
    for (const name of code.keywordOnly) {
      const slot = code.slots.indexOf(name);
      if (locals[slot] === undefined) locals[slot] = fn.keywordDefaults.has(name) ? fn.keywordDefaults.get(name) : raise('TypeError', `function missing required keyword argument '${name}'`);
    }
    for (const slot of code.cells) locals[slot] = { v: locals[slot] };
    code.frees.forEach((slot, index) => {
      locals[slot] = fn.closure[index];
    });
    return frame;
  }

  /** İşlevi sonuna kadar yürütüp değerini verir (sıralama anahtarı, özel yöntem, geri çağrı). Bekleyişler zamanı ilerletir. */
  callNow(callee: Value, args: readonly Value[], keywords: Keywords = EMPTY): Value {
    const depth = this.frames.length;
    let result = this.invoke(callee, [...args], keywords, { kind: 'boundary' });
    if (result === undefined || result instanceof Made) {
      const made = result instanceof Made ? result.value : null;
      const value = this.finish(depth);
      return made ?? value;
    }
    while (result instanceof Pending) {
      this.skip(result.wait);
      result = result.resume(false);
    }
    return result === undefined ? null : result;
  }

  private skip(wait: Wait): void {
    if (Number.isFinite(wait.until)) this.time = Math.max(this.time, Math.ceil(wait.until));
  }

  /** `depth` derinliğine dönülünceye kadar yürütür. */
  private finish(depth: number): Value {
    const before = this.pending;
    this.pending = null;
    const start = this.executed;
    try {
      for (;;) {
        const outcome = this.execute(Number.POSITIVE_INFINITY, depth, false);
        if (outcome === 'returned') return this.answer;
        const pending = this.takePending();
        if (pending !== null) {
          this.skip(pending.wait);
          this.deliver(pending.resume(false));
        }
        if (this.executed - start > CALLBACK_OPS) raise('RuntimeError', 'geri çağrılan işlev bitmiyor (sonsuz döngü)');
      }
    } finally {
      this.pending = before;
    }
  }
  private answer: Value = null;
  private takePending(): Pending | null {
    const { pending } = this;
    this.pending = null;
    return pending;
  }

  /** Üretecin sıradaki değeri; bitince STOP. */
  advance(generator: Generator, sent: Value = null): Value {
    if (generator.state === 'done') return STOP;
    if (generator.state === 'running') return raise('ValueError', 'generator already executing');
    const depth = this.frames.length;
    this.wake(generator, sent, { kind: 'advance', generator });
    return this.finish(depth);
  }

  private wake(generator: Generator, sent: Value, after: After): void {
    const { frame } = generator;
    if (frame.pc > 0) frame.stack.push(sent);
    generator.state = 'running';
    frame.after = after;
    this.enter(frame);
  }

  /** Kesme ya da zamanlayıcı: işlev `at` anında, ana programın iki komutu arasında çalışır. */
  callAt(callee: Value, args: readonly Value[], at: number): void {
    if (this.fault !== null || this.inInterrupt) return;
    const [main, frames, pending] = [this.time, this.frames, this.pending];
    this.inInterrupt = true;
    this.time = at;
    this.frames = [];
    this.listen();
    try {
      this.callNow(callee, args);
    } catch (error) {
      if (!(error instanceof Raised) && !(error instanceof SketchFault)) throw error;
      this.port?.write(this.traceback(error instanceof Raised ? error : new Raised(exceptionOf('ValueError', error.message))));
    }
    this.frames = frames;
    this.pending = pending;
    this.inInterrupt = false;
    this.time = Math.max(main, this.time);
  }

  /* ------------------------------ istisnalar ------------------------------ */

  private traceback(raised: Raised): string {
    const lines = [...raised.trace].reverse().map(({ name, line, file }) => `  File "${file === '' ? 'main' : file}.py", line ${line}, in ${name}`);
    return `Traceback (most recent call last):\n${lines.join('\n')}\n${describeException(raised.value)}\n`;
  }

  /** İstisnayı yakalayan bloğu bulur; yoksa programı durdurur (`base` derinliğine kadar). */
  private caught(error: unknown, base: number): void {
    let raised: Raised;
    if (error instanceof Raised) raised = error;
    else if (error instanceof SketchFault) raised = new Raised(exceptionOf('ValueError', error.message));
    else if (error instanceof RangeError && /call stack/i.test(error.message)) raised = new Raised(exceptionOf('RuntimeError', 'maximum recursion depth exceeded'));
    else throw error;
    while (this.frames.length > base) {
      const frame = this.frames[this.frames.length - 1] as Frame;
      const { code } = frame;
      raised.trace.push({ name: code.name, line: code.lines[Math.max(0, frame.pc - 1)] ?? 0, file: code.file });
      const block = frame.blocks.pop();
      if (block !== undefined) {
        frame.stack.length = block.depth;
        frame.stack.push(raised.value);
        frame.pc = block.target;
        raised.trace.length = 0;
        return;
      }
      this.frames.pop();
      const { after } = frame;
      if (after.kind === 'loop' || after.kind === 'advance') after.generator.state = 'done';
      if (after.kind === 'boundary' || after.kind === 'advance') throw raised;
    }
    if (base > 0) throw raised;
    if (raised.value.cls.name === 'SystemExit') {
      this.idle();
      return;
    }
    this.port?.write(this.traceback(raised));
    const own = raised.trace.find((entry) => entry.file === '');
    const advice = ADVICE[raised.value.cls.name];
    this.fault = new SketchError(`${describeException(raised.value)}${advice === undefined ? '' : `. ${advice}`}`, { file: '', line: own?.line ?? 1, column: 1 });
  }

  /** Program bitti: kart, kesmeler ve zamanlayıcılar çalışırken bekler. */
  private idle(): void {
    this.frames = [new Frame(this.program, this.globals)];
    (this.frames[0] as Frame).pc = this.program.ops.length - 1;
    this.pending = new Pending({ until: Number.POSITIVE_INFINITY }, () => null);
  }

  /* ------------------------------ değerler ------------------------------ */

  getAttribute(target: Value, name: string): Value {
    const found = this.findAttribute(target, name);
    if (found !== undefined) return found;
    if (target instanceof Module) return raise('AttributeError', `module '${target.name}' has no attribute '${name}'`);
    return raise('AttributeError', `'${target instanceof Class ? target.name : typeName(target)}' object has no attribute '${name}'`);
  }

  findAttribute(target: Value, name: string): Value | undefined {
    if (target instanceof Obj) {
      const own = target.dict.get(name);
      if (own !== undefined) return own;
      const found = target.cls.find(name);
      if (found !== undefined) return this.bound(found, target);
      if (name === '__class__') return target.cls;
      if (name === '__dict__') return [...target.dict].reduce((dict, [key, value]) => dict.set(key, value), new Dict());
      return undefined;
    }
    if (target instanceof Class) {
      const found = target.find(name);
      if (found !== undefined) return found instanceof Obj && found.cls.name === 'staticmethod' ? found.native : found instanceof Obj && found.cls.name === 'classmethod' ? new Bound(target, found.native) : found;
      return name === '__name__' ? target.name : undefined;
    }
    if (target instanceof Module) return target.dict.get(name);
    if (target instanceof Super) {
      for (const base of target.cls.bases) {
        const found = base.find(name);
        if (found !== undefined) return this.bound(found, target.self);
      }
      // object.__init__: yapacak bir şey yok.
      return name === '__init__' ? new Native('__init__', (_, args) => void (target.self.dict.has('args') && target.self.dict.set('args', new Tuple(args)))) : undefined;
    }
    if (target instanceof Func && name === '__name__') return target.code.name;
    return builtinAttribute(target, name);
  }

  private bound(found: Value, self: Obj): Value {
    if (found instanceof Func || found instanceof Native) return new Bound(self, found);
    if (found instanceof Obj) {
      if (found.cls.name === 'property') return this.callNow((found.native as { get: Value }).get, [self]);
      if (found.cls.name === 'staticmethod') return found.native;
      if (found.cls.name === 'classmethod') return new Bound(self.cls, found.native);
    }
    return found;
  }

  setAttribute(target: Value, name: string, value: Value): void {
    if (target instanceof Obj) {
      const held = target.cls.find(name);
      if (held instanceof Obj && held.cls.name === 'property') {
        const { set } = held.native as { set: Value };
        if (set === null) raise('AttributeError', `can't set attribute '${name}'`);
        this.callNow(set, [target, value]);
      } else target.dict.set(name, value);
    } else if (target instanceof Class) target.dict.set(name, value);
    else if (target instanceof Module) target.dict.set(name, value);
    else raise('AttributeError', `'${typeName(target)}' object has no attribute '${name}'`);
  }

  /** Özel yöntem (`__add__` …) varsa çağırır. */
  private special(target: Value, method: string, args: readonly Value[]): Value | undefined {
    if (!(target instanceof Obj)) return undefined;
    const fn = target.cls.find(method);
    return fn === undefined ? undefined : this.callNow(new Bound(target, fn), args);
  }

  binary(op: string, a: Value, b: Value): Value {
    const number = arithmetic(op, a, b);
    if (number !== undefined) return number;
    if (op === '+') {
      if (typeof a === 'string' && typeof b === 'string') return a + b;
      if (a instanceof List && b instanceof List) return new List([...a.items, ...b.items]);
      if (a instanceof Tuple && b instanceof Tuple) return new Tuple([...a.items, ...b.items]);
      if (a instanceof Bytes && b instanceof Bytes) return Bytes.of(a.text + b.text, a.mutable);
    } else if (op === '*') {
      const [many, times] = typeof a === 'number' || typeof a === 'boolean' ? [b, a] : [a, b];
      if (typeof times === 'number' || typeof times === 'boolean') {
        const count = Math.max(0, toInt(times));
        if (typeof many === 'string') return many.repeat(count);
        if (many instanceof Bytes) return Bytes.of(many.text.repeat(count), many.mutable);
        if (many instanceof List) return new List(Array.from({ length: count }, () => many.items).flat());
        if (many instanceof Tuple) return new Tuple(Array.from({ length: count }, () => many.items).flat());
      }
    } else if (op === '%') {
      if (typeof a === 'string') return percentFormat(a, b);
    } else if (a instanceof PySet && b instanceof PySet) {
      if (op === '|') return new PySet([...a.map.values(), ...b.map.values()]);
      if (op === '&') return new PySet([...a.map].filter(([key]) => b.map.has(key)).map(([, value]) => value));
      if (op === '-') return new PySet([...a.map].filter(([key]) => !b.map.has(key)).map(([, value]) => value));
      if (op === '^') return new PySet([...[...a.map].filter(([key]) => !b.map.has(key)), ...[...b.map].filter(([key]) => !a.map.has(key))].map(([, value]) => value));
    }
    const name = DUNDER[op] as string;
    const made = this.special(a, `__${name}__`, [b]) ?? this.special(b, `__r${name}__`, [a]);
    if (made !== undefined) return made;
    return raise('TypeError', `unsupported types for __${name}__: '${typeName(a)}', '${typeName(b)}'`);
  }

  compare(op: string, a: Value, b: Value): Value {
    switch (op) {
      case 'is':
      case 'is not':
        return (a === b || (a instanceof Tuple && b instanceof Tuple && a.items.length === 0 && b.items.length === 0)) === (op === 'is');
      case 'in':
        return this.contains(b, a);
      case 'not in':
        return !this.contains(b, a);
      default:
    }
    const special = this.special(a, `__${COMPARISONS[op] as string}__`, [b]);
    if (special !== undefined) return special;
    if (op === '==' || op === '!=') {
      if (op === '!=' && a instanceof Obj && a.cls.find('__eq__') !== undefined) return !truthy(this, this.special(a, '__eq__', [b]));
      if (b instanceof Obj && !(a instanceof Obj)) {
        const swapped = this.special(b, '__eq__', [a]);
        if (swapped !== undefined) return truthy(this, swapped) === (op === '==');
      }
      return equal(a, b) === (op === '==');
    }
    const sign = order(a, b);
    if (sign === null) return raise('TypeError', `unsupported types for __${COMPARISONS[op] as string}__: '${typeName(a)}', '${typeName(b)}'`);
    return op === '<' ? sign < 0 : op === '>' ? sign > 0 : op === '<=' ? sign <= 0 : sign >= 0;
  }

  private contains(box: Value, item: Value): boolean {
    if (typeof box === 'string') return typeof item === 'string' ? box.includes(item) : raise('TypeError', `can't convert '${typeName(item)}' object to str implicitly`);
    if (box instanceof Dict || box instanceof PySet) return box.map.has(hash(item));
    if (box instanceof Bytes) return typeof item === 'number' ? box.data.includes(item) : box.text.includes((item as Bytes).text);
    const special = this.special(box, '__contains__', [item]);
    if (special !== undefined) return truthy(this, special);
    const iterator = iterate(this, box);
    for (let value = iterator.next(); value !== STOP; value = iterator.next()) if (truthy(this, this.compare('==', value, item))) return true;
    return false;
  }

  getItem(box: Value, index: Value): Value {
    if (box instanceof Dict) {
      const found = box.get(index);
      return found === undefined ? raise('KeyError', index) : found;
    }
    if (box instanceof Obj) {
      const found = this.special(box, '__getitem__', [index]);
      return found === undefined ? raise('TypeError', `'${box.cls.name}' object isn't subscriptable`) : found;
    }
    const pick = (length: number): number => {
      const at = toIndex(index);
      const place = at < 0 ? at + length : at;
      return place < 0 || place >= length ? raise('IndexError', `${typeName(box)} index out of range`) : place;
    };
    if (typeof box === 'string') {
      // Python dizgesi harf harf sayılır; JavaScript'te bir harf iki birim olabilir.
      const letters = /[\ud800-\udfff]/.test(box) ? [...box] : null;
      const at = (place: number): string => (letters === null ? (box[place] as string) : (letters[place] as string));
      const length = letters?.length ?? box.length;
      return index instanceof Slice ? index.indices(length).map(at).join('') : at(pick(length));
    }
    if (box instanceof List) return index instanceof Slice ? new List(index.indices(box.items.length).map((at) => box.items[at])) : box.items[pick(box.items.length)];
    if (box instanceof Tuple) return index instanceof Slice ? new Tuple(index.indices(box.items.length).map((at) => box.items[at])) : box.items[pick(box.items.length)];
    if (box instanceof Bytes) return index instanceof Slice ? new Bytes(Uint8Array.from(index.indices(box.data.length), (at) => box.data[at] as number), box.mutable) : box.data[pick(box.data.length)];
    if (box instanceof Range) {
      if (!(index instanceof Slice)) return box.start + pick(box.length) * box.step;
      const places = index.indices(box.length);
      const step = index.c === null ? 1 : toInt(index.c);
      const from = box.start + (places[0] ?? 0) * box.step;
      return new Range(from, from + places.length * step * box.step, step * box.step);
    }
    return raise('TypeError', `'${typeName(box)}' object isn't subscriptable`);
  }

  setItem(box: Value, index: Value, value: Value): void {
    if (box instanceof Dict) {
      box.set(index, value);
      return;
    }
    if (box instanceof List) {
      if (index instanceof Slice) {
        const places = index.indices(box.items.length);
        const items = [...collect(this, value)];
        const from = places[0] ?? Math.min(box.items.length, Math.max(0, index.a === null ? 0 : toInt(index.a)));
        box.items.splice(from, places.length, ...items);
        return;
      }
      const at = toIndex(index);
      const place = at < 0 ? at + box.items.length : at;
      if (place < 0 || place >= box.items.length) raise('IndexError', 'list assignment index out of range');
      box.items[place] = value;
      return;
    }
    if (box instanceof Bytes && box.mutable) {
      if (index instanceof Slice) {
        const places = index.indices(box.data.length);
        const bytes = value instanceof Bytes ? value.data : Uint8Array.from(collect(this, value), (item) => toInt(item));
        if (places.length === bytes.length) places.forEach((at, order_) => (box.data[at] = bytes[order_] as number));
        else box.data = Uint8Array.from([...box.data.slice(0, places[0] ?? box.data.length), ...bytes, ...box.data.slice((places[places.length - 1] ?? box.data.length) + 1)]);
        return;
      }
      const at = toIndex(index);
      const place = at < 0 ? at + box.data.length : at;
      if (place < 0 || place >= box.data.length) raise('IndexError', 'bytearray index out of range');
      box.data[place] = toInt(value) & 0xff;
      return;
    }
    if (this.special(box, '__setitem__', [index, value]) === undefined) raise('TypeError', `'${typeName(box)}' object doesn't support item assignment`);
  }

  private deleteItem(box: Value, index: Value): void {
    if (box instanceof Dict) {
      if (!box.delete(index)) raise('KeyError', index);
    } else if (box instanceof List) {
      const places = index instanceof Slice ? index.indices(box.items.length) : [toIndex(index) < 0 ? toIndex(index) + box.items.length : toIndex(index)];
      if (!(index instanceof Slice) && ((places[0] as number) < 0 || (places[0] as number) >= box.items.length)) raise('IndexError', 'list index out of range');
      const gone = new Set(places);
      box.items = box.items.filter((_, at) => !gone.has(at));
    } else if (this.special(box, '__delitem__', [index]) === undefined) raise('TypeError', `'${typeName(box)}' object doesn't support item deletion`);
  }

  private import(name: string): Module | Frame {
    const known = this.modules.get(name);
    if (known !== undefined) return known;
    const found = this.options.load(this, name);
    if (found === null) return raise('ImportError', `no module named '${name}'`);
    if (found instanceof Module) {
      this.modules.set(name, found);
      return found;
    }
    const module = new Module(name, new Map([['__name__', name]]));
    this.modules.set(name, module);
    const frame = new Frame(found, module.dict);
    frame.after = { kind: 'module', module };
    return frame;
  }

  /* ------------------------------ yürütme ------------------------------ */

  private execute(limit: number, base: number, leave: boolean): Outcome {
    let skip = leave;
    for (;;) {
      try {
        return this.loop(limit, base, skip);
      } catch (error) {
        this.caught(error, base);
        if (this.fault !== null) return 'halted';
        if (this.pending !== null) return 'wait';
        skip = false;
      }
    }
  }

  private loop(limit: number, base: number, leave: boolean): Outcome {
    let frame = this.frames[this.frames.length - 1] as Frame;
    let { code, stack } = frame;
    let passing = leave;
    const { opPs } = this.options;
    const opened = (): void => {
      frame = this.frames[this.frames.length - 1] as Frame;
      ({ code, stack } = frame);
    };
    for (;;) {
      if (this.time >= limit) return 'time';
      const { pc } = frame;
      if (this.breaks !== null && code.starts[pc] === true && code.file === '' && !passing && this.breaks(code.lines[pc] as number, this.frames.length)) return 'break';
      passing = false;
      const arg = code.args[pc] as number;
      frame.pc = pc + 1;
      this.executed++;
      this.time += opPs;
      switch (code.ops[pc]) {
        case OP.CONST: stack.push(code.consts[arg]); break;
        case OP.LOCAL: {
          const value = frame.locals[arg];
          if (value === undefined) raise('NameError', 'local variable referenced before assignment');
          stack.push(value);
          break;
        }
        case OP.SET_LOCAL: frame.locals[arg] = stack.pop(); break;
        case OP.DEL_LOCAL: frame.locals[arg] = undefined; break;
        case OP.CELL: {
          const { v } = frame.locals[arg] as Cell;
          if (v === undefined) raise('NameError', 'local variable referenced before assignment');
          stack.push(v);
          break;
        }
        case OP.SET_CELL: (frame.locals[arg] as Cell).v = stack.pop(); break;
        case OP.GLOBAL:
        case OP.NAME: {
          const name = code.names[arg] as string;
          let value = code.ops[pc] === OP.NAME ? frame.names?.get(name) : undefined;
          value ??= frame.globals.get(name);
          if (value === undefined) value = BUILTINS.get(name) ?? EXCEPTIONS.get(name);
          if (value === undefined) raise('NameError', `name '${name}' isn't defined`);
          stack.push(value);
          break;
        }
        case OP.SET_GLOBAL: frame.globals.set(code.names[arg] as string, stack.pop()); break;
        case OP.DEL_GLOBAL: if (!(frame.names ?? frame.globals).delete(code.names[arg] as string)) raise('NameError', `name '${code.names[arg]}' isn't defined`); break;
        case OP.SET_NAME: (frame.names as Map<string, Value>).set(code.names[arg] as string, stack.pop()); break;
        case OP.POP: stack.pop(); break;
        case OP.DUP: stack.push(stack[stack.length - 1]); break;
        case OP.DUP2: stack.push(stack[stack.length - 2], stack[stack.length - 1]); break;
        case OP.SWAP: stack.push(...stack.splice(-2).reverse()); break;
        case OP.LIFT: stack.splice(-2, 0, stack.pop()); break;
        case OP.BINARY: {
          const b = stack.pop();
          const a = stack.pop();
          stack.push(this.binary(code.names[arg] as string, a, b));
          break;
        }
        case OP.INPLACE: {
          const b = stack.pop();
          const a = stack.pop();
          const op = code.names[arg] as string;
          // Liste yerinde büyür: ona başka adla ulaşanlar da görür.
          if (op === '+' && a instanceof List) {
            a.items.push(...collect(this, b));
            stack.push(a);
          } else if (op === '+' && a instanceof Bytes && a.mutable && b instanceof Bytes) {
            a.data = Uint8Array.from([...a.data, ...b.data]);
            stack.push(a);
          } else stack.push(this.special(a, `__i${DUNDER[op] as string}__`, [b]) ?? this.binary(op, a, b));
          break;
        }
        case OP.UNARY: {
          const value = stack.pop();
          const op = code.names[arg] as string;
          if (isNumber(value)) stack.push(op === '~' ? (typeof value === 'bigint' ? ~value : -toInt(value) - 1) : op === '+' ? (typeof value === 'boolean' ? toInt(value) : value) : value instanceof Float ? new Float(-value.v) : typeof value === 'bigint' ? -value : 0 - toInt(value));
          else stack.push(this.special(value, op === '-' ? '__neg__' : op === '+' ? '__pos__' : '__invert__', []) ?? raise('TypeError', `unsupported type for __neg__: '${typeName(value)}'`));
          break;
        }
        case OP.COMPARE: {
          const b = stack.pop();
          const a = stack.pop();
          stack.push(this.compare(code.names[arg] as string, a, b));
          break;
        }
        case OP.NOT: stack.push(!truthy(this, stack.pop())); break;
        case OP.JUMP: frame.pc = arg; break;
        case OP.IF_FALSE: if (!truthy(this, stack.pop())) frame.pc = arg; break;
        case OP.IF_TRUE: if (truthy(this, stack.pop())) frame.pc = arg; break;
        case OP.FALSE_KEEP: if (truthy(this, stack[stack.length - 1])) stack.pop(); else frame.pc = arg; break;
        case OP.TRUE_KEEP: if (truthy(this, stack[stack.length - 1])) frame.pc = arg; else stack.pop(); break;
        case OP.ATTR: stack.push(this.getAttribute(stack.pop(), code.names[arg] as string)); break;
        case OP.SET_ATTR: {
          const target = stack.pop();
          this.setAttribute(target, code.names[arg] as string, stack.pop());
          break;
        }
        case OP.DEL_ATTR: {
          const target = stack.pop();
          const held = target instanceof Obj || target instanceof Class || target instanceof Module ? target.dict : null;
          if (held === null || !held.delete(code.names[arg] as string)) raise('AttributeError', `no such attribute: ${code.names[arg]}`);
          break;
        }
        case OP.ITEM: {
          const index = stack.pop();
          stack.push(this.getItem(stack.pop(), index));
          break;
        }
        case OP.SET_ITEM: {
          const index = stack.pop();
          const box = stack.pop();
          this.setItem(box, index, stack.pop());
          break;
        }
        case OP.DEL_ITEM: {
          const index = stack.pop();
          this.deleteItem(stack.pop(), index);
          break;
        }
        case OP.LIST: stack.push(new List(arg === 0 ? [] : stack.splice(-arg))); break;
        case OP.TUPLE: stack.push(new Tuple(arg === 0 ? [] : stack.splice(-arg))); break;
        case OP.SET: stack.push(new PySet(arg === 0 ? [] : stack.splice(-arg))); break;
        case OP.DICT: {
          const items = arg === 0 ? [] : stack.splice(-2 * arg);
          const dict = new Dict();
          for (let at = 0; at < items.length; at += 2) dict.set(items[at], items[at + 1]);
          stack.push(dict);
          break;
        }
        case OP.SLICE: {
          const [a, b, c] = stack.splice(-3);
          stack.push(new Slice(a, b, c));
          break;
        }
        case OP.SPREAD: {
          if (arg >= 2) {
            const { items } = stack.pop() as List;
            stack.push(arg === 2 ? new Tuple(items) : new PySet(items));
            break;
          }
          const value = stack.pop();
          const { items } = stack[stack.length - 1] as List;
          if (arg === 1) items.push(...collect(this, value));
          else items.push(value);
          break;
        }
        case OP.CALL: {
          const { count, names, kinds } = code.consts[arg] as CallShape;
          let args: Value[];
          let keywords = EMPTY;
          if (kinds !== null) {
            const given = stack.splice(-kinds.length);
            const named = new Map<string, Value>();
            args = [];
            kinds.forEach((kind, at) => {
              if (kind === 0) args.push(given[at]);
              else if (kind === 1) args.push(...collect(this, given[at]));
              else if (kind === 2) for (const [key, value] of (given[at] as Dict).map.values()) named.set(key, value);
              else named.set(kind, given[at]);
            });
            keywords = named;
          } else {
            if (names.length > 0) {
              const values = stack.splice(-names.length);
              keywords = new Map(names.map((name, at) => [name, values[at]]));
            }
            args = count === 0 ? [] : stack.splice(-count);
          }
          const result = this.invoke(stack.pop(), args, keywords, { kind: 'value' });
          if (result === undefined) opened();
          else if (result instanceof Pending) {
            this.pending = result;
            return 'wait';
          } else stack.push(result);
          break;
        }
        case OP.FUNCTION: {
          const { code: inner, defaults, keywordDefaults, sources } = code.consts[arg] as FunctionShape;
          const named = keywordDefaults.length === 0 ? [] : stack.splice(-keywordDefaults.length);
          const given = defaults === 0 ? [] : stack.splice(-defaults);
          stack.push(new Func(inner, frame.globals, given, new Map(keywordDefaults.map((name, at) => [name, named[at]])), sources.map((slot) => frame.locals[slot] as Cell)));
          break;
        }
        case OP.CLASS: {
          const shape = code.consts[arg] as ClassShape;
          const bases = shape.bases === 0 ? [] : stack.splice(-shape.bases);
          for (const one of bases) if (!(one instanceof Class)) raise('TypeError', `type '${typeName(one)}' isn't an acceptable base type`);
          const body = new Frame(shape.code, frame.globals, new Map());
          shape.code.frees.forEach((slot, at) => {
            body.locals[slot] = frame.locals[shape.sources[at] as number];
          });
          body.after = { kind: 'class', shape, bases: (bases as Class[]).filter((one) => one.name !== 'object') };
          this.enter(body);
          opened();
          break;
        }
        case OP.RETURN: {
          const value = stack.pop();
          this.frames.pop();
          const { after } = frame;
          const caller = this.frames[this.frames.length - 1];
          if (after.kind === 'boundary' || after.kind === 'advance') {
            if (after.kind === 'advance') after.generator.state = 'done';
            this.answer = after.kind === 'advance' ? STOP : value;
            return 'returned';
          }
          if (caller === undefined) {
            this.idle();
            return 'wait';
          }
          if (after.kind === 'value') caller.stack.push(value);
          else if (after.kind === 'object') caller.stack.push(after.value);
          else if (after.kind === 'module') caller.stack.push(after.module);
          else if (after.kind === 'class') {
            const made = new Class(after.shape.name, after.bases, frame.names as Map<string, Value>);
            for (const member of made.dict.values()) if (member instanceof Func) member.owner = made;
            caller.stack.push(made);
          } else {
            after.generator.state = 'done';
            caller.stack.pop();
            caller.pc = after.target;
          }
          opened();
          break;
        }
        case OP.YIELD: {
          const value = stack.pop();
          this.frames.pop();
          const { after } = frame;
          if (after.kind !== 'loop' && after.kind !== 'advance') throw new Error('yield üreteç dışında');
          after.generator.state = 'ready';
          if (after.kind === 'advance') {
            this.answer = value;
            return 'returned';
          }
          (this.frames[this.frames.length - 1] as Frame).stack.push(value);
          opened();
          break;
        }
        case OP.ITER: {
          const value = stack.pop();
          stack.push(value instanceof Generator || value instanceof Iter ? value : iterate(this, value));
          break;
        }
        case OP.NEXT: {
          const iterator = stack[stack.length - 1] as Iter | Generator;
          if (iterator instanceof Generator) {
            if (iterator.state === 'done') {
              stack.pop();
              frame.pc = arg;
            } else {
              this.wake(iterator, null, { kind: 'loop', generator: iterator, target: arg });
              opened();
            }
            break;
          }
          const value = iterator.next();
          if (value === STOP) {
            stack.pop();
            frame.pc = arg;
          } else stack.push(value);
          break;
        }
        case OP.UNPACK: {
          const count = Math.floor(arg / 256);
          const star = (arg % 256) - 1;
          const items = [...collect(this, stack.pop())];
          if (star < 0 ? items.length !== count : items.length < count - 1) raise('ValueError', items.length < count ? `need more than ${items.length} values to unpack` : `too many values to unpack (expected ${count})`);
          if (star >= 0) {
            const extra = items.length - (count - 1);
            items.splice(star, extra, new List(items.slice(star, star + extra)));
          }
          for (let at = items.length - 1; at >= 0; at--) stack.push(items[at]);
          break;
        }
        case OP.TRY: frame.blocks.push({ target: arg, depth: stack.length }); break;
        case OP.END_TRY: frame.blocks.pop(); break;
        case OP.HANDLE: frame.handling = stack[stack.length - 1] as Obj; break;
        case OP.UNHANDLE: frame.handling = null; break;
        case OP.MATCHES: {
          const type = stack.pop();
          const { cls } = stack.pop() as Obj;
          const types = type instanceof Tuple ? type.items : [type];
          stack.push(types.some((one) => one instanceof Class && cls.isA(one)));
          break;
        }
        case OP.RAISE: {
          let value = stack.pop();
          if (value instanceof Class) value = this.callNow(value, []);
          if (!(value instanceof Obj) || !value.cls.isA(EXCEPTIONS.get('BaseException') as Class)) raise('TypeError', 'exceptions must derive from BaseException');
          throw new Raised(value);
        }
        case OP.RERAISE:
          if (frame.handling === null) raise('RuntimeError', 'no active exception to reraise');
          throw new Raised(frame.handling as Obj);
        case OP.IMPORT: {
          const found = this.import(code.names[arg] as string);
          if (found instanceof Module) stack.push(found);
          else {
            this.enter(found);
            opened();
          }
          break;
        }
        case OP.FROM: {
          const module = stack[stack.length - 1] as Module;
          const name = code.names[arg] as string;
          const value = module.dict.get(name);
          if (value === undefined) raise('ImportError', `can't import name '${name}' from '${module.name}'`);
          stack.push(value);
          break;
        }
        case OP.STAR:
          for (const [name, value] of (stack.pop() as Module).dict) if (!name.startsWith('_')) frame.globals.set(name, value);
          break;
        case OP.FORMAT: {
          const spec = arg >= 4 ? str(stack.pop()) : '';
          const value = stack.pop();
          const shown = arg % 4 === 1 ? repr(value) : arg % 4 === 2 ? str(value) : value;
          stack.push(formatValue(shown, spec));
          break;
        }
        case OP.JOIN: stack.push(arg === 0 ? '' : (stack.splice(-arg) as string[]).join('')); break;
        case OP.APPEND: {
          const kind = arg % 4;
          const value = stack.pop();
          const key = kind === 2 ? stack.pop() : null;
          const box = stack[stack.length - 1 - Math.floor(arg / 4)];
          if (kind === 0) (box as List).items.push(value);
          else if (kind === 1) (box as PySet).map.set(hash(value), value);
          else (box as Dict).set(key, value);
          break;
        }
        case OP.ENTER: {
          const manager = stack.pop();
          stack.push(manager, this.callNow(this.getAttribute(manager, '__enter__'), []));
          break;
        }
        case OP.EXIT: {
          const failure = arg === 1 ? (stack.pop() as Obj) : null;
          const exit = this.getAttribute(stack.pop(), '__exit__');
          const swallowed = truthy(this, this.callNow(exit, failure === null ? [null, null, null] : [failure.cls, failure, null]));
          if (failure !== null && !swallowed) throw new Raised(failure);
          break;
        }
        case OP.SUPER: {
          const owner = frame.fn?.owner;
          const self = frame.locals[0];
          if (!owner) raise('RuntimeError', "super(): bir sınıfın yönteminde kullanılır");
          stack.push(new Super(owner as Class, (code.cells.includes(0) ? (self as Cell).v : self) as Obj));
          break;
        }
        default:
          throw new Error(`Bilinmeyen komut: ${code.ops[pc]}`);
      }
      if (base > 0 && this.frames.length <= base) throw new Error('iç içe yürütme sınırını aştı');
    }
  }
}

/** callNow içinde kurulan nesne: değeri __init__ bittikten sonra kullanılır. */
class Made {
  readonly value: Obj;
  constructor(value: Obj) {
    this.value = value;
  }
}

const toIndex = (value: Value): number => (typeof value === 'number' || typeof value === 'boolean' ? toInt(value) : raise('TypeError', `indices must be integers, not ${typeName(value)}`));

/** Dizinin bütün öğeleri. */
export function* collect(vm: PythonMachine, value: Value): IterableIterator<Value> {
  if (value instanceof List || value instanceof Tuple) {
    yield* value.items;
    return;
  }
  const iterator = iterate(vm, value);
  for (let item = iterator.next(); item !== STOP; item = iterator.next()) yield item;
}

export { toNumber };
