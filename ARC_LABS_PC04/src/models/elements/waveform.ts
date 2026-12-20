/**
 * Zamana bağlı kaynak dalga biçimleri: değer, süreksizlik (kırılma) noktaları
 * ve önerilen en büyük adım. Tüm büyüklükler SI birimlerindedir.
 */

export type WaveformSpec =
  | { type: 'dc'; value: number }
  | {
      type: 'sine';
      offset: number;
      amplitude: number;
      frequency: number;
      phaseDeg?: number;
      delay?: number;
      /** Üstel sönüm katsayısı (1/s). */
      damping?: number;
    }
  | {
      type: 'pulse';
      low: number;
      high: number;
      delay: number;
      rise: number;
      fall: number;
      /** Yüksek seviyede kalma süresi (yükselme/düşme hariç). */
      width: number;
      period: number;
    }
  | {
      type: 'triangle';
      offset: number;
      amplitude: number;
      frequency: number;
      phaseDeg?: number;
      /** Yükselen kısmın periyoda oranı (0..1); 0.5 simetrik üçgen, 1'e yakın testere dişi. */
      symmetry?: number;
      delay?: number;
    }
  | {
      type: 'pwl';
      /** [zaman, değer] çiftleri; zamanlar kesin artan. */
      points: [number, number][];
      /** true ise son noktadan sonra baştan yinelenir. */
      repeat?: boolean;
    };

export class WaveformError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WaveformError';
  }
}

function requireFinite(name: string, value: number): void {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new WaveformError(`Dalga biçimi parametresi '${name}' sonlu bir sayı olmalı (verilen ${String(value)}).`);
  }
}

/** Dalga biçimi tanımını doğrular ve türetilmiş varsayılanları doldurur. */
export function normalizeWaveform(spec: WaveformSpec): WaveformSpec {
  switch (spec.type) {
    case 'dc':
      requireFinite('value', spec.value);
      return spec;
    case 'sine': {
      requireFinite('offset', spec.offset);
      requireFinite('amplitude', spec.amplitude);
      requireFinite('frequency', spec.frequency);
      if (spec.frequency < 0) throw new WaveformError('Frekans negatif olamaz.');
      const delay = spec.delay ?? 0;
      const damping = spec.damping ?? 0;
      const phaseDeg = spec.phaseDeg ?? 0;
      requireFinite('delay', delay);
      requireFinite('damping', damping);
      requireFinite('phaseDeg', phaseDeg);
      return { ...spec, delay, damping, phaseDeg };
    }
    case 'pulse': {
      for (const key of ['low', 'high', 'delay', 'rise', 'fall', 'width', 'period'] as const) {
        requireFinite(key, spec[key]);
      }
      if (!(spec.period > 0)) throw new WaveformError('Darbe periyodu pozitif olmalı.');
      if (spec.delay < 0 || spec.rise < 0 || spec.fall < 0 || spec.width < 0) {
        throw new WaveformError('Darbe zaman parametreleri negatif olamaz.');
      }
      // Sıfır kenar süresi sayısal süreksizliktir; periyodun milyonda biri ile sınırlanır.
      const floor = spec.period * 1e-6;
      const rise = Math.max(spec.rise, floor);
      const fall = Math.max(spec.fall, floor);
      let width = spec.width;
      if (rise + width + fall > spec.period) {
        width = spec.period - rise - fall;
        if (width < 0) throw new WaveformError('Darbe yükselme + genişlik + düşme süresi periyodu aşıyor.');
      }
      return { ...spec, rise, fall, width };
    }
    case 'triangle': {
      requireFinite('offset', spec.offset);
      requireFinite('amplitude', spec.amplitude);
      requireFinite('frequency', spec.frequency);
      if (!(spec.frequency > 0)) throw new WaveformError('Üçgen dalga frekansı pozitif olmalı.');
      const symmetry = spec.symmetry ?? 0.5;
      if (!(symmetry > 0 && symmetry < 1)) throw new WaveformError('Simetri 0 ile 1 arasında (hariç) olmalı.');
      return { ...spec, symmetry, phaseDeg: spec.phaseDeg ?? 0, delay: spec.delay ?? 0 };
    }
    case 'pwl': {
      if (!Array.isArray(spec.points) || spec.points.length === 0) {
        throw new WaveformError('PWL dalga biçimi en az bir nokta içermeli.');
      }
      let previous = Number.NEGATIVE_INFINITY;
      for (const point of spec.points) {
        if (!Array.isArray(point) || point.length !== 2) throw new WaveformError('PWL noktası [zaman, değer] olmalı.');
        requireFinite('pwl.time', point[0]);
        requireFinite('pwl.value', point[1]);
        if (!(point[0] > previous)) throw new WaveformError('PWL zamanları kesin artan olmalı.');
        previous = point[0];
      }
      return spec;
    }
  }
}

