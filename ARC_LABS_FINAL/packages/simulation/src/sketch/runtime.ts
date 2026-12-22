/**
 * Yerli (JavaScript) işlevlerin sanal makineyle anlaşması.
 *
 * Yerli işlev değerini doğrudan döner ya da `Pending` dönerek programı bekletir: beklenen an geldiğinde
 * veya izlenen bacak istenen seviyeye ulaştığında `resume` çağrılır. Birkaç kez bekleyen işlevler
 * üreteç (`function*`) olarak yazılır ve `co()` ile çalıştırılır:
 *
 *   'pulseIn': (vm, [pin, level]) => co(function* () {
 *     yield { until: vm.time + 1e12, pin, level };
 *     …
 *   }())
 */

import type { CallSite } from './compiler.ts';
import type { Machine } from './vm.ts';

/** Programın devam edeceği koşul. */
export interface Wait {
  /** Beklemenin en geç biteceği an (ps). */
  readonly until: number;
  /** Bu bacak (Arduino numarası) `level` seviyesine gelince bekleme erken biter. */
  readonly pin?: number;
  readonly level?: number;
}

export class Pending {
  readonly wait: Wait;
  /** `met`: bacak koşulu sağlandı (false: süre doldu). */
  readonly resume: (met: boolean) => unknown;

  constructor(wait: Wait, resume: (met: boolean) => unknown) {
    this.wait = wait;
    this.resume = resume;
  }
}

/** Yerli işlevin değerleri: sayı, metin (bayt dizesi), adres ya da nesne tutacağı. */
export type Values = any[];

export type Native = (vm: Machine, args: Values, site: CallSite) => unknown;

/** Bekleme noktaları olan yerli işlevi çalıştırır. */
export function co(work: Generator<Wait, unknown, boolean>): unknown {
  const step = (met: boolean): unknown => {
    const next = work.next(met);
    return next.done === true ? next.value : new Pending(next.value, step);
  };
  return step(false);
}

/** Yerli işlevin sonucu hazır olunca `use` ile işler (sonuç bekleyen bir işlem olabilir). */
export function after(value: unknown, use: (value: unknown) => unknown): unknown {
  if (!(value instanceof Pending)) return use(value);
  return new Pending(value.wait, (met) => after(value.resume(met), use));
}

/** Çalışma hatası: program durur, iletisi kaynak satırıyla birlikte gösterilir. */
export class SketchFault extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SketchFault';
  }
}

/** Kitaplık: C++ bildirimleri ve bunların yerli karşılıkları. */
export interface SketchLibrary {
  /** #include ile istenen başlık adları. */
  readonly headers: readonly string[];
  readonly source: string;
  readonly natives?: Readonly<Record<string, Native>>;
}
