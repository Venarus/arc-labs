/**
 * Karma sinyal köprü elemanları: sayısal çekirdek ile analog devre arasındaki
 * denetimli arayüz.
 *
 *  - `DigitalInputBridge` (analog → sayısal): ideal eşik algılayıcı. Giriş akımı
 *    ve kapasitesi yoktur. Eşikler besleme gerilimiyle ölçeklenir
 *    (VIL = vilRatio·VCC, VIH = vihRatio·VCC); VIL ile VIH arasındaki bölgede
 *    önceki seviye korunur (histerezis), bilinen bir önceki seviye yoksa X.
 *    Eşik geçiş anı adım içinde doğrusal ara değerleme ile konumlanır.
 *
 *  - `DigitalOutputBridge` (sayısal → analog): besleme raylarına referanslı
 *    Thévenin sürücü. V_th = α·V(VCC) + (1 − α)·V(GND), seri direnç R_çıkış.
 *    α, seviye değişiminde `transitionTime` süresince doğrusal olarak değişir
 *    (H → 1, L → 0, X → 0,5). Sürücü akımının α kadarı VCC, (1 − α) kadarı GND
 *    bacağından geçer; böylece durağan durumda yüksek çıkış akımı besleme
 *    bacağından, alçak çıkış akımı toprak bacağından akar ve akım korunur.
 *    Yüksek empedans (Z) durumunda iletkenlik `gmin` düzeyine iner.
 *
 *  - `DigitalAnchor`: bileşen başına bir tane; besleme gerilimini izler,
 *    etkileşimli durum değişikliklerini sayısal modele iletir ve sonuçlara
 *    mantık seviyelerini ekler. Devreye akım damgası eklemez (durgun akım yok).
 */

import { LOGIC_HIGH, LOGIC_HIGH_Z, LOGIC_LOW, LOGIC_UNKNOWN } from '../shared/constants.ts';
import type { LogicValue } from '../shared/constants.ts';
import type { LogicFamily } from '../models/types.ts';
import type { LogicSymbol, ParameterMap } from '../shared/types.ts';
import type {
  AcLoadContext,
  AcceptContext,
  AnalogElement,
  ComponentDescription,
  ElementProbe,
  EventContext,
  LoadContext,
  SetupContext,
} from '../solver/circuit.ts';

/** Bir sayısal bileşenin besleme alanı. */
export class PowerDomain {
  readonly componentId: string;
  readonly family: LogicFamily;
  /** true: besleme bacakları devreye bağlı değil, ideal iç besleme (devre toprağına göre) kullanılır. */
  readonly internal: boolean;
  /** false: gerçek besleme gerekiyor ama bacaklar bağlı değil (bileşen çalışmaz). */
  readonly connected: boolean;
  readonly nominal: number;
  /** Besleme ve toprak bilinmeyen indeksleri (iç beslemede toprak kukla indeksi). */
  iv = -1;
  ig = -1;
  powered: boolean;
  /** Son ölçülen besleme gerilimi V(VCC) − V(GND). */
  voltage: number;
  /** Güç durumu değiştiğinde çağrılır (tanılama için). */
  onChange: ((domain: PowerDomain) => void) | null = null;

  constructor(componentId: string, family: LogicFamily, mode: 'rails' | 'internal' | 'unconnected', nominal: number) {
    this.componentId = componentId;
    this.family = family;
    this.internal = mode === 'internal';
    this.connected = mode !== 'unconnected';
    this.nominal = nominal;
    this.powered = this.internal;
    this.voltage = this.internal ? nominal : 0;
  }

  /** Besleme gerilimini çözümden okur; güç durumu değiştiyse true. */
  update(x: Float64Array): boolean {
    if (this.internal || !this.connected) return false;
    const voltage = (x[this.iv] as number) - (x[this.ig] as number);
    this.voltage = voltage;
    const powered = voltage >= this.family.minSupply;
    if (powered === this.powered) return false;
    this.powered = powered;
    this.onChange?.(this);
    return true;
  }

