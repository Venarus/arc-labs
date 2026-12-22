/**
 * Ayrık ve elektromekanik parçalar: ikili transistörler, DIAC, ESD dizisi, çok LED'li göstergeler, tuş takımı,
 * joystick, kodlayıcı modülü, dokunmatik anahtar, röle modülü, mikrofon, çift kutuplu adım motoru,
 * transformatör ve ortak mod bobini.
 */

import type { ComponentSimulationModel, ParameterSpec } from '../types.ts';
import { Toggle, smoothStep, softplus, toggling } from '../elements/functional.ts';
import { SEGMENT_PATTERNS } from './devices.ts';
import { encoderContacts } from './extended.ts';
import { booleanParam, enumParam, live, numberParam } from './helpers.ts';
import { ledArray } from './ledArray.ts';
import type { ArrayLed } from './ledArray.ts';
import { chip, part } from './part.ts';
import type { FetParameters } from './part.ts';
import { Screen } from './screens.ts';

const TESTS = ['tests/models/discretes.test.ts'];
const range = (count: number): number[] => Array.from({ length: count }, (_, index) => index);

/* ------------------------------------------------------------------ */
/* İkili transistörler                                                   */
/* ------------------------------------------------------------------ */

/** RDS(on)'u 10 V kapı geriliminde tutturan MOSFET: direncin %60'ı sabit, kalanı kanaldadır. */
export function fetFor(ohms: number, threshold: number): FetParameters {
  return { vto: threshold, rd: 0.6 * ohms, kp: 1 / (0.4 * ohms * Math.max(10 - threshold, 1)), lambda: 0 };
}

const mosfetDual = part({
  id: 'mosfet-dual',
  aliases: ['dual-mosfet'],
  tr: 'İkili MOSFET',
  en: 'Dual MOSFET',
  category: 'semiconductor',
  pins: 's1:a g1:a d1:a s2:a g2:a d2:a',
  params: [
    enumParam('channel1', ['n', 'p'], 'n', '1. transistörün kanal türü.'),
    enumParam('channel2', ['n', 'p'], 'n', '2. transistörün kanal türü.'),
    numberParam('onResistance1', 'Ω', '1. transistörün |V_GS| = 10 V\'taki iletim direnci.', { default: 0.03, min: 0, exclusiveMin: true }),
    numberParam('onResistance2', 'Ω', '2. transistörün |V_GS| = 10 V\'taki iletim direnci.', { default: 0.03, min: 0, exclusiveMin: true }),
    numberParam('thresholdVoltage', 'V', 'Eşik gerilimi (büyüklük).', { default: 1.8, min: 0.1, max: 6 }),
  ],
  limits: [
    'Her kanal bağımsız bir seviye 1 MOSFET ve gövde diyodudur; iletim direnci anma değerini |V_GS| = 10 V\'ta tutturur, düşük kapı gerilimlerinde yaklaşıktır.',
    'Kapı kapasiteleri ve ısınma modellenmez: anahtarlama anlıktır.',
  ],
  check: 'İletim direnci, gövde diyodu ve N/P kanal kutbu',
  tests: TESTS,
  currentRatingPins: ['d1', 'd2'],
  build(p) {
    for (const n of [1, 2]) {
      const parameters = fetFor(p.num(`onResistance${n}`), p.num('thresholdVoltage'));
      if (p.text(`channel${n}`) === 'p') p.pmos(`m${n}`, `d${n}`, `g${n}`, `s${n}`, parameters);
      else p.nmos(`m${n}`, `d${n}`, `g${n}`, `s${n}`, parameters);
    }
  },
});

const bjtDual = part({
  id: 'bjt-dual',
  aliases: ['dual-transistor'],
  tr: 'İkili bipolar transistör',
  en: 'Dual bipolar transistor',
  category: 'semiconductor',
  pins: 'e1:a b1:a c1:a e2:a b2:a c2:a',
  params: [
    enumParam('polarity1', ['npn', 'pnp'], 'npn', '1. transistörün türü.'),
    enumParam('polarity2', ['npn', 'pnp'], 'npn', '2. transistörün türü.'),
    numberParam('bf', '', 'Akım kazancı (h_FE).', { default: 200, min: 1 }),
  ],
  limits: ['İki transistör birbirinden bağımsız Gummel–Poon (basitleştirilmiş) eklemleridir; eşleşme hatası ve ısıl bağ modellenmez.'],
  check: 'Kollektör akımı h_FE·I_B ve NPN/PNP kutbu',
  tests: TESTS,
  currentRatingPins: ['c1', 'c2'],
  build(p) {
    const parameters = { bf: p.num('bf'), vaf: 80, br: 4, rc: 1 };
    for (const n of [1, 2]) {
      if (p.text(`polarity${n}`) === 'pnp') p.pnp(`q${n}`, `c${n}`, `b${n}`, `e${n}`, parameters);
      else p.npn(`q${n}`, `c${n}`, `b${n}`, `e${n}`, parameters);
    }
  },
});

