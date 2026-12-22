/**
 * Optik yalıtımlı parçalar: hızlı ve darlington çıkışlı optokuplörler, lojik çıkışlı optokuplörler, yalıtımlı
 * kapı sürücüleri, opto-triyaklar, katı hal rölesi; ayrıca fototransistör.
 *
 * Giriş LED'i her parçada aynı biçimde kurulur: anma noktası (V_F, I_F) verilen, 8 Ω seri dirençli eklem.
 * Giriş ile çıkış arasında akım yolu yoktur; iki taraf ayrı toprakla çalışabilir.
 */

import type { ComponentSimulationModel, ParameterSpec } from '../types.ts';
import { Toggle, softplus, toggling } from '../elements/functional.ts';
import type { Flow } from '../elements/functional.ts';
import { numberParam } from './helpers.ts';
import { LED_OHMS, LED_WIDTH, ledCurrent, ledDrop } from './ledArray.ts';
import { part } from './part.ts';
import type { PartBuilder } from './part.ts';

const TESTS = ['tests/models/opto.test.ts'];

function led(f: Flow, a: number, k: number, drop: number): number {
  return f.diode(a, k, drop, LED_OHMS, LED_WIDTH);
}

const volt = (volts: Float64Array, a: number, b: number): number => (volts[a] as number) - (volts[b] as number);

function inputParameters(volts: number, amps: number): ParameterSpec[] {
  return [
    numberParam('forwardVoltage', 'V', 'Giriş LED\'inin anma akımındaki ileri gerilimi.', { default: volts, min: 0.5, max: 5 }),
    numberParam('forwardCurrent', 'A', 'İleri gerilimin verildiği LED akımı.', { default: amps, min: 0, exclusiveMin: true }),
  ];
}

const dropOf = (p: PartBuilder): number => ledDrop(p.num('forwardVoltage'), p.num('forwardCurrent'));

const ISOLATION = 'Yalıtım kusursuzdur: giriş–çıkış kapasitesi ve yalıtım gerilimi sınırı modellenmez.';

/* ------------------------------------------------------------------ */
/* Tabanı dışarı alınmış, fotodiyot + transistör çıkışlı (6N136, 6N138)  */
/* ------------------------------------------------------------------ */

/**
 * Fotodiyot akımı VCC'den çıkış transistörünün tabanına akar. Gecikme, LED akımını izleyen iç bir RC'dir:
 * `#x` düğümünün gerilimi mA cinsinden LED akımıdır.
 */
function photoTransistorChannel(p: PartBuilder, id: string, a: string, k: string, base: string, out: string): void {
  const drop = dropOf(p);
  const bf = p.num('bf');
  const gain = p.num('ctr') / 100 / bf;
  const light = `#${id}.light`;
  p.r(`${id}.rl`, light, 'gnd', 1000);
  p.c(`${id}.cl`, light, 'gnd', p.num('responseTime') / 1000);
  p.f(`${id}.led`, 'opto-led', [a, k, light, 'gnd'], (A, K, L, G) => ({
    currents(f) {
      f.flow(G as number, L as number, led(f, A as number, K as number, drop));
    },
  }), { dcPairs: [[0, 1]] });
  p.f(`${id}.photo`, 'photocurrent', ['vcc', base, light, 'gnd'], (V, B, L, G) => ({
    currents(f) {
      const current = (gain * Math.max(0, f.v(L as number, G as number))) / 1000;
      f.flow(V as number, B as number, current * Math.tanh(softplus(f.v(V as number, B as number), 0.05) / 0.2));
    },
  }), { dcPairs: [] });
  p.r(`${id}.rbe`, base, 'gnd', 1e8);
  p.npn(`${id}.q`, out, base, 'gnd', { bf, is: 1e-14 });
}

