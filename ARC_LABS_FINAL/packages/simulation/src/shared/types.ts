/**
 * NOTREDA Labs paylaşılan veri sözleşmesi (yerel varsayım, şema sürümü 1.0.0).
 *
 * PC 1 (çekirdek) nihai arayüzleri bağımsız geliştirdiği için buradaki tipler
 * bu modülün YEREL varsayımıdır. Simülasyon motorunun geri kalanı bu tiplere
 * yalnızca `src/integration` altındaki bağdaştırıcılar üzerinden bağımlıdır.
 * Ayrıntı: SHARED_CONTRACT.md
 */

export const SCHEMA_VERSION = '1.0.0';

export type Id = string;

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

export type ParameterValue = JsonValue;
export type ParameterMap = Record<string, ParameterValue>;

/** Sağ el koordinat sistemi, +Y yukarı, milimetre. Simülasyon tarafından kullanılmaz. */
export interface Vector3 {
  x: number;
  y: number;
  z: number;
}

/** Konum milimetre, dönüş derece. Simülasyon motoru bağlantıyı ASLA geometriden türetmez. */
export interface Transform3D {
  position: Vector3;
  rotation: Vector3;
  scale?: Vector3;
}

export type PinElectricalType =
  | 'passive'
  | 'input'
  | 'output'
  | 'bidirectional'
  | 'power'
  | 'ground'
  | 'open-collector'
  | 'tri-state'
  | 'analog'
  | 'no-connect';

export interface PinDefinition {
  id: Id;
  name?: string;
  number?: string;
  electricalType?: PinElectricalType;
}

/** Bileşen içi kalıcı elektriksel bağlantı grubu (ör. breadboard şeridi, güç rayı). */
export interface InternalConnectionGroup {
  id: Id;
  pinIds: Id[];
  label?: string;
}

/** Doğrulanmış veya açıkça yapılandırılmış sınır değerleri. Motor sınır uydurmaz. */
export interface ComponentRatings {
  maxVoltage?: number;
  maxCurrent?: number;
  maxPower?: number;
  maxReverseVoltage?: number;
  minSupplyVoltage?: number;
  maxSupplyVoltage?: number;
  /** Değerin kaynağı (veri sayfası adı, kullanıcı ayarı vb.). */
  source?: string;
}

export interface ComponentSimulationBinding {
  /** Simülasyon model kaydındaki model kimliği. */
  modelId: Id;
  /** Tanım düzeyinde varsayılan model parametreleri. */
  parameters?: ParameterMap;
  /** Model bacak kimliği -> tanım bacak kimliği eşlemesi. */
  pinMap?: Record<string, Id>;
}

export interface ComponentDefinition {
  schemaVersion?: string;
  id: Id;
  name: string;
  category?: string;
  pins: PinDefinition[];
  internalConnections?: InternalConnectionGroup[];
  simulation?: ComponentSimulationBinding;
  ratings?: ComponentRatings;
}

export interface ComponentInstance {
  id: Id;
  definitionId: Id;
  /** Referans göstergesi (R1, C3 ...). */
  reference?: string;
  parameters?: ParameterMap;
  /** Etkileşimli durum (anahtar kapalı mı, potansiyometre konumu ...). */
  state?: ParameterMap;
  transform?: Transform3D;
}

export interface PinReference {
  componentId: Id;
  pinId: Id;
}

export interface Net {
  id: Id;
  name?: string;
  pins: PinReference[];
  role?: 'ground' | 'power' | 'signal';
}

export interface Wire {
  id: Id;
  from: PinReference;
  to: PinReference;
  netId?: Id;
}

export interface ProjectSimulationSettings {
  /** Toprak referansı olarak kullanılacak ağ kimliği. */
  groundNetId?: Id;
  /** 'auto': toprak yoksa uyarı verip referans seçer; 'require': hata verir. */
  groundPolicy?: 'auto' | 'require';
  /** Ortam sıcaklığı (°C). */
  ambientTemperatureC?: number;
  /** Desteklenmeyen bileşenler: 'warn-open' açık devre sayar ve uyarır, 'error' simülasyonu durdurur. */
  unsupportedComponentPolicy?: 'warn-open' | 'error';
}

