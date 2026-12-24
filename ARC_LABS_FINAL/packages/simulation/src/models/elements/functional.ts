/**
 * İşlevsel eleman: bir tümdevrenin uç akımlarını uç gerilimlerinin düzgün bir işlevi olarak yazmayı sağlar.
 *
 * Çarpıcı, akım sensörü, LED çubuk sürücüsü, şarj denetleyicisi, kapı sürücüsü gibi "ileri beslemeli"
 * parçalarda her parça için ayrı bir çözücü elemanı yazmak yerine davranış tek bir işlevle verilir:
 *
 *   currents(f) {
 *     f.resistor(IN, GND, 10e3);                       // giriş direnci
 *     f.source(OUT, GND, 2.5 + 0.185 * i, 1);          // iç dirençli gerilim çıkışı
 *   }
 *
 * `Flow` yardımcıları akımı her zaman bir uçtan alıp başka bir uca verir: Kirchhoff akım yasası davranış
 * ne olursa olsun korunur, güç hesabı da uç akımlarından doğrudan çıkar. Jacobian ileri farkla bulunur;
 * artık (residual) kesin değerdir, bu yüzden yakınsayan çözüm ileri farkın adımından etkilenmez.
 *
 * İşlev, Newton–Raphson yakınsasın diye süreksiz olmamalıdır: `if` yerine `smoothStep`, `softplus` ve
 * `Flow` içindeki yumuşatılmış yardımcılar kullanılır. Gerçekten ayrık olan davranış (kilit, histerezis,
 * osilatör) `update` + `margins` + `Ramp` ile verilir.
 */

import type { ComponentVisualState, ParameterMap } from '../../shared/types.ts';
import type {
  AcLoadContext,
  AcceptContext,
  AnalogElement,
  ComponentDescription,
  ElementProbe,
  EventContext,
  LoadContext,
  SetupContext,
  TransientInitContext,
} from '../../solver/circuit.ts';
import { TerminalStamp } from './stamping.ts';

/* ------------------------------------------------------------------ */
/* Düzgün yardımcılar                                                    */
/* ------------------------------------------------------------------ */

/** max(0, x) için düzgün yaklaşım; geçiş genişliği `width`. */
export function softplus(x: number, width = 1): number {
  const z = x / width;
  // Bu sınırdan sonra düzeltme, sayının son basamağından küçüktür.
  if (z > 40) return x;
  if (z < -40) return 0;
  return width * Math.log1p(Math.exp(z));
}

/** 0 → 1 düzgün basamak; x = 0'da 0,5, yaklaşık ±2·width'te tamamlanır. */
export function smoothStep(x: number, width = 1): number {
  return 0.5 * (1 + Math.tanh(x / width));
}

/** `low … high` aralığına düzgün kırpma. */
export function smoothClamp(x: number, low: number, high: number, width: number): number {
  if (high <= low) return low;
  return low + softplus(x - low, width) - softplus(x - high, width);
}

/* ------------------------------------------------------------------ */
/* Rampa                                                                 */
/* ------------------------------------------------------------------ */

/** Ayrık durum değişince bir büyüklüğü sonlu sürede yeni değerine taşır (0 → 1 vb.). */
export class Ramp {
  readonly seconds: number;
  private from: number;
  private to: number;
  private startTime = 0;
  private endTime = 0;

  constructor(seconds: number, initial = 0) {
    this.seconds = seconds;
    this.from = initial;
    this.to = initial;
  }

  /** Hedefi değiştirir; hedef zaten buysa false. */
  go(target: number, time: number, immediate = false): boolean {
    if (target === this.to) return false;
    const now = this.at(time);
    this.to = target;
    if (immediate || this.seconds <= 0) {
      this.from = target;
      this.startTime = this.endTime = time;
    } else {
      this.from = now;
      this.startTime = time;
      this.endTime = time + this.seconds;
    }
    return true;
  }

  at(time: number): number {
    if (time >= this.endTime) return this.to;
    if (time <= this.startTime) return this.from;
    return this.from + ((this.to - this.from) * (time - this.startTime)) / (this.endTime - this.startTime);
  }

  /** Rampayı hedefinde bitirir (DC çözümü ve zaman analizinin başlangıcı). */
  settle(): void {
    this.from = this.to;
    this.startTime = this.endTime = 0;
  }

  get target(): number {
    return this.to;
  }

  get end(): number {
    return this.endTime;
  }
}

/* ------------------------------------------------------------------ */
/* Histerezisli anahtar                                                  */
/* ------------------------------------------------------------------ */

