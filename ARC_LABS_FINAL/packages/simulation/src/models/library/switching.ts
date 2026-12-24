/**
 * Güç parçalarının ortak yapı taşları: eşik koşulları, yarım köprü, itme-çekme katı, akım sınırlı besleme
 * kolu ve saat. Hepsi işlevsel eleman (elements/functional.ts) içinde kullanılır:
 *
 *   element(p, 'bridge', 'h-bridge', ['vm', 'gnd', 'in1', 'in2', 'out1'], (t) => {
 *     const awake = above(t.vm, t.gnd, 2.6);
 *     const out1 = new HalfBridge(t.out1, t.gnd, t.vm, all(awake, above(t.in1, t.gnd, 1.4)), …);
 *     return { ...toggling(out1.toggles), currents: (f) => out1.currents(f) };
 *   });
 */

import { Ramp, Toggle, softplus, toggling } from '../elements/functional.ts';
import type { Flow, FunctionalBehavior, FunctionalOptions } from '../elements/functional.ts';
import type { PartBuilder } from './part.ts';

export const volt = (volts: Float64Array, a: number, b: number): number => (volts[a] as number) - (volts[b] as number);

/** min(a, b) – köşesi yuvarlatılmış. */
export const lesser = (a: number, b: number, width = 0.02): number => b - softplus(b - a, width);

/** `p.f` çağrısının uçları adıyla veren biçimi: `t.vm`, `t.out1` … */
export function element<const N extends string>(
  p: PartBuilder,
  id: string,
  kind: string,
  names: readonly N[],
  make: (t: Record<N, number>) => FunctionalBehavior,
  options: FunctionalOptions = {},
): void {
  p.f(id, kind, names, (...index) => make(Object.fromEntries(names.map((name, k) => [name, index[k]])) as Record<N, number>), options);
}

/* ------------------------------------------------------------------ */
/* Koşullar                                                              */
/* ------------------------------------------------------------------ */

/** Pozitifken doğru olan fark (V). `held`: koşul şu an sağlanmış sayılıyor; histerezis bu durumu korur. */
export type Condition = (volts: Float64Array, held: boolean) => number;

const bias = (held: boolean, hysteresis: number): number => (held ? hysteresis / 2 : -hysteresis / 2);

export const above = (a: number, b: number, threshold: number, hysteresis = 0.1): Condition =>
  (volts, held) => volt(volts, a, b) - threshold + bias(held, hysteresis);

export const below = (a: number, b: number, threshold: number, hysteresis = 0.1): Condition =>
  (volts, held) => threshold - volt(volts, a, b) + bias(held, hysteresis);

/** Eşiği beslemenin bir oranı olan giriş (CMOS). */
export const aboveShare = (a: number, ground: number, rail: number, ratio: number, hysteresis = 0.1): Condition =>
  (volts, held) => volt(volts, a, ground) - ratio * volt(volts, rail, ground) + bias(held, hysteresis);

export const all = (...conditions: readonly Condition[]): Condition =>
  (volts, held) => Math.min(...conditions.map((condition) => condition(volts, held)));

export const any = (...conditions: readonly Condition[]): Condition =>
  (volts, held) => Math.max(...conditions.map((condition) => condition(volts, held)));

export const not = (condition: Condition): Condition => (volts, held) => -condition(volts, !held);

/** `gate` açık olduğu sürece `condition`, kapalıyken yanlış. */
export const gated = (gate: Toggle, condition: Condition): Condition => (volts, held) => (gate.on ? condition(volts, held) : -1);

/** Koşulu izleyen anahtar. */
export function follow(condition: Condition, seconds: number, delayOn = 0, delayOff = 0): Toggle {
  return new Toggle({ rise: (volts) => condition(volts, false), fall: (volts) => -condition(volts, true), seconds, delayOn, delayOff });
}

/**
 * Anahtarların yanında adım sayacı, mandal gibi ek durum tutan davranış: `after` anahtarlar güncellendikten
 * sonra her kabul edilen noktada çağrılır ve ek durum değiştiyse true döner.
 */