/* ------------------------------------------------------------------ */
/* DIAC ve ESD dizisi                                                    */
/* ------------------------------------------------------------------ */

const triggerDiac = part({
  id: 'trigger-diac',
  aliases: ['db3', 'db4'],
  tr: 'Tetikleme diyağı (DIAC)',
  en: 'Trigger diac',
  category: 'semiconductor',
  pins: 'a1=1:a a2=2:a',
  params: [
    numberParam('breakoverVoltage', 'V', 'İletime geçtiği gerilim (V_BO).', { default: 32, min: 1 }),
    numberParam('breakback', 'V', 'İletime geçince gerilimdeki düşüş.', { default: 8, min: 0.5 }),
    numberParam('holdingCurrent', 'A', 'İletimin sürmesi için en küçük akım.', { default: 1e-3, min: 0, exclusiveMin: true }),
    numberParam('onResistance', 'Ω', 'İletimdeki seri direnç.', { default: 8, min: 0, exclusiveMin: true }),
  ],
  limits: ['Simetrik iki durumlu anahtar: |V| kırılma gerilimini aşınca gerilim sabit bir miktar düşer, akım tutma akımının altına inince açılır. Asimetri ve sıcaklık etkisi modellenmez.'],
  check: 'Kırılma gerilimi, geri düşme ve tutma akımı (gevşemeli osilatör)',
  tests: TESTS,
  build(p) {
    const [breakover, hold, ohms] = [p.num('breakoverVoltage'), p.num('holdingCurrent'), p.num('onResistance')];
    const level = Math.max(0.5, breakover - p.num('breakback'));
    const conduction = (volts: number): number => (softplus(volts - level, 0.05) - softplus(-volts - level, 0.05)) / ohms;
    p.f('diac', 'diac', ['a1', 'a2'], () => {
      const across = (volts: Float64Array): number => (volts[0] as number) - (volts[1] as number);
      const conducting = new Toggle({
        rise: (volts) => (Math.abs(across(volts)) - breakover) / breakover,
        fall: (volts) => (hold - Math.abs(conduction(across(volts)))) / hold,
        seconds: 0.5e-6,
      });
      return {
        ...toggling([conducting]),
        currents(f) {
          const volts = f.v(0, 1);
          f.flow(0, 1, f.level(conducting.ramp) * conduction(volts) + 1e-7 * Math.tanh(volts / 5));
        },
        state: () => ({ conducting: conducting.on }),
      };
    });
  },
});

const esdArray = part({
  id: 'esd-array',
  aliases: ['usblc6-2', 'srv05-4', 'tvs-array'],
  tr: 'ESD koruma dizisi (yönlendirme diyotlu)',
  en: 'ESD protection array (steering diodes)',
  category: 'semiconductor',
  pins: 'io1..4=i_o1..4:a? gnd=vn|a:g vcc=vbus|vref:a?',
  params: [numberParam('clampVoltage', 'V', 'Besleme rayını kenetleyen zenerin gerilimi.', { default: 6, min: 1 })],
  limits: ['Her hat toprağa ve besleme rayına birer diyotla bağlıdır; ray bir zenerle kenetlenir. Hat kapasitesi (birkaç pF) ve darbe enerjisi sınırı modellenmez.'],
  check: 'Pozitif ve negatif darbede kenetleme gerilimi',
  tests: TESTS,
  build(p) {
    for (const n of [1, 2, 3, 4]) {
      if (!p.connected(`io${n}`)) continue;
      p.d(`low${n}`, 'gnd', `io${n}`, { is: 1e-13, n: 1.05 }, 0.5);
      p.d(`high${n}`, `io${n}`, 'vcc', { is: 1e-13, n: 1.05 }, 0.5);
    }
    p.zener('clamp', 'gnd', 'vcc', p.num('clampVoltage'), 1e-3);
  },
});

/* ------------------------------------------------------------------ */
/* Çok LED'li göstergeler                                                */
/* ------------------------------------------------------------------ */

const forwardCurrentParam = numberParam('forwardCurrent', 'A', 'LED anma akımı; normalize parlaklığın referansı.', { default: 0.02, min: 0, exclusiveMin: true });
const forwardVoltageParam = (volts: number): ParameterSpec => numberParam('forwardVoltage', 'V', 'LED\'in anma akımındaki ileri gerilimi.', { default: volts, min: 0.5, max: 6 });
const LED_LIMIT = 'LED\'ler anma noktası verilen eklemlerdir; parlaklık = I / I_anma (0–1), taramalı kullanımda son 15 ms\'nin ortalamasıdır.';