export interface ToggleOptions {
  /** Kapalıyken pozitif olunca açılmaya karar verilen fark. */
  rise(volts: Float64Array): number;
  /** Açıkken pozitif olunca kapanmaya karar verilen fark. */
  fall(volts: Float64Array): number;
  /** Çıkışın geçiş süresi (s). */
  seconds: number;
  /** Karardan geçişin başlamasına kadar gecikme (s). */
  delayOn?: number;
  delayOff?: number;
  initial?: 0 | 1;
}

/**
 * İki eşikli (histerezisli), gecikmeli ayrık durum: karşılaştırıcı, kilit, düşük gerilim kilidi.
 * `ramp` 0 (kapalı) ile 1 (açık) arasında sonlu sürede geçer ve `Flow.level(ramp)` ile okunur.
 */
export class Toggle {
  readonly ramp: Ramp;
  private readonly options: ToggleOptions;
  private pendingAt = Number.POSITIVE_INFINITY;

  constructor(options: ToggleOptions) {
    this.options = options;
    this.ramp = new Ramp(options.seconds, options.initial ?? 0);
  }

  get on(): boolean {
    return this.ramp.target === 1;
  }

  margin(volts: Float64Array): number {
    return this.on ? this.options.fall(volts) : this.options.rise(volts);
  }

  update(volts: Float64Array, time: number, immediate: boolean): boolean {
    if (this.margin(volts) <= 0) {
      this.pendingAt = Number.POSITIVE_INFINITY;
      return false;
    }
    const delay = (this.on ? this.options.delayOff : this.options.delayOn) ?? 0;
    if (!immediate && delay > 0) {
      if (this.pendingAt === Number.POSITIVE_INFINITY) this.pendingAt = time + delay;
      if (time < this.pendingAt * (1 - 1e-12)) return false;
    }
    this.pendingAt = Number.POSITIVE_INFINITY;
    return this.ramp.go(this.on ? 0 : 1, time, immediate);
  }

  nextBreakpoint(time: number): number {
    return this.pendingAt > time ? this.pendingAt : Number.POSITIVE_INFINITY;
  }
}

/** Birden çok `Toggle` için `FunctionalBehavior` alanları: `{ ...toggling([a, b]), currents(f) { … } }`. */
export function toggling(toggles: readonly Toggle[]): Pick<FunctionalBehavior, 'update' | 'margins' | 'ramps' | 'nextBreakpoint'> {
  return {
    ramps: toggles.map((toggle) => toggle.ramp),
    update(volts, time, immediate) {
      let changed = false;
      for (const toggle of toggles) if (toggle.update(volts, time, immediate)) changed = true;
      return changed;
    },
    margins(volts, out) {
      for (const toggle of toggles) out.push(toggle.margin(volts));
    },
    nextBreakpoint(time) {
      let next = Number.POSITIVE_INFINITY;
      for (const toggle of toggles) next = Math.min(next, toggle.nextBreakpoint(time));
      return next;
    },
  };
}

/* ------------------------------------------------------------------ */
/* Görünen parlaklık                                                     */
/* ------------------------------------------------------------------ */

/**
 * Göz gibi ortalama alan parlaklık. Taramalı göstergelerde (LED matrisi, çok haneli 7 segment) LED'ler
 * sırayla yanar; kullanıcının gördüğü, anlık akım değil son birkaç taramanın ortalamasıdır.
 */
export class Glow {
  readonly levels: Float64Array;
  private readonly seconds: number;
  private elapsed = 0;

  constructor(count: number, seconds = 15e-3) {
    this.levels = new Float64Array(count);
    this.seconds = seconds;
  }

  /** DC çözümü ve analiz başlangıcı: ortalama yerine anlık değer. */
  settle(instant: ArrayLike<number>): void {
    this.levels.set(instant);
    this.elapsed = 0;
  }

  /** `dt` süren adımda ölçülen anlık parlaklıklar. İlk pencere dolana kadar düz ortalama alınır. */
  follow(instant: ArrayLike<number>, dt: number): void {
    if (dt <= 0) return;
    this.elapsed += dt;
    const share = Math.max(1 - Math.exp(-dt / this.seconds), Math.min(1, dt / this.elapsed));
    for (let k = 0; k < this.levels.length; k++) {
      const level = this.levels[k] as number;
      this.levels[k] = level + share * ((instant[k] as number) - level);
    }
  }
}

/* ------------------------------------------------------------------ */
/* Akım yazıcı                                                           */
/* ------------------------------------------------------------------ */