  /** Toprak bacağının gerilimi. */
  groundVoltage(x: Float64Array): number {
    return this.ig >= 0 ? (x[this.ig] as number) : 0;
  }
}

const NO_CURRENT: ElementProbe = Object.freeze({ currents: [], power: 0 }) as ElementProbe;

export interface AnchorCallbacks {
  /** Etkileşimli durum değişikliği. */
  applyState(componentId: string, state: ParameterMap, time: number): void;
  /** Sonuçlar için mantık seviyeleri ve iç durum. */
  describe(componentId: string): ComponentDescription;
  /** Bu bileşenin çıkışları son DC yerleşmesinde değişti mi. */
  changedInDc(componentId: string): boolean;
  /** DC çözümü işlendiğinde veya güç durumu değiştiğinde besleme durumunu bildirir. */
  powerState(domain: PowerDomain, time: number): void;
}

export class DigitalAnchor implements AnalogElement {
  readonly id: string;
  readonly componentId: string;
  readonly kind = 'digital-anchor';
  readonly nodes: number[];
  readonly pins: (string | null)[];
  readonly branchCount = 0;
  branchIndex = -1;
  readonly nonlinear = false;
  readonly dcPairs: readonly (readonly [number, number])[] = [];
  readonly domain: PowerDomain;
  private readonly callbacks: AnchorCallbacks;

  /** `rails`: [besleme düğümü, toprak düğümü] ve bacak adları; iç beslemede null. */
  constructor(
    id: string,
    componentId: string,
    domain: PowerDomain,
    rails: { supply: number; ground: number; supplyPin: string; groundPin: string } | null,
    callbacks: AnchorCallbacks,
  ) {
    this.id = id;
    this.componentId = componentId;
    this.domain = domain;
    this.callbacks = callbacks;
    this.nodes = rails === null ? [] : [rails.supply, rails.ground];
    this.pins = rails === null ? [] : [rails.supplyPin, rails.groundPin];
  }

  setup(ctx: SetupContext): void {
    if (this.nodes.length === 2) {
      this.domain.iv = ctx.eq(this.nodes[0] as number);
      this.domain.ig = ctx.eq(this.nodes[1] as number);
    } else {
      this.domain.iv = -1;
      this.domain.ig = ctx.n; // toprak kukla indeksi (x[n] = 0)
    }
  }

  load(): void {
    /* damga yok: durgun besleme akımı modellenmez */
  }

  loadAc(): void {
    /* damga yok */
  }

  accept(ctx: AcceptContext): void {
    const changed = this.domain.update(ctx.x);
    if (ctx.mode === 'dc' || changed) this.callbacks.powerState(this.domain, ctx.time);
  }

  dcStateUpdate(): boolean {
    return this.callbacks.changedInDc(this.componentId);
  }

  setComponentState(state: ParameterMap, time: number): boolean {
    this.callbacks.applyState(this.componentId, state, time);
    return true;
  }

  describeComponent(): ComponentDescription {
    return this.callbacks.describe(this.componentId);
  }

  probe(): ElementProbe {
    return this.nodes.length === 2 ? { currents: [0, 0], power: 0 } : NO_CURRENT;
  }
}

export class DigitalInputBridge implements AnalogElement {
  readonly id: string;
  readonly componentId: string;
  readonly kind = 'digital-input';
  readonly nodes: number[];
  readonly pins: (string | null)[];
  readonly branchCount = 0;
  branchIndex = -1;
  readonly nonlinear = false;
  /** İdeal giriş: DC akım yolu sağlamaz. */
  readonly dcPairs: readonly (readonly [number, number])[] = [];
  readonly domain: PowerDomain;
  /** Çekirdek sürücüsü (bu girişin seviyesini taşıyan sinyalin sürücüsü). */
  readonly driver: number;
  /** Çekirdeğe iletilmiş (son kabul edilen) seviye. */
  level: LogicValue = LOGIC_UNKNOWN;
  private changed = false;
  private ip = 0;