const ledBicolor = part({
  id: 'led-bicolor',
  tr: 'İki renkli LED (3 bacaklı)',
  en: 'Bicolour LED (3-lead)',
  category: 'output',
  pins: 'red=a_red|ar:a common=k|com|a:a green=a_green|ag:a',
  params: [
    enumParam('commonType', ['cathode', 'anode'], 'cathode', 'Ortak uç türü.'),
    numberParam('redForwardVoltage', 'V', 'Kırmızı LED ileri gerilimi.', { default: 2, min: 0.5, max: 6 }),
    numberParam('greenForwardVoltage', 'V', 'Yeşil LED ileri gerilimi.', { default: 2.2, min: 0.5, max: 6 }),
    forwardCurrentParam,
  ],
  limits: [LED_LIMIT],
  check: 'Her rengin akımı ve karışık renk',
  tests: TESTS,
  build(p) {
    const amps = p.num('forwardCurrent');
    const cathode = p.text('commonType') === 'cathode';
    const led = (pin: string, volts: number): ArrayLed => (cathode ? { anode: pin, cathode: 'common', volts, amps } : { anode: 'common', cathode: pin, volts, amps });
    ledArray(p, 'leds', [led('red', p.num('redForwardVoltage')), led('green', p.num('greenForwardVoltage'))], (levels) => {
      const [r, g] = [levels[0] as number, levels[1] as number];
      return { visual: { rgb: { r, g, b: 0 }, ledIntensity: Math.max(r, g) }, state: { lit: Math.max(r, g) > 0.02 } };
    });
  },
});

const rgbDiscrete = part({
  id: 'rgb-led-discrete',
  aliases: ['led-5050', 'rgb-led-6pin'],
  tr: 'RGB LED (6 bacaklı, bağımsız çipler)',
  en: 'RGB LED (6-pin, independent chips)',
  category: 'output',
  pins: 'ar=a_r:a kr=k_r:a ag=a_g:a kg=k_g:a ab=a_b:a kb=k_b:a',
  params: [
    numberParam('redForwardVoltage', 'V', 'Kırmızı LED ileri gerilimi.', { default: 2, min: 0.5, max: 6 }),
    numberParam('greenForwardVoltage', 'V', 'Yeşil LED ileri gerilimi.', { default: 3.1, min: 0.5, max: 6 }),
    numberParam('blueForwardVoltage', 'V', 'Mavi LED ileri gerilimi.', { default: 3.2, min: 0.5, max: 6 }),
    forwardCurrentParam,
  ],
  limits: [LED_LIMIT],
  check: 'Her çipin akımı ve bağımsızlığı',
  tests: TESTS,
  build(p) {
    const amps = p.num('forwardCurrent');
    const colours: [string, string][] = [['r', 'red'], ['g', 'green'], ['b', 'blue']];
    const leds = colours.map(([letter, name]) => ({ anode: `a${letter}`, cathode: `k${letter}`, volts: p.num(`${name}ForwardVoltage`), amps }));
    ledArray(p, 'leds', leds, (levels) => {
      const [r, g, b] = [levels[0] as number, levels[1] as number, levels[2] as number];
      const most = Math.max(r, g, b);
      return { visual: { rgb: { r, g, b }, ledIntensity: most }, state: { lit: most > 0.02 } };
    });
  },
});

const ledBar = part({
  id: 'led-bar-10',
  aliases: ['led-bargraph', 'dc-10ewa'],
  tr: '10\'lu LED çubuk gösterge',
  en: '10-segment LED bar graph',
  category: 'output',
  pins: 'a1..10:a? k1..10:a?',
  params: [forwardVoltageParam(2), forwardCurrentParam],
  limits: [LED_LIMIT],
  check: 'Segment akımları ve yanan segment sayısı',
  tests: TESTS,
  build(p) {
    const [volts, amps] = [p.num('forwardVoltage'), p.num('forwardCurrent')];
    const used = range(10).filter((n) => p.connected(`a${n + 1}`) && p.connected(`k${n + 1}`));
    if (used.length === 0) return;
    ledArray(p, 'leds', used.map((n) => ({ anode: `a${n + 1}`, cathode: `k${n + 1}`, volts, amps })), (levels) => {
      const segments: Record<string, number> = {};
      used.forEach((n, index) => {
        segments[`s${n + 1}`] = levels[index] as number;
      });
      return { visual: { segments }, state: { litSegments: levels.filter((level) => level > 0.05).length } };
    });
  },
});

