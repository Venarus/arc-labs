/**
 * Defterle (sketch) çalışan geliştirme kartları ve mikrodenetleyiciler.
 *
 * Model tek yerde üretilir; karta özgü her şey `sketch/profiles.ts` içindeki profildedir. Yeni bir kart
 * eklemek için oraya bir profil yazmak yeterlidir.
 */

import { LOGIC_HIGH, LOGIC_LOW } from '../../shared/constants.ts';
import { LogicInput } from '../../digital/devices.ts';
import type { DigitalBuildContext } from '../../digital/buildContext.ts';
import { sketchTarget } from '../../sketch/arduino.ts';
import { SketchBoard } from '../../sketch/board.ts';
import { BOARD_PROFILES } from '../../sketch/profiles.ts';
import type { BoardPower, BoardProfile } from '../../sketch/profiles.ts';
import { Toggle, softplus, toggling } from '../elements/functional.ts';
import type { Flow } from '../elements/functional.ts';
import type { ComponentSimulationModel, ParameterSpec } from '../types.ts';
import { booleanParam, live } from './helpers.ts';
import { chip } from './part.ts';
import type { PartBuilder } from './part.ts';

const TESTS = 'tests/sketch/boards.test.ts';

/** USB kapısının verebildiği akım (A) ve kablo + sigorta direnci (Ω). */
const USB_AMPS = 1;
const USB_OHMS = 0.2;
/** Kart üstü 5 V düzenleyicinin gerilim düşümü (V). */
const VIN_DROP = 1;
const THREE_DROP = 0.15;

export const SKETCH_PARAMETER: ParameterSpec = {
  name: 'sketch',
  type: 'string',
  description: 'Kartta çalışacak Arduino programı (kaynak metni). Verilmezse kart çalışmaz.',
};

export const SKETCH_LIMITS = [
  'Program, uygulamanın kendi Arduino C++ yorumlayıcısında çalışır; gerçek makine kodu üretilmez. Komut süreleri ' +
    'işlemci ailesinin ortalamasıdır: delay(), millis(), PWM, kesme ve veri yolu zamanları doğrudur, çevrim sayan kod değildir.',
  'Desteklenmeyen dil özellikleri (şablon tanımı, std::, gömülü assembler, ISR(...) vektörleri, donanım yazmaçlarının ' +
    'çoğu) satır numarasıyla bildirilir. Wi-Fi, Bluetooth, dosya sistemi ve FreeRTOS görevleri yoktur.',
  'Bacaklar sabit çıkış direnci ve ideal eşiklerle modellenir; bacak başına akım sınırı ve koruma diyotları yoktur.',
];

/** min(a, b) – köşesi yuvarlatılmış. */
const lesser = (a: number, b: number): number => b - softplus(b - a, 0.02);

/** İki uç arasındaki gerilimi okuyan işlev: eleman yazarken `f.v`, durum denetiminde uç gerilimleri. */
type Between = (a: number, b: number) => number;

/**
 * Kart üstü besleme kolu. Yalnızca akım verir: çıkış anma geriliminin üstüne çekilirse geri akım almaz.
 * Akım sınırı aşılınca kol "sınırlı" duruma geçer (çoklu sigorta, düzenleyicinin akım sınırı) ve yük
 * hafifleyince kendiliğinden döner. İki durumun her biri tek başına düzgün bir eğri olduğu için çözücü
 * zorlanmaz.
 */
class Feed {
  readonly limited: Toggle;
  private readonly from: number;
  private readonly out: number;
  private readonly wanted: (v: Between) => number;
  private readonly limit: number;

  constructor(from: number, out: number, ground: number, target: (v: Between) => number, ohms: number, limit: number) {
    this.from = from;
    this.out = out;
    this.limit = limit;
    this.wanted = (v) => softplus((target(v) - v(out, ground)) / ohms, 2e-3 / ohms);
    const wanted = (volts: Float64Array): number => this.wanted((a, b) => (volts[a] as number) - (volts[b] as number));
    this.limited = new Toggle({ rise: (volts) => wanted(volts) - limit, fall: (volts) => 0.5 * limit - wanted(volts), seconds: 1e-6 });
  }

  currents(f: Flow): void {
    const wanted = this.wanted((a, b) => f.v(a, b));
    const share = f.level(this.limited.ramp);
    f.flow(this.from, this.out, share === 0 ? wanted : (1 - share) * wanted + share * this.limit * Math.tanh((2 * wanted) / this.limit));
  }
}

/**
 * Kart üstü besleme: USB ya da VIN → 5 V → 3,3 V. Bağlı olmayan uçlar da hesaplanır, çünkü işlemci
 * bu raylardan beslenir.
 */
export function boardSupply(p: PartBuilder, power: BoardPower, ground: string): void {
  const usb = p.flag('usbPowered');
  const names = [power.vin, power.five, power.three].filter((name): name is string => name !== undefined);
  p.f(
    'power',
    'board-supply',
    [ground, ...names],
    (...terminals) => {
      const [gnd, ...rest] = terminals as [number, ...number[]];
      const at = (name: string | undefined): number => (name === undefined ? -1 : (rest[names.indexOf(name)] as number));
      const vin = at(power.vin);
      const five = at(power.five);
      const three = at(power.three);
      const feeds: Feed[] = [];
      if (usb && (five >= 0 || vin >= 0)) feeds.push(new Feed(gnd, five >= 0 ? five : vin, gnd, () => 5, USB_OHMS, USB_AMPS));
      if (five >= 0 && vin >= 0) feeds.push(new Feed(vin, five, gnd, (v) => lesser(v(vin, gnd) - VIN_DROP, 5), 0.5, 1));
      const source = five >= 0 ? five : vin;
      if (three >= 0 && source >= 0) {
        feeds.push(new Feed(source, three, gnd, (v) => lesser(v(source, gnd) - THREE_DROP, 3.3), 0.3, power.threeAmps ?? 0.15));
      }
      return {
        ...toggling(feeds.map((feed) => feed.limited)),
        currents(f) {
          for (const terminal of rest) f.resistor(terminal, gnd, 1e6);
          for (const feed of feeds) feed.currents(f);
        },
      };
    },
  );
}

