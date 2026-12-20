/** Güç kaynakları ve regülasyon: doğrultma, süzme, doğrusal regülatörler, koruma. */
import type { CircuitRecipe, PartSpec } from '../builder/types';
import { activeRegion, amp, extreme, frequency, JUNCTION, junctionLoopCurrent, junctionVoltage, ratedJunction, reports, solveCurrent, volt, when, zenerVoltageAt } from './helpers';
import { battery9, bridge, button, c, cFilm, coinCell, generator, led, lm358, npn, other, pot, r, R_BATTERY_9V, R_GENERATOR, schottky, signalDiode, supply, zener } from './parts';

const RI = R_BATTERY_9V;
const RG = R_GENERATOR;
const CATEGORY = 'guc';

/** L7805 (TO-220) of the expansion library: 5 V, needs 2 V of headroom, 5 mA through its ground pin, 0,02 Ω output resistance. */
const regulator7805 = (): PartSpec => other('ntc.pwr.l78xx.to-220', { vout: 5 });
/** LM317 (TO-220): 1,25 V between OUT and ADJ, 50 µA out of the ADJ pin, 2 V of headroom. */
const lm317 = (): PartSpec => other('ntc.pwr.lm317.to-220');
const fuse = (rated: number): PartSpec => other('ntc.pas.fuse-5x20-pigtail', { i_rated: rated });

const REGULATOR = { headroom: 2, quiescent: 0.005, outputResistance: 0.02 };
const LM317 = { reference: 1.25, adjust: 50e-6, headroom: 2, outputResistance: 0.02 };
/** One diode of the DB107 bridge: 1,0 V at 1 A. */
const BRIDGE_DIODE = ratedJunction(1.0, 1.0, 1.9, 0.04);