  constructor(id: string, componentId: string, node: number, pin: string, domain: PowerDomain, driver: number) {
    this.id = id;
    this.componentId = componentId;
    this.nodes = [node];
    this.pins = [pin];
    this.domain = domain;
    this.driver = driver;
  }

  setup(ctx: SetupContext): void {
    this.ip = ctx.eq(this.nodes[0] as number);
  }

  load(): void {
    /* damga yok: giriş akımı sıfır */
  }

  loadAc(): void {
    /* damga yok */
  }

  /** Bacak gerilimi (bileşenin toprak bacağına göre). */
  voltage(x: Float64Array): number {
    return (x[this.ip] as number) - this.domain.groundVoltage(x);
  }

  /** `x` çözümündeki seviye; ara bölgede `current` korunur. */
  classify(x: Float64Array, current: LogicValue): LogicValue {
    const domain = this.domain;
    if (!domain.powered) return LOGIC_UNKNOWN;
    const voltage = this.voltage(x);
    if (voltage >= domain.family.vihRatio * domain.voltage) return LOGIC_HIGH;
    if (voltage <= domain.family.vilRatio * domain.voltage) return LOGIC_LOW;
    return current === LOGIC_HIGH || current === LOGIC_LOW ? current : LOGIC_UNKNOWN;
  }

  /** DC yerleşmesi: seviyeyi günceller; değiştiyse true. */
  updateDc(x: Float64Array): boolean {
    const next = this.classify(x, this.level);
    if (next === this.level) return false;
    this.level = next;
    return true;
  }

  checkEvent(ctx: EventContext): number {
    const domain = this.domain;
    if (!domain.powered) return 2;
    const next = this.classify(ctx.x, this.level);
    if (next === this.level || (next !== LOGIC_HIGH && next !== LOGIC_LOW)) return 2;
    const threshold = (next === LOGIC_HIGH ? domain.family.vihRatio : domain.family.vilRatio) * domain.voltage;
    const before = this.voltage(ctx.xPrevious);
    const after = this.voltage(ctx.x);
    const span = after - before;
    if (span === 0) return 1;
    const fraction = (threshold - before) / span;
    return fraction <= 0 ? 1e-3 : fraction > 1 ? 1 : fraction;
  }

  accept(ctx: AcceptContext): void {
    this.domain.update(ctx.x);
    const next = this.classify(ctx.x, this.level);
    if (next !== this.level) {
      this.level = next;
      this.changed = true;
    }
  }

  /** Son kabul edilen adımda seviye değişti mi (okur ve sıfırlar). */
  takeChanged(): boolean {
    const changed = this.changed;
    this.changed = false;
    return changed;
  }

  probe(x: Float64Array): ElementProbe {
    return { currents: [0], power: 0, quantities: { voltage: this.voltage(x) } };
  }
}

/** Analog okuma noktası (ADC girişi vb.): damga eklemez, yalnızca gerilim okur. */
export class AnalogSenseBridge implements AnalogElement {
  readonly id: string;
  readonly componentId: string;
  readonly kind = 'analog-sense';
  readonly nodes: number[];
  readonly pins: (string | null)[];
  readonly branchCount = 0;
  branchIndex = -1;
  readonly nonlinear = false;
  readonly dcPairs: readonly (readonly [number, number])[] = [];
  private readonly domain: PowerDomain;
  private ip = 0;

  constructor(id: string, componentId: string, node: number, pin: string, domain: PowerDomain) {
    this.id = id;
    this.componentId = componentId;
    this.nodes = [node];
    this.pins = [pin];
    this.domain = domain;
  }

  setup(ctx: SetupContext): void {
    this.ip = ctx.eq(this.nodes[0] as number);
  }

  load(): void {
    /* damga yok */
  }

  loadAc(): void {
    /* damga yok */
  }