const ledMatrix = part({
  id: 'led-matrix-8x8',
  aliases: ['1588bs', '1088as', 'led-matrix'],
  tr: '8×8 LED matris',
  en: '8×8 LED matrix',
  category: 'output',
  pins: 'r1..8=row1..8:a c1..8=col1..8:a',
  params: [enumParam('rowType', ['anode', 'cathode'], 'anode', 'Satır uçları LED\'lerin hangi ucuna bağlı.'), forwardVoltageParam(2), forwardCurrentParam],
  limits: [LED_LIMIT, 'Matris satır/sütun taramasıyla sürülmelidir; tarama frekansı düşükse gerçekte olduğu gibi titrer.'],
  check: 'Satır/sütun seçimi ve taramada ortalama parlaklık',
  tests: TESTS,
  build(p) {
    const [volts, amps] = [p.num('forwardVoltage'), p.num('forwardCurrent')];
    const anodeRows = p.text('rowType') === 'anode';
    const screen = new Screen(8, 8, 'gray');
    const leds = range(64).map((index): ArrayLed => {
      const [row, column] = [`r${(index >> 3) + 1}`, `c${(index & 7) + 1}`];
      return anodeRows ? { anode: row, cathode: column, volts, amps } : { anode: column, cathode: row, volts, amps };
    });
    ledArray(p, 'leds', leds, (levels) => ({
      visual: { screen: screen.image(true, () => Uint8Array.from(levels, (level) => Math.round(255 * Math.min(1, level))), { color: '#ff3b2f', brightness: 1 }) },
      state: { litDots: levels.filter((level) => level > 0.02).length },
    }));
  },
});

const SEGMENT_LETTERS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'];

/** Segment parlaklıklarından karakter; taramalı göstergede en parlak segmente göre karşılaştırılır. */
export function segmentCharacter(levels: readonly number[]): string {
  const most = Math.max(...levels.slice(0, 7));
  const pattern = SEGMENT_LETTERS.slice(0, 7).filter((_, index) => most > 0.01 && (levels[index] as number) > 0.4 * most).join('');
  return SEGMENT_PATTERNS[pattern] ?? '?';
}

const sevenSegment4 = part({
  id: 'seven-segment-4',
  aliases: ['3461as', '3461bs', '5461as', '5461bs', 'seven-segment-4-digit'],
  tr: '4 haneli 7 segment gösterge (taramalı)',
  en: '4-digit 7-segment display (multiplexed)',
  category: 'output',
  pins: 'a:a b:a c:a d:a e:a f:a g:a dp:a? dig1..4=d1..4:a',
  params: [enumParam('commonType', ['cathode', 'anode'], 'cathode', 'Hane ortak uçlarının türü.'), forwardVoltageParam(2), forwardCurrentParam],
  limits: [LED_LIMIT, 'Bütün hanelerin segmentleri paraleldir: farklı rakamlar için haneler sırayla taranmalıdır.'],
  check: 'Hane seçimi, segment akımları ve taramada gösterilen sayı',
  tests: TESTS,
  build(p) {
    const [volts, amps] = [p.num('forwardVoltage'), p.num('forwardCurrent')];
    const cathode = p.text('commonType') === 'cathode';
    const leds = range(32).map((index): ArrayLed => {
      const [digit, segment] = [`dig${(index >> 3) + 1}`, SEGMENT_LETTERS[index & 7] as string];
      return cathode ? { anode: segment, cathode: digit, volts, amps } : { anode: digit, cathode: segment, volts, amps };
    });
    ledArray(p, 'leds', leds, (levels) => {
      const segments: Record<string, number> = {};
      let characters = '';
      for (const digit of range(4)) {
        const slice = Array.from(levels.subarray(8 * digit, 8 * digit + 8));
        SEGMENT_LETTERS.forEach((letter, index) => {
          segments[`${digit + 1}${letter}`] = slice[index] as number;
        });
        characters += segmentCharacter(slice) + ((slice[7] as number) > 0.02 ? '.' : '');
      }
      return { visual: { segments }, state: { characters } };
    });
  },
});

/* ------------------------------------------------------------------ */
/* Kullanıcı girişleri                                                   */
/* ------------------------------------------------------------------ */

const KEY_ROWS = ['123A', '456B', '789C', '*0#D'];

