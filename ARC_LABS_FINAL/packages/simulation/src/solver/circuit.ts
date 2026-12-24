/**
 * Analog devre modeli: düğümler, elemanlar ve eleman arayüzü.
 *
 * Katman ayrımı
 * - Devre modeli kurulumu: `Circuit` (bu dosya) + `src/netlist`
 * - Denklem derleme: elemanların `load` / `loadAc` yöntemleri (`src/models/elements`)
 * - Sayısal çözüm: `AnalogSystem` (`src/solver/analogSystem.ts`) + `src/math`
 * - Sonuç işleme: `probe` yöntemleri + `src/engine/results.ts`
 */

import type { ComponentVisualState, LogicSymbol, ParameterMap } from '../shared/types.ts';

export const GROUND_NODE = 0;

export interface SetupContext {
  /** Toplam bilinmeyen sayısı; aynı zamanda toprak kukla indeksi. */
  readonly n: number;
  /** Devre düğümü -> bilinmeyen indeksi (toprak -> n). */
  eq(node: number): number;
  /** Matris girdisi tutamacı (bilinmeyen indeksleriyle). */
  entry(row: number, col: number): number;
  /** Başka bir elemanın ilk dal bilinmeyeni (ör. akım kontrollü kaynaklar). Bulunamazsa -1. */
  branchOfElement(elementId: string): number;
  /** Bir bileşene ait ilk dal akımı taşıyan elemanın dal bilinmeyeni. Bulunamazsa -1. */
  branchOfComponent(componentId: string): number;
}

export type AnalysisMode = 'dc' | 'tran';

export interface LoadContext {
  /** Matris değerleri (tutamaçla indekslenir). */
  A: Float64Array;
  /** Sağ taraf (bilinmeyen indeksiyle; [n] kukla). */
  b: Float64Array;
  /** Geçerli Newton yinelemesi çözümü ([n] = 0). */
  x: Float64Array;
  mode: AnalysisMode;
  time: number;
  /** Geçerli zaman adımı (s); DC'de 0. */
  dt: number;
  /** Tümlev katsayısı: geri Euler 1/h, yamuk 2/h; DC'de 0. */
  ag: number;
  /** Yamuk kuralı geçmiş terimi katsayısı: geri Euler 0, yamuk 1. */
  theta: number;
  gmin: number;
  /** Kaynak adımlama ölçeği (0..1). */
  sourceScale: number;
  /** Isıl gerilim kT/q (V). */
  vt: number;
  temperatureC: number;
  /** Bu çözümdeki Newton yineleme indeksi (0 tabanlı). */
  iteration: number;
  /** Elemanlar eklem gerilimini sınırladıysa true yapar; yakınsama kabul edilmez. */
  limited: boolean;
  /**
   * Eleman, artığı kesin hesapladıktan sonra eldeki Jacobian hâlâ uyuyorsa onu yeniden kullanabilir (yalnızca
   * gerçek zamana yetişemeyen canlı çalıştırmada; yakınsamayan adımda kapatılır).
   */
  reuse?: boolean;
}

export interface AcLoadContext {
  Are: Float64Array;
  Aim: Float64Array;
  bre: Float64Array;
  bim: Float64Array;
  /** Açısal frekans (rad/s). */
  omega: number;
  vt: number;
  gmin: number;
}

export interface TransientInitContext {
  /** DC çalışma noktası çözümü (UIC modunda sıfır). */
  x: Float64Array;
  /** true: başlangıç koşulları kullanılır, DC çözümü yok sayılır. */
  useInitialConditions: boolean;
  vt: number;
  gmin: number;
  temperatureC: number;
}

export interface AcceptContext {
  x: Float64Array;
  time: number;
  dt: number;
  ag: number;
  theta: number;
  mode: AnalysisMode;
  vt: number;
  gmin: number;
  /**
   * Eleman, bu adımda ayrık durumunu değiştirdiyse true yapar (ör. karşılaştırıcı konum
   * değiştirdi). Motor tümlevi yeniden başlatır (geri Euler, küçük adım).
   */
  discontinuity?: boolean;
}