export interface ProjectSettings {
  simulation?: ProjectSimulationSettings;
  [key: string]: unknown;
}

/** Şematik ve PCB belgeleri bu modül için opaktır. */
export type SchematicDocument = Record<string, unknown>;
export type PcbDocument = Record<string, unknown>;

export interface Project {
  schemaVersion: string;
  id: Id;
  name: string;
  /** Yetkili durumun revizyonu; sonuçların eskimesini önlemek için sonuçlara kopyalanır. */
  revision?: number | string;
  components: ComponentInstance[];
  nets: Net[];
  wires: Wire[];
  schematic: SchematicDocument | null;
  pcb: PcbDocument | null;
  settings: ProjectSettings;
  /** İsteğe bağlı gömülü bileşen tanımları. */
  definitions?: ComponentDefinition[];
}

/* ------------------------------------------------------------------ */
/* Tanılama                                                            */
/* ------------------------------------------------------------------ */

export type DiagnosticSeverity = 'error' | 'warning' | 'info';

/** 'simulation-error': simülasyon yapılamadı; 'electrical-warning': devre çözüldü ama elektriksel sorun var. */
export type DiagnosticKind = 'simulation-error' | 'electrical-warning' | 'information';

export type DiagnosticCategory =
  | 'validation'
  | 'connectivity'
  | 'model'
  | 'numerical'
  | 'electrical'
  | 'digital'
  | 'instrument'
  | 'spice'
  | 'microcontroller'
  | 'limit'
  | 'security';

export interface Diagnostic {
  /** Bu tanılama örneğinin kimliği (sonuç içinde benzersiz). */
  id: string;
  /** Kararlı tanılama kodu. */
  code: string;
  severity: DiagnosticSeverity;
  kind: DiagnosticKind;
  category: DiagnosticCategory;
  /** Yerelleştirilmiş (varsayılan Türkçe) ileti. */
  message: string;
  /** Yerelleştirme anahtarı ve parametreleri. */
  messageKey: string;
  params: Record<string, string | number>;
  componentIds: Id[];
  pins: PinReference[];
  netIds: Id[];
  /** Tanılamanın ortaya çıktığı simülasyon zamanı (s). */
  time?: number;
  /** Eyleme dönük öneri. */
  hint?: string;
}

/* ------------------------------------------------------------------ */
/* Simülasyon isteği                                                   */
/* ------------------------------------------------------------------ */

export type AnalysisType = 'dc' | 'dc-sweep' | 'ac' | 'transient' | 'digital' | 'mixed';

export interface NumericalOptions {
  /** Göreli yakınsama toleransı. */
  reltol: number;
  /** Mutlak gerilim toleransı (V). */
  vntol: number;
  /** Mutlak akım toleransı (A). */
  abstol: number;
  /** Eklemlere paralel en küçük iletkenlik (S). */
  gmin: number;
  /** Boşta düğümleri çözülebilir kılmak için toprağa eklenen iletkenlik (S). */
  floatingNodeConductance: number;
  /** DC çalışma noktası için en fazla Newton yinelemesi. */
  maxDcIterations: number;
  /** Her zaman adımında en fazla Newton yinelemesi. */
  maxTransientIterations: number;
  /** Mutlak pivot eşiği. */
  pivotAbsoluteTolerance: number;
  /** Göreli pivot eşiği (köşegen tercihi). */
  pivotRelativeTolerance: number;
  /** Doğrusal çözücü seçimi. */
  solver: 'auto' | 'dense' | 'sparse';
  /** 'auto' modunda bu boyutun altı yoğun çözücüye gider. */
  denseThreshold: number;
  /** Devre sıcaklığı (°C). */
  temperatureC: number;
  /** Yerel kesme hatası göreli toleransı. */
  lteReltol: number;
  /** Yerel kesme hatası mutlak toleransı (V veya A). */
  lteAbstol: number;
  /** gmin adımlama etkin mi. */
  gminStepping: boolean;
  /** Kaynak adımlama etkin mi. */
  sourceStepping: boolean;
}