const PHOTO_LIMITS = [
  'Çıkış transistörü, tabanına CTR/β ile orantılı fotoakım verilen NPN eklemidir: doğrusal bölgede I_C = CTR·I_F, yük sınırladığında doyar.',
  'CTR sabittir (LED akımına ve sıcaklığa bağlı değişmez); tepki süresi tek bir zaman sabitidir.',
  ISOLATION,
];

const photoParameters = (ctr: number, response: number): ParameterSpec[] => [
  numberParam('ctr', '%', 'Akım aktarım oranı I_C / I_F.', { default: ctr, min: 0, exclusiveMin: true }),
  numberParam('responseTime', 's', 'Tepki zaman sabiti.', { default: response, min: 1e-9 }),
  numberParam('bf', '', 'Çıkış transistörünün akım kazancı.', { default: 100, min: 1 }),
];

const optoBase = part({
  id: 'optocoupler-base',
  aliases: ['6n136', '6n135', '6n138', '6n139'],
  tr: 'Optokuplör (fotodiyot + transistör, taban ucu dışarıda)',
  en: 'Optocoupler (photodiode-transistor, base lead)',
  category: 'semiconductor',
  pins: 'a=anode:a k=cathode:a gnd:g out=vo:a base=vb:a? vcc:p',
  params: [...inputParameters(1.45, 0.016), ...photoParameters(24, 0.3e-6)],
  limits: PHOTO_LIMITS,
  check: 'Doğrusal bölgede I_C = CTR·I_F, doymada V_OL ve çıkışın gecikmesi',
  tests: TESTS,
  build(p) {
    photoTransistorChannel(p, 'ch', 'a', 'k', 'base', 'out');
  },
  describe: (ctx) => ({ quantities: { ledCurrent: ctx.pinCurrents.a ?? 0, collectorCurrent: ctx.pinCurrents.out ?? 0 } }),
});

const optoBaseDual = part({
  id: 'optocoupler-base-dual',
  aliases: ['hcpl-2531', 'hcpl-2530'],
  tr: 'İkili optokuplör (fotodiyot + transistör)',
  en: 'Dual optocoupler (photodiode-transistor)',
  category: 'semiconductor',
  pins: 'a1=anode1:a k1=cathode1:a k2=cathode2:a a2=anode2:a gnd:g out2=vo2:a out1=vo1:a vcc:p',
  params: [...inputParameters(1.45, 0.016), ...photoParameters(24, 0.3e-6)],
  limits: PHOTO_LIMITS,
  check: 'Her kanalda I_C = CTR·I_F ve kanalların bağımsızlığı',
  tests: TESTS,
  build(p) {
    photoTransistorChannel(p, 'ch1', 'a1', 'k1', '#base1', 'out1');
    photoTransistorChannel(p, 'ch2', 'a2', 'k2', '#base2', 'out2');
  },
  describe: (ctx) => ({ quantities: { ledCurrent1: ctx.pinCurrents.a1 ?? 0, ledCurrent2: ctx.pinCurrents.a2 ?? 0 } }),
});

/* ------------------------------------------------------------------ */
/* Yalnızca fototransistör çıkışlı, çok kanallı / AC girişli             */
/* ------------------------------------------------------------------ */

/** `leds`: [anot, katot] çiftleri; hangisi iletirse çıkışı sürer (AC girişte ters paralel iki LED). */
function phototransistorOutput(p: PartBuilder, id: string, leds: readonly (readonly [string, string])[], collector: string, emitter: string, base = `#${id}.base`): void {
  const drop = dropOf(p);
  const bf = p.num('bf');
  const gain = p.num('ctr') / 100 / bf;
  p.f(`${id}.led`, 'opto-led', [...leds.flat(), emitter, base], (...at) => {
    const [E, B] = [at[at.length - 2] as number, at[at.length - 1] as number];
    return {
      currents(f) {
        let light = 0;
        leds.forEach((_, index) => {
          light += led(f, at[2 * index] as number, at[2 * index + 1] as number, drop);
        });
        f.flow(E, B, gain * light);
      },
    };
  }, { dcPairs: leds.map((_, index) => [2 * index, 2 * index + 1] as const) });
  p.r(`${id}.rbe`, base, emitter, 1e8);
  p.npn(`${id}.q`, collector, base, emitter, { bf, is: 1e-14 });
}

