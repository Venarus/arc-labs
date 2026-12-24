/**
 * Aile modelleri: bir parça ailesinin tamamına hizmet eden, parametreleri parçanın
 * değerlerinden (çıkış gerilimi, anma akımı, kazanç ...) verilen modeller.
 *
 * Doğrusal gerilim düzenleyiciler (sabit ve ayarlı), sigortalar (eriyen ve kendini
 * onaran), Darlington transistörler, IGBT, çift yönlü kırpıcılar (TVS, varistör),
 * kuvars kristali ve hoparlör.
 *
 * Buradaki her model, var olan doğrulanmış elemanlardan (direnç, diyot, BJT, MOSFET,
 * ray sınırlı kaynak) kurulur; belirli bir üreticinin modeli olduğu iddia edilmez.
 */

import type { ParameterMap } from '../../shared/types.ts';
import type { AcceptContext, ElementProbe, SetupContext } from '../../solver/circuit.ts';
import { VoltageObserver } from '../elements/behavioral.ts';
import { Bjt } from '../elements/bjt.ts';
import { Diode } from '../elements/diode.ts';
import { RailLimitedSource } from '../elements/electromech.ts';
import { Mosfet } from '../elements/mosfet.ts';
import { Capacitor, Inductor, Resistor, StateResistor } from '../elements/passive.ts';
import type { AnalogBuildContext, ComponentSimulationModel } from '../types.ts';
import { RATING_PARAMETERS, booleanParam, enumParam, numberParam, pin, stateBoolean, stateString, validated } from './helpers.ts';
import { ledJunction } from './semiconductors.ts';

const FAMILY_TESTS = 'tests/models/families.test.ts';

/* ------------------------------------------------------------------ */
/* Doğrusal gerilim düzenleyiciler                                      */
/* ------------------------------------------------------------------ */

const REGULATOR_LIMITATIONS = [
  'Davranışsal model: V_çıkış = min(V_ayar, V_giriş − düşüm gerilimi), küçük bir çıkış direnciyle. Çıkış akımı giriş ' +
    'bacağından çekilir; durgun akım toprak (ya da ayar) bacağından akar.',
  'Modellenmeyenler: akım sınırı ve ısıl koruma (yalnızca verilen akım sınırı aşıldığında uyarı üretilir), hat ve yük ' +
    'düzenlemesinin frekansa bağımlılığı, gürültü, başlangıç davranışı, kararlılık için gereken kondansatörler.',
];

/** Sabit çıkışlı doğrusal düzenleyici (78xx, LDO): giriş, çıkış, toprak. */
export const linearRegulatorModel: ComponentSimulationModel = {
  modelId: 'linear-regulator',
  aliases: ['voltage-regulator', 'voltage-regulator-7805', 'lm7805', '7805', 'l7805', 'ldo', 'ams1117', 'ams1117-3.3'],
  displayName: { tr: 'Doğrusal gerilim düzenleyici (sabit çıkışlı)', en: 'Linear voltage regulator (fixed output)' },
  category: 'analog-ic',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'behavioral',
  pins: [pin('in', ['vin', 'input', 'vi', '1'], 'power'), pin('gnd', ['ground', 'vss', 'com', '2'], 'ground'), pin('out', ['vout', 'output', 'vo', '3'], 'power')],
  parameters: [
    numberParam('outputVoltage', 'V', 'Düzenlenen çıkış gerilimi.', { default: 5, min: 0, exclusiveMin: true }),
    numberParam('dropoutVoltage', 'V', 'Düzenleme için gereken en küçük giriş–çıkış farkı.', { default: 2, min: 0 }),
    numberParam('outputResistance', 'Ω', 'Çıkış direnci (yük düzenlemesi).', { default: 0.02, min: 0, exclusiveMin: true }),
    numberParam('quiescentCurrent', 'A', 'Toprak bacağından akan durgun akım.', { default: 0.005, min: 0 }),
    ...RATING_PARAMETERS,
  ],
  limitations: REGULATOR_LIMITATIONS,
  validation: validated('Düzenleme bölgesi, düşüm bölgesi (V_giriş − düşüm) ve giriş akımı = yük akımı + durgun akım analitik çözümleri', FAMILY_TESTS),
  buildAnalog(ctx: AnalogBuildContext): void {
    const p = ctx.params;
    ctx.add(
      new RailLimitedSource(ctx.elementId(), ctx.componentId, [ctx.node('out'), ctx.node('in'), ctx.node('gnd')], ['out', 'in', 'gnd'], {
        target: p.num('outputVoltage'),
        outputResistance: p.num('outputResistance'),
        headroom: p.num('dropoutVoltage'),
        quiescentCurrent: p.num('quiescentCurrent'),
        minSupply: 0,
      }),
    );
  },
  describeState(ctx) {
    const input = (ctx.pinVoltages.in ?? 0) - (ctx.pinVoltages.gnd ?? 0);
    const output = (ctx.pinVoltages.out ?? 0) - (ctx.pinVoltages.gnd ?? 0);
    const regulating = ctx.quantities.limited !== 1;
    return {
      quantities: { inputVoltage: input, outputVoltage: output, outputCurrent: -(ctx.pinCurrents.out ?? 0), dissipation: ctx.power },
      state: { mode: regulating ? 'regulating' : 'dropout' },
    };
  },
};

/** Ayarlı doğrusal düzenleyici (LM317 türü): çıkış ile ayar bacağı arasında sabit referans. */
export const adjustableRegulatorModel: ComponentSimulationModel = {
  modelId: 'adjustable-regulator',
  aliases: ['lm317', 'lm317t', 'lm1117-adj'],
  displayName: { tr: 'Doğrusal gerilim düzenleyici (ayarlı)', en: 'Linear voltage regulator (adjustable)' },
  category: 'analog-ic',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'behavioral',
  pins: [pin('adj', ['adjust', 'gnd/adj', '1']), pin('out', ['vout', 'output', '2'], 'power'), pin('in', ['vin', 'input', '3'], 'power')],
  parameters: [
    numberParam('referenceVoltage', 'V', 'Çıkış ile ayar bacağı arasındaki referans gerilimi.', { default: 1.25, min: 0, exclusiveMin: true }),
    numberParam('dropoutVoltage', 'V', 'Düzenleme için gereken en küçük giriş–çıkış farkı.', { default: 2, min: 0 }),
    numberParam('outputResistance', 'Ω', 'Çıkış direnci (yük düzenlemesi).', { default: 0.02, min: 0, exclusiveMin: true }),
    numberParam('adjustCurrent', 'A', 'Ayar bacağından akan akım.', { default: 50e-6, min: 0 }),
    ...RATING_PARAMETERS,
  ],
  limitations: [
    ...REGULATOR_LIMITATIONS,
    'Çıkış gerilimi dış bölücüyle belirlenir: V_çıkış = V_ref·(1 + R2/R1) + I_ayar·R2. En küçük yük akımı koşulu modellenmez.',
  ],
  validation: validated('Bölücüyle ayarlanan çıkış gerilimi V_ref·(1 + R2/R1) + I_ayar·R2 ve düşüm bölgesi analitik çözümleri', FAMILY_TESTS),
  buildAnalog(ctx: AnalogBuildContext): void {
    const p = ctx.params;
    // Ray sınırlı kaynak, ayar bacağına göre referans gerilimini üretir: V_çıkış = V_ayar + min(V_ref, V_giriş − V_ayar − düşüm).
    ctx.add(
      new RailLimitedSource(ctx.elementId(), ctx.componentId, [ctx.node('out'), ctx.node('in'), ctx.node('adj')], ['out', 'in', 'adj'], {
        target: p.num('referenceVoltage'),
        outputResistance: p.num('outputResistance'),
        headroom: p.num('dropoutVoltage'),
        quiescentCurrent: p.num('adjustCurrent'),
        minSupply: 0,
      }),
    );
  },
  describeState(ctx) {
    const regulating = ctx.quantities.limited !== 1;
    return {
      quantities: { outputCurrent: -(ctx.pinCurrents.out ?? 0), referenceVoltage: (ctx.pinVoltages.out ?? 0) - (ctx.pinVoltages.adj ?? 0), dissipation: ctx.power },
      state: { mode: regulating ? 'regulating' : 'dropout' },
    };
  },
};

/* ------------------------------------------------------------------ */
/* Negatif doğrusal düzenleyiciler (79xx, LM337)                       */
/* ------------------------------------------------------------------ */

