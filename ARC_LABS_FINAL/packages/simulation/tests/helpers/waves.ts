/** Dalga biçimi ölçümleri: eşik geçişleri, dönem, görev oranı, ortalama. */
import type { BenchRun } from './bench.ts';

export interface Crossing {
  time: number;
  rising: boolean;
}

/** Bir düğümün `level` gerilimini geçtiği anlar (doğrusal ara değerle). */
export function crossings(run: BenchRun, net: string, level: number, after = 0): Crossing[] {
  const [time, wave] = [run.time, run.wave(`v(${net})`)];
  const found: Crossing[] = [];
  for (let k = 1; k < time.length; k++) {
    const [before, now] = [(wave[k - 1] as number) - level, (wave[k] as number) - level];
    if (before < 0 === now < 0) continue;
    const at = (time[k - 1] as number) + (((time[k] as number) - (time[k - 1] as number)) * before) / (before - now);
    if (at >= after) found.push({ time: at, rising: now >= 0 });
  }
  return found;
}

/** Yükselen kenarlardan ölçülen ortalama frekans (Hz). */
export function frequency(run: BenchRun, net: string, level: number, after = 0): number {
  const rising = crossings(run, net, level, after).filter((edge) => edge.rising);
  const [first, last] = [rising[0], rising.at(-1)];
  if (first === undefined || last === undefined || rising.length < 2) return 0;
  return (rising.length - 1) / (last.time - first.time);
}

/** Tam dönemler üzerinden, `level` üstünde geçen sürenin payı (0 … 1). */
export function duty(run: BenchRun, net: string, level: number, after = 0): number {
  const edges = crossings(run, net, level, after);
  const start = edges.findIndex((edge) => edge.rising);
  const end = edges.findLastIndex((edge) => edge.rising);
  if (start < 0 || end <= start) return 0;
  let high = 0;
  for (let k = start; k < end; k += 2) high += (edges[k + 1] as Crossing).time - (edges[k] as Crossing).time;
  return high / ((edges[end] as Crossing).time - (edges[start] as Crossing).time);
}

/** `from`tan sona kadar zaman ağırlıklı ortalama. */
export function average(run: BenchRun, net: string, from: number): number {
  const [time, wave] = [run.time, run.wave(`v(${net})`)];
  let [sum, span] = [0, 0];
  for (let k = 1; k < time.length; k++) {
    if ((time[k - 1] as number) < from) continue;
    const dt = (time[k] as number) - (time[k - 1] as number);
    sum += (((wave[k] as number) + (wave[k - 1] as number)) / 2) * dt;
    span += dt;
  }
  return span > 0 ? sum / span : Number.NaN;
}

/** Tepeden tepeye dalgalanma. */
export function ripple(run: BenchRun, net: string, from: number): number {
  let [low, high] = [Infinity, -Infinity];
  run.wave(`v(${net})`).forEach((value, k) => {
    if ((run.time[k] as number) < from) return;
    low = Math.min(low, value);
    high = Math.max(high, value);
  });
  return high - low;
}

/** Belirli bir andan sonraki ilk geçiş. */
export function next(edges: readonly Crossing[], after: number, rising: boolean): number {
  return edges.find((edge) => edge.time > after && edge.rising === rising)?.time ?? Number.NaN;
}