const transistorOutputParameters = [
  ...inputParameters(1.2, 0.02),
  numberParam('ctr', '%', 'Akım aktarım oranı I_C / I_F.', { default: 100, min: 0, exclusiveMin: true }),
  numberParam('bf', '', 'Çıkış transistörünün akım kazancı.', { default: 200, min: 1 }),
];

const OUTPUT_LIMITS = [
  'Çıkış, tabanına CTR/β ile orantılı fotoakım verilen NPN transistördür: doğrusal bölgede I_C = CTR·I_F, yük sınırladığında doyar.',
  'CTR sabittir; anahtarlama süreleri modellenmez.',
  ISOLATION,
];

const optoMulti = part({
  id: 'optocoupler-multi',
  aliases: ['pc827', 'pc837', 'pc847', 'tlp521-2', 'tlp521-4', 'ltv-847'],
  tr: 'Çok kanallı optokuplör (1–4 kanal)',
  en: 'Multi-channel optocoupler (1–4 channels)',
  category: 'semiconductor',
  pins: 'a1..4=anode1..4:a? k1..4=cathode1..4:a? e1..4=emitter1..4:a? c1..4=collector1..4:a?',
  params: transistorOutputParameters,
  limits: [...OUTPUT_LIMITS, 'Anot ya da katodu bağlanmamış kanal kurulmaz.'],
  check: 'Kanal başına I_C = CTR·I_F ve kanalların bağımsızlığı',
  tests: TESTS,
  build(p) {
    for (let n = 1; n <= 4; n++) {
      if (['a', 'k', 'e', 'c'].every((pin) => p.connected(`${pin}${n}`))) phototransistorOutput(p, `ch${n}`, [[`a${n}`, `k${n}`]], `c${n}`, `e${n}`);
    }
  },
});

const optoAc = part({
  id: 'optocoupler-ac',
  aliases: ['h11aa1', 'pc814'],
  tr: 'AC girişli optokuplör (ters paralel iki LED)',
  en: 'AC-input optocoupler (antiparallel LEDs)',
  category: 'semiconductor',
  pins: 'a1=led_a_k|l1:a a2=led_k_a|l2:a emitter=e:a collector=c:a base=b:a?',
  params: transistorOutputParameters.map((spec) => (spec.name === 'ctr' ? { ...spec, default: 20 } : spec)),
  limits: OUTPUT_LIMITS,
  check: 'İki kutupta da I_C = CTR·|I_F|',
  tests: TESTS,
  build(p) {
    phototransistorOutput(p, 'ch', [['a1', 'a2'], ['a2', 'a1']], 'collector', 'emitter', 'base');
  },
  describe: (ctx) => ({ quantities: { ledCurrent: ctx.pinCurrents.a1 ?? 0, collectorCurrent: ctx.pinCurrents.collector ?? 0 } }),
});

/* ------------------------------------------------------------------ */
/* Lojik çıkışlı optokuplör (6N137, HCPL-2630, H11L1)                    */
/* ------------------------------------------------------------------ */

const gateParameters = [
  ...inputParameters(1.4, 0.01),
  numberParam('thresholdCurrent', 'A', 'Çıkışı iletime geçiren LED akımı.', { default: 3e-3, min: 0, exclusiveMin: true }),
  numberParam('releaseRatio', '', 'Çıkışı bırakan akımın eşik akımına oranı (histerezis).', { default: 0.9, min: 0.01, max: 1 }),
  numberParam('minSupply', 'V', 'Çalışma için en düşük besleme gerilimi.', { default: 4.3, min: 0 }),
  numberParam('supplyCurrent', 'A', 'Besleme akımı (kılıf başına).', { default: 7e-3, min: 0 }),
  numberParam('onResistance', 'Ω', 'Açık kollektör çıkışın iletim direnci.', { default: 25, min: 0, exclusiveMin: true }),
  numberParam('propagationDelay', 's', 'LED akımından çıkışa gecikme.', { default: 50e-9, min: 0 }),
];

