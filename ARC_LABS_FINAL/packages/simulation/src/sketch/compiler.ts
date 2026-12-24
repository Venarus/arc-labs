/**
 * Sözdizimi ağacını tür denetiminden geçirip sanal makine koduna çevirir. Yalnızca çağrılan işlevler
 * derlenir; kitaplık işlevlerinin gövdesiz bildirimleri `natives` tablosundaki JavaScript işlevlerine bağlanır.
 */

import type { Expr, FunctionDecl, Program, Stmt, VariableDecl } from './ast.ts';
import { SketchError } from './lexer.ts';
import type { SourcePosition } from './lexer.ts';
import { OP } from './opcodes.ts';
import type { Opcode } from './opcodes.ts';
import {
  ANY, BOOL, CHAR, STRING, VOID, array, derivesFrom, elementOf, int, isByte, isInteger, isNumeric, isPointer, isScalar, pointer, sameType, sizeOf, slotsOf, typeName, wrapNumber,
} from './types.ts';
import type { Architecture, Field, StructDef, Type } from './types.ts';

export interface CallSite {
  readonly types: readonly Type[];
  readonly at: SourcePosition;
}

export interface CompiledFunction {
  readonly name: string;
  entry: number;
  /** Bellekteki çerçevenin boyu (göz). */
  frame: number;
  readonly params: number;
}

export interface SwitchTable {
  readonly cases: Map<number, number>;
  other: number;
}

export interface Compiled {
  readonly code: number[];
  readonly constants: unknown[];
  /** Genel değişkenler ve metin sabitleri; her sıfırlamada belleğe kopyalanır. */
  readonly image: unknown[];
  readonly images: unknown[][];
  readonly functions: CompiledFunction[];
  readonly sites: CallSite[];
  readonly natives: string[];
  readonly switches: SwitchTable[];
  readonly vtables: number[][];
  /** Kod konumu → kaynak satırı (artan sırada). */
  readonly lines: { readonly pc: number; readonly at: SourcePosition }[];
  /** Genel değişkenlerin gerçek karttaki bayt boyu. */
  readonly globalBytes: number;
  readonly entry: number;
  readonly arch: Architecture;
  /** Adı verilen işlevin numarası; tanımlı değilse -1. */
  readonly named: ReadonlyMap<string, number>;
  /** Kullanıcının tanımladığı değişkenler, tanım sırasıyla. */
  readonly variables: readonly DebugVariable[];
}

/** Kullanıcı kodundaki bir değişkenin bellekteki yeri; hata ayıklayıcı değerini buradan okur. */
export interface DebugVariable {
  readonly name: string;
  readonly type: Type;
  /** Yerel: çerçevedeki göz; genel: adres. */
  readonly at: 'local' | 'global';
  readonly offset: number;
  /** Derleyicinin yerine koyduğu sabit; bellekteki göz hiç okunmaz. */
  readonly constant?: number;
  /** Değişkenin görüldüğü kod aralığı; genel değişkende bütün program. */
  readonly from: number;
  to: number;
  /** Yalnızca bir işlevin içinde görünen `static` değişken. */
  readonly kept?: boolean;
}

export interface CompilerOptions {
  readonly arch: Architecture;
  readonly natives: ReadonlySet<string>;
  /** AVR kapı yazmacının numarası (PORTB…); yoksa -1. */
  register(name: string): number;
  /** Tanınmayan ad için ek açıklama. */
  hint?(name: string): string | null;
  /** Çağrılmayan işlevleri de derler (kitaplık denetimi). */
  readonly everything?: boolean;
}

/** Derleme hatalarının tümü. */
export class SketchErrors extends Error {
  readonly errors: readonly SketchError[];

  constructor(errors: readonly SketchError[]) {
    super(errors.map((error) => error.text).join('\n'));
    this.name = 'SketchErrors';
    this.errors = errors;
  }
}

interface Variable {
  readonly at: 'local' | 'global';
  /** Yerel: çerçevedeki göz; genel: adres. */
  readonly offset: number;
  readonly type: Type;
  readonly constant?: number;
}

/** Değerin durduğu yer. `stack`: adresi değerlendirme yığınında. */
type Place = { readonly at: 'local' | 'global' | 'stack' | 'register'; readonly offset: number; readonly type: Type };

/** İlk değer verilen yer; `pointer`: adresi `slot` yerelinde duran nesnenin `offset` gözü. */
interface Target {
  readonly base: 'local' | 'global' | 'pointer';
  readonly offset: number;
  readonly slot: number;
}

interface Loop {
  readonly breaks: number[];
  readonly continues: number[] | null;
}

interface Context {
  readonly fn: FunctionDecl;
  scopes: Map<string, Variable>[];
  readonly loops: Loop[];
  readonly self: StructDef | null;
  /** Üyeleri sınıf adı yazılmadan görünen sınıf. `object` yanlışsa ortada nesne yoktur; yalnız sabitler ve static üyeler görünür. */
  home: { readonly def: StructDef; readonly object: boolean } | null;
  /** `this` ve gizli dönüş adresinin yerel gözleri; yoksa -1. */
  readonly thisSlot: number;
  readonly returnSlot: number;
  next: number;
  frame: number;
}

type Lookup =
  | { readonly kind: 'variable'; readonly variable: Variable }
  | { readonly kind: 'field'; readonly field: Field }
  | { readonly kind: 'constant'; readonly value: number; readonly type: Type }
  | { readonly kind: 'functions'; readonly list: FunctionDecl[]; readonly method: boolean }
  | { readonly kind: 'register'; readonly id: number };

type Self = { readonly kind: 'none' } | { readonly kind: 'this' } | { readonly kind: 'object'; readonly object: Expr; readonly arrow: boolean };

interface Plan {
  readonly decl: FunctionDecl | null;
  readonly self: Self;
  readonly args: readonly Expr[];
  readonly dispatch: number;
}

const COMPARISONS: Readonly<Record<string, Opcode>> = { '==': 'EQ', '!=': 'NE', '<': 'LT', '<=': 'LE', '>': 'GT', '>=': 'GE' };
const WIDE: Readonly<Record<string, number>> = { '&': 0, '|': 1, '^': 2, '<<': 3, '>>': 4, '~': 5 };
const NOTHING: Expr = { kind: 'num', value: 0, type: VOID, at: { file: '', line: 0, column: 0 } };
const MAX_ERRORS = 20;

const plain = (type: Type): Type => (type.kind === 'ref' ? type.to : type);
const decay = (type: Type): Type => (type.kind === 'arr' ? pointer(type.of) : type);
const isText = (type: Type): boolean => type.kind === 'string' || ((type.kind === 'ptr' || type.kind === 'arr') && isCharacter(type.kind === 'ptr' ? type.to : type.of));
const isCharacter = (type: Type): boolean => type.kind === 'int' && type.size === 1;

export class Compiler {
  private readonly program: Program;
  private readonly options: CompilerOptions;
  private readonly arch: Architecture;
  private readonly code: number[] = [];
  private readonly constants: unknown[] = [];
  private readonly constantIndex = new Map<unknown, number>();
  /** 0. göz boş işaretçidir. */
  private readonly image: unknown[] = [0];
  private readonly images: unknown[][] = [];
  private readonly functions: CompiledFunction[] = [];
  private readonly queue: FunctionDecl[] = [];
  private readonly sites: CallSite[] = [];
  private readonly nativeNames: string[] = [];
  private readonly switches: SwitchTable[] = [];
  private readonly lines: { pc: number; at: SourcePosition }[] = [];
  private readonly errors: SketchError[] = [];
  private readonly globals = new Map<string, Variable>();
  private readonly variables: DebugVariable[] = [];
  /** Bloğun açık yerel değişkenleri; blok kapanınca görünürlükleri biter. */
  private readonly visible = new WeakMap<Map<string, Variable>, DebugVariable[]>();
  private readonly globalDecls = new Map<string, VariableDecl>();
  private readonly literals = new Map<string, number>();
  private readonly plans = new Map<Expr, Plan>();
  private readonly classes: StructDef[] = [];
  private readonly implicit = new Set<FunctionDecl>();
  private readonly constructing = new Set<StructDef>();
  private globalBytes = 0;
  private context: Context;

  constructor(program: Program, options: CompilerOptions) {
    this.program = program;
    this.options = options;
    this.arch = options.arch;
    this.context = this.newContext(this.synthetic('__init', null), null, false);
  }

  compile(): Compiled {
    const { functions } = this.program;
    const start = this.context;
    for (const variable of this.program.globals) this.globalDecls.set(this.key(variable), variable);
    const init = this.beginFunction('__init', 0);
    for (const variable of this.program.globals) this.attempt(() => this.globalVariable(variable));
    for (const def of this.program.structs.values()) {
      for (const variable of def.statics.values()) {
        if (!this.globals.has(this.key(variable))) this.attempt(() => this.globalVariable(variable));
      }
    }
    this.op('RET');
    init.frame = start.frame;

    const named = new Map<string, number>();
    const wanted = (name: string): number => {
      const decl = functions.get(name)?.find((fn) => fn.body !== null && fn.params.length === 0);
      const index = decl === undefined ? -1 : this.functionIndex(decl);
      named.set(name, index);
      return index;
    };
    const entry = this.code.length;
    this.context = this.newContext(this.synthetic('__main', null), null, false);
    this.op('CALL', 0);
    this.op('POP');
    if (this.errors.length === 0 && !functions.has('setup') && !functions.has('loop')) {
      this.errors.push(new SketchError('Programda setup() ve loop() işlevleri bulunmalıdır.', { file: '', line: 1, column: 1 }));
    }
    const setup = wanted('setup');
    if (setup >= 0) {
      this.op('CALL', setup);
      this.op('POP');
    }
    const loop = wanted('loop');
    const again = this.code.length;
    if (loop >= 0) {
      this.op('CALL', loop);
      this.op('POP');
    }
    const serialEvent = wanted('serialEvent');
    if (serialEvent >= 0) {
      this.native('serialEventPending', [], NOTHING.at);
      const skip = this.jump('JZ');
      this.op('CALL', serialEvent);
      this.op('POP');
      this.land(skip);
    }
    this.native('endOfLoop', [], NOTHING.at);
    this.op('POP');
    this.op('JMP', again);

    if (this.options.everything === true) this.requestAll();
    const vtables: number[][] = [];
    for (let classCount = 0; ; ) {
      while (this.queue.length > 0 && this.errors.length < MAX_ERRORS) {
        const fn = this.queue.shift() as FunctionDecl;
        this.attempt(() => this.functionBody(fn));
      }
      if (classCount === this.classes.length || this.errors.length >= MAX_ERRORS) break;
      const def = this.classes[classCount++] as StructDef;
      vtables[def.classId] = def.virtuals.map((method) => (method.body === null ? -1 : this.functionIndex(method)));
    }
    if (this.errors.length > 0) throw new SketchErrors(this.errors);
    return {
      code: this.code, constants: this.constants, image: this.image, images: this.images, functions: this.functions, sites: this.sites, natives: this.nativeNames,
      switches: this.switches, vtables, lines: this.lines, globalBytes: this.globalBytes, entry, arch: this.arch, named, variables: this.variables,
    };
  }

  /* ------------------------------ Yardımcılar ------------------------------ */

  private requestAll(): void {
    const methods = [...this.program.structs.values()].flatMap((def) => [...def.constructors, ...[...def.methods.values()].flat()]);
    for (const decl of [...[...this.program.functions.values()].flat(), ...methods]) {
      if (decl.body !== null) this.functionIndex(decl);
    }
  }

  private attempt(work: () => void): void {
    try {
      work();
    } catch (error) {
      if (!(error instanceof SketchError)) throw error;
      if (!this.errors.some((other) => other.text === error.text)) this.errors.push(error);
    }
  }

  private fail(message: string, at: SourcePosition): never {
    throw new SketchError(message, at);
  }

  private synthetic(name: string, owner: StructDef | null, role: FunctionDecl['role'] = 'plain'): FunctionDecl {
    return {
      name, owner, ret: VOID, params: [], variadic: false, body: { kind: 'block', body: [], at: NOTHING.at }, inits: [], at: NOTHING.at, index: -1, isStatic: false, isVirtual: false, role,
    };
  }

  private newContext(fn: FunctionDecl, self: StructDef | null, returnsStruct: boolean): Context {
    const returnSlot = returnsStruct ? 0 : -1;
    const thisSlot = self === null ? -1 : returnSlot + 1;
    const next = (returnsStruct ? 1 : 0) + (self === null ? 0 : 1);
    const home = self !== null ? { def: self, object: true } : fn.isStatic && fn.owner !== null ? { def: fn.owner, object: false } : null;
    return { fn, scopes: [new Map()], loops: [], self, home, thisSlot, returnSlot, next, frame: next };
  }

  private key(variable: VariableDecl): string {
    return variable.owner === null ? variable.name : `${variable.owner.name}::${variable.name}`;
  }

  private op(name: Opcode, ...operands: number[]): void {
    this.code.push(OP[name], ...operands);
  }

  private jump(name: 'JMP' | 'JZ' | 'JNZ'): number {
    this.op(name, 0);
    return this.code.length - 1;
  }

  private land(...places: readonly number[]): void {
    for (const place of places) this.code[place] = this.code.length;
  }

  private mark(at: SourcePosition): void {
    const last = this.lines[this.lines.length - 1];
    if (last !== undefined && last.at.line === at.line && last.at.file === at.file) return;
    if (last?.pc === this.code.length) this.lines.pop();
    this.lines.push({ pc: this.code.length, at });
  }

