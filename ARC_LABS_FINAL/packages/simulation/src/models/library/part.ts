/**
 * Parça tanımlama dili: yeni bir simülasyon modelini az satırla ve hatasız yazmak için.
 *
 * İki işlev vardır:
 *
 *   part({ … build(p) { … } })     Analog parça. `p` SPICE netlist'i gibi okunur:
 *                                  p.r('rin', 'inp', 'gnd', 10e3)
 *                                  p.opamp('a1', ['inp', 'inn', 'out', 'vcc', 'gnd'], { gbw: 1e6 })
 *
 *   chip({ … program(io) { … } })  Sayısal ya da karma tümdevre. Besleme, eşikler, çıkış direnci ve
 *                                  gecikme parametreleri kendiliğinden eklenir; davranış `io` ile yazılır
 *                                  (bkz. digital/chipDevice.ts). `build(p)` ile analog elemanlar eklenebilir.
 *
 * Bacaklar tek satırlık bir metinle verilir. Her öğe `ad[=takma|ad]:tür[çekme][?]` biçimindedir:
 *
 *   'vcc=vdd|v+:p gnd=vss:g cs:i+ sck:i mosi=di:i miso=do:z int:d? d0..7:b nc:n'
 *
 *   tür  p besleme · g toprak · i giriş · o itme-çekme çıkış · z üç durumlu çıkış · d açık akaç çıkış
 *        b çift yönlü (üç durumlu) · c çift yönlü (açık akaç) · a analog/pasif · n bağlantısız
 *   çekme  + dahili yukarı · - dahili aşağı · * programın açıp kapattığı yukarı çekme
 *   ?      olağan kullanımda boş bırakılabilir (çıkışlar ve bağlantısız uçlar için gerekmez)
 *   d0..7  d0, d1 … d7 olarak açılır; takma adlardaki aralıklar aynı sırayla ilerler
 */

import { NOMINAL_TEMPERATURE_C } from '../../shared/constants.ts';
import type { ParameterMap } from '../../shared/types.ts';
import { ChipDevice } from '../../digital/chipDevice.ts';
import type { ChipBehavior, ChipIo, ChipPin, ChipPinKind, ChipPull } from '../../digital/chipDevice.ts';
import type { DigitalBuildContext } from '../../digital/buildContext.ts';
import type { AnalogElement } from '../../solver/circuit.ts';
import { Bjt } from '../elements/bjt.ts';
import type { BjtParameters } from '../elements/bjt.ts';
import { Diode } from '../elements/diode.ts';
import type { DiodeParameters } from '../elements/diode.ts';
import { FunctionalElement } from '../elements/functional.ts';
import type { FunctionalBehavior, FunctionalOptions } from '../elements/functional.ts';
import { StepperRotor } from '../elements/behavioral.ts';
import { Relay } from '../elements/hybrid.ts';
import type { RelayParameters } from '../elements/hybrid.ts';
import { Mosfet } from '../elements/mosfet.ts';
import { OpAmp } from '../elements/opamp.ts';
import type { OpAmpParameters } from '../elements/opamp.ts';
import { Capacitor, IdealShort, Inductor, Resistor, StateResistor } from '../elements/passive.ts';
import { CurrentSource, VoltageSource } from '../elements/sources.ts';
import { CoupledWindings } from '../elements/windings.ts';
import type { WindingsParameters } from '../elements/windings.ts';
import type {
  AnalogBuildContext,
  ComponentSimulationModel,
  DigitalPinSpec,
  LogicFamily,
  ModelCapability,
  ModelFidelity,
  ModelPinSpec,
  ParamReader,
  ParameterSpec,
} from '../types.ts';
import { numberParam, optionalPin, pin, validated } from './helpers.ts';
import { ledJunction } from './semiconductors.ts';

/* ------------------------------------------------------------------ */
/* Bacak dili                                                           */
/* ------------------------------------------------------------------ */