const GATE_LIMITS = [
  'Çıkış açık kollektördür: besleme gerilimine bir çekme direnci gerekir. LED akımı eşiği aşınca çıkış toprağa çekilir (6N137 gibi evirici).',
  'Eşik akımı sabittir; çıkış geçişi doğrusal bir rampadır ve yükselme/düşme sürelerindeki asimetri modellenmez.',
  ISOLATION,
];

function opticalGate(p: PartBuilder, id: string, a: string, k: string, out: string, enable: string | null): void {
  const drop = dropOf(p);
  const on = p.num('thresholdCurrent');
  const off = on * p.num('releaseRatio');
  const minimum = p.num('minSupply');
  const ohms = p.num('onResistance');
  const delay = p.num('propagationDelay');
  p.f(id, 'opto-gate', [a, k, 'gnd', out, 'vcc', ...(enable === null ? [] : [enable])], (A, K, G, O, V, E) => {
    const [ka, kk, g, o, v] = [A as number, K as number, G as number, O as number, V as number];
    const enabled = (volts: Float64Array): number => (E === undefined ? 1 : volt(volts, E, g) - 1.5);
    const toggle = new Toggle({
      rise: (volts) => Math.min((ledCurrent(volts, ka, kk, drop) - on) / on, enabled(volts), volt(volts, v, g) - minimum),
      fall: (volts) => Math.max((off - ledCurrent(volts, ka, kk, drop)) / on, -0.1 - enabled(volts), minimum - 0.2 - volt(volts, v, g)),
      seconds: Math.max(delay / 2, 5e-9),
      delayOn: delay / 2,
      delayOff: delay / 2,
    });
    return {
      ...toggling([toggle]),
      currents(f) {
        led(f, ka, kk, drop);
        f.switch(o, g, f.level(toggle.ramp), ohms, 50e6);
        // İzin girişi içeride yukarı çekilidir.
        if (E !== undefined) f.resistor(v, E, 10e3);
      },
      state: () => ({ [enable === null && id !== 'gate' ? `${id}.output` : 'output']: toggle.on ? 'low' : 'released' }),
    };
  }, { dcPairs: enable === null ? [[0, 1], [3, 2]] : [[0, 1], [3, 2], [5, 4]] });
}

const optoGate = part({
  id: 'opto-gate',
  aliases: ['6n137', 'h11l1', 'hcpl-2601'],
  tr: 'Lojik çıkışlı optokuplör (açık kollektör)',
  en: 'Logic-gate optocoupler (open collector)',
  category: 'semiconductor',
  pins: 'a=anode:a k=cathode:a gnd:g out=vo:a en=ve:a? vcc:p',
  params: gateParameters,
  limits: GATE_LIMITS,
  check: 'LED eşik akımı, izin girişi, V_OL ve yayılma gecikmesi',
  tests: TESTS,
  build(p) {
    p.quiescent('vcc', 'gnd', 5, p.num('supplyCurrent'));
    opticalGate(p, 'gate', 'a', 'k', 'out', 'en');
  },
});

const optoGateDual = part({
  id: 'opto-gate-dual',
  aliases: ['hcpl-2630', 'hcpl-2631'],
  tr: 'İkili lojik çıkışlı optokuplör',
  en: 'Dual logic-gate optocoupler',
  category: 'semiconductor',
  pins: 'a1=anode1:a k1=cathode1:a k2=cathode2:a a2=anode2:a gnd:g out2=vo2:a out1=vo1:a vcc:p',
  params: gateParameters,
  limits: GATE_LIMITS,
  check: 'Kanal başına LED eşik akımı ve kanalların bağımsızlığı',
  tests: TESTS,
  build(p) {
    p.quiescent('vcc', 'gnd', 5, p.num('supplyCurrent'));
    opticalGate(p, 'ch1', 'a1', 'k1', 'out1', null);
    opticalGate(p, 'ch2', 'a2', 'k2', 'out2', null);
  },
});