const NEGATIVE_REGULATOR_LIMITATIONS = [
  'Davranışsal model, pozitif düzenleyici modelinin aynası: V_çıkış = V_toprak − min(|V_ayar|, V_toprak − V_giriş − düşüm), ' +
    'küçük bir çıkış direnciyle. Yük akımı negatif giriş bacağına akar; durgun akım toprak (ya da ayar) bacağından girer.',
  'Modellenmeyenler: akım sınırı, kısa devre ve ısıl koruma (yalnızca verilen akım sınırı aşıldığında uyarı üretilir), ' +
    'hat düzenlemesi ve frekansa bağımlılığı, gürültü, başlangıç davranışı, kararlılık için gereken giriş/çıkış kondansatörleri.',
  'Çıkış direnci veri sayfasının yük düzenlemesi ÜST SINIRINDAN türetilmiştir (tipik değer verilmez): gerçek parça genellikle ' +
    'daha iyi düzenler.',
];

/**
 * Sabit çıkışlı negatif doğrusal düzenleyici (L79xx, L79Lxx): toprak, giriş, çıkış.
 *
 * Varsayılanlar STMicroelectronics L79 veri sayfasının (DS0428 Rev 24) L7905C tablosundandır:
 * düşüm gerilimi 1,4 V (tipik, I_O = 1 A), durgun akım 3 mA (T_J = 25 °C), yük düzenlemesi en çok
 * 100 mV (I_O = 5 mA … 1,5 A) → çıkış direnci ≤ 0,1 V / 1,495 A ≈ 0,067 Ω. Aynı belgede −8 … −15 V
 * türlerinin düşüm gerilimi 1,1 V'tur. 100 mA'lik L79L serisi (DocID2511 Rev 19) için aile bağlaması
 * kendi değerlerini verir.
 */
export const negativeLinearRegulatorModel: ComponentSimulationModel = {
  modelId: 'negative-linear-regulator',
  aliases: ['l79xx', 'l7905', 'lm7905', 'mc7905', '7905', 'l79l05', '79l05'],
  displayName: { tr: 'Negatif doğrusal gerilim düzenleyici (sabit çıkışlı)', en: 'Negative linear voltage regulator (fixed output)' },
  category: 'analog-ic',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'behavioral',
  pins: [pin('gnd', ['ground', 'common', 'com', '1'], 'ground'), pin('in', ['vin', 'input', 'vi', '2'], 'power'), pin('out', ['vout', 'output', 'vo', '3'], 'power')],
  parameters: [
    numberParam('outputVoltage', 'V', 'Düzenlenen çıkış gerilimi (toprağa göre, negatif).', { default: -5, max: 0 }),
    numberParam('dropoutVoltage', 'V', 'Düzenleme için gereken en küçük |giriş − çıkış| farkı. ST L7905C: 1,4 V tipik (I_O = 1 A).', { default: 1.4, min: 0 }),
    numberParam('outputResistance', 'Ω', 'Çıkış direnci (yük düzenlemesi). ST L7905C yük düzenlemesi üst sınırından: 0,067 Ω.', { default: 0.067, min: 0, exclusiveMin: true }),
    numberParam('quiescentCurrent', 'A', 'Toprak bacağından giren durgun akım. ST L79: 3 mA (T_J = 25 °C).', { default: 0.003, min: 0 }),
    ...RATING_PARAMETERS,
  ],
  limitations: NEGATIVE_REGULATOR_LIMITATIONS,
  validation: validated(
    'Düzenleme bölgesi (−|V_ayar| bölücüsü), düşüm bölgesi (V_giriş + düşüm), giriş akımı = yük akımı + durgun akım ve pozitif modelle ayna simetrisi analitik çözümleri',
    'tests/models/negative-regulators.test.ts',
  ),
  buildAnalog(ctx: AnalogBuildContext): void {
    const p = ctx.params;
    ctx.add(
      new RailLimitedSource(ctx.elementId(), ctx.componentId, [ctx.node('out'), ctx.node('in'), ctx.node('gnd')], ['out', 'in', 'gnd'], {
        target: Math.abs(p.num('outputVoltage')),
        outputResistance: p.num('outputResistance'),
        headroom: p.num('dropoutVoltage'),
        quiescentCurrent: p.num('quiescentCurrent'),
        minSupply: 0,
        polarity: -1,
      }),
    );
  },
  describeState(ctx) {
    const input = (ctx.pinVoltages.in ?? 0) - (ctx.pinVoltages.gnd ?? 0);
    const output = (ctx.pinVoltages.out ?? 0) - (ctx.pinVoltages.gnd ?? 0);
    const regulating = ctx.quantities.limited !== 1;
    // Yük akımı topraktan yükün içinden çıkış bacağına (parçanın içine) akar.
    return {
      quantities: { inputVoltage: input, outputVoltage: output, outputCurrent: ctx.pinCurrents.out ?? 0, dissipation: ctx.power },
      state: { mode: regulating ? 'regulating' : 'dropout' },
    };
  },
};

/**
 * Ayarlı negatif doğrusal düzenleyici (LM337): çıkış, ayar bacağının referans gerilimi kadar ALTINDA.
 *
 * Varsayılanlar Texas Instruments LM337 veri sayfasındandır (SLVS047L): V(OUTPUT − ADJUSTMENT) = −1,25 V
 * (tipik), ADJUSTMENT akımı 65 µA (tipik), önerilen en küçük |V_I − V_O| = 2,5 V (önerilen çalışma
 * koşulları; modelin düşüm gerilimi olarak kullanılır), çıkış düzenlemesi en çok 50 mV (|V_O| ≤ 5 V,
 * I_O = 10 mA … 1,5 A, 25 °C) → çıkış direnci ≤ 0,034 Ω.
 */
export const negativeAdjustableRegulatorModel: ComponentSimulationModel = {
  modelId: 'negative-adjustable-regulator',
  aliases: ['lm337', 'lm337t', 'lm237', 'lm337-adj'],
  displayName: { tr: 'Negatif doğrusal gerilim düzenleyici (ayarlı)', en: 'Negative linear voltage regulator (adjustable)' },
  category: 'analog-ic',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'behavioral',
  pins: [pin('adj', ['adjust', 'adjustment', '1']), pin('in', ['vin', 'input', '2'], 'power'), pin('out', ['vout', 'output', '3'], 'power')],
  parameters: [
    numberParam('referenceVoltage', 'V', 'Ayar bacağı ile çıkış arasındaki referans gerilimi (büyüklük). TI LM337: 1,25 V tipik.', { default: 1.25, min: 0, exclusiveMin: true }),
    numberParam('dropoutVoltage', 'V', 'Düzenleme için gereken en küçük |giriş − çıkış| farkı. TI LM337 önerilen en küçük değer: 2,5 V.', { default: 2.5, min: 0 }),
    numberParam('outputResistance', 'Ω', 'Çıkış direnci. TI LM337 çıkış düzenlemesi üst sınırından: 0,034 Ω.', { default: 0.034, min: 0, exclusiveMin: true }),
    numberParam('adjustCurrent', 'A', 'Ayar bacağına giren akım. TI LM337: 65 µA tipik.', { default: 65e-6, min: 0 }),
    ...RATING_PARAMETERS,
  ],
  limitations: [
    ...NEGATIVE_REGULATOR_LIMITATIONS,
    'Çıkış gerilimi dış bölücüyle belirlenir: V_çıkış = −V_ref·(1 + R2/R1) − I_ayar·R2 (TI LM337 bağıntısı). Düzenleme için ' +
      'gereken en küçük yük akımı (tipik 2,5 mA) modellenmez.',
  ],
  validation: validated('Bölücüyle ayarlanan çıkış −V_ref·(1 + R2/R1) − I_ayar·R2 ve düşüm bölgesi analitik çözümleri', 'tests/models/negative-regulators.test.ts'),
  buildAnalog(ctx: AnalogBuildContext): void {
    const p = ctx.params;
    ctx.add(
      new RailLimitedSource(ctx.elementId(), ctx.componentId, [ctx.node('out'), ctx.node('in'), ctx.node('adj')], ['out', 'in', 'adj'], {
        target: p.num('referenceVoltage'),
        outputResistance: p.num('outputResistance'),
        headroom: p.num('dropoutVoltage'),
        quiescentCurrent: p.num('adjustCurrent'),
        minSupply: 0,
        polarity: -1,
      }),
    );
  },
  describeState(ctx) {
    const regulating = ctx.quantities.limited !== 1;
    return {
      quantities: { outputCurrent: ctx.pinCurrents.out ?? 0, referenceVoltage: (ctx.pinVoltages.out ?? 0) - (ctx.pinVoltages.adj ?? 0), dissipation: ctx.power },
      state: { mode: regulating ? 'regulating' : 'dropout' },
    };
  },
};

