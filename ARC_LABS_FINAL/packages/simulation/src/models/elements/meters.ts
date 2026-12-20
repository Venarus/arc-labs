/**
 * Tezgâha konan ölçü aletlerinin elektriksel çekirdekleri: el tipi multimetre ve iki kanallı
 * osiloskop. Bu elemanlar devrenin GERÇEK bir parçasıdır: giriş dirençleri, akım şöntü ve
 * direnç ölçümündeki sınama kaynağı devreye damgalanır; okunan değerler yalnızca çözülen düğüm
 * gerilimlerinden hesaplanır. Yanlış bağlanan alet (ör. akım girişine takılı probla gerilim
 * ölçmek) gerçekte olduğu gibi devreyi etkiler ve durum alanında bildirilir.
 */

import type { ParameterMap } from '../../shared/types.ts';
import type { AcLoadContext, AcceptContext, AnalogElement, ComponentDescription, ElementProbe, LoadContext, SetupContext, TransientInitContext } from '../../solver/circuit.ts';
import { SignalWindow } from './behavioral.ts';
import { TerminalStamp } from './stamping.ts';

/* ------------------------------------------------------------------ */
/* Multimetre                                                            */
/* ------------------------------------------------------------------ */

export const METER_MODES = ['off', 'dc-voltage', 'ac-voltage', 'dc-current', 'ac-current', 'resistance', 'continuity', 'diode', 'frequency'] as const;
export type MeterMode = (typeof METER_MODES)[number];

export function isMeterMode(value: unknown): value is MeterMode {
  return typeof value === 'string' && (METER_MODES as readonly string[]).includes(value);
}

export interface MultimeterParameters {
  /** Gerilim kiplerinde giriş direnci (Ω). */
  inputResistance: number;
  /** Akım girişi şönt direnci (Ω). */
  shuntResistance: number;
  /** Direnç/süreklilik ölçümü: açık devre sınama gerilimi (V) ve kaynak direnci (Ω). */
  ohmsVoltage: number;
  ohmsResistance: number;
  /** Diyot sınaması: açık devre gerilimi (V) ve kaynak direnci (Ω). */
  diodeVoltage: number;
  diodeResistance: number;
  /** Süreklilik eşiği (Ω). */
  continuityThreshold: number;
  /** Gösterilen en büyük direnç (Ω); üzeri "OL". */
  maxResistance: number;
  /** Akım girişinin sigorta değeri (A); üzeri uyarı. */
  maxCurrent: number;
  /** Ölçüm penceresi (s). */
  window: number;
  /** Uçların devreye bağlı olup olmadığı (kurulum anında). */
  voltageJackConnected: boolean;
  currentJackConnected: boolean;
  commonConnected: boolean;
}

/** Ekranda gösterilecek okuma. `overload`: ölçüm aralığının dışında ("OL"). */
export interface MeterReading {
  mode: MeterMode;
  value: number;
  unit: 'V' | 'A' | 'Ω' | 'Hz' | '';
  overload: boolean;
  /** Süreklilik sesi. */
  beep: boolean;
  /** Yanlış kullanım ya da bağlantı uyarısının kodu; yoksa boş. */
  warning: MeterWarning;
}

export type MeterWarning =
  | ''
  | 'not-connected'
  | 'probe-in-current-jack'
  | 'current-jack-open'
  | 'over-current'
  | 'live-circuit'
  | 'no-signal';

const M_V = 0;
const M_COM = 1;
const M_A = 2;
const OPEN = 1e-12;

/**
 * Üç girişli (VΩ, COM, A) el tipi multimetre.
 *
 * - Gerilim ve frekans kiplerinde VΩ–COM arasında giriş direnci (10 MΩ) vardır.
 * - Akım, A–COM arasındaki şöntün gerilim düşümünden ölçülür; şönt HER kipte devrededir
 *   (gerçek alette de böyledir: prob akım girişindeyken gerilim ölçmeye çalışmak devreyi
 *   kısa devre eder).
 * - Direnç, süreklilik ve diyot kiplerinde VΩ–COM arasına sınama kaynağı (Thévenin) bağlanır;
 *   direnç R = V / I oranıdır, I = (V_açık − V) / R_kaynak.
 * - Geçici durum analizinde değerler bir ölçüm penceresi üzerinden hesaplanır (ortalama,
 *   gerçek etkin değer, frekans); DC çözümünde anlık değer kullanılır.
 */