const LEAK = 1e-12;

/** Davranış işlevinin uç gerilimlerini okuduğu ve uç akımlarını yazdığı yüzey. */
export class Flow {
  readonly volts: Float64Array;
  /** Uçtan elemanın İÇİNE giren akımlar. */
  readonly amps: Float64Array;
  time = 0;
  /** true: DC çözümü; rampalar hedefinde sayılır. */
  settled = true;

  constructor(size: number) {
    this.volts = new Float64Array(size);
    this.amps = new Float64Array(size);
  }

  /** Uç gerilimi (`b` verilirse a − b). */
  v(a: number, b = -1): number {
    return b < 0 ? (this.volts[a] as number) : (this.volts[a] as number) - (this.volts[b] as number);
  }

  /** Rampanın şu anki değeri. */
  level(ramp: Ramp): number {
    return this.settled ? ramp.target : ramp.at(this.time);
  }

  /** `from` ucundan girip `to` ucundan çıkan akım. */
  flow(from: number, to: number, amps: number): void {
    this.amps[from] = (this.amps[from] as number) + amps;
    this.amps[to] = (this.amps[to] as number) - amps;
  }

  resistor(a: number, b: number, ohms: number): number {
    const amps = this.v(a, b) / ohms;
    this.flow(a, b, amps);
    return amps;
  }

  /** `reference` ucuna göre `volts` gerilimli, `ohms` iç dirençli kaynak; dönen değer çıkıştan verilen akımdır. */
  source(out: number, reference: number, volts: number, ohms: number, limit = Number.POSITIVE_INFINITY): number {
    const amps = this.limited((volts - this.v(out, reference)) / ohms, limit);
    this.flow(reference, out, amps);
    return amps;
  }

  /**
   * Raylardan beslenen çıkış katı: `volts` (low'a göre) gerilimine `ohms` üzerinden sürer. Verilen akım
   * üst raydan, çekilen akım alt raya gider. Hedef gerilim raylar arasında tutulmalıdır.
   */
  drive(out: number, low: number, high: number, volts: number, ohms: number, limit = Number.POSITIVE_INFINITY): number {
    const amps = this.limited((volts - this.v(out, low)) / ohms, limit);
    const sourced = softplus(amps, 1e-6);
    this.flow(high, out, sourced);
    this.flow(low, out, amps - sourced);
    return amps;
  }

  private limited(amps: number, limit: number): number {
    return limit === Number.POSITIVE_INFINITY ? amps : limit * Math.tanh(amps / limit);
  }

  /** Denetimli anahtar: `on` 0 (açık) … 1 (iletimde). */
  switch(a: number, b: number, on: number, onOhms: number, offOhms = 1e9): number {
    const amps = (on / onOhms + 1 / offOhms) * this.v(a, b);
    this.flow(a, b, amps);
    return amps;
  }

  /** Eşik gerilimi ve iç direnci olan tek yönlü iletim (gövde diyodu, kenetleme). */
  diode(anode: number, cathode: number, drop: number, ohms: number, width = 0.03): number {
    const amps = softplus(this.v(anode, cathode) - drop, width) / ohms + LEAK * this.v(anode, cathode);
    this.flow(anode, cathode, amps);
    return amps;
  }

  /** Beslemeden çekilen sabit akım; gerilim sıfıra inerken düzgünce kesilir, ters gerilimde akım yoktur. */
  load(supply: number, ground: number, amps: number, knee = 0.5): void {
    if (amps === 0) return;
    this.flow(supply, ground, amps * Math.tanh(softplus(this.v(supply, ground), knee / 4) / knee));
  }

  clear(): void {
    this.amps.fill(0);
  }
}

/* ------------------------------------------------------------------ */
/* Davranış arayüzü                                                      */
/* ------------------------------------------------------------------ */

export type ElementState = Record<string, string | number | boolean>;

