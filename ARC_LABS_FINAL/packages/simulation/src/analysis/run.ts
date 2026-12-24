/**
 * Adım adım yürütülebilen analiz arayüzü.
 *
 * Uzun analizler (tarama, AC, geçici durum, sayısal) küçük iş birimlerine
 * (`step`) bölünür; motor bu birimleri zaman dilimleri halinde çalıştırır.
 * Böylece duraklatma, sürdürme, iptal ve ilerleme bildirimi analiz
 * çekirdeğinden bağımsız olarak, olay döngüsünü kilitlemeden sağlanır.
 */
export interface AnalysisRun {
  /** Tamamlandı mı (başarıyla veya hatayla). */
  readonly done: boolean;
  /** Hata ile mi sonlandı. */
  readonly failed: boolean;
  /** İlerleme oranı (0..1). */
  readonly fraction: number;
  /** Ulaşılan simülasyon zamanı (s); zaman tabanlı olmayan analizlerde 0. */
  readonly simulationTime: number;
  /** Tamamlanan iş birimi sayısı. */
  readonly steps: number;
  /** Bir iş birimi (bir tarama noktası / bir zaman adımı) yürütür. `done` iken çağrılmamalıdır. */
  step(): void;
  /** Gerçek zamana yetişemeyen canlı çalıştırmada kaba, yetişince yeniden ince çözünürlük. */
  setCoarse?(coarse: boolean): void;
}

/** Bir analizi eşzamanlı olarak sonuna kadar yürütür (testler ve betikler için). */
export function runToCompletion(run: AnalysisRun): void {
  while (!run.done) run.step();
}