export interface SimulationLimits {
  maxComponents: number;
  maxUnknowns: number;
  maxTimeSteps: number;
  maxWallTimeMs: number;
  maxWaveformPoints: number;
  maxWaveformBytes: number;
  maxWaveformSignals: number;
  maxFrequencyPoints: number;
  maxSweepPoints: number;
  maxDigitalEvents: number;
  maxDeltaCycles: number;
  maxMcuCycles: number;
  maxFirmwareBytes: number;
  maxNetlistBytes: number;
  maxDiagnostics: number;
}

/** Sensör modelleri için açık çevresel girişler. Verilmeyen giriş uydurulmaz. */
export interface EnvironmentInputs {
  ambientTemperatureC?: number;
  /** Bileşene özel girişler. */
  components?: Record<Id, ComponentEnvironment>;
}

export interface ComponentEnvironment {
  temperatureC?: number;
  illuminanceLux?: number;
  distanceM?: number;
  magneticFieldT?: number;
  [key: string]: number | undefined;
}

export type ProbeRequest =
  | { kind: 'node-voltage'; id?: string; nodeId: Id }
  | { kind: 'pin-voltage'; id?: string; pin: PinReference; reference?: PinReference }
  | { kind: 'component-current'; id?: string; componentId: Id; pinId?: Id }
  | { kind: 'component-power'; id?: string; componentId: Id }
  | { kind: 'digital-pin'; id?: string; pin: PinReference };

/** Zamanlanmış etkileşim (ör. t anında düğmeye basma). */
export interface ScheduledStateChange {
  time: number;
  componentId: Id;
  state: ParameterMap;
}

export interface DcAnalysisSpec {
  type: 'dc';
}

export interface DcSweepAnalysisSpec {
  type: 'dc-sweep';
  /** Değeri taranacak bağımsız kaynak bileşeni. */
  sourceComponentId: Id;
  start: number;
  stop: number;
  points: number;
}

export interface AcAnalysisSpec {
  type: 'ac';
  sweep: 'linear' | 'decade' | 'octave';
  startFrequency: number;
  stopFrequency: number;
  /** 'linear' için toplam nokta; 'decade'/'octave' için aralık başına nokta. */
  points: number;
  /** Aktarım işlevi girişi: bu kaynağın AC genliği paydadır. */
  inputSourceComponentId?: Id;
  /** Aktarım işlevi çıkışı. */
  output?: { pin: PinReference; reference?: PinReference };
}

export interface TransientAnalysisSpec {
  type: 'transient' | 'mixed';
  stopTime: number;
  /** Önerilen/çıkış zaman adımı (s). Uyarlamalı modda üst sınır ipucudur. */
  timeStep?: number;
  maxStep?: number;
  minStep?: number;
  /** Kayıt bu andan itibaren başlar (s). */
  recordStart?: number;
  adaptive?: boolean;
  method?: 'trapezoidal' | 'backward-euler';
  /** 'auto': başlangıç koşulu verilmişse 'initial-conditions', aksi halde 'operating-point'. */
  startMode?: 'auto' | 'operating-point' | 'initial-conditions';
  events?: ScheduledStateChange[];
  /** Dalga biçimi başına en fazla nokta. */
  maxPoints?: number;
  /** 'decimate': tüm geçmiş azaltılmış çözünürlükte; 'ring': yalnızca son pencere. */
  storage?: 'decimate' | 'ring';
  /** Gerçek zaman ölçeği (simülasyon s / gerçek s). Tanımsız: olabildiğince hızlı. */
  realTimeFactor?: number;
}

export interface DigitalAnalysisSpec {
  type: 'digital';
  stopTime: number;
  events?: ScheduledStateChange[];
  maxPoints?: number;
}

export type AnalysisSpec =
  | DcAnalysisSpec
  | DcSweepAnalysisSpec
  | AcAnalysisSpec
  | TransientAnalysisSpec
  | DigitalAnalysisSpec;

export interface SimulationRequest {
  schemaVersion: string;
  requestId?: Id;
  analysis: AnalysisSpec;
  options?: Partial<NumericalOptions>;
  limits?: Partial<SimulationLimits>;
  environment?: EnvironmentInputs;
  probes?: ProbeRequest[];
  /** İlerleme bildirimi aralığı (ms). */
  progressIntervalMs?: number;
}