/* ------------------------------------------------------------------ */
/* Sigortalar                                                           */
/* ------------------------------------------------------------------ */

/**
 * Sigorta: anma akımını süresiz taşıyan, fazlasında ısınıp açan direnç.
 *
 * DC çalışma noktası sürekli durumdur: akım `blowFactor · I_anma` değerini aşıyorsa sigorta atmış
 * sayılır (IEC 60127 hızlı sigortaları 2,1·I_n akımda en geç 30 dakikada açar) ve devre yeniden
 * çözülür. Zaman analizinde I²t birikimi izlenir: ∫(i² − I_n²)dt erime değerine ulaşınca açar.
 * Kendini onaran (PTC) sigorta, akım tutma akımının altına inip soğuyunca yeniden iletir.
 */
export class Fuse extends Resistor {
  override readonly kind: string = 'fuse';
  blown = false;
  private heat = 0;
  private readonly cold: number;
  private readonly open: number;
  private readonly rated: number;
  private readonly blowCurrent: number;
  private readonly melting: number;
  private readonly resettable: boolean;

  constructor(
    id: string,
    componentId: string,
    nodeA: number,
    nodeB: number,
    options: { coldResistance: number; openResistance: number; ratedCurrent: number; blowCurrent: number; meltingI2t: number; resettable: boolean; blown: boolean },
    pins: (string | null)[] = [null, null],
  ) {
    super(id, componentId, nodeA, nodeB, options.blown ? options.openResistance : options.coldResistance, pins);
    this.cold = options.coldResistance;
    this.open = options.openResistance;
    this.rated = options.ratedCurrent;
    this.blowCurrent = options.blowCurrent;
    this.melting = options.meltingI2t;
    this.resettable = options.resettable;
    this.blown = options.blown;
  }

  private currentOf(x: Float64Array): number {
    return this.conductance * ((x[this.ia] as number) - (x[this.ib] as number));
  }

  private setBlown(blown: boolean): void {
    this.blown = blown;
    this.heat = blown ? this.melting : 0;
    this.setResistance(blown ? this.open : this.cold);
  }

  dcStateUpdate(x: Float64Array): boolean {
    if (this.blown) return false;
    if (Math.abs(this.currentOf(x)) <= this.blowCurrent) return false;
    this.setBlown(true);
    return true;
  }

  /** Isı birikimi ve atma / soğuyup kapanma: nokta kaydedildikten sonra (kayıttaki akım eski duruma aittir). */
  commit(ctx: AcceptContext): void {
    if (ctx.mode !== 'tran') return;
    const current = Math.abs(this.currentOf(ctx.x));
    if (this.blown) {
      // Kendini onaran sigorta: açıkken akan kaçak akım tutma akımının çok altındaysa soğur.
      if (!this.resettable) return;
      this.heat = Math.max(0, this.heat - this.rated * this.rated * ctx.dt);
      if (this.heat === 0) {
        this.setBlown(false);
        ctx.discontinuity = true;
      }
      return;
    }
    this.heat = Math.max(0, this.heat + (current * current - this.rated * this.rated) * ctx.dt);
    if (this.heat >= this.melting) {
      this.setBlown(true);
      ctx.discontinuity = true;
    }
  }

  override probe(x: Float64Array): ElementProbe {
    const result = super.probe(x);
    return { ...result, quantities: { ...result.quantities, blown: this.blown ? 1 : 0, heat: this.melting > 0 ? Math.min(1, this.heat / this.melting) : 0 } };
  }
}

function fuseModel(options: { modelId: string; aliases: string[]; name: { tr: string; en: string }; resettable: boolean; limitations: string[] }): ComponentSimulationModel {
  return {
    modelId: options.modelId,
    aliases: options.aliases,
    displayName: options.name,
    category: 'passive',
    domain: 'analog',
    capability: 'validated-simplified',
    fidelity: 'simplified-educational',
    pins: [pin('a', ['1', 'p1']), pin('b', ['2', 'p2'])],
    parameters: [
      numberParam('ratedCurrent', 'A', options.resettable ? 'Tutma akımı: süresiz taşınan en büyük akım.' : 'Anma akımı: süresiz taşınan en büyük akım.', { default: 1, min: 0, exclusiveMin: true }),
      numberParam('blowFactor', '', 'Sürekli durumda sigortayı açan akımın anma akımına oranı.', { default: options.resettable ? 2 : 2.1, min: 1, exclusiveMin: true }),
      numberParam('meltingI2t', 'A²s', 'Erime için gereken fazla ısı tümlevi ∫(i² − I_n²)dt. Verilmezse 0,5·I_n² alınır.', { min: 0, exclusiveMin: true }),
      numberParam('coldResistance', 'Ω', 'Sağlam sigortanın direnci. Verilmezse 0,1 V / I_n alınır.', { min: 0, exclusiveMin: true }),
      numberParam('openResistance', 'Ω', options.resettable ? 'Açmış (sıcak) durumdaki direnç.' : 'Atmış sigortanın direnci.', { default: options.resettable ? 1e4 : 1e9, min: 0, exclusiveMin: true }),
      booleanParam('blown', 'Sigorta başlangıçta atmış mı.', false),
      ...RATING_PARAMETERS,
    ],
    limitations: options.limitations,
    validation: validated('Anma akımının altında iletim (gerilim bölücü), sürekli aşırı akımda açma ve I²t erime süresinin analitik çözümü', FAMILY_TESTS),
    buildAnalog(ctx: AnalogBuildContext): void {
      const p = ctx.params;
      const rated = p.num('ratedCurrent');
      const state: ParameterMap = ctx.state;
      const blown = typeof state.blown === 'boolean' ? state.blown : p.bool('blown');
      ctx.add(
        new Fuse(
          ctx.elementId(),
          ctx.componentId,
          ctx.node('a'),
          ctx.node('b'),
          {
            coldResistance: p.has('coldResistance') ? p.num('coldResistance') : 0.1 / rated,
            openResistance: p.num('openResistance'),
            ratedCurrent: rated,
            blowCurrent: rated * p.num('blowFactor'),
            meltingI2t: p.has('meltingI2t') ? p.num('meltingI2t') : 0.5 * rated * rated,
            resettable: options.resettable,
            blown,
          },
          ['a', 'b'],
        ),
      );
    },
    describeState(ctx) {
      const blown = ctx.quantities.blown === 1;
      return { quantities: { current: Math.abs(ctx.pinCurrents.a ?? 0) }, state: { blown, condition: blown ? (options.resettable ? 'tripped' : 'blown') : 'intact' } };
    },
  };
}

export const fuseBlowModel = fuseModel({
  modelId: 'fuse',
  aliases: ['fuse-glass', 'fuse-fast', 'cartridge-fuse'],
  name: { tr: 'Sigorta (eriyen telli)', en: 'Fuse' },
  resettable: false,
  limitations: [
    'Basitleştirilmiş I²t modeli: sigorta anma akımını süresiz taşır; fazla ısı ∫(i² − I_n²)dt erime değerine ulaşınca açar. ' +
      'DC çalışma noktasında (sürekli durum) akım blowFactor·I_n değerini aşıyorsa atmış sayılır.',
    'Gerçek sigortanın zaman–akım eğrisi (yavaş/hızlı tip), ark gerilimi, sıcaklığa bağlı direnç ve kesme kapasitesi modellenmez. ' +
      'Atan sigorta bu çalıştırma boyunca atmış kalır.',
  ],
});

export const resettableFuseModel = fuseModel({
  modelId: 'fuse-resettable',
  aliases: ['polyfuse', 'ptc-fuse', 'pptc'],
  name: { tr: 'Kendini onaran sigorta (PPTC)', en: 'Resettable fuse (PPTC)' },
  resettable: true,
  limitations: [
    'Basitleştirilmiş model: tutma akımının altında düşük direnç; fazla ısı birikince yüksek dirence geçer, akım düşüp ' +
      'soğuyunca (zaman analizinde) yeniden iletir. DC çalışma noktasında açmış durum kalıcıdır.',
    'Gerçek PPTC elemanın sıcaklığa bağlı direnç eğrisi, açma süresinin ortam sıcaklığına bağımlılığı ve açtıktan sonraki ' +
      'direnç artışı modellenmez.',
  ],
});