export class Multimeter implements AnalogElement {
  readonly id: string;
  readonly componentId: string;
  readonly kind = 'multimeter';
  readonly nodes: number[];
  readonly pins: (string | null)[];
  readonly branchCount = 0;
  branchIndex = -1;
  readonly nonlinear = false;
  readonly parameters: MultimeterParameters;
  mode: MeterMode;

  private readonly stamp = new TerminalStamp(3);
  private readonly voltageWindow: SignalWindow;
  private readonly currentWindow: SignalWindow;
  private transient = false;

  /** `nodes`: [VΩ, COM, A]. */
  constructor(id: string, componentId: string, nodes: readonly number[], pins: readonly (string | null)[], parameters: MultimeterParameters, mode: MeterMode) {
    if (nodes.length !== 3) throw new RangeError(`'${id}': multimetre üç düğüm gerektirir.`);
    const p = parameters;
    if (!(p.inputResistance > 0) || !(p.shuntResistance > 0) || !(p.ohmsResistance > 0) || !(p.diodeResistance > 0)) {
      throw new RangeError(`'${id}': multimetre dirençleri pozitif olmalı.`);
    }
    this.id = id;
    this.componentId = componentId;
    this.nodes = nodes.slice();
    this.pins = pins.slice();
    this.parameters = parameters;
    this.mode = mode;
    this.voltageWindow = new SignalWindow(p.window);
    this.currentWindow = new SignalWindow(p.window);
  }

  setup(ctx: SetupContext): void {
    this.stamp.setupNodes(ctx, this.nodes);
  }

  /** VΩ–COM arasındaki sınama kaynağı: [açık devre gerilimi, kaynak direnci]; yoksa null. */
  private testSource(): readonly [number, number] | null {
    const p = this.parameters;
    if (this.mode === 'resistance' || this.mode === 'continuity') return [p.ohmsVoltage, p.ohmsResistance];
    if (this.mode === 'diode') return [p.diodeVoltage, p.diodeResistance];
    return null;
  }

  private fill(x: Float64Array): void {
    const p = this.parameters;
    const s = this.stamp;
    s.clear();
    const v = s.value(x, M_V);
    const com = s.value(x, M_COM);
    s.addConductance(M_A, M_COM, 1 / p.shuntResistance, s.value(x, M_A), com);
    const source = this.testSource();
    if (source) {
      const g = 1 / source[1];
      s.addConductance(M_V, M_COM, g, v, com);
      s.addF(M_V, -g * source[0]);
      s.addF(M_COM, g * source[0]);
    } else if (this.mode === 'off' || this.mode === 'dc-current' || this.mode === 'ac-current') {
      s.addConductance(M_V, M_COM, OPEN, v, com);
    } else {
      s.addConductance(M_V, M_COM, 1 / p.inputResistance, v, com);
    }
  }

  load(ctx: LoadContext): void {
    this.fill(ctx.x);
    this.stamp.stamp(ctx);
  }

  loadAc(ctx: AcLoadContext): void {
    this.fill(new Float64Array(ctx.bre.length));
    this.stamp.stampAcReal(ctx);
  }

  private probeVoltage(x: Float64Array): number {
    return this.stamp.value(x, M_V) - this.stamp.value(x, M_COM);
  }

  /** A girişinden COM'a akan akım. */
  private shuntCurrent(x: Float64Array): number {
    return (this.stamp.value(x, M_A) - this.stamp.value(x, M_COM)) / this.parameters.shuntResistance;
  }

  initTransient(ctx: TransientInitContext): void {
    this.transient = true;
    this.voltageWindow.reset(0, ctx.useInitialConditions ? 0 : this.probeVoltage(ctx.x));
    this.currentWindow.reset(0, ctx.useInitialConditions ? 0 : this.shuntCurrent(ctx.x));
  }

  accept(ctx: AcceptContext): void {
    if (ctx.mode !== 'tran') return;
    this.voltageWindow.push(ctx.time, this.probeVoltage(ctx.x));
    this.currentWindow.push(ctx.time, this.shuntCurrent(ctx.x));
  }

