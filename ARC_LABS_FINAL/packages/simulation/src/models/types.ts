/**
 * Simülasyon model kaydı tipleri.
 *
 * Her bileşen türü bir `ComponentSimulationModel` ile temsil edilir. Model,
 * yetenek durumunu (`capability`) ve doğruluk sınıfını (`fidelity`) AÇIKÇA
 * bildirir; uygulanmamış modeller de kayıt altındadır ama sahte davranış üretmez.
 */

import type { DiagnosticCollector } from '../diagnostics/collector.ts';
import type {
  ComponentEnvironment,
  ComponentRatings,
  ComponentVisualState,
  NumericalOptions,
  ParameterMap,
  ParameterValue,
} from '../shared/types.ts';
import type { DigitalBuildContext } from '../digital/buildContext.ts';
import type { AnalogElement } from '../solver/circuit.ts';

/** Yetenek durumu (görev tanımındaki beş sınıf). */
export type ModelCapability =
  | 'validated-full' // Tam uygulanmış ve doğrulanmış
  | 'validated-simplified' // Basitleştirilmiş ve doğrulanmış
  | 'experimental' // Deneysel
  | 'not-implemented' // Uygulanmadı
  | 'unsupported'; // Desteklenmiyor

/** Model doğruluk sınıfı. */
export type ModelFidelity =
  | 'ideal'
  | 'simplified-educational'
  | 'physically-parameterized'
  | 'manufacturer-validated'
  | 'behavioral'
  | 'connectivity-only'
  | 'none';

export type ModelDomain = 'analog' | 'digital' | 'mixed' | 'connectivity' | 'instrument' | 'microcontroller' | 'none';

export interface DigitalPinSpec {
  direction: 'input' | 'output' | 'bidirectional';
  /** Çıkış sürücü türü. */
  drive?: 'push-pull' | 'open-drain' | 'tri-state';
}

export interface ModelPinSpec {
  id: string;
  /** Aynı bacağı gösteren diğer adlar (ör. bacak numarası). Büyük/küçük harfe duyarsız eşlenir. */
  aliases?: string[];
  role?: 'signal' | 'power' | 'ground' | 'no-connect';
  /**
   * Olağan kullanımda boş bırakılabilen uç: reosta bağlantısında potansiyometrenin bir ucu,
   * değiştirmeli anahtarın kullanılmayan kontağı, multimetrenin kullanılmayan girişi, osiloskobun
   * kullanılmayan kanalı. Parçanın en az iki ucu devreye bağlıyken açık kalması bildirilmez.
   */
  optional?: boolean;
  description?: string;
  digital?: DigitalPinSpec;
}

export interface ParameterSpec {
  name: string;
  type: 'number' | 'string' | 'boolean' | 'enum' | 'json';
  unit?: string;
  /** Varsayılan değer; tanımsızsa parametre isteğe bağlıdır ve verilmezse "yok" sayılır. */
  default?: ParameterValue;
  required?: boolean;
  min?: number;
  max?: number;
  /** true ise min değeri hariçtir (değer > min). */
  exclusiveMin?: boolean;
  values?: string[];
  aliases?: string[];
  /**
   * true ise değer, simülasyon sürerken değiştirilebilir (basılan düğme, algılayıcının ölçtüğü büyüklük):
   * model onu bileşenin canlı durumundan okur ve koşu yeniden başlamaz.
   */
  live?: boolean;
  description: string;
}

/** Sayısal mantık ailesi elektriksel arayüzü (karma sinyal köprüleri için). */
export interface LogicFamily {
  name: string;
  /** Giriş alçak eşiği / besleme oranı (VIL = oran · VCC). */
  vilRatio: number;
  /** Giriş yüksek eşiği / besleme oranı (VIH = oran · VCC). */
  vihRatio: number;
  /** Çıkış yüksek seviye sürücü direnci (Ω). */
  outputResistanceHigh: number;
  /** Çıkış alçak seviye sürücü direnci (Ω). */
  outputResistanceLow: number;
  /** Çıkış yükselme/düşme süresi (s). */
  transitionTime: number;
  /** Çalışma için en düşük besleme gerilimi (V). */
  minSupply: number;
  /** Yüksek çıkışta raya göre gerilim düşümü (V). */
  outputDropHigh?: number;
  /** Alçak çıkışta raya göre gerilim düşümü (V). */
  outputDropLow?: number;
}

