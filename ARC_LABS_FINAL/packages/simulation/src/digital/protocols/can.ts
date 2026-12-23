/**
 * CAN 2.0A/B düğümü, bit düzeyinde: çerçeve kurma, bit doldurma, CRC-15, tahkim, onay, hata çerçevesi ve
 * hata sayaçları. Yonga modeli yalnızca hattın düzeyini verir, ne gönderileceğini söyler ve olayları alır:
 *
 *   const can = serveCan(io, {
 *     timing: () => ({ bit: 2e6, sample: 1.5e6 }),          // ps; null: düğüm kapalı
 *     level: () => io.high('rxcan'),                        // true: çekinik (1)
 *     drive: (recessive) => io.set('txcan', recessive),
 *     next: () => çerçeve ya da null,
 *     received(frame) {…}, sent() {…}, …
 *   });
 *
 * Bütün düğümler çerçeve başındaki kenara eşitlenir; benzetimde kristaller sapmadığı için çerçeve içinde
 * yeniden eşitleme (SJW) gerekmez. Bit başına en çok iki olay üretilir.
 */

import type { ChipIo } from '../chipDevice.ts';

export interface CanFrame {
  id: number;
  extended: boolean;
  remote: boolean;
  data: readonly number[];
  /** Uzaktan istek çerçevesinde veri olmadan da uzunluk bildirilir. */
  length: number;
}

export type CanError = 'bit' | 'stuff' | 'form' | 'ack' | 'crc';

export interface CanHost {
  /** Bit süresi ve örnekleme noktası (ps); null iken düğüm hatta değildir. */
  timing(): { bit: number; sample: number } | null;
  /** Hattın düzeyi: true çekinik (1), false baskın (0). */
  level(): boolean;
  drive(recessive: boolean): void;
  /** Gönderilmeyi bekleyen çerçeve. */
  next(): CanFrame | null;
  /** Dinleme kipinde hat hiç sürülmez: onay da hata bayrağı da verilmez. */
  silent?(): boolean;
  /** Geri döngü kipi: çerçeve hatta çıkmadan kendi alıcısına gelir. */
  loopback?(): boolean;
  received(frame: CanFrame): void;
  sent(): void;
  lost?(): void;
  failed?(error: CanError, transmitting: boolean): void;
  /** Hata sayaçları ya da hat dışı kalma durumu değişti. */
  counted?(): void;
}

export interface CanNode {
  /** Gönderilecek çerçeve ya da kip değişti. */
  poke(): void;
  /** Kip değişti: düğüm hattı baştan dinler. */
  restart(): void;
  clear(): void;
  readonly transmitErrors: number;
  readonly receiveErrors: number;
  readonly busOff: boolean;
  readonly transmitting: boolean;
}

const POLYNOMIAL = 0x4599;

export function crc15(bits: readonly number[]): number {
  let crc = 0;
  for (const bit of bits) {
    const flip = ((crc >> 14) & 1) ^ bit;
    crc = (crc << 1) & 0x7fff;
    if (flip !== 0) crc ^= POLYNOMIAL;
  }
  return crc;
}

const push = (bits: number[], value: number, count: number): void => {
  for (let k = count - 1; k >= 0; k--) bits.push((value >>> k) & 1);
};
const take = (bits: readonly number[], from: number, count: number): number => {
  let value = 0;
  for (let k = 0; k < count; k++) value = value * 2 + (bits[from + k] as number);
  return value;
};

/** Çerçeve başından CRC sonuna kadar olan bitler (doldurma bitleri yok). */
export function frameBits(frame: CanFrame): number[] {
  const bits = [0];
  if (frame.extended) {
    push(bits, frame.id >>> 18, 11);
    bits.push(1, 1);
    push(bits, frame.id & 0x3ffff, 18);
    bits.push(frame.remote ? 1 : 0, 0, 0);
  } else {
    push(bits, frame.id, 11);
    bits.push(frame.remote ? 1 : 0, 0, 0);
  }
  push(bits, frame.length, 4);
  if (!frame.remote) for (const byte of frame.data) push(bits, byte, 8);
  push(bits, crc15(bits), 15);
  return bits;
}

/** Beş eşit bitten sonra ters bir bit eklenir. */
export function stuffed(bits: readonly number[]): number[] {
  const out: number[] = [];
  let last = -1;
  let run = 0;
  for (const bit of bits) {
    out.push(bit);
    run = bit === last ? run + 1 : 1;
    last = bit;
    if (run === 5) {
      last = 1 - bit;
      run = 1;
      out.push(last);
    }
  }
  return out;
}