export const GUC: CircuitRecipe[] = [
  {
    id: 'regulator-7805',
    title: '7805 ile 5 V Regülatör',
    category: CATEGORY,
    level: 2,
    topics: ['regülatör', '7805', 'doğrusal regülatör', 'düşüm gerilimi', 'güç kaybı', 'besleme'],
    summary: '7805, 9 V’luk pilden kararlı 5 V üretir; pil 7 V’un altına düşünce regülasyon biter.',
    explanation: [
      '78xx serisi üç bacaklı regülatörler, girişlerine verilen daha yüksek ve değişken gerilimden sabit bir çıkış gerilimi üretir. 7805’in çıkışı 5 V’tur. Giriş ve çıkıştaki küçük kondansatörler regülatörün kararlı çalışmasını sağlar.',
      'Regülatörün çalışabilmesi için girişin çıkıştan en az 2 V yüksek olması gerekir (düşüm gerilimi). Pil gerilimi 7 V’un altına indiğinde çıkış artık 5 V’ta tutulamaz ve girişin 2 V altından onu izler.',
      'Doğrusal regülatör fazla gerilimi ısıya çevirir: P = (V_giriş − V_çıkış) · I_yük. Burada 33 mA’lik yükte yaklaşık 0,13 W harcanır; ayrıca toprak bacağından 5 mA’lik durgun akım akar. Yük akımı büyüdükçe soğutucu gerekir.',
    ],
    tryIt: ['Pil gerilimini 7,5 V yapın: çıkış hâlâ 5 V’tur.', 'Pil gerilimini 6,5 V yapın: çıkış yaklaşık 4,4 V’a düşer (regülasyon dışı).', 'R1’i 47 Ω yapın: yük akımı 100 mA’i geçer; pilin iç direnci yüzünden giriş gerilimi düşer.'],
    parts: { BT1: battery9(), C1: cFilm(330e-9), U1: regulator7805(), C2: c(100e-9), R1: r(150) },
    nets: { GIRIS: ['BT1.pos', 'C1.1', 'U1.p1'], CIKIS: ['U1.p3', 'C2.1', 'R1.1'], GND: ['BT1.neg', 'C1.2', 'U1.p2', 'C2.2', 'R1.2'] },
    ground: 'BT1.neg',
    rails: { minus: 'GND' },
    analysis: { type: 'interactive' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'U1.p3', minus: 'BT1.neg' } },
    checks: (() => {
      const regulated = 5 / (1 + REGULATOR.outputResistance / 150);
      const load = regulated / 150;
      const input = (battery: number): number => battery - RI * (load + REGULATOR.quiescent);
      // Dropout: V_çıkış = V_giriş − 2 V − 0,02 Ω · I, V_giriş = V_pil − R_iç · (I + I_q), I = V_çıkış / R1
      const dropout = (battery: number): number => (battery - RI * REGULATOR.quiescent - REGULATOR.headroom) / (1 + (RI + REGULATOR.outputResistance) / 150);
      return [
        volt('Çıkış gerilimi', 'U1.p3', regulated, 'V_çıkış = 5 V', { tolerance: 0.002 }),
        amp('Yük akımı', 'R1.1', load, 'I = 5 V / R1', { tolerance: 0.002 }),
        amp('Pilden çekilen akım', 'BT1.pos', load + REGULATOR.quiescent, 'I_giriş = I_yük + I_durgun (5 mA)', { tolerance: 0.005 }),
        reports('Regülatörde harcanan güç', 'U1', 'dissipation', (input(9) - regulated) * load + input(9) * REGULATOR.quiescent, 'P = (V_giriş − V_çıkış) · I_yük + V_giriş · I_durgun', { tolerance: 0.01 }),
        volt('Çıkış gerilimi', 'U1.p3', regulated, 'V_giriş = 7,4 V > 7 V: regülasyon sürüyor', { ...when('pil 7,5 V’a düştüğünde', { BT1: { voltage: 7.5 } }), tolerance: 0.002 }),
        volt('Çıkış gerilimi', 'U1.p3', dropout(6.5), 'düşüm bölgesi: V_çıkış = V_giriş − 2 V', { ...when('pil 6,5 V’a düştüğünde', { BT1: { voltage: 6.5 } }), tolerance: 0.01 }),
        reports('Regülatörün durumu', 'U1', 'mode', 'dropout', 'V_giriş − V_çıkış < 2 V', when('pil 6,5 V’a düştüğünde', { BT1: { voltage: 6.5 } })),
      ];
    })(),
  },
  {
    id: 'lm317-ayarli-regulator',
    title: 'LM317 ile Ayarlı Regülatör',
    category: CATEGORY,
    level: 3,
    topics: ['regülatör', 'lm317', 'ayarlı güç kaynağı', 'referans gerilimi', 'gerilim bölücü'],
    summary: 'Potansiyometre çıkışı 1,25 V ile 10 V arasında ayarlar: V_çıkış = 1,25 V · (1 + R2 / R1).',
    explanation: [
      'LM317, çıkış bacağı ile ayar bacağı arasında tam 1,25 V tutar. Bu gerilim R1’in üzerine düşer ve içinden sabit bir akım geçirir (1,25 V / 240 Ω ≈ 5,2 mA). Aynı akım R2’den (potansiyometre) geçerek ayar bacağını yukarı kaldırır.',
      'Çıkış gerilimi V_çıkış = 1,25 V · (1 + R2 / R1) + I_ayar · R2 olur; I_ayar ≈ 50 µA’lik ayar bacağı akımıdır ve küçük bir ek getirir. Potansiyometrenin iki ucu birleştirilerek ayarlı direnç olarak kullanılmıştır.',
      'Çıkış, girişin 2 V altını geçemez: 12 V girişle en fazla 10 V alınır. Ayarlı laboratuvar güç kaynaklarının çoğu bu yapıya dayanır.',
    ],
    tryIt: ['Mili çevirip çıkışı multimetreyle izleyin.', 'Mili sonuna kadar çevirin: hesap 11,8 V verir ama çıkış 10 V’ta kalır (düşüm sınırı).'],
    parts: { PS1: supply(12), U1: lm317(), R1: r(240), RV1: pot(2000, 0.5), C1: c(100e-9), R2: r(1000) },
    nets: {
      GIRIS: ['PS1.pos', 'U1.p3', 'C1.1'],
      CIKIS: ['U1.p2', 'R1.1', 'R2.1'],
      AYAR: ['U1.p1', 'R1.2', 'RV1.p1'],
      GND: ['PS1.neg', 'RV1.p2', 'RV1.p3', 'C1.2', 'R2.2'],
    },
    ground: 'PS1.neg',
    rails: { minus: 'GND' },
    analysis: { type: 'interactive' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'U1.p2', minus: 'PS1.neg' } },
    checks: (() => {
      const output = (position: number): number => LM317.reference * (1 + (2000 * position) / 240) + LM317.adjust * 2000 * position;
      return [
        volt('Çıkış gerilimi', 'U1.p2', output(0.5), 'V = 1,25 V · (1 + 1000 / 240) + 50 µA · 1 kΩ', { ...when('sürgü ortadayken', { RV1: { position: 0.5 } }), tolerance: 0.005 }),
        volt('Çıkış–ayar gerilimi', 'U1.p2', LM317.reference, 'V_ref = 1,25 V', { ...when('sürgü ortadayken', { RV1: { position: 0.5 } }), minus: 'U1.p1', tolerance: 0.002 }),
        volt('Çıkış gerilimi', 'U1.p2', output(0.25), 'V = 1,25 V · (1 + 500 / 240) + 50 µA · 500 Ω', { ...when('sürgü %25 konumundayken', { RV1: { position: 0.25 } }), tolerance: 0.005 }),
        volt('Çıkış gerilimi', 'U1.p2', output(0), 'R2 = 0: V = V_ref = 1,25 V', { ...when('sürgü en baştayken', { RV1: { position: 0 } }), tolerance: 0.005 }),
        volt('Çıkış gerilimi', 'U1.p2', 12 - LM317.headroom, 'düşüm sınırı: V_çıkış = V_giriş − 2 V', { ...when('sürgü en sondayken', { RV1: { position: 1 } }), tolerance: 0.005 }),
      ];
    })(),
  },
  {
    id: 'lm317-sabit-akim-kaynagi',
    title: 'LM317 ile Sabit Akım Kaynağı',
    category: CATEGORY,
    level: 3,
    topics: ['sabit akım', 'lm317', 'akım kaynağı', 'led sürücü', 'pil şarjı'],
    summary: 'Çıkış ile ayar bacağı arasındaki tek direnç akımı belirler: I = 1,25 V / R1 ≈ 12,5 mA.',
    explanation: [
      'LM317’nin çıkış–ayar gerilimi 1,25 V’ta sabittir. Bu iki bacak arasına bir direnç bağlanırsa içinden hep aynı akım geçer: I = 1,25 V / R1. Yük, ayar bacağı ile toprak arasına seri bağlanır ve bu akımı taşır.',
      'Yükün gerilimi değişse de akım değişmez; regülatör çıkış gerilimini kendisi ayarlar. Kırmızı LED yerine ileri gerilimi 3,2 V olan bir LED takıldığında akım aynı kalır. LED sürme ve pil şarj devrelerinde kullanılır.',
      'Regülatörün 2 V’luk düşüm gerilimi ile 1,25 V’luk referansı toplam 3,25 V “harcar”: 9 V’luk pille yük en çok yaklaşık 5,7 V alabilir.',
    ],
    tryIt: ['D1’in ileri gerilimini 3,2 V yapın: akım değişmez.', 'R1’i 62 Ω yapın: akım 20 mA’e çıkar.'],
    parts: { BT1: battery9(), U1: lm317(), R1: r(100), D1: led('red'), C1: c(100e-9) },
    nets: { GIRIS: ['BT1.pos', 'U1.p3', 'C1.1'], CIKIS: ['U1.p2', 'R1.1'], AYAR: ['U1.p1', 'R1.2', 'D1.anode'], GND: ['BT1.neg', 'D1.cathode', 'C1.2'] },
    ground: 'BT1.neg',
    analysis: { type: 'interactive' },
    checks: (() => {
      const current = LM317.reference / (100 + LM317.outputResistance) + LM317.adjust;
      return [
        amp('LED akımı', 'D1.anode', current, 'I = 1,25 V / R1 + I_ayar (50 µA)', { tolerance: 0.005 }),
        volt('R1 üzerindeki gerilim', 'U1.p2', LM317.reference, 'V_ref = 1,25 V', { minus: 'U1.p1', tolerance: 0.005 }),
        amp('LED akımı', 'D1.anode', current, 'yük gerilimi arttı; akım aynı', { ...when('ileri gerilimi 3,2 V olan bir LED ile', { D1: { forwardVoltage: 3.2 } }), tolerance: 0.005 }),
      ];
    })(),
  },
  {
    id: 'regulator-7805-sabit-akim',
    title: '7805’in Sabit Akım Kaynağı Olarak Kullanımı',
    category: CATEGORY,
    level: 3,
    topics: ['sabit akım', '7805', 'akım kaynağı', 'durgun akım', 'yüzen regülatör'],
    summary: 'Çıkış ile toprak bacağı arasındaki direnç akımı belirler; durgun akım da yüke eklenir: I = 5 V / R1 + 5 mA.',
    explanation: [
      'Sabit gerilim regülatörü, çıkışı ile ortak (toprak) bacağı arasında 5 V tutar. Bu iki bacak arasına direnç bağlanır ve ortak bacak toprağa değil yüke bağlanırsa, dirençten geçen sabit akım yükten akar.',
      '7805’in ortak bacağından ayrıca yaklaşık 5 mA’lik durgun akım çıkar ve o da yükten geçer: I = 5 V / R1 + I_durgun. Durgun akım sıcaklıkla ve giriş gerilimiyle biraz değiştiği için bu devre LM317’li olanı kadar hassas değildir.',
      'Regülatör “yüzer”: ortak bacağı yük geriliminin üzerinde durur. Girişin, yük gerilimi + 5 V + 2 V’tan büyük olması gerekir; bu yüzden 12 V’luk kaynak kullanılmıştır.',
    ],
    tryIt: ['D1’in ileri gerilimini 3,2 V yapın: akım değişmez.'],
    parts: { PS1: supply(12), U1: regulator7805(), R1: r(470), D1: led('red'), C1: c(100e-9) },
    nets: { GIRIS: ['PS1.pos', 'U1.p1', 'C1.1'], CIKIS: ['U1.p3', 'R1.1'], ORTAK: ['U1.p2', 'R1.2', 'D1.anode'], GND: ['PS1.neg', 'D1.cathode', 'C1.2'] },
    ground: 'PS1.neg',
    analysis: { type: 'interactive' },
    checks: (() => {
      const current = 5 / (470 + REGULATOR.outputResistance) + REGULATOR.quiescent;
      return [
        amp('LED akımı', 'D1.anode', current, 'I = 5 V / R1 + I_durgun = 10,6 mA + 5 mA', { tolerance: 0.005 }),
        volt('R1 üzerindeki gerilim', 'U1.p3', 5, 'çıkış–ortak gerilimi: 5 V', { minus: 'U1.p2', tolerance: 0.002 }),
        amp('LED akımı', 'D1.anode', current, 'yük gerilimi arttı; akım aynı', { ...when('ileri gerilimi 3,2 V olan bir LED ile', { D1: { forwardVoltage: 3.2 } }), tolerance: 0.005 }),
      ];
    })(),
  },
  {
    id: 'regulator-7805-yukseltilmis-cikis',
    title: '7805 Çıkışını Diyotla Yükseltme',
    category: CATEGORY,
    level: 3,
    topics: ['7805', 'regülatör', 'çıkış yükseltme', 'toprak bacağı', 'pratik devre'],
    summary: 'Toprak bacağına seri iki diyot, 5 V’luk regülatörün çıkışını yaklaşık 6,35 V’a çıkarır.',
    explanation: [
      'Regülatör çıkışını toprak bacağına göre 5 V’ta tutar. Toprak bacağı gerçek toprağın üzerine kaldırılırsa çıkış da aynı miktarda yükselir. Bacağa seri bağlanan her silisyum diyot, üzerinden geçen 5 mA’lik durgun akımla yaklaşık 0,67 V ekler.',
      'İki 1N4148 ile çıkış 5 V + 2 · 0,67 V ≈ 6,35 V olur. Elde uygun regülatör yokken ara bir gerilim elde etmenin pratik yoludur; ancak diyot gerilimi sıcaklıkla değiştiği için çıkış, regülatörün kendi kararlılığında değildir. Giriş yine çıkıştan 2 V yüksek olmalıdır.',
    ],
    tryIt: ['Diyotlardan birini kısa devre edin: çıkış yaklaşık 5,7 V’a iner.'],
    parts: { PS1: supply(12), U1: regulator7805(), D1: signalDiode(), D2: signalDiode(), C1: c(100e-9), R1: r(1000) },
    nets: {
      GIRIS: ['PS1.pos', 'U1.p1', 'C1.1'],
      CIKIS: ['U1.p3', 'R1.1'],
      ORTAK: ['U1.p2', 'D1.anode'],
      ARA: ['D1.cathode', 'D2.anode'],
      GND: ['PS1.neg', 'D2.cathode', 'C1.2', 'R1.2'],
    },
    ground: 'PS1.neg',
    analysis: { type: 'dc' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'U1.p3', minus: 'PS1.neg' } },
    checks: (() => {
      const lift = 2 * junctionVoltage(REGULATOR.quiescent, JUNCTION['1n4148']);
      const output = (5 + lift) / (1 + REGULATOR.outputResistance / 1000);
      return [
        volt('Ortak bacağın gerilimi', 'U1.p2', lift, '2 · V_D(5 mA) ≈ 1,35 V', { tolerance: 0.01 }),
        volt('Çıkış gerilimi', 'U1.p3', output, 'V = 5 V + 2 · V_D', { tolerance: 0.005 }),
      ];
    })(),
  },
  {
    id: 'kopru-dogrultucu-suzgec',
    title: 'Köprü Doğrultuculu Güç Kaynağı',
    category: CATEGORY,
    level: 3,
    topics: ['güç kaynağı', 'köprü doğrultucu', 'db107', 'süzgeç kondansatörü', 'dalgalanma'],
    summary: 'DB107 köprüsü alternatif gerilimi doğrultur, kondansatör süzer: yükte yaklaşık 8,8 V tepe değerli, 1,4 V dalgalanmalı doğru gerilim.',
    explanation: [
      'Şebeke beslemeli bir güç kaynağının ilk iki katı doğrultucu ve süzgeçtir. Köprü doğrultucu, alternatif gerilimin iki yarı periyodunu da aynı yönde yüke verir; dört diyot tek gövdede toplanmıştır (DB107). Kondansatör, darbelerin tepesinde dolar ve aralarında yükü besler.',
      'Kondansatör her tepeden sonra τ = R · C zaman sabitiyle boşalır ve yükselen bir sonraki yarım dalgayla karşılaştığı anda yeniden dolmaya başlar. Tepe ile dip arasındaki fark dalgalanmadır. Küçük dalgalanmalarda ΔV ≈ V_tepe / (2 · f · R · C) yaklaşıklığı kullanılır; burada kondansatör bilerek küçük seçildiği için dalgalanma büyüktür ve boşalma eğrisi ile sinüsün kesişimi doğrudan hesaplanmıştır.',
      'Alternatif gerilim kaynağı fonksiyon üretecidir (10 V tepe, 50 Hz). Çıkışın tepe değeri, girişten iki diyot gerilimi eksiktir. Bu dalgalı gerilim bir regülatörün girişine verilirse temiz bir doğru gerilim elde edilir; regülatör girişinin dalganın dibinde bile yeterince yüksek kalması gerekir.',
    ],
    tryIt: ['C1’i 10 µF yapın: dalgalanma yaklaşık beşte birine iner.', 'R1’i 100 kΩ yapın: yük akımı azalır, dalgalanma küçülür.'],
    parts: { FG1: generator('sine', 5, '10', 10), BR1: bridge(), C1: cFilm(2.2e-6), R1: r(22_000) },
    nets: { AC1: ['FG1.out', 'BR1.ac1'], AC2: ['FG1.gnd', 'BR1.ac2'], ARTI: ['BR1.pos', 'C1.1', 'R1.1'], EKSI: ['BR1.neg', 'C1.2', 'R1.2'] },
    ground: 'R1.2',
    analysis: { type: 'transient', stopTime: 0.1, timeStep: 0.00002, start: 'zero-state' },
    instruments: { oscilloscope: ['R1.1'] },
    checks: (() => {
      // At the crest and at the trough the capacitor current is zero: the diodes carry the load current only.
      const load = 8.8 / 22_000;
      const drop = 2 * junctionVoltage(load, BRIDGE_DIODE) + RG * load;
      const omegaTau = 2 * Math.PI * 50 * 22_000 * 2.2e-6;
      // Discharge from one crest until the next half wave meets it: 10·sin φ − drop = (10 − drop)·e^(−(φ + π/2) / (ω·τ)).
      let angle = 1;
      for (let step = 0; step < 80; step += 1) angle = Math.asin((drop + (10 - drop) * Math.exp(-(angle + Math.PI / 2) / omegaTau)) / 10);
      const peak = 10 - drop;
      const trough = 10 * Math.sin(angle) - drop;
      return [
        extreme('Çıkışın tepe değeri', 'max', 'R1.1', peak, 'V_tepe = V_p − 2 · V_D(I_yük) − 50 Ω · I_yük; V_D ≈ 0,57 V', { from: 0.05, tolerance: 0.02 }),
        extreme('Çıkışın en düşük değeri', 'min', 'R1.1', trough, 'V_p·sin φ − 2·V_D = V_tepe · e^(−(φ + π/2) / (ω·R·C))', { from: 0.05, tolerance: 0.02 }),
        extreme('Dalgalanma (tepeden tepeye)', 'peak-to-peak', 'R1.1', peak - trough, 'ΔV = V_p · (1 − sin φ); dolma akımının üreteç direncindeki düşümü tepeyi biraz alçaltır', { from: 0.05, tolerance: 0.1 }),
        frequency('Dalgalanmanın frekansı', 'R1.1', 100, 'tam dalga: 2 · 50 Hz', { from: 0.05, tolerance: 0.01 }),
      ];
    })(),
  },
  {
    id: 'seri-gecisli-regulator',
    title: 'Zener ve Transistörlü Seri Regülatör',
    category: CATEGORY,
    level: 3,
    topics: ['regülatör', 'seri regülatör', 'zener', 'emiter izleyici', 'geçiş transistörü'],
    summary: 'Zener referansı transistörün beyzini 5,1 V’ta tutar; yük akımını transistör taşır: V_çıkış ≈ V_Z − V_BE ≈ 4,4 V.',
    explanation: [
      'Yalın zener regülatörde yük akımının tamamı seri dirençten geçer ve zener yüke yetecek kadar akımı “boşa” akıtmak zorundadır. Burada zener yalnızca bir referans üretir; yük akımını emiter izleyici olarak bağlı transistör taşır.',
      'Çıkış, beyz geriliminin bir V_BE altındadır: V_çıkış = V_Z − V_BE. Zenerden çekilen beyz akımı, yük akımının yalnızca 1/β’sı kadardır; yük değişse de zener akımı neredeyse değişmez ve referans kararlı kalır.',
      'Tümleşik regülatörler (78xx, LM317) bu yapının, çıkışı ölçüp hatayı düzelten bir yükselteç eklenmiş gelişmiş biçimidir. Geçiş transistöründe harcanan güç (V_giriş − V_çıkış) · I_yük’tür.',
    ],
    tryIt: ['R2’yi 100 Ω yapın: yük akımı iki katına çıkar, çıkış gerilimi yalnızca yüzde bir kadar düşer.', 'Sonucu “Zener Diyotlu Gerilim Regülatörü” devresiyle karşılaştırın.'],
    parts: { BT1: battery9(), R1: r(470), D1: zener(5.1), Q1: npn(), R2: r(220) },
    nets: { ARTI: ['BT1.pos', 'R1.1', 'Q1.c'], BEYZ: ['R1.2', 'D1.cathode', 'Q1.b'], CIKIS: ['Q1.e', 'R2.1'], EKSI: ['BT1.neg', 'D1.anode', 'R2.2'] },
    ground: 'BT1.neg',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    analysis: { type: 'interactive' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'Q1.e', minus: 'BT1.neg' } },
    checks: (() => {
      const regulator = (load: number): { output: number; base: number; zenerCurrent: number } => {
        const ic = solveCurrent((current) => {
          const supplyVoltage = 9 - RI * (current + 0.008);
          const point = activeRegion(current, supplyVoltage - 5.1);
          const output = point.ie * load;
          const base = output + point.vbe;
          const zenerCurrent = (supplyVoltage - base) / 470 - point.ib;
          return zenerVoltageAt(zenerCurrent) - base;
        }, 0.2);
        const supplyVoltage = 9 - RI * (ic + 0.008);
        const point = activeRegion(ic, supplyVoltage - 5.1);
        const base = point.ie * load + point.vbe;
        return { output: point.ie * load, base, zenerCurrent: (supplyVoltage - base) / 470 - point.ib };
      };
      const nominal = regulator(220);
      const heavy = regulator(100);
      return [
        volt('Çıkış gerilimi', 'Q1.e', nominal.output, 'V_çıkış = V_Z − V_BE', { tolerance: 0.01 }),
        volt('Beyz (zener) gerilimi', 'Q1.b', nominal.base, 'V_Z(I_Z) = 5,1 V + V_T · ln(I_Z / 49 mA)', { tolerance: 0.01 }),
        amp('Zener akımı', 'D1.cathode', nominal.zenerCurrent, 'I_Z = (V_giriş − V_Z) / R1 − I_B', { tolerance: 0.03 }),
        volt('Çıkış gerilimi', 'Q1.e', heavy.output, 'yük akımı iki katı: V_BE yalnızca ≈ 20 mV artar', { ...when('R2 = 100 Ω iken', { R2: { resistance: 100 } }), tolerance: 0.01 }),
      ];
    })(),
  },
  {
    id: 'sigorta-ile-koruma',
    title: 'Sigorta ile Kısa Devre Koruması',
    category: CATEGORY,
    level: 2,
    topics: ['sigorta', 'kısa devre', 'koruma', 'aşırı akım', 'anma akımı'],
    summary: '50 mA’lik sigorta normal yük akımını taşır; butonla kısa devre yapılınca atar ve devreyi keser.',
    explanation: [
      'Sigorta, içinden anma değerinin çok üstünde akım geçtiğinde eriyerek devreyi açan ince bir teldir. Amacı yükü değil, kısa devre durumunda kabloları ve kaynağı korumaktır. Devreye her zaman seri ve kaynağa yakın bağlanır.',
      'Normalde yük 41 mA çeker ve sigorta sağlamdır; üzerinde yalnızca küçük bir gerilim düşer (soğuk direnci yaklaşık 2 Ω). Buton yükü kısa devre ettiğinde akım amperlere çıkmak ister, sigorta atar ve akım sıfıra iner.',
      'Sigorta seçilirken anma akımı normal çalışma akımının biraz üstünde olmalıdır. Eriyen telli sigorta attıktan sonra değiştirilmesi gerekir; kendini onaran (PPTC) sigortalar soğuyunca yeniden iletir.',
    ],
    tryIt: ['Etkileşimli simülasyonda butona basın: sigorta atar, buton bırakılsa da yük artık beslenmez. Simülasyonu yeniden başlatmak sigortayı “değiştirir”.'],
    parts: { PS1: supply(5, 3), F1: fuse(0.05), R1: r(120), SW1: button() },
    nets: { ARTI: ['PS1.pos', 'F1.p1'], YUK: ['F1.p2', 'R1.1', 'SW1.p1'], GND: ['PS1.neg', 'R1.2', 'SW1.p3'] },
    ground: 'PS1.neg',
    analysis: { type: 'interactive' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'R1.1', minus: 'PS1.neg' } },
    allowedDiagnostics: ['ELEC_OVERCURRENT'],
    checks: (() => {
      const normal = when('buton bırakılmışken', { SW1: { pressed: false } });
      const shorted = when('butonla kısa devre yapıldığında', { SW1: { pressed: true } });
      return [
        amp('Yük akımı', 'R1.1', 5 / (120 + 2), 'I = 5 V / (R1 + R_sigorta); R_sigorta = 0,1 V / 50 mA = 2 Ω', { ...normal, tolerance: 0.005 }),
        reports('Sigortanın durumu', 'F1', 'condition', 'intact', '41 mA < 50 mA', normal),
        reports('Sigortanın durumu', 'F1', 'condition', 'blown', 'kısa devre akımı anma akımının çok üstünde', shorted),
        volt('Yük gerilimi', 'R1.1', 0, 'sigorta attı: devre açık', { ...shorted, tolerance: 0.001, absolute: true }),
      ];
    })(),
  },
  {
    id: 'sanal-toprak-ray-bolucu',
    title: 'Sanal Toprak: Tek Pilden Simetrik Besleme',
    category: CATEGORY,
    level: 3,
    topics: ['sanal toprak', 'ray bölücü', 'simetrik besleme', 'tampon', 'işlemsel yükselteç'],
    summary: 'Gerilim izleyici, pil geriliminin tam ortasında yük altında bile kaymayan bir “toprak” üretir: ±4,5 V.',
    explanation: [
      'Simetrik besleme gerektiren devreler tek pille de çalıştırılabilir: pil geriliminin ortası toprak kabul edilirse artı uç +4,5 V, eksi uç −4,5 V olur. İki eşit direnç bu orta noktayı üretir, ama yüksek dirençli bölücü yük akımı taşıyamaz: nokta kayar.',
      'Gerilim izleyici bu noktayı tamponlar. Sanal toprağa giren ya da ondan çıkan yük akımını yükselteç karşılar ve gerilimi ortada tutar. Burada artı ray ile sanal toprak arasındaki 1 kΩ yük 4,5 mA akıtır; yükselteç bu akımı yutar.',
      'Sınır, yükseltecin çıkış akımıdır (LM358 yaklaşık 20 mA yutabilir). Büyük ve dengesiz akımlar için çıkışa transistör eklenir ya da gerçek bir çift kaynak kullanılır.',
    ],
    tryIt: ['R3’ü 470 Ω yapın: yükselteç 9,6 mA yutar, orta nokta hâlâ yerindedir.', 'R3’ü 220 Ω yapın: akım yükseltecin yutabildiği 20 mA sınırına dayanır ve orta nokta kayar.', 'Yükselteci çıkarıp yükü doğrudan bölücüye bağladığınızı düşünün: orta nokta 8,9 V’a kayardı.'],
    parts: { BT1: battery9(), R1: r(100_000), R2: r(100_000), U1: lm358(), R3: r(1000) },
    nets: {
      ARTI: ['BT1.pos', 'R1.1', 'U1.p8', 'R3.1'],
      ORTA: ['R1.2', 'R2.1', 'U1.p3'],
      SANAL_TOPRAK: ['U1.p1', 'U1.p2', 'R3.2'],
      BOS: ['U1.p6', 'U1.p7'],
      EKSI: ['BT1.neg', 'R2.2', 'U1.p4', 'U1.p5'],
    },
    ground: 'U1.p1',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    analysis: { type: 'interactive' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'BT1.pos', minus: 'U1.p1' } },
    checks: (() => {
      // V_t = 9 V − R_iç · (I_yük + 2 · I_q + V_t / 200 kΩ), I_yük = (V_t / 2) / R3
      const terminal = (load: number): number => (9 - RI * 0.0007) / (1 + RI / 200_000 + RI / (2 * load));
      return [
        volt('Artı ray (sanal toprağa göre)', 'BT1.pos', terminal(1000) / 2, '+V_pil / 2', { tolerance: 0.003 }),
        volt('Eksi ray (sanal toprağa göre)', 'BT1.neg', -terminal(1000) / 2, '−V_pil / 2', { tolerance: 0.003 }),
        amp('Yük akımı', 'R3.1', terminal(1000) / 2 / 1000, 'I = (V_pil / 2) / R3', { tolerance: 0.003 }),
        volt('Artı ray (sanal toprağa göre)', 'BT1.pos', terminal(470) / 2, 'yük akımı iki katı: orta nokta kaymaz', { ...when('R3 = 470 Ω iken', { R3: { resistance: 470 } }), tolerance: 0.003 }),
      ];
    })(),
  },
  {
    id: 'yedek-pilli-besleme',
    title: 'Diyotlu Yedek Pil Geçişi',
    category: CATEGORY,
    level: 2,
    topics: ['yedek besleme', 'diyot', 'schottky', 'pil yedekleme', 'kesintisiz besleme'],
    summary: 'İki Schottky diyot yükü hangi kaynak yüksekse ona bağlar: ana besleme kesilince yük kendiliğinden düğme pile geçer.',
    explanation: [
      'Saat ve bellek gibi devrelerin, ana besleme kesildiğinde de çalışması gerekir. İki kaynağın artı uçları birer diyotla yüke bağlanır: gerilimi yüksek olan kaynağın diyodu iletir, ötekininki ters kutuplanır. Kaynaklar birbirine akım basamaz.',
      'Ana besleme (5 V) varken yük ondan beslenir ve düğme pilden akım çekilmez; pilin ömrü korunur. Besleme kapatıldığında yük gerilimi düşer, pilin diyodu iletime geçer ve yük kesintisiz beslenmeye devam eder.',
      'Düşük ileri gerilimi nedeniyle Schottky diyot seçilir: 3 V’luk pilden silisyum diyotla 0,5 V yitirmek, Schottky ile 0,13 V yitirmekten çok daha kötüdür.',
    ],
    tryIt: ['Etkileşimli simülasyonda güç kaynağının çıkışını kapatın: yük gerilimi 4,8 V’tan 2,9 V’a iner ama kesilmez.'],
    parts: { PS1: supply(5), D1: schottky(), BT1: coinCell(), D2: schottky(), R1: r(10_000), C1: c(100e-9) },
    nets: { ANA: ['PS1.pos', 'D1.anode'], PIL: ['BT1.pos', 'D2.anode'], YUK: ['D1.cathode', 'D2.cathode', 'R1.1', 'C1.1'], GND: ['PS1.neg', 'BT1.neg', 'R1.2', 'C1.2'] },
    ground: 'PS1.neg',
    rails: { minus: 'GND' },
    analysis: { type: 'interactive' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'R1.1', minus: 'PS1.neg' } },
    checks: (() => {
      const mains = when('ana besleme açıkken', { PS1: { outputEnabled: true } });
      const backup = when('ana besleme kapalıyken', { PS1: { outputEnabled: false } });
      const fromMains = junctionLoopCurrent(5, 10_000, JUNCTION['1n5819']);
      const fromCell = junctionLoopCurrent(3, 10_000 + 15, JUNCTION['1n5819']);
      return [
        volt('Yük gerilimi', 'R1.1', fromMains * 10_000, 'V = 5 V − V_D(I)', { ...mains, tolerance: 0.005 }),
        amp('Pilden çekilen akım', 'BT1.pos', 0, 'pilin diyodu ters kutuplu: yalnızca kaçak akım (≈ 2 µA)', { ...mains, tolerance: 0.000005, absolute: true }),
        volt('Yük gerilimi', 'R1.1', fromCell * 10_000, 'V = 3 V − V_D(I) − I · R_iç', { ...backup, tolerance: 0.005 }),
        amp('Pilden çekilen akım', 'BT1.pos', fromCell, 'yük artık pilden beslenir', { ...backup, tolerance: 0.01 }),
      ];
    })(),
  },
];