interface KindRule {
  role?: ModelPinSpec['role'];
  chip?: ChipPinKind;
  digital?: DigitalPinSpec;
  /** Boş bırakılması olağandır. */
  optional?: boolean;
}

const KINDS: Record<string, KindRule> = {
  p: { role: 'power' },
  g: { role: 'ground' },
  n: { role: 'no-connect' },
  a: { chip: 'analog' },
  i: { chip: 'input', digital: { direction: 'input' } },
  o: { chip: 'output', digital: { direction: 'output', drive: 'push-pull' }, optional: true },
  z: { chip: 'tri-state', digital: { direction: 'output', drive: 'tri-state' }, optional: true },
  d: { chip: 'open-drain', digital: { direction: 'output', drive: 'open-drain' }, optional: true },
  b: { chip: 'io', digital: { direction: 'bidirectional', drive: 'tri-state' } },
  c: { chip: 'open-drain-io', digital: { direction: 'bidirectional', drive: 'open-drain' } },
};

const PULLS: Record<string, ChipPull | undefined> = { '+': 'up', '-': 'down', '*': 'switchable' };

const TOKEN = /^([^=:\s]+)(?:=([^:\s]+))?:([pgnaiozdbc])([+\-*]?)(\??)$/;

/** `d0..7` → d0 … d7 (aralık yoksa tek ad). */
function expand(name: string): string[] {
  const range = /^(.*?)(\d+)\.\.(\d+)(.*)$/.exec(name);
  if (range === null) return [name];
  const [, before = '', first = '0', last = '0', after = ''] = range;
  const [from, to] = [Number(first), Number(last)];
  const step = to >= from ? 1 : -1;
  return Array.from({ length: Math.abs(to - from) + 1 }, (_, index) => `${before}${from + index * step}${after}`);
}

export interface ParsedPins {
  readonly specs: ModelPinSpec[];
  readonly chip: ChipPin[];
  readonly supply: string | null;
  readonly ground: string | null;
}

export function parsePins(text: string): ParsedPins {
  const specs: ModelPinSpec[] = [];
  const chip: ChipPin[] = [];
  let supply: string | null = null;
  let ground: string | null = null;
  for (const token of text.trim().split(/\s+/)) {
    const match = TOKEN.exec(token);
    if (match === null) throw new Error(`Bacak tanımı okunamadı: "${token}".`);
    const [, name = '', aliasText = '', kindLetter = '', pullLetter = '', optionalMark = ''] = match;
    const kind = KINDS[kindLetter] as KindRule;
    const names = expand(name);
    const aliasGroups = aliasText === '' ? [] : aliasText.split('|').map(expand);
    names.forEach((id, index) => {
      const aliases = aliasGroups.map((group) => (group.length === 1 && names.length > 1 ? `${group[0]}${index}` : (group[index] ?? ''))).filter((alias) => alias !== '');
      const optional = optionalMark === '?' || kind.optional === true;
      const spec = optional ? optionalPin(id, aliases, kind.role) : pin(id, aliases, kind.role);
      if (kind.digital !== undefined) spec.digital = kind.digital;
      specs.push(spec);
      if (kindLetter === 'p') supply ??= id;
      if (kindLetter === 'g') ground ??= id;
      if (kind.chip !== undefined) {
        const pull = PULLS[pullLetter];
        chip.push(pull === undefined ? { id, kind: kind.chip } : { id, kind: kind.chip, pull });
      }
    });
  }
  return { specs, chip, supply, ground };
}

/* ------------------------------------------------------------------ */
/* Analog kurucu                                                        */
/* ------------------------------------------------------------------ */

export interface FetParameters {
  /** Eşik gerilimi büyüklüğü (P kanalda da pozitif). */
  vto: number;
  kp: number;
  lambda?: number;
  /** Savak seri direnci; RDS(on) büyük ölçüde buradan gelir. */
  rd?: number;
  cgs?: number;
  cgd?: number;
  cds?: number;
  /** Gövde diyodu olmasın. */
  noBody?: boolean;
}

