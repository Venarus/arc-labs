/**
 * Bağımsız analitik referans hesapları. Bu dosya simülasyon motorundan HİÇBİR
 * kod içe aktarmaz; beklenen değerler burada kapalı biçimli formüllerle veya
 * bağımsız sayısal yöntemlerle (ikiye bölme, Lambert W) üretilir.
 */

export const BOLTZMANN = 1.380649e-23;
export const ELEMENTARY_CHARGE = 1.602176634e-19;

export function vtAt(temperatureC: number): number {
  return (BOLTZMANN * (temperatureC + 273.15)) / ELEMENTARY_CHARGE;
}

/**
 * w + ln(w) = z denkleminin çözümü (Lambert W'nin logaritmik biçimi: w = W(e^z)).
 * Büyük z değerlerinde taşma olmadan çalışır.
 */
export function lambertWOfExp(z: number): number {
  let w = z > 1 ? z - Math.log(z) : Math.exp(z) / (1 + Math.exp(z));
  if (!(w > 0)) w = 1e-300;
  for (let i = 0; i < 200; i++) {
    const f = w + Math.log(w) - z;
    const step = f / (1 + 1 / w);
    let next = w - step;
    if (!(next > 0)) next = w / 2;
    if (Math.abs(next - w) <= 1e-16 * Math.abs(next)) {
      w = next;
      break;
    }
    w = next;
  }
  return w;
}

export interface DiodeLoadSolution {
  current: number;
  diodeVoltage: number;
}

/**
 * Vs — R — diyot — toprak devresinin kesin çözümü (Shockley, gmin = 0):
 *   I = Is·(exp(Vd/a) − 1),  Vd = Vs − I·R,  a = n·Vt
 *   I = (a/R)·W((Is·R/a)·exp((Vs + Is·R)/a)) − Is
 */
export function solveDiodeResistor(vs: number, r: number, is: number, n: number, vt: number): DiodeLoadSolution {
  const a = n * vt;
  const z = Math.log((is * r) / a) + (vs + is * r) / a;
  const current = (a / r) * lambertWOfExp(z) - is;
  return { current, diodeVoltage: vs - current * r };
}

/**
 * Üstel kırılma karakteristiği I = I0·exp((V − V0)/a) olan elemanın Thevenin
 * kaynağından (Vth, Rth) beslendiği devrenin çözümü.
 */
export function solveExponentialLoad(vth: number, rth: number, i0: number, v0: number, a: number): DiodeLoadSolution {
  const z = Math.log((i0 * rth) / a) + (vth - v0) / a;
  const current = (a / rth) * lambertWOfExp(z);
  return { current, diodeVoltage: vth - current * rth };
}

/** Kesin aralıkta tek köklü sürekli işlev için ikiye bölme. */
export function bisect(f: (x: number) => number, low: number, high: number, iterations = 200): number {
  let a = low;
  let b = high;
  let fa = f(a);
  const fb = f(b);
  if (!(fa * fb <= 0)) throw new Error(`bisect: işaret değişimi yok (f(${a}) = ${fa}, f(${b}) = ${fb})`);
  for (let i = 0; i < iterations; i++) {
    const middle = 0.5 * (a + b);
    const fm = f(middle);
    if (fm === 0 || middle === a || middle === b) return middle;
    if (fa * fm < 0) b = middle;
    else {
      a = middle;
      fa = fm;
    }
  }
  return 0.5 * (a + b);
}

/** Paralel direnç. */
export function parallel(...values: number[]): number {
  let sum = 0;
  for (const value of values) sum += 1 / value;
  return 1 / sum;
}

/** SPICE sıcaklık ölçeklemeli doyma akımı (belgelenmiş formülün bağımsız uygulaması). */
export function saturationCurrentAtTemperature(
  is: number,
  n: number,
  temperatureC: number,
  tnomC: number,
  eg = 1.11,
  xti = 3,
): number {
  const ratio = (temperatureC + 273.15) / (tnomC + 273.15);
  return is * Math.pow(ratio, xti / n) * Math.exp(((ratio - 1) * eg) / (n * vtAt(temperatureC)));
}