  private push(value: unknown): void {
    if (typeof value === 'number' && Number.isInteger(value) && Math.abs(value) < 2 ** 31 && !Object.is(value, -0)) {
      this.op('INT', value);
      return;
    }
    let index = this.constantIndex.get(value);
    if (index === undefined) {
      index = this.constants.length;
      this.constants.push(value);
      this.constantIndex.set(value, index);
    }
    this.op('CONST', index);
  }

  private allocate(slots: number): number {
    const { context } = this;
    const offset = context.next;
    context.next += slots;
    context.frame = Math.max(context.frame, context.next);
    return offset;
  }

  /** Metin sabitinin (sonunda 0 olan bayt dizisi) adresi. */
  private literal(text: string): number {
    let address = this.literals.get(text);
    if (address === undefined) {
      address = this.image.length;
      for (let i = 0; i < text.length; i++) this.image.push((text.charCodeAt(i) << 24) >> 24);
      this.image.push(0);
      this.literals.set(text, address);
    }
    return address;
  }

  private beginFunction(name: string, params: number): CompiledFunction {
    const fn: CompiledFunction = { name, entry: this.code.length, frame: 0, params };
    this.functions.push(fn);
    return fn;
  }

  private functionIndex(decl: FunctionDecl): number {
    if (decl.index >= 0) return decl.index;
    if (decl.body === null) this.fail(`"${this.describe(decl)}" bildirilmiş ama gövdesi yazılmamış.`, decl.at);
    decl.index = this.functions.length;
    const extra = (decl.ret.kind === 'struct' ? 1 : 0) + (decl.owner !== null && !decl.isStatic ? 1 : 0);
    this.functions.push({ name: this.describe(decl), entry: -1, frame: 0, params: decl.params.length + extra });
    this.queue.push(decl);
    return decl.index;
  }