const headerLength = (bits: readonly number[]): number => (bits.length < 14 ? Number.POSITIVE_INFINITY : bits[13] === 1 ? 39 : 19);

/** Çerçevenin CRC dahil uzunluğu; henüz belli değilse sonsuz. */
function bodyLength(bits: readonly number[]): number {
  const header = headerLength(bits);
  if (bits.length < header) return Number.POSITIVE_INFINITY;
  const remote = bits[header === 39 ? 32 : 12] === 1;
  return header + (remote ? 0 : 8 * Math.min(8, take(bits, header - 4, 4))) + 15;
}

function decode(bits: readonly number[]): CanFrame {
  const extended = bits[13] === 1;
  const header = extended ? 39 : 19;
  const remote = bits[extended ? 32 : 12] === 1;
  const length = take(bits, header - 4, 4);
  const data = remote ? [] : Array.from({ length: Math.min(8, length) }, (_, k) => take(bits, header + 8 * k, 8));
  return { id: extended ? take(bits, 1, 11) * 0x40000 + take(bits, 14, 18) : take(bits, 1, 11), extended, remote, data, length };
}

type Phase = 'stopped' | 'joining' | 'idle' | 'body' | 'tail' | 'flag' | 'delimiter' | 'space' | 'off';

/** Hat dışı kalan düğüm 128 × 11 çekinik bitten sonra geri döner. */
const RECOVERY_BITS = 128 * 11;