  voltage(x: Float64Array): number {
    return (x[this.ip] as number) - this.domain.groundVoltage(x);
  }

  probe(): ElementProbe {
    return { currents: [0], power: 0 };
  }
}

function alphaOf(value: LogicValue): number {
  return value === LOGIC_HIGH ? 1 : value === LOGIC_LOW ? 0 : 0.5;
}

export class DigitalOutputBridge implements AnalogElement {
  readonly id: string;
  readonly componentId: string;
  readonly kind = 'digital-output';
  readonly nodes: number[];
  readonly pins: (string | null)[];
  readonly branchCount = 0;
  branchIndex = -1;
  readonly nonlinear = false;
  readonly dcPairs: readonly (readonly [number, number])[];
  /** İç beslemede çıkış, devre toprağına tanımlı bir DC yola sahiptir. */
  readonly dcGrounded: readonly number[];
  readonly domain: PowerDomain;
  /** Çekirdek sürücüsü ve onu taşıyan (bileşene özel) sinyal. */
  readonly driver: number;
  readonly signal: number;
  /** Sürülen seviye (çekirdekten gelen son değer). */
  value: LogicValue;

  private alphaFrom: number;
  private alphaTo: number;
  private zetaFrom: number;
  private zetaTo: number;
  private rampStart = 0;
  private rampEnd = 0;
  private lastTime = 0;
  private gmin = 1e-12;
  /** Sürücü direnci (Ω); null: mantık ailesinin çıkış direnci. */
  private readonly resistance: number | null;

  private io = 0;
  private iv = 0;
  private ig = 0;
  private readonly h = new Int32Array(9);

  /** `rails`: besleme / toprak düğümleri ve bacak adları; iç beslemede null. */
  constructor(
    id: string,
    componentId: string,
    node: number,
    pin: string,
    domain: PowerDomain,
    rails: { supply: number; ground: number; supplyPin: string; groundPin: string } | null,
    driver: number,
    signal: number,
    initial: LogicValue,
    resistance: number | null = null,
  ) {
    this.id = id;
    this.componentId = componentId;
    this.domain = domain;
    this.driver = driver;
    this.signal = signal;
    this.value = initial;
    this.resistance = resistance;
    if (rails === null) {
      this.nodes = [node];
      this.pins = [pin];
      this.dcPairs = [];
      // İç beslemede sürücü, beslemesiz tümdevrede gmin kaçağı devre toprağına bağlıdır.
      this.dcGrounded = [0];
    } else {
      this.nodes = [node, rails.supply, rails.ground];
      this.pins = [pin, rails.supplyPin, rails.groundPin];
      this.dcPairs = [
        [0, 1],
        [0, 2],
      ];
      this.dcGrounded = [];
    }
    this.alphaFrom = this.alphaTo = alphaOf(initial);
    this.zetaFrom = this.zetaTo = initial === LOGIC_HIGH_Z ? 0 : 1;
  }