/* ------------------------------------------------------------------ */
/* Yalıtımlı kapı sürücüsü (TLP250, HCPL-3120)                           */
/* ------------------------------------------------------------------ */

const gateDriverOpto = part({
  id: 'gate-driver-opto',
  aliases: ['tlp250', 'hcpl-3120', 'a3120'],
  tr: 'Yalıtımlı kapı sürücüsü (MOSFET/IGBT)',
  en: 'Isolated gate driver (MOSFET/IGBT)',
  category: 'power',
  pins: 'a=anode:a k=cathode:a gnd=vee:g out=vo_6|vo:a out2=vo_7:a? vcc:p',
  params: [
    ...inputParameters(1.6, 0.01),
    numberParam('thresholdCurrent', 'A', 'Çıkışı yükselten LED akımı.', { default: 2.3e-3, min: 0, exclusiveMin: true }),
    numberParam('undervoltageOn', 'V', 'Düşük gerilim kilidinin açıldığı besleme gerilimi.', { default: 12.3, min: 0 }),
    numberParam('undervoltageOff', 'V', 'Düşük gerilim kilidinin devreye girdiği besleme gerilimi.', { default: 10.7, min: 0 }),
    numberParam('peakCurrent', 'A', 'Çıkışın tepe akımı.', { default: 2, min: 0, exclusiveMin: true }),
    numberParam('outputDrop', 'V', 'Yüksek seviyede beslemeden gerilim düşümü.', { default: 2, min: 0 }),
    numberParam('outputResistance', 'Ω', 'Çıkış direnci.', { default: 1.2, min: 0, exclusiveMin: true }),
    numberParam('supplyCurrent', 'A', 'Besleme akımı.', { default: 5e-3, min: 0 }),
    numberParam('propagationDelay', 's', 'LED akımından çıkışa gecikme.', { default: 0.3e-6, min: 0 }),
  ],
  limits: [
    'Çıkış, iç dirençli ve akım sınırlı iki yönlü bir sürücüdür; yüksek seviye beslemeden sabit bir düşümle ayrılır. Tepe akımı süreyle azalmaz.',
    'LED eşiği ve gecikme sabittir; ısınma modellenmez.',
    ISOLATION,
  ],
  check: 'LED ile çıkış seviyesi, düşük gerilim kilidi ve gecikme',
  tests: TESTS,
  joined: () => [['out', 'out2']],
  build(p) {
    const drop = dropOf(p);
    const on = p.num('thresholdCurrent');
    const [enableAt, disableAt] = [p.num('undervoltageOn'), p.num('undervoltageOff')];
    const [peak, headroom, ohms, idle, delay] = [p.num('peakCurrent'), p.num('outputDrop'), p.num('outputResistance'), p.num('supplyCurrent'), p.num('propagationDelay')];
    p.f('drv', 'gate-driver', ['a', 'k', 'gnd', 'out', 'vcc'], (A, K, G, O, V) => {
      const [ka, kk, g, o, v] = [A as number, K as number, G as number, O as number, V as number];
      const high = new Toggle({
        rise: (volts) => Math.min((ledCurrent(volts, ka, kk, drop) - on) / on, volt(volts, v, g) - enableAt),
        fall: (volts) => Math.max((0.8 * on - ledCurrent(volts, ka, kk, drop)) / on, Math.min(disableAt, enableAt - 0.1) - volt(volts, v, g)),
        seconds: 20e-9,
        delayOn: delay,
        delayOff: delay,
      });
      return {
        ...toggling([high]),
        currents(f) {
          led(f, ka, kk, drop);
          f.load(v, g, idle);
          const supply = f.v(v, g);
          // Beslemesiz çıkış akım veremez: sürücü gücü besleme gerilimiyle artar.
          const strength = Math.tanh(softplus(supply, 0.2) / 3);
          f.drive(o, g, v, f.level(high.ramp) * softplus(supply - headroom, 0.1), ohms / Math.max(strength, 1e-3), peak);
        },
        state: () => ({ output: high.on ? 'high' : 'low' }),
      };
    }, { dcPairs: [[0, 1], [3, 2], [4, 2]] });
  },
});