/** Netlist yazar gibi eleman ekleyen yardımcı. Bacak adları model bacaklarıdır; `#ad` özel iç düğümdür. */
export class PartBuilder {
  readonly ctx: AnalogBuildContext;
  private readonly inner = new Map<string, number>();
  private readonly live: ParameterMap;

  constructor(ctx: AnalogBuildContext) {
    this.ctx = ctx;
    this.live = { ...ctx.state };
  }

  node(name: string): number {
    if (!name.startsWith('#')) return this.ctx.node(name);
    let node = this.inner.get(name);
    if (node === undefined) {
      node = this.ctx.internalNode(name.slice(1));
      this.inner.set(name, node);
    }
    return node;
  }

  private pins(names: readonly string[]): (string | null)[] {
    return names.map((name) => (name.startsWith('#') ? null : name));
  }

  connected(name: string): boolean {
    return this.ctx.isConnected(name);
  }

  /** Ayarın şu anki değeri: canlı değiştirilen durum, sonra ortam girişi, sonra parametre. */
  num(name: string): number {
    const value = this.live[name];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    const environment = (this.ctx.environment as unknown as Record<string, unknown>)[name];
    if (typeof environment === 'number' && Number.isFinite(environment)) return environment;
    return this.ctx.params.num(name);
  }

  flag(name: string): boolean {
    const value = this.live[name];
    if (typeof value === 'boolean') return value;
    if (typeof value === 'number') return value !== 0;
    if (typeof value === 'string') return ['true', '1', 'on'].includes(value.toLowerCase());
    return this.ctx.params.bool(name);
  }

  text(name: string): string {
    const value = this.live[name];
    return typeof value === 'string' ? value : this.ctx.params.str(name);
  }

  add<T extends AnalogElement>(element: T): T {
    this.ctx.add(element);
    return element;
  }

  private at(id: string): [string, string] {
    return [this.ctx.elementId(id), this.ctx.componentId];
  }

  r(id: string, a: string, b: string, ohms: number): Resistor {
    return this.add(new Resistor(...this.at(id), this.node(a), this.node(b), ohms, this.pins([a, b])));
  }

  c(id: string, a: string, b: string, farad: number, initial: number | null = null): void {
    if (farad > 0) this.add(new Capacitor(...this.at(id), this.node(a), this.node(b), farad, initial, this.pins([a, b])));
  }

  l(id: string, a: string, b: string, henry: number, ohms = 0): void {
    this.add(new Inductor(...this.at(id), this.node(a), this.node(b), henry, ohms, null, this.pins([a, b])));
  }

  /** Bağlaşık sargılar: [noktalı uç, diğer uç] çiftleri. */
  windings(id: string, pairs: readonly (readonly [string, string])[], parameters: WindingsParameters): void {
    const names = pairs.flat();
    this.add(new CoupledWindings(...this.at(id), names.map((name) => this.node(name)), this.pins(names), parameters));
  }

  /** Tek konumlu röle. Terminaller: [bobin A, bobin B, COM, NO, NC]. */
  relay(id: string, terminals: readonly [string, string, string, string, string], parameters: RelayParameters): Relay {
    return this.add(new Relay(...this.at(id), terminals.map((name) => this.node(name)), this.pins(terminals), parameters));
  }

  /** `l()` ile eklenmiş faz bobinlerinin akımını izleyen adım motoru rotoru (2 bobin: çift kutuplu, 4: tek kutuplu). */
  rotor(id: string, coils: readonly string[], motor: { halfStepsPerRevolution: number; holdingCurrent: number; maxHalfStepRate: number }): void {
    this.add(
      new StepperRotor(...this.at(id), {
        coilElementIds: coils.map((coil) => this.ctx.elementId(coil)),
        halfStepsPerRevolution: motor.halfStepsPerRevolution,
        minimumCurrent: motor.holdingCurrent,
        maxHalfStepRate: motor.maxHalfStepRate,
        initialAngle: 0,
      }),
    );
  }