export interface FunctionalBehavior {
  /** Uç akımlarını yazar. Aynı gerilim, zaman ve ayrık durum için hep aynı sonucu vermelidir. */
  currents(f: Flow): void;
  /**
   * Ayrık durumu kabul edilen noktaya göre günceller; değiştiyse true döner. `immediate` DC çözümünde
   * true'dur (rampalar beklemeden hedefine gider).
   */
  update?(volts: Float64Array, time: number, immediate: boolean): boolean;
  /** Ayrık durum DC çözümünde değiştirilmez (osilatör gibi sürekli hâli olmayan parçalar). */
  frozenInDc?: boolean;
  /**
   * Durum geçişlerini belirleyen karşılaştırma farkları. Bir farkın işareti adım içinde değişirse adım
   * o ana kısaltılır. Yalnızca şu anki durumdan çıkışa yol açan farklar yazılmalıdır.
   */
  margins?(volts: Float64Array, out: number[]): void;
  ramps?: readonly Ramp[];
  nextBreakpoint?(time: number): number;
  maxTimeStep?(): number;
  /** Zaman analizi başlarken bir kez. */
  start?(volts: Float64Array): void;
  /** Kabul edilen her adım (tümlev gerektiren iç büyüklükler için). */
  accept?(volts: Float64Array, time: number, dt: number): void;
  quantities?(volts: Float64Array, time: number): Record<string, number>;
  state?(volts: Float64Array, time: number): ElementState;
  /** Bileşenin görünen durumu (LED parlaklığı, segmentler, ekran). */
  visual?(volts: Float64Array, time: number): ComponentVisualState;
  /** Kullanıcının canlı değiştirdiği ayar; devre davranışı değiştiyse true. */
  setState?(state: ParameterMap, time: number): boolean;
}

export interface FunctionalOptions {
  dcPairs?: readonly (readonly [number, number])[];
  dcGrounded?: readonly number[];
}

const STEP = 1e-6;
/** Bir zaman adımının kaç yinelemesinde eldeki Jacobian yeniden kullanılabilir. */
const REUSE_ITERATIONS = 3;

export class FunctionalElement implements AnalogElement {
  readonly id: string;
  readonly componentId: string;
  readonly kind: string;
  readonly nodes: number[];
  readonly pins: (string | null)[];
  readonly branchCount = 0;
  branchIndex = -1;
  readonly nonlinear = true;
  readonly dcPairs?: readonly (readonly [number, number])[];
  readonly dcGrounded?: readonly number[];
  readonly behavior: FunctionalBehavior;
  private readonly flow: Flow;
  private readonly stamp: TerminalStamp;
  private readonly before: number[] = [];
  private readonly after: number[] = [];
  private lastTime = 0;
  /** Son Jacobian'ın hesaplandığı nokta: gerilimler ve o noktadaki akımlar. */
  private readonly baseVolts: Float64Array;
  private readonly baseAmps: Float64Array;
  private linearized = false;

  constructor(
    id: string,
    componentId: string,
    kind: string,
    nodes: readonly number[],
    pins: readonly (string | null)[],
    behavior: FunctionalBehavior,
    options: FunctionalOptions = {},
  ) {
    this.id = id;
    this.componentId = componentId;
    this.kind = kind;
    this.nodes = nodes.slice();
    this.pins = pins.slice();
    this.behavior = behavior;
    this.flow = new Flow(nodes.length);
    this.stamp = new TerminalStamp(nodes.length);
    this.baseVolts = new Float64Array(nodes.length);
    this.baseAmps = new Float64Array(nodes.length);
    if (options.dcPairs) this.dcPairs = options.dcPairs;
    if (options.dcGrounded) this.dcGrounded = options.dcGrounded;
  }

  setup(ctx: SetupContext): void {
    this.stamp.setupNodes(ctx, this.nodes);
  }

  private read(x: Float64Array): Float64Array {
    const { volts } = this.flow;
    for (let k = 0; k < volts.length; k++) volts[k] = this.stamp.value(x, k);
    return volts;
  }

  /**
   * Eldeki Jacobian yeni noktada da geçerli mi: eski noktadan onunla kestirilen akımlar, işlevin verdiği
   * kesin akımlara uyuyorsa geçerlidir. İleri fark her uç için işlevi bir kez daha çalıştırır; çok uçlu
   * parçalarda (motor sürücüsü, gösterge) sürenin çoğu ona gider. Artık her zaman kesin hesaplandığından
   * yakınsanan çözüm bundan etkilenmez.
   */
  private stillLinear(volts: Float64Array): boolean {
    if (!this.linearized) return false;
    const { stamp, baseVolts, baseAmps } = this;
    const size = volts.length;
    for (let row = 0; row < size; row++) {
      let expected = baseAmps[row] as number;
      for (let column = 0; column < size; column++) expected += (stamp.j[row * size + column] as number) * ((volts[column] as number) - (baseVolts[column] as number));
      const actual = stamp.f[row] as number;
      // Her uç kendi akımıyla ölçülür: besleme ucunun önemsiz sapması, yüksek dirençli bir girişte volt eder.
      if (!(Math.abs(actual - expected) <= 1e-3 * Math.abs(actual) + 1e-12)) return false;
    }
    return true;
  }

