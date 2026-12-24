/**
 * Kod hata ayıklayıcısı: satırda durma, adım adım ilerleme ve değişkenlerin değerleri.
 *
 * Gerçek karttaki donanım hata ayıklayıcısı (debugWIRE, SWD) gibi çalışır: program bir satırda durduğunda
 * çekirdek ve sayaçları durur, devrenin geri kalanı çalışmayı sürdürür. Komutlar kartın `debug` durum
 * alanıyla gelir, sonuç aynı adla geri verilir; ikisi de JSON metnidir.
 */

import type { DebugVariable } from './compiler.ts';
import type { Frame, Machine } from './vm.ts';
import { elementOf, slotsOf, typeName } from './types.ts';
import type { Type } from './types.ts';

export type DebugAction = 'continue' | 'step' | 'over' | 'out' | 'pause';

/** Uygulamadan karta: durma noktaları ve son komut. Aynı `serial` ikinci kez yürütülmez. */
export interface DebugRequest {
  readonly lines: readonly number[];
  readonly action?: DebugAction;
  readonly serial?: number;
}

export interface DebugValue {
  readonly name: string;
  readonly type: string;
  readonly text: string;
  /** Sayısal değer (grafik için); sayı olmayan değişkende yoktur. */
  readonly number?: number;
  readonly scope: 'local' | 'global';
}

/** Karttan uygulamaya: programın durumu ve değişkenleri. */
export interface DebugReport {
  readonly halted: boolean;
  /** Program bir beklemenin (delay, Serial okuma) içinde. */
  readonly waiting: boolean;
  /** Kullanıcı kodunda bulunulan satır. */
  readonly line: number;
  /** Çağrı zincirindeki kullanıcı işlevleri, içtekinden dışarıya. */
  readonly calls: readonly string[];
  /** Durma noktasının yerleştiği satırlar: kod olmayan satıra konan nokta sonraki satıra kayar. */
  readonly stops: readonly number[];
  readonly variables: readonly DebugValue[];
  readonly serial: number;
}

interface Stop {
  readonly pc: number;
  readonly line: number;
}

const MAX_VARIABLES = 80;
const MAX_ITEMS = 12;
const MAX_TEXT = 60;

/** Kartın hata ayıklayıcıdan beklediği; C++ ve Python programlarının ayrı ayrıdır. */
export interface ProgramDebugger {
  readonly halted: boolean;
  /** Program üzerinde durulan noktayı geçmek üzere (kopya alınırken saklanır). */
  readonly leaves: boolean;
  take(text: string): void;
  run(limitPs: number): void;
  rewound(left: boolean): void;
  reset(): void;
  report(): string | null;
}

export function readRequest(text: string): DebugRequest | null {
  try {
    const value = JSON.parse(text) as Partial<DebugRequest> | null;
    if (value === null || typeof value !== 'object') return null;
    const lines = Array.isArray(value.lines) ? value.lines.filter((line): line is number => Number.isInteger(line) && line > 0) : [];
    return { lines, ...(value.action === undefined ? {} : { action: value.action }), serial: typeof value.serial === 'number' ? value.serial : 0 };
  } catch {
    return null;
  }
}

export class SketchDebugger implements ProgramDebugger {
  halted = false;
  private readonly machine: Machine;
  private readonly all: readonly Stop[];
  private readonly byPc: ReadonlyMap<number, Stop>;
  private text = '';
  private watching = false;
  private serial = 0;
  private breakpoints: ReadonlySet<number> = new Set();
  private resolved: readonly number[] = [];
  private mode: DebugAction = 'continue';
  private origin: { line: number; pc: number; depth: number } = { line: 0, pc: 0, depth: 0 };
  private leaving = false;

  constructor(machine: Machine) {
    this.machine = machine;
    this.all = machine.program.lines.flatMap(({ pc, at }): Stop[] => (at.file === '' && at.line > 0 ? [{ pc, line: at.line }] : []));
    this.byPc = new Map(this.all.map((stop) => [stop.pc, stop]));
  }

  /** Uygulamanın son isteğini alır; değişmediyse hiçbir şey yapmaz. JSON olmayan metin izlemeyi bitirir. */
  take(text: string): void {
    if (text === this.text) return;
    this.text = text;
    const request = readRequest(text);
    this.watching = request !== null;
    if (request === null) {
      this.breakpoints = new Set();
      this.resolved = [];
      this.go('continue');
      return;
    }
    const lines = new Set(request.lines.flatMap((line) => this.lineFor(line) ?? []));
    this.resolved = [...lines].sort((a, b) => a - b);
    this.breakpoints = new Set(this.resolved.flatMap((line) => this.firstOf(line)));
    const serial = request.serial ?? 0;
    if (request.action !== undefined && serial !== this.serial) this.go(request.action);
    else this.arm();
    this.serial = serial;
  }

