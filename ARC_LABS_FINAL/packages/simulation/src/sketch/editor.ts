/**
 * Kod düzenleyicinin motora sordukları: hangi model Arduino programı çalıştırır, kartın bacakları
 * programda nasıl yazılır, hangi kitaplıklar vardır ve yazılan kod derleniyor mu?
 *
 * Hesap yapmaz ve devreye dokunmaz; arayüz iş parçacığında çağrılabilir.
 */

import { sketchTarget } from './arduino.ts';
import { compilePython, isPython, pythonModules, runsPython } from '../python/index.ts';
import { checkSketch, headersOf } from './compile.ts';
import { SketchErrors } from './compiler.ts';
import type { SketchError } from './lexer.ts';
import { estimateMemory } from './memory.ts';
import type { SketchMemory } from './memory.ts';
import { UNO_PROFILE, profileOf } from './profiles.ts';
import type { BoardProfile } from './profiles.ts';

/** Derlenmiş makine kodunu (Intel HEX) da çalıştıran modeller; bacak düzenleri aynıdır. */
const HEX_MODELS: ReadonlySet<string> = new Set(['arduino-uno', 'arduino-nano']);

/** Açılışta düzeyi önemli olan ya da programlamada kullanılan bacaklar: örneklerde önerilmez. */
const BOOT_PINS: Readonly<Record<string, readonly number[]>> = {
  ESP32: [0, 1, 2, 3, 5, 12, 15],
  ESP8266: [0, 1, 2, 3, 15, 16],
};

export interface SketchPin {
  /** Programda geçen numara. */
  readonly number: number;
  /** Kart üzerindeki ad (modelin bacak kimliği). */
  readonly id: string;
  /** Programda alışılmış yazım: 13, A0, PC13. */
  readonly code: string;
  readonly analog: boolean;
  readonly pwm: boolean;
  readonly inputOnly: boolean;
}

export interface SketchBoardInfo {
  /** Aynı kimlik: aynı bacaklar, aynı kitaplıklar. */
  readonly id: string;
  readonly name: { readonly tr: string; readonly en: string };
  readonly processor: string;
  /** Derlenmiş program (Intel HEX) da yüklenebilir. */
  readonly acceptsHex: boolean;
  readonly pins: readonly SketchPin[];
  /** LED_BUILTIN; kartta kullanıcı LED'i yoksa null. */
  readonly led: { readonly number: number; readonly activeLow: boolean } | null;
  readonly i2c: { readonly sda: string; readonly scl: string } | null;
  readonly spi: { readonly ss: string; readonly mosi: string; readonly miso: string; readonly sck: string } | null;
  readonly serialPorts: readonly { readonly name: string; readonly rx: string | null; readonly tx: string | null }[];
  /** analogRead() sonucunun en büyük değeri. */
  readonly analogMaximum: number;
  /** Örnek programlar için boş bacaklar (seri kapı, I²C, SPI ve açılış bacakları dışında), öneri sırasıyla. */
  readonly free: { readonly digital: readonly string[]; readonly pwm: readonly string[]; readonly analog: readonly string[] };
  /** #include ile eklenebilen kitaplıklar. */
  readonly headers: readonly string[];
  /** import ile gelen MicroPython modülleri; kart MicroPython çalıştırmıyorsa null. */
  readonly python: readonly string[] | null;
}

export interface SketchProblem {
  readonly line: number;
  readonly column: number;
  readonly message: string;
}

function profileFor(modelId: string): BoardProfile | undefined {
  return HEX_MODELS.has(modelId) ? UNO_PROFILE : profileOf(modelId);
}

/** Yonganın veri sayfasındaki bacak adları: STM32 PC13, PIC RA0 / GP2, MSP430 P1_3. */
const PORT_NAME = /^(?:P[A-K]\d+|R[A-E]\d|GP\d|P\d_\d)$/;

/** Programdaki yazım: veri sayfasındaki adı olan bacaklar onunla, analog kanal sayan kartlarda A0…, ötekiler numarayla. */
function codeOf(profile: BoardProfile, number: number): string {
  const port = Object.entries(profile.names).find(([name, value]) => value === number && PORT_NAME.test(name));
  if (port !== undefined) return port[0];
  const channel = profile.family.channels ? profile.analog.indexOf(number) : -1;
  return channel >= 0 ? `A${channel}` : String(number);
}

const infos = new Map<string, SketchBoardInfo>();