export interface ValidationRecord {
  /** Doğrulama referansı (analitik çözüm, ngspice karşılaştırması, doğruluk tablosu ...). */
  reference: string;
  /** Doğrulamayı yapan otomatik test dosyaları. */
  tests: string[];
}

/** Doğrulanmış modellenmiş sınır değerleri ve kaynağı. */
export interface ModelRating extends ComponentRatings {
  source: string;
}

export class ParameterError extends Error {
  readonly parameter: string;
  readonly value: unknown;
  constructor(parameter: string, value: unknown, detail: string) {
    super(detail);
    this.name = 'ParameterError';
    this.parameter = parameter;
    this.value = value;
  }
}

/** Çözümlenmiş ve doğrulanmış parametre erişimi. */
export interface ParamReader {
  has(name: string): boolean;
  num(name: string): number;
  numOr(name: string, fallback: number): number;
  str(name: string): string;
  strOr(name: string, fallback: string): string;
  bool(name: string): boolean;
  raw(name: string): ParameterValue | undefined;
  toObject(): ParameterMap;
}

export interface ResolvedEnvironment extends ComponentEnvironment {
  /** Bileşenin sıcaklığı (°C): bileşene özel giriş veya ortam sıcaklığı. */
  temperatureC: number;
}

export interface AnalogBuildContext {
  readonly componentId: string;
  /** Örneğin tanım kimliği (parça numarasına göre ön ayar seçimi için). */
  readonly definitionId: string;
  readonly params: ParamReader;
  /** Etkileşimli durum (örnek `state` alanı). */
  readonly state: ParameterMap;
  readonly environment: ResolvedEnvironment;
  readonly options: NumericalOptions;
  readonly diagnostics: DiagnosticCollector;
  /** Model bacağının bağlı olduğu devre düğümü. */
  node(pin: string): number;
  /** Bacak başka en az bir bacağa bağlı mı. */
  isConnected(pin: string): boolean;
  /** Model bacağının tanım (bileşen kütüphanesi) bacak kimliği; eşlenmemişse undefined. */
  definitionPin(pin: string): string | undefined;
  /** Bileşene özel iç düğüm oluşturur. */
  internalNode(name: string): number;
  /** Eleman kimliği üretir: `<bileşen>` veya `<bileşen>:<sonek>`. */
  elementId(suffix?: string): string;
  add(element: AnalogElement): void;
  /** Karma sinyal bağlamı; saf analog devrede null. */
  readonly mixed: MixedBuildHooks | null;
}

/** Karma sinyal katmanına iletilen sayısal bileşen kurulum isteği. */
export interface MixedComponentRequest {
  componentId: string;
  definitionId: string;
  model: ComponentSimulationModel;
  params: ParamReader;
  state: ParameterMap;
  /** Model bacağının analog devre düğümü. */
  node(pin: string): number;
  isConnected(pin: string): boolean;
  /** Model bacağının tanım (bileşen kütüphanesi) bacak kimliği; eşlenmemişse undefined. */
  definitionPin(pin: string): string | undefined;
  elementId(suffix?: string): string;
  /** Köprü elemanlarını analog devreye ekler. */
  add(element: AnalogElement): void;
  diagnostics: DiagnosticCollector;
}

/** Karma sinyal kurulum kancaları (`src/mixed-signal` tarafından sağlanır). */
export interface MixedBuildHooks {
  /** Sayısal modeli çekirdeğe kurar ve bacaklarını analog düğümlere köprüler. */
  buildDigitalComponent(request: MixedComponentRequest): void;
  /** İki düğüm küçük bir seri dirençle bağlıdır: seri veri yolları açısından aynı hattır. */
  joinNets(a: number, b: number): void;
  /** Düğüm bir ölçü aletiyle izleniyor: veri yolu dalga biçimleri eksiksiz çizilir. */
  observeNet(node: number): void;
}