export function supervised(
  toggles: readonly Toggle[],
  after: (volts: Float64Array, time: number, immediate: boolean) => boolean,
  ramps: readonly Ramp[] = [],
): Required<Pick<FunctionalBehavior, 'update' | 'margins' | 'ramps' | 'nextBreakpoint'>> {
  const base = toggling(toggles) as Required<Pick<FunctionalBehavior, 'update' | 'margins' | 'ramps' | 'nextBreakpoint'>>;
  return {
    ...base,
    ramps: [...base.ramps, ...ramps],
    update(volts, time, immediate) {
      const changed = base.update(volts, time, immediate);
      return after(volts, time, immediate) || changed;
    },
  };
}

/* ------------------------------------------------------------------ */
/* Çıkış katları                                                         */
/* ------------------------------------------------------------------ */

/** Anahtar: MOSFET'te yalnızca direnç, bipolar katta doyma gerilimi + direnç. */
export function conduct(f: Flow, from: number, to: number, on: number, ohms: number, drop = 0): number {
  if (drop === 0) return f.switch(from, to, on, ohms);
  const amps = on === 0 ? 0 : (on * softplus(f.v(from, to) - drop, 0.03)) / ohms;
  f.flow(from, to, amps);
  f.resistor(from, to, 1e9);
  return amps;
}

export interface BridgeOptions {
  /** Üst ve alt anahtarın iletim direnci (Ω). */
  highOhms: number;
  lowOhms: number;
  /** Üst ve alt anahtarın doyma gerilimi (V); MOSFET'te 0. */
  highDrop?: number;
  lowDrop?: number;
  /** Serbest geçiş (gövde) diyodunun gerilim düşümü (V). */
  diodeDrop?: number;
  seconds?: number;
  /** Bir anahtar kapandıktan sonra diğerinin açılmasına kadar geçen süre (s). */
  deadTime?: number;
}

/** İki anahtarı ayrı koşullarla sürülen yarım köprü: ikisi de kapalıyken çıkış boştadır. */
export class HalfBridge {
  readonly up: Toggle;
  readonly down: Toggle;
  private readonly out: number;
  private readonly low: number;
  private readonly high: number;
  private readonly options: BridgeOptions;

  constructor(out: number, low: number, high: number, up: Condition, down: Condition, options: BridgeOptions) {
    this.out = out;
    this.low = low;
    this.high = high;
    this.options = options;
    const { seconds = 100e-9, deadTime = 200e-9 } = options;
    this.up = follow(up, seconds, deadTime);
    this.down = follow(down, seconds, deadTime);
  }

  get toggles(): Toggle[] {
    return [this.up, this.down];
  }

  get level(): 'high' | 'low' | 'off' {
    return this.up.on ? 'high' : this.down.on ? 'low' : 'off';
  }

  currents(f: Flow): void {
    const { out, low, high, options } = this;
    const { highOhms, lowOhms, highDrop, lowDrop, diodeDrop = 0.8 } = options;
    conduct(f, high, out, f.level(this.up.ramp), highOhms, highDrop);
    conduct(f, out, low, f.level(this.down.ramp), lowOhms, lowDrop);
    f.diode(low, out, diodeDrop, 0.1);
    f.diode(out, high, diodeDrop, 0.1);
  }
}

export interface PushPullOptions {
  highOhms: number;
  lowOhms: number;
  highDrop?: number;
  lowDrop?: number;
  seconds?: number;
  delayOn?: number;
  delayOff?: number;
}

/** Tek koşullu itme-çekme katı: koşul doğruyken üst raya, değilken alt raya bağlı. */
export class PushPull {
  readonly output: Toggle;
  private readonly out: number;
  private readonly low: number;
  private readonly high: number;
  private readonly options: PushPullOptions;

  constructor(out: number, low: number, high: number, condition: Condition, options: PushPullOptions) {
    this.out = out;
    this.low = low;
    this.high = high;
    this.options = options;
    this.output = follow(condition, options.seconds ?? 20e-9, options.delayOn, options.delayOff);
  }