  short(id: string, a: string, b: string): void {
    this.add(new IdealShort(...this.at(id), this.node(a), this.node(b), this.pins([a, b])));
  }

  d(id: string, anode: string, cathode: string, parameters: Partial<DiodeParameters> = {}, ohms = 0): void {
    const start = ohms > 0 ? `#${id}.r` : anode;
    if (ohms > 0) this.r(`${id}.r`, anode, start, ohms);
    this.add(new Diode(...this.at(id), this.node(start), this.node(cathode), { is: 1e-14, n: 1, ...parameters }, this.pins([start, cathode])));
  }

  /** Anma noktası (V, A) verilen LED. */
  led(id: string, anode: string, cathode: string, volts: number, amps: number, n = 2, ohms = 5): void {
    const junction = ledJunction(volts, amps, n, Math.min(ohms, (0.4 * volts) / amps));
    this.d(id, anode, cathode, junction.parameters, junction.rs);
  }

  zener(id: string, anode: string, cathode: string, volts: number, amps = 5e-3): void {
    this.d(id, anode, cathode, { bv: volts, ibv: amps, nbv: 1, tnomC: NOMINAL_TEMPERATURE_C });
  }

  npn(id: string, collector: string, base: string, emitter: string, parameters: Partial<BjtParameters> = {}): void {
    this.bjt(id, collector, base, emitter, 1, parameters);
  }

  pnp(id: string, collector: string, base: string, emitter: string, parameters: Partial<BjtParameters> = {}): void {
    this.bjt(id, collector, base, emitter, -1, parameters);
  }

  private bjt(id: string, collector: string, base: string, emitter: string, polarity: 1 | -1, parameters: Partial<BjtParameters>): void {
    const [c, b, e] = [this.node(collector), this.node(base), this.node(emitter)];
    this.add(new Bjt(...this.at(id), c, b, e, polarity, { is: 1e-14, bf: 200, ...parameters }, this.pins([collector, base, emitter])));
  }

  nmos(id: string, drain: string, gate: string, source: string, parameters: FetParameters): void {
    this.fet(id, drain, gate, source, 1, parameters);
  }

  pmos(id: string, drain: string, gate: string, source: string, parameters: FetParameters): void {
    this.fet(id, drain, gate, source, -1, parameters);
  }

  private fet(id: string, drain: string, gate: string, source: string, polarity: 1 | -1, parameters: FetParameters): void {
    const { vto, kp, lambda = 0.005, rd = 0, cgs = 0, cgd = 0, cds = 0, noBody = false } = parameters;
    const channel = rd > 0 ? `#${id}.d` : drain;
    if (rd > 0) this.r(`${id}.rd`, drain, channel, rd);
    const [d, g, s] = [this.node(channel), this.node(gate), this.node(source)];
    this.add(new Mosfet(...this.at(id), d, g, s, polarity, { vto, kp, wOverL: 1, lambda }, this.pins([channel, gate, source])));
    if (!noBody) {
      const [anode, cathode] = polarity === 1 ? [source, channel] : [channel, source];
      this.d(`${id}.body`, anode, cathode, { is: 1e-12, n: 1.1 });
    }
    this.c(`${id}.cgs`, gate, source, cgs);
    this.c(`${id}.cgd`, gate, channel, cgd);
    this.c(`${id}.cds`, channel, source, cds);
  }

  /** İç dirençli sabit gerilim kaynağı. */
  v(id: string, plus: string, minus: string, volts: number, ohms = 0): void {
    const options = { waveform: { type: 'dc' as const, value: volts }, seriesResistance: ohms };
    this.add(new VoltageSource(...this.at(id), this.node(plus), this.node(minus), options, this.pins([plus, minus])));
  }

  /** `from` ucundan `to` ucuna, elemanın içinden akan sabit akım. */
  i(id: string, from: string, to: string, amps: number): void {
    const options = { waveform: { type: 'dc' as const, value: amps } };
    this.add(new CurrentSource(...this.at(id), this.node(from), this.node(to), options, this.pins([from, to])));
  }