/* ------------------------------------------------------------------ */
/* Darlington transistör ve IGBT                                         */
/* ------------------------------------------------------------------ */

function darlingtonModel(modelId: string, aliases: string[], name: { tr: string; en: string }, polarity: 1 | -1): ComponentSimulationModel {
  return {
    modelId,
    aliases,
    displayName: name,
    category: 'semiconductor',
    domain: 'analog',
    capability: 'validated-simplified',
    fidelity: 'physically-parameterized',
    pins: [pin('collector', ['c', '2']), pin('base', ['b', '1']), pin('emitter', ['e', '3'])],
    parameters: [
      numberParam('gain', '', 'Toplam DC akım kazancı (hFE); iki transistöre eşit paylaştırılır.', { default: 1000, min: 1, exclusiveMin: true }),
      numberParam('is', 'A', 'Transistörlerin doyma akımı.', { default: 1e-14, min: 0, exclusiveMin: true }),
      numberParam('baseEmitterResistance', 'Ω', 'Çıkış transistörünün taban–yayıcı direnci (yoksa 0).', { default: 0, min: 0 }),
      ...RATING_PARAMETERS,
    ],
    limitations: [
      'İki özdeş Gummel–Poon transistörün Darlington bağlantısı: toplam kazanç ≈ β₁·β₂ + β₁ + β₂, taban–yayıcı gerilimi iki ' +
        'eklem düşümü, doyma gerilimi bir eklem düşümünden büyük.',
      'Transistörler genel parametrelerle modellenir (üretici modeli değildir); anahtarlama süreleri, iç serbest geçiş ' +
        'diyodu ve ısıl sınırlar modellenmez.',
    ],
    validation: validated('Toplam akım kazancı β₁·β₂ + β₁ + β₂ ve iki eklem düşümlü taban–yayıcı geriliminin Shockley çözümü', FAMILY_TESTS),
    buildAnalog(ctx: AnalogBuildContext): void {
      const p = ctx.params;
      // β₁·β₂ + β₁ + β₂ = hFE  →  eşit paylaşımda β = √(hFE + 1) − 1
      const beta = Math.sqrt(p.num('gain') + 1) - 1;
      const transistor = { is: p.num('is'), bf: beta, br: 1, vaf: 100, cje: 2e-11, cjc: 1e-11, tf: 1e-9, tr: 1e-7 };
      const collector = ctx.node('collector');
      const emitter = ctx.node('emitter');
      const middle = ctx.internalNode('mid');
      ctx.add(new Bjt(ctx.elementId('q1'), ctx.componentId, collector, ctx.node('base'), middle, polarity, transistor, ['collector', 'base', null]));
      ctx.add(new Bjt(ctx.elementId('q2'), ctx.componentId, collector, middle, emitter, polarity, transistor, ['collector', null, 'emitter']));
      const shunt = p.num('baseEmitterResistance');
      if (shunt > 0) ctx.add(new Resistor(ctx.elementId('rbe'), ctx.componentId, middle, emitter, shunt, [null, 'emitter']));
    },
    describeState(ctx) {
      const vbe = polarity * ((ctx.pinVoltages.base ?? 0) - (ctx.pinVoltages.emitter ?? 0));
      const vce = polarity * ((ctx.pinVoltages.collector ?? 0) - (ctx.pinVoltages.emitter ?? 0));
      const ic = polarity * (ctx.pinCurrents.collector ?? 0);
      const region = ic < 1e-6 ? 'cutoff' : vce < vbe ? 'saturation' : 'active';
      return { quantities: { vbe, vce, collectorCurrent: ic }, state: { region } };
    },
  };
}

export const darlingtonNpnModel = darlingtonModel('darlington-npn', ['tip120', 'bd679', 'npn-darlington'], { tr: 'Darlington transistör (NPN)', en: 'Darlington transistor (NPN)' }, 1);
export const darlingtonPnpModel = darlingtonModel('darlington-pnp', ['tip125', 'bd680', 'pnp-darlington'], { tr: 'Darlington transistör (PNP)', en: 'Darlington transistor (PNP)' }, -1);

export const igbtModel: ComponentSimulationModel = {
  modelId: 'igbt',
  aliases: ['igbt-n'],
  displayName: { tr: 'IGBT (N kanal)', en: 'IGBT (N-channel)' },
  category: 'semiconductor',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'simplified-educational',
  pins: [pin('collector', ['c', '2']), pin('gate', ['g', '1']), pin('emitter', ['e', '3'])],
  parameters: [
    numberParam('thresholdVoltage', 'V', 'Kapı eşik gerilimi.', { default: 5, min: 0, exclusiveMin: true }),
    numberParam('saturationVoltage', 'V', 'Anma akımındaki toplayıcı–yayıcı doyma gerilimi.', { default: 2, min: 0, exclusiveMin: true }),
    numberParam('ratedCurrent', 'A', 'Doyma geriliminin verildiği toplayıcı akımı.', { default: 10, min: 0, exclusiveMin: true }),
    numberParam('gateDrive', 'V', 'Doyma geriliminin verildiği kapı–yayıcı gerilimi.', { default: 15, min: 0, exclusiveMin: true }),
    ...RATING_PARAMETERS,
  ],
  limitations: [
    'MOSFET kapılı bir kanal ile seri bir eklem düşümü: kapı yalıtılmıştır, iletimde V_CE = eklem düşümü + kanal düşümü. ' +
      'Anma noktasında (I_C, V_GE) doyma gerilimi verilen değere eşittir.',
    'Kuyruk akımı, anahtarlama kayıpları, kilitlenme (latch-up), ters iletim (gövde diyodu yoktur) ve ısıl davranış modellenmez.',
  ],
  validation: validated('Anma noktasında doyma gerilimi ve eşik altında kesim analitik çözümleri', FAMILY_TESTS),
  buildAnalog(ctx: AnalogBuildContext): void {
    const p = ctx.params;
    const rated = p.num('ratedCurrent');
    const vce = p.num('saturationVoltage');
    const vto = p.num('thresholdVoltage');
    const drive = p.num('gateDrive');
    if (!(drive > vto)) throw new RangeError(`'${ctx.componentId}': kapı sürme gerilimi eşik geriliminden büyük olmalı.`);
    // Doyma gerilimi iki parçadır: 0,7 V'luk eklem (en çok yarısı) ve kanalın omik düşümü.
    const junctionDrop = Math.min(0.7, vce / 2);
    const channelDrop = vce - junctionDrop;
    const { parameters } = ledJunction(junctionDrop, rated, 1.5, 0);
    const middle = ctx.internalNode('mid');
    ctx.add(new Diode(ctx.elementId('j'), ctx.componentId, ctx.node('collector'), middle, parameters, ['collector', null]));
    // Triyot bölgesi: I = β·((Vgs − Vto)·Vds − Vds²/2)  →  β = I / ((Vgs − Vto)·Vds − Vds²/2)
    const overdrive = drive - vto;
    const vds = Math.min(channelDrop, overdrive * 0.9);
    const beta = rated / (overdrive * vds - (vds * vds) / 2);
    ctx.add(new Mosfet(ctx.elementId('m'), ctx.componentId, middle, ctx.node('gate'), ctx.node('emitter'), 1, { vto, kp: beta, wOverL: 1, lambda: 0 }, [null, 'gate', 'emitter']));
  },
  describeState(ctx) {
    const vge = (ctx.pinVoltages.gate ?? 0) - (ctx.pinVoltages.emitter ?? 0);
    const vce = (ctx.pinVoltages.collector ?? 0) - (ctx.pinVoltages.emitter ?? 0);
    const ic = ctx.pinCurrents.collector ?? 0;
    return { quantities: { vge, vce, collectorCurrent: ic }, state: { region: ic < 1e-6 ? 'cutoff' : 'on' } };
  },
};

/* ------------------------------------------------------------------ */
/* Çift yönlü kırpıcı (TVS, varistör)                                   */
/* ------------------------------------------------------------------ */