/** Kare dalga: genlik/ofset/görev oranından darbe tanımı üretir. */
export function squareWave(
  offset: number,
  amplitude: number,
  frequency: number,
  dutyCycle = 0.5,
  options: { delay?: number; riseTime?: number; fallTime?: number } = {},
): WaveformSpec {
  if (!(frequency > 0)) throw new WaveformError('Kare dalga frekansı pozitif olmalı.');
  if (!(dutyCycle > 0 && dutyCycle < 1)) throw new WaveformError('Görev oranı 0 ile 1 arasında (hariç) olmalı.');
  const period = 1 / frequency;
  const rise = options.riseTime ?? period * 1e-3;
  const fall = options.fallTime ?? period * 1e-3;
  // Görev oranı %50 geçiş noktalarına göre tanımlanır: yüksek süre = duty·T.
  const width = Math.max(0, dutyCycle * period - (rise + fall) / 2);
  return normalizeWaveform({
    type: 'pulse',
    low: offset - amplitude,
    high: offset + amplitude,
    delay: options.delay ?? 0,
    rise,
    fall,
    width,
    period,
  });
}

function pulseValue(spec: Extract<WaveformSpec, { type: 'pulse' }>, time: number): number {
  if (time < spec.delay) return spec.low;
  const local = (time - spec.delay) % spec.period;
  if (local < spec.rise) return spec.low + ((spec.high - spec.low) * local) / spec.rise;
  if (local < spec.rise + spec.width) return spec.high;
  if (local < spec.rise + spec.width + spec.fall) {
    return spec.high - ((spec.high - spec.low) * (local - spec.rise - spec.width)) / spec.fall;
  }
  return spec.low;
}

function triangleValue(spec: Extract<WaveformSpec, { type: 'triangle' }>, time: number): number {
  const delay = spec.delay ?? 0;
  const symmetry = spec.symmetry ?? 0.5;
  const effective = Math.max(0, time - delay);
  // Faz 0'da dalga ofset değerinden yükselerek başlar (sinüs ile aynı gelenek).
  let cycle = effective * spec.frequency + (spec.phaseDeg ?? 0) / 360 + symmetry / 2;
  cycle -= Math.floor(cycle);
  const unit = cycle < symmetry ? -1 + (2 * cycle) / symmetry : 1 - (2 * (cycle - symmetry)) / (1 - symmetry);
  return spec.offset + spec.amplitude * unit;
}

function pwlValue(spec: Extract<WaveformSpec, { type: 'pwl' }>, time: number): number {
  const points = spec.points;
  const first = points[0] as [number, number];
  const last = points[points.length - 1] as [number, number];
  let t = time;
  if (spec.repeat && points.length > 1 && t > last[0]) {
    const span = last[0] - first[0];
    t = first[0] + ((t - first[0]) % span);
  }
  if (t <= first[0]) return first[1];
  if (t >= last[0]) return last[1];
  let low = 0;
  let high = points.length - 1;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if ((points[middle] as [number, number])[0] <= t) low = middle;
    else high = middle;
  }
  const a = points[low] as [number, number];
  const b = points[high] as [number, number];
  return a[1] + ((b[1] - a[1]) * (t - a[0])) / (b[0] - a[0]);
}

/** Dalga biçiminin `time` anındaki değeri. */
export function evaluateWaveform(spec: WaveformSpec, time: number): number {
  switch (spec.type) {
    case 'dc':
      return spec.value;
    case 'sine': {
      const delay = spec.delay ?? 0;
      const phase = ((spec.phaseDeg ?? 0) * Math.PI) / 180;
      if (time <= delay) return spec.offset + spec.amplitude * Math.sin(phase);
      const elapsed = time - delay;
      const envelope = spec.damping ? Math.exp(-spec.damping * elapsed) : 1;
      return spec.offset + spec.amplitude * envelope * Math.sin(2 * Math.PI * spec.frequency * elapsed + phase);
    }
    case 'pulse':
      return pulseValue(spec, time);
    case 'triangle':
      return triangleValue(spec, time);
    case 'pwl':
      return pwlValue(spec, time);
  }
}