  /** Artığı ve ileri fark Jacobian'ını hesaplar. */
  private linearize(x: Float64Array, time: number, settled: boolean, jacobian: boolean, reuse = false): void {
    const { flow, stamp, behavior } = this;
    const size = this.nodes.length;
    const volts = this.read(x);
    flow.time = time;
    flow.settled = settled;
    flow.clear();
    behavior.currents(flow);
    stamp.f.set(flow.amps);
    if (!jacobian || (reuse && this.stillLinear(volts))) return;
    this.linearized = true;
    this.baseVolts.set(volts);
    this.baseAmps.set(stamp.f);
    for (let column = 0; column < size; column++) {
      const value = volts[column] as number;
      const h = STEP * Math.max(1, Math.abs(value));
      volts[column] = value + h;
      flow.clear();
      behavior.currents(flow);
      volts[column] = value;
      for (let row = 0; row < size; row++) {
        stamp.j[row * size + column] = ((flow.amps[row] as number) - (stamp.f[row] as number)) / h;
      }
    }
  }

  load(ctx: LoadContext): void {
    this.linearize(ctx.x, ctx.time, ctx.mode === 'dc', true, ctx.reuse === true && ctx.iteration < REUSE_ITERATIONS);
    this.stamp.stamp(ctx);
  }

  loadAc(ctx: AcLoadContext): void {
    this.stamp.stampAcReal(ctx);
  }

  initTransient(ctx: TransientInitContext): void {
    for (const ramp of this.behavior.ramps ?? []) ramp.settle();
    this.lastTime = 0;
    this.behavior.start?.(this.read(ctx.x));
  }

  accept(ctx: AcceptContext): void {
    this.lastTime = ctx.time;
    if (ctx.mode === 'tran') this.behavior.accept?.(this.read(ctx.x), ctx.time, ctx.dt);
  }

  commit(ctx: AcceptContext): void {
    if (ctx.mode !== 'tran' || this.behavior.update === undefined) return;
    if (this.behavior.update(this.read(ctx.x), ctx.time, false)) ctx.discontinuity = true;
  }

  dcStateUpdate(x: Float64Array): boolean {
    if (this.behavior.frozenInDc === true || this.behavior.update === undefined) return false;
    return this.behavior.update(this.read(x), 0, true);
  }

  checkEvent(ctx: EventContext): number {
    const { behavior, before, after } = this;
    if (behavior.margins === undefined) return 2;
    before.length = 0;
    after.length = 0;
    behavior.margins(this.read(ctx.xPrevious), before);
    behavior.margins(this.read(ctx.x), after);
    let fraction = 2;
    for (let k = 0; k < before.length; k++) {
      const a = before[k] as number;
      const b = after[k] as number;
      if (a === b || a === 0 || Math.sign(a) === Math.sign(b)) continue;
      fraction = Math.min(fraction, Math.max(1e-3, a / (a - b)));
    }
    return fraction;
  }

  nextBreakpoint(time: number): number {
    let next = this.behavior.nextBreakpoint?.(time) ?? Number.POSITIVE_INFINITY;
    for (const ramp of this.behavior.ramps ?? []) if (ramp.end > time) next = Math.min(next, ramp.end);
    return next;
  }

  maxTimeStep(): number {
    let step = this.behavior.maxTimeStep?.() ?? Number.POSITIVE_INFINITY;
    for (const ramp of this.behavior.ramps ?? []) if (this.lastTime < ramp.end) step = Math.min(step, ramp.seconds / 4);
    return step;
  }

  setComponentState(state: ParameterMap, time: number): boolean {
    return this.behavior.setState?.(state, time) ?? false;
  }

  describeComponent(x: Float64Array, time: number): ComponentDescription {
    const volts = this.read(x);
    const state = this.behavior.state?.(volts, time);
    const visual = this.behavior.visual?.(volts, time);
    return { ...(state === undefined ? {} : { state }), ...(visual === undefined ? {} : { visual }) };
  }

  probe(x: Float64Array, time: number): ElementProbe {
    this.linearize(x, time, false, false);
    const currents = Array.from(this.stamp.f);
    let power = 0;
    for (let k = 0; k < currents.length; k++) power += (currents[k] as number) * this.stamp.value(x, k);
    const quantities = this.behavior.quantities?.(this.read(x), time);
    return quantities === undefined ? { currents, power } : { currents, power, quantities };
  }
}
