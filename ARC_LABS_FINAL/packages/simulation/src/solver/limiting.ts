/**
 * Newton–Raphson sönümleme yardımcıları: eklem ve FET gerilim sınırlama, doyan
 * karakteristikler için adım sınırlama, taşma korumalı üstel ve yumuşak sınırlama işlevleri.
 *
 * `pnjlim`, `fetlim` ve `limvds` SPICE literatüründe (Nagel, 1975; SPICE2/3)
 * tanımlanan sınırlama kurallarının özgün uygulamalarıdır.
 */

/** exp bağımsız değişkeni bu değerin üzerinde doğrusal sürdürülür (taşma koruması). */
export const EXP_LIMIT = 80;
const EXP_AT_LIMIT = Math.exp(EXP_LIMIT);

/** Taşma korumalı üstel: x > EXP_LIMIT için teğet doğrusu boyunca sürer (türev sürekli). */
export function safeExp(x: number): number {
  return x > EXP_LIMIT ? EXP_AT_LIMIT * (1 + (x - EXP_LIMIT)) : Math.exp(x);
}

/** `safeExp` türevi. */
export function safeExpDerivative(x: number): number {
  return x > EXP_LIMIT ? EXP_AT_LIMIT : Math.exp(x);
}

/** Eklem kritik gerilimi: vcrit = n·Vt·ln(n·Vt / (√2·Is)). */
export function junctionCriticalVoltage(nVt: number, saturationCurrent: number): number {
  return nVt * Math.log(nVt / (Math.SQRT2 * saturationCurrent));
}

export interface LimitResult {
  value: number;
  limited: boolean;
}

const limitResult: LimitResult = { value: 0, limited: false };

/**
 * PN eklemi gerilim sınırlama. Dönen nesne paylaşılan bir tampon nesnedir;
 * alanları hemen okunmalıdır.
 */
export function pnjlim(vNew: number, vOld: number, nVt: number, vCritical: number): LimitResult {
  let value = vNew;
  let limited = false;
  if (vNew > vCritical && Math.abs(vNew - vOld) > 2 * nVt) {
    if (vOld > 0) {
      const arg = 1 + (vNew - vOld) / nVt;
      value = arg > 0 ? vOld + nVt * Math.log(arg) : vCritical;
    } else {
      value = nVt * Math.log(vNew / nVt);
    }
    limited = true;
  } else if (vNew < 0) {
    // Ters yönde aşırı büyük adımları sınırla.
    const floor = vOld > 0 ? -vOld - 1 : 2 * vOld - 1;
    if (vNew < floor) {
      value = floor;
      limited = true;
    }
  }
  limitResult.value = value;
  limitResult.limited = limited;
  return limitResult;
}

/** MOSFET kapı-kaynak gerilimi sınırlama. */
export function fetlim(vNew: number, vOld: number, vto: number): number {
  const vtsthi = Math.abs(2 * (vOld - vto)) + 2;
  const vtstlo = Math.abs(vOld - vto) + 1;
  const vtox = vto + 3.5;
  const delta = vNew - vOld;
  let value = vNew;
  if (vOld >= vto) {
    if (vOld >= vtox) {
      if (delta <= 0) {
        if (vNew >= vtox) {
          if (-delta > vtstlo) value = vOld - vtstlo;
        } else {
          value = Math.max(vNew, vto + 2);
        }
      } else if (delta >= vtsthi) {
        value = vOld + vtsthi;
      }
    } else if (delta <= 0) {
      value = Math.max(vNew, vto - 0.5);
    } else {
      value = Math.min(vNew, vto + 4);
    }
  } else if (delta <= 0) {
    if (-delta > vtsthi) value = vOld - vtsthi;
  } else {
    const vtemp = vto + 0.5;
    if (vNew <= vtemp) {
      if (delta > vtstlo) value = vOld + vtstlo;
    } else {
      value = vtemp;
    }
  }
  return value;
}

/** MOSFET savak-kaynak gerilimi sınırlama. */
export function limvds(vNew: number, vOld: number): number {
  if (vOld >= 3.5) {
    if (vNew > vOld) return Math.min(vNew, 3 * vOld + 2);
    if (vNew < 3.5) return Math.max(vNew, 2);
    return vNew;
  }
  if (vNew > vOld) return Math.min(vNew, 4);
  return Math.max(vNew, -0.5);
}

/** Doyan karakteristiğin (tanh / lojistik) düz sayıldığı bağımsız değişken büyüklüğü. */
export const SATURATION_EDGE = 3;
/** Etkin bölgede bir yinelemede izin verilen en büyük bağımsız değişken adımı. */
export const SATURATION_STEP = 2;

/**
 * Doyan karakteristiklerin (I = I_maks·tanh(u) türü) bağımsız değişkeni için Newton adım
 * sınırlaması.
 *
 * Doymanın derinlerinde eğim sıfırdır; oradaki doğrusallaştırma sabit akım kaynağıdır ve çözüm
 * karşı tarafın derinliklerine fırlar - iki doyma arasında sonsuza dek gidip gelen bir yineleme
 * doğar. Kural: etkin bölgeye (|u| <= SATURATION_EDGE) doyma kenarından girilir ve içinde bir
 * yinelemede en çok SATURATION_STEP kadar ilerlenir. Aynı yönde daha derine gitmek serbesttir
 * (karakteristik orada zaten düzdür), böylece gerçekten doymuş çözümler sınırlamaya takılmaz.
 *
 * Dönen nesne paylaşılan bir tampon nesnedir; alanları hemen okunmalıdır.
 */
export function limitSaturation(uNew: number, uOld: number): LimitResult {
  const anchor = uOld > SATURATION_EDGE ? SATURATION_EDGE : uOld < -SATURATION_EDGE ? -SATURATION_EDGE : uOld;
  let value = uNew;
  let limited = false;
  if (uNew > anchor + SATURATION_STEP) {
    if (anchor < SATURATION_EDGE) {
      value = anchor + SATURATION_STEP;
      limited = true;
    }
  } else if (uNew < anchor - SATURATION_STEP) {
    if (anchor > -SATURATION_EDGE) {
      value = anchor - SATURATION_STEP;
      limited = true;
    }
  }
  limitResult.value = value;
  limitResult.limited = limited;
  return limitResult;
}

/**
 * Yumuşak artı: s·ln(1 + exp(x/s)). x >> s için x, x << -s için 0.
 * Yumuşak kıskaç ve sınırlayıcıların sürekli türevli kurulmasında kullanılır.
 */
export function softplus(x: number, scale: number): number {
  const u = x / scale;
  if (u > 40) return x;
  if (u < -40) return scale * Math.exp(u);
  return scale * Math.log1p(Math.exp(u));
}

/** `softplus` türevi (lojistik işlev). */
export function softplusDerivative(x: number, scale: number): number {
  const u = x / scale;
  if (u > 40) return 1;
  if (u < -40) return Math.exp(u);
  return 1 / (1 + Math.exp(-u));
}

/** Lojistik (sigmoid) işlev, taşma korumalı. */
export function logistic(u: number): number {
  if (u > 40) return 1;
  if (u < -40) return Math.exp(u);
  return 1 / (1 + Math.exp(-u));
}