/** Kayan nokta gürültüsüne karşı "kesin sonra" karşılaştırma payı. */
function strictlyAfter(candidate: number, time: number): boolean {
  return candidate > time + Math.max(Math.abs(time), 1e-30) * 1e-12;
}

/** `time` anından kesin sonra gelen ilk türev süreksizliği (yoksa Infinity). */
export function nextWaveformBreakpoint(spec: WaveformSpec, time: number): number {
  switch (spec.type) {
    case 'dc':
      return Number.POSITIVE_INFINITY;
    case 'sine': {
      const delay = spec.delay ?? 0;
      return strictlyAfter(delay, time) && delay > 0 ? delay : Number.POSITIVE_INFINITY;
    }
    case 'pulse': {
      const offsets = [0, spec.rise, spec.rise + spec.width, spec.rise + spec.width + spec.fall];
      const cycle = time < spec.delay ? 0 : Math.floor((time - spec.delay) / spec.period);
      for (let k = Math.max(0, cycle - 1); k <= cycle + 1; k++) {
        for (const offset of offsets) {
          const candidate = spec.delay + k * spec.period + offset;
          if (strictlyAfter(candidate, time)) return candidate;
        }
      }
      return spec.delay + (cycle + 2) * spec.period;
    }
    case 'triangle': {
      const delay = spec.delay ?? 0;
      if (strictlyAfter(delay, time) && delay > 0) return delay;
      const period = 1 / spec.frequency;
      const symmetry = spec.symmetry ?? 0.5;
      // Köşeler: cycle = 0 (alt tepe) ve cycle = symmetry (üst tepe).
      const shift = (spec.phaseDeg ?? 0) / 360 + symmetry / 2;
      const position = (time - delay) * spec.frequency + shift;
      const base = Math.floor(position);
      for (let k = base - 1; k <= base + 2; k++) {
        for (const corner of [0, symmetry]) {
          const candidate = delay + (k + corner - shift) * period;
          if (strictlyAfter(candidate, time)) return candidate;
        }
      }
      return Number.POSITIVE_INFINITY;
    }
    case 'pwl': {
      const points = spec.points;
      const first = (points[0] as [number, number])[0];
      const last = (points[points.length - 1] as [number, number])[0];
      if (spec.repeat && points.length > 1 && time >= last) {
        const span = last - first;
        const cycles = Math.floor((time - first) / span);
        for (let k = cycles; k <= cycles + 1; k++) {
          for (const point of points) {
            const candidate = point[0] + k * span;
            if (strictlyAfter(candidate, time)) return candidate;
          }
        }
        return Number.POSITIVE_INFINITY;
      }
      for (const point of points) {
        if (strictlyAfter(point[0], time)) return point[0];
      }
      return Number.POSITIVE_INFINITY;
    }
  }
}

/** Dalga biçimini yeterince çözmek için önerilen en büyük adım (yoksa Infinity). */
export function waveformMaxStep(spec: WaveformSpec): number {
  switch (spec.type) {
    case 'sine':
      return spec.frequency > 0 ? 1 / (spec.frequency * 40) : Number.POSITIVE_INFINITY;
    case 'triangle':
      return 1 / (spec.frequency * 20);
    case 'pulse':
      return spec.period / 4;
    default:
      return Number.POSITIVE_INFINITY;
  }
}

/** Dalga biçiminin temel periyodu (periyodik değilse null). */
export function waveformPeriod(spec: WaveformSpec): number | null {
  switch (spec.type) {
    case 'sine':
    case 'triangle':
      return spec.frequency > 0 ? 1 / spec.frequency : null;
    case 'pulse':
      return spec.period;
    case 'pwl': {
      if (!spec.repeat || spec.points.length < 2) return null;
      const first = spec.points[0] as [number, number];
      const last = spec.points[spec.points.length - 1] as [number, number];
      return last[0] - first[0];
    }
    default:
      return null;
  }
}