  /** Terminaller: [in+, in−, out, V+, V−]. */
  opamp(id: string, terminals: readonly [string, string, string, string, string], parameters: Partial<OpAmpParameters>): void {
    const names = [...terminals, `#${id}.pole`];
    this.add(new OpAmp(...this.at(id), names.map((name) => this.node(name)), this.pins(names), parameters));
  }

  /** Canlı ayarlanan direnç (sensör elemanı, sürgü, kontak). */
  variable(id: string, a: string, b: string, ohms: () => number): void {
    const read = (state: ParameterMap): number => {
      Object.assign(this.live, state);
      return ohms();
    };
    this.add(new StateResistor(...this.at(id), this.node(a), this.node(b), { ...this.live }, read, this.pins([a, b])));
  }

  /**
   * İşlevsel eleman (bkz. elements/functional.ts). `make` uç sıra numaralarını alır ve davranışı döner;
   * canlı ayar değişiklikleri `p.num()`, `p.flag()` ve `p.text()` ile okunur.
   */
  f(id: string, kind: string, terminals: readonly string[], make: (...index: number[]) => FunctionalBehavior, options: FunctionalOptions = {}): void {
    const behavior = make(...terminals.map((_, index) => index));
    const inner = behavior.setState?.bind(behavior);
    behavior.setState = (state, time) => {
      Object.assign(this.live, state);
      inner?.(state, time);
      return true;
    };
    const nodes = terminals.map((name) => this.node(name));
    this.add(new FunctionalElement(...this.at(id), kind, nodes, this.pins(terminals), behavior, options));
  }

  /** Beslemeden sürekli çekilen akımı doğrusal yük olarak ekler. */
  quiescent(supply: string, ground: string, volts: number, amps: number): void {
    if (amps > 0) this.r('iq', supply, ground, volts / amps);
  }

  /** İki bacak seri veri yolu açısından aynı hattır (alıcı-verici, seviye çevirici). */
  join(a: string, b: string): void {
    this.ctx.mixed?.joinNets(this.node(a), this.node(b));
  }
}

/* ------------------------------------------------------------------ */
/* part()                                                               */
/* ------------------------------------------------------------------ */

type DescribeState = NonNullable<ComponentSimulationModel['describeState']>;

interface CommonOptions {
  id: string;
  aliases?: string[];
  tr: string;
  en: string;
  category: string;
  /** Bacak dili (dosya başındaki açıklama). */
  pins: string;
  params?: ParameterSpec[];
  /** Belgelenmiş model sınırlamaları (Türkçe, en az bir). */
  limits: string[];
  /** Davranışın neyle doğrulandığı. */
  check: string;
  /** Doğrulayan test dosyaları (paket köküne göre). */
  tests: string[];
  capability?: ModelCapability;
  fidelity?: ModelFidelity;
  environment?: ComponentSimulationModel['environmentInputs'];
  joined?(params: ParamReader, state: ParameterMap): string[][];
  describe?: DescribeState;
  currentRatingPins?: string[];
  sourceTerminals?: readonly [string, string];
}

export interface PartOptions extends CommonOptions {
  build(p: PartBuilder): void;
}

function base(options: CommonOptions, pins: ParsedPins): Omit<ComponentSimulationModel, 'domain' | 'parameters'> {
  return {
    modelId: options.id,
    ...(options.aliases === undefined ? {} : { aliases: options.aliases }),
    displayName: { tr: options.tr, en: options.en },
    category: options.category,
    capability: options.capability ?? 'validated-simplified',
    fidelity: options.fidelity ?? 'behavioral',
    pins: pins.specs,
    limitations: options.limits,
    validation: validated(options.check, ...options.tests),
    ...(options.environment === undefined ? {} : { environmentInputs: options.environment }),
    ...(options.joined === undefined ? {} : { internalConnections: options.joined }),
    ...(options.describe === undefined ? {} : { describeState: options.describe }),
    ...(options.currentRatingPins === undefined ? {} : { currentRatingPins: options.currentRatingPins }),
    ...(options.sourceTerminals === undefined ? {} : { sourceTerminals: options.sourceTerminals }),
  };
}