/** Kart kendi rayını üretebiliyor: GND bağlı ve USB, VIN ya da 5 V uçlarından biri beslemede. */
export function boardEnergized(p: PartBuilder, power: BoardPower, ground: string): boolean {
  if (!p.connected(ground)) return false;
  if (p.flag('usbPowered')) return true;
  if (power.vin !== undefined && p.connected(power.vin)) return true;
  return power.rail === '3v3' && power.five !== undefined && p.connected(power.five);
}

/** Saf sayısal analizde besleme bacakları mantık rayı olarak sürülür. */
export function boardRails(ctx: DigitalBuildContext, power: BoardPower, ground: string): void {
  if (ctx.mixed || !ctx.params.bool('usbPowered')) return;
  for (const name of [power.five, power.three]) {
    if (name !== undefined && ctx.isConnected(name)) ctx.add(new LogicInput(ctx.elementId(`rail-${name}`), ctx.componentId, ctx.output(name), LOGIC_HIGH));
  }
  if (ctx.isConnected(ground)) ctx.add(new LogicInput(ctx.elementId('rail-ground'), ctx.componentId, ctx.output(ground), LOGIC_LOW));
}

/** Karttaki kullanıcı düğmesi: bacağı çekme direnciyle yükseltir, basılınca GND'ye bağlar. */
function userButton(p: PartBuilder, profile: BoardProfile, power: BoardPower, ground: string): void {
  const pin = profile.pins.find((entry) => entry.number === profile.button);
  if (pin === undefined || !p.connected(pin.id)) return;
  p.r('button-pull', pin.id, power.rail, 10e3);
  p.variable('button', pin.id, ground, () => (p.flag('buttonPressed') ? 100 : 1e9));
}

function gpioPins(profile: BoardProfile): string {
  const pins = profile.pins.map((pin) => `${pin.id}${pin.aliases.length === 0 ? '' : `=${pin.aliases.join('|')}`}:b*?`);
  // Sıfırlama bacağı aynı zamanda G/Ç olabilir (ATtiny, PIC); o zaman ayrıca bildirilmez.
  const reset = profile.reset;
  if (reset !== null && !profile.pins.some((pin) => pin.id === reset || pin.aliases.includes(reset))) {
    pins.push(`${reset}:i${profile.resetActiveHigh ? '-' : '+'}?`);
  }
  return pins.join(' ');
}

export function sketchBoardModel(profile: BoardProfile): ComponentSimulationModel {
  const power = profile.board;
  const [minimum, nominal, amps] = profile.family.supply;
  return chip({
    id: profile.id,
    aliases: [...profile.aliases],
    tr: profile.tr,
    en: profile.en,
    category: 'microcontroller',
    pins: `${profile.power} ${gpioPins(profile)}`,
    params: [
      SKETCH_PARAMETER,
      live(booleanParam('resetPressed', 'Sıfırlama düğmesi basılı: program durur, bırakılınca baştan başlar.', false)),
      ...(profile.button < 0
        ? []
        : [live(booleanParam('buttonPressed', 'Karttaki kullanıcı düğmesi basılı: bağlı olduğu bacak GND’ye çekilir.', false))]),
      ...(power === null ? [] : [booleanParam('usbPowered', 'Kart USB üzerinden besleniyor: 5 V ve 3,3 V bacakları besleme çıkışıdır.', true)]),
    ],
    limits: [...profile.notes, ...SKETCH_LIMITS],
    check: 'Defter programlarının devre üzerinde yürütülmesi: G/Ç, PWM, ADC, kesme, seri kapı, I²C ve SPI zamanlaması',
    tests: [TESTS],
    supply: [minimum, power?.rail === '5v' ? 5 : nominal, amps],
    ...(power === null ? {} : { supplyPin: power.rail, internalSupply: true }),
    logic: profile.family.logic,
    delay: 0,
    ...(power === null
      ? {}
      : {
          energized: (p: PartBuilder) => boardEnergized(p, power, 'gnd'),
          build: (p: PartBuilder) => {
            if (!p.connected('gnd')) return;
            boardSupply(p, power, 'gnd');
            userButton(p, profile, power, 'gnd');
          },
          rails: (ctx: DigitalBuildContext) => boardRails(ctx, power, 'gnd'),
          sourceTerminals: [power.five ?? power.three ?? 'gnd', 'gnd'] as const,
        }),
    program: (io) => new SketchBoard(io, profile, sketchTarget(profile)),
  });
}

/** Uno ve Nano'nun modeli gerçek AVR benzeticisini de içerir (microcontrollers/boards.ts). */
export const BOARD_MODELS: ComponentSimulationModel[] = BOARD_PROFILES.map(sketchBoardModel);
