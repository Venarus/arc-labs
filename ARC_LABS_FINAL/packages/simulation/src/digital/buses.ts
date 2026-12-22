/**
 * Seri veri yolu dizini: aynı kablolara bağlı I²C, SPI, UART ve adreslenebilir LED uçlarını bulur.
 *
 * Karma sinyal analizinde her sayısal kenar birkaç analog adım ister. Bir OLED ekranın tek karesi
 * on binlerce kenardır; hepsi çözülseydi canlı simülasyon gerçek zamanın çok gerisinde kalırdı.
 * Bu yüzden mikrodenetleyici, karşısındaki yonga bu dizine kayıtlıysa veriyi BAYT düzeyinde aktarır:
 * aktarımın süresi, adres/ACK sonucu ve yonganın davranışı aynıdır, yalnızca bit bit dalga biçimi
 * çözülmez. Dalga biçimi yine de çizilir:
 *   - hatta osiloskop ya da mantık çözümleyici varsa her bayt için,
 *   - hatta bu dizine kayıtlı olmayan bir sayısal giriş (ör. 74HC595) varsa her bayt için,
 *   - aksi halde yalnızca temsilî olarak (bkz. `WaveformBudget`).
 *
 * Bağlantı gerçekten kablolardan okunur: iki uç ancak aynı düğümdeyse, küçük bir seri dirençle ya da
 * o anda ileten bir seviye çevirici / hat sürücüsü üzerinden birbirine ulaşıyorsa aynı hattadır.
 * Yanlış kablolanmış ya da beslenmeyen yonga yanıt vermez.
 */

import type { DigitalKernel } from './kernel.ts';

/** I²C bağımlı biriminin bayt düzeyindeki davranışı. */
export interface I2cTarget {
  /** 7 bit adres bu birime mi ait. */
  matches(address: number): boolean;
  /** Başlangıç (yinelenen başlangıç dahil). `false` adresi onaylamaz (NACK). */
  start?(read: boolean, address: number): boolean | void;
  /** Ana birimden gelen bayt; `false` baytı onaylamaz (NACK). */
  write(byte: number): boolean | void;
  /** Ana birime gidecek sıradaki bayt. */
  read(): number;
  stop?(): void;
}

/** SPI bağımlı biriminin saat darbesi düzeyindeki davranışı (kip 0 ve 3: yükselen kenarda örnekleme). */
export interface SpiTarget {
  /** Yonga seçildiğinde. */
  select?(): void;
  /** Yonga bırakıldığında. */
  deselect?(): void;
  /** Yükselen saat kenarında örneklenen MOSI biti. */
  clock(mosi: number): void;
  /** MISO'da hazır bekleyen bit: 0, 1 ya da -1 (yüksek empedans). */
  miso(): number;
  /** Tam bayt aktarımı için hızlı yol (isteğe bağlı); MISO baytını döner. */
  exchange?(byte: number): number;
}

interface Endpoint {
  readonly componentId: string;
  /** Yonga besleniyor ve hattı dinliyor mu. */
  active(): boolean;
  /** Bit düzeyindeki alıcıyı verilen ana kadar susturur (aynı veri iki kez alınmasın). */
  muteUntil(timePs: number): void;
}

export interface I2cEndpoint extends Endpoint {
  readonly sda: number;
  readonly scl: number;
  readonly target: I2cTarget;
}

export interface SpiEndpoint extends Endpoint {
  readonly sck: number;
  /** Bağlı değilse -1. */
  readonly mosi: number;
  readonly miso: number;
  readonly target: SpiTarget;
  selected(): boolean;
  /**
   * Seçim ve veri/komut uçlarının ağları (`cs`, `dc`). Ekran kitaplıkları bir komut dizisini, her
   * uç değişiminin çözülmesini beklemeden doğrudan gönderebilmek için kullanır.
   */
  readonly controls?: Readonly<Record<string, number>>;
  /** `controls` ile gönderim: `dc` false ise komut, true ise veri. */
  send?(bytes: Uint8Array, dc: boolean): void;
}

export interface PixelEndpoint extends Endpoint {
  readonly din: number;
  /** Sıfırlama aralığıyla biten tam çerçeve. */
  receive(bytes: Uint8Array, timePs: number): void;
}

export interface SerialEndpoint extends Endpoint {
  readonly rx: number;
  receive(byte: number, baud: number, timePs: number): void;
}

/** Havadan yayılan sinyali (radyo modülleri) dinleyen alıcı. */
export interface AirListener {
  readonly componentId: string;
  readonly channel: string;
  active(): boolean;
  receive(signal: unknown, from: string, timePs: number): void;
}

interface Link {
  readonly to: number;
  readonly active: (() => boolean) | null;
}