  /** Durma noktası konabilen satır: istenen satır ya da ondan sonraki ilk kod satırı. */
  private lineFor(line: number): number | null {
    let best: number | null = null;
    for (const stop of this.all) if (stop.line >= line && (best === null || stop.line < best)) best = stop.line;
    return best;
  }

  /** Satırın ilk konumu; döngü satırının koşulu ve artışı ayrıca durdurmaz. */
  private firstOf(line: number): number[] {
    const stops = this.all.filter((stop) => stop.line === line);
    return stops.length === 0 ? [] : [Math.min(...stops.map((stop) => stop.pc))];
  }

  private go(action: DebugAction): void {
    const frames = this.machine.frames();
    this.mode = action;
    this.origin = { line: this.halted ? this.lineAt(frames[0] as Frame) : 0, pc: this.halted ? (frames[0] as Frame).pc : -1, depth: frames.length };
    // Çalışan programda adım komutu, ilk satırda durmak demektir.
    if (!this.halted && action !== 'continue') this.mode = 'pause';
    if (this.halted && action !== 'pause') {
      this.halted = false;
      this.leaving = true;
    }
    this.arm();
  }

  private arm(): void {
    if (this.mode === 'continue') this.machine.setStops(this.breakpoints);
    else this.machine.setStops(new Set([...this.breakpoints, ...this.all.map((stop) => stop.pc)]));
  }

  /** Programı yürütür; durma koşulu sağlanınca `halted` olur ve çekirdek ilerlemez. */
  run(limitPs: number): void {
    let leave = this.leaving;
    this.leaving = false;
    while (!this.halted) {
      if (this.machine.run(limitPs, leave) !== 'break') return;
      if (this.wants((this.machine.frames()[0] as Frame).pc)) {
        this.halted = true;
        this.mode = 'continue';
        return;
      }
      leave = true;
    }
  }

  private wants(pc: number): boolean {
    if (this.breakpoints.has(pc)) return true;
    const { origin, mode } = this;
    if (mode === 'pause') return true;
    if (mode === 'continue') return false;
    const depth = this.machine.frames().length;
    if (mode === 'out') return depth < origin.depth;
    if (mode === 'over' && depth > origin.depth) return false;
    return depth !== origin.depth || (this.byPc.get(pc)?.line ?? 0) !== origin.line || pc <= origin.pc;
  }

  /** Program saklanan bir ana geri sarıldı: o andan sonra verilen durma kararı geçersizdir. */
  rewound(left: boolean): void {
    this.halted = false;
    this.leaving = left;
  }

  /** Program üzerinde durulan noktayı geçmek üzere (kopya alınırken saklanır). */
  get leaves(): boolean {
    return this.leaving;
  }

  reset(): void {
    this.halted = false;
    this.leaving = false;
    if (this.mode !== 'continue') this.mode = 'pause';
  }

  /* ------------------------------ Değişkenler ------------------------------ */

  /** İçteki kullanıcı satırı: kitaplık işlevlerinin içindeyken onu çağıran satır. */
  private lineAt(frame: Frame): number {
    return this.byPc.get(frame.pc)?.line ?? this.positionBefore(frame.pc)?.line ?? 0;
  }

  /** Konumun ait olduğu kaynak yeri; kitaplık kodunda null. */
  private positionBefore(pc: number): { line: number } | null {
    const { lines } = this.machine.program;
    let found: { file: string; line: number } | null = null;
    for (const entry of lines) {
      if (entry.pc > pc) break;
      found = entry.at;
    }
    // Satır 0: derleyicinin kendi ürettiği açılış kodu.
    return found === null || found.file !== '' || found.line === 0 ? null : found;
  }