/* ------------------------------------------------------------------ */
/* Simülasyon sonucu                                                   */
/* ------------------------------------------------------------------ */

export type ExecutionStatus = 'completed' | 'failed' | 'cancelled' | 'partial';

export interface ConvergenceInfo {
  converged: boolean;
  /** Toplam Newton yinelemesi. */
  iterations: number;
  /** Son artık (en büyük KCL/KVL kalıntısı; A veya V). */
  residualNorm: number;
  /** Son yinelemedeki en büyük göreli değişim. */
  maxDelta: number;
  /** Kullanılan strateji. */
  method: 'linear' | 'newton' | 'gmin-stepping' | 'source-stepping' | 'pseudo-transient' | 'none';
  solver: 'dense' | 'sparse' | 'none';
  unknowns: number;
  /** Geçici durum: kabul edilen/geri çevrilen adım sayıları. */
  acceptedSteps?: number;
  rejectedSteps?: number;
  minStepUsed?: number;
  maxStepUsed?: number;
  /** Çarpanlara ayırma sayısı. */
  factorizations?: number;
}

export interface ComponentVisualState {
  /** 0..1 normalize parlaklık (türetimi: COMPONENT_COMPATIBILITY.md). */
  ledIntensity?: number;
  /** 0..1 normalize RGB bileşenleri. */
  rgb?: { r: number; g: number; b: number };
  /** rad/s; işaret yönü verir. */
  motorSpeed?: number;
  motorDirection?: -1 | 0 | 1;
  relayEnergized?: boolean;
  switchClosed?: boolean;
  /** Yedi parçalı gösterge parçaları (a..g, dp) 0..1. */
  segments?: Record<string, number>;
  /** Sayısal çıkış seviyeleri (bacak kimliği -> 'L' | 'H' | 'X' | 'Z'). */
  digitalLevels?: Record<string, LogicSymbol>;
  buzzerActive?: boolean;
  buzzerFrequency?: number;
  /** Piksel ekranının ya da LED dizisinin görüntüsü. */
  screen?: ScreenImage;
}

/** Piksel ekranı, LED matrisi ya da adreslenebilir LED dizisinin görüntüsü. */
export interface ScreenImage {
  width: number;
  height: number;
  /**
   * 'mono'  satır satır, bayt başına sekiz piksel (en anlamlı bit solda), base64
   * 'gray'  piksel başına bir parlaklık baytı, base64
   * 'rgb'   piksel başına üç bayt (R, G, B), base64
   * 'rle'   ardışık [tekrar − 1, RGB565 üst, RGB565 alt] üçlüleri, base64
   */
  format: 'mono' | 'gray' | 'rgb' | 'rle';
  data: string;
  /** İçerik değiştikçe artar; aynı sayı aynı görüntüdür. */
  revision: number;
  /** Tek renkli ekranlarda yanan pikselin rengi (#rrggbb). */
  color?: string;
  /** Işığı yansıtan ekranlarda (LCD) zeminin rengi (#rrggbb); verilmezse siyahtır. */
  background?: string;
  /** Arka aydınlatma ya da genel parlaklık, 0..1. */
  brightness?: number;
}

export type LogicSymbol = 'L' | 'H' | 'X' | 'Z';

export interface ComponentResult {
  componentId: Id;
  modelId: Id | null;
  /** Bacak gerilimleri (V, toprak referanslı). */
  pinVoltages: Record<string, number>;
  /** Bacaktan bileşenin İÇİNE akan akım (A). */
  pinCurrents: Record<string, number>;
  /** Bileşende harcanan güç (W). Kaynaklar için negatif = güç veriyor. */
  power: number;
  /** Modele özgü ek büyüklükler (ör. { vf, id } ). */
  quantities: Record<string, number>;
  /** Modele özgü ayrık durum. */
  state: Record<string, string | number | boolean>;
  visual?: ComponentVisualState;
}