/* ------------------------------------------------------------------ */
/* Opto-triyak ve katı hal rölesi                                        */
/* ------------------------------------------------------------------ */

interface AcSwitch {
  /** Uçlar: [LED anot, LED katot, ana uç 1, ana uç 2]. */
  terminals: readonly [string, string, string, string];
  triggerCurrent: number;
  /** Sıfır geçişli tiplerde iletime geçebileceği en büyük |V|; diğerlerinde sonsuz. */
  inhibitVoltage: number;
  holdingCurrent: number;
  onVoltage: number;
  onResistance: number;
  leakage: number;
  /** Girişten akan akım (A) ve onun tetikleme değeri `triggerCurrent` ile karşılaştırılan büyüklüğü. */
  input(f: Flow, a: number, k: number): void;
  drive(volts: Float64Array, a: number, k: number): number;
}

/**
 * Işıkla tetiklenen çift yönlü anahtar. LED yandığı sürece akım sıfırdan geçerken yeniden sönüp
 * tetiklenmez (iletim kesintisizdir); LED söndükten sonra akım tutma akımının altına inince açılır.
 */
function acSwitch(p: PartBuilder, id: string, options: AcSwitch): void {
  const { triggerCurrent, inhibitVoltage, holdingCurrent, onVoltage, onResistance, leakage } = options;
  const conduction = (volts: number): number => (softplus(volts - onVoltage, 0.05) - softplus(-volts - onVoltage, 0.05)) / onResistance;
  p.f(id, 'ac-switch', [...options.terminals], (A, K, M, N) => {
    const [a, k, m, n] = [A as number, K as number, M as number, N as number];
    const conducting = new Toggle({
      rise(volts) {
        const lit = (options.drive(volts, a, k) - triggerCurrent) / triggerCurrent;
        return inhibitVoltage === Number.POSITIVE_INFINITY ? lit : Math.min(lit, (inhibitVoltage - Math.abs(volt(volts, m, n))) / inhibitVoltage);
      },
      fall(volts) {
        const dark = (0.7 * triggerCurrent - options.drive(volts, a, k)) / triggerCurrent;
        return Math.min(dark, (holdingCurrent - Math.abs(conduction(volt(volts, m, n)))) / holdingCurrent);
      },
      seconds: 1e-6,
    });
    return {
      ...toggling([conducting]),
      currents(f) {
        options.input(f, a, k);
        const across = f.v(m, n);
        f.flow(m, n, f.level(conducting.ramp) * conduction(across) + leakage * Math.tanh(across / 10));
      },
      state: () => ({ conducting: conducting.on }),
      visual: () => ({ switchClosed: conducting.on }),
    };
  }, { dcPairs: [[0, 1], [2, 3]] });
}

const AC_LIMITS = [
  'Ana uçlar arası, eşik gerilimi ve seri direnci olan çift yönlü anahtardır. LED sönünce akım tutma akımının altına inene kadar iletim sürer.',
  'dv/dt ile kendiliğinden tetiklenme, kırılma gerilimi ve ısınma modellenmez.',
  ISOLATION,
];

