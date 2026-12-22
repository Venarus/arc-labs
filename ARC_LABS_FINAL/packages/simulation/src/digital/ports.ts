/**
 * Sayısal aygıtların analog uçları.
 *
 * Bir sayısal model (DAC, sayısal potansiyometre, mikrodenetleyicinin DAC bacağı, sayısal
 * denetimli sensör) yalnızca mantık seviyesi değil, ara gerilim ve direnç de sürebilir. Bu arayüzler
 * aygıtın gördüğü yüzdür; karma sinyal analizinde `mixed-signal/portBridges.ts` onları analog
 * devreye bağlar. Saf sayısal analizde gerilim çıkışı en yakın mantık seviyesine yuvarlanır.
 */

/** Toprak bacağına göre denetimli Thévenin kaynağı. */
export interface AnalogPort {
  /**
   * Hedefi değiştirir. `volts` null ise uç bırakılır (yüksek empedans). `ohms` verilmezse
   * kurulumdaki çıkış direnci kullanılır.
   */
  set(volts: number | null, ohms?: number): void;
}

/** İki bacak arasında denetimli direnç (sayısal potansiyometre, analog anahtar, optik çıkış). */
export interface ResistancePort {
  /** Direnci değiştirir; `Infinity` yolu açar. */
  set(ohms: number): void;
}

export interface AnalogPortOptions {
  /** Çıkış direnci (Ω). */
  resistance?: number;
  /** Yeni hedefe geçiş süresi (s); sıçramanın çözücüyü zorlamaması için sıfır olamaz. */
  transition?: number;
}

export interface ResistancePortOptions {
  /** Yeni dirence geçiş süresi (s). */
  transition?: number;
  /** true: aygıt beslenmese de direnç korunur (ör. mekanik kontak). */
  unpowered?: boolean;
}