export interface EventContext {
  xPrevious: Float64Array;
  x: Float64Array;
  timePrevious: number;
  time: number;
}

export interface ElementProbe {
  /** Uç akımları (elemanın İÇİNE doğru pozitif), `nodes` ile aynı sırada. */
  currents: number[];
  /** Elemanda harcanan güç (W); güç veren kaynakta negatif. */
  power: number;
  /** Ek büyüklükler (ör. eklem gerilimi). */
  quantities?: Record<string, number>;
}

/** Elemanın bileşen sonucuna eklediği ayrık durum (karma sinyal bileşenleri). */
export interface ComponentDescription {
  state?: Record<string, string | number | boolean>;
  /** Model bacak kimliği → mantık seviyesi. */
  digitalLevels?: Record<string, LogicSymbol>;
  /** Bileşenin görsel durumuna eklenen alanlar (ışık, ekran, segment …). */
  visual?: ComponentVisualState;
}

export interface AnalogElement {
  readonly id: string;
  /** Sahip bileşen örneği kimliği. */
  readonly componentId: string;
  /** Eleman türü ('resistor', 'diode' ...). */
  readonly kind: string;
  /** Uçların bağlı olduğu devre düğümleri. */
  readonly nodes: number[];
  /** Her uç için bileşen bacak kimliği; iç düğümler için null. */
  readonly pins: (string | null)[];
  /** İstenen ek bilinmeyen (dal akımı vb.) sayısı. */
  readonly branchCount: number;
  /** `Circuit.finalize` tarafından atanır: ilk dal bilinmeyeninin indeksi (yoksa -1). */
  branchIndex: number;
  readonly nonlinear: boolean;
  /**
   * DC akım yolu bulunan uç çiftleri (`nodes` indeksleri); boşta düğüm analizinde kullanılır.
   * Tanımsızsa tüm uçlar birbirine DC yolla bağlı sayılır.
   */
  readonly dcPairs?: readonly (readonly [number, number])[];
  /** DC'de referansa (toprağa) tanımlı yolu olan uç indeksleri (ör. toprak referanslı sürücü çıkışı). */
  readonly dcGrounded?: readonly number[];
  /** İdeal gerilim tanımlı dal mı (gerilim kaynağı döngüsü denetimi için): [uçA, uçB, gerilim]. */
  voltageConstraint?(): readonly [number, number, number] | null;

  setup(ctx: SetupContext): void;
  /** DC veya geçici durum damgası; her Newton yinelemesinde çağrılır. */
  load(ctx: LoadContext): void;
  /** Çalışma noktasında küçük sinyal damgası. */
  loadAc?(ctx: AcLoadContext): void;
  /** Geçici durum başlangıcı: geçmiş durumları kurar. */
  initTransient?(ctx: TransientInitContext): void;
  /** Zaman adımı kabul edildiğinde geçmişi günceller. */
  accept?(ctx: AcceptContext): void;
  /**
   * Kabul edilen nokta KAYDEDİLDİKTEN sonra çağrılır: ayrık durum geçişleri (kontağın konum
   * değiştirmesi, kilidin kurulması, anahtarın açılması) burada yapılır. Geçiş `accept` içinde
   * yapılsaydı kaydedilen örnek, yeni durumla ama eski çözümle değerlendirilirdi (ör. iletime yeni
   * geçen tristörde (V_kesim − V_T0) / r_iletim = yüzlerce amperlik gerçek olmayan bir akım).
   * Durum değiştiyse `ctx.discontinuity = true` yapılır. Analizin son noktasında çağrılmaz.
   */
  commit?(ctx: AcceptContext): void;
  /** Reddedilen adımdan sonra yineleme belleğini son kabul edilen duruma döndürür. */
  reject?(): void;
  /** `time` anından KESİN sonra gelen ilk süreksizlik anı (yoksa Infinity). */
  nextBreakpoint?(time: number): number;
  /** Önerilen en büyük zaman adımı (ör. sinüs periyodunun kesri); yoksa Infinity. */
  maxTimeStep?(): number;
  /** Ayrık olay denetimi: olay adımın hangi kesrinde (0..1]; olay yoksa > 1. */
  checkEvent?(ctx: EventContext): number;
  /** DC çözümünde ayrık durumu günceller; durum değiştiyse true (yeniden çözüm gerekir). */
  dcStateUpdate?(x: Float64Array): boolean;
  /** Etkileşimli bileşen durumu değişikliği; devre davranışı değiştiyse true. */
  setComponentState?(state: ParameterMap, time: number): boolean;
  /** DC taraması / ölçüm için bağımsız kaynak değerini ayarlar. */
  setSourceValue?(value: number): void;
  /** Bağımsız kaynağın t anındaki değeri. */
  sourceValueAt?(time: number): number;
  /** Bileşen sonucuna eklenecek ayrık durum ve mantık seviyeleri. */
  describeComponent?(x: Float64Array, time: number): ComponentDescription;
  /** Uç akımları ve güç. `x` yakınsamış çözümdür. */
  probe(x: Float64Array, time: number): ElementProbe;
}