const optoTriac = part({
  id: 'opto-triac',
  aliases: ['moc3021', 'moc3041', 'moc3061', 'moc3063'],
  tr: 'Triyak çıkışlı optokuplör',
  en: 'Triac-output optocoupler',
  category: 'semiconductor',
  pins: 'a=anode:a k=cathode:a mt2=mt_6|6:a mt1=mt_4|4:a',
  params: [
    ...inputParameters(1.25, 0.01),
    numberParam('triggerCurrent', 'A', 'Tetikleme için gereken LED akımı (I_FT).', { default: 15e-3, min: 0, exclusiveMin: true }),
    numberParam('inhibitVoltage', 'V', 'Sıfır geçişli tiplerde iletime geçebildiği en yüksek ana uç gerilimi; 0 = rastgele fazlı tip.', { default: 0, min: 0 }),
    numberParam('holdingCurrent', 'A', 'Tutma akımı.', { default: 0.4e-3, min: 0, exclusiveMin: true }),
    numberParam('onVoltage', 'V', 'İletim eşik gerilimi.', { default: 1.4, min: 0 }),
    numberParam('onResistance', 'Ω', 'İletim seri direnci.', { default: 6, min: 0, exclusiveMin: true }),
  ],
  limits: AC_LIMITS,
  check: 'Tetikleme akımı, sıfır geçiş koşulu ve akım sıfırında sönme',
  tests: TESTS,
  build(p) {
    const drop = dropOf(p);
    const inhibit = p.num('inhibitVoltage');
    acSwitch(p, 'triac', {
      terminals: ['a', 'k', 'mt2', 'mt1'],
      triggerCurrent: p.num('triggerCurrent'),
      inhibitVoltage: inhibit > 0 ? inhibit : Number.POSITIVE_INFINITY,
      holdingCurrent: p.num('holdingCurrent'),
      onVoltage: p.num('onVoltage'),
      onResistance: p.num('onResistance'),
      leakage: 1e-7,
      input: (f, a, k) => void led(f, a, k, drop),
      drive: (volts, a, k) => ledCurrent(volts, a, k, drop),
    });
  },
});

const solidStateRelay = part({
  id: 'solid-state-relay',
  aliases: ['ssr', 'ssr-25da', 'ssr-40da'],
  tr: 'Katı hal rölesi (DC giriş, AC çıkış)',
  en: 'Solid-state relay (DC input, AC output)',
  category: 'power',
  pins: 'inp=p:a inn=n:a ac1:a ac2:a',
  params: [
    numberParam('turnOnVoltage', 'V', 'Çıkışı kapatan (iletime geçiren) giriş gerilimi.', { default: 3, min: 0.5 }),
    numberParam('inputCurrent', 'A', 'Girişin en yüksek akımı (iç akım sınırı).', { default: 10e-3, min: 0, exclusiveMin: true }),
    numberParam('inhibitVoltage', 'V', 'Sıfır geçişte iletime geçebildiği en yüksek çıkış gerilimi; 0 = rastgele fazlı tip.', { default: 20, min: 0 }),
    numberParam('holdingCurrent', 'A', 'Tutma akımı.', { default: 0.05, min: 0, exclusiveMin: true }),
    numberParam('onVoltage', 'V', 'İletim eşik gerilimi.', { default: 1, min: 0 }),
    numberParam('onResistance', 'Ω', 'İletim seri direnci.', { default: 0.02, min: 0, exclusiveMin: true }),
    numberParam('snubberResistance', 'Ω', 'Çıkışa paralel söndürme direnci.', { default: 100, min: 0, exclusiveMin: true }),
    numberParam('snubberCapacitance', 'F', 'Çıkışa paralel söndürme kapasitesi (0: yok).', { default: 22e-9, min: 0 }),
  ],
  limits: [...AC_LIMITS, 'Giriş, akım sınırlı bir LED devresidir. DC yükte röle bir kez iletime geçtikten sonra akım kesilmeden açılmaz (gerçek triyaklı röle gibi).'],
  check: 'Giriş eşiği, sıfır geçişte açılma ve yük akımı',
  tests: TESTS,
  build(p) {
    const turnOn = p.num('turnOnVoltage');
    const limit = p.num('inputCurrent');
    const inhibit = p.num('inhibitVoltage');
    // Giriş akımı eşik geriliminde sınırın yarısına ulaşır; LED eşiği yaklaşık 1,2 V.
    const threshold = Math.min(1.2, 0.5 * turnOn);
    const ohms = (turnOn - threshold) / (limit * Math.atanh(0.5));
    const amps = (volts: number): number => limit * Math.tanh(softplus(volts - threshold, 0.05) / (ohms * limit));
    acSwitch(p, 'out', {
      terminals: ['inp', 'inn', 'ac1', 'ac2'],
      triggerCurrent: limit / 2,
      inhibitVoltage: inhibit > 0 ? inhibit : Number.POSITIVE_INFINITY,
      holdingCurrent: p.num('holdingCurrent'),
      onVoltage: p.num('onVoltage'),
      onResistance: p.num('onResistance'),
      leakage: 1e-6,
      input: (f, a, k) => f.flow(a, k, amps(f.v(a, k)) + 1e-9 * f.v(a, k)),
      drive: (volts, a, k) => amps(volt(volts, a, k)),
    });
    if (p.num('snubberCapacitance') > 0) {
      p.r('rs', 'ac1', '#snub', p.num('snubberResistance'));
      p.c('cs', '#snub', 'ac2', p.num('snubberCapacitance'));
    }
  },
  describe: (ctx) => ({ quantities: { inputCurrent: ctx.pinCurrents.inp ?? 0, loadCurrent: ctx.pinCurrents.ac1 ?? 0 } }),
});