  private nameAt(pc: number): string {
    let name = '';
    let entry = -1;
    for (const fn of this.machine.program.functions) {
      if (fn.entry <= pc && fn.entry > entry) {
        entry = fn.entry;
        name = fn.name;
      }
    }
    return name.replace(/\(.*$/, '');
  }

  report(): string | null {
    if (!this.watching) return null;
    const frames = this.machine.frames();
    // Dönüş adresi çağrıdan sonraki komuttur; bir önceki konum çağrının satırındadır.
    const inside = frames.map((frame, index) => ({ ...frame, pc: index === 0 && this.halted ? frame.pc : Math.max(0, frame.pc - 1) }));
    const own = inside.filter((frame) => this.positionBefore(frame.pc) !== null);
    const top = own[0];
    const variables: DebugValue[] = [];
    const local: DebugVariable[] = [];
    const seen = new Set<string>();
    if (top !== undefined) {
      // İçteki blokta aynı adla tanımlanan değişken dıştakini örter: sondan başa bakılır.
      for (const variable of [...this.machine.program.variables].reverse()) {
        if (variable.to === Number.POSITIVE_INFINITY || top.pc < variable.from || top.pc >= variable.to || seen.has(variable.name)) continue;
        seen.add(variable.name);
        local.unshift(variable);
      }
    }
    for (const variable of local) variables.push(this.describe(variable, top?.fp ?? 0, 'local'));
    for (const variable of this.machine.program.variables) {
      if (variables.length >= MAX_VARIABLES) break;
      if (variable.at !== 'global' || seen.has(variable.name) || (variable.kept === true && local.includes(variable))) continue;
      if (variable.kept === true && variable.to !== Number.POSITIVE_INFINITY && !this.halted) seen.add(variable.name);
      variables.push(this.describe(variable, 0, 'global'));
    }
    const report: DebugReport = {
      halted: this.halted,
      waiting: this.machine.waiting !== null,
      line: top === undefined ? 0 : this.lineAt(top),
      calls: own.map((frame) => this.nameAt(frame.pc)),
      stops: this.resolved,
      variables,
      serial: this.serial,
    };
    return JSON.stringify(report);
  }

  private describe(variable: DebugVariable, fp: number, scope: DebugValue['scope']): DebugValue {
    const address = variable.at === 'local' ? fp + variable.offset : variable.offset;
    const target = variable.type.kind === 'ref' ? variable.type.to : variable.type;
    const place = variable.type.kind === 'ref' ? (this.machine.mem[address] as number) : address;
    const raw = variable.constant ?? this.machine.mem[place];
    const base = { name: variable.name, type: typeName(variable.type), scope };
    if ((target.kind === 'int' || target.kind === 'bool' || target.kind === 'float') && typeof raw === 'number') {
      return { ...base, text: this.scalar(target, raw), ...(Number.isFinite(raw) ? { number: raw } : {}) };
    }
    return { ...base, text: this.value(target, place, 0) };
  }

  private scalar(type: Type, value: number): string {
    if (type.kind === 'bool') return value === 0 ? 'false' : 'true';
    if (type.kind === 'float') return Number.isFinite(value) ? String(Number(value.toPrecision(7))) : String(value);
    if (type.kind === 'int' && type.char === true && value >= 32 && value < 127) return `${value} '${String.fromCharCode(value)}'`;
    return String(value);
  }

  private quote(text: string): string {
    return JSON.stringify(text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text);
  }

  /** Değerin okunur yazımı. Bozuk bir işaretçi iletiyi bozmaz: programın hatası ayrıca bildirilir. */
  private value(type: Type, address: number, depth: number): string {
    const raw = this.machine.mem[address] as unknown;
    switch (type.kind) {
      case 'int':
      case 'bool':
      case 'float':
        return typeof raw === 'number' ? this.scalar(type, raw) : '?';
      case 'string':
        return this.quote(typeof raw === 'string' ? raw : '');
      case 'ptr':
        if (typeof raw !== 'number' || raw === 0) return 'NULL';
        if (type.to.kind === 'int' && type.to.char === true) return this.characters(raw, MAX_TEXT + 1);
        return type.to.kind === 'int' || type.to.kind === 'float' || type.to.kind === 'bool' ? `→ ${this.value(type.to, raw, depth + 1)}` : '→ …';
      case 'arr': {
        const item = elementOf(type);
        if (type.of === item && item.kind === 'int' && item.char === true) return this.characters(address, type.count);
        if (depth > 1) return '{…}';
        const size = slotsOf(type.of);
        const items = Array.from({ length: Math.min(type.count, MAX_ITEMS) }, (_, index) => this.value(type.of, address + index * size, depth + 1));
        return `{${items.join(', ')}${type.count > MAX_ITEMS ? ', …' : ''}}`;
      }
      case 'struct': {
        const fields = type.def.fields.filter((field) => field.type.kind !== 'handle' && !field.name.startsWith('_'));
        if (depth > 0 || fields.length === 0) return '{…}';
        return `{${fields.slice(0, 6).map((field) => `${field.name}: ${this.value(field.type, address + field.offset, depth + 1)}`).join(', ')}${fields.length > 6 ? ', …' : ''}}`;
      }
      default:
        return '…';
    }
  }

  private characters(address: number, room: number): string {
    let text = '';
    for (let at = address; at < Math.min(address + room, this.machine.mem.length); at++) {
      const code = this.machine.mem[at];
      if (typeof code !== 'number' || code === 0) break;
      text += String.fromCharCode(code & 0xff);
    }
    return this.quote(text);
  }
}