  currents(f: Flow): void {
    const { out, low, high, options } = this;
    // Önce bir anahtar kapanır, sonra öbürü açılır: raylar arasında kısa devre akımı geçmez. Geçiş
    // sürerken çıkışı ara bir gerilim kaynağı taşır; yoksa yüksüz çıkış tam ortada tanımsız kalır.
    const level = f.level(this.output.ramp);
    const passing = 1 - Math.abs(2 * level - 1);
    conduct(f, high, out, Math.max(0, 2 * level - 1), options.highOhms, options.highDrop);
    conduct(f, out, low, Math.max(0, 1 - 2 * level), options.lowOhms, options.lowDrop);
    if (passing > 0) f.drive(out, low, high, f.v(high, low) * level, Math.max(options.highOhms, options.lowOhms) / passing);
    f.diode(low, out, 0.7, 1);
    f.diode(out, high, 0.7, 1);
  }
}

/* ------------------------------------------------------------------ */
/* Besleme kolu                                                          */
/* ------------------------------------------------------------------ */

/** İki uç arasındaki gerilimi okuyan işlev: eleman yazarken `f.v`, durum denetiminde uç gerilimleri. */
export type Between = (a: number, b: number) => number;

/**
 * Besleme kolu. Yalnızca akım verir: çıkış anma geriliminin üstüne çekilirse geri akım almaz.
 * Akım sınırı aşılınca kol "sınırlı" duruma geçer (çoklu sigorta, düzenleyicinin akım sınırı) ve yük
 * hafifleyince kendiliğinden döner. İki durumun her biri tek başına düzgün bir eğri olduğu için çözücü
 * zorlanmaz.
 */
export class Feed {
  readonly limited: Toggle;
  private readonly from: number;
  private readonly out: number;
  private readonly ground: number;
  private readonly wanted: (v: Between) => number;
  private readonly limit: (v: Between) => number;

  constructor(from: number, out: number, ground: number, target: (v: Between) => number, ohms: number, limit: number | ((v: Between) => number)) {
    this.from = from;
    this.out = out;
    this.ground = ground;
    this.limit = typeof limit === 'number' ? () => limit : limit;
    this.wanted = (v) => softplus((target(v) - v(out, ground)) / ohms, 2e-3 / ohms);
    const read = (volts: Float64Array): Between => (a, b) => volt(volts, a, b);
    this.limited = new Toggle({
      rise: (volts) => this.wanted(read(volts)) - this.limit(read(volts)),
      fall: (volts) => 0.5 * this.limit(read(volts)) - this.wanted(read(volts)),
      seconds: 1e-6,
    });
  }

  /** Verilen akım (A). */
  currents(f: Flow): number {
    const read: Between = (a, b) => f.v(a, b);
    const wanted = this.wanted(read);
    const share = f.level(this.limited.ramp);
    const limit = Math.max(this.limit(read), 1e-9);
    const amps = share === 0 ? wanted : (1 - share) * wanted + share * limit * Math.tanh((2 * wanted) / limit);
    f.flow(this.from, this.out, amps);
    // Kapalıyken de çıkış düğümünün toprağa bir yolu kalır (geri besleme dirençleri).
    f.resistor(this.out, this.ground, 1e6);
    return amps;
  }
}

/* ------------------------------------------------------------------ */
/* Saat                                                                  */
/* ------------------------------------------------------------------ */

/** Sabit frekanslı saat: her yarım periyotta 0 ↔ 1 değişen rampa. */
export class Clock {
  readonly ramp: Ramp;
  private readonly half: number;
  private next: number;

  constructor(frequency: number, seconds: number) {
    this.half = 0.5 / frequency;
    this.next = this.half;
    this.ramp = new Ramp(seconds);
  }

  update(time: number): boolean {
    if (time < this.next * (1 - 1e-12)) return false;
    this.next += this.half * Math.max(1, Math.ceil((time - this.next) / this.half));
    if (this.next <= time) this.next += this.half;
    return this.ramp.go(1 - this.ramp.target, time);
  }

  nextBreakpoint(): number {
    return this.next;
  }
}