export interface ComponentStateContext {
  readonly componentId: string;
  readonly definitionId: string;
  readonly params: ParamReader;
  readonly state: ParameterMap;
  /** Bacak gerilimleri (model bacak kimliğiyle). */
  readonly pinVoltages: Record<string, number>;
  /** Bacaktan bileşenin içine akan akımlar. */
  readonly pinCurrents: Record<string, number>;
  readonly power: number;
  /** Elemanların bildirdiği ek büyüklükler: `<elemanSoneki>.<ad>`. */
  readonly quantities: Record<string, number>;
  /** Bileşenin elemanları (ayrık durum okumak için). */
  readonly elements: readonly AnalogElement[];
  readonly time: number;
}

export interface ComponentStateOutput {
  quantities?: Record<string, number>;
  state?: Record<string, string | number | boolean>;
  visual?: ComponentVisualState;
}

export interface RatingCheckContext extends ComponentStateContext {
  readonly ratings: ComponentRatings;
  readonly diagnostics: DiagnosticCollector;
}

export interface ComponentSimulationModel {
  /** Kararlı model kimliği. */
  modelId: string;
  /** Bu modele eşlenen diğer tanım kimlikleri. */
  aliases?: string[];
  displayName: { tr: string; en: string };
  category: string;
  domain: ModelDomain;
  capability: ModelCapability;
  fidelity: ModelFidelity;
  pins: ModelPinSpec[];
  parameters: ParameterSpec[];
  /** Belgelenmiş model sınırlamaları (Türkçe). */
  limitations: string[];
  validation?: ValidationRecord;
  /** Yalnızca doğrulanmış kaynaklı sınır değerleri. */
  ratings?: ModelRating;
  /** Modelin gerektirdiği çevresel girişler. */
  environmentInputs?: ('temperatureC' | 'illuminanceLux' | 'distanceM' | 'magneticFieldT')[];
  /** Toprak referansı bileşeni mi. */
  isGround?: boolean;
  /** Bağımsız enerji kaynağı mı (toprak seçimi ve kısa devre denetimi için): [artı, eksi] bacakları. */
  sourceTerminals?: readonly [string, string];
  /** Kalıcı bacak kısa devre grupları (bağlantı analizi). */
  internalConnections?(params: ParamReader, state: ParameterMap): string[][];
  /** Analog elemanları kurar. */
  buildAnalog?(ctx: AnalogBuildContext): void;
  /** Sayısal aygıtları kurar (`src/digital`). */
  buildDigital?(ctx: DigitalBuildContext): void;
  /** Sayısal arayüz: besleme bacakları ve mantık ailesi. */
  digitalInterface?: {
    supplyPin: string;
    groundPin: string;
    family(params: ParamReader): LogicFamily;
    /**
     * true: besleme bacakları bağlanmamışsa karma sinyal analizinde ideal iç besleme
     * (`nominalSupply`, devre toprağına göre) kullanılır. Gerçek tümdevreler için false.
     */
    internalSupply?: boolean;
  };
  /** Sonuç işleme: ayrık durum ve görselleştirme çıktıları. */
  describeState?(ctx: ComponentStateContext): ComponentStateOutput;
  /**
   * Akım sınırının (`maxCurrent`) uygulandığı bacaklar. Verilmezse en büyük bacak akımı sınırla
   * karşılaştırılır. Birden çok elemanı ortak bir uçta toplayan parçalarda (RGB LED, yedi parçalı
   * gösterge) sınır eleman başınadır: ortak uçtan geçen toplam akım sınırla karşılaştırılmaz.
   */
  currentRatingPins?: readonly string[];
  /** Modele özgü sınır denetimleri (genel akım/gerilim/güç denetimlerine ek). */
  checkRatings?(ctx: RatingCheckContext): void;
  /**
   * `checkRatings` bu parametrelerle bir tanılama üretebilir mi (verilmezse her zaman denetlenir).
   * Geçici durum analizinde yalnızca etkin sınır denetimi olan bileşenler her adımda değerlendirilir.
   */
  ratingsActive?(params: ParamReader): boolean;
}