const keypad = part({
  id: 'keypad-matrix',
  aliases: ['keypad', 'keypad-4x4', 'keypad-4x3'],
  tr: 'Tuş takımı (4×4 / 4×3 matris)',
  en: 'Keypad (4×4 / 4×3 matrix)',
  category: 'basic',
  pins: 'r1..4=row1..4:a c1..3=col1..3:a c4=col4:a?',
  params: [
    live(enumParam('key', ['none', ...KEY_ROWS.join('')], 'none', 'Basılı tutulan tuş (etkileşimli).')),
    numberParam('onResistance', 'Ω', 'Basılı tuşun kontak direnci.', { default: 10, min: 0, exclusiveMin: true }),
  ],
  limits: ['Aynı anda tek tuş basılabilir; kontak sıçraması modellenmez.'],
  check: 'Basılan tuşun yalnızca kendi satır ve sütununu birleştirmesi',
  tests: TESTS,
  build(p) {
    KEY_ROWS.forEach((labels, row) => {
      [...labels].forEach((label, column) => {
        p.variable(`k${row + 1}${column + 1}`, `r${row + 1}`, `c${column + 1}`, () => (p.text('key') === label ? p.num('onResistance') : 1e9));
      });
    });
  },
  describe: (ctx) => {
    const key = String(ctx.state.key ?? ctx.params.str('key'));
    return { state: { key }, visual: { switchClosed: key !== 'none' } };
  },
});

const joystick = part({
  id: 'joystick',
  aliases: ['ky-023', 'analog-joystick'],
  tr: 'Analog joystick modülü',
  en: 'Analog joystick module',
  category: 'sensor',
  pins: 'gnd:g vcc=p5v|5v:p x=vrx:a? y=vry:a? sw:a?',
  params: [
    live(numberParam('x', '', 'Yatay konum (−1 … 1, etkileşimli).', { default: 0, min: -1, max: 1 })),
    live(numberParam('y', '', 'Dikey konum (−1 … 1, etkileşimli).', { default: 0, min: -1, max: 1 })),
    live(booleanParam('pressed', 'Kola basılı mı.', false)),
    numberParam('resistance', 'Ω', 'Eksen potansiyometrelerinin toplam direnci.', { default: 10e3, min: 100 }),
  ],
  limits: ['İki doğrusal potansiyometre ve toprağa kapanan bir butondur; SW ucunda çekme direnci yoktur (mikrodenetleyicide INPUT_PULLUP kullanılmalıdır).'],
  check: 'Eksen gerilimi V_CC·(1 + konum)/2 ve buton',
  tests: TESTS,
  build(p) {
    const total = p.num('resistance');
    for (const axis of ['x', 'y']) {
      const share = (): number => (1 + Math.min(1, Math.max(-1, p.num(axis)))) / 2;
      p.variable(`${axis}-top`, 'vcc', axis, () => Math.max(1, total * (1 - share())));
      p.variable(`${axis}-bottom`, axis, 'gnd', () => Math.max(1, total * share()));
    }
    p.variable('sw', 'sw', 'gnd', () => (p.flag('pressed') ? 0.1 : 1e9));
  },
  describe: (ctx) => {
    const pressed = [true, 'true', 1].includes((ctx.state.pressed ?? ctx.params.bool('pressed')) as boolean);
    return { state: { pressed }, visual: { switchClosed: pressed } };
  },
});

const encoderModule = part({
  id: 'encoder-module',
  aliases: ['ky-040-module'],
  tr: 'Döner kodlayıcı modülü (KY-040)',
  en: 'Rotary encoder module (KY-040)',
  category: 'basic',
  pins: 'clk=a:a dt=b:a sw:a? vcc=p:p gnd:g',
  params: [
    live(numberParam('angle', '°', 'Milin açısı (etkileşimli).', { default: 0 })),
    live(booleanParam('pressed', 'Mile basılı mı.', false)),
    numberParam('pulsesPerRevolution', '', 'Tur başına darbe sayısı.', { default: 20, min: 1 }),
    numberParam('pullUpResistance', 'Ω', 'CLK ve DT hatlarının çekme direnci.', { default: 10e3, min: 0, exclusiveMin: true }),
  ],
  limits: ['A ve B kontakları çeyrek çevrim kaymış ideal anahtarlardır; kontak sıçraması modellenmez.', 'Modülün SW hattında çekme direnci yoktur (INPUT_PULLUP gerekir).'],
  check: 'Bir çevrimde CLK/DT dizisi ve buton',
  tests: TESTS,
  build(p) {
    const contacts = (): { a: boolean; b: boolean } => encoderContacts(p.num('angle'), p.num('pulsesPerRevolution'));
    p.r('rclk', 'vcc', 'clk', p.num('pullUpResistance'));
    p.r('rdt', 'vcc', 'dt', p.num('pullUpResistance'));
    p.variable('a', 'clk', 'gnd', () => (contacts().a ? 0.05 : 1e9));
    p.variable('b', 'dt', 'gnd', () => (contacts().b ? 0.05 : 1e9));
    p.variable('sw', 'sw', 'gnd', () => (p.flag('pressed') ? 0.05 : 1e9));
  },
  describe: (ctx) => ({ state: { angleDeg: Number(ctx.state.angle ?? ctx.params.num('angle')) } }),
});