export class Circuit {
  /** Düğüm adları; indeks = düğüm numarası, 0 = toprak. */
  readonly nodeNames: string[] = ['0'];
  readonly elements: AnalogElement[] = [];
  /** Dal bilinmeyenlerinin etiketleri (`<elemanKimliği>#<sıra>`). */
  readonly branchLabels: string[] = [];
  private finalized = false;
  private totalUnknowns = 0;
  private readonly elementById = new Map<string, AnalogElement>();

  addNode(name: string): number {
    if (this.finalized) throw new Error('Devre sonlandırıldı; düğüm eklenemez.');
    this.nodeNames.push(name);
    return this.nodeNames.length - 1;
  }

  addElement(element: AnalogElement): void {
    if (this.finalized) throw new Error('Devre sonlandırıldı; eleman eklenemez.');
    if (this.elementById.has(element.id)) {
      throw new Error(`Yinelenen eleman kimliği: ${element.id}`);
    }
    for (const node of element.nodes) {
      if (!Number.isInteger(node) || node < 0 || node >= this.nodeNames.length) {
        throw new RangeError(`'${element.id}' elemanı geçersiz düğüme bağlı: ${node}`);
      }
    }
    this.elements.push(element);
    this.elementById.set(element.id, element);
  }

  /** Dal bilinmeyenlerini atar. Bundan sonra yapı değiştirilemez. */
  finalize(): void {
    if (this.finalized) return;
    let next = this.nodeNames.length - 1;
    for (const element of this.elements) {
      if (element.branchCount > 0) {
        element.branchIndex = next;
        for (let i = 0; i < element.branchCount; i++) this.branchLabels.push(`${element.id}#${i}`);
        next += element.branchCount;
      } else {
        element.branchIndex = -1;
      }
    }
    this.totalUnknowns = next;
    this.finalized = true;
  }

  get isFinalized(): boolean {
    return this.finalized;
  }

  /** Düğüm sayısı (toprak dahil). */
  get nodeCount(): number {
    return this.nodeNames.length;
  }

  /** Düğüm gerilimi bilinmeyeni sayısı. */
  get nodeUnknowns(): number {
    return this.nodeNames.length - 1;
  }

  get unknownCount(): number {
    if (!this.finalized) throw new Error('Devre henüz sonlandırılmadı.');
    return this.totalUnknowns;
  }

  /** Devre düğümü -> bilinmeyen indeksi (toprak -> n). */
  eq(node: number): number {
    return node === GROUND_NODE ? this.totalUnknowns : node - 1;
  }

  getElement(id: string): AnalogElement | undefined {
    return this.elementById.get(id);
  }

  elementsOfComponent(componentId: string): AnalogElement[] {
    return this.elements.filter((element) => element.componentId === componentId);
  }
}
