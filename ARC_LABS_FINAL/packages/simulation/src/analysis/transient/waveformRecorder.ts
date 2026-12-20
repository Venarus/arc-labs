/**
 * Sınırlı bellekli dalga biçimi kaydedici.
 *
 * - 'decimate': kapasite dolduğunda saklanan örnekler ikide bire indirilir ve
 *   sonraki örneklerde adım (stride) iki katına çıkar; tüm geçmiş azaltılmış
 *   çözünürlükte korunur.
 * - 'ring': yalnızca son `capacity` örnek tutulur (sürekli çalışan simülasyonlar).
 *
 * Bellek kullanımı kayıt boyunca sabittir: (sinyal sayısı + 1) · kapasite · 8 bayt.
 */
export class WaveformRecorder {
  readonly capacity: number;
  readonly signalCount: number;
  readonly mode: 'decimate' | 'ring';
  private readonly time: Float64Array;
  private readonly data: Float64Array[];
  private count = 0;
  private head = 0; // halka modunda yazma konumu
  private stride = 1;
  private skipped = 0;
  private total = 0;
  private lastTime = Number.NaN;
  private readonly lastValues: Float64Array;
  private lastStored = true;

  constructor(signalCount: number, capacity: number, mode: 'decimate' | 'ring' = 'decimate') {
    this.signalCount = signalCount;
    this.capacity = Math.max(4, Math.floor(capacity));
    this.mode = mode;
    this.time = new Float64Array(this.capacity);
    this.data = [];
    for (let i = 0; i < signalCount; i++) this.data.push(new Float64Array(this.capacity));
    this.lastValues = new Float64Array(signalCount);
  }

  /** Kaydedilen (kabul edilen) toplam örnek sayısı. */
  get totalSamples(): number {
    return this.total;
  }

  get storedSamples(): number {
    return this.count;
  }

  get storedEvery(): number {
    return this.stride;
  }

  get bytes(): number {
    return (this.signalCount + 1) * this.capacity * 8;
  }

  /** Bir örnek ekler. `values` uzunluğu sinyal sayısına eşit olmalıdır. */
  push(time: number, values: Float64Array): void {
    this.total++;
    this.lastTime = time;
    this.lastValues.set(values);
    if (this.mode === 'ring') {
      this.time[this.head] = time;
      for (let i = 0; i < this.signalCount; i++) (this.data[i] as Float64Array)[this.head] = values[i] as number;
      this.head = (this.head + 1) % this.capacity;
      if (this.count < this.capacity) this.count++;
      this.lastStored = true;
      return;
    }
    if (this.skipped + 1 < this.stride) {
      this.skipped++;
      this.lastStored = false;
      return;
    }
    this.skipped = 0;
    if (this.count === this.capacity) this.compact();
    this.time[this.count] = time;
    for (let i = 0; i < this.signalCount; i++) (this.data[i] as Float64Array)[this.count] = values[i] as number;
    this.count++;
    this.lastStored = true;
  }

  /** Saklanan örnekleri ikide bire indirir. */
  private compact(): void {
    const kept = Math.ceil(this.count / 2);
    for (let k = 0; k < kept; k++) {
      this.time[k] = this.time[2 * k] as number;
      for (let i = 0; i < this.signalCount; i++) {
        const series = this.data[i] as Float64Array;
        series[k] = series[2 * k] as number;
      }
    }
    this.count = kept;
    this.stride *= 2;
  }

  /** Kaydı zaman sıralı dizilere dönüştürür. Son kabul edilen örnek her zaman dahildir. */
  finish(): { time: Float64Array; values: Float64Array[]; decimated: boolean; storedEvery: number } {
    if (this.mode === 'ring') {
      const time = new Float64Array(this.count);
      const values = this.data.map(() => new Float64Array(this.count));
      const start = this.count < this.capacity ? 0 : this.head;
      for (let k = 0; k < this.count; k++) {
        const source = (start + k) % this.capacity;
        time[k] = this.time[source] as number;
        for (let i = 0; i < this.signalCount; i++) {
          (values[i] as Float64Array)[k] = (this.data[i] as Float64Array)[source] as number;
        }
      }
      return { time, values, decimated: this.total > this.count, storedEvery: 1 };
    }
    const appendLast = !this.lastStored && this.total > 0;
    const length = this.count + (appendLast ? 1 : 0);
    const time = new Float64Array(length);
    time.set(this.time.subarray(0, this.count));
    const values = this.data.map((series) => {
      const copy = new Float64Array(length);
      copy.set(series.subarray(0, this.count));
      return copy;
    });
    if (appendLast) {
      time[this.count] = this.lastTime;
      for (let i = 0; i < this.signalCount; i++) (values[i] as Float64Array)[this.count] = this.lastValues[i] as number;
    }
    return { time, values, decimated: this.stride > 1, storedEvery: this.stride };
  }
}