const touchSwitch = chip({
  id: 'touch-switch',
  aliases: ['ttp223'],
  tr: 'Dokunmatik anahtar modülü (TTP223)',
  en: 'Touch switch module (TTP223)',
  category: 'sensor',
  pins: 'gnd:g out=i_o|sig|q:o vcc:p',
  supply: [2, 3.3, 3e-6],
  params: [
    live(booleanParam('touched', 'Pede dokunuluyor mu (etkileşimli).', false)),
    booleanParam('activeLow', 'A köprüsü: dokununca çıkış alçak.', false),
    booleanParam('toggleMode', 'B köprüsü: her dokunuşta çıkış durum değiştirir.', false),
    numberParam('responseTime', 's', 'Dokunuşun algılanma süresi.', { default: 60e-3, min: 0 }),
  ],
  limits: ['Dokunma, kullanıcının verdiği açık/kapalı bir giriştir; kapasite ölçümü ve kendiliğinden kalibrasyon modellenmez.'],
  check: 'Doğrudan ve kilitli kipte çıkış seviyesi',
  tests: TESTS,
  program(io) {
    const response = io.timer();
    let touched = false;
    let active = false;
    const accept = (): void => {
      touched = io.flag('touched');
      if (io.flag('toggleMode')) active = touched ? !active : active;
      else active = touched;
    };
    return {
      reset() {
        touched = false;
        active = false;
        if (io.flag('touched')) accept();
      },
      step() {
        if (response.due()) accept();
        else if (io.flag('touched') !== touched && !response.active) response.start(io.number('responseTime'));
        else if (io.flag('touched') === touched) response.stop();
        io.set('out', active !== io.flag('activeLow'));
      },
      describe: () => ({ touched, active }),
      visual: () => ({ switchClosed: active }),
    };
  },
});

/* ------------------------------------------------------------------ */
/* Röle modülü                                                           */
/* ------------------------------------------------------------------ */

const relayModule = part({
  id: 'relay-module',
  aliases: ['relay-module-1', 'relay-module-2', 'relay-module-4', 'relay-module-8'],
  tr: 'Röle modülü (optokuplörlü, 1–8 kanal)',
  en: 'Relay module (opto-isolated, 1–8 channels)',
  category: 'output',
  pins: 'vcc:p gnd:g jdvcc=jdnvcc|jd_vcc:a? in1..8:a? com1..8:a? no1..8:a? nc1..8:a?',
  params: [
    enumParam('trigger', ['low', 'high'], 'low', 'Tetikleme seviyesi (çoğu kartta alçak).'),
    booleanParam('jumper', 'JD-VCC köprüsü takılı: röle bobinleri VCC\'den beslenir.', true),
    numberParam('coilResistance', 'Ω', 'Röle bobini direnci.', { default: 70, min: 0, exclusiveMin: true }),
    numberParam('pickupVoltage', 'V', 'Bobinin çektiği gerilim.', { default: 3.75, min: 0, exclusiveMin: true }),
    numberParam('dropoutVoltage', 'V', 'Bobinin bıraktığı gerilim.', { default: 0.5, min: 0, exclusiveMin: true }),
    numberParam('operateTime', 's', 'Çekme süresi.', { default: 7e-3, min: 0 }),
    numberParam('releaseTime', 's', 'Bırakma süresi.', { default: 3e-3, min: 0 }),
  ],
  limits: [
    'Giriş; 1 kΩ direnç, optokuplör LED\'i ve gösterge LED\'inin serisidir. Transistör ve serbest geçiş diyodu bobini JD-VCC\'den sürer.',
    'Kontaklar SPDT\'dir; ark, sıçrama ve kontak akım sınırı modellenmez.',
  ],
  check: 'Giriş akımı, çekme/bırakma süreleri ve kontak konumu',
  tests: TESTS,
  build(p) {
    const ohms = p.num('coilResistance');
    const low = p.text('trigger') === 'low';
    if (p.flag('jumper')) p.r('jumper', 'vcc', 'jdvcc', 0.01);
    for (let n = 1; n <= 8; n++) {
      if (!p.connected(`in${n}`)) continue;
      const coil = `#coil${n}`;
      const [plus, minus] = low ? ['vcc', `in${n}`] : [`in${n}`, 'gnd'];
      p.f(`in${n}`, 'relay-driver', [plus, minus, coil, 'gnd'], (P, M, C, G) => ({
        currents(f) {
          const amps = softplus(f.v(P as number, M as number) - 3.1, 0.05) / 1000;
          f.flow(P as number, M as number, amps);
          f.switch(C as number, G as number, smoothStep(amps - 0.5e-3, 0.1e-3), 1.5);
        },
        quantities: (volts) => ({ inputCurrent: softplus((volts[P as number] as number) - (volts[M as number] as number) - 3.1, 0.05) / 1000 }),
      }), { dcPairs: [[0, 1], [2, 3]] });
      p.d(`fly${n}`, coil, 'jdvcc', { is: 1e-9, n: 1.8 });
      p.relay(`k${n}`, ['jdvcc', coil, `com${n}`, `no${n}`, `nc${n}`], {
        coilResistance: ohms,
        coilInductance: 0.05,
        pickupCurrent: p.num('pickupVoltage') / ohms,
        dropoutCurrent: p.num('dropoutVoltage') / ohms,
        operateTime: p.num('operateTime'),
        releaseTime: p.num('releaseTime'),
        contactResistance: 0.05,
        openResistance: 1e9,
      });
    }
  },
  describe(ctx) {
    const state: Record<string, boolean> = {};
    let any = false;
    for (const element of ctx.elements) {
      const match = /:k(\d)$/.exec(element.id);
      if (match === null) continue;
      const on = (element as unknown as { energized: boolean }).energized;
      state[`relay${match[1]}`] = on;
      any ||= on;
    }
    return { state, visual: { relayEnergized: any } };
  },
});

