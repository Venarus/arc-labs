/** Python programında satırda durma, adım adım ilerleme ve değişkenler; C++ hata ayıklayıcısıyla aynı iletiler. */

import { readRequest } from '../sketch/debugger.ts';
import type { DebugAction, DebugReport, DebugValue, ProgramDebugger } from '../sketch/debugger.ts';
import type { Code } from './compiler.ts';
import { Bound, Class, Float, Func, isNumber, Module, Native, repr, toNumber, typeName } from './objects.ts';
import type { Value } from './objects.ts';
import type { PythonMachine } from './vm.ts';

const MAX_VARIABLES = 80;
const MAX_TEXT = 120;

/** Kaynakta bir deyimin başladığı bütün satırlar. */
function startLines(code: Code): Set<number> {
  const lines = new Set<number>();
  const visit = (one: Code): void => {
    one.starts.forEach((starts, at) => starts && lines.add(one.lines[at] as number));
    for (const value of one.consts) if (typeof value === 'object' && value !== null && 'code' in value && 'sources' in value) visit((value as { code: Code }).code);
  };
  visit(code);
  return lines;
}

export class PythonDebugger implements ProgramDebugger {
  halted = false;
  private readonly machine: PythonMachine;
  private readonly lines: readonly number[];
  private text = '';
  private watching = false;
  private serial = 0;
  private stops: ReadonlySet<number> = new Set();
  private mode: DebugAction = 'continue';
  private origin = { line: 0, depth: 0 };
  private leaving = false;

  constructor(machine: PythonMachine) {
    this.machine = machine;
    this.lines = [...startLines(machine.program)].sort((a, b) => a - b);
  }

  take(text: string): void {
    if (text === this.text) return;
    this.text = text;
    const request = readRequest(text);
    this.watching = request !== null;
    if (request === null) {
      this.stops = new Set();
      this.go('continue');
      return;
    }
    // Kod olmayan satıra konan nokta sonraki satıra kayar.
    this.stops = new Set(request.lines.flatMap((line) => this.lines.find((known) => known >= line) ?? []));
    const serial = request.serial ?? 0;
    if (request.action !== undefined && serial !== this.serial) this.go(request.action);
    else this.arm();
    this.serial = serial;
  }

  private go(action: DebugAction): void {
    this.mode = !this.halted && action !== 'continue' ? 'pause' : action;
    this.origin = { line: this.halted ? this.machine.line : 0, depth: this.machine.userFrames().length };
    if (this.halted && action !== 'pause') {
      this.halted = false;
      this.leaving = true;
    }
    this.arm();
  }

  private arm(): void {
    this.machine.breaks = this.mode === 'continue' && this.stops.size === 0 ? null : (line) => this.wants(line);
  }

  private wants(line: number): boolean {
    if (this.stops.has(line)) return true;
    if (this.mode === 'continue') return false;
    if (this.mode === 'pause' || this.mode === 'step') return true;
    const depth = this.machine.userFrames().length;
    return this.mode === 'out' ? depth < this.origin.depth : depth <= this.origin.depth;
  }

  run(limitPs: number): void {
    const leave = this.leaving;
    this.leaving = false;
    if (this.halted || this.machine.run(limitPs, leave) !== 'break') return;
    this.halted = true;
    this.mode = 'continue';
    this.arm();
  }

  rewound(): void {
    // Bu makine geri sarılmaz.
  }
  get leaves(): boolean {
    return this.leaving;
  }
  reset(): void {
    this.halted = false;
    this.leaving = false;
    if (this.mode !== 'continue') this.mode = 'pause';
    this.arm();
  }

  report(): string | null {
    if (!this.watching) return null;
    const frames = this.machine.userFrames();
    const variables: DebugValue[] = [];
    const add = (name: string, value: Value, scope: DebugValue['scope']): void => {
      if (variables.length >= MAX_VARIABLES || name.startsWith('__') || value instanceof Module || value instanceof Func || value instanceof Native || value instanceof Class || value instanceof Bound) return;
      const text = value instanceof Float ? repr(value) : repr(value);
      const number = isNumber(value) ? toNumber(value) : Number.NaN;
      variables.push({ name, type: typeName(value), text: text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text, scope, ...(Number.isFinite(number) ? { number } : {}) });
    };
    for (const [name, value] of frames[0]?.locals ?? []) add(name, value, 'local');
    for (const [name, value] of this.machine.globals) add(name, value, 'global');
    const report: DebugReport = {
      halted: this.halted,
      waiting: this.machine.waiting !== null,
      line: frames[0]?.line ?? 0,
      calls: frames.map((frame) => frame.name),
      stops: [...this.stops].sort((a, b) => a - b),
      variables,
      serial: this.serial,
    };
    return JSON.stringify(report);
  }
}
