/**
 * Dalga biçimi ölçüm işlevleri (osiloskop ve multimetre AC kipleri).
 *
 * Tüm işlevler DÜZENSİZ örneklenmiş (uyarlamalı adımlı) veriler üzerinde çalışır:
 * tümlevler yamuk kuralıyla, eşik geçişleri doğrusal ara değerlemeyle hesaplanır.
 * Sonuçlar yalnızca verilen simülasyon örneklerinden türetilir.
 */

export interface WaveformMeasurements {
  minimum: number;
  maximum: number;
  /** Tepeden tepeye gerilim. */
  peakToPeak: number;
  /** Ölçüm penceresindeki ortalama (DC bileşen). */
  mean: number;
  /** Gerçek RMS (DC dahil). */
  rms: number;
  /** AC bileşenin RMS değeri (ortalama çıkarılmış). */
  acRms: number;
  /** Temel frekans (Hz); en az bir tam periyot bulunamazsa null. */
  frequency: number | null;
  period: number | null;
  /** Görev oranı (0..1): orta seviyenin üstünde kalınan süre / periyot; hesaplanamazsa null. */
  dutyCycle: number | null;
  /** Ölçümde kullanılan tam periyot sayısı. */
  cycles: number;
  /** Ortalama ve RMS hesabının yapıldığı pencere (tam periyotlar varsa onlara hizalanır). */
  windowStart: number;
  windowEnd: number;
}

/** [from, to] aralığında yamuk kuralıyla ∫ f(v) dt. Uç noktalar doğrusal ara değerlenir. */
function integrate(time: ArrayLike<number>, values: ArrayLike<number>, from: number, to: number, f: (v: number) => number): number {
  let total = 0;
  const count = Math.min(time.length, values.length);
  for (let i = 1; i < count; i++) {
    let t0 = time[i - 1] as number;
    let t1 = time[i] as number;
    if (t1 <= from || t0 >= to || t1 === t0) continue;
    let v0 = values[i - 1] as number;
    let v1 = values[i] as number;
    const slope = (v1 - v0) / (t1 - t0);
    if (t0 < from) {
      v0 += slope * (from - t0);
      t0 = from;
    }
    if (t1 > to) {
      v1 -= slope * (t1 - to);
      t1 = to;
    }
    // Doğrusal parça üzerinde f doğrusal değilse (v²) Simpson kuralı kesin sonuç verir.
    const middle = f((v0 + v1) / 2);
    total += ((t1 - t0) * (f(v0) + 4 * middle + f(v1))) / 6;
  }
  return total;
}

/** `level` seviyesinin geçildiği anlar (histerezisli); `rising`: yükselen geçişler. */
export function levelCrossings(
  time: ArrayLike<number>,
  values: ArrayLike<number>,
  level: number,
  rising: boolean,
  hysteresis = 0,
  from = Number.NEGATIVE_INFINITY,
  to = Number.POSITIVE_INFINITY,
): number[] {
  const crossings: number[] = [];
  const count = Math.min(time.length, values.length);
  // Histerezis: geçiş sayılmadan önce sinyal karşı bandın ötesine geçmiş olmalıdır.
  let armed = false;
  for (let i = 0; i < count; i++) {
    const t = time[i] as number;
    const v = values[i] as number;
    if (rising ? v < level - hysteresis : v > level + hysteresis) armed = true;
    if (i === 0 || !armed) continue;
    const previous = values[i - 1] as number;
    const crossed = rising ? previous < level && v >= level : previous > level && v <= level;
    if (!crossed) continue;
    const t0 = time[i - 1] as number;
    const at = v === previous ? t : t0 + ((t - t0) * (level - previous)) / (v - previous);
    armed = false;
    if (at >= from && at <= to) crossings.push(at);
  }
  return crossings;
}