/** Analog parça modeli. */
export function part(options: PartOptions): ComponentSimulationModel {
  return {
    ...base(options, parsePins(options.pins)),
    domain: 'analog',
    parameters: options.params ?? [],
    buildAnalog: (ctx) => options.build(new PartBuilder(ctx)),
  };
}

/* ------------------------------------------------------------------ */
/* chip()                                                               */
/* ------------------------------------------------------------------ */

export interface ChipLogic {
  /** Giriş alçak/yüksek eşiği, besleme gerilimine oran. */
  vil?: number;
  vih?: number;
  /** Çıkış direnci (Ω). */
  ohms?: number;
  /** Çıkış yükselme/düşme süresi (s). */
  transition?: number;
  /** Raylara göre çıkış gerilim düşümü (V). */
  dropHigh?: number;
  dropLow?: number;
  /** Dahili çekme dirençlerinin değeri (Ω). */
  pull?: number;
}

export interface ChipOptions<S = unknown> extends CommonOptions {
  /** Çalışma için en düşük gerilim (V), anma gerilimi (V), anma geriliminde çekilen akım (A). */
  supply: readonly [min: number, nominal: number, current: number];
  /** Verilmezse ilk `p` ve ilk `g` bacağı. */
  supplyPin?: string;
  groundPin?: string;
  /** Çıkış gecikmesi (s). */
  delay?: number;
  logic?: ChipLogic;
  /** true: besleme bacakları boşsa anma gerilimiyle beslenmiş sayılır (USB'den beslenen kartlar). */
  internalSupply?: boolean;
  /** true: besleme bacağına dışarıdan bir şey bağlı olmasa da parça rayını kendi üretir (USB, VIN). */
  energized?(p: PartBuilder): boolean;
  /** Saf sayısal analizde besleme çıkışlarını süren aygıtlar. */
  rails?(ctx: DigitalBuildContext): void;
  /**
   * Analog elemanlar (referans, yük, sensör elemanı). Döndürülen nesne `program` işlevine verilir;
   * işlevsel elemanla sayısal bölüm durumu onun üzerinden paylaşır.
   */
  build?(p: PartBuilder): S;
  program(io: ChipIo, shared: S): ChipBehavior;
}

/** TTL uyumlu giriş eşikleri (0,8 V / 2,0 V, 5 V beslemede). */
export const TTL_INPUTS: ChipLogic = { vil: 0.16, vih: 0.4 };

function chipParameters(options: ChipOptions): ParameterSpec[] {
  const [minimum, nominal, current] = options.supply;
  const logic = options.logic ?? {};
  const own = options.params ?? [];
  const standard = [
    numberParam('nominalSupply', 'V', 'Anma besleme gerilimi.', { default: nominal, min: 0, exclusiveMin: true }),
    numberParam('minSupply', 'V', 'Çalışma için en düşük besleme gerilimi.', { default: minimum, min: 0 }),
    numberParam('supplyCurrent', 'A', 'Anma geriliminde çekilen besleme akımı.', { default: current, min: 0 }),
    numberParam('vilRatio', '', 'Giriş alçak eşiği / besleme gerilimi.', { default: logic.vil ?? 0.3, min: 0, max: 1 }),
    numberParam('vihRatio', '', 'Giriş yüksek eşiği / besleme gerilimi.', { default: logic.vih ?? 0.7, min: 0, max: 1 }),
    numberParam('outputResistance', 'Ω', 'Çıkış sürücü direnci.', { default: logic.ohms ?? 50, min: 0, exclusiveMin: true }),
    numberParam('transitionTime', 's', 'Çıkış yükselme/düşme süresi.', { default: logic.transition ?? 10e-9, min: 0, exclusiveMin: true }),
    numberParam('propagationDelay', 's', 'Girişten çıkışa gecikme.', { default: options.delay ?? 50e-9, min: 0 }),
    numberParam('pullUpResistance', 'Ω', 'Dahili çekme dirençlerinin değeri.', { default: logic.pull ?? 35e3, min: 0, exclusiveMin: true }),
  ];
  const names = new Set(own.map((spec) => spec.name));
  return [...own, ...standard.filter((spec) => !names.has(spec.name))];
}

