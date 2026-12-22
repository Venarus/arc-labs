/** Dil sınamalarının koşucusu: kaynağı derler, çalıştırır ve out(…) ile yazılan metinleri döner. */

import { checkSketch, compileSketch } from '../../src/sketch/compile.ts';
import type { SketchTarget } from '../../src/sketch/compile.ts';
import { printable } from '../../src/sketch/core.ts';
import { Pending } from '../../src/sketch/runtime.ts';
import type { Architecture } from '../../src/sketch/types.ts';
import { Machine } from '../../src/sketch/vm.ts';

export const AVR: Architecture = { intSize: 2, pointerSize: 2, doubleSize: 4 };
export const ARM: Architecture = { intSize: 4, pointerSize: 4, doubleSize: 8 };

interface Host {
  lines: string[];
  stopped: boolean;
}

function target(arch: Architecture): SketchTarget {
  return {
    id: `dil-${arch.intSize}-${arch.doubleSize}`,
    arch,
    defines: { TEST: '1' },
    prelude: `
void out(any value);
void stop();
void pause(unsigned long us);
int waited(unsigned long us, int value);
enum { D2 = 2, D3 = 3 };
`,
    natives: {
      serialEventPending: () => 0,
      endOfLoop: () => 0,
      out: (vm, args, site) => {
        (vm.host as Host).lines.push(printable(vm, args[0], site.types[0]));
        return 0;
      },
      stop: (vm) => {
        (vm.host as Host).stopped = true;
        return new Pending({ until: Number.MAX_SAFE_INTEGER }, () => 0);
      },
      pause: (vm, args) => new Pending({ until: vm.time + args[0] * 1e6 }, () => 0),
      waited: (vm, args) => new Pending({ until: vm.time + args[0] * 1e6 }, () => args[1]),
    },
    libraries: [
      { headers: ['Counter.h'], source: 'class Counter { public: Counter(int start = 0) : value(start) {} int next() { return ++value; } private: int value; };' },
    ],
  };
}

export interface LanguageRun {
  readonly lines: string[];
  readonly fault: string | null;
  readonly vm: Machine;
}

export function runLanguage(source: string, arch: Architecture = AVR, limitPs = 2e12): LanguageRun {
  const program = compileSketch(source, target(arch));
  const vm = new Machine(program.compiled, { natives: program.natives, opPs: 250000, divideOps: 8 });
  const host: Host = { lines: [], stopped: false };
  vm.host = host;
  vm.reset(0);
  while (!host.stopped && vm.fault === null && vm.time < limitPs) {
    const state = vm.run(limitPs);
    if (host.stopped || state === 'halted') break;
    if (state !== 'wait' || vm.waiting === null) continue;
    vm.time = Math.max(vm.time, vm.waiting.until);
    vm.resume(false);
  }
  return { lines: host.lines, fault: vm.fault?.text ?? null, vm };
}

/** İfadeleri setup() içinde çalıştırıp çıktısını döner. */
export function lines(body: string, before = '', arch: Architecture = AVR): string[] {
  const made = runLanguage(`${before}\nvoid setup() {\n${body}\nstop();\n}\nvoid loop() {}`, arch);
  if (made.fault !== null) throw new Error(made.fault);
  return made.lines;
}

/** Derleme iletileri. */
export function problems(source: string, arch: Architecture = AVR): string[] {
  return checkSketch(source, target(arch)).map((error) => error.text);
}