/* ------------------------------------------------------------------ */
/* Mikrofon, adım motoru, sargılar                                       */
/* ------------------------------------------------------------------ */

const microphone = part({
  id: 'microphone',
  aliases: ['electret-microphone', 'cma-4544pf-w'],
  tr: 'Elektret mikrofon',
  en: 'Electret microphone',
  category: 'sensor',
  pins: 'out=p|pos|1:a gnd=n|neg|2:a',
  params: [
    live(numberParam('soundLevel', 'dB SPL', 'Ses basıncı düzeyi (etkileşimli); 0 = sessizlik.', { default: 74, min: 0, max: 130 })),
    live(numberParam('frequency', 'Hz', 'Sesin frekansı (saf ton).', { default: 1000, min: 20, max: 20e3 })),
    numberParam('biasCurrent', 'A', 'JFET\'in durgun akımı.', { default: 0.3e-3, min: 0, exclusiveMin: true }),
    numberParam('sensitivity', 'A/Pa', 'Ses basıncı başına etkin akım (2,2 kΩ yükte −44 dBV/Pa ≈ 2,9 µA/Pa).', { default: 2.87e-6, min: 0 }),
  ],
  limits: ['Ses, seçilen frekansta saf bir tondur: i = I₀ + S·p·√2·sin(2πft). Frekans tepkisi, gürültü ve yönlülük modellenmez.', 'JFET, V_DS yaklaşık 1 V\'un altındayken akım kaynağı olmaktan çıkar.'],
  check: 'Durgun akım ve ses genliği (dB SPL → A)',
  tests: TESTS,
  build(p) {
    p.f('jfet', 'electret', ['out', 'gnd'], () => ({
      currents(f) {
        const pressure = p.num('soundLevel') > 0 ? 20e-6 * 10 ** (p.num('soundLevel') / 20) : 0;
        const tone = f.settled ? 0 : Math.sin(2 * Math.PI * p.num('frequency') * f.time);
        const amps = Math.max(0, p.num('biasCurrent') + p.num('sensitivity') * pressure * Math.SQRT2 * tone);
        f.flow(0, 1, amps * Math.tanh(softplus(f.v(0, 1), 0.05) / 0.4));
      },
      maxTimeStep: () => (p.num('soundLevel') > 0 ? 1 / (24 * p.num('frequency')) : Number.POSITIVE_INFINITY),
    }));
  },
});