  private describe(decl: FunctionDecl): string {
    return `${decl.owner === null ? '' : `${decl.owner.name}::`}${decl.name}`.replace(/^__/, '').replace(/#\d+$/, '');
  }

  /** Yerli karşılığın adı: `işlev` ya da `Sınıf::işlev` (sınıf adındaki baştaki __ atılır). */
  private nativeName(decl: FunctionDecl): string {
    return decl.owner === null ? decl.name : `${decl.owner.name.replace(/^__/, '')}::${decl.name.replace(/^__/, '')}`;
  }

  private signature(decl: FunctionDecl): string {
    return `${this.describe(decl)}(${decl.params.map((param) => `${typeName(param.type)}${param.name === '' ? '' : ` ${param.name}`}`).join(', ')}${decl.variadic ? ', …' : ''})`;
  }

  /* ------------------------------ Türler ve yerleşim ------------------------------ */

  /** Dizi boyutlarını ve yapı yerleşimini çözer. */
  private resolve(type: Type, at: SourcePosition, init: Expr | null = null): Type {
    if (type.kind === 'struct') {
      this.layout(type.def, at);
      return type;
    }
    if (type.kind !== 'arr') return type;
    const of = this.resolve(type.of, at);
    if (type.count >= 0) return type.of === of ? type : array(of, type.count);
    if (type.countExpr !== null) {
      const count = this.constantOf(type.countExpr);
      if (count === undefined || !isInteger(this.typeOf(type.countExpr))) {
        this.fail('Dizi boyutu derleme sırasında bilinen bir sabit olmalı (const int N = 10; gibi).', at);
      }
      if (count < 0 || count > 200000) this.fail(`Geçersiz dizi boyutu: ${count}`, at);
      return array(of, count);
    }
    if (init?.kind === 'list') {
      const [first] = init.items;
      return array(of, init.items.length === 1 && first?.value.kind === 'str' && isCharacter(of) ? first.value.value.length + 1 : init.items.length);
    }
    if (init?.kind === 'str') return array(of, init.value.length + 1);
    return this.fail('Dizinin boyutu verilmemiş.', at);
  }

  private layout(def: StructDef, at: SourcePosition): void {
    if (def.laidOut) return;
    if (!def.defined) this.fail(`"${def.name}" bildirilmiş ama tanımlanmamış.`, at);
    if (this.constructing.has(def)) this.fail(`"${def.name}" kendisini üye olarak içeremez.`, at);
    this.constructing.add(def);
    const { base } = def;
    if (base !== null) {
      this.layout(base, at);
      def.slots = base.slots;
      def.bytes = base.bytes;
      def.virtuals = [...base.virtuals];
    }
    const methods = [...def.methods.values()].flat();
    for (const method of methods) {
      const slot = def.virtuals.findIndex((other) => other.name === method.name && other.params.length === method.params.length);
      if (slot >= 0) def.virtuals[slot] = method;
      else if (method.isVirtual) def.virtuals.push(method);
    }
    if (def.virtuals.length > 0) {
      // Sınıf numarası her zaman 0. gözdedir: temel sınıf işaretçisiyle de bulunabilsin.
      if (base === null) {
        def.slots = 1;
        def.bytes = this.arch.pointerSize;
      } else if (base.virtuals.length === 0) this.fail(`"${base.name}" sınıfında da sanal (virtual) işlev olmalı.`, at);
      def.classId = this.classes.length;
      this.classes.push(def);
    }
    for (const field of def.fields) {
      const type = this.resolve(field.type, at, field.init);
      (field as { type: Type }).type = type;
      field.offset = def.slots;
      def.slots += slotsOf(type);
      const size = sizeOf(type, this.arch);
      const scalar = Math.min(this.arch.pointerSize === 2 ? 1 : 4, this.alignment(type));
      def.bytes = Math.ceil(def.bytes / scalar) * scalar + size;
    }
    if (def.slots === 0) def.slots = 1;
    this.constructing.delete(def);
    def.laidOut = true;
    const needs =
      def.constructors.length === 0 &&
      ((base !== null && base.constructors.length > 0) ||
        def.fields.some((field) => this.needsCode(field.type) || (field.init !== null && !this.fillImage(field.type, field.init, null, []))));
    if (needs) {
      const constructor = this.synthetic(def.name, def, 'constructor');
      this.implicit.add(constructor);
      def.constructors.push(constructor);
    }
  }

  private alignment(type: Type): number {
    if (type.kind === 'arr') return this.alignment(type.of);
    if (type.kind === 'struct') return Math.max(1, ...type.def.fields.map((field) => this.alignment(field.type)));
    return sizeOf(type, this.arch);
  }

  /** Kurulurken kurucu çağrısı gerektiren tür. */
  private needsCode(type: Type): boolean {
    if (type.kind === 'arr') return this.needsCode(type.of);
    return type.kind === 'struct' && type.def.constructors.length > 0;
  }

  /** İşlem öncesi tür yükseltmeleri ve ortak tür. */
  private promote(type: Type): Type {
    if (type.kind === 'bool') return int(this.arch.intSize, true);
    if (type.kind === 'int' && type.size < this.arch.intSize) return int(this.arch.intSize, true);
    return type.kind === 'any' || type.kind === 'handle' ? { kind: 'float', size: 8 } : type;
  }

  private common(left: Type, right: Type): Type {
    const a = this.promote(left);
    const b = this.promote(right);
    if (a.kind === 'float' || b.kind === 'float') return { kind: 'float', size: Math.max(a.kind === 'float' ? a.size : 4, b.kind === 'float' ? b.size : 4) as 4 | 8 };
    if (a.kind !== 'int' || b.kind !== 'int') return a;
    if (a.size === b.size) return a.signed ? b : a;
    return a.size > b.size ? a : b;
  }

  /* ------------------------------ Ad çözümleme ------------------------------ */

  private field(def: StructDef, name: string): Field | undefined {
    for (let at: StructDef | null = def; at !== null; at = at.base) {
      const found = at.fields.find((field) => field.name === name);
      if (found !== undefined) return found;
    }
    return undefined;
  }

  private methods(def: StructDef, name: string): FunctionDecl[] | undefined {
    for (let at: StructDef | null = def; at !== null; at = at.base) {
      const found = at.methods.get(name);
      if (found !== undefined) return found;
    }
    return undefined;
  }

  private globalNamed(key: string, at: SourcePosition): Variable | undefined {
    const known = this.globals.get(key);
    if (known !== undefined) return known;
    const decl = this.globalDecls.get(key);
    // Aynı dosyada daha aşağıda tanımlanan sabit.
    if (decl !== undefined && decl.isConst && decl.init !== null && !decl.isExtern) {
      this.globalVariable(decl);
      return this.globals.get(key);
    }
    if (decl !== undefined) this.fail(`"${decl.name}" daha tanımlanmadan kullanılmış; tanımını yukarı taşıyın.`, at);
    return undefined;
  }

  private lookup(name: string, scope: string | null, at: SourcePosition): Lookup | null {
    const { context, program } = this;
    if (scope !== null) {
      const def = program.structs.get(scope);
      if (def !== undefined) {
        const inside = this.member(def, name, at);
        if (inside !== null) return inside;
      }
      const constant = program.constants.get(`${scope}::${name}`);
      if (constant !== undefined) return { kind: 'constant', value: this.enumValue(constant), type: constant.type };
    } else {
      for (let i = context.scopes.length - 1; i >= 0; i--) {
        const variable = context.scopes[i]?.get(name);
        if (variable !== undefined) return { kind: 'variable', variable };
      }
      const { home } = context;
      if (home !== null) {
        const inside = this.member(home.def, name, at);
        if (inside?.kind === 'field' && !home.object) this.fail(`"${name}" nesneye ait bir alan; burada nesne yok.`, at);
        if (inside !== null) return inside;
      }
    }
    const variable = this.globalNamed(name, at);
    if (variable !== undefined) return { kind: 'variable', variable };
    const constant = program.constants.get(name);
    if (constant !== undefined) return { kind: 'constant', value: this.enumValue(constant), type: constant.type };
    const list = program.functions.get(name);
    if (list !== undefined) return { kind: 'functions', list, method: false };
    if (/^B[01]{1,8}$/.test(name)) return { kind: 'constant', value: parseInt(name.slice(1), 2), type: int(this.arch.intSize, true) };
    const id = this.options.register(name);
    return id >= 0 ? { kind: 'register', id } : null;
  }

  private member(def: StructDef, name: string, at: SourcePosition): Lookup | null {
    for (let owner: StructDef | null = def; owner !== null; owner = owner.base) {
      const field = owner.fields.find((candidate) => candidate.name === name);
      if (field !== undefined) return { kind: 'field', field };
      if (owner.statics.has(name)) {
        const variable = this.globalNamed(`${owner.name}::${name}`, at) ?? this.staticMember(owner, name);
        return { kind: 'variable', variable };
      }
      const list = owner.methods.get(name);
      if (list !== undefined) return { kind: 'functions', list, method: true };
      const constant = this.program.constants.get(`${owner.name}::${name}`);
      if (constant !== undefined) return { kind: 'constant', value: this.enumValue(constant), type: constant.type };
    }
    return null;
  }

  private staticMember(owner: StructDef, name: string): Variable {
    const variable = owner.statics.get(name) as VariableDecl;
    this.globalVariable({ ...variable, owner });
    return this.globals.get(`${owner.name}::${name}`) as Variable;
  }

  private find(e: Extract<Expr, { kind: 'name' }>): Lookup {
    const found = this.lookup(e.name, e.scope, e.at);
    if (found !== null) return found;
    const hint = this.options.hint?.(e.name) ?? null;
    return this.fail(`Tanımsız ad: "${e.scope === null ? '' : `${e.scope}::`}${e.name}".${hint === null ? '' : ` ${hint}`}`, e.at);
  }

  private enumValue(constant: { value: Expr | null; previous: unknown; known?: number }): number {
    if (constant.known === undefined) {
      const previous = constant.previous as Parameters<Compiler['enumValue']>[0] | null;
      if (constant.value === null) constant.known = previous === null ? 0 : this.enumValue(previous) + 1;
      else {
        const value = this.constantOf(constant.value);
        if (value === undefined) this.fail('enum değeri sabit olmalı.', constant.value.at);
        constant.known = value;
      }
    }
    return constant.known;
  }

  /* ------------------------------ Sabitler ------------------------------ */

  private constantOf(e: Expr): number | undefined {
    switch (e.kind) {
      case 'num': return e.type.kind === 'void' ? undefined : e.value;
      case 'name': {
        const found = this.lookup(e.name, e.scope, e.at);
        if (found?.kind === 'constant') return found.value;
        return found?.kind === 'variable' ? found.variable.constant : undefined;
      }
      case 'unary': {
        if (e.op === '&' || e.op === '*') return undefined;
        const value = this.constantOf(e.arg);
        if (value === undefined || !isNumeric(this.typeOf(e.arg))) return undefined;
        if (e.op === '!') return value === 0 ? 1 : 0;
        const type = this.typeOf(e);
        return wrapNumber(e.op === '-' ? -value : e.op === '~' ? ~value : value, type);
      }
      case 'bin': return this.foldBinary(e);
      case 'cond': {
        const test = this.constantOf(e.test);
        if (test === undefined) return undefined;
        const value = this.constantOf(test !== 0 ? e.yes : e.no);
        return value === undefined || !isNumeric(this.typeOf(e)) ? undefined : wrapNumber(value, this.typeOf(e));
      }
      case 'cast':
      case 'construct': {
        const arg = e.kind === 'cast' ? e.arg : e.args.length === 1 ? e.args[0] : undefined;
        if (arg === undefined || !isNumeric(e.to)) return undefined;
        const value = this.constantOf(arg);
        return value === undefined ? undefined : wrapNumber(value, e.to);
      }
      case 'sizeof': return e.of !== null ? sizeOf(this.resolve(e.of, e.at), this.arch) : sizeOf(this.typeOf(e.arg as Expr), this.arch);
      default: return undefined;
    }
  }

  private foldBinary(e: Extract<Expr, { kind: 'bin' }>): number | undefined {
    const a = this.constantOf(e.left);
    if (a === undefined) return undefined;
    const b = this.constantOf(e.right);
    if (b === undefined) return undefined;
    const left = this.typeOf(e.left);
    const right = this.typeOf(e.right);
    if (!isNumeric(left) || !isNumeric(right)) return undefined;
    if (e.op === '&&') return a !== 0 && b !== 0 ? 1 : 0;
    if (e.op === '||') return a !== 0 || b !== 0 ? 1 : 0;
    const type = e.op === '<<' || e.op === '>>' ? this.promote(left) : this.common(left, right);
    const x = wrapNumber(a, type);
    const y = e.op === '<<' || e.op === '>>' ? b : wrapNumber(b, type);
    const whole = type.kind === 'int';
    if (whole && type.size === 8 && ['&', '|', '^', '<<', '>>'].includes(e.op)) return undefined;
    switch (e.op) {
      case '+': return wrapNumber(x + y, type);
      case '-': return wrapNumber(x - y, type);
      case '*': return wrapNumber(whole && type.size === 4 ? Math.imul(x, y) : x * y, type);
      case '/':
        if (whole && y === 0) this.fail('Sıfıra bölme.', e.at);
        return wrapNumber(x / y, type);
      case '%':
        if (whole && y === 0) this.fail('Sıfıra bölme (%).', e.at);
        return whole ? x % y : undefined;
      case '&': return wrapNumber(x & y, type);
      case '|': return wrapNumber(x | y, type);
      case '^': return wrapNumber(x ^ y, type);
      case '<<': return wrapNumber(y >= 32 ? 0 : x << y, type);
      case '>>': return whole && !type.signed ? x >>> Math.min(y, 31) : x >> Math.min(y, 31);
      case '==': return x === y ? 1 : 0;
      case '!=': return x !== y ? 1 : 0;
      case '<': return x < y ? 1 : 0;
      case '<=': return x <= y ? 1 : 0;
      case '>': return x > y ? 1 : 0;
      case '>=': return x >= y ? 1 : 0;
      default: return undefined;
    }
  }

  /**
   * Türün ilk değerlerini `out` dizisine yazar. Bütün değer derleme sırasında biliniyorsa true döner;
   * dönmüyorsa `out` yalnızca varsayılanları içerir ve kalanı kod ile kurulur.
   */
  private fillImage(type: Type, init: Expr | null, args: readonly Expr[] | null, out: unknown[]): boolean {
    if (type.kind === 'struct') {
      const { def } = type;
      const start = out.length;
      for (let i = 0; i < def.slots; i++) out.push(0);
      if (def.classId >= 0) out[start] = def.classId;
      let known = def.constructors.length === 0 && args === null && (init === null || init.kind === 'list');
      const items = init?.kind === 'list' && def.constructors.length === 0 ? init.items : [];
      const all: Field[] = [];
      for (let at: StructDef | null = def; at !== null; at = at.base) all.unshift(...at.fields);
      items.forEach((item, i) => {
        const field = item.field === null ? all[i] : all.find((candidate) => candidate.name === item.field);
        if (field === undefined) this.fail(item.field === null ? `"${def.name}" için fazla değer verilmiş.` : `"${def.name}" yapısında "${item.field}" üyesi yok.`, item.value.at);
      });
      for (const field of all) {
        const item = items.find((candidate, i) => (candidate.field === null ? all[i] === field : candidate.field === field.name));
        const part: unknown[] = [];
        const filled = this.fillImage(field.type, item?.value ?? field.init, null, part);
        if (!filled) known = false;
        for (let i = 0; i < part.length; i++) out[start + field.offset + i] = part[i];
      }
      return known;
    }
    if (type.kind === 'arr') {
      const { of } = type;
      let text: Expr | null = init;
      if (init?.kind === 'list' && init.items.length === 1 && init.items[0]?.value.kind === 'str' && isCharacter(of)) text = init.items[0].value;
      if (text?.kind === 'str' && isCharacter(of)) {
        if (text.value.length > type.count) this.fail(`Metin ${text.value.length + 1} karakter, dizi ${type.count} karakter.`, text.at);
        for (let i = 0; i < type.count; i++) out.push(wrapNumber(i < text.value.length ? text.value.charCodeAt(i) : 0, of));
        return true;
      }
      const items = init?.kind === 'list' ? init.items : [];
      if (items.length > type.count) this.fail(`Dizi ${type.count} elemanlı, ${items.length} değer verilmiş.`, (init as Expr).at);
      let known = args === null && (init === null || init.kind === 'list');
      const rest: unknown[] = [];
      const restKnown = items.length < type.count ? this.fillImage(of, null, null, rest) : true;
      for (let i = 0; i < type.count; i++) {
        const item = items[i];
        if (item === undefined) {
          for (const value of rest) out.push(value);
          if (!restKnown) known = false;
        } else if (!this.fillImage(of, item.value, null, out)) known = false;
      }
      return known;
    }
    const blank = type.kind === 'string' ? '' : 0;
    let value = args?.[0] ?? init;
    if (value?.kind === 'list') value = value.items[0]?.value ?? null;
    if (value === null || value === undefined) {
      out.push(blank);
      return type.kind !== 'ref';
    }
    const constant = this.constantValue(value, type);
    out.push(constant === undefined ? blank : constant);
    return constant !== undefined;
  }

  /** İfadenin hedef türdeki sabit değeri: sayı, metin, metin sabiti adresi ya da işlev numarası. */
  private constantValue(value: Expr, type: Type): unknown {
    if (type.kind === 'string') return value.kind === 'str' ? value.value : undefined;
    if (type.kind === 'ptr') {
      if (type.to.kind === 'fn') return undefined;
      if (value.kind === 'str') return isCharacter(type.to) || type.to.kind === 'void' ? this.literal(value.value) : undefined;
      return value.kind === 'num' && value.value === 0 ? 0 : undefined;
    }
    if (!isNumeric(type)) return undefined;
    const known = this.constantOf(value);
    return known === undefined || !isNumeric(this.typeOf(value)) ? undefined : wrapNumber(known, type);
  }

  /* ------------------------------ Tür çıkarımı ------------------------------ */

  private typeOf(e: Expr): Type {
    e.type ??= this.infer(e);
    return e.type;
  }

  private infer(e: Expr): Type {
    switch (e.kind) {
      case 'num': return e.type;
      case 'str': return array(CHAR, e.value.length + 1);
      case 'this':
        if (this.context.self === null) this.fail('"this" yalnızca sınıf işlevlerinde kullanılır.', e.at);
        return pointer({ kind: 'struct', def: this.context.self });
      case 'name': {
        const found = this.find(e);
        if (found.kind === 'variable') return plain(found.variable.type);
        if (found.kind === 'field') return plain(found.field.type);
        if (found.kind === 'constant') return found.type;
        if (found.kind === 'register') return int(1, false);
        const [first] = found.list;
        return pointer({ kind: 'fn', ret: (first as FunctionDecl).ret, params: (first as FunctionDecl).params.map((param) => param.type) });
      }
      case 'unary': return this.inferUnary(e);
      case 'inc': {
        const custom = this.operatorPlan(e, `operator${e.op}`, e.arg, []);
        return custom === null ? this.typeOf(e.arg) : plain((custom.decl as FunctionDecl).ret);
      }
      case 'bin': return this.inferBinary(e);
      case 'assign': return this.typeOf(e.left);
      case 'comma': return this.typeOf(e.right);
      case 'cond': {
        const yes = decay(this.typeOf(e.yes));
        const no = decay(this.typeOf(e.no));
        if (isNumeric(yes) && isNumeric(no)) return sameType(yes, no) ? yes : this.common(yes, no);
        if (yes.kind === 'string' || no.kind === 'string') return STRING;
        if (yes.kind === 'ptr' && isNumeric(no)) return yes;
        return no.kind === 'ptr' && isNumeric(yes) ? no : yes;
      }
      case 'call': return this.inferCall(e);
      case 'index': {
        const object = this.typeOf(e.object);
        if (object.kind === 'arr') return object.of;
        if (object.kind === 'ptr') return object.to;
        if (object.kind === 'string') return CHAR;
        const custom = this.operatorPlan(e, 'operator[]', e.object, [e.index]);
        if (custom === null) this.fail(`${typeName(object)} türünde [ ] kullanılamaz.`, e.at);
        return plain((custom.decl as FunctionDecl).ret);
      }
      case 'member': return this.inferMember(e);
      case 'cast':
      case 'construct': return this.resolve(plain(e.to), e.at);
      case 'sizeof': return int(this.arch.intSize, false);
      case 'new': return pointer(this.resolve(e.to, e.at));
      case 'delete': return VOID;
      case 'lambda': {
        const { fn } = e;
        if (fn.ret.kind === 'void') (fn as { ret: Type }).ret = this.lambdaReturn(fn);
        return pointer({ kind: 'fn', ret: fn.ret, params: fn.params.map((param) => param.type) });
      }
      case 'list': return this.fail('{…} değer listesi burada kullanılamaz.', e.at);
    }
  }

  private lambdaReturn(fn: FunctionDecl): Type {
    const search = (statement: Stmt | null): Expr | null => {
      if (statement === null) return null;
      switch (statement.kind) {
        case 'return': return statement.value;
        case 'block':
        case 'switch': {
          for (const inner of statement.body) {
            const found = search(inner);
            if (found !== null) return found;
          }
          return null;
        }
        case 'if': return search(statement.yes) ?? search(statement.no);
        case 'while':
        case 'do':
        case 'for':
        case 'each': return search(statement.body);
        default: return null;
      }
    };
    const value = search(fn.body);
    if (value === null) return VOID;
    const { context } = this;
    this.context = this.newContext(fn, null, false);
    this.bindParameters(fn);
    try {
      return decay(this.typeOf(value));
    } catch {
      return int(this.arch.intSize, true);
    } finally {
      this.context = context;
    }
  }

  private inferUnary(e: Extract<Expr, { kind: 'unary' }>): Type {
    if (e.op === '&') {
      if (e.arg.kind === 'name' || e.arg.kind === 'member') {
        const type = e.arg.kind === 'name' && this.lookup(e.arg.name, e.arg.scope, e.at)?.kind === 'functions' ? this.typeOf(e.arg) : null;
        if (type !== null) return type;
      }
      const type = this.typeOf(e.arg);
      return pointer(type.kind === 'arr' ? type.of : type);
    }
    const arg = this.typeOf(e.arg);
    if (e.op === '*') {
      if (arg.kind === 'ptr') return arg.to;
      if (arg.kind === 'arr') return arg.of;
    }
    if (arg.kind === 'struct') {
      const custom = this.operatorPlan(e, `operator${e.op}`, e.arg, []);
      if (custom !== null) return plain((custom.decl as FunctionDecl).ret);
    }
    if (e.op === '!') return BOOL;
    if (e.op === '*') this.fail(`${typeName(arg)} bir işaretçi değil; başına * konulamaz.`, e.at);
    if (!isNumeric(arg) && arg.kind !== 'any') this.fail(`${typeName(arg)} türünde "${e.op}" kullanılamaz.`, e.at);
    return this.promote(arg);
  }

  private inferBinary(e: Extract<Expr, { kind: 'bin' }>): Type {
    const left = decay(this.typeOf(e.left));
    const right = decay(this.typeOf(e.right));
    if (left.kind === 'struct' || right.kind === 'struct') {
      const custom = this.operatorPlan(e, `operator${e.op}`, e.left, [e.right]);
      if (custom !== null) return plain((custom.decl as FunctionDecl).ret);
    }
    if (e.op === '&&' || e.op === '||' || COMPARISONS[e.op] !== undefined) return BOOL;
    if (left.kind === 'string' || right.kind === 'string') {
      if (e.op !== '+') this.fail(`String türünde "${e.op}" kullanılamaz.`, e.at);
      return STRING;
    }
    if (left.kind === 'ptr' || right.kind === 'ptr') {
      if (left.kind === 'ptr' && right.kind === 'ptr') {
        if (e.op === '-') return int(this.arch.intSize, true);
        if (e.op === '+' && isText(left) && isText(right)) this.fail('İki metin sabiti + ile birleştirilemez; birini String("…") yapın.', e.at);
      } else if (e.op === '+' || (e.op === '-' && left.kind === 'ptr')) return left.kind === 'ptr' ? left : right;
      this.fail(`İşaretçi üzerinde "${e.op}" kullanılamaz.`, e.at);
    }
    const usable = (type: Type): boolean => isNumeric(type) || type.kind === 'any';
    if (!usable(left) || !usable(right)) this.fail(`${typeName(left)} ile ${typeName(right)} arasında "${e.op}" kullanılamaz.`, e.at);
    if (e.op === '<<' || e.op === '>>') return this.promote(left);
    return this.common(left, right);
  }

  private inferMember(e: Extract<Expr, { kind: 'member' }>): Type {
    const def = this.objectStruct(e);
    const found = this.member(def, e.name, e.at);
    if (found?.kind === 'field') return plain(found.field.type);
    if (found?.kind === 'variable') return plain(found.variable.type);
    if (found?.kind === 'constant') return found.type;
    if (found?.kind === 'functions') this.fail(`"${e.name}" bir işlevdir; sonuna () ekleyin.`, e.at);
    return this.fail(`"${def.name.replace(/^__/, '')}" içinde "${e.name}" üyesi yok.`, e.at);
  }

  /** `.` ya da `->` solundaki nesnenin sınıfı. */
  private objectStruct(e: Extract<Expr, { kind: 'member' }>): StructDef {
    const type = this.typeOf(e.object);
    const object = e.arrow && type.kind === 'ptr' ? type.to : type;
    if (object.kind === 'string') return this.program.structs.get('__String') as StructDef;
    if (object.kind === 'struct') {
      this.layout(object.def, e.at);
      if (!e.arrow || type.kind === 'ptr') return object.def;
    }
    if (type.kind === 'ptr' && !e.arrow) this.fail(`${typeName(type)} bir işaretçidir; "." yerine "->" kullanın.`, e.at);
    return this.fail(`${typeName(type)} türünün "${e.name}" üyesi yok.`, e.at);
  }

  /* ------------------------------ Çağrı seçimi ------------------------------ */

  private inferCall(e: Extract<Expr, { kind: 'call' }>): Type {
    const plan = this.plan(e);
    if (plan.decl !== null) return this.resolve(plain(plan.decl.ret), e.at);
    const callee = this.typeOf(e.callee);
    return callee.kind === 'ptr' && callee.to.kind === 'fn' ? plain(callee.to.ret) : VOID;
  }

  private plan(e: Extract<Expr, { kind: 'call' }>): Plan {
    const known = this.plans.get(e);
    if (known !== undefined) return known;
    const { callee, args } = e;
    let plan: Plan | null = null;
    if (callee.kind === 'name') {
      const found = this.lookup(callee.name, callee.scope, callee.at);
      if (found === null) {
        const hint = this.options.hint?.(callee.name) ?? null;
        this.fail(`Tanımsız işlev: "${callee.name}()".${hint === null ? '' : ` ${hint}`}`, callee.at);
      }
      if (found.kind === 'functions') {
        const scope = found.method ? (callee.scope === null ? this.context.home?.def : this.program.structs.get(callee.scope)) ?? null : null;
        const decl = scope === null ? this.choose(found.list, args, callee.name, e.at) : this.chooseMethod(scope, callee.name, args, callee.name, e.at);
        const self: Self = found.method && !decl.isStatic ? { kind: 'this' } : { kind: 'none' };
        if (self.kind === 'this' && this.context.self === null) this.fail(`"${callee.name}" bir nesne üzerinden çağrılmalı.`, e.at);
        plan = { decl, self, args, dispatch: callee.scope === null && self.kind === 'this' ? this.dispatch(this.context.self as StructDef, decl) : -1 };
      }
    } else if (callee.kind === 'member') {
      const def = this.objectStruct(callee);
      const list = this.methods(def, callee.name);
      if (list !== undefined) {
        const decl = this.chooseMethod(def, callee.name, args, `${def.name.replace(/^__/, '')}::${callee.name}`, e.at);
        plan = { decl, self: decl.isStatic ? { kind: 'none' } : { kind: 'object', object: callee.object, arrow: callee.arrow }, args, dispatch: this.dispatch(def, decl) };
      } else if (this.field(def, callee.name) === undefined) {
        this.fail(`"${def.name.replace(/^__/, '')}" içinde "${callee.name}()" işlevi yok.`, callee.at);
      }
    }
    if (plan === null) {
      const type = this.typeOf(callee);
      if (type.kind === 'struct') {
        plan = this.operatorPlan(e, 'operator()', callee, args);
        if (plan === null) this.fail(`${typeName(type)} nesnesi işlev gibi çağrılamaz.`, e.at);
      } else {
        const target = type.kind === 'ptr' ? type.to : type;
        if (target.kind !== 'fn') this.fail('Bu ad bir işlev değil.', e.at);
        if (target.params.length !== args.length) this.fail(`İşlev ${target.params.length} değer bekliyor, ${args.length} değer verilmiş.`, e.at);
        plan = { decl: null, self: { kind: 'none' }, args, dispatch: -1 };
      }
    }
    this.plans.set(e, plan);
    return plan;
  }

  private dispatch(def: StructDef, decl: FunctionDecl): number {
    this.layout(def, decl.at);
    return def.virtuals.findIndex((method) => method.name === decl.name && method.params.length === decl.params.length);
  }

  /** Kullanıcı tanımlı işleç: önce sınıfın üyesi, sonra genel işlev. */
  private operatorPlan(e: Expr, name: string, object: Expr, args: readonly Expr[]): Plan | null {
    const known = this.plans.get(e);
    if (known !== undefined) return known;
    const type = this.typeOf(object);
    let plan: Plan | null = null;
    if (type.kind === 'struct') {
      const list = this.methods(type.def, name);
      const usable = list?.filter((decl) => this.callable(decl, args));
      if (usable !== undefined && usable.length > 0) {
        const decl = this.choose(usable, args, name, e.at);
        plan = { decl, self: { kind: 'object', object, arrow: false }, args, dispatch: this.dispatch(type.def, decl) };
      }
    }
    if (plan === null) {
      const all = [object, ...args];
      const list = this.program.functions.get(name)?.filter((decl) => this.callable(decl, all));
      if (list !== undefined && list.length > 0) plan = { decl: this.choose(list, all, name, e.at), self: { kind: 'none' }, args: all, dispatch: -1 };
    }
    if (plan !== null) this.plans.set(e, plan);
    return plan;
  }

  private callable(decl: FunctionDecl, args: readonly Expr[]): boolean {
    return this.cost(decl, args) !== Number.POSITIVE_INFINITY;
  }

  private cost(decl: FunctionDecl, args: readonly Expr[]): number {
    if (args.length > decl.params.length && !decl.variadic) return Number.POSITIVE_INFINITY;
    let total = decl.variadic ? 1 : 0;
    for (let i = 0; i < decl.params.length; i++) {
      const param = decl.params[i] as FunctionDecl['params'][number];
      const arg = args[i];
      if (arg === undefined) {
        if (param.init === null) return Number.POSITIVE_INFINITY;
        continue;
      }
      total += this.conversionCost(arg, param.type);
    }
    return total;
  }

  /**
   * Üye işlevde en yakın sınıfın uyan tanımı kazanır. Orada uyan yoksa tabana bakılır: Arduino sınıfları
   * `using Print::write;` ile tabandaki öteki `write` biçimlerini açık tutar.
   */
  private chooseMethod(def: StructDef, name: string, args: readonly Expr[], label: string, at: SourcePosition): FunctionDecl {
    let nearest: readonly FunctionDecl[] = [];
    for (let owner: StructDef | null = def; owner !== null; owner = owner.base) {
      const list = owner.methods.get(name);
      if (list === undefined) continue;
      if (nearest.length === 0) nearest = list;
      if (list.some((decl) => this.callable(decl, args))) return this.choose(list, args, label, at);
    }
    return this.choose(nearest, args, label, at);
  }

  private choose(list: readonly FunctionDecl[], args: readonly Expr[], name: string, at: SourcePosition): FunctionDecl {
    let best: FunctionDecl | null = null;
    let bestCost = Number.POSITIVE_INFINITY;
    for (const decl of list) {
      const cost = this.cost(decl, args);
      if (cost < bestCost) {
        best = decl;
        bestCost = cost;
      }
    }
    if (best !== null) return best;
    const given = args.map((arg) => (arg.kind === 'list' ? '{…}' : typeName(this.typeOf(arg)))).join(', ');
    return this.fail(`${name}(${given}) çağrısına uyan bir işlev yok. Beklenen: ${list.map((decl) => this.signature(decl)).join(' ya da ')}`, at);
  }

  private conversionCost(arg: Expr, to: Type): number {
    const never = Number.POSITIVE_INFINITY;
    if (to.kind === 'ref') {
      if (to.to.kind === 'any') return 5;
      if (!to.constant) {
        if (arg.kind === 'list' || !this.isPlace(arg)) return never;
        const from = this.typeOf(arg);
        if (sameType(from, to.to)) return 0;
        return from.kind === 'struct' && to.to.kind === 'struct' && derivesFrom(from.def, to.to.def) ? 1 : never;
      }
      return this.conversionCost(arg, to.to);
    }
    if (to.kind === 'any') return 5;
    if (arg.kind === 'list') return to.kind === 'struct' || arg.items.length <= 1 ? 1 : never;
    const from = this.typeOf(arg);
    if (from.kind === 'void') return never;
    if (sameType(from, to)) return 0;
    if (isNumeric(to)) {
      if (from.kind === 'ptr' || from.kind === 'arr') return to.kind === 'bool' ? 4 : never;
      if (from.kind === 'struct') return this.converter(from.def, to) === null ? never : 5;
      if (!isNumeric(from)) return from.kind === 'any' ? 3 : never;
      if (sameType(this.promote(from), to)) return 1;
      if (from.kind === 'float' && to.kind === 'float') return 1;
      return isInteger(from) === isInteger(to) ? 2 : 3;
    }
    if (to.kind === 'string') return isText(from) ? 3 : never;
    if (to.kind === 'ptr') {
      if (to.to.kind === 'fn') return from.kind === 'ptr' && from.to.kind === 'fn' ? (from.to.params.length === to.to.params.length ? 0 : never) : this.isNull(arg) ? 4 : never;
      if (from.kind === 'ptr' || from.kind === 'arr') {
        const pointee = from.kind === 'ptr' ? from.to : from.of;
        if (sameType(pointee, to.to)) return 0;
        if (to.to.kind === 'void') return 2;
        if (isByte(pointee) && isByte(to.to)) return 2;
        if (pointee.kind === 'struct' && to.to.kind === 'struct' && derivesFrom(pointee.def, to.to.def)) return 1;
        return this.isNull(arg) ? 1 : never;
      }
      return this.isNull(arg) ? 4 : never;
    }
    if (to.kind === 'struct') {
      if (from.kind === 'struct' && derivesFrom(from.def, to.def)) return 1;
      return to.def.constructors.some((decl) => decl.params.length === 1 && (decl.params[0] as { type: Type }).type.kind !== 'ref' && this.cost(decl, [arg]) < 5) ? 5 : never;
    }
    return to.kind === 'handle' ? 1 : never;
  }

  private isNull(e: Expr): boolean {
    return e.kind === 'num' && e.value === 0;
  }

  private converter(def: StructDef, to: Type): FunctionDecl | null {
    const exact = this.methods(def, to.kind === 'bool' ? 'operator bool' : 'operator number');
    return exact?.[0] ?? this.methods(def, 'operator number')?.[0] ?? this.methods(def, 'operator bool')?.[0] ?? null;
  }

  /** İfadenin bellekte bir yeri var mı (& alınabilir mi). */
  private isPlace(e: Expr): boolean {
    switch (e.kind) {
      case 'name': {
        const found = this.lookup(e.name, e.scope, e.at);
        return found?.kind === 'variable' || found?.kind === 'field';
      }
      case 'member': return e.arrow || this.isPlace(e.object) || this.typeOf(e.object).kind === 'struct';
      case 'index': return this.typeOf(e.object).kind !== 'string';
      case 'unary': return e.op === '*';
      case 'assign': return this.typeOf(e).kind === 'struct';
      case 'inc': return false;
      case 'call': return this.plan(e).decl?.ret.kind === 'ref' || this.typeOf(e).kind === 'struct';
      case 'construct': return this.typeOf(e).kind === 'struct';
      default: return false;
    }
  }

  /* ------------------------------ Yerler ------------------------------ */

  private place(e: Expr): Place {
    const type = this.typeOf(e);
    switch (e.kind) {
      case 'name': {
        const found = this.find(e);
        if (found.kind === 'register') return { at: 'register', offset: found.id, type };
        if (found.kind === 'field') {
          this.op('LDL', this.context.thisSlot);
          return this.offsetPlace(found.field, type);
        }
        if (found.kind !== 'variable') return this.fail(`"${e.name}" değiştirilemez.`, e.at);
        return this.variablePlace(found.variable, type);
      }
      case 'unary':
        if (e.op !== '*') break;
        if (this.typeOf(e.arg).kind === 'struct') break;
        this.emit(e.arg);
        return { at: 'stack', offset: 0, type };
      case 'index': {
        const object = this.typeOf(e.object);
        if (object.kind === 'struct') break;
        if (object.kind === 'string') return this.fail('String karakterini değiştirmek için setCharAt(i, c) kullanın.', e.at);
        const constant = this.constantOf(e.index);
        const size = slotsOf(type);
        if (object.kind === 'arr') {
          const base = this.isPlace(e.object) ? this.place(e.object) : { at: 'stack' as const, offset: 0, type: object };
          if (base.at === 'stack' && !this.isPlace(e.object)) this.emit(e.object);
          if (constant !== undefined && (constant < 0 || constant >= object.count) && object.count > 0) {
            this.fail(`Dizi sınırı aşıldı: ${object.count} elemanlı dizide [${constant}] yok (son sıra ${object.count - 1}).`, e.at);
          }
          if (constant !== undefined && base.at !== 'stack') return { at: base.at, offset: base.offset + constant * size, type };
          this.address(base);
        } else this.emit(e.object);
        if (constant !== undefined) this.op('ADDI', constant * size);
        else {
          this.emitAs(e.index, int(4, true));
          this.op('IDX', size);
        }
        return { at: 'stack', offset: 0, type };
      }
      case 'member': {
        const found = this.member(this.objectStruct(e), e.name, e.at);
        if (found?.kind === 'variable') return this.variablePlace(found.variable, type);
        if (found?.kind !== 'field') break;
        if (e.arrow) this.emit(e.object);
        else {
          const base = this.isPlace(e.object) ? this.place(e.object) : null;
          if (base === null) this.emit(e.object);
          else if (base.at !== 'stack' && found.field.type.kind !== 'ref') return { at: base.at, offset: base.offset + found.field.offset, type };
          else this.address(base);
        }
        return this.offsetPlace(found.field, type);
      }
      case 'call':
        if (this.plan(e).decl?.ret.kind !== 'ref') break;
        this.emitCall(e);
        return { at: 'stack', offset: 0, type };
    }
    if (type.kind === 'struct') {
      this.emit(e);
      return { at: 'stack', offset: 0, type };
    }
    if (e.kind === 'index' || e.kind === 'unary') {
      const plan = this.plans.get(e);
      if (plan?.decl?.ret.kind === 'ref') {
        this.emitPlan(plan, e.at);
        return { at: 'stack', offset: 0, type };
      }
    }
    return this.fail('Bu ifadeye değer atanamaz ya da adresi alınamaz.', e.at);
  }

  private variablePlace(variable: Variable, type: Type): Place {
    if (variable.type.kind !== 'ref') return { at: variable.at, offset: variable.offset, type };
    this.op(variable.at === 'local' ? 'LDL' : 'LDG', variable.offset);
    return { at: 'stack', offset: 0, type };
  }

  /** Yığındaki nesne adresinden üyenin yerine geçer. */
  private offsetPlace(field: Field, type: Type): Place {
    if (field.offset !== 0) this.op('ADDI', field.offset);
    if (field.type.kind === 'ref') this.op('LD');
    return { at: 'stack', offset: 0, type };
  }

  private address(place: Place): void {
    if (place.at === 'local') this.op('LAL', place.offset);
    else if (place.at === 'global') this.op('INT', place.offset);
  }

  private load(place: Place): void {
    if (!isScalar(place.type)) {
      this.address(place);
      return;
    }
    if (place.at === 'local') this.op('LDL', place.offset);
    else if (place.at === 'global') this.op('LDG', place.offset);
    else if (place.at === 'stack') this.op('LD');
    else {
      this.op('INT', place.offset);
      this.native('readRegister', [int(4, true)], NOTHING.at);
    }
  }

  private store(place: Place, keep: boolean): void {
    if (place.at === 'stack') {
      this.op('ST', keep ? 1 : 0);
      return;
    }
    if (keep) this.op('DUP');
    if (place.at === 'local') this.op('STL', place.offset);
    else if (place.at === 'global') this.op('STG', place.offset);
    else {
      this.op('INT', place.offset);
      this.native('writeRegister', [int(4, true), int(4, true)], NOTHING.at);
      this.op('POP');
    }
  }

  /** Değerin adresini yığına koyar; yeri yoksa geçici bir yere yazar. */
  private emitAddress(e: Expr, type: Type): void {
    if (this.isPlace(e)) {
      this.address(this.place(e));
      return;
    }
    if (type.kind === 'struct' || type.kind === 'arr') {
      this.emitAs(e, type);
      return;
    }
    const slot = this.allocate(1);
    this.emitAs(e, type);
    this.op('STL', slot);
    this.op('LAL', slot);
  }

  /* ------------------------------ İfade üretimi ------------------------------ */

  private wrapOp(type: Type): number {
    if (type.kind === 'bool') return OP.WBOOL;
    if (type.kind === 'float') return type.size === 4 ? OP.WF32 : 0;
    if (type.kind !== 'int') return 0;
    const base = { 1: OP.W8, 2: OP.W16, 4: OP.W32, 8: OP.W64 }[type.size];
    return base + (type.signed ? 0 : 1);
  }

  private wrap(type: Type): void {
    const op = this.wrapOp(type);
    if (op !== 0) this.code.push(op);
  }

  /** Yığının tepesindeki değeri türler arasında dönüştürür. */
  private convert(from: Type, to: Type, at: SourcePosition, explicit: boolean): void {
    if (sameType(from, to) || to.kind === 'any' || to.kind === 'void' || to.kind === 'handle') return;
    if (to.kind === 'string') {
      if (from.kind === 'any') return;
      const kind = isText(from) ? 4 : from.kind === 'float' ? 3 : from.kind === 'int' && from.char === true ? 2 : isInteger(from) ? 1 : 0;
      if (kind === 0) this.fail(`${typeName(from)} String'e dönüştürülemez.`, at);
      this.op('TOS', kind);
      return;
    }
    if (to.kind === 'bool') {
      if (from.kind === 'string') this.fail('String doğrudan koşul olamaz; s.length() > 0 kullanın.', at);
      this.op('WBOOL');
      return;
    }
    if (isNumeric(to)) {
      if (isPointer(from)) {
        if (!explicit) this.fail(`${typeName(from)} ${typeName(to)} türüne dönüştürülemez.`, at);
        this.wrap(to);
        return;
      }
      if (!isNumeric(from) && from.kind !== 'any') this.fail(`${typeName(from)} ${typeName(to)} türüne dönüştürülemez.`, at);
      if (to.kind === 'float') {
        if (from.kind === 'float' && from.size <= to.size) return;
        this.wrap(to);
        return;
      }
      if (from.kind === 'float' || from.kind === 'any') this.op('TRUNC');
      else if (from.kind === 'bool') return;
      else if (from.kind === 'int' && to.kind === 'int' && (from.size < to.size ? !from.signed || to.signed : false)) return;
      this.wrap(to);
      return;
    }
    if (to.kind === 'ptr') {
      if (from.kind === 'ptr' || from.kind === 'arr') {
        const a = from.kind === 'ptr' ? from.to : from.of;
        const b = to.to;
        if (sameType(a, b) || a.kind === 'void' || b.kind === 'void' || (isByte(a) && isByte(b)) || a.kind === 'fn' || b.kind === 'fn') return;
        if (a.kind === 'int' && b.kind === 'int' && a.size === b.size) return;
        if (a.kind === 'struct' && b.kind === 'struct' && (derivesFrom(a.def, b.def) || (explicit && derivesFrom(b.def, a.def)))) return;
        // Çok boyutlu dizi belleğe ardışık yerleşir: (char *)tablo ilk ögesini gösterir.
        if (explicit && a.kind === 'arr' && sameType(elementOf(a), b)) return;
        this.fail(`${typeName(from)} ${typeName(to)} türüne dönüştürülemez: yorumlayıcı belleği bayt bayt yeniden yorumlayamaz. Değerleri kaydırma işlemleriyle (>> 8, & 0xFF) baytlara ayırın.`, at);
      }
      if (isInteger(from) && explicit) return;
      this.fail(`${typeName(from)} ${typeName(to)} türüne dönüştürülemez.`, at);
    }
    this.fail(`${typeName(from)} ${typeName(to)} türüne dönüştürülemez.`, at);
  }

  /** İfadeyi hedef türde üretir. */
  private emitAs(e: Expr, to: Type, explicit = false): void {
    const target = plain(to);
    if (e.kind === 'list') {
      if (target.kind === 'struct') this.emitTemporary(target, e, null, e.at);
      else if (e.items.length > 1 || target.kind === 'arr') this.fail('{…} değer listesi burada kullanılamaz.', e.at);
      else if (e.items.length === 0) this.push(target.kind === 'string' ? '' : 0);
      else this.emitAs((e.items[0] as { value: Expr }).value, target, explicit);
      return;
    }
    if (target.kind === 'string' && e.kind === 'str') {
      this.push(e.value);
      return;
    }
    if (target.kind === 'ptr' && this.isNull(e)) {
      this.push(0);
      return;
    }
    if (target.kind === 'ptr' && target.to.kind === 'fn') {
      this.emitFunctionPointer(e, target.to);
      return;
    }
    const from = this.typeOf(e);
    if (target.kind === 'struct') {
      if (from.kind === 'struct' && derivesFrom(from.def, target.def)) this.emit(e);
      else this.emitTemporary(target, null, [e], e.at);
      return;
    }
    if (from.kind === 'struct') {
      const decl = this.converter(from.def, target);
      if (decl === null) this.fail(`${from.def.name} ${typeName(target)} türüne dönüştürülemez.`, e.at);
      this.emitPlan({ decl, self: { kind: 'object', object: e, arrow: false }, args: [], dispatch: -1 }, e.at);
      this.convert(plain(decl.ret), target, e.at, true);
      return;
    }
    if (isNumeric(target) && isNumeric(from)) {
      const constant = this.constantOf(e);
      if (constant !== undefined) {
        this.push(wrapNumber(constant, target));
        return;
      }
    }
    if (from.kind === 'void') this.fail('Değer döndürmeyen bir işlevin sonucu kullanılıyor.', e.at);
    this.emit(e);
    this.convert(from, target, e.at, explicit);
  }

  private emitFunctionPointer(e: Expr, type: Extract<Type, { kind: 'fn' }>): void {
    const inner = e.kind === 'unary' && e.op === '&' ? e.arg : e;
    if (inner.kind === 'lambda') {
      this.typeOf(inner);
      this.push(this.functionIndex(inner.fn) + 1);
      return;
    }
    if (inner.kind === 'name') {
      const found = this.lookup(inner.name, inner.scope, inner.at);
      if (found?.kind === 'functions') {
        const decl = found.list.find((candidate) => candidate.params.length === type.params.length && candidate.body !== null) ?? found.list.find((candidate) => candidate.body !== null);
        if (decl === undefined) this.fail(`"${inner.name}" işlevinin gövdesi yok ya da kitaplık işlevi; işaretçi olarak verilemez.`, inner.at);
        if (decl.params.length !== type.params.length) this.fail(`"${inner.name}" ${decl.params.length} değer alıyor; burada ${type.params.length} değer alan bir işlev bekleniyor.`, inner.at);
        if (found.method && !decl.isStatic) this.fail('Üye işlevlerin adresi kullanılamaz; işlevi sınıfın dışına alın ya da static yapın.', inner.at);
        this.push(this.functionIndex(decl) + 1);
        return;
      }
    }
    const from = this.typeOf(e);
    if (from.kind !== 'ptr' || from.to.kind !== 'fn') this.fail(`${typeName(from)} yerine bir işlev bekleniyor.`, e.at);
    this.emit(e);
  }

  /** Yığında tam olarak bir değer (yapı ve dizilerde adres) bırakır. */
  private emit(e: Expr): void {
    const type = this.typeOf(e);
    if (isNumeric(type)) {
      const constant = this.constantOf(e);
      if (constant !== undefined) {
        this.push(constant);
        return;
      }
    }
    switch (e.kind) {
      case 'num':
        this.push(e.value);
        return;
      case 'str':
        this.push(this.literal(e.value));
        return;
      case 'this':
        this.op('LDL', this.context.thisSlot);
        return;
      case 'name': {
        const found = this.find(e);
        if (found.kind === 'constant') this.push(found.value);
        else if (found.kind === 'functions') this.emitFunctionPointer(e, (type as Extract<Type, { kind: 'ptr' }>).to as Extract<Type, { kind: 'fn' }>);
        else this.load(this.place(e));
        return;
      }
      case 'member': {
        const found = this.member(this.objectStruct(e), e.name, e.at);
        if (found?.kind === 'constant') this.push(found.value);
        else this.load(this.place(e));
        return;
      }
      case 'index': {
        const object = this.typeOf(e.object);
        if (object.kind === 'string') {
          this.emit(e.object);
          this.emitAs(e.index, int(4, true));
          this.op('SIDX');
          return;
        }
        if (object.kind === 'struct') this.emitOperator(e);
        else this.load(this.place(e));
        return;
      }
      case 'unary':
        this.emitUnary(e);
        return;
      case 'inc':
        this.emitIncrement(e, true);
        return;
      case 'bin':
        this.emitBinary(e);
        return;
      case 'assign':
        this.emitAssignment(e, true);
        return;
      case 'cond': {
        const other = this.branch(e.test, false);
        this.emitAs(e.yes, type);
        const end = this.jump('JMP');
        this.land(...other);
        this.emitAs(e.no, type);
        this.land(end);
        return;
      }
      case 'call':
        this.emitCall(e);
        if (this.plan(e).decl?.ret.kind === 'ref') this.load({ at: 'stack', offset: 0, type });
        return;
      case 'cast':
        if (e.to.kind === 'void') {
          this.emit(e.arg);
          return;
        }
        this.emitAs(e.arg, type, true);
        return;
      case 'construct':
        this.emitConstruct(e, type);
        return;
      case 'new':
        this.emitNew(e, type);
        return;
      case 'delete': {
        const target = this.typeOf(e.arg);
        if (target.kind !== 'ptr') this.fail('delete bir işaretçi bekler.', e.at);
        this.emit(e.arg);
        if (target.to.kind === 'struct' && target.to.def.destructor?.body != null) {
          this.op('DUP');
          this.op('CALL', this.functionIndex(target.to.def.destructor));
          this.op('POP');
        }
        this.op('FREE');
        this.push(0);
        return;
      }
      case 'lambda':
        this.push(this.functionIndex(e.fn) + 1);
        return;
      case 'comma':
        this.discard(e.left);
        this.emit(e.right);
        return;
      case 'sizeof':
      case 'list':
        this.fail('Bu ifade burada kullanılamaz.', e.at);
    }
  }

  /** Değeri kullanılmayan ifade. */
  private discard(e: Expr): void {
    if (e.kind === 'assign') this.emitAssignment(e, false);
    else if (e.kind === 'inc') this.emitIncrement(e, false);
    else if (e.kind === 'comma') {
      this.discard(e.left);
      this.discard(e.right);
    } else {
      this.emit(e);
      this.op('POP');
    }
  }

  private emitOperator(e: Expr): void {
    const plan = this.plans.get(e) as Plan;
    this.emitPlan(plan, e.at);
    const ret = (plan.decl as FunctionDecl).ret;
    if (ret.kind === 'ref') this.load({ at: 'stack', offset: 0, type: ret.to });
  }

  private emitUnary(e: Extract<Expr, { kind: 'unary' }>): void {
    if (this.plans.has(e)) {
      this.emitOperator(e);
      return;
    }
    const type = this.typeOf(e);
    switch (e.op) {
      case '&': {
        const inner = this.typeOf(e.arg);
        if (inner.kind === 'ptr' && inner.to.kind === 'fn' && !this.isPlace(e.arg)) this.emit(e.arg);
        else if (!this.isPlace(e.arg)) this.fail('Bu ifadenin adresi alınamaz.', e.at);
        else this.address(this.place(e.arg));
        return;
      }
      case '*':
        this.load(this.place(e));
        return;
      case '!': {
        const jumps = this.branch(e.arg, true);
        this.push(1);
        const end = this.jump('JMP');
        this.land(...jumps);
        this.push(0);
        this.land(end);
        return;
      }
      default:
        this.emitAs(e.arg, type);
        if (e.op === '+') return;
        if (e.op === '-') this.op('NEG');
        else if (type.kind === 'int' && type.size === 8) this.op('WIDE', WIDE['~'] as number, type.signed ? 1 : 0);
        else if (type.kind === 'int') this.op('NOT');
        else this.fail('~ yalnızca tam sayılarda kullanılır.', e.at);
        this.wrap(type);
    }
  }

  private emitIncrement(e: Extract<Expr, { kind: 'inc' }>, want: boolean): void {
    this.typeOf(e);
    if (this.plans.has(e)) {
      this.emitOperator(e);
      if (!want) this.op('POP');
      return;
    }
    const type = this.typeOf(e.arg);
    if (!isNumeric(type) && type.kind !== 'ptr') this.fail(`${typeName(type)} türünde ${e.op} kullanılamaz.`, e.at);
    const delta = (e.op === '++' ? 1 : -1) * (type.kind === 'ptr' ? slotsOf(type.to) : 1);
    const mode = !want ? 0 : e.prefix ? 1 : 2;
    const place = this.place(e.arg);
    if (place.at === 'local') this.op('INCL', place.offset, delta, this.wrapOp(type), mode);
    else if (place.at === 'global') this.op('INCG', place.offset, delta, this.wrapOp(type), mode);
    else if (place.at === 'stack') this.op('INCA', delta, this.wrapOp(type), mode);
    else this.fail('Yazmaçta ++ kullanılamaz.', e.at);
  }

  /** İki işleneni üretilmiş sayısal işlem; sonuç `type` türündedir. */
  private arithmetic(op: string, type: Type, at: SourcePosition): void {
    const wide = type.kind === 'int' && type.size === 8;
    const signed = type.kind === 'int' && type.signed;
    switch (op) {
      case '+':
        this.op('ADD');
        break;
      case '-':
        this.op('SUB');
        break;
      case '*':
        if (type.kind === 'int' && type.size === 4) {
          this.op(signed ? 'MUL32' : 'MUL32U');
          return;
        }
        this.op('MUL');
        break;
      case '/':
        this.mark(at);
        this.op(type.kind === 'float' ? 'DIVF' : 'DIVI');
        break;
      case '%':
        if (type.kind === 'float') this.fail('% yalnızca tam sayılarda kullanılır; kesirli sayılarda fmod() kullanın.', at);
        this.mark(at);
        this.op('MODI');
        return;
      default: {
        if (type.kind === 'float') this.fail(`"${op}" yalnızca tam sayılarda kullanılır.`, at);
        if (wide) {
          this.op('WIDE', WIDE[op] as number, signed ? 1 : 0);
          return;
        }
        const names: Readonly<Record<string, Opcode>> = { '&': 'AND', '|': 'OR', '^': 'XOR', '<<': 'SHL', '>>': signed ? 'SHR' : 'USHR' };
        this.op(names[op] as Opcode);
        if (op === '>>') return;
        if (signed && op !== '<<') return;
      }
    }
    this.wrap(type);
  }

  private emitBinary(e: Extract<Expr, { kind: 'bin' }>): void {
    const type = this.typeOf(e);
    if (this.plans.has(e)) {
      this.emitOperator(e);
      return;
    }
    if (e.op === '&&' || e.op === '||') {
      const jumps = this.branch(e, false);
      this.push(1);
      const end = this.jump('JMP');
      this.land(...jumps);
      this.push(0);
      this.land(end);
      return;
    }
    const left = decay(this.typeOf(e.left));
    const right = decay(this.typeOf(e.right));
    if (left.kind === 'string' || right.kind === 'string') {
      this.emitAs(e.left, STRING);
      this.emitAs(e.right, STRING);
      this.op(COMPARISONS[e.op] ?? 'ADD');
      return;
    }
    if (COMPARISONS[e.op] !== undefined) {
      if (left.kind === 'struct' || right.kind === 'struct') this.fail(`${typeName(left)} ile ${typeName(right)} "${e.op}" ile karşılaştırılamaz.`, e.at);
      if (left.kind === 'ptr' || right.kind === 'ptr') {
        if (left.kind !== right.kind && !this.isNull(e.left) && !this.isNull(e.right)) this.fail(`${typeName(left)} ile ${typeName(right)} karşılaştırılamaz.`, e.at);
        this.emit(e.left);
        this.emit(e.right);
      } else {
        const common = this.common(left, right);
        this.emitAs(e.left, common);
        this.emitAs(e.right, common);
      }
      this.op(COMPARISONS[e.op] as Opcode);
      return;
    }
    if (left.kind === 'ptr' && right.kind === 'ptr') {
      this.emit(e.left);
      this.emit(e.right);
      this.op('SUB');
      this.push(slotsOf(left.to));
      this.op('DIVI');
      return;
    }
    if (left.kind === 'ptr' || right.kind === 'ptr') {
      const [base, offset] = left.kind === 'ptr' ? [e.left, e.right] : [e.right, e.left];
      this.emit(base);
      this.emitAs(offset, int(4, true));
      if (e.op === '-') this.op('NEG');
      this.op('IDX', slotsOf((type as Extract<Type, { kind: 'ptr' }>).to));
      return;
    }
    this.emitAs(e.left, type);
    this.emitAs(e.right, e.op === '<<' || e.op === '>>' ? int(4, true) : type);
    this.arithmetic(e.op, type, e.at);
  }

  private emitAssignment(e: Extract<Expr, { kind: 'assign' }>, want: boolean): void {
    const type = this.typeOf(e.left);
    if (type.kind === 'struct') {
      const plan = this.operatorPlan(e, `operator${e.op}`, e.left, [e.right]);
      if (plan !== null) {
        this.emitPlan(plan, e.at);
        if (!want) this.op('POP');
        else if ((plan.decl as FunctionDecl).ret.kind !== 'ref' && (plan.decl as FunctionDecl).ret.kind !== 'struct') this.fail('Bu atamanın sonucu kullanılamaz.', e.at);
        return;
      }
      if (e.op !== '=') this.fail(`${typeName(type)} türünde "${e.op}" kullanılamaz.`, e.at);
      this.emitAs(e.right, type);
      this.address(this.place(e.left));
      if (want) this.fail('Yapı ataması başka bir ifadenin içinde kullanılamaz.', e.at);
      this.op('COPY', slotsOf(type));
      return;
    }
    if (type.kind === 'arr') this.fail('Diziye = ile değer atanamaz; elemanları tek tek ya da memcpy()/strcpy() ile kopyalayın.', e.at);
    if (e.left.kind === 'name') {
      const found = this.lookup(e.left.name, e.left.scope, e.left.at);
      if (found?.kind === 'constant' || (found?.kind === 'variable' && found.variable.constant !== undefined)) this.fail(`"${e.left.name}" sabittir (const), değiştirilemez.`, e.at);
    }
    if (e.left.kind === 'index' && this.typeOf(e.left.object).kind === 'string' && e.op === '=') {
      this.emitAddress(e.left.object, STRING);
      this.emitAs(e.left.index, int(4, true));
      this.emitAs(e.right, CHAR);
      this.native('String::setCharAt', [STRING, int(4, true), CHAR], e.at);
      if (!want) this.op('POP');
      return;
    }
    if (e.op === '=') {
      const place = this.place(e.left);
      this.emitAs(e.right, type);
      this.store(place, want);
      return;
    }
    const op = e.op.slice(0, -1);
    const place = this.place(e.left);
    if (place.at === 'stack') this.op('DUP');
    this.load(place);
    if (type.kind === 'string') {
      if (op !== '+') this.fail(`String türünde "${e.op}" kullanılamaz.`, e.at);
      this.emitAs(e.right, STRING);
      this.op('ADD');
    } else if (type.kind === 'ptr') {
      if (op !== '+' && op !== '-') this.fail(`İşaretçide "${e.op}" kullanılamaz.`, e.at);
      this.emitAs(e.right, int(4, true));
      if (op === '-') this.op('NEG');
      this.op('IDX', slotsOf(type.to));
    } else {
      const shift = op === '<<' || op === '>>';
      const right = this.typeOf(e.right);
      if (!isNumeric(right) && right.kind !== 'any' && right.kind !== 'struct') this.fail(`${typeName(type)} ${e.op} ${typeName(right)} yapılamaz.`, e.at);
      const common = shift ? this.promote(type) : this.common(type, right.kind === 'struct' ? type : right);
      this.convert(type, common, e.at, false);
      this.emitAs(e.right, shift ? int(4, true) : common);
      this.arithmetic(op, common, e.at);
      this.convert(common, type, e.at, true);
    }
    this.store(place, want);
  }

  /** Koşul `when` değerini aldığında atlayan sıçramalar üretir; hedefleri sonra bağlanır. */
  private branch(e: Expr, when: boolean): number[] {
    const constant = e.kind === 'list' ? undefined : isNumeric(this.typeOf(e)) ? this.constantOf(e) : undefined;
    if (constant !== undefined) return (constant !== 0) === when ? [this.jump('JMP')] : [];
    if (!this.plans.has(e)) {
      if (e.kind === 'unary' && e.op === '!' && this.typeOf(e.arg).kind !== 'struct') return this.branch(e.arg, !when);
      if (e.kind === 'bin' && (e.op === '&&' || e.op === '||')) {
        // && yanlışta, || doğruda kısa devre yapar.
        if ((e.op === '||') === when) return [...this.branch(e.left, when), ...this.branch(e.right, when)];
        const skip = this.branch(e.left, !when);
        const jumps = this.branch(e.right, when);
        this.land(...skip);
        return jumps;
      }
    }
    const type = this.typeOf(e);
    if (type.kind === 'string') this.fail('String doğrudan koşul olamaz; s.length() > 0 kullanın.', e.at);
    if (type.kind === 'struct') this.emitAs(e, BOOL);
    else if (type.kind === 'void') this.fail('Değer döndürmeyen işlev koşul olamaz.', e.at);
    else this.emit(e);
    return [this.jump(when ? 'JNZ' : 'JZ')];
  }

  private emitConstruct(e: Extract<Expr, { kind: 'construct' }>, type: Type): void {
    const [first, second] = e.args;
    if (type.kind === 'struct') {
      this.emitTemporary(type, null, e.args, e.at);
      return;
    }
    if (type.kind === 'string') {
      if (first === undefined) this.push('');
      else if (second === undefined) {
        this.emitAs(first, STRING, true);
      } else {
        // String(değer, taban) ve String(kesirli, basamak)
        this.emit(first);
        this.emitAs(second, int(4, true));
        this.native('String', [this.typeOf(first), int(4, true)], e.at);
      }
      return;
    }
    if (e.args.length > 1) this.fail(`${typeName(type)}(…) tek bir değer alır.`, e.at);
    if (first === undefined) this.push(0);
    else this.emitAs(first, type, true);
  }

  /** Geçici nesne kurar ve adresini yığında bırakır. */
  private emitTemporary(type: Extract<Type, { kind: 'struct' }>, init: Expr | null, args: readonly Expr[] | null, at: SourcePosition): void {
    this.layout(type.def, at);
    const target: Target = { base: 'local', offset: this.allocate(slotsOf(type)), slot: 0 };
    this.initialise(target, type, init, args, at);
    this.emitTarget(target);
  }

  private emitNew(e: Extract<Expr, { kind: 'new' }>, type: Type): void {
    const element = (type as Extract<Type, { kind: 'ptr' }>).to;
    const slot = this.allocate(1);
    if (e.count === null) this.push(1);
    else this.emitAs(e.count, int(4, true));
    this.mark(e.at);
    this.op('ALLOC', slotsOf(element));
    this.op('STL', slot);
    const target: Target = { base: 'pointer', offset: 0, slot };
    if (e.count === null) this.initialise(target, element, null, e.args.length > 0 ? e.args : null, e.at);
    else {
      if (element.kind === 'struct' && this.needsCode(element)) this.fail('new T[n] yalnızca kurucusu olmayan türlerde desteklenir.', e.at);
      if (element.kind === 'string') this.fail('new String[n] desteklenmiyor; sabit boyutlu dizi kullanın.', e.at);
    }
    this.op('LDL', slot);
  }

  /* ------------------------------ Çağrılar ------------------------------ */

  private native(name: string, types: readonly Type[], at: SourcePosition): void {
    if (!this.options.natives.has(name)) this.fail(`"${name}" yorumlayıcıda yok.`, at);
    let index = this.nativeNames.indexOf(name);
    if (index < 0) index = this.nativeNames.push(name) - 1;
    this.sites.push({ types, at });
    this.mark(at);
    this.op('NAT', index, types.length, this.sites.length - 1);
  }

  private emitCall(e: Extract<Expr, { kind: 'call' }>): void {
    const plan = this.plan(e);
    if (plan.decl !== null) {
      this.emitPlan(plan, e.at);
      return;
    }
    const callee = this.typeOf(e.callee);
    const type = (callee.kind === 'ptr' ? callee.to : callee) as Extract<Type, { kind: 'fn' }>;
    if (type.ret.kind === 'struct') this.fail('Yapı döndüren işlev işaretçileri desteklenmiyor.', e.at);
    this.emit(e.callee);
    e.args.forEach((arg, i) => this.emitArgument(arg, type.params[i] as Type));
    this.mark(e.at);
    this.op('CALLP', e.args.length);
  }

  private emitSelf(self: Self, decl: FunctionDecl): void {
    if (self.kind === 'none') return;
    if (self.kind === 'this') {
      this.op('LDL', this.context.thisSlot);
      return;
    }
    if (self.arrow) this.emit(self.object);
    else this.emitAddress(self.object, this.typeOf(self.object));
    void decl;
  }

  /** İşlevi çağırır; sonuç (void ise 0) yığında kalır. */
  private emitPlan(plan: Plan, at: SourcePosition): void {
    const decl = plan.decl as FunctionDecl;
    const types: Type[] = [];
    const returned = plain(decl.ret);
    if (decl.ret.kind === 'struct') {
      this.resolve(returned, at);
      this.op('LAL', this.allocate(slotsOf(returned)));
      types.push(returned);
    }
    this.emitSelf(plan.self, decl);
    if (plan.self.kind === 'object') types.push(this.typeOf(plan.self.object));
    else if (plan.self.kind === 'this') types.push(pointer({ kind: 'struct', def: this.context.self as StructDef }));
    decl.params.forEach((param, i) => {
      const emit = (arg: Expr): void => {
        this.emitArgument(arg, param.type);
        types.push(arg.kind === 'list' ? plain(param.type) : param.type.kind === 'any' || (param.type.kind === 'ref' && param.type.to.kind === 'any') || param.type.kind === 'ptr' ? this.typeOf(arg) : param.type);
      };
      const given = plan.args[i];
      if (given !== undefined) emit(given);
      else this.whereDeclared(decl, () => emit(param.init as Expr));
    });
    for (const arg of plan.args.slice(decl.params.length)) {
      const type = this.typeOf(arg);
      if (type.kind === 'struct') this.fail('Yapı bu işleve değer olarak verilemez.', arg.at);
      this.emit(arg);
      types.push(type);
    }
    if (plan.dispatch >= 0) {
      this.mark(at);
      this.op('CALLV', plan.dispatch, types.length, decl.ret.kind === 'struct' ? 1 : 0);
      return;
    }
    if (decl.body === null) {
      const name = this.nativeName(decl);
      if (!this.options.natives.has(name)) this.fail(`"${this.signature(decl)}" bildirilmiş ama gövdesi yazılmamış.`, at);
      this.native(name, types, at);
      return;
    }
    this.mark(at);
    this.op('CALL', this.functionIndex(decl));
  }

  /** Varsayılan değerler işlevin yazıldığı yere aittir: sınıfının adlarını görür, çağıranın yerel adlarını görmez. */
  private whereDeclared(decl: FunctionDecl, work: () => void): void {
    const { context } = this;
    const { scopes, home } = context;
    context.scopes = [new Map()];
    context.home = decl.owner === null ? null : { def: decl.owner, object: false };
    work();
    context.scopes = scopes;
    context.home = home;
  }

  private emitArgument(arg: Expr, type: Type): void {
    if (type.kind === 'ref') {
      if (type.to.kind === 'any') {
        this.emitAddress(arg, this.typeOf(arg));
        return;
      }
      if (type.to.kind === 'struct') {
        if (arg.kind === 'list' || this.typeOf(arg).kind !== 'struct') this.emitAs(arg, type.to);
        else this.emitAddress(arg, type.to);
        return;
      }
      if (!type.constant) {
        if (!this.isPlace(arg)) this.fail(`Bu değer ${typeName(type)} olarak verilemez; bir değişken kullanın.`, arg.at);
        this.address(this.place(arg));
        return;
      }
      this.emitAs(arg, type.to);
      return;
    }
    if (type.kind === 'struct') {
      this.emitAs(arg, type);
      if (arg.kind === 'call' || arg.kind === 'construct' || arg.kind === 'list') return;
      const copy = this.allocate(slotsOf(type));
      this.op('LAL', copy);
      this.op('COPY', slotsOf(type));
      this.op('LAL', copy);
      return;
    }
    if (type.kind === 'any') {
      if (arg.kind === 'list') this.fail('{…} burada kullanılamaz.', arg.at);
      if (this.typeOf(arg).kind === 'void') this.fail('Değer döndürmeyen bir işlevin sonucu kullanılıyor.', arg.at);
      this.emit(arg);
      return;
    }
    this.emitAs(arg, type);
  }

  /* ------------------------------ İlk değer verme ------------------------------ */

  private emitTarget(target: Target): void {
    if (target.base === 'local') this.op('LAL', target.offset);
    else if (target.base === 'global') this.op('INT', target.offset);
    else {
      this.op('LDL', target.slot);
      if (target.offset !== 0) this.op('ADDI', target.offset);
    }
  }

  private storeTarget(target: Target): void {
    if (target.base === 'local') this.op('STL', target.offset);
    else if (target.base === 'global') this.op('STG', target.offset);
    else {
      this.emitTarget(target);
      this.op('SWAP');
      this.op('ST', 0);
    }
  }

  private stamp(target: Target, values: unknown[]): void {
    this.emitTarget(target);
    if (values.every((value) => value === 0)) {
      this.op('ZERO', values.length);
      return;
    }
    this.op('BLIT', this.images.push(values) - 1);
  }

  /** Yere, türün ilk değerini verir. `fresh`: varsayılan değerler zaten yerinde (genel değişken). */
  private initialise(target: Target, type: Type, init: Expr | null, args: readonly Expr[] | null, at: SourcePosition, fresh = false): void {
    if (type.kind === 'ref') {
      const value = args?.[0] ?? init;
      if (value === null || value === undefined) this.fail('Referans (&) tanımlanırken bağlanmalı.', at);
      if (type.constant && !this.isPlace(value) && type.to.kind !== 'struct') {
        const slot = this.allocate(1);
        this.emitAs(value, type.to);
        this.op('STL', slot);
        this.op('LAL', slot);
      } else this.emitAddress(value, type.to);
      this.storeTarget(target);
      return;
    }
    if (isScalar(type)) {
      if (args !== null && args.length > 1) this.fail(`${typeName(type)} tek bir değer alır.`, at);
      const value = args?.[0] ?? init;
      if (value === null || value === undefined) {
        if (fresh) return;
        this.push(type.kind === 'string' ? '' : 0);
      } else this.emitAs(value, type);
      this.storeTarget(target);
      return;
    }
    // Aynı türden bir değerle kurma: T a = T(…); T a = b;
    if (type.kind === 'struct' && init !== null && init.kind !== 'list') {
      if (init.kind === 'construct' && this.typeOf(init).kind === 'struct' && (this.typeOf(init) as { def: StructDef }).def === type.def) {
        this.initialise(target, type, null, init.args, at, fresh);
        return;
      }
      const from = this.typeOf(init);
      if (from.kind !== 'struct' || !derivesFrom(from.def, type.def)) {
        this.initialise(target, type, null, [init], at, fresh);
        return;
      }
      this.emit(init);
      this.emitTarget(target);
      this.op('COPY', slotsOf(type));
      return;
    }
    const values: unknown[] = [];
    const known = this.fillImage(type, init, args, values);
    if (!fresh) this.stamp(target, values);
    if (known) return;
    if (type.kind === 'arr') {
      const size = slotsOf(type.of);
      const items = init?.kind === 'list' ? init.items : [];
      if (init !== null && init.kind !== 'list') this.fail('Dizinin ilk değeri { … } biçiminde olmalı.', at);
      for (let i = 0; i < type.count; i++) {
        const value = items[i]?.value ?? null;
        if (value === null && !this.needsCode(type.of)) break;
        if (value !== null && this.fillImage(type.of, value, null, [])) continue;
        this.initialise({ ...target, offset: target.offset + i * size }, type.of, value, null, value?.at ?? at, true);
      }
      return;
    }
    this.construct(target, type as Extract<Type, { kind: 'struct' }>, init, args, at);
  }

  private construct(target: Target, type: Extract<Type, { kind: 'struct' }>, init: Expr | null, args: readonly Expr[] | null, at: SourcePosition): void {
    const { def } = type;
    const values = args ?? (init?.kind === 'list' ? init.items.map((item) => item.value) : []);
    const own = def.constructors.filter((decl) => !this.implicit.has(decl));
    const [only] = values;
    if (values.length === 1 && only !== undefined && only.kind !== 'list' && args !== null) {
      const from = this.typeOf(only);
      if (from.kind === 'struct' && derivesFrom(from.def, def) && !own.some((decl) => this.callable(decl, values))) {
        this.emit(only);
        this.emitTarget(target);
        this.op('COPY', slotsOf(type));
        return;
      }
    }
    if (own.length > 0 || (def.constructors.length > 0 && values.length === 0)) {
      const decl = this.choose(def.constructors, values, def.name, at);
      this.callConstructor(decl, () => this.emitTarget(target), values, at);
      return;
    }
    // Kurucusu olmayan yapı: üyelere sırayla değer.
    const [implicit] = def.constructors;
    if (implicit !== undefined) this.callConstructor(implicit, () => this.emitTarget(target), [], at);
    const all: Field[] = [];
    for (let owner: StructDef | null = def; owner !== null; owner = owner.base) all.unshift(...owner.fields);
    const items = init?.kind === 'list' ? init.items : values.map((value) => ({ field: null, value }));
    if (items.length > all.length) this.fail(`"${def.name}" için fazla değer verilmiş.`, at);
    items.forEach((item, i) => {
      const field = (item.field === null ? all[i] : all.find((candidate) => candidate.name === item.field)) as Field;
      this.initialise({ ...target, offset: target.offset + field.offset }, field.type, item.value, null, item.value.at, true);
    });
  }

  private callConstructor(decl: FunctionDecl, self: () => void, args: readonly Expr[], at: SourcePosition): void {
    const owner = decl.owner as StructDef;
    self();
    const types: Type[] = [{ kind: 'struct', def: owner }];
    decl.params.forEach((param, i) => {
      const emit = (arg: Expr): void => {
        this.emitArgument(arg, param.type);
        types.push(param.type.kind === 'any' || param.type.kind === 'ptr' ? this.typeOf(arg) : param.type);
      };
      const given = args[i];
      if (given !== undefined) emit(given);
      else this.whereDeclared(decl, () => emit(param.init as Expr));
    });
    if (decl.body === null) this.native(this.nativeName(decl), types, at);
    else {
      this.mark(at);
      this.op('CALL', this.functionIndex(decl));
    }
    this.op('POP');
  }

  private globalVariable(variable: VariableDecl): void {
    const key = this.key(variable);
    if (variable.isExtern || this.globals.has(key)) return;
    const type = this.variableType(variable);
    const values: unknown[] = [];
    const known = this.fillImage(type, variable.init, variable.args, values);
    const address = this.image.length;
    for (const value of values) this.image.push(value);
    if (variable.at.file === '') this.globalBytes += sizeOf(type, this.arch);
    const constant = variable.isConst && known && isNumeric(type) ? (values[0] as number) : undefined;
    this.globals.set(key, { at: 'global', offset: address, type, ...(constant === undefined ? {} : { constant }) });
    if (variable.owner === null && variable.at.file === '') {
      this.variables.push({ name: variable.name, type, at: 'global', offset: address, from: 0, to: Number.POSITIVE_INFINITY, ...(constant === undefined ? {} : { constant }) });
    }
    if (known) return;
    // Genel değişkenlerin kurucuları setup() öncesinde, tanım sırasıyla çalışır.
    const { context } = this;
    if (context.fn.name !== '__init') this.fail(`"${variable.name}" burada henüz hazır değil; tanımını yukarı taşıyın.`, variable.at);
    this.mark(variable.at);
    this.initialise({ base: 'global', offset: address, slot: 0 }, type, variable.init, variable.args, variable.at, true);
  }

  private variableType(variable: VariableDecl): Type {
    const { type, init, at } = variable;
    if (type.kind === 'auto' || (type.kind === 'ref' && type.to.kind === 'auto')) {
      if (init === null) this.fail('auto için bir ilk değer gerekir.', at);
      const from = this.typeOf(init);
      return type.kind === 'auto' ? decay(from) : { kind: 'ref', to: from, constant: type.constant };
    }
    const resolved = this.resolve(type, at, init);
    if (resolved.kind === 'void') this.fail('Değişken void türünde olamaz.', at);
    return resolved;
  }

  /* ------------------------------ İşlevler ve deyimler ------------------------------ */

  private bindParameters(fn: FunctionDecl): void {
    const scope = this.context.scopes[0] as Map<string, Variable>;
    for (const param of fn.params) {
      let type = this.resolve(param.type, fn.at);
      const offset = this.allocate(1);
      if (type.kind === 'struct') type = { kind: 'ref', to: type, constant: false };
      else if (type.kind === 'ref' && type.constant && type.to.kind !== 'struct') type = type.to;
      if (param.name === '') continue;
      scope.set(param.name, { at: 'local', offset, type });
      this.watch(scope, param.name, { at: 'local', offset, type }, fn.at);
    }
  }

  private functionBody(fn: FunctionDecl): void {
    const compiled = this.functions[fn.index] as CompiledFunction;
    const self = fn.owner !== null && !fn.isStatic ? fn.owner : null;
    if (fn.ret.kind === 'struct') this.layout(fn.ret.def, fn.at);
    if (self !== null) this.layout(self, fn.at);
    this.context = this.newContext(fn, self, fn.ret.kind === 'struct');
    this.bindParameters(fn);
    compiled.entry = this.code.length;
    this.lines.push({ pc: this.code.length, at: fn.at });
    if (fn.role === 'constructor') this.constructorPrologue(fn, self as StructDef);
    const body = fn.body as Extract<Stmt, { kind: 'block' }>;
    for (const statement of body.body) this.attempt(() => this.statement(statement));
    if (fn.ret.kind !== 'void') {
      // Değer döndürmeden biten işlev: C++'ta tanımsız davranış; burada 0 döner.
      if (fn.ret.kind === 'struct') this.op('LDL', this.context.returnSlot);
      else this.push(fn.ret.kind === 'string' ? '' : 0);
      this.op('RETV');
    } else this.op('RET');
    compiled.frame = this.context.frame;
    this.unwatch(this.context.scopes[0] as Map<string, Variable>);
  }

  /** Kullanıcının yerel değişkenini hata ayıklayıcıya bildirir. */
  private watch(scope: Map<string, Variable>, name: string, variable: Variable, at: SourcePosition): void {
    if (at.file !== '') return;
    const entry: DebugVariable = {
      name, type: variable.type, at: variable.at, offset: variable.offset, from: this.code.length, to: Number.POSITIVE_INFINITY,
      ...(variable.constant === undefined ? {} : { constant: variable.constant }), ...(variable.at === 'global' ? { kept: true } : {}),
    };
    this.variables.push(entry);
    const open = this.visible.get(scope);
    if (open === undefined) this.visible.set(scope, [entry]);
    else open.push(entry);
  }

  private unwatch(scope: Map<string, Variable>): void {
    for (const entry of this.visible.get(scope) ?? []) entry.to = this.code.length;
  }

  private constructorPrologue(fn: FunctionDecl, def: StructDef): void {
    const slot = this.context.thisSlot;
    const own = fn.inits.find((init) => init.name === def.name);
    if (own !== undefined) {
      this.callConstructor(this.choose(def.constructors, own.args, def.name, own.at), () => this.op('LDL', slot), own.args, own.at);
      return;
    }
    const { base } = def;
    if (base !== null && base.constructors.length > 0) {
      const init = fn.inits.find((candidate) => candidate.name === base.name);
      this.callConstructor(this.choose(base.constructors, init?.args ?? [], base.name, init?.at ?? fn.at), () => this.op('LDL', slot), init?.args ?? [], init?.at ?? fn.at);
    }
    for (const init of fn.inits) {
      if (init.name !== base?.name && !def.fields.some((field) => field.name === init.name)) this.fail(`"${def.name}" içinde "${init.name}" üyesi yok.`, init.at);
    }
    for (const field of def.fields) {
      const init = fn.inits.find((candidate) => candidate.name === field.name);
      const target: Target = { base: 'pointer', offset: field.offset, slot };
      if (init !== undefined) this.initialise(target, field.type, null, init.args, init.at, init.args.length === 0);
      else if (field.init !== null && !this.fillImage(field.type, field.init, null, [])) this.initialise(target, field.type, field.init, null, fn.at, true);
      else if (field.init === null && this.needsCode(field.type)) this.initialise(target, field.type, null, null, fn.at, true);
    }
  }

  private scoped(work: () => void): void {
    const { context } = this;
    const { next } = context;
    context.scopes.push(new Map());
    work();
    this.unwatch(context.scopes.pop() as Map<string, Variable>);
    context.next = next;
  }

  private localVariable(variable: VariableDecl): void {
    const { context } = this;
    const scope = context.scopes[context.scopes.length - 1] as Map<string, Variable>;
    if (scope.has(variable.name)) this.fail(`"${variable.name}" bu blokta zaten tanımlı.`, variable.at);
    const type = this.variableType(variable);
    if (variable.isStatic) {
      const values: unknown[] = [];
      const known = this.fillImage(type, variable.init, variable.args, values);
      const address = this.image.length;
      for (const value of values) this.image.push(value);
      this.globalBytes += sizeOf(type, this.arch);
      scope.set(variable.name, { at: 'global', offset: address, type });
      this.watch(scope, variable.name, { at: 'global', offset: address, type }, variable.at);
      if (known) return;
      const guard = this.image.length;
      this.image.push(0);
      this.op('LDG', guard);
      const skip = this.jump('JNZ');
      this.push(1);
      this.op('STG', guard);
      this.initialise({ base: 'global', offset: address, slot: 0 }, type, variable.init, variable.args, variable.at, true);
      this.land(skip);
      return;
    }
    const constant = variable.isConst && variable.init !== null && isNumeric(type) ? this.constantValue(variable.init, type) : undefined;
    const offset = this.allocate(slotsOf(type));
    this.initialise({ base: 'local', offset, slot: 0 }, type, variable.init, variable.args, variable.at);
    const made: Variable = { at: 'local', offset, type, ...(typeof constant === 'number' ? { constant } : {}) };
    scope.set(variable.name, made);
    this.watch(scope, variable.name, made, variable.at);
  }

  private statement(s: Stmt): void {
    const { context } = this;
    if (s.kind !== 'block' && s.kind !== 'empty' && s.kind !== 'case') this.mark(s.at);
    switch (s.kind) {
      case 'empty':
      case 'case': return;
      case 'block':
        this.scoped(() => {
          for (const inner of s.body) this.attempt(() => this.statement(inner));
        });
        return;
      case 'decl':
        for (const variable of s.variables) this.localVariable(variable);
        return;
      case 'expr': {
        const { next } = context;
        this.discard(s.value);
        context.next = next;
        return;
      }
      case 'if': {
        const other = this.branch(s.test, false);
        this.scoped(() => this.statement(s.yes));
        if (s.no === null) {
          this.land(...other);
          return;
        }
        const end = this.jump('JMP');
        this.land(...other);
        this.scoped(() => this.statement(s.no as Stmt));
        this.land(end);
        return;
      }
      case 'while': {
        const start = this.code.length;
        const out = this.branch(s.test, false);
        const loop = this.loop(() => this.statement(s.body));
        for (const place of loop.continues ?? []) this.code[place] = start;
        this.op('JMP', start);
        this.land(...out, ...loop.breaks);
        return;
      }
      case 'do': {
        const start = this.code.length;
        const loop = this.loop(() => this.statement(s.body));
        this.land(...(loop.continues ?? []));
        this.mark(s.test.at);
        for (const place of this.branch(s.test, true)) this.code[place] = start;
        this.land(...loop.breaks);
        return;
      }
      case 'for':
        this.scoped(() => {
          if (s.init !== null) this.statement(s.init);
          const start = this.code.length;
          const out = s.test === null ? [] : this.branch(s.test, false);
          const loop = this.loop(() => this.statement(s.body));
          this.land(...(loop.continues ?? []));
          if (s.step !== null) {
            this.mark(s.step.at);
            this.discard(s.step);
          }
          this.op('JMP', start);
          this.land(...out, ...loop.breaks);
        });
        return;
      case 'each':
        this.rangeLoop(s);
        return;
      case 'switch':
        this.switchStatement(s);
        return;
      case 'break':
      case 'continue': {
        for (let i = context.loops.length - 1; i >= 0; i--) {
          const loop = context.loops[i] as Loop;
          const list = s.kind === 'break' ? loop.breaks : loop.continues;
          if (list === null) continue;
          list.push(this.jump('JMP'));
          return;
        }
        return this.fail(`${s.kind} yalnızca döngü${s.kind === 'break' ? ' ya da switch' : ''} içinde kullanılır.`, s.at);
      }
      case 'return':
        this.returnStatement(s);
    }
  }

  private loop(body: () => void, isSwitch = false): Loop {
    const loop: Loop = { breaks: [], continues: isSwitch ? null : [] };
    this.context.loops.push(loop);
    this.scoped(body);
    this.context.loops.pop();
    return loop;
  }

  private returnStatement(s: Extract<Stmt, { kind: 'return' }>): void {
    const { fn, returnSlot } = this.context;
    if (s.value === null) {
      if (fn.ret.kind !== 'void') this.fail(`İşlev ${typeName(fn.ret)} döndürmeli.`, s.at);
      this.op('RET');
      return;
    }
    if (fn.ret.kind === 'void') {
      if (s.value.kind !== 'list' && this.typeOf(s.value).kind !== 'void') this.fail(`"${fn.name}" void bir işlevdir, değer döndüremez.`, s.at);
      this.discard(s.value);
      this.op('RET');
      return;
    }
    if (fn.ret.kind === 'struct') {
      this.emitAs(s.value, fn.ret);
      this.op('LDL', returnSlot);
      this.op('COPY', slotsOf(fn.ret));
      this.op('LDL', returnSlot);
    } else if (fn.ret.kind === 'ref') this.address(this.place(s.value));
    else this.emitAs(s.value, fn.ret);
    this.op('RETV');
  }

  private rangeLoop(s: Extract<Stmt, { kind: 'each' }>): void {
    this.scoped(() => {
      const type = s.range.kind === 'list' ? null : this.typeOf(s.range);
      if (type?.kind !== 'arr') this.fail('for (x : dizi) yalnızca dizilerde kullanılır.', s.at);
      const pointerSlot = this.allocate(1);
      const endSlot = this.allocate(1);
      this.address(this.place(s.range));
      this.op('DUP');
      this.op('STL', pointerSlot);
      this.op('ADDI', slotsOf(type));
      this.op('STL', endSlot);
      const start = this.code.length;
      this.op('LDL', pointerSlot);
      this.op('LDL', endSlot);
      this.op('LT');
      const out = this.jump('JZ');
      const declared = s.variable.type;
      const byReference = declared.kind === 'ref';
      const named = byReference ? declared.to : declared;
      const element = named.kind === 'auto' ? type.of : named;
      const scope = this.context.scopes[this.context.scopes.length - 1] as Map<string, Variable>;
      if (byReference || type.of.kind === 'struct') {
        const made: Variable = { at: 'local', offset: pointerSlot, type: { kind: 'ref', to: type.of, constant: false } };
        scope.set(s.variable.name, made);
        this.watch(scope, s.variable.name, made, s.at);
      } else {
        const offset = this.allocate(1);
        this.op('LDL', pointerSlot);
        this.op('LD');
        this.convert(type.of, decay(element), s.at, false);
        this.op('STL', offset);
        const made: Variable = { at: 'local', offset, type: decay(element) };
        scope.set(s.variable.name, made);
        this.watch(scope, s.variable.name, made, s.at);
      }
      const loop = this.loop(() => this.statement(s.body));
      this.land(...(loop.continues ?? []));
      this.op('INCL', pointerSlot, slotsOf(type.of), 0, 0);
      this.op('JMP', start);
      this.land(out, ...loop.breaks);
    });
  }

  private switchStatement(s: Extract<Stmt, { kind: 'switch' }>): void {
    const type = this.typeOf(s.value);
    if (!isInteger(type)) this.fail(`switch yalnızca tam sayı ve karakterlerle çalışır (${typeName(type)} verilmiş).`, s.at);
    const table: SwitchTable = { cases: new Map(), other: -1 };
    this.emit(s.value);
    this.op('SWITCH', this.switches.push(table) - 1);
    const loop = this.loop(() => {
      for (const inner of s.body) {
        if (inner.kind !== 'case') {
          this.attempt(() => this.statement(inner));
          continue;
        }
        if (inner.value === null) {
          table.other = this.code.length;
          continue;
        }
        const first = this.constantOf(inner.value);
        const last = inner.last === null ? first : this.constantOf(inner.last);
        if (first === undefined || last === undefined) this.fail('case değeri sabit olmalı.', inner.at);
        if (last - first > 65536) this.fail('case aralığı çok geniş.', inner.at);
        for (let value = first; value <= last; value++) {
          if (table.cases.has(value)) this.fail(`case ${value} iki kez yazılmış.`, inner.at);
          table.cases.set(value, this.code.length);
        }
      }
    }, true);
    if (table.other < 0) table.other = this.code.length;
    this.land(...loop.breaks);
  }
}

export { ANY };