  setup(ctx: SetupContext): void {
    this.io = ctx.eq(this.nodes[0] as number);
    if (this.nodes.length === 3) {
      this.iv = ctx.eq(this.nodes[1] as number);
      this.ig = ctx.eq(this.nodes[2] as number);
      const rows = [this.io, this.iv, this.ig];
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) this.h[r * 3 + c] = ctx.entry(rows[r] as number, rows[c] as number);
    } else {
      this.iv = ctx.n;
      this.ig = ctx.n;
      this.h[0] = ctx.entry(this.io, this.io);
    }
  }

  /**
   * Aygıtın güç verildiğindeki çıkış seviyesi; ilk analog çözümden ÖNCE kurulur. Bu olmadan ilk
   * DC çözümü bütün çıkışları ray ortasında (X) görür: çıkışı kendi girişine dönen bir tümdevre
   * (ör. Q5 çıkışıyla kendini sıfırlayan CD4017) girişini "bilinmiyor" okur, durumunu yitirir ve
   * çıkışlarını yeniden X sürer — çözüm kendini doğrulayan bir belirsizliğe kilitlenir.
   */
  seed(value: LogicValue): void {
    this.value = value;
    if (value !== LOGIC_HIGH_Z) this.alphaFrom = this.alphaTo = alphaOf(value);
    this.zetaFrom = this.zetaTo = value === LOGIC_HIGH_Z ? 0 : 1;
  }

  private blend(time: number): number {
    if (time >= this.rampEnd) return 1;
    if (time <= this.rampStart) return 0;
    return (time - this.rampStart) / (this.rampEnd - this.rampStart);
  }

  /** `time` anındaki (DC'de yerleşmiş) seviye oranı α ve etkinlik oranı ζ. */
  private factors(time: number, settled: boolean): { alpha: number; zeta: number } {
    const s = settled ? 1 : this.blend(time);
    return {
      alpha: this.alphaFrom + (this.alphaTo - this.alphaFrom) * s,
      zeta: this.zetaFrom + (this.zetaTo - this.zetaFrom) * s,
    };
  }

  /** Raylara göre düşüm: yüksekte besleme altında, alçakta toprak üstünde kalan sabit gerilim. */
  private offset(alpha: number): number {
    const { outputDropHigh = 0, outputDropLow = 0 } = this.domain.family;
    return this.resistance === null ? (1 - alpha) * outputDropLow - alpha * outputDropHigh : 0;
  }

  private conductance(alpha: number, zeta: number): number {
    const family = this.domain.family;
    const resistance = this.resistance ?? alpha * family.outputResistanceHigh + (1 - alpha) * family.outputResistanceLow;
    return Math.max(zeta / resistance, this.gmin);
  }

  /**
   * Sürülen seviyeyi değiştirir. `immediate`: rampa olmadan (DC yerleşmesi, başlangıç).
   * Dönen değer: analog sürüş değişti mi.
   */
  setTarget(value: LogicValue, time: number, immediate: boolean): boolean {
    const effective: LogicValue = this.domain.powered ? value : LOGIC_HIGH_Z;
    const zetaTo = effective === LOGIC_HIGH_Z ? 0 : 1;
    // Z durumunda α son değerini korur (ray seçimi önemsizdir).
    const alphaTo = effective === LOGIC_HIGH_Z ? this.alphaTo : alphaOf(effective);
    this.value = value;
    if (alphaTo === this.alphaTo && zetaTo === this.zetaTo) return false;
    if (immediate) {
      this.alphaFrom = this.alphaTo = alphaTo;
      this.zetaFrom = this.zetaTo = zetaTo;
      this.rampStart = this.rampEnd = time;
      return true;
    }
    const now = this.factors(time, false);
    // Tamamen bırakılmış çıkış yeni seviyesine doğrudan bağlanır: eski raydan başlasaydı, önce 0 sürüp
    // bırakan bir uç 1 sürmeye geçerken hattı birkaç nanosaniye alçağa çekerdi.
    this.alphaFrom = this.zetaTo === 0 && time >= this.rampEnd ? alphaTo : now.alpha;
    this.zetaFrom = now.zeta;
    this.alphaTo = alphaTo;
    this.zetaTo = zetaTo;
    this.rampStart = time;
    this.rampEnd = time + this.domain.family.transitionTime;
    return true;
  }

  load(ctx: LoadContext): void {
    this.gmin = ctx.gmin > 0 ? ctx.gmin : 1e-12;
    const { alpha, zeta } = this.factors(ctx.time, ctx.mode === 'dc');
    const g = this.conductance(alpha, zeta);
    const A = ctx.A;
    const h = this.h;
    if (this.nodes.length === 3) {
      // Sütun ağırlıkları: çıkış 1, besleme −α, toprak −(1 − α); satırlar aynı ağırlıklarla.
      const w0 = 1;
      const w1 = -alpha;
      const w2 = -(1 - alpha);
      A[h[0] as number] = (A[h[0] as number] as number) + g * w0 * w0;
      A[h[1] as number] = (A[h[1] as number] as number) + g * w0 * w1;
      A[h[2] as number] = (A[h[2] as number] as number) + g * w0 * w2;
      A[h[3] as number] = (A[h[3] as number] as number) + g * w1 * w0;
      A[h[4] as number] = (A[h[4] as number] as number) + g * w1 * w1;
      A[h[5] as number] = (A[h[5] as number] as number) + g * w1 * w2;
      A[h[6] as number] = (A[h[6] as number] as number) + g * w2 * w0;
      A[h[7] as number] = (A[h[7] as number] as number) + g * w2 * w1;
      A[h[8] as number] = (A[h[8] as number] as number) + g * w2 * w2;
      const shift = g * this.offset(alpha) * ctx.sourceScale;
      if (shift !== 0) {
        ctx.b[this.io] = (ctx.b[this.io] as number) + shift * w0;
        ctx.b[this.iv] = (ctx.b[this.iv] as number) + shift * w1;
        ctx.b[this.ig] = (ctx.b[this.ig] as number) + shift * w2;
      }
    } else {
      // İç besleme: devre toprağına göre V_th = α · V_anma (kaynak adımlamada ölçeklenir).
      A[h[0] as number] = (A[h[0] as number] as number) + g;
      ctx.b[this.io] = (ctx.b[this.io] as number) + g * (alpha * this.domain.nominal + this.offset(alpha)) * ctx.sourceScale;
    }
  }

  loadAc(ctx: AcLoadContext): void {
    const { alpha, zeta } = this.factors(0, true);
    const g = this.conductance(alpha, zeta);
    const A = ctx.Are;
    const h = this.h;
    if (this.nodes.length === 3) {
      const weights = [1, -alpha, -(1 - alpha)];
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
          const index = h[r * 3 + c] as number;
          A[index] = (A[index] as number) + g * (weights[r] as number) * (weights[c] as number);
        }
      }
    } else {
      A[h[0] as number] = (A[h[0] as number] as number) + g;
    }
  }

  accept(ctx: AcceptContext): void {
    this.lastTime = ctx.time;
  }

  nextBreakpoint(time: number): number {
    return this.rampEnd > time ? this.rampEnd : Number.POSITIVE_INFINITY;
  }

  maxTimeStep(): number {
    return this.lastTime < this.rampEnd ? (this.rampEnd - this.rampStart) / 4 : Number.POSITIVE_INFINITY;
  }

  /** Geçiş sürüyor mu. */
  isRamping(time: number): boolean {
    return time < this.rampEnd;
  }

  probe(x: Float64Array, time: number): ElementProbe {
    const { alpha, zeta } = this.factors(time, false);
    const g = this.conductance(alpha, zeta);
    const vo = x[this.io] as number;
    if (this.nodes.length === 3) {
      const thevenin = alpha * (x[this.iv] as number) + (1 - alpha) * (x[this.ig] as number) + this.offset(alpha);
      const sourced = g * (thevenin - vo); // sürücüden çıkış düğümüne akan akım
      return {
        currents: [-sourced, alpha * sourced, (1 - alpha) * sourced],
        power: sourced * (thevenin - vo),
        quantities: { current: sourced, level: alpha },
      };
    }
    const thevenin = alpha * this.domain.nominal + this.offset(alpha);
    const sourced = g * (thevenin - vo);
    // İç besleme ideal kaynaktır: bileşen, yüke verdiği gücü üretir (negatif = güç veriyor).
    return { currents: [-sourced], power: -sourced * vo, quantities: { current: sourced, level: alpha } };
  }
}

/** Mantık değeri → simge. */
export function symbolOf(value: number): LogicSymbol {
  return value === LOGIC_LOW ? 'L' : value === LOGIC_HIGH ? 'H' : value === LOGIC_HIGH_Z ? 'Z' : 'X';
}