  setComponentState(state: ParameterMap, time: number): boolean {
    const mode = state.mode;
    if (!isMeterMode(mode) || mode === this.mode) return false;
    this.mode = mode;
    // Kip değişince eski pencerenin değerleri yeni kipe ait değildir.
    this.voltageWindow.reset(time, this.voltageWindow.statistics().mean);
    this.currentWindow.reset(time, this.currentWindow.statistics().mean);
    return true;
  }

  /** Geçerli kipteki okuma. */
  reading(x: Float64Array): MeterReading {
    const p = this.parameters;
    const mode = this.mode;
    const voltage = this.transient ? this.voltageWindow.statistics() : null;
    const current = this.transient ? this.currentWindow.statistics() : null;
    const instantVoltage = this.probeVoltage(x);
    const instantCurrent = this.shuntCurrent(x);
    const meanVoltage = voltage ? voltage.mean : instantVoltage;
    const meanCurrent = current ? current.mean : instantCurrent;
    const peakCurrent = current ? Math.max(Math.abs(current.min), Math.abs(current.max)) : Math.abs(instantCurrent);
    const reading: MeterReading = { mode, value: 0, unit: '', overload: false, beep: false, warning: '' };
    const leaking = peakCurrent > 1e-6;

    switch (mode) {
      case 'off':
        return reading;
      case 'dc-voltage':
      case 'ac-voltage':
      case 'frequency': {
        if (mode === 'frequency') {
          reading.unit = 'Hz';
          reading.value = voltage ? voltage.frequency : 0;
          if (reading.value === 0) reading.warning = 'no-signal';
        } else {
          reading.unit = 'V';
          reading.value = mode === 'dc-voltage' ? meanVoltage : voltage ? voltage.acRms : 0;
        }
        if (!p.commonConnected) reading.warning = 'not-connected';
        // Kırmızı prob akım girişinde bırakılmış: gerilim ölçülmez, şönt devreyi kısa devre eder.
        else if (!p.voltageJackConnected) reading.warning = p.currentJackConnected ? 'probe-in-current-jack' : 'not-connected';
        else if (leaking && p.currentJackConnected) reading.warning = 'probe-in-current-jack';
        return reading;
      }
      case 'dc-current':
      case 'ac-current': {
        reading.unit = 'A';
        reading.value = mode === 'dc-current' ? meanCurrent : current ? current.acRms : 0;
        if (!p.currentJackConnected) reading.warning = p.voltageJackConnected ? 'current-jack-open' : 'not-connected';
        else if (!p.commonConnected) reading.warning = 'not-connected';
        else if (peakCurrent > p.maxCurrent) reading.warning = 'over-current';
        return reading;
      }
      case 'resistance':
      case 'continuity':
      case 'diode': {
        const source = this.testSource() as readonly [number, number];
        const testCurrent = (source[0] - meanVoltage) / source[1];
        if (!p.voltageJackConnected || !p.commonConnected) {
          reading.overload = true;
          reading.unit = mode === 'diode' ? 'V' : 'Ω';
          reading.warning = 'not-connected';
          return reading;
        }
        // Sınama kaynağının veremeyeceği bir gerilim: devrede başka bir kaynak çalışıyor.
        if (meanVoltage > source[0] * 1.02 + 1e-3 || meanVoltage < -1e-3 - 0.02 * source[0]) reading.warning = 'live-circuit';
        if (mode === 'diode') {
          reading.unit = 'V';
          reading.value = meanVoltage;
          reading.overload = meanVoltage > 0.9 * source[0];
          return reading;
        }
        reading.unit = 'Ω';
        const resistance = testCurrent > 0 ? Math.max(0, meanVoltage) / testCurrent : Number.POSITIVE_INFINITY;
        reading.overload = !(resistance <= p.maxResistance);
        reading.value = reading.overload ? 0 : resistance;
        reading.beep = mode === 'continuity' && !reading.overload && resistance < p.continuityThreshold && reading.warning === '';
        return reading;
      }
      default:
        return reading;
    }
  }

  describeComponent(x: Float64Array): ComponentDescription {
    const reading = this.reading(x);
    return {
      state: {
        mode: reading.mode,
        reading: Number.isFinite(reading.value) ? reading.value : 0,
        unit: reading.unit,
        overload: reading.overload,
        beep: reading.beep,
        warning: reading.warning,
        settled: !this.transient || this.voltageWindow.hasWindow,
      },
    };
  }