export interface Waveform {
  id: string;
  label: string;
  quantity: 'voltage' | 'current' | 'power' | 'logic' | 'other';
  unit: string;
  /** Zaman tabanı ile aynı uzunlukta örnekler. */
  values: Float64Array;
}

export interface DigitalTrace {
  id: string;
  label: string;
  pin?: PinReference;
  /** Olay zamanları (s). */
  times: Float64Array;
  /** 0=L, 1=H, 2=X, 3=Z. */
  states: Uint8Array;
}

export interface WaveformSet {
  time: Float64Array;
  signals: Waveform[];
  digital: DigitalTrace[];
  /** Kayıt sınırı nedeniyle örnek azaltma uygulandı mı. */
  decimated: boolean;
  /** Kabul edilen iç adımlardan kaçta biri saklandı. */
  storedEvery: number;
}

export interface FrequencySignal {
  id: string;
  label: string;
  real: Float64Array;
  imag: Float64Array;
  magnitude: Float64Array;
  magnitudeDb: Float64Array;
  phaseDeg: Float64Array;
}

export interface ResonanceInfo {
  frequency: number;
  magnitude: number;
  magnitudeDb: number;
  kind: 'peak' | 'notch';
  /** -3 dB bant genişliği (Hz); belirlenemezse tanımsız. */
  bandwidth?: number;
  qualityFactor?: number;
  lowerCutoff?: number;
  upperCutoff?: number;
}

export interface FrequencyResponse {
  frequencies: Float64Array;
  signals: FrequencySignal[];
  transfer?: FrequencySignal;
  resonance?: ResonanceInfo;
  /** -3 dB kesim frekansları (aktarım işlevi varsa). */
  cutoffFrequencies?: number[];
}

export interface SweepResult {
  sourceComponentId: Id;
  values: Float64Array;
  signals: Waveform[];
}

export interface SourceSummary {
  componentId: Id;
  voltage: number;
  /** Kaynağın devreye verdiği akım (A). */
  current: number;
  /** Kaynağın devreye verdiği güç (W). */
  powerDelivered: number;
  /** Kaynağın gördüğü eşdeğer direnç (V/I); tanımsızsa null. */
  equivalentResistance: number | null;
}

export interface PerformanceInfo {
  buildMs: number;
  solveMs: number;
  totalMs: number;
  unknowns: number;
  nonzeros: number;
  elementCount: number;
  nodeCount: number;
}

export interface SimulationResult {
  schemaVersion: string;
  simulationId: Id;
  requestId?: Id;
  analysis: AnalysisType;
  projectId: Id;
  projectRevision: number | string | null;
  /** Girdi anlık görüntüsünün içerik özeti; eskimiş sonuçların uygulanmasını önler. */
  snapshotId: string;
  status: ExecutionStatus;
  /** Ulaşılan simülasyon zamanı (s). DC/AC için 0. */
  simulationTime: number;
  nodeVoltages: Record<Id, number>;
  branchCurrents: Record<Id, number>;
  components: Record<Id, ComponentResult>;
  sources: SourceSummary[];
  /** Tüm bileşenlerde harcanan toplam güç (W). */
  totalPowerDissipated: number;
  /** Kaynakların verdiği toplam güç (W). */
  totalPowerDelivered: number;
  /** Sayısal / karma analizde düğümlerin son mantık seviyeleri (düğüm kimliği → L/H/X/Z). */
  digitalNodeLevels?: Record<Id, LogicSymbol>;
  waveforms?: WaveformSet;
  frequencyResponse?: FrequencyResponse;
  sweep?: SweepResult;
  diagnostics: Diagnostic[];
  convergence: ConvergenceInfo;
  performance: PerformanceInfo;
  executionDurationMs: number;
  startedAt: string;
  finishedAt: string;
}

export interface SimulationProgress {
  simulationId: Id;
  analysis: AnalysisType;
  /** 0..1 */
  fraction: number;
  simulationTime: number;
  status: 'running' | 'paused' | 'completed' | 'failed' | 'cancelled';
  steps: number;
  elapsedMs: number;
  /** Canlı görselleştirme için anlık bileşen durumları (istenirse). */
  components?: Record<Id, ComponentResult>;
  nodeVoltages?: Record<Id, number>;
}