export const bidirectionalClampModel: ComponentSimulationModel = {
  modelId: 'clamp-bidirectional',
  aliases: ['tvs-bidirectional', 'varistor', 'mov', 'diac'],
  displayName: { tr: 'Çift yönlü gerilim kırpıcı (TVS / varistör)', en: 'Bidirectional voltage clamp (TVS / varistor)' },
  category: 'semiconductor',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'simplified-educational',
  pins: [pin('a', ['1', 'p1']), pin('b', ['2', 'p2'])],
  parameters: [
    numberParam('clampVoltage', 'V', 'Her iki yönde iletimin başladığı gerilim (kırılma gerilimi).', { default: 12, min: 0, exclusiveMin: true }),
    numberParam('testCurrent', 'A', 'Kırılma geriliminin verildiği akım.', { default: 1e-3, min: 0, exclusiveMin: true }),
    numberParam('seriesResistance', 'Ω', 'İletimdeki seri direnç.', { default: 0.5, min: 0 }),
    ...RATING_PARAMETERS,
  ],
  limitations: [
    'Sırt sırta bağlı iki diyot: her yönde bir diyot ileri, diğeri ters kırılmada iletir; kırpma gerilimi ≈ kırılma gerilimi + ' +
      'bir ileri düşüm. Kırılmanın altında yalnızca kaçak akım akar.',
    'Darbe gücü, enerji soğurma sınırı, eklem kapasitesi ve (varistörde) üstel V–I eğrisinin ayrıntısı modellenmez.',
  ],
  validation: validated('Kırılmanın altında açık devre, üstünde iki yönde simetrik kırpma geriliminin analitik sınırları', FAMILY_TESTS),
  buildAnalog(ctx: AnalogBuildContext): void {
    const p = ctx.params;
    const junction = { is: 1e-14, n: 1, bv: p.num('clampVoltage'), ibv: p.num('testCurrent'), tnomC: 25 };
    const middle = ctx.internalNode('mid');
    const rs = p.num('seriesResistance');
    let a = ctx.node('a');
    if (rs > 0) {
      const inner = ctx.internalNode('rs');
      ctx.add(new Resistor(ctx.elementId('rs'), ctx.componentId, a, inner, rs, ['a', null]));
      a = inner;
    }
    ctx.add(new Diode(ctx.elementId('d1'), ctx.componentId, a, middle, junction, [rs > 0 ? null : 'a', null]));
    ctx.add(new Diode(ctx.elementId('d2'), ctx.componentId, ctx.node('b'), middle, junction, ['b', null]));
  },
  describeState(ctx) {
    const voltage = (ctx.pinVoltages.a ?? 0) - (ctx.pinVoltages.b ?? 0);
    const current = ctx.pinCurrents.a ?? 0;
    return { quantities: { voltage, current }, state: { clamping: Math.abs(current) > ctx.params.num('testCurrent') } };
  },
};

/* ------------------------------------------------------------------ */
/* Kuvars kristali ve hoparlör                                          */
/* ------------------------------------------------------------------ */

export const crystalModel: ComponentSimulationModel = {
  modelId: 'crystal',
  aliases: ['crystal-16mhz', 'quartz-crystal', 'xtal', 'resonator'],
  displayName: { tr: 'Kuvars kristali / rezonatör', en: 'Quartz crystal / resonator' },
  category: 'passive',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'simplified-educational',
  pins: [pin('a', ['1', 'p1']), pin('b', ['2', 'p2'])],
  parameters: [
    numberParam('frequency', 'Hz', 'Seri rezonans frekansı.', { default: 16e6, min: 0, exclusiveMin: true }),
    numberParam('motionalCapacitance', 'F', 'Hareket kolu kapasitesi C₁.', { default: 20e-15, min: 0, exclusiveMin: true }),
    numberParam('seriesResistance', 'Ω', 'Hareket kolu direnci R₁ (ESR).', { default: 30, min: 0, exclusiveMin: true }),
    numberParam('shuntCapacitance', 'F', 'Paralel (kılıf) kapasitesi C₀.', { default: 5e-12, min: 0, exclusiveMin: true }),
  ],
  limitations: [
    'Butterworth–Van Dyke eşdeğer devresi: seri R₁–L₁–C₁ kolu ve paralel C₀. L₁, seri rezonans frekansından hesaplanır.',
    'Yüksek Q nedeniyle zaman analizinde salınımın kurulması çok sayıda periyot ve periyodun küçük bir kesri kadar adım ister; ' +
      'osilatör devrelerinin başlaması bu yüzden pratikte izlenemeyebilir. Frekans taramasında (AC) rezonans doğru görünür. ' +
      'Harmonik (overtone) kipler, sürüş seviyesi ve yaşlanma modellenmez.',
  ],
  validation: validated('Seri rezonansta empedans = R₁ ve paralel rezonans frekansı f_s·√(1 + C₁/C₀) (AC taraması)', FAMILY_TESTS),
  buildAnalog(ctx: AnalogBuildContext): void {
    const p = ctx.params;
    const omega = 2 * Math.PI * p.num('frequency');
    const c1 = p.num('motionalCapacitance');
    const l1 = 1 / (omega * omega * c1);
    const a = ctx.node('a');
    const b = ctx.node('b');
    const n1 = ctx.internalNode('n1');
    const n2 = ctx.internalNode('n2');
    ctx.add(new Resistor(ctx.elementId('r1'), ctx.componentId, a, n1, p.num('seriesResistance'), ['a', null]));
    ctx.add(new Inductor(ctx.elementId('l1'), ctx.componentId, n1, n2, l1, 0, null, [null, null]));
    ctx.add(new Capacitor(ctx.elementId('c1'), ctx.componentId, n2, b, c1, null, [null, 'b']));
    ctx.add(new Capacitor(ctx.elementId('c0'), ctx.componentId, a, b, p.num('shuntCapacitance'), null, ['a', 'b']));
  },
};

export const speakerModel: ComponentSimulationModel = {
  modelId: 'speaker',
  aliases: ['loudspeaker', 'speaker-8ohm'],
  displayName: { tr: 'Hoparlör', en: 'Speaker' },
  category: 'output',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'simplified-educational',
  pins: [pin('pos', ['+', '1', 'p1']), pin('neg', ['-', '2', 'p2'])],
  parameters: [
    numberParam('impedance', 'Ω', 'Anma empedansı (ses bobininin DC direnci olarak alınır).', { default: 8, min: 0, exclusiveMin: true }),
    numberParam('inductance', 'H', 'Ses bobini endüktansı.', { default: 0.2e-3, min: 0 }),
    ...RATING_PARAMETERS,
  ],
  limitations: [
    'Ses bobininin elektriksel modeli: seri direnç ve endüktans. Verilen güç P = I²·R olarak raporlanır.',
    'Mekanik rezonans, hareket empedansı ve ses basıncı modellenmez; sesin frekansı uç geriliminin yükselen geçişlerinden ölçülür.',
  ],
  validation: validated('DC direnç ve R–L zaman sabiti L/R analitik çözümleri', FAMILY_TESTS),
  buildAnalog(ctx: AnalogBuildContext): void {
    const p = ctx.params;
    const inductance = p.num('inductance');
    const pos = ctx.node('pos');
    const neg = ctx.node('neg');
    if (inductance > 0) {
      const middle = ctx.internalNode('mid');
      ctx.add(new Resistor(ctx.elementId('r'), ctx.componentId, pos, middle, p.num('impedance'), ['pos', null]));
      ctx.add(new Inductor(ctx.elementId('l'), ctx.componentId, middle, neg, inductance, 0, null, [null, 'neg']));
    } else {
      ctx.add(new Resistor(ctx.elementId('r'), ctx.componentId, pos, neg, p.num('impedance'), ['pos', 'neg']));
    }
    ctx.add(new VoltageObserver(ctx.elementId('tone'), ctx.componentId, pos, neg, 0.05));
  },
  describeState(ctx) {
    const current = ctx.pinCurrents.pos ?? 0;
    const observer = ctx.elements.find((element): element is VoltageObserver => element instanceof VoltageObserver);
    const statistics = observer?.window.statistics();
    const frequency = statistics?.frequency ?? 0;
    // 50 mV tepe-tepe, 8 Ω'luk hoparlörde duyulabilen en düşük sestir.
    const sounding = statistics !== undefined && statistics !== null && statistics.max - statistics.min >= 0.05 && frequency >= 20 && frequency <= 20e3;
    return {
      quantities: { current, electricalPower: current * current * ctx.params.num('impedance') },
      visual: sounding ? { buzzerActive: true, buzzerFrequency: frequency } : { buzzerActive: false },
    };
  },
};