/** Sayısal ya da karma sinyalli tümdevre / modül modeli. */
export function chip<S = unknown>(options: ChipOptions<S>): ComponentSimulationModel {
  const pins = parsePins(options.pins);
  const supplyPin = options.supplyPin ?? pins.supply;
  const groundPin = options.groundPin ?? pins.ground;
  if (supplyPin === null || groundPin === null) throw new Error(`${options.id}: besleme ya da toprak bacağı tanımlı değil.`);
  const logic = options.logic ?? {};
  const family = (params: ParamReader): LogicFamily => ({
    name: options.id,
    vilRatio: params.num('vilRatio'),
    vihRatio: params.num('vihRatio'),
    outputResistanceHigh: params.num('outputResistance'),
    outputResistanceLow: params.num('outputResistance'),
    transitionTime: params.num('transitionTime'),
    minSupply: params.num('minSupply'),
    ...(logic.dropHigh === undefined ? {} : { outputDropHigh: logic.dropHigh }),
    ...(logic.dropLow === undefined ? {} : { outputDropLow: logic.dropLow }),
  });
  // Analog bölüm sayısal bölümden hemen önce kurulur; ortak durum bu değişkenle aktarılır.
  let shared: S | undefined;
  const model: ComponentSimulationModel = {
    ...base(options, pins),
    domain: 'mixed',
    parameters: chipParameters(options),
    digitalInterface: {
      supplyPin,
      groundPin,
      family,
      ...(options.internalSupply === true ? { internalSupply: true } : {}),
    },
    buildAnalog(ctx) {
      const builder = new PartBuilder(ctx);
      const energized = options.energized?.(builder) ?? false;
      const isConnected = (name: string): boolean => ctx.isConnected(name) || (energized && (name === supplyPin || name === groundPin));
      if (isConnected(supplyPin) && isConnected(groundPin)) {
        builder.quiescent(supplyPin, groundPin, ctx.params.num('nominalSupply'), ctx.params.num('supplyCurrent'));
      }
      shared = options.build?.(builder);
      if (ctx.mixed === null) {
        ctx.diagnostics.add('MODEL_ANALYSIS_UNSUPPORTED', {
          params: { componentId: ctx.componentId, modelId: options.id, analysis: 'karma sinyal katmanı olmadan' },
          componentIds: [ctx.componentId],
        });
        return;
      }
      const surroundings: ParameterMap = {};
      for (const [name, value] of Object.entries(ctx.environment)) if (typeof value === 'number') surroundings[name] = value;
      ctx.mixed.buildDigitalComponent({
        componentId: ctx.componentId,
        definitionId: ctx.definitionId,
        model,
        params: ctx.params,
        state: { ...surroundings, ...ctx.state },
        node: (name) => ctx.node(name),
        isConnected,
        definitionPin: (name) => ctx.definitionPin(name),
        elementId: (suffix) => ctx.elementId(suffix),
        add: (element) => ctx.add(element),
        diagnostics: ctx.diagnostics,
      });
    },
    buildDigital: (ctx: DigitalBuildContext) => {
      options.rails?.(ctx);
      const analog = shared as S;
      shared = undefined;
      // Aygıt kendini bağlama ekler.
      new ChipDevice(ctx, pins.chip, (io) => options.program(io, analog), ctx.params.num('propagationDelay'));
    },
  };
  return model;
}