const EMPTY: ReadonlySet<number> = new Set<number>();

export class Buses {
  readonly i2c: I2cEndpoint[] = [];
  readonly spi: SpiEndpoint[] = [];
  readonly pixels: PixelEndpoint[] = [];
  readonly serial: SerialEndpoint[] = [];
  readonly air: AirListener[] = [];

  private readonly links = new Map<number, Link[]>();
  private readonly rails = new Set<number>();
  private readonly listeners = new Map<number, Set<string>>();
  private readonly observed = new Set<number>();
  private readonly cache = new Map<number, ReadonlySet<number>>();

  /** Besleme ya da toprak düğümü: hatlar bu düğümler üzerinden birleşmez. */
  noteRail(net: number): void {
    if (net < 0) return;
    this.rails.add(net);
    this.cache.clear();
  }

  /** Bu düğümü okuyan bir sayısal giriş var. */
  noteListener(net: number, componentId: string): void {
    if (net < 0) return;
    const existing = this.listeners.get(net);
    if (existing === undefined) this.listeners.set(net, new Set([componentId]));
    else existing.add(componentId);
  }

  /** Sinyali aynı kanalı dinleyen, beslenen öteki modüllere ulaştırır; kaç alıcının duyduğunu döner. */
  broadcast(channel: string, from: string, signal: unknown, timePs: number): number {
    let heard = 0;
    for (const listener of this.air) {
      if (listener.channel !== channel || listener.componentId === from || !listener.active()) continue;
      listener.receive(signal, from, timePs);
      heard++;
    }
    return heard;
  }

  /** Bu düğüm bir ölçü aletiyle izleniyor: dalga biçimi her zaman tam çizilir. */
  observe(net: number): void {
    if (net >= 0) this.observed.add(net);
  }

  /** `from` düğümündeki sayısal bilgi `to` düğümüne geçer (hat sürücüsü, tek yönlü tampon). */
  link(from: number, to: number, active: (() => boolean) | null = null): void {
    if (from < 0 || to < 0 || from === to) return;
    const existing = this.links.get(from);
    if (existing === undefined) this.links.set(from, [{ to, active }]);
    else existing.push({ to, active });
    this.cache.clear();
  }

  /** İki düğüm aynı hattın parçasıdır (küçük seri direnç, seviye çevirici, kapalı anahtar). */
  join(a: number, b: number, active: (() => boolean) | null = null): void {
    this.link(a, b, active);
    this.link(b, a, active);
  }

  /** `net` düğümünden bakıldığında aynı hatta sayılan düğümler. */
  reach(net: number): ReadonlySet<number> {
    if (net < 0 || this.rails.has(net)) return EMPTY;
    const cached = this.cache.get(net);
    if (cached !== undefined) return cached;
    const found = new Set<number>([net]);
    const queue = [net];
    let conditional = false;
    while (queue.length > 0) {
      for (const link of this.links.get(queue.pop() as number) ?? []) {
        if (link.active !== null) {
          conditional = true;
          if (!link.active()) continue;
        }
        if (found.has(link.to) || this.rails.has(link.to)) continue;
        found.add(link.to);
        queue.push(link.to);
      }
    }
    if (!conditional) this.cache.set(net, found);
    return found;
  }

  isObserved(net: number): boolean {
    if (this.observed.size === 0) return false;
    for (const reached of this.reach(net)) if (this.observed.has(reached)) return true;
    return false;
  }

  /** Hatta, verilen bileşenler dışında bir sayısal giriş var mı. */
  hasOtherListener(net: number, known: ReadonlySet<string>): boolean {
    for (const reached of this.reach(net)) {
      for (const componentId of this.listeners.get(reached) ?? []) if (!known.has(componentId)) return true;
    }
    return false;
  }

  /* ------------------------------- I²C ------------------------------- */

  /** Her iki hattı da bu ana birimle ortak olan, beslenen birimler. */
  i2cOn(sda: number, scl: number): I2cEndpoint[] {
    if (this.i2c.length === 0) return [];
    const data = this.reach(sda);
    const clock = this.reach(scl);
    return this.i2c.filter((endpoint) => data.has(endpoint.sda) && clock.has(endpoint.scl) && endpoint.active());
  }

  /* ------------------------------- SPI ------------------------------- */

  /** Saat hattı ortak olan, beslenen birimler (seçili olmayanlar dahil). */
  spiOn(sck: number): SpiEndpoint[] {
    if (this.spi.length === 0) return [];
    const clock = this.reach(sck);
    return this.spi.filter((endpoint) => clock.has(endpoint.sck) && endpoint.active());
  }