const stepperBipolar = part({
  id: 'stepper-bipolar',
  aliases: ['nema17', 'nema23', '17hs4401'],
  tr: 'Adım motoru (çift kutuplu, 2 fazlı)',
  en: 'Stepper motor (bipolar, 2-phase)',
  category: 'output',
  pins: 'ap=a1:a an=a2:a bp=b1:a bn=b2:a',
  params: [
    numberParam('coilResistance', 'Ω', 'Faz direnci.', { default: 1.5, min: 0, exclusiveMin: true }),
    numberParam('coilInductance', 'H', 'Faz endüktansı.', { default: 2.8e-3, min: 0, exclusiveMin: true }),
    numberParam('ratedCurrent', 'A', 'Faz anma akımı; rotor bunun onda birinden küçük akımda serbest kalır.', { default: 1.7, min: 0, exclusiveMin: true }),
    numberParam('stepAngle', '°', 'Tam adım açısı.', { default: 1.8, min: 0.1, max: 90 }),
    numberParam('maxStepRate', '1/s', 'Rotorun izleyebildiği en yüksek hız (tam adım/s).', { default: 3000, min: 0, exclusiveMin: true }),
  ],
  limits: [
    'İki faz bağımsız R–L sargısıdır; zıt EMK ve karşılıklı endüktans modellenmez.',
    'Rotor, iki faz akımının vektörünün açısına en kısa yoldan ve hız sınırıyla döner: mikro adım çalışır, yük torku ve rezonans yoktur.',
  ],
  check: 'Tam adım dizisinde açı = adım × 1,8° ve bobin akımı V/R',
  tests: TESTS,
  currentRatingPins: ['ap', 'bp'],
  build(p) {
    p.l('coil-a', 'ap', 'an', p.num('coilInductance'), p.num('coilResistance'));
    p.l('coil-b', 'bp', 'bn', p.num('coilInductance'), p.num('coilResistance'));
    p.rotor('rotor', ['coil-a', 'coil-b'], {
      halfStepsPerRevolution: 720 / p.num('stepAngle'),
      holdingCurrent: p.num('ratedCurrent') / 10,
      maxHalfStepRate: 2 * p.num('maxStepRate'),
    });
  },
});

const WINDING_LIMIT = 'Çekirdek doğrusaldır: doyma, histerezis ve demir kaybı modellenmez. DC\'de sargılar yalnızca dirençtir.';

const transformer = part({
  id: 'transformer',
  aliases: ['mains-transformer', 'signal-transformer'],
  tr: 'Transformatör',
  en: 'Transformer',
  category: 'passive',
  pins: 'p1=pri1:a p2=pri2:a s1=sec1:a s2=sec2:a ct=sct:a?',
  params: [
    numberParam('turnsRatio', '', 'Sarım oranı N_p / N_s (sekonderin tamamı).', { default: 10, min: 1e-3 }),
    numberParam('primaryInductance', 'H', 'Primer endüktansı.', { default: 10, min: 0, exclusiveMin: true }),
    numberParam('primaryResistance', 'Ω', 'Primer sargı direnci.', { default: 20, min: 0 }),
    numberParam('secondaryResistance', 'Ω', 'Sekonder sargı direnci.', { default: 0.5, min: 0 }),
    numberParam('coupling', '', 'Bağlaşım katsayısı.', { default: 0.999, min: 0, max: 1 }),
  ],
  limits: [WINDING_LIMIT, 'Orta uç (ct) sekonderi iki eşit yarıya böler; bağlanmazsa sekonder tek sargıdır.'],
  check: 'Boşta ve yükte gerilim oranı, orta uç simetrisi',
  tests: TESTS,
  build(p) {
    const half = p.num('primaryInductance') / p.num('turnsRatio') ** 2 / 4;
    const ohms = p.num('secondaryResistance') / 2;
    p.windings('core', [['p1', 'p2'], ['s1', 'ct'], ['ct', 's2']], {
      inductances: [p.num('primaryInductance'), half, half],
      resistances: [p.num('primaryResistance'), ohms, ohms],
      coupling: p.num('coupling'),
    });
  },
});

const commonModeChoke = part({
  id: 'common-mode-choke',
  aliases: ['cm-choke'],
  tr: 'Ortak mod bobini',
  en: 'Common-mode choke',
  category: 'passive',
  pins: 'l1in=l1_in:a l1out=l1_out:a l2in=l2_in:a l2out=l2_out:a',
  params: [
    numberParam('inductance', 'H', 'Sargı başına endüktans.', { default: 1e-3, min: 0, exclusiveMin: true }),
    numberParam('resistance', 'Ω', 'Sargı başına direnç.', { default: 0.1, min: 0 }),
    numberParam('coupling', '', 'Bağlaşım katsayısı.', { default: 0.98, min: 0, max: 1 }),
  ],
  limits: [WINDING_LIMIT],
  check: 'Fark mod akımında kaçak, ortak modda tam endüktans',
  tests: TESTS,
  build(p) {
    const [henry, ohms] = [p.num('inductance'), p.num('resistance')];
    p.windings('core', [['l1in', 'l1out'], ['l2in', 'l2out']], { inductances: [henry, henry], resistances: [ohms, ohms], coupling: p.num('coupling') });
  },
});

export const DISCRETE_MODELS: ComponentSimulationModel[] = [
  mosfetDual,
  bjtDual,
  triggerDiac,
  esdArray,
  ledBicolor,
  rgbDiscrete,
  ledBar,
  ledMatrix,
  sevenSegment4,
  keypad,
  joystick,
  encoderModule,
  touchSwitch,
  relayModule,
  microphone,
  stepperBipolar,
  transformer,
  commonModeChoke,
];