function describe(profile: BoardProfile, acceptsHex: boolean): SketchBoardInfo {
  const code = (number: number): string => codeOf(profile, number);
  const analog = new Set(profile.analog);
  const pins = profile.pins.map((pin) => ({
    number: pin.number,
    id: pin.id,
    code: code(pin.number),
    analog: analog.has(pin.number),
    pwm: profile.pwm.has(pin.number),
    inputOnly: profile.inputOnly.has(pin.number),
  }));
  const bus = profile.i2c[0];
  const taken = new Set<number>([
    profile.led,
    ...(BOOT_PINS[profile.family.name] ?? []),
    ...profile.uarts.slice(0, 1).flatMap((uart) => [uart.rx, uart.tx]),
    ...(bus ?? []),
    ...(profile.spi ?? []),
  ]);
  // Az bacaklı denetleyicilerde ayrılmış bacaklar da sona eklenir: örnek her kartta bir bacak bulur.
  const inOrder = [...pins.filter((pin) => !taken.has(pin.number)), ...pins.filter((pin) => taken.has(pin.number) && pin.number !== profile.led)];
  const digital = inOrder.filter((pin) => !pin.inputOnly);
  const pure = digital.filter((pin) => !pin.analog);
  const mixed = digital.filter((pin) => pin.analog);
  return {
    id: profile.id,
    name: { tr: profile.tr, en: profile.en },
    processor: profile.family.name,
    acceptsHex,
    pins,
    led: profile.led >= 0 ? { number: profile.led, activeLow: profile.ledActiveLow } : null,
    i2c: bus === undefined ? null : { sda: code(bus[0]), scl: code(bus[1]) },
    spi: profile.spi === null ? null : { ss: code(profile.spi[0]), mosi: code(profile.spi[1]), miso: code(profile.spi[2]), sck: code(profile.spi[3]) },
    serialPorts: profile.uarts.map((uart) => ({ name: uart.name, rx: uart.rx < 0 ? null : code(uart.rx), tx: uart.tx < 0 ? null : code(uart.tx) })),
    analogMaximum: 2 ** profile.family.readBits - 1,
    free: {
      digital: (profile.family.channels ? [...pure, ...mixed] : digital).map((pin) => pin.code),
      pwm: digital.filter((pin) => pin.pwm).map((pin) => pin.code),
      analog: inOrder.filter((pin) => pin.analog).map((pin) => pin.code),
    },
    headers: headersOf(sketchTarget(profile)),
    python: runsPython(profile) ? pythonModules(profile) : null,
  };
}

/** Modelin program çalıştıran bir kart ya da denetleyici olması hâlinde bilgileri; değilse null. */
export function sketchBoardInfo(modelId: string): SketchBoardInfo | null {
  const profile = profileFor(modelId);
  if (profile === undefined) return null;
  const acceptsHex = HEX_MODELS.has(modelId);
  const key = `${profile.id}:${acceptsHex}`;
  let info = infos.get(key);
  if (info === undefined) {
    info = describe(profile, acceptsHex);
    infos.set(key, info);
  }
  return info;
}

/** Programın gerçek kartta kaplayacağı yerin tahmini; derlenmeyen kodda ya da belleği bilinmeyen denetleyicide null. */
export function sketchMemory(modelId: string, source: string): SketchMemory | null {
  const profile = profileFor(modelId);
  return profile === undefined || isPython(source) ? null : estimateMemory(source, profile, sketchTarget(profile));
}

function checkPython(source: string, profile: BoardProfile): readonly SketchError[] {
  try {
    compilePython(source, profile);
    return [];
  } catch (error) {
    if (error instanceof SketchErrors) return error.errors;
    throw error;
  }
}

/** Kodu kart için derler ve bulunan yanlışları verir; boş liste kodun çalıştırılabildiği anlamına gelir. */
export function checkBoardSketch(modelId: string, source: string): SketchProblem[] {
  const profile = profileFor(modelId);
  if (profile === undefined) return [{ line: 1, column: 1, message: 'Bu parça Arduino programı çalıştırmaz.' }];
  return (isPython(source) ? checkPython(source, profile) : checkSketch(source, sketchTarget(profile))).map((error) => ({
    line: error.at.file === '' ? error.at.line : 1,
    column: error.at.file === '' ? error.at.column : 1,
    message: error.at.file === '' ? error.message : `${error.at.file}, satır ${error.at.line}: ${error.message}`,
  }));
}