  /**
   * Bir bayt aktarır; ana birimin MISO hattında okunan baytı döner. Zincirlenmiş birimlerde (bir
   * birimin çıkışı ötekinin girişine bağlı) her birim bir öncekinin o anda dışarı verdiği baytı alır.
   */
  exchangeSpi(endpoints: readonly SpiEndpoint[], mosi: number, miso: number, byte: number): number {
    const pending = endpoints.filter((endpoint) => endpoint.selected());
    if (pending.length === 0) return 0xff;
    const masterIn = this.reach(miso);
    let received = 0xff;
    const lines: { nets: ReadonlySet<number>; byte: number }[] = [{ nets: this.reach(mosi), byte }];
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index] as { nets: ReadonlySet<number>; byte: number };
      for (let i = 0; i < pending.length; i++) {
        const endpoint = pending[i] as SpiEndpoint;
        if (!line.nets.has(endpoint.mosi)) continue;
        pending.splice(i--, 1);
        const out = exchangeByte(endpoint.target, line.byte);
        if (endpoint.miso < 0) continue;
        if (masterIn.has(endpoint.miso)) received &= out;
        lines.push({ nets: this.reach(endpoint.miso), byte: out });
      }
    }
    // Veri girişi bu hatta olmayan ama veri veren birimler (ör. yalnızca okunan çeviriciler).
    for (const endpoint of pending) {
      if (endpoint.mosi < 0 && masterIn.has(endpoint.miso)) received &= exchangeByte(endpoint.target, 0xff);
    }
    return received;
  }

  /** Seçim ve veri/komut uçları tam olarak eşleşen birim (ekran kitaplıklarının hızlı yolu). */
  spiDirect(sck: number, mosi: number, controls: Readonly<Record<string, number>>): SpiEndpoint | null {
    const data = this.reach(mosi);
    for (const endpoint of this.spiOn(sck)) {
      if (endpoint.send === undefined || !data.has(endpoint.mosi)) continue;
      const wired = Object.entries(controls).every(([name, net]) => {
        const own = endpoint.controls?.[name] ?? -1;
        // Yonga ucu sabit seviyeye bağlıysa (CS → GND) denetleyicinin o ucu sürmesi gerekmez.
        if (net < 0) return own < 0 || this.rails.has(own);
        return own < 0 || this.rails.has(own) || this.reach(net).has(own);
      });
      if (wired) return endpoint;
    }
    return null;
  }

  /* --------------------------- UART ve LED --------------------------- */

  serialOn(tx: number): SerialEndpoint[] {
    if (this.serial.length === 0) return [];
    const line = this.reach(tx);
    return this.serial.filter((endpoint) => line.has(endpoint.rx) && endpoint.active());
  }

  pixelsOn(data: number): PixelEndpoint[] {
    if (this.pixels.length === 0) return [];
    const line = this.reach(data);
    return this.pixels.filter((endpoint) => line.has(endpoint.din) && endpoint.active());
  }
}

/** Baytı saat saat ya da birimin hızlı yoluyla aktarır (en anlamlı bit önce). */
export function exchangeByte(target: SpiTarget, byte: number): number {
  if (target.exchange !== undefined) return target.exchange(byte) & 0xff;
  let received = 0;
  for (let bit = 7; bit >= 0; bit--) {
    received = (received << 1) | (target.miso() === 0 ? 0 : 1);
    target.clock((byte >> bit) & 1);
  }
  return received;
}

const REGISTRY = new WeakMap<DigitalKernel, Buses>();

/** Çekirdeğin veri yolu dizini (ilk istekte oluşturulur). */
export function busesOf(kernel: DigitalKernel): Buses {
  let buses = REGISTRY.get(kernel);
  if (buses === undefined) {
    buses = new Buses();
    REGISTRY.set(kernel, buses);
  }
  return buses;
}

/**
 * Temsilî dalga biçimi bütçesi. Ölçülmeyen bir hatta her baytın çizilmesi gerekmez; ilk baytlar ve
 * sonrasında saniyede birkaç düzine bayt çizilir (hat boş görünmez, simülasyon da yavaşlamaz).
 */
export class WaveformBudget {
  private tokens: number;
  private readonly capacity: number;
  private readonly refillPerSecond: number;
  private lastPs = 0;

  constructor(capacity = 48, refillPerSecond = 48) {
    this.capacity = capacity;
    this.tokens = capacity;
    this.refillPerSecond = refillPerSecond;
  }

  /** `count` baytlık çerçevenin tamamı çizilebiliyorsa bütçeden düşer. */
  take(count: number, timePs: number): boolean {
    this.tokens = Math.min(this.capacity, this.tokens + ((timePs - this.lastPs) / 1e12) * this.refillPerSecond);
    this.lastPs = timePs;
    if (this.tokens < count) return false;
    this.tokens -= count;
    return true;
  }
}