/* ------------------------------------------------------------------ */
/* Analog anahtarlar ve çoklayıcılar (CD4016/4066, CD4051/4052/4053)    */
/* ------------------------------------------------------------------ */

/**
 * Bir tümdevredeki anahtarların ortak denetimi: denetim bacaklarının gerilimlerinden (besleme
 * aralığının %30 / %70 eşikleriyle, histerezisli) mantık seviyelerini ve her anahtarın durumunu çıkarır.
 */
export class SwitchController {
  private readonly controlNodes: number[];
  private readonly supplyNode: number;
  private readonly groundNode: number;
  private readonly decide: (levels: readonly boolean[], index: number) => boolean;
  private readonly levels: boolean[];
  private controlEq: number[] = [];
  private supplyEq = 0;
  private groundEq = 0;
  private bound = false;
  private powered = false;

  constructor(controlNodes: number[], supplyNode: number, groundNode: number, decide: (levels: readonly boolean[], index: number) => boolean) {
    this.controlNodes = controlNodes;
    this.supplyNode = supplyNode;
    this.groundNode = groundNode;
    this.decide = decide;
    this.levels = new Array<boolean>(controlNodes.length).fill(false);
  }

  bind(ctx: SetupContext): void {
    if (this.bound) return;
    this.bound = true;
    this.controlEq = this.controlNodes.map((node) => ctx.eq(node));
    this.supplyEq = ctx.eq(this.supplyNode);
    this.groundEq = ctx.eq(this.groundNode);
  }

  /** Anahtar iletimde mi. Aynı çözüm vektörüyle yinelenen çağrılar aynı sonucu verir. */
  isOn(index: number, x: Float64Array): boolean {
    const ground = x[this.groundEq] as number;
    const span = (x[this.supplyEq] as number) - ground;
    this.powered = span > 1;
    if (!this.powered) return false;
    for (let k = 0; k < this.controlEq.length; k++) {
      const voltage = (x[this.controlEq[k] as number] as number) - ground;
      if (voltage > 0.7 * span) this.levels[k] = true;
      else if (voltage < 0.3 * span) this.levels[k] = false;
    }
    return this.decide(this.levels, index);
  }
}

/** Denetim gerilimleriyle açılıp kapanan anahtar: iletimde küçük, kesimde çok büyük bir direnç. */
export class ControlledSwitch extends Resistor {
  override readonly kind: string = 'analog-switch';
  on = false;
  private readonly controller: SwitchController;
  private readonly index: number;
  private readonly onResistance: number;
  private readonly offResistance: number;

  constructor(
    id: string,
    componentId: string,
    nodeA: number,
    nodeB: number,
    controller: SwitchController,
    index: number,
    options: { onResistance: number; offResistance: number },
    pins: (string | null)[],
  ) {
    super(id, componentId, nodeA, nodeB, options.offResistance, pins);
    this.controller = controller;
    this.index = index;
    this.onResistance = options.onResistance;
    this.offResistance = options.offResistance;
  }

  override setup(ctx: SetupContext): void {
    super.setup(ctx);
    this.controller.bind(ctx);
  }

  private update(x: Float64Array): boolean {
    const next = this.controller.isOn(this.index, x);
    if (next === this.on) return false;
    this.on = next;
    this.setResistance(next ? this.onResistance : this.offResistance);
    return true;
  }

  dcStateUpdate(x: Float64Array): boolean {
    return this.update(x);
  }

  commit(ctx: AcceptContext): void {
    if (ctx.mode === 'tran' && this.update(ctx.x)) ctx.discontinuity = true;
  }

  override probe(x: Float64Array): ElementProbe {
    const result = super.probe(x);
    return { ...result, quantities: { ...result.quantities, on: this.on ? 1 : 0 } };
  }
}

interface AnalogSwitchSpec {
  modelId: string;
  aliases: string[];
  name: { tr: string; en: string };
  /** Denetim bacakları (seviye dizisindeki sırayla) ve diğer adları. */
  controls: [string, string[]][];
  /** Anahtarlar: iki uç ve seviye dizisinden iletim koşulu. */
  switches: { a: [string, string[]]; b: [string, string[]]; on(levels: readonly boolean[]): boolean }[];
  /** Eksi analog besleme bacağı var mı (CD4051 ailesi). */
  negativeRail: boolean;
  reference: string;
}

function analogSwitchModel(spec: AnalogSwitchSpec): ComponentSimulationModel {
  const pins = new Map<string, string[]>();
  for (const entry of spec.switches) {
    for (const [id, aliases] of [entry.a, entry.b]) if (!pins.has(id)) pins.set(id, aliases);
  }
  for (const [id, aliases] of spec.controls) pins.set(id, aliases);
  const terminals = [...pins.entries()].map(([id, aliases]) => pin(id, aliases));
  const power = [pin('VCC', ['VDD', 'V+'], 'power'), pin('GND', ['VSS'], 'ground')];
  if (spec.negativeRail) power.push(pin('VEE', [], 'power'));
  return {
    modelId: spec.modelId,
    aliases: spec.aliases,
    displayName: spec.name,
    category: 'analog-ic',
    domain: 'analog',
    capability: 'validated-simplified',
    fidelity: 'simplified-educational',
    pins: [...terminals, ...power],
    parameters: [
      numberParam('onResistance', 'Ω', 'İletimdeki anahtarın direnci.', { default: 125, min: 0, exclusiveMin: true }),
      numberParam('offResistance', 'Ω', 'Kesimdeki anahtarın direnci (kaçak).', { default: 1e10, min: 0, exclusiveMin: true }),
      numberParam('inputResistance', 'Ω', 'Denetim girişlerinin toprağa göre direnci (kaçak yolu).', { default: 1e9, min: 0, exclusiveMin: true }),
      ...RATING_PARAMETERS,
    ],
    limitations: [
      'Her anahtar iki yönlü bir dirençtir: iletimde R_on, kesimde kaçak direnci. Denetim girişleri besleme aralığının ' +
        '%30 / %70 eşikleriyle (histerezisli) okunur; anahtar durumu çözümden sonra güncellenir (zaman analizinde bir adım gecikmeli).',
      'R_on\'un sinyal gerilimine ve beslemeye bağımlılığı, anahtarlama süreleri, yük enjeksiyonu, kanal kapasiteleri ve sinyalin ' +
        'besleme aralığı dışına çıkması (koruma diyotları) modellenmez. Beslenmeyen tümdevrede tüm anahtarlar açıktır; boşta ' +
        'bırakılan denetim girişi büyük bir dirençle toprağa çekilmiş sayılır.',
    ],
    validation: validated(spec.reference, FAMILY_TESTS),
    buildAnalog(ctx: AnalogBuildContext): void {
      const p = ctx.params;
      const ground = ctx.node('GND');
      const controlNodes = spec.controls.map(([id]) => ctx.node(id));
      const controller = new SwitchController(controlNodes, ctx.node('VCC'), ground, (levels, index) => (spec.switches[index] as AnalogSwitchSpec['switches'][number]).on(levels));
      // Denetim girişlerinin kaçak yolu: boşta bırakılan giriş tanımsız kalmaz, alçak okunur.
      spec.controls.forEach(([id], k) => {
        ctx.add(new Resistor(ctx.elementId(`rin${k}`), ctx.componentId, controlNodes[k] as number, ground, p.num('inputResistance'), [id, 'GND']));
      });
      const options = { onResistance: p.num('onResistance'), offResistance: p.num('offResistance') };
      spec.switches.forEach((entry, index) => {
        if (!ctx.isConnected(entry.a[0]) && !ctx.isConnected(entry.b[0])) return;
        ctx.add(new ControlledSwitch(ctx.elementId(`s${index}`), ctx.componentId, ctx.node(entry.a[0]), ctx.node(entry.b[0]), controller, index, options, [entry.a[0], entry.b[0]]));
      });
    },
    describeState(ctx) {
      const state: Record<string, boolean> = {};
      for (const element of ctx.elements) {
        if (element instanceof ControlledSwitch) state[`on${element.id.slice(element.id.lastIndexOf(':s') + 2)}`] = element.on;
      }
      return { state };
    },
  };
}