  probe(x: Float64Array): ElementProbe {
    this.fill(x);
    const currents: number[] = [];
    let power = 0;
    for (let k = 0; k < 3; k++) {
      const current = this.stamp.f[k] as number;
      currents.push(current);
      power += current * this.stamp.value(x, k);
    }
    return { currents, power, quantities: { probeVoltage: this.probeVoltage(x), shuntCurrent: this.shuntCurrent(x) } };
  }
}

/* ------------------------------------------------------------------ */
/* Osiloskop                                                             */
/* ------------------------------------------------------------------ */

/** Bir süpürmedeki nokta sayısı (yatayda 10 bölme × 12 nokta). */
export const SCOPE_POINTS = 120;
export const SCOPE_HORIZONTAL_DIVISIONS = 10;
export const SCOPE_VERTICAL_DIVISIONS = 8;

export interface OscilloscopeParameters {
  /** Kanal giriş direnci (Ω). */
  inputResistance: number;
  channel1Connected: boolean;
  channel2Connected: boolean;
}

export interface OscilloscopeSettings {
  /** s/bölme. */
  timeDiv: number;
  /** V/bölme. */
  voltsDiv1: number;
  voltsDiv2: number;
  /** Tetik seviyesi (V) ve kaynağı. */
  triggerLevel: number;
  triggerSource: 1 | 2;
  /** false: ekran dondurulur (çalıştır/durdur düğmesi). */
  running: boolean;
}

const C_1 = 0;
const C_2 = 1;
const C_GND = 2;

