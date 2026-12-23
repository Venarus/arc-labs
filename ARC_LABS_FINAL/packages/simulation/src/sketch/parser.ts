/**
 * Sözcüklerden sözdizimi ağacı kurar. C++'ın Arduino programlarında kullanılan bölümü desteklenir;
 * desteklenmeyen yapılar (şablon, goto, yakalamalı lambda…) satır numarasıyla açıkça bildirilir.
 */

import type { EnumConstant, Expr, FunctionDecl, ListItem, Parameter, Program, Stmt, VariableDecl } from './ast.ts';
import { SketchError } from './lexer.ts';
import type { SourcePosition, Token } from './lexer.ts';
import { ANY, AUTO, BOOL, CHAR, FLOAT, HANDLE, STRING, VOID, array, int, newStruct, pointer } from './types.ts';
import type { Architecture, StructDef, Type } from './types.ts';

const QUALIFIERS = new Set(['const', 'constexpr', 'volatile', 'static', 'extern', 'inline', 'register', 'mutable', 'virtual', 'explicit', 'friend', 'typename', 'thread_local']);
const BUILTIN = new Set(['void', 'bool', 'char', 'short', 'int', 'long', 'float', 'double', 'signed', 'unsigned', 'auto']);
const ASSIGN = new Set(['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=']);
const NAMED_CASTS = new Set(['static_cast', 'reinterpret_cast', 'const_cast', 'dynamic_cast']);
const LEVELS: readonly (readonly string[])[] = [
  ['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '>', '<=', '>='], ['<<', '>>'], ['+', '-'], ['*', '/', '%'],
];
const OVERLOADABLE = ['()', '[]', '+', '-', '*', '/', '%', '==', '!=', '<', '>', '<=', '>=', '=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '!', '++', '--', '<<', '>>', '&', '|', '^', '&&', '||', '->'];

interface Specifiers {
  type: Type;
  flags: ReadonlySet<string>;
}

interface Declarator {
  type: Type;
  name: string;
  /** `Sınıf::ad` tanımında sınıf. */
  owner: StructDef | null;
  at: SourcePosition;
}

export class Parser {
  readonly program: Program = { functions: new Map(), globals: [], structs: new Map(), constants: new Map() };
  private readonly tokens: Token[];
  private readonly arch: Architecture;
  /** Tür adları, iç içe geçme sırasıyla; `null` aynı adlı bir değişkenin türü gizlediğini söyler. */
  private readonly scopes: Map<string, Type | null>[] = [new Map()];
  private index = 0;
  private lambdas = 0;

  constructor(tokens: readonly Token[], arch: Architecture) {
    this.tokens = [...tokens];
    this.arch = arch;
    const root = this.scopes[0] as Map<string, Type | null>;
    root.set('String', STRING);
    root.set('any', ANY);
    root.set('handle', HANDLE);
    for (const size of [1, 2, 4, 8] as const) {
      root.set(`int${size * 8}_t`, int(size, true, `int${size * 8}_t`));
      root.set(`uint${size * 8}_t`, int(size, false, `uint${size * 8}_t`));
    }
    root.set('byte', int(1, false, 'byte'));
    root.set('word', int(2, false, 'word'));
    root.set('boolean', BOOL);
    root.set('size_t', int(arch.intSize, false, 'size_t'));
  }

  parse(): Program {
    while (this.peek().kind !== 'end') this.external();
    return this.program;
  }

  /* ----------------------------- Sözcükler ----------------------------- */

  private peek(offset = 0): Token {
    return this.tokens[Math.min(this.index + offset, this.tokens.length - 1)] as Token;
  }

  private next(): Token {
    const token = this.peek();
    if (this.index < this.tokens.length - 1) this.index += 1;
    return token;
  }

  private is(text: string, offset = 0): boolean {
    const token = this.peek(offset);
    return token.text === text && (token.kind === 'op' || token.kind === 'id');
  }

  private accept(text: string): boolean {
    if (!this.is(text)) return false;
    this.next();
    return true;
  }

  private fail(message: string, at: SourcePosition = this.peek()): never {
    throw new SketchError(message, at);
  }

  private expect(text: string): void {
    if (this.accept(text)) return;
    // Eksik noktalı virgül bir önceki sözcüğün satırındadır.
    const at = text === ';' && this.index > 0 ? (this.tokens[this.index - 1] as Token) : this.peek();
    const found = this.peek().kind === 'end' ? 'dosyanın sonu' : `"${this.peek().text}"`;
    this.fail(`"${text}" bekleniyordu, ${found} bulundu.`, at);
  }

  private identifier(what: string): string {
    const token = this.next();
    if (token.kind !== 'id') this.fail(`${what} bekleniyordu, "${token.text}" bulundu.`, token);
    return token.text;
  }

  /** `(` ya da `{` konumundan eşinin sonrasına atlar. */
  private skipGroup(): void {
    let depth = 0;
    do {
      const token = this.next();
      if (token.kind === 'end') this.fail('Kapatılmamış ayraç.', token);
      if (token.kind !== 'op') continue;
      if ('([{'.includes(token.text)) depth += 1;
      else if (')]}'.includes(token.text)) depth -= 1;
    } while (depth > 0);
  }

  /* ------------------------------- Türler ------------------------------- */

  private findType(name: string): Type | undefined {
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      const type = this.scopes[i]?.get(name);
      if (type === null) return undefined;
      // `any` ve `handle` yalnız kitaplıkların türüdür; kullanıcı bu adları değişkenlerinde kullanabilir.
      if (type !== undefined && !((type === ANY || type === HANDLE) && this.peek().file === '')) return type;
    }
    return undefined;
  }

  private defineType(name: string, type: Type): void {
    (this.scopes[this.scopes.length - 1] as Map<string, Type | null>).set(name, type);
  }

  /** Bir değişken, aynı adlı türü kendi kapsamında gizler ("int Button;" sonrasında `Button` değişkendir). */
  private hideType(name: string): void {
    if (this.findType(name) !== undefined) (this.scopes[this.scopes.length - 1] as Map<string, Type | null>).set(name, null);
  }

  /** Parametreler, aynı adlı türleri işlevin geri kalanında gizler ("void send(unsigned int word)"). */
  private openParameters(params: readonly Parameter[]): void {
    this.scopes.push(new Map());
    for (const param of params) if (param.name !== '') this.hideType(param.name);
  }

  /** Ad uzayları düzleştirilir: içindekiler geneldir, bundan sonraki "Ad::" önekleri atılır. */
  private flatten(name: string): void {
    let kept = this.index;
    for (let read = this.index; read < this.tokens.length; read++) {
      const token = this.tokens[read] as Token;
      if (token.kind === 'id' && token.text === name && this.tokens[read + 1]?.text === '::') read += 1;
      else this.tokens[kept++] = token;
    }
    this.tokens.length = kept;
  }

  /** `offset` konumunda bir tür adı mı başlıyor? */
  private typeAt(offset = 0): boolean {
    const token = this.peek(offset);
    if (token.kind !== 'id') return false;
    if (BUILTIN.has(token.text) || QUALIFIERS.has(token.text) || ['struct', 'class', 'enum', 'union'].includes(token.text)) return true;
    let type = this.findType(token.text);
    if (type === undefined) return false;
    let at = offset + 1;
    while (this.is('::', at)) {
      type = type.kind === 'struct' ? type.def.types.get(this.peek(at + 1).text) : undefined;
      if (type === undefined) return false;
      at += 2;
    }
    return true;
  }

  /** Deyim başında bildirim mi, ifade mi? */
  private declarationAt(): boolean {
    if (!this.typeAt()) return false;
    if (QUALIFIERS.has(this.peek().text) || ['struct', 'class', 'enum', 'union'].includes(this.peek().text)) return true;
    let at = 1;
    while (this.is('::', at)) at += 2;
    // "void (*ad)(…)" ve "int (*ad)[3]" birer bildirimdir; "int(x)" ise dönüştürme.
    if (this.is('(', at)) return this.is('*', at + 1) && this.peek(at + 2).kind === 'id' && (this.is(')', at + 3) || this.is('[', at + 3));
    return !this.is('.', at) && !this.is('{', at);
  }

  private specifiers(): Specifiers {
    const flags = new Set<string>();
    const words: string[] = [];
    let named: Type | null = null;
    const start = this.peek();
    for (;;) {
      const token = this.peek();
      if (token.kind !== 'id') break;
      if (token.text === '__attribute__' || token.text === 'alignas') {
        this.next();
        this.skipGroup();
        continue;
      }
      if (QUALIFIERS.has(token.text)) {
        flags.add(token.text);
        this.next();
        continue;
      }
      if (BUILTIN.has(token.text) && named === null) {
        words.push(token.text);
        this.next();
        continue;
      }
      if (named !== null || words.length > 0) break;
      if (token.text === 'struct' || token.text === 'class') named = this.structure();
      else if (token.text === 'enum') named = this.enumeration();
      else if (token.text === 'union') this.fail('union desteklenmiyor: yorumlayıcının belleği bayt düzeyinde çakıştırılamaz. Baytları kaydırma (>>, &) ile ayırın.');
      else {
        named = this.namedType();
        if (named === null) break;
      }
    }
    if (named !== null) return { type: named, flags };
    if (words.length === 0) {
      if (start.text === 'template') this.fail('Şablonlar (template) desteklenmiyor.', start);
      if (start.text === 'std') this.fail('std:: kitaplığı desteklenmiyor; Arduino türlerini (String, dizi) kullanın.', start);
      this.fail(start.kind === 'end' ? 'Dosya beklenmedik biçimde bitti: bir } eksik olabilir.' : `Tür adı bekleniyordu, "${start.text}" bulundu.`, start);
    }
    return { type: this.builtin(words, start), flags };
  }

  private builtin(words: readonly string[], at: Token): Type {
    const has = (word: string): boolean => words.includes(word);
    if (has('auto')) return AUTO;
    if (has('void')) return VOID;
    if (has('bool')) return BOOL;
    if (has('float')) return FLOAT;
    if (has('double')) return { kind: 'float', size: this.arch.doubleSize };
    const signed = !has('unsigned');
    if (has('char')) return has('signed') || has('unsigned') ? int(1, signed) : CHAR;
    const longs = words.filter((word) => word === 'long').length;
    if (has('short') && longs > 0) this.fail(`Geçersiz tür: ${words.join(' ')}`, at);
    const size = has('short') ? 2 : longs >= 2 ? 8 : longs === 1 ? 4 : this.arch.intSize;
    return int(size, signed, words.join(' '));
  }

  private namedType(): Type | null {
    let type = this.findType(this.peek().text);
    if (type === undefined) return null;
    this.next();
    while (this.is('::') && type.kind === 'struct' && type.def.types.has(this.peek(1).text)) {
      this.next();
      type = type.def.types.get(this.next().text) as Type;
    }
    if (this.is('<') && type.kind === 'struct') this.fail('Şablon türleri (<…>) desteklenmiyor.');
    return type;
  }

  /** Türün ardından gelen `*`, `&`, ad, `[…]` ve işlev işaretçisi biçimleri. */
  private declarator(base: Type, flags: ReadonlySet<string>, named = true): Declarator {
    let type = base;
    let constant = flags.has('const');
    for (;;) {
      if (this.accept('*')) type = pointer(type);
      else if (this.accept('const')) constant = true;
      else if (this.accept('volatile') || this.accept('restrict') || this.accept('__restrict')) continue;
      else break;
    }
    if (this.accept('&')) type = { kind: 'ref', to: type, constant };
    else if (this.is('&&') && named) {
      this.next();
      type = { kind: 'ref', to: type, constant };
    }
    const at = this.peek();
    // İşlev işaretçisi: dönüş (*ad)(türler), dizisi: dönüş (*ad[N])(türler)
    if (this.is('(') && this.is('*', 1)) {
      this.next();
      this.next();
      const name = this.peek().kind === 'id' ? this.next().text : '';
      const counts = this.arraySuffix();
      this.expect(')');
      if (!this.is('(')) this.fail('Dizi işaretçileri desteklenmiyor.', at);
      const { params } = this.parameters();
      const callable = pointer({ kind: 'fn', ret: type, params: params.map((param) => param.type) });
      return { type: this.withArrays(callable, counts), name, owner: null, at };
    }
    let name = '';
    let owner: StructDef | null = null;
    if (this.peek().kind === 'id' && !(QUALIFIERS.has(this.peek().text) && !named)) {
      name = this.next().text;
      while (this.is('::')) {
        const scope = this.findType(name);
        if (scope?.kind === 'struct') owner = scope.def;
        else if (!this.program.structs.has(name)) this.fail(`"${name}" adlı bir sınıf yok.`, at);
        this.next();
        name = this.is('~') ? `${this.next().text}${this.next().text}` : this.next().text;
      }
      if (name === 'operator') name = this.operatorName();
    } else if (named) {
      this.fail(`Ad bekleniyordu, "${this.peek().text}" bulundu.`);
    }
    return { type: this.withArrays(type, this.arraySuffix()), name, owner, at };
  }

  private operatorName(): string {
    if (this.typeAt()) {
      const { type } = this.specifiers();
      return type.kind === 'bool' ? 'operator bool' : 'operator number';
    }
    for (const candidate of OVERLOADABLE) {
      if (candidate === '()' || candidate === '[]') {
        if (this.is(candidate[0] as string) && this.is(candidate[1] as string, 1)) {
          this.next();
          this.next();
          return `operator${candidate}`;
        }
      } else if (this.is(candidate)) {
        this.next();
        return `operator${candidate}`;
      }
    }
    return this.fail(`"operator${this.peek().text}" desteklenmiyor.`);
  }

  private arraySuffix(): (Expr | null)[] {
    const counts: (Expr | null)[] = [];
    while (this.accept('[')) {
      counts.push(this.is(']') ? null : this.assignment());
      this.expect(']');
    }
    return counts;
  }

  private withArrays(base: Type, counts: readonly (Expr | null)[]): Type {
    let type = base;
    for (let i = counts.length - 1; i >= 0; i--) type = array(type, -1, counts[i] ?? null);
    return type;
  }

  /** Dönüştürme ve sizeof içindeki adsız tür. */
  private typeId(): Type {
    const { type, flags } = this.specifiers();
    return this.declarator(type, flags, false).type;
  }

  private parameters(): { params: Parameter[]; variadic: boolean } {
    this.expect('(');
    const params: Parameter[] = [];
    let variadic = false;
    if (this.is('void') && this.is(')', 1)) this.next();
    while (!this.is(')')) {
      if (this.accept('...')) {
        variadic = true;
        break;
      }
      const { type, flags } = this.specifiers();
      const declared = this.declarator(type, flags, false);
      const init = this.accept('=') ? this.initializer() : null;
      params.push({ name: declared.name, type: declared.type.kind === 'arr' ? pointer(declared.type.of) : declared.type, init });
      if (!this.accept(',')) break;
    }
    this.expect(')');
    return { params, variadic };
  }

  /* ------------------------------ Bildirimler ------------------------------ */

  private external(): void {
    if (this.accept(';')) return;
    const token = this.peek();
    if (token.text === 'template') this.fail('Şablonlar (template) desteklenmiyor.');
    if (this.accept('using')) {
      this.usingAlias();
      return;
    }
    if (token.text === 'typedef') {
      this.typedef();
      return;
    }
    if (token.text === 'namespace' && token.kind === 'id') {
      this.next();
      if (!this.is('{')) this.flatten(this.next().text);
      this.expect('{');
      while (!this.accept('}')) this.external();
      return;
    }
    if (token.text === 'extern' && this.peek(1).kind === 'str') {
      this.next();
      this.next();
      if (!this.accept('{')) return;
      while (!this.accept('}')) this.external();
      return;
    }
    if (token.text === 'ISR' || token.text === 'SIGNAL') {
      this.fail('ISR(…) donanım yazmaçlarıyla çalışan bir kesmedir ve yorumlayıcıda yoktur. attachInterrupt(), TimerOne ya da MsTimer2 kullanın; Uno/Nano için derlenmiş HEX de yükleyebilirsiniz.');
    }
    if (token.text === 'asm' || token.text === '__asm__') this.fail('Makine dili (asm) desteklenmiyor.');
    // Sınıf dışında kurucu ve yıkıcı tanımı: Sınıf::Sınıf(…)
    const known = token.kind === 'id' ? this.findType(token.text) : undefined;
    if (known?.kind === 'struct' && this.is('::', 1) && (this.is('~', 2) || this.peek(2).text === known.def.name)) {
      this.next();
      this.next();
      const destructor = this.accept('~');
      this.next();
      this.functionRest({ type: VOID, name: known.def.name, owner: known.def, at: token }, new Set(), destructor ? 'destructor' : 'constructor', known.def);
      return;
    }
    const { type, flags } = this.specifiers();
    if (this.accept(';')) return;
    this.declarators(type, flags, null, (variable) => this.program.globals.push(variable));
  }

  private usingAlias(): void {
    if (this.accept('namespace')) {
      while (!this.accept(';')) this.next();
      return;
    }
    const name = this.identifier('Tür adı');
    if (!this.accept('=')) {
      while (!this.accept(';')) this.next();
      return;
    }
    this.defineType(name, this.typeId());
    this.expect(';');
  }

  private typedef(): void {
    this.expect('typedef');
    const { type, flags } = this.specifiers();
    do {
      const declared = this.declarator(type, flags);
      this.defineType(declared.name, declared.type);
      if (type.kind === 'struct' && type.def.name === '') this.nameStruct(type.def, declared.name);
    } while (this.accept(','));
    this.expect(';');
  }

  private nameStruct(def: StructDef, name: string): void {
    (def as { name: string }).name = name;
    this.program.structs.set(name, def);
  }

  /** Virgülle ayrılmış bildirimler; işlev tanımıysa gövdesiyle birlikte okur. */
  private declarators(type: Type, flags: ReadonlySet<string>, owner: StructDef | null, onVariable: (variable: VariableDecl) => void): void {
    for (;;) {
      const declared = this.declarator(type, flags);
      if (this.is('(') && this.isFunction()) {
        this.functionRest(declared, flags, 'plain', declared.owner ?? owner);
        return;
      }
      onVariable(this.variable(declared, flags, declared.owner ?? owner));
      if (!this.accept(',')) break;
    }
    this.expect(';');
  }

  /** `ad(` sonrasında parametre bildirimi mi (işlev), kurucu değerleri mi (nesne)? */
  private isFunction(): boolean {
    if (this.is(')', 1)) return true;
    if (this.is('...', 1)) return true;
    if (!this.typeAt(1)) return false;
    // "Tür(…)" ve "Tür::SABİT" bir değerdir; "void (*ad)(…)" ise bir parametre.
    if (this.is('(', 2)) return this.is('*', 3);
    return !this.is('{', 2);
  }

  private variable(declared: Declarator, flags: ReadonlySet<string>, owner: StructDef | null): VariableDecl {
    let init: Expr | null = null;
    let args: Expr[] | null = null;
    if (this.accept('=')) init = this.initializer();
    else if (this.is('{')) init = this.initializer();
    else if (this.accept('(')) args = this.callArguments(')');
    if (owner === null) this.hideType(declared.name);
    const pointed = declared.type.kind === 'ptr' || (declared.type.kind === 'arr' && declared.type.of.kind === 'ptr');
    return {
      name: declared.name, type: declared.type, init, args, at: declared.at, owner,
      isStatic: flags.has('static'), isConst: (flags.has('const') && !pointed) || flags.has('constexpr'), isExtern: flags.has('extern') && init === null,
    };
  }

  private functionRest(declared: Declarator, flags: ReadonlySet<string>, role: FunctionDecl['role'], owner: StructDef | null): void {
    const { params, variadic } = this.parameters();
    const fn: FunctionDecl = {
      name: declared.name, owner, ret: declared.type, params, variadic, body: null, inits: [], at: declared.at, index: -1,
      isStatic: flags.has('static'), isVirtual: flags.has('virtual'), role,
    };
    for (;;) {
      if (this.accept('const') || this.accept('noexcept') || this.accept('final')) continue;
      if (this.accept('override')) {
        fn.isVirtual = true;
        continue;
      }
      if (this.is('__attribute__')) {
        this.next();
        this.skipGroup();
        continue;
      }
      break;
    }
    if (this.accept('=')) {
      // = 0 (saf sanal), = default, = delete
      const word = this.next().text;
      if (word === 'default') fn.body = { kind: 'block', body: [], at: fn.at };
    }
    if (role === 'constructor' && this.accept(':')) {
      this.openParameters(params);
      do {
        const at = this.peek();
        const name = this.identifier('Üye adı');
        const close = this.accept('{') ? '}' : ')';
        if (close === ')') this.expect('(');
        fn.inits.push({ name, args: this.callArguments(close), at });
      } while (this.accept(','));
      this.scopes.pop();
    }
    const added = this.addFunction(fn);
    if (this.is('{')) {
      if (added.body !== null && added !== fn) {
        // 32 bit işlemcilerde int ile long aynı türe karşılık gelir; ikisi için de yazılmış aşırı yüklemelerin
        // ilki geçerlidir. 16 bitte ya da aynı türlerle yazılmış ikinci gövde gerçek bir yinelemedir.
        if (this.arch.intSize === 2 && fn.at.file === '') this.fail(`"${fn.name}" işlevi iki kez tanımlanmış.`, fn.at);
        if (owner !== null) this.scopes.push(owner.types);
        this.functionBody(params);
        if (owner !== null) this.scopes.pop();
        return;
      }
      added.inits = fn.inits;
      if (owner !== null) this.scopes.push(owner.types);
      added.body = this.functionBody(params);
      if (owner !== null) this.scopes.pop();
    } else if (fn.body === null) {
      this.expect(';');
    } else {
      added.body = fn.body;
      this.accept(';');
    }
  }

  /** İşlevi tabloya ekler; daha önce bildirilmişse eldeki bildirimi (yeni parametre adlarıyla) döner. */
  private addFunction(fn: FunctionDecl): FunctionDecl {
    const { owner } = fn;
    if (fn.role === 'destructor' && owner !== null) {
      owner.destructor ??= fn;
      return owner.destructor;
    }
    let list: FunctionDecl[];
    if (owner === null) list = this.program.functions.get(fn.name) ?? [];
    else if (fn.role === 'constructor') list = owner.constructors;
    else list = owner.methods.get(fn.name) ?? [];
    const same = (a: FunctionDecl): boolean => a.params.length === fn.params.length && a.params.every((param, i) => this.sameParameter(param.type, (fn.params[i] as Parameter).type));
    const existing = list.find(same);
    if (owner === null) this.program.functions.set(fn.name, list);
    else if (fn.role !== 'constructor') owner.methods.set(fn.name, list);
    if (existing === undefined) {
      list.push(fn);
      return fn;
    }
    // Kullanıcının işlevi, aynı imzalı kitaplık işlevinin yerini alır.
    if (existing.at.file !== '' && fn.at.file === '') {
      list[list.indexOf(existing)] = fn;
      return fn;
    }
    fn.params.forEach((param, i) => {
      const previous = existing.params[i] as Parameter;
      existing.params[i] = { name: param.name === '' ? previous.name : param.name, type: param.type, init: previous.init ?? param.init };
    });
    return existing;
  }

  private sameParameter(a: Type, b: Type): boolean {
    const plain = (type: Type): Type => (type.kind === 'ref' ? type.to : type);
    const x = plain(a);
    const y = plain(b);
    if (x.kind !== y.kind) return false;
    if (x.kind === 'int' && y.kind === 'int') return x.size === y.size && x.signed === y.signed && (x.char ?? false) === (y.char ?? false);
    if (x.kind === 'float' && y.kind === 'float') return x.size === y.size;
    if (x.kind === 'struct' && y.kind === 'struct') return x.def === y.def;
    if (x.kind === 'ptr' && y.kind === 'ptr') return this.sameParameter(x.to, y.to);
    return true;
  }

  private structure(): Type {
    this.next();
    const at = this.peek();
    const name = at.kind === 'id' ? this.next().text : '';
    const existing = name === '' ? undefined : this.findType(name);
    const def = existing?.kind === 'struct' ? existing.def : newStruct(name);
    const type: Type = existing?.kind === 'struct' ? existing : { kind: 'struct', def };
    if (name !== '' && existing === undefined) {
      this.defineType(name, type);
      this.program.structs.set(name, def);
    }
    this.accept('final');
    if (this.accept(':')) {
      while (['public', 'protected', 'private', 'virtual'].includes(this.peek().text)) this.next();
      const base = this.namedType();
      if (base?.kind !== 'struct') this.fail('Temel sınıf bulunamadı.', at);
      if (this.is(',')) this.fail('Birden çok temel sınıf desteklenmiyor.');
      def.base = base.def;
    }
    if (!this.accept('{')) return type;
    if (def.defined) this.fail(`"${name}" iki kez tanımlanmış.`, at);
    this.scopes.push(def.types);
    while (!this.accept('}')) this.memberDeclaration(def);
    this.scopes.pop();
    def.defined = true;
    return type;
  }

  private memberDeclaration(def: StructDef): void {
    if (this.accept(';')) return;
    if (['public', 'private', 'protected'].includes(this.peek().text) && this.is(':', 1)) {
      this.next();
      this.next();
      return;
    }
    if (this.is('typedef')) {
      this.typedef();
      return;
    }
    if (this.accept('using')) {
      this.usingAlias();
      return;
    }
    const at = this.peek();
    while (this.is('explicit') || (this.is('inline') && this.peek(1).text === def.name)) this.next();
    const virtual = this.is('virtual') && this.is('~', 1) ? this.accept('virtual') : false;
    if (this.accept('~')) {
      this.next();
      this.functionRest({ type: VOID, name: def.name, owner: def, at }, virtual ? new Set(['virtual']) : new Set(), 'destructor', def);
      return;
    }
    if (this.peek().text === def.name && def.name !== '' && this.is('(', 1)) {
      this.next();
      this.functionRest({ type: VOID, name: def.name, owner: def, at }, new Set(), 'constructor', def);
      return;
    }
    if (this.is('operator')) {
      // Dönüşüm işleci: operator bool() const
      const declared = this.declarator(BOOL, new Set());
      this.functionRest({ ...declared, type: declared.name === 'operator bool' ? BOOL : FLOAT }, new Set(), 'plain', def);
      return;
    }
    const { type, flags } = this.specifiers();
    if (this.accept(';')) return;
    this.declarators(type, flags, def, (variable) => {
      if (variable.isStatic) def.statics.set(variable.name, variable);
      else def.fields.push({ name: variable.name, type: variable.type, init: variable.init, offset: 0 });
      if (this.is(':')) this.fail('Bit alanları (ad : genişlik) desteklenmiyor; uint8_t ve bitRead()/bitWrite() kullanın.');
    });
  }

  private enumeration(): Type {
    this.next();
    const scoped = this.accept('class') || this.accept('struct');
    const at = this.peek();
    const name = at.kind === 'id' ? this.next().text : '';
    let type: Type = int(this.arch.intSize, true, name === '' ? undefined : name);
    if (this.accept(':')) {
      const base = this.specifiers().type;
      if (base.kind === 'int') type = { ...base, name: name === '' ? (base.name as string) : name, char: false };
    }
    const known = name === '' ? undefined : this.findType(name);
    if (!this.accept('{')) return known ?? type;
    if (name !== '') this.defineType(name, type);
    const owner = this.scopes.length > 1 ? this.structOfScope() : null;
    let previous: EnumConstant | null = null;
    while (!this.is('}')) {
      const place = this.peek();
      const member = this.identifier('enum üyesi');
      const value: Expr | null = this.accept('=') ? this.conditional() : null;
      const constant: EnumConstant = { type, value, previous, at: place };
      previous = constant;
      const { constants } = this.program;
      if (name !== '') constants.set(`${name}::${member}`, constant);
      if (!scoped) constants.set(owner === null ? member : `${owner}::${member}`, constant);
      if (!this.accept(',')) break;
    }
    this.expect('}');
    return type;
  }

  /** Şu an gövdesi okunan sınıfın adı. */
  private structOfScope(): string | null {
    const scope = this.scopes[this.scopes.length - 1];
    for (const def of this.program.structs.values()) if (def.types === scope) return def.name;
    return null;
  }

  /* ------------------------------- Deyimler ------------------------------- */

  private functionBody(params: readonly Parameter[]): Stmt {
    this.openParameters(params);
    const body = this.block();
    this.scopes.pop();
    return body;
  }

  private block(): Stmt {
    const at = this.peek();
    this.expect('{');
    this.scopes.push(new Map());
    const body: Stmt[] = [];
    while (!this.is('}')) {
      if (this.peek().kind === 'end') this.fail(`Satır ${at.line}'deki { kapatılmamış: } eksik.`);
      body.push(this.statement());
    }
    this.next();
    this.scopes.pop();
    return { kind: 'block', body, at };
  }

  private localDeclaration(): Stmt {
    const at = this.peek();
    const { type, flags } = this.specifiers();
    const variables: VariableDecl[] = [];
    if (this.accept(';')) return { kind: 'empty', at };
    do {
      variables.push(this.variable(this.declarator(type, flags), flags, null));
    } while (this.accept(','));
    return { kind: 'decl', variables, at };
  }

  private condition(): Expr {
    this.expect('(');
    if (this.typeAt() && this.declarationAt()) this.fail('Koşul içinde değişken bildirimi desteklenmiyor; değişkeni bir önceki satırda tanımlayın.');
    const test = this.expression();
    this.expect(')');
    return test;
  }

  private statement(): Stmt {
    const at = this.peek();
    if (at.kind === 'op') {
      if (at.text === '{') return this.block();
      if (at.text === ';') {
        this.next();
        return { kind: 'empty', at };
      }
    }
    if (at.kind === 'id') {
      const found = this.keywordStatement(at);
      if (found !== null) return found;
      if (this.declarationAt()) {
        const statement = this.localDeclaration();
        if (statement.kind === 'decl') this.expect(';');
        return statement;
      }
    }
    const value = this.expression();
    this.expect(';');
    return { kind: 'expr', value, at };
  }

  private keywordStatement(at: Token): Stmt | null {
    switch (at.text) {
      case 'if': {
        this.next();
        this.accept('constexpr');
        const test = this.condition();
        const yes = this.statement();
        return { kind: 'if', test, yes, no: this.accept('else') ? this.statement() : null, at };
      }
      case 'while': {
        this.next();
        const test = this.condition();
        return { kind: 'while', test, body: this.statement(), at };
      }
      case 'do': {
        this.next();
        const body = this.statement();
        this.expect('while');
        const test = this.condition();
        this.expect(';');
        return { kind: 'do', test, body, at };
      }
      case 'for':
        return this.forStatement(at);
      case 'switch': {
        this.next();
        const value = this.condition();
        const body = this.block();
        return { kind: 'switch', value, body: body.kind === 'block' ? body.body : [], at };
      }
      case 'case': {
        this.next();
        const value = this.conditional();
        const last = this.accept('...') ? this.conditional() : null;
        this.expect(':');
        return { kind: 'case', value, last, at };
      }
      case 'default':
        this.next();
        this.expect(':');
        return { kind: 'case', value: null, last: null, at };
      case 'break':
      case 'continue':
        this.next();
        this.expect(';');
        return { kind: at.text, at };
      case 'return': {
        this.next();
        const value = this.is(';') ? null : this.initializer();
        this.expect(';');
        return { kind: 'return', value, at };
      }
      case 'typedef':
        this.typedef();
        return { kind: 'empty', at };
      case 'using':
        this.next();
        this.usingAlias();
        return { kind: 'empty', at };
      case 'asm':
      case '__asm__':
      case '__asm':
        this.next();
        this.accept('volatile');
        this.accept('__volatile__');
        this.skipGroup();
        this.accept(';');
        return { kind: 'empty', at };
      case 'goto':
        return this.fail('goto desteklenmiyor; döngü ve işlev kullanın.');
      case 'try':
      case 'throw':
        return this.fail('C++ istisnaları (try/throw) Arduino derleyicisinde olduğu gibi burada da kapalıdır.');
    }
    return null;
  }

  private forStatement(at: Token): Stmt {
    this.next();
    this.expect('(');
    this.scopes.push(new Map());
    let init: Stmt | null = null;
    if (!this.is(';')) {
      if (this.declarationAt()) {
        const start = this.peek();
        const { type, flags } = this.specifiers();
        const declared = this.declarator(type, flags);
        if (this.accept(':')) {
          const variable: VariableDecl = { name: declared.name, type: declared.type, init: null, args: null, at: declared.at, owner: null, isStatic: false, isConst: false, isExtern: false };
          const range = this.initializer();
          this.expect(')');
          this.hideType(declared.name);
          const body = this.statement();
          this.scopes.pop();
          return { kind: 'each', variable, range, body, at };
        }
        const variables = [this.variable(declared, flags, null)];
        while (this.accept(',')) variables.push(this.variable(this.declarator(type, flags), flags, null));
        init = { kind: 'decl', variables, at: start };
      } else {
        init = { kind: 'expr', value: this.expression(), at: this.peek() };
      }
    }
    this.expect(';');
    const test = this.is(';') ? null : this.expression();
    this.expect(';');
    const step = this.is(')') ? null : this.expression();
    this.expect(')');
    const body = this.statement();
    this.scopes.pop();
    return { kind: 'for', init, test, step, body, at };
  }

  /* ------------------------------- İfadeler ------------------------------- */

  private initializer(): Expr {
    return this.is('{') ? this.list() : this.assignment();
  }

  private list(): Expr {
    const at = this.peek();
    this.expect('{');
    const items: ListItem[] = [];
    while (!this.is('}')) {
      let field: string | null = null;
      if (this.is('.') && this.peek(1).kind === 'id') {
        this.next();
        field = this.next().text;
        if (!this.accept('=')) this.accept(':');
      }
      items.push({ field, value: this.initializer() });
      if (!this.accept(',')) break;
    }
    this.expect('}');
    return { kind: 'list', items, at };
  }

  private expression(): Expr {
    let left = this.assignment();
    while (this.is(',')) {
      const at = this.next();
      left = { kind: 'comma', left, right: this.assignment(), at };
    }
    return left;
  }

  private assignment(): Expr {
    const left = this.conditional();
    const at = this.peek();
    if (at.kind !== 'op' || !ASSIGN.has(at.text)) return left;
    this.next();
    return { kind: 'assign', op: at.text, left, right: this.initializer(), at };
  }

  private conditional(): Expr {
    const test = this.binary(0);
    if (!this.is('?')) return test;
    const at = this.next();
    const yes = this.assignment();
    this.expect(':');
    return { kind: 'cond', test, yes, no: this.assignment(), at };
  }

  private binary(level: number): Expr {
    const operators = LEVELS[level];
    if (operators === undefined) return this.unary();
    let left = this.binary(level + 1);
    for (;;) {
      const at = this.peek();
      if (at.kind !== 'op' || !operators.includes(at.text)) return left;
      this.next();
      left = { kind: 'bin', op: at.text, left, right: this.binary(level + 1), at };
    }
  }

  private unary(): Expr {
    const at = this.peek();
    if (at.kind === 'op') {
      if (['-', '+', '!', '~', '*', '&'].includes(at.text)) {
        this.next();
        const arg = this.unary();
        // İşaretli sabit: -5 tek bir sayıdır.
        return { kind: 'unary', op: at.text, arg, at };
      }
      if (at.text === '++' || at.text === '--') {
        this.next();
        return { kind: 'inc', op: at.text, prefix: true, arg: this.unary(), at };
      }
      if (at.text === '(' && this.typeAt(1) && this.castAhead()) {
        this.next();
        const to = this.typeId();
        this.expect(')');
        if (this.is('{')) return { kind: 'cast', to, arg: this.list(), at };
        return { kind: 'cast', to, arg: this.unary(), at };
      }
    } else if (at.kind === 'id') {
      if (at.text === 'sizeof') {
        this.next();
        if (this.is('(') && this.typeAt(1)) {
          this.next();
          const of = this.typeId();
          this.expect(')');
          return { kind: 'sizeof', of, arg: null, at };
        }
        return { kind: 'sizeof', of: null, arg: this.unary(), at };
      }
      if (at.text === 'new') return this.newExpression();
      if (at.text === 'delete') {
        this.next();
        if (this.accept('[')) this.expect(']');
        return { kind: 'delete', arg: this.unary(), at };
      }
    }
    return this.postfix(this.primary());
  }

  /** `(Tür…)` bir dönüştürme mi: kapanan ayracın ardından bir işlenen gelmeli. */
  private castAhead(): boolean {
    let at = 1;
    let depth = 1;
    while (depth > 0) {
      const token = this.peek(at);
      if (token.kind === 'end') return false;
      if (token.kind === 'op') {
        if (token.text === '(') depth += 1;
        else if (token.text === ')') depth -= 1;
        else if (depth === 1 && !['*', '&', '::', '<', '>'].includes(token.text)) return false;
      } else if (token.kind !== 'id') return false;
      at += 1;
    }
    // "String(x)" gibi işlev biçimi değil: tür adından hemen sonra ayraç açılmamalı.
    return !this.is('(', 2) || this.is('*', 3);
  }

  private newExpression(): Expr {
    const at = this.next();
    const { type, flags } = this.specifiers();
    let to = type;
    while (this.accept('*')) to = pointer(to);
    void flags;
    if (this.accept('[')) {
      const count = this.expression();
      this.expect(']');
      if (this.is('{')) this.skipGroup();
      return { kind: 'new', to, count, args: [], at };
    }
    const args = this.accept('(') ? this.callArguments(')') : this.accept('{') ? this.callArguments('}') : [];
    return { kind: 'new', to, count: null, args, at };
  }

  private callArguments(close: string): Expr[] {
    const args: Expr[] = [];
    while (!this.is(close)) {
      args.push(this.initializer());
      if (!this.accept(',')) break;
    }
    this.expect(close);
    return args;
  }

  private postfix(start: Expr): Expr {
    let value = start;
    for (;;) {
      const at = this.peek();
      if (at.kind !== 'op') return value;
      if (at.text === '(') {
        this.next();
        const args = this.callArguments(')');
        // Biçimli yazdırma her Print sınıfında aynıdır: port.printf(biçim, …) → port.__put(__format(biçim, …)).
        if (value.kind === 'member' && value.name === 'printf') {
          const text: Expr = { kind: 'call', callee: { kind: 'name', name: '__format', scope: null, at: value.at }, args, at: value.at };
          value = { kind: 'call', callee: { ...value, name: '__put' }, args: [text], at: value.at };
        } else value = { kind: 'call', callee: value, args, at: value.at };
      } else if (at.text === '[') {
        this.next();
        const index = this.expression();
        this.expect(']');
        value = { kind: 'index', object: value, index, at };
      } else if (at.text === '.' || at.text === '->') {
        this.next();
        let name = this.next().text;
        if (name === 'operator') name = this.operatorName();
        value = { kind: 'member', object: value, name, arrow: at.text === '->', at };
        // FastLED.addLeds<WS2812B, 6, GRB>(leds, N): şablon bağımsız değişkenleri çağrının başına eklenir.
        if (name === 'addLeds' && this.accept('<')) {
          const leading: Expr[] = [];
          do leading.push(this.postfix(this.primary()));
          while (this.accept(','));
          this.expect('>');
          this.expect('(');
          value = { kind: 'call', callee: value, args: [...leading, ...this.callArguments(')')], at };
        }
      } else if (at.text === '++' || at.text === '--') {
        this.next();
        value = { kind: 'inc', op: at.text, prefix: false, arg: value, at };
      } else return value;
    }
  }

  private numberType(token: Token): Type {
    const { suffix, value } = token;
    if (suffix === 'f') return FLOAT;
    if (suffix === 'd') return { kind: 'float', size: this.arch.doubleSize };
    const unsigned = suffix.includes('u');
    const decimal = !/^0./.test(token.text);
    let size: 2 | 4 | 8 = suffix.includes('ll') ? 8 : suffix.includes('l') ? 4 : this.arch.intSize;
    for (;;) {
      const span = 2 ** (size * 8);
      if (!unsigned && value < span / 2) return int(size, true);
      if ((unsigned || !decimal) && value < span) return int(size, false);
      if (size === 8) return int(8, unsigned);
      size = (size * 2) as 4 | 8;
    }
  }

  private primary(): Expr {
    const at = this.next();
    if (at.kind === 'num') return { kind: 'num', value: at.value, type: this.numberType(at), at };
    if (at.kind === 'char') return { kind: 'num', value: at.value > 255 ? at.value : (at.value << 24) >> 24, type: at.value > 255 ? int(this.arch.intSize, true) : CHAR, at };
    if (at.kind === 'str') {
      let value = at.text;
      while (this.peek().kind === 'str') value += this.next().text;
      return { kind: 'str', value, at };
    }
    if (at.kind === 'op') {
      if (at.text === '(') {
        const value = this.expression();
        this.expect(')');
        return value;
      }
      if (at.text === '[') return this.lambda(at);
      if (at.text === '::') return this.primary();
      return this.fail(`İfade bekleniyordu, "${at.text}" bulundu.`, at);
    }
    if (at.kind === 'end') this.fail('Dosya beklenmedik biçimde bitti: bir } ya da ) eksik olabilir.', at);
    if (at.text === 'this') return { kind: 'this', at };
    if (at.text === 'true' || at.text === 'false') return { kind: 'num', value: at.text === 'true' ? 1 : 0, type: BOOL, at };
    if (at.text === 'nullptr') return { kind: 'num', value: 0, type: pointer(VOID), at };
    if (NAMED_CASTS.has(at.text)) {
      this.expect('<');
      const to = this.typeId();
      this.expect('>');
      this.expect('(');
      const arg = this.expression();
      this.expect(')');
      return { kind: 'cast', to, arg, at };
    }
    this.index -= 1;
    if (this.typeAt()) {
      const type = BUILTIN.has(at.text) ? this.specifiers().type : (this.namedType() as Type);
      if (this.accept('(')) return { kind: 'construct', to: type, args: this.callArguments(')'), at };
      if (this.accept('{')) return { kind: 'construct', to: type, args: this.callArguments('}'), at };
      this.fail(`"${at.text}" bir tür adıdır; burada bir değer bekleniyordu.`, at);
    }
    this.next();
    if (this.is('::') && this.peek(1).kind === 'id') {
      this.next();
      let scope = at.text;
      let name = this.next().text;
      while (this.is('::') && this.peek(1).kind === 'id') {
        this.next();
        scope = name;
        name = this.next().text;
      }
      return { kind: 'name', name, scope, at };
    }
    return { kind: 'name', name: at.text, scope: null, at };
  }

  private lambda(at: Token): Expr {
    if (!this.is(']') && !((this.is('&') || this.is('=')) && this.is(']', 1))) this.fail('Lambda ile değişken yakalama desteklenmiyor; değişkeni genel (global) yapın ve [] kullanın.', at);
    while (!this.accept(']')) this.next();
    const { params } = this.is('(') ? this.parameters() : { params: [] };
    let ret: Type = VOID;
    if (this.accept('->')) ret = this.typeId();
    const fn: FunctionDecl = {
      name: `lambda#${this.lambdas++}`, owner: null, ret, params, variadic: false, body: null, inits: [], at, index: -1, isStatic: false, isVirtual: false, role: 'plain',
    };
    fn.body = this.functionBody(params);
    return { kind: 'lambda', fn, at };
  }
}