/** Dörtlü iki yönlü anahtar: her anahtarın kendi denetim girişi (yüksek = iletim). */
export const quadSwitchModel = analogSwitchModel({
  modelId: 'analog-switch-quad',
  aliases: ['cd4066', 'cd4016', '74hc4066', '4066', '4016'],
  name: { tr: 'Dörtlü iki yönlü analog anahtar (CD4066 / CD4016)', en: 'Quad bilateral analog switch (CD4066 / CD4016)' },
  controls: [1, 2, 3, 4].map((k) => [`${k}C`, [`${k}E`]] as [string, string[]]),
  switches: [1, 2, 3, 4].map((k) => ({ a: [`${k}A`, [`${k}Y`]] as [string, string[]], b: [`${k}B`, [`${k}Z`]] as [string, string[]], on: (levels: readonly boolean[]) => levels[k - 1] === true })),
  negativeRail: false,
  reference: 'İletimde R_on ile gerilim bölücü, kesimde açık devre; dört anahtarın bağımsızlığı',
});

const address = (levels: readonly boolean[], bits: number): number => {
  let value = 0;
  for (let bit = 0; bit < bits; bit++) if (levels[bit]) value += 1 << bit;
  return value;
};

/** 8 kanallı analog çoklayıcı: S0–S2 adresi, ~E (INH) yüksekken tüm kanallar kapalı. */
export const mux8Model = analogSwitchModel({
  modelId: 'analog-mux-8',
  aliases: ['cd4051', '74hc4051', '4051'],
  name: { tr: '8 kanallı analog çoklayıcı (CD4051)', en: '8-channel analog multiplexer (CD4051)' },
  controls: [['S0', ['A']], ['S1', ['B']], ['S2', ['C']], ['~E', ['INH']]],
  switches: Array.from({ length: 8 }, (_, channel) => ({
    a: [`Y${channel}`, []] as [string, string[]],
    b: ['Z', ['COM']] as [string, string[]],
    on: (levels: readonly boolean[]) => !levels[3] && address(levels, 3) === channel,
  })),
  negativeRail: true,
  reference: 'Sekiz adresin her birinde yalnızca seçilen kanalın iletimi; engelleme girişi',
});

/** Çift 4 kanallı analog çoklayıcı: ortak S0–S1 adresi. */
export const mux4DualModel = analogSwitchModel({
  modelId: 'analog-mux-dual-4',
  aliases: ['cd4052', '74hc4052', '4052'],
  name: { tr: 'Çift 4 kanallı analog çoklayıcı (CD4052)', en: 'Dual 4-channel analog multiplexer (CD4052)' },
  controls: [['S0', ['A']], ['S1', ['B']], ['~E', ['INH']]],
  switches: [1, 2].flatMap((section) =>
    Array.from({ length: 4 }, (_, channel) => ({
      a: [`${section}Y${channel}`, [section === 1 ? `X${channel}` : `Y${channel}`]] as [string, string[]],
      b: [`${section}Z`, [section === 1 ? 'COM_X' : 'COM_Y']] as [string, string[]],
      on: (levels: readonly boolean[]) => !levels[2] && address(levels, 2) === channel,
    })),
  ),
  negativeRail: true,
  reference: 'Dört adresin her birinde iki bölümde seçilen kanalın iletimi; engelleme girişi',
});

/** Üçlü 2 kanallı analog çoklayıcı: her bölümün kendi seçme girişi. */
export const mux2TripleModel = analogSwitchModel({
  modelId: 'analog-mux-triple-2',
  aliases: ['cd4053', '74hc4053', '4053'],
  name: { tr: 'Üçlü 2 kanallı analog çoklayıcı (CD4053)', en: 'Triple 2-channel analog multiplexer (CD4053)' },
  controls: [['S1', ['A']], ['S2', ['B']], ['S3', ['C']], ['~E', ['INH']]],
  switches: [1, 2, 3].flatMap((section) => {
    const letter = 'ABC'[section - 1] as string;
    return [0, 1].map((channel) => ({
      a: [`${section}Y${channel}`, [`${letter}${channel === 0 ? 'X' : 'Y'}`]] as [string, string[]],
      b: [`${section}Z`, [`COM_${letter}`]] as [string, string[]],
      on: (levels: readonly boolean[]) => !levels[3] && (levels[section - 1] === true) === (channel === 1),
    }));
  }),
  negativeRail: true,
  reference: 'Her bölümde seçme girişine göre iki kanaldan birinin iletimi; engelleme girişi',
});

/* ------------------------------------------------------------------ */
/* Çok kutuplu anahtarlar, DIP anahtar, çift diyot, direnç ağları       */
/* ------------------------------------------------------------------ */

const CONTACT_PARAMETERS = [
  numberParam('onResistance', 'Ω', 'Kapalı kontak direnci.', { default: 0.01, min: 0, exclusiveMin: true }),
  numberParam('offResistance', 'Ω', 'Açık kontak direnci.', { default: 1e9, min: 0, exclusiveMin: true }),
  ...RATING_PARAMETERS,
];
const CONTACT_LIMITATIONS = [
  'Her kontak iki durumlu sabit dirençtir (varsayılan 10 mΩ kapalı, 1 GΩ açık). Kontak sıçraması, ark ve mekanik gecikme modellenmez.',
];
const DIP_MAX = 12;

/** DIP anahtar: en çok 12 bağımsız SPST kontak (a_k – b_k). */
export const dipSwitchModel: ComponentSimulationModel = {
  modelId: 'dip-switch-12',
  aliases: ['dip-switch-n', 'dip-switch-8', 'dip-switch-10'],
  displayName: { tr: 'DIP anahtar (en çok 12 konum)', en: 'DIP switch (up to 12 positions)' },
  category: 'basic',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'simplified-educational',
  pins: Array.from({ length: DIP_MAX }, (_, index) => [pin(`a${index + 1}`), pin(`b${index + 1}`)]).flat(),
  parameters: [
    numberParam('positions', '', 'Konum (kontak) sayısı.', { default: 8, min: 1, max: DIP_MAX }),
    ...Array.from({ length: DIP_MAX }, (_, index) => booleanParam(`switch${index + 1}`, `${index + 1}. anahtar kapalı mı (ON).`, false)),
    ...CONTACT_PARAMETERS,
  ],
  limitations: CONTACT_LIMITATIONS,
  validation: validated('Her kontağın açık/kapalı durumunda bölücü geriliminin analitik çözümü ve kontakların bağımsızlığı', FAMILY_TESTS),
  buildAnalog(ctx: AnalogBuildContext): void {
    const params = ctx.params;
    const on = params.num('onResistance');
    const off = params.num('offResistance');
    const positions = Math.round(params.numOr('positions', 8));
    for (let index = 1; index <= positions; index++) {
      const key = `switch${index}`;
      if (!ctx.isConnected(`a${index}`) && !ctx.isConnected(`b${index}`)) continue;
      ctx.add(new StateResistor(ctx.elementId(key), ctx.componentId, ctx.node(`a${index}`), ctx.node(`b${index}`), ctx.state, (state) => (stateBoolean(state, params, key) ? on : off), [`a${index}`, `b${index}`]));
    }
  },
  describeState(ctx) {
    const state: Record<string, boolean> = {};
    const positions = Math.round(ctx.params.numOr('positions', 8));
    for (let index = 1; index <= positions; index++) state[`switch${index}`] = stateBoolean(ctx.state, ctx.params, `switch${index}`);
    return { state };
  },
};

/** Çift kutuplu çift konumlu anahtar (DPDT): iki kutup birlikte konum değiştirir. */
export const switchDpdtModel: ComponentSimulationModel = {
  modelId: 'switch-dpdt',
  aliases: ['toggle-switch-dpdt', 'slide-switch-dpdt'],
  displayName: { tr: 'Anahtar (DPDT)', en: 'Switch (DPDT)' },
  category: 'basic',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'simplified-educational',
  pins: [pin('1com', ['1c']), pin('1a'), pin('1b'), pin('2com', ['2c']), pin('2a'), pin('2b')],
  parameters: [enumParam('position', ['a', 'b'], 'a', 'Ortak uçların bağlı olduğu konum (iki kutup birlikte).'), ...CONTACT_PARAMETERS],
  limitations: CONTACT_LIMITATIONS,
  validation: validated('İki konumda her kutbun ortak ucunun doğru tarafa bağlandığının bölücü çözümü', FAMILY_TESTS),
  buildAnalog(ctx: AnalogBuildContext): void {
    const params = ctx.params;
    const on = params.num('onResistance');
    const off = params.num('offResistance');
    for (const pole of ['1', '2']) {
      for (const side of ['a', 'b']) {
        ctx.add(
          new StateResistor(ctx.elementId(`${pole}${side}`), ctx.componentId, ctx.node(`${pole}com`), ctx.node(`${pole}${side}`), ctx.state, (state) => (stateString(state, params, 'position', 'a') === side ? on : off), [`${pole}com`, `${pole}${side}`]),
        );
      }
    }
  },
  describeState(ctx) {
    const position = stateString(ctx.state, ctx.params, 'position', 'a');
    return { state: { position }, visual: { switchClosed: position === 'b' } };
  },
};