function finitePositive(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

/** Durum alanlarından osiloskop ayarlarını okur (eksik ya da geçersiz alanlar `base`'den gelir). */
export function scopeSettingsFrom(state: ParameterMap, base: OscilloscopeSettings): OscilloscopeSettings {
  const level = state.triggerLevel;
  const source = state.triggerSource;
  const running = state.running;
  return {
    timeDiv: finitePositive(state.timeDiv, base.timeDiv),
    voltsDiv1: finitePositive(state.voltsDiv1, base.voltsDiv1),
    voltsDiv2: finitePositive(state.voltsDiv2, base.voltsDiv2),
    triggerLevel: typeof level === 'number' && Number.isFinite(level) ? level : base.triggerLevel,
    triggerSource: source === 2 || source === '2' || source === 'ch2' ? 2 : source === 1 || source === '1' || source === 'ch1' ? 1 : base.triggerSource,
    running: typeof running === 'boolean' ? running : base.running,
  };
}

/** Bir örneği ekranın 8 bitlik düşey konumuna çevirir (128 = orta çizgi, bölme başına 32). */
function screenByte(value: number, voltsDiv: number): number {
  const position = Math.round(128 + (value / voltsDiv) * (256 / SCOPE_VERTICAL_DIVISIONS));
  return position < 0 ? 0 : position > 255 ? 255 : position;
}

const HEX = '0123456789abcdef';

/**
 * İki kanallı osiloskop girişi ve yakalama belleği.
 *
 * Her kanal toprağa göre giriş direnciyle (1 MΩ) devreye bağlanır. Yakalama: tetik kaynağı
 * kanalı tetik seviyesini yükselerek kestiğinde süpürme başlar; 120 nokta, kabul edilen
 * adımlar arasında doğrusal ara değerlemeyle eşit aralıklı örneklenir. Bir süpürme süresi
 * boyunca tetik gelmezse serbest süpürme yapılır (otomatik kip). Ekran izi, durum alanında
 * nokta başına iki onaltılık basamak olarak verilir; ölçümler (tepe-tepe, ortalama, etkin
 * değer, frekans) ayrı pencere istatistiklerinden gelir.
 */
export class Oscilloscope implements AnalogElement {
  readonly id: string;
  readonly componentId: string;
  readonly kind = 'oscilloscope';
  readonly nodes: number[];
  readonly pins: (string | null)[];
  readonly branchCount = 0;
  branchIndex = -1;
  readonly nonlinear = false;
  readonly dcPairs: readonly (readonly [number, number])[] = [
    [C_1, C_GND],
    [C_2, C_GND],
  ];
  readonly parameters: OscilloscopeParameters;
  settings: OscilloscopeSettings;

  private readonly stamp = new TerminalStamp(3);
  private windows: [SignalWindow, SignalWindow];
  /** Süpürmesi süren ve ekranda gösterilen bellekler. */
  private readonly capture: [Float64Array, Float64Array] = [new Float64Array(SCOPE_POINTS), new Float64Array(SCOPE_POINTS)];
  private readonly shown: [Float64Array, Float64Array] = [new Float64Array(SCOPE_POINTS), new Float64Array(SCOPE_POINTS)];
  private shownPoints = 0;
  private captured = 0;
  private sweeping = false;
  private sweepStart = 0;
  private armedSince = 0;
  private triggered = false;
  private sweeps = 0;
  private lastTime = 0;
  private last: [number, number] = [0, 0];
  private transient = false;

  /** `nodes`: [CH1, CH2, GND]. */
  constructor(id: string, componentId: string, nodes: readonly number[], pins: readonly (string | null)[], parameters: OscilloscopeParameters, settings: OscilloscopeSettings) {
    if (nodes.length !== 3) throw new RangeError(`'${id}': osiloskop üç düğüm gerektirir.`);
    if (!(parameters.inputResistance > 0)) throw new RangeError(`'${id}': giriş direnci pozitif olmalı.`);
    this.id = id;
    this.componentId = componentId;
    this.nodes = nodes.slice();
    this.pins = pins.slice();
    this.parameters = parameters;
    this.settings = settings;
    this.windows = this.createWindows();
  }

  private createWindows(): [SignalWindow, SignalWindow] {
    const span = Math.min(2, Math.max(0.02, this.sweepDuration * 2));
    return [new SignalWindow(span), new SignalWindow(span)];
  }

  private get sweepDuration(): number {
    return this.settings.timeDiv * SCOPE_HORIZONTAL_DIVISIONS;
  }

  setup(ctx: SetupContext): void {
    this.stamp.setupNodes(ctx, this.nodes);
  }

  private fill(x: Float64Array): void {
    const s = this.stamp;
    s.clear();
    const g = 1 / this.parameters.inputResistance;
    const ground = s.value(x, C_GND);
    s.addConductance(C_1, C_GND, g, s.value(x, C_1), ground);
    s.addConductance(C_2, C_GND, g, s.value(x, C_2), ground);
  }

  load(ctx: LoadContext): void {
    this.fill(ctx.x);
    this.stamp.stamp(ctx);
  }

  loadAc(ctx: AcLoadContext): void {
    this.fill(new Float64Array(ctx.bre.length));
    this.stamp.stampAcReal(ctx);
  }

  private read(x: Float64Array): [number, number] {
    const ground = this.stamp.value(x, C_GND);
    return [this.stamp.value(x, C_1) - ground, this.stamp.value(x, C_2) - ground];
  }

  initTransient(ctx: TransientInitContext): void {
    this.transient = true;
    const values: [number, number] = ctx.useInitialConditions ? [0, 0] : this.read(ctx.x);
    this.windows = this.createWindows();
    this.windows[0].reset(0, values[0]);
    this.windows[1].reset(0, values[1]);
    this.last = values;
    this.lastTime = 0;
    this.sweeping = false;
    this.captured = 0;
    this.shownPoints = 0;
    this.armedSince = 0;
    this.sweeps = 0;
    this.triggered = false;
  }

  private startSweep(time: number, triggered: boolean): void {
    this.sweeping = true;
    this.sweepStart = time;
    this.captured = 0;
    this.triggered = triggered;
  }

  /** [önceki, şimdi] aralığına düşen örnek anlarını doldurur. */
  private sample(time: number, values: [number, number]): void {
    const interval = this.sweepDuration / SCOPE_POINTS;
    const dt = time - this.lastTime;
    while (this.captured < SCOPE_POINTS) {
      const at = this.sweepStart + this.captured * interval;
      if (at > time) break;
      const fraction = dt > 0 ? Math.min(1, Math.max(0, (at - this.lastTime) / dt)) : 1;
      for (const channel of [0, 1] as const) {
        this.capture[channel][this.captured] = this.last[channel] + (values[channel] - this.last[channel]) * fraction;
      }
      this.captured += 1;
    }
    if (this.captured >= SCOPE_POINTS) {
      this.shown[0].set(this.capture[0]);
      this.shown[1].set(this.capture[1]);
      this.shownPoints = SCOPE_POINTS;
      this.sweeping = false;
      this.sweeps += 1;
      this.armedSince = time;
    }
  }

  accept(ctx: AcceptContext): void {
    if (ctx.mode !== 'tran') return;
    const values = this.read(ctx.x);
    this.windows[0].push(ctx.time, values[0]);
    this.windows[1].push(ctx.time, values[1]);
    if (this.settings.running) {
      const dt = ctx.time - this.lastTime;
      if (!this.sweeping && dt > 0) {
        const source = this.settings.triggerSource === 2 ? 1 : 0;
        const level = this.settings.triggerLevel;
        const before = this.last[source];
        const after = values[source];
        if (before < level && after >= level) {
          const fraction = after !== before ? (level - before) / (after - before) : 1;
          this.startSweep(this.lastTime + fraction * dt, true);
        } else if (ctx.time - this.armedSince >= this.sweepDuration) {
          // Otomatik kip: tetik gelmedi, serbest süpürme.
          this.startSweep(this.lastTime, false);
        }
      }
      if (this.sweeping) this.sample(ctx.time, values);
    }
    this.lastTime = ctx.time;
    this.last = values;
  }

  setComponentState(state: ParameterMap, time: number): boolean {
    const next = scopeSettingsFrom(state, this.settings);
    const timeBaseChanged = next.timeDiv !== this.settings.timeDiv;
    this.settings = next;
    if (timeBaseChanged) {
      // Zaman tabanı değişti: süren süpürme yeni ölçekle baştan alınır.
      this.sweeping = false;
      this.captured = 0;
      this.armedSince = time;
      const [first, second] = [this.windows[0].statistics().mean, this.windows[1].statistics().mean];
      this.windows = this.createWindows();
      this.windows[0].reset(time, first);
      this.windows[1].reset(time, second);
    }
    return false;
  }

  /** Bir kanalın ekran izi: nokta başına iki onaltılık basamak. */
  private trace(channel: 0 | 1, x: Float64Array): string {
    const connected = channel === 0 ? this.parameters.channel1Connected : this.parameters.channel2Connected;
    if (!connected) return '';
    const voltsDiv = channel === 0 ? this.settings.voltsDiv1 : this.settings.voltsDiv2;
    let text = '';
    const append = (value: number): void => {
      const byte = screenByte(value, voltsDiv);
      text += (HEX[byte >> 4] as string) + (HEX[byte & 15] as string);
    };
    if (!this.transient) {
      // DC çözümü: iz, kanalın o andaki seviyesinde düz bir çizgidir.
      const level = this.read(x)[channel];
      for (let k = 0; k < SCOPE_POINTS; k++) append(level);
      return text;
    }
    // Yavaş zaman tabanında süren süpürme, tamamlanmasını beklemeden gösterilir.
    const progressive = this.sweeping && this.sweepDuration >= 0.2 && this.captured > 1;
    const buffer = progressive ? this.capture[channel] : this.shown[channel];
    const count = progressive ? this.captured : this.shownPoints;
    for (let k = 0; k < count; k++) append(buffer[k] as number);
    return text;
  }

  describeComponent(x: Float64Array): ComponentDescription {
    const state: Record<string, string | number | boolean> = {
      trace1: this.trace(0, x),
      trace2: this.trace(1, x),
      timeDiv: this.settings.timeDiv,
      voltsDiv1: this.settings.voltsDiv1,
      voltsDiv2: this.settings.voltsDiv2,
      triggerLevel: this.settings.triggerLevel,
      running: this.settings.running,
      triggered: this.triggered,
      sweeps: this.sweeps,
    };
    const instant = this.read(x);
    for (const channel of [0, 1] as const) {
      const key = channel + 1;
      const statistics = this.transient ? this.windows[channel].statistics() : null;
      state[`vpp${key}`] = statistics ? statistics.max - statistics.min : 0;
      state[`vmean${key}`] = statistics ? statistics.mean : instant[channel];
      state[`vrms${key}`] = statistics ? statistics.rms : Math.abs(instant[channel]);
      state[`freq${key}`] = statistics ? statistics.frequency : 0;
    }
    return { state };
  }

  probe(x: Float64Array): ElementProbe {
    this.fill(x);
    const currents: number[] = [];
    let power = 0;
    for (let k = 0; k < 3; k++) {
      const current = this.stamp.f[k] as number;
      currents.push(current);
      power += current * this.stamp.value(x, k);
    }
    return { currents, power };
  }
}