export function serveCan(io: ChipIo, host: CanHost): CanNode {
  let phase: Phase = 'stopped';
  let transmitErrors = 0;
  let receiveErrors = 0;
  let timing = { bit: 0, sample: 0 };
  let start = 0;
  let due = -1;
  let atSample = false;
  let output = true;
  let seen = true;
  let bits: number[] = [];
  let run = 0;
  let last = -1;
  let raw = 0;
  let count = 0;
  let stream: number[] = [];
  let arbitration = 0;
  let sending = false;
  let suspended = false;
  let valid = false;

  const schedule = (at: number): void => {
    due = at;
    io.wakeAt(at);
  };
  const put = (recessive: boolean): void => {
    if (recessive === output) return;
    output = recessive;
    host.drive(recessive);
  };
  const passive = (): boolean => transmitErrors > 127 || receiveErrors > 127;
  const off = (): boolean => phase === 'off';

  /** Sıradaki bitte sürülecek düzey. */
  const plan = (): boolean => {
    if (phase === 'body') return !sending || stream[raw] === 1;
    if (phase === 'tail') return !(count === 1 && !sending && valid && !(host.silent?.() ?? false));
    if (phase === 'flag') return passive() || (host.silent?.() ?? false);
    return true;
  };

  const open = (at: number): void => {
    phase = 'body';
    bits = [];
    run = 0;
    last = -1;
    raw = 0;
    valid = false;
    const frame = (host.silent?.() ?? false) ? null : host.next();
    sending = frame !== null;
    if (frame !== null) {
      stream = stuffed(frameBits(frame));
      arbitration = frame.extended ? 32 : 12;
    }
    start = at;
    atSample = true;
    put(!sending);
    schedule(start + timing.sample);
  };

  const idle = (at: number): void => {
    phase = 'idle';
    due = -1;
    put(true);
    if (!host.level() || (!(host.silent?.() ?? false) && host.next() !== null)) open(at);
  };

  const join = (): void => {
    phase = 'joining';
    put(true);
    due = -1;
    if (host.level()) schedule(io.timePs + 11 * timing.bit);
  };

  const fail = (error: CanError): void => {
    const transmitting = sending;
    sending = false;
    if (transmitting) {
      // Edilgen düğüm, onay gelmediğinde sayacını artırmaz: yalnız kalan düğüm 128'de durur.
      if (error !== 'ack' || transmitErrors < 128) transmitErrors += 8;
    } else receiveErrors = Math.min(255, receiveErrors + 1);
    phase = 'flag';
    count = 0;
    suspended = transmitting && passive();
    host.failed?.(error, transmitting);
    host.counted?.();
    if (transmitErrors > 255) {
      phase = 'off';
      put(true);
      schedule(io.timePs + RECOVERY_BITS * timing.bit);
    }
  };

  const body = (bus: number): void => {
    const stuffing = run === 5;
    if (sending) {
      const own = output ? 1 : 0;
      if (own === 1 && bus === 0 && !stuffing && bits.length <= arbitration) {
        sending = false;
        host.lost?.();
      } else if (own !== bus) {
        fail('bit');
        return;
      }
    }
    raw++;
    if (stuffing) {
      if (bus === last) {
        fail('stuff');
        return;
      }
      run = 1;
    } else {
      bits.push(bus);
      run = bus === last ? run + 1 : 1;
    }
    last = bus;
    const length = bodyLength(bits);
    if (bits.length < length || run === 5) return;
    phase = 'tail';
    count = 0;
    valid = crc15(bits.slice(0, length - 15)) === take(bits, length - 15, 15);
  };

  const finish = (): void => {
    phase = 'space';
    count = 0;
  };

  const tail = (bus: number): void => {
    const at = count++;
    if (at === 1) {
      if (sending && bus === 1 && !(host.loopback?.() ?? false)) fail('ack');
      return;
    }
    if (bus === 0) {
      fail('form');
      return;
    }
    if (at === 2 && !sending && !valid) fail('crc');
    else if (at === 8 && (!sending || (host.loopback?.() ?? false))) {
      if (!sending && receiveErrors > 0) receiveErrors = receiveErrors > 127 ? 119 : receiveErrors - 1;
      host.received(decode(bits));
      host.counted?.();
    } else if (at === 9) {
      if (sending) {
        sending = false;
        if (transmitErrors > 0) transmitErrors--;
        host.sent();
        host.counted?.();
      }
      finish();
    }
  };

  const process = (bus: number): void => {
    if (phase === 'body') body(bus);
    else if (phase === 'tail') tail(bus);
    else if (phase === 'flag') {
      if (++count === 6) {
        phase = 'delimiter';
        count = 0;
      }
    } else if (phase === 'delimiter') {
      count = bus === 1 ? count + 1 : 0;
      if (count === 8) finish();
    } else if (phase === 'space') {
      count++;
      if (bus === 0 && count === 3) {
        // Ara bitlerin üçüncüsündeki baskın bit, yeni bir çerçevenin başıdır.
        open(start);
        body(0);
      }
    }
  };

  const advance = (): void => {
    const now = due;
    if (phase === 'off') {
      transmitErrors = 0;
      receiveErrors = 0;
      host.counted?.();
      join();
      return;
    }
    if (phase === 'joining') {
      idle(now);
      return;
    }
    if (!atSample) {
      put(plan());
      atSample = true;
      schedule(start + timing.sample);
      return;
    }
    process((host.loopback?.() ?? false) ? (output ? 1 : 0) : host.level() ? 1 : 0);
    if (off()) return;
    start += timing.bit;
    if (phase === 'space' && count >= (suspended ? 11 : 3)) {
      suspended = false;
      schedule(start);
      phase = 'joining';
      return;
    }
    const wanted = plan();
    atSample = wanted === output;
    schedule(atSample ? start + timing.sample : start);
  };

  io.attach({
    reset() {
      transmitErrors = 0;
      receiveErrors = 0;
      sending = false;
      output = true;
      phase = 'stopped';
      due = -1;
      host.drive(true);
    },
    step() {
      if (phase === 'stopped') return;
      const level = host.level();
      if (level !== seen) {
        seen = level;
        if (phase === 'idle' && !level) open(io.timePs);
        else if (phase === 'joining' && !(host.loopback?.() ?? false)) join();
      }
      while (due >= 0 && io.timePs >= due) advance();
    },
  });

  return {
    poke() {
      if (phase === 'idle' && !(host.silent?.() ?? false) && host.next() !== null) open(io.timePs);
    },
    restart() {
      const chosen = host.timing();
      sending = false;
      if (chosen === null) {
        phase = 'stopped';
        due = -1;
        put(true);
        return;
      }
      timing = chosen;
      seen = host.level();
      if (host.loopback?.() ?? false) {
        phase = 'joining';
        schedule(io.timePs + timing.bit);
      } else join();
    },
    clear() {
      transmitErrors = 0;
      receiveErrors = 0;
    },
    get transmitErrors() {
      return transmitErrors;
    },
    get receiveErrors() {
      return receiveErrors;
    },
    get busOff() {
      return phase === 'off';
    },
    get transmitting() {
      return sending;
    },
  };
}