/* ------------------------------------------------------------------ */
/* Fototransistör                                                        */
/* ------------------------------------------------------------------ */

const phototransistor = part({
  id: 'phototransistor',
  aliases: ['pt334', 'bpw85', 'tept5600'],
  tr: 'Fototransistör',
  en: 'Phototransistor',
  category: 'sensor',
  pins: 'collector=c:a emitter=e:a',
  params: [
    numberParam('sensitivity', 'A/lx', 'Lüks başına kollektör akımı.', { default: 2.5e-6, min: 0 }),
    numberParam('darkCurrent', 'A', 'Karanlık akımı.', { default: 1e-8, min: 0 }),
    numberParam('saturationVoltage', 'V', 'Doyma bölgesinin genişliği.', { default: 0.15, min: 0.01 }),
  ],
  limits: [
    'Kollektör akımı aydınlıkla doğrusaldır ve V_CE küçükken doyar: I_C = (S·E + I_karanlık)·tanh(V_CE/V_sat). Spektral duyarlılık, açı ve tepki süresi modellenmez.',
    'Aydınlık şiddeti (lüks) çevresel giriştir. Ters gerilimde akım yok sayılır.',
  ],
  check: 'Etkin bölgede I_C = S·E ve yük direnciyle doyma',
  tests: TESTS,
  environment: ['illuminanceLux'],
  build(p) {
    const knee = p.num('saturationVoltage');
    p.f('q', 'phototransistor', ['collector', 'emitter'], (C, E) => ({
      currents(f) {
        const light = Math.max(0, p.num('illuminanceLux')) * p.num('sensitivity') + p.num('darkCurrent');
        f.flow(C as number, E as number, light * Math.tanh(softplus(f.v(C as number, E as number), knee / 4) / knee));
      },
    }), { dcPairs: [[0, 1]] });
  },
  describe: (ctx) => ({ quantities: { collectorCurrent: ctx.pinCurrents.collector ?? 0 } }),
});

export const OPTO_MODELS: ComponentSimulationModel[] = [
  optoBase,
  optoBaseDual,
  optoMulti,
  optoAc,
  optoGate,
  optoGateDual,
  gateDriverOpto,
  optoTriac,
  solidStateRelay,
  phototransistor,
];