/** Çift kutuplu tek konumlu anahtar (DPST): iki kontak birlikte kapanır. */
export const switchDpstModel: ComponentSimulationModel = {
  modelId: 'switch-dpst',
  aliases: ['rocker-switch-dpst'],
  displayName: { tr: 'Anahtar (DPST)', en: 'Switch (DPST)' },
  category: 'basic',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'simplified-educational',
  pins: [pin('1a'), pin('1b'), pin('2a'), pin('2b')],
  parameters: [booleanParam('closed', 'Anahtar kapalı mı (iki kutup birlikte).', false), ...CONTACT_PARAMETERS],
  limitations: CONTACT_LIMITATIONS,
  validation: validated('Açık ve kapalı durumda iki kutbun bölücü çözümü', FAMILY_TESTS),
  buildAnalog(ctx: AnalogBuildContext): void {
    const params = ctx.params;
    const on = params.num('onResistance');
    const off = params.num('offResistance');
    for (const pole of ['1', '2']) {
      ctx.add(new StateResistor(ctx.elementId(pole), ctx.componentId, ctx.node(`${pole}a`), ctx.node(`${pole}b`), ctx.state, (state) => (stateBoolean(state, params, 'closed') ? on : off), [`${pole}a`, `${pole}b`]));
    }
  },
  describeState(ctx) {
    const closed = stateBoolean(ctx.state, ctx.params, 'closed');
    return { state: { closed }, visual: { switchClosed: closed } };
  },
};

/** Aynı kılıfta iki diyot (ortak anot, ortak katot ya da seri bağlı türler bacak eşlemesiyle kurulur). */
export const dualDiodeModel: ComponentSimulationModel = {
  modelId: 'diode-dual',
  aliases: ['dual-diode', 'bat54', 'bav99'],
  displayName: { tr: 'Çift diyot (aynı kılıfta iki diyot)', en: 'Dual diode (two diodes in one package)' },
  category: 'semiconductor',
  domain: 'analog',
  capability: 'validated-simplified',
  fidelity: 'physically-parameterized',
  pins: [pin('a1', ['anode1']), pin('k1', ['cathode1']), pin('a2', ['anode2']), pin('k2', ['cathode2'])],
  parameters: [
    numberParam('forwardVoltage', 'V', 'Anma akımındaki ileri gerilim.', { default: 0.7, min: 0, exclusiveMin: true }),
    numberParam('forwardCurrent', 'A', 'İleri gerilimin verildiği akım.', { default: 0.01, min: 0, exclusiveMin: true }),
    numberParam('n', '', 'Emisyon katsayısı.', { default: 1.8, min: 0, exclusiveMin: true }),
    numberParam('maxReverseVoltage', 'V', 'Modellenen en büyük ters gerilim sınırı (verilmezse denetlenmez).', { min: 0, exclusiveMin: true }),
    ...RATING_PARAMETERS,
  ],
  limitations: [
    'İki özdeş Shockley eklemi; doyma akımı anma noktasından (V_F, I_F) türetilir. Ters kırılma, eklem kapasitesi ve ters ' +
      'toparlanma modellenmez; iki diyot arasında ısıl etkileşim yoktur.',
  ],
  validation: validated('Anma noktasında ileri gerilim, ters yönde kesim ve iki diyodun bağımsızlığı', FAMILY_TESTS),
  buildAnalog(ctx: AnalogBuildContext): void {
    const p = ctx.params;
    const { parameters } = ledJunction(p.num('forwardVoltage'), p.num('forwardCurrent'), p.num('n'), 0);
    for (const unit of ['1', '2']) {
      if (!ctx.isConnected(`a${unit}`) && !ctx.isConnected(`k${unit}`)) continue;
      ctx.add(new Diode(ctx.elementId(`d${unit}`), ctx.componentId, ctx.node(`a${unit}`), ctx.node(`k${unit}`), parameters, [`a${unit}`, `k${unit}`]));
    }
  },
};

const NETWORK_MAX = 13;

/** Ortak uçlu direnç ağı: en çok 13 özdeş direnç, bir uçları ortak. */
export const resistorNetworkModel: ComponentSimulationModel = {
  modelId: 'resistor-network-sip',
  aliases: ['sip-resistor-network', 'resistor-network-13'],
  displayName: { tr: 'Direnç ağı (ortak uçlu, en çok 13 dirençli)', en: 'Resistor network (bussed, up to 13 resistors)' },
  category: 'passive',
  domain: 'analog',
  capability: 'validated-full',
  fidelity: 'ideal',
  pins: [pin('com', ['common']), ...Array.from({ length: NETWORK_MAX }, (_, index) => pin(`r${index + 1}`))],
  parameters: [numberParam('resistance', 'Ω', 'Her direncin değeri.', { default: 10e3, min: 0, exclusiveMin: true }), ...RATING_PARAMETERS],
  limitations: ['Özdeş ideal dirençler; tolerans, sıcaklık katsayısı ve dirençler arası eşleşme modellenmez.'],
  validation: validated('Ortak uçlu gerilim bölücü ve paralel eşdeğer direncin analitik çözümü', FAMILY_TESTS),
  buildAnalog(ctx: AnalogBuildContext): void {
    const resistance = ctx.params.num('resistance');
    for (let index = 1; index <= NETWORK_MAX; index++) {
      const name = `r${index}`;
      if (!ctx.isConnected(name)) continue;
      ctx.add(new Resistor(ctx.elementId(name), ctx.componentId, ctx.node('com'), ctx.node(name), resistance, ['com', name]));
    }
  },
};

const ISOLATED_MAX = 8;

/** Yalıtılmış direnç dizisi: en çok 8 bağımsız özdeş direnç (r_k a ucu – r_k b ucu). */
export const resistorArrayModel: ComponentSimulationModel = {
  modelId: 'resistor-network-isolated',
  aliases: ['resistor-array', 'resistor-array-isolated'],
  displayName: { tr: 'Direnç dizisi (yalıtılmış, en çok 8 dirençli)', en: 'Resistor array (isolated, up to 8 resistors)' },
  category: 'passive',
  domain: 'analog',
  capability: 'validated-full',
  fidelity: 'ideal',
  pins: Array.from({ length: ISOLATED_MAX }, (_, index) => [pin(`r${index + 1}a`), pin(`r${index + 1}b`)]).flat(),
  parameters: [numberParam('resistance', 'Ω', 'Her direncin değeri.', { default: 10e3, min: 0, exclusiveMin: true }), ...RATING_PARAMETERS],
  limitations: ['Özdeş ideal dirençler; tolerans, sıcaklık katsayısı ve dirençler arası eşleşme modellenmez.'],
  validation: validated('Her direncin bağımsız gerilim bölücü çözümü', FAMILY_TESTS),
  buildAnalog(ctx: AnalogBuildContext): void {
    const resistance = ctx.params.num('resistance');
    for (let index = 1; index <= ISOLATED_MAX; index++) {
      const a = `r${index}a`;
      const b = `r${index}b`;
      if (!ctx.isConnected(a) && !ctx.isConnected(b)) continue;
      ctx.add(new Resistor(ctx.elementId(`r${index}`), ctx.componentId, ctx.node(a), ctx.node(b), resistance, [a, b]));
    }
  },
};

export const FAMILY_MODELS: ComponentSimulationModel[] = [
  linearRegulatorModel,
  adjustableRegulatorModel,
  negativeLinearRegulatorModel,
  negativeAdjustableRegulatorModel,
  fuseBlowModel,
  resettableFuseModel,
  darlingtonNpnModel,
  darlingtonPnpModel,
  igbtModel,
  bidirectionalClampModel,
  crystalModel,
  speakerModel,
  quadSwitchModel,
  mux8Model,
  mux4DualModel,
  mux2TripleModel,
  dipSwitchModel,
  switchDpdtModel,
  switchDpstModel,
  dualDiodeModel,
  resistorNetworkModel,
  resistorArrayModel,
];