/** Bir zaman penceresindeki dalga biçimi ölçümleri. */
export function measureWaveform(
  time: ArrayLike<number>,
  values: ArrayLike<number>,
  from = Number.NEGATIVE_INFINITY,
  to = Number.POSITIVE_INFINITY,
): WaveformMeasurements {
  const count = Math.min(time.length, values.length);
  if (count === 0) {
    return { minimum: Number.NaN, maximum: Number.NaN, peakToPeak: Number.NaN, mean: Number.NaN, rms: Number.NaN, acRms: Number.NaN, frequency: null, period: null, dutyCycle: null, cycles: 0, windowStart: Number.NaN, windowEnd: Number.NaN };
  }
  const start = Math.max(from, time[0] as number);
  const end = Math.min(to, time[count - 1] as number);
  let minimum = Number.POSITIVE_INFINITY;
  let maximum = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < count; i++) {
    const t = time[i] as number;
    if (t < start || t > end) continue;
    const v = values[i] as number;
    if (v < minimum) minimum = v;
    if (v > maximum) maximum = v;
  }
  if (!Number.isFinite(minimum)) {
    // Pencere iki örnek arasına düşüyor: uç değerleri ara değerle.
    minimum = maximum = integrate(time, values, start, end, (v) => v) / Math.max(end - start, Number.MIN_VALUE);
  }
  const peakToPeak = maximum - minimum;
  const middle = (maximum + minimum) / 2;
  const hysteresis = peakToPeak * 0.05;
  const rising = peakToPeak > 0 ? levelCrossings(time, values, middle, true, hysteresis, start, end) : [];
  const falling = peakToPeak > 0 ? levelCrossings(time, values, middle, false, hysteresis, start, end) : [];

  let windowStart = start;
  let windowEnd = end;
  let frequency: number | null = null;
  let period: number | null = null;
  let dutyCycle: number | null = null;
  let cycles = 0;
  if (rising.length >= 2) {
    cycles = rising.length - 1;
    windowStart = rising[0] as number;
    windowEnd = rising[rising.length - 1] as number;
    period = (windowEnd - windowStart) / cycles;
    frequency = 1 / period;
    // Yüksek süre: her yükselen geçişten sonraki ilk düşen geçişe kadar.
    let high = 0;
    let counted = 0;
    for (let k = 0; k < cycles; k++) {
      const up = rising[k] as number;
      const next = rising[k + 1] as number;
      const down = falling.find((t) => t > up && t <= next);
      if (down === undefined) continue;
      high += down - up;
      counted++;
    }
    if (counted === cycles) dutyCycle = high / (windowEnd - windowStart);
  }
  const duration = windowEnd - windowStart;
  let mean: number;
  let rms: number;
  if (duration > 0) {
    mean = integrate(time, values, windowStart, windowEnd, (v) => v) / duration;
    rms = Math.sqrt(integrate(time, values, windowStart, windowEnd, (v) => v * v) / duration);
  } else {
    mean = values[0] as number;
    rms = Math.abs(mean);
  }
  const acRms = Math.sqrt(Math.max(0, rms * rms - mean * mean));
  return { minimum, maximum, peakToPeak, mean, rms, acRms, frequency, period, dutyCycle, cycles, windowStart, windowEnd };
}

/** Doğrusal ara değerleme ile t anındaki değer (uçlarda sabit sürdürülür). */
export function valueAt(time: ArrayLike<number>, values: ArrayLike<number>, at: number): number {
  const count = Math.min(time.length, values.length);
  if (count === 0) return Number.NaN;
  if (at <= (time[0] as number)) return values[0] as number;
  if (at >= (time[count - 1] as number)) return values[count - 1] as number;
  let low = 0;
  let high = count - 1;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if ((time[middle] as number) <= at) low = middle;
    else high = middle;
  }
  const t0 = time[low] as number;
  const t1 = time[high] as number;
  const v0 = values[low] as number;
  const v1 = values[high] as number;
  return t1 === t0 ? v1 : v0 + ((v1 - v0) * (at - t0)) / (t1 - t0);
}

/** Düzgün aralıklı yeniden örnekleme (ekran / kayıt belleği). */
export function resample(time: ArrayLike<number>, values: ArrayLike<number>, start: number, end: number, samples: number): { time: Float64Array; values: Float64Array } {
  const count = Math.max(2, Math.floor(samples));
  const outTime = new Float64Array(count);
  const outValues = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    const t = start + ((end - start) * i) / (count - 1);
    outTime[i] = t;
    outValues[i] = valueAt(time, values, t);
  }
  return { time: outTime, values: outValues };
}
