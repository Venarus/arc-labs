/** İşlemsel yükselteçler: temel bağlantılar, karşılaştırıcılar, aktif süzgeçler ve dalga üreteçleri. */
import type { CircuitRecipe } from '../builder/types';
import { amp, type Complex, cx, duty, extreme, frequency, gain, JUNCTION, junctionLoopCurrent, junctionVoltage, LED_JUNCTION, reports, volt, when, zc } from './helpers';
import { battery9, batteryAA, c, cFilm, coinCell, cPolar, generator, led, lm324, lm358, lm393, lm741, pot, r, R_BATTERY_9V, R_BATTERY_AA, R_GENERATOR, signalDiode, supply } from './parts';

const RI = R_BATTERY_9V;
const RG = R_GENERATOR;
/** Internal resistance of the CR2032 cell of the library, ohms. */
const R_COIN = 15;
const CATEGORY = 'opamp';
const TAU = 2 * Math.PI;

/** LM358 of the library: output from V− + 20 mV up to V+ − 1,5 V (less 100 Ω times the output current), 0,35 mA per amplifier. */
const LM358 = { highDrop: 1.5, low: 0.02, quiescent: 0.00035, gain: 1e5, gbw: 0.7e6, outputResistance: 100 };
/** LM741 of the library: output up to 1 V from either rail, open-loop gain 200 000, gain–bandwidth product 1 MHz. */
const LM741 = { drop: 1, gain: 2e5, gbw: 1e6 };

/** The ±12 V supply of the LM741 circuits: two laboratory supplies in series, their junction is ground. */
const DUAL_SUPPLY = { PS1: supply(12), PS2: supply(12) };
const dualNets = (ground: string[]): Record<string, string[]> => ({
  VARTI: ['PS1.pos', 'U1.p7'],
  VEKSI: ['PS2.neg', 'U1.p4'],
  GND: ['PS1.neg', 'PS2.pos', ...ground],
});

/** Closed-loop gain of a non-inverting amplifier with one dominant pole: 1 / (β + 1/A₀ + j·f / GBW). */
const closedLoop = (beta: Complex | number, f: number, amplifier: { gain: number; gbw: number }): number => {
  const feedback = typeof beta === 'number' ? cx.of(beta) : beta;
  return 1 / cx.abs(cx.add(feedback, cx.of(1 / amplifier.gain, f / amplifier.gbw)));
};

export const OPAMP: CircuitRecipe[] = [
  {
    id: 'opamp-gerilim-izleyici',
    title: 'Gerilim İzleyici (Tampon)',
    category: CATEGORY,
    level: 2,
    topics: ['işlemsel yükselteç', 'opamp', 'gerilim izleyici', 'tampon', 'lm358', 'empedans'],
    summary: 'Çıkışı eviren girişine bağlı LM358, yüksek dirençli bölücünün gerilimini yüke bozmadan aktarır.',
    explanation: [
      'İşlemsel yükselteç, iki girişi arasındaki farkı çok büyük bir kazançla (LM358’de 100 000) yükseltir. Çıkış eviren girişe geri bağlandığında yükselteç, iki girişini eşitleyecek çıkışı üretir: V_çıkış = V_giriş. Kazanç 1’dir.',
      'Yararı empedanstadır: girişlerinden akım çekmez, çıkışından ise miliamperlerce akım verebilir. 100 kΩ’luk iki dirençten oluşan bölücüye 1 kΩ’luk yük doğrudan bağlansaydı gerilim 4,5 V’tan 0,09 V’a düşerdi. Tampon araya girdiğinde bölücü yükü hiç “görmez”.',
      'LM358’in ikinci yükselteci kullanılmıyor; boşta bırakmamak için o da izleyici olarak bağlanıp girişi toprağa alınmıştır.',
    ],
    tryIt: ['R3’ü 220 Ω yapın: yük akımı beş katına çıkar, çıkış gerilimi neredeyse değişmez.', 'Multimetreyi giriş ile çıkış arasına bağlayın: fark milivoltun altındadır.'],
    parts: { BT1: battery9(), R1: r(100_000), R2: r(100_000), U1: lm358(), R3: r(1000) },
    nets: {
      ARTI: ['BT1.pos', 'R1.1', 'U1.p8'],
      GIRIS: ['R1.2', 'R2.1', 'U1.p3'],
      CIKIS: ['U1.p1', 'U1.p2', 'R3.1'],
      BOS: ['U1.p6', 'U1.p7'],
      EKSI: ['BT1.neg', 'R2.2', 'R3.2', 'U1.p4', 'U1.p5'],
    },
    ground: 'BT1.neg',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    analysis: { type: 'interactive' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'U1.p1', minus: 'BT1.neg' } },
    checks: (() => {
      // The battery feeds the divider, both amplifiers and the load: V_t = 9 V − R_iç · I.
      const output = (load: number): number => (9 - RI * 2 * LM358.quiescent) / (1 + RI / 200_000 + RI / (2 * load)) / 2;
      return [
        volt('Çıkış gerilimi', 'U1.p1', output(1000), 'V_çıkış = V_giriş = V_pil / 2', { tolerance: 0.002 }),
        volt('Giriş ile çıkış arasındaki fark', 'U1.p3', 0, 'V₊ − V₋ = V_çıkış / A₀ ≈ 45 µV', { minus: 'U1.p1', tolerance: 0.001, absolute: true }),
        amp('Yük akımı', 'R3.1', output(1000) / 1000, 'I = V_çıkış / R3', { tolerance: 0.002 }),
        volt('Çıkış gerilimi', 'U1.p1', output(220), 'yük akımı 20 mA’e çıktı; gerilim yalnızca pilin iç direnci kadar değişir', { ...when('R3 = 220 Ω iken', { R3: { resistance: 220 } }), tolerance: 0.002 }),
      ];
    })(),
  },
  {
    id: 'opamp-evirmeyen-yukseltec',
    title: 'Evirmeyen Yükselteç',
    category: CATEGORY,
    level: 2,
    topics: ['işlemsel yükselteç', 'evirmeyen yükselteç', 'kazanç', 'geri besleme', 'doyum', 'lm358'],
    summary: 'Kazanç iki dirençle belirlenir: A = 1 + R2 / R1 = 3,2. Çıkış besleme sınırına dayanınca kırpılır.',
    explanation: [
      'Giriş evirmeyen (+) uca uygulanır. Çıkışın R1 ve R2 ile bölünmüş kısmı eviren (−) uca geri verilir. Yükselteç iki girişini eşitlemeye çalışır: V_giriş = V_çıkış · R1 / (R1 + R2). Buradan kazanç A = 1 + R2 / R1 bulunur ve yalnızca dirençlere bağlıdır.',
      'Çıkış besleme gerilimini aşamaz. LM358 tek beslemede çıkışını toprağa kadar indirebilir ama artı beslemeye en çok 1,5 V yaklaşabilir. 9 V’luk pille çıkış en fazla yaklaşık 7,5 V olur; giriş 2,34 V’u geçtiğinde yükselteç doyar ve geri besleme artık girişleri eşitleyemez.',
    ],
    tryIt: ['Mili çevirin: çıkış girişin 3,2 katını izler, 7,5 V’ta takılır.', 'R2’yi 100 kΩ yapın: kazanç 11 olur.'],
    parts: { BT1: battery9(), RV1: pot(10_000, 0.1), U1: lm358(), R1: r(10_000), R2: r(22_000) },
    nets: {
      ARTI: ['BT1.pos', 'RV1.p3', 'U1.p8'],
      GIRIS: ['RV1.p2', 'U1.p3'],
      GERIBESLEME: ['U1.p2', 'R1.1', 'R2.1'],
      CIKIS: ['U1.p1', 'R2.2'],
      BOS: ['U1.p6', 'U1.p7'],
      EKSI: ['BT1.neg', 'RV1.p1', 'R1.2', 'U1.p4', 'U1.p5'],
    },
    ground: 'BT1.neg',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    analysis: { type: 'interactive' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'U1.p1', minus: 'BT1.neg' } },
    checks: (() => {
      // V_t = 9 V − R_iç · (I_pot + 2 · I_q + V_çıkış / 32 kΩ), V_çıkış = 3,2 · position · V_t
      const linear = (position: number): number => {
        const terminal = (9 - RI * 2 * LM358.quiescent) / (1 + RI / 10_000 + (RI * 3.2 * position) / 32_000);
        return 3.2 * position * terminal;
      };
      const tenth = when('sürgü %10 konumundayken', { RV1: { position: 0.1 } });
      const half = when('sürgü ortadayken', { RV1: { position: 0.5 } });
      return [
        volt('Çıkış gerilimi', 'U1.p1', linear(0.1), 'V_çıkış = (1 + R2 / R1) · V_giriş = 3,2 · 0,9 V', { ...tenth, tolerance: 0.003 }),
        volt('Eviren giriş gerilimi', 'U1.p2', linear(0.1) / 3.2, 'V₋ = V₊: geri besleme girişleri eşitler', { ...tenth, tolerance: 0.003 }),
        volt('Çıkış gerilimi', 'U1.p1', linear(0.2), 'V_çıkış = 3,2 · 1,8 V', { ...when('sürgü %20 konumundayken', { RV1: { position: 0.2 } }), tolerance: 0.003 }),
        volt('Çıkış gerilimi', 'U1.p1', 9 - LM358.highDrop, 'doyum: V_çıkış ≈ V₊ − 1,5 V', { ...half, tolerance: 0.02 }),
        reports('Yükseltecin durumu', 'U1', 'a1.output', 'saturated-high', '3,2 · 4,5 V = 14,4 V > 7,5 V', half),
      ];
    })(),
  },
  {
    id: 'opamp-eviren-yukseltec',
    title: 'Eviren Yükselteç',
    category: CATEGORY,
    level: 2,
    topics: ['işlemsel yükselteç', 'eviren yükselteç', 'sanal toprak', 'simetrik besleme', 'lm741'],
    summary: 'Çıkış girişin −R2 / R1 katıdır: 1,5 V giriş, −7,05 V çıkış verir. Eviren giriş “sanal toprak”ta kalır.',
    explanation: [
      'Evirmeyen giriş toprağa bağlıdır; geri besleme eviren girişi de 0 V’ta tutar. Bu noktaya sanal toprak denir: gerilimi sıfırdır ama toprağa bağlı değildir. Giriş akımı I = V_giriş / R1 olur ve yükseltecin girişine akamadığı için tamamı R2’den geçer.',
      'Çıkış, bu akımı R2 üzerinden çekebilmek için V_çıkış = −I · R2 = −V_giriş · R2 / R1 değerini alır. Kazanç −4,7’dir; eksi işareti fazın ters döndüğünü gösterir. Negatif çıkış verebilmek için yükselteç simetrik kaynakla (±12 V) beslenir.',
      'Kaynak olarak iki laboratuvar güç kaynağı seri bağlanmış, ortak uçları toprak alınmıştır. LM741 için önerilen en düşük besleme ±10 V’tur.',
    ],
    tryIt: ['R2’yi 100 kΩ yapın: çıkış −15 V olmak ister ama yaklaşık −11 V’ta doyar.', 'Multimetreyle eviren girişi (2 numaralı bacak) ölçün: 0 V okursunuz.'],
    parts: { ...DUAL_SUPPLY, BT1: batteryAA(), U1: lm741(), R1: r(10_000), R2: r(47_000) },
    nets: { ...dualNets(['BT1.neg', 'U1.p3']), GIRIS: ['BT1.pos', 'R1.1'], TOPLAMA: ['R1.2', 'R2.1', 'U1.p2'], CIKIS: ['R2.2', 'U1.p6'] },
    ground: 'PS1.neg',
    rails: { minus: 'GND' },
    analysis: { type: 'interactive' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'U1.p6', minus: 'PS1.neg' } },
    checks: [
      volt('Çıkış gerilimi', 'U1.p6', (-1.5 * 47_000) / (10_000 + R_BATTERY_AA), 'V_çıkış = −V_giriş · R2 / R1 = −1,5 V · 4,7', { tolerance: 0.002 }),
      volt('Eviren giriş gerilimi (sanal toprak)', 'U1.p2', 0, 'V₋ = −V_çıkış / A₀ ≈ 35 µV', { tolerance: 0.0005, absolute: true }),
      amp('Giriş akımı', 'R1.1', 1.5 / (10_000 + R_BATTERY_AA), 'I = V_giriş / R1', { tolerance: 0.002 }),
      volt('Çıkış gerilimi', 'U1.p6', -(12 - LM741.drop), 'doyum: V_çıkış ≈ −(12 V − 1 V)', { ...when('R2 = 100 kΩ iken', { R2: { resistance: 100_000 } }), tolerance: 0.02 }),
    ],
  },
  {
    id: 'opamp-toplayici',
    title: 'Toplayıcı Yükselteç',
    category: CATEGORY,
    level: 3,
    topics: ['işlemsel yükselteç', 'toplayıcı', 'ağırlıklı toplam', 'sanal toprak', 'ses karıştırıcı'],
    summary: 'İki giriş gerilimi sanal toprakta akım olarak toplanır: V_çıkış = −(V1 · R3/R1 + V2 · R3/R2).',
    explanation: [
      'Eviren yükseltecin sanal toprak noktasına birden çok giriş direnci bağlanabilir. Her giriş, kendi direnciyle belirlenen akımı bu noktaya gönderir: I1 = V1 / R1, I2 = V2 / R2. Sanal toprak 0 V’ta olduğundan girişler birbirini etkilemez.',
      'Akımların toplamı geri besleme direncinden geçer: V_çıkış = −R3 · (I1 + I2). Giriş dirençleri farklı seçilerek her girişe ayrı ağırlık verilir. Burada 1,5 V’luk kalem pil 1, 3 V’luk düğme pil 10/22 ağırlığıyla toplanır.',
      'Ses karıştırıcıları (mikserler) ve sayısal–analog dönüştürücüler bu devreye dayanır.',
    ],
    tryIt: ['R2’yi 10 kΩ yapın: iki giriş eşit ağırlıkla toplanır, çıkış −4,5 V olur.'],
    parts: { ...DUAL_SUPPLY, BT1: batteryAA(), BT2: coinCell(), U1: lm741(), R1: r(10_000), R2: r(22_000), R3: r(10_000) },
    nets: {
      ...dualNets(['BT1.neg', 'BT2.neg', 'U1.p3']),
      V1: ['BT1.pos', 'R1.1'],
      V2: ['BT2.pos', 'R2.1'],
      TOPLAMA: ['R1.2', 'R2.2', 'R3.1', 'U1.p2'],
      CIKIS: ['R3.2', 'U1.p6'],
    },
    ground: 'PS1.neg',
    rails: { minus: 'GND' },
    analysis: { type: 'dc' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'U1.p6', minus: 'PS1.neg' } },
    checks: (() => {
      const first = 1.5 / (10_000 + R_BATTERY_AA);
      const second = 3 / (22_000 + R_COIN);
      return [
        amp('Birinci giriş akımı', 'R1.1', first, 'I1 = V1 / R1 = 150 µA', { tolerance: 0.002 }),
        amp('İkinci giriş akımı', 'R2.1', second, 'I2 = V2 / (R2 + R_iç) ≈ 136 µA', { tolerance: 0.002 }),
        amp('Geri besleme akımı', 'R3.1', first + second, 'I = I1 + I2', { tolerance: 0.002 }),
        volt('Çıkış gerilimi', 'U1.p6', -10_000 * (first + second), 'V_çıkış = −R3 · (I1 + I2) ≈ −2,86 V', { tolerance: 0.002 }),
      ];
    })(),
  },
  {
    id: 'opamp-fark-yukselteci',
    title: 'Fark Yükselteci',
    category: CATEGORY,
    level: 3,
    topics: ['işlemsel yükselteç', 'fark yükselteci', 'ortak işaret', 'ölçü yükselteci', 'köprü'],
    summary: 'Dört dirençli bağlantı iki girişin farkını yükseltir: V_çıkış = (R2 / R1) · (V2 − V1) = 3,3 V.',
    explanation: [
      'Bir giriş eviren, öteki evirmeyen uca uygulanır. Evirmeyen uçtaki bölücü (R3, R4) ile geri besleme ağı (R1, R2) aynı oranda seçildiğinde çıkış yalnızca iki girişin farkına bağlı olur: V_çıkış = (R2 / R1) · (V2 − V1).',
      'İki girişte ortak olan gerilim çıkışa yansımaz. Bu özellik, uzun kablolarla taşınan küçük sensör işaretlerini, iki iletkene birlikte binen parazitten ayırmak için kullanılır. Bastırmanın iyi olması dirençlerin eşleşmesine bağlıdır.',
    ],
    tryIt: ['Düğme pilin gerilimini 1,5 V yapın: iki giriş eşitlenir, çıkış sıfıra iner.'],
    parts: { ...DUAL_SUPPLY, BT1: batteryAA(), BT2: coinCell(), U1: lm741(), R1: r(10_000), R2: r(22_000), R3: r(10_000), R4: r(22_000) },
    nets: {
      ...dualNets(['BT1.neg', 'BT2.neg', 'R4.2']),
      V1: ['BT1.pos', 'R1.1'],
      V2: ['BT2.pos', 'R3.1'],
      EVIREN: ['R1.2', 'R2.1', 'U1.p2'],
      EVIRMEYEN: ['R3.2', 'R4.1', 'U1.p3'],
      CIKIS: ['R2.2', 'U1.p6'],
    },
    ground: 'PS1.neg',
    rails: { minus: 'GND' },
    analysis: { type: 'dc' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'U1.p6', minus: 'PS1.neg' } },
    checks: (() => {
      const output = (first: number, second: number): number => {
        const plus = (second * 22_000) / (10_000 + 22_000 + R_COIN);
        const ratio = 22_000 / (10_000 + R_BATTERY_AA);
        return plus * (1 + ratio) - first * ratio;
      };
      return [
        volt('Çıkış gerilimi', 'U1.p6', output(1.5, 3), 'V_çıkış = (R2 / R1) · (V2 − V1) = 2,2 · 1,5 V', { tolerance: 0.003 }),
        volt('Evirmeyen giriş gerilimi', 'U1.p3', (3 * 22_000) / (32_000 + R_COIN), 'V₊ = V2 · R4 / (R3 + R4)', { tolerance: 0.002 }),
        volt('Çıkış gerilimi', 'U1.p6', output(1.5, 1.5), 'V1 = V2: ortak gerilim çıkışa geçmez', { ...when('iki giriş de 1,5 V iken', { BT2: { voltage: 1.5 } }), tolerance: 0.005, absolute: true }),
      ];
    })(),
  },
  {
    id: 'karsilastirici-lm393',
    title: 'Gerilim Karşılaştırıcı',
    category: CATEGORY,
    level: 2,
    topics: ['karşılaştırıcı', 'lm393', 'açık kolektör', 'referans gerilimi', 'eşik'],
    summary: 'LM393 giriş gerilimini 4,5 V’luk referansla karşılaştırır: giriş referansı geçince LED yanar.',
    explanation: [
      'Karşılaştırıcı, geri beslemesiz çalışan bir yükselteçtir: iki girişinden hangisi büyükse çıkışı ona göre bir uca gider. Burada referans, iki eşit dirençle pil geriliminin yarısına ayarlanmıştır; giriş potansiyometreden gelir.',
      'LM393’ün çıkışı açık kolektörlüdür: içeride yalnızca toprağa çeken bir transistör vardır. Eviren giriş evirmeyenden büyük olduğunda bu transistör iletir ve çıkışı toprağa çeker; aksi durumda çıkış boştadır. LED ve direnci bu yüzden artı hat ile çıkış arasına bağlanır.',
      'Açık kolektör çıkışın yararı, yükün yükselteçten farklı bir gerilimle beslenebilmesi ve birkaç çıkışın doğrudan birbirine bağlanabilmesidir.',
    ],
    tryIt: ['Mili yavaşça çevirin: LED, giriş 4,5 V’u geçtiği anda birden yanar.', 'R2’yi 4,7 kΩ yapın: eşik yaklaşık 2,9 V’a iner.'],
    parts: { BT1: battery9(), RV1: pot(10_000, 0.25), R1: r(10_000), R2: r(10_000), U1: lm393(), R3: r(1000), D1: led('red') },
    nets: {
      ARTI: ['BT1.pos', 'RV1.p3', 'R1.1', 'U1.p8', 'R3.1'],
      GIRIS: ['RV1.p2', 'U1.p2'],
      REFERANS: ['R1.2', 'R2.1', 'U1.p3'],
      LED: ['R3.2', 'D1.anode'],
      CIKIS: ['D1.cathode', 'U1.p1'],
      EKSI: ['BT1.neg', 'RV1.p1', 'R2.2', 'U1.p4', 'U1.p5', 'U1.p6'],
    },
    ground: 'BT1.neg',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    analysis: { type: 'interactive' },
    checks: (() => {
      const below = when('giriş 2,25 V iken (sürgü %25)', { RV1: { position: 0.25 } });
      const above = when('giriş 6,75 V iken (sürgü %75)', { RV1: { position: 0.75 } });
      // Output transistor: about 33 Ω when it conducts.
      const current = junctionLoopCurrent(9, 1000 + 33 + RI, LED_JUNCTION.red);
      return [
        amp('LED akımı', 'D1.anode', 0, 'V₋ < V₊: çıkış transistörü kesimde', { ...below, tolerance: 0.00001, absolute: true }),
        reports('LED', 'D1', 'lit', false, 'giriş referansın altında', below),
        amp('LED akımı', 'D1.anode', current, 'I = (9 V − V_LED) / (R3 + 33 Ω)', { ...above, tolerance: 0.03 }),
        volt('Çıkış gerilimi', 'U1.p1', current * 33, 'doyum: V_çıkış ≈ I · 33 Ω ≈ 0,24 V', { ...above, tolerance: 0.1 }),
        reports('LED', 'D1', 'lit', true, 'giriş referansın üstünde', above),
      ];
    })(),
  },
  {
    id: 'pencere-karsilastirici',
    title: 'Pencere Karşılaştırıcı',
    category: CATEGORY,
    level: 3,
    topics: ['karşılaştırıcı', 'pencere karşılaştırıcı', 'lm393', 'açık kolektör', 'gerilim izleme'],
    summary: 'İki karşılaştırıcı birlikte: LED yalnızca giriş 3 V ile 6 V arasındayken yanar.',
    explanation: [
      'Üç eşit direnç pil gerilimini üçe böler ve iki eşik üretir: 3 V ve 6 V. Birinci karşılaştırıcı girişin alt eşiğin üstünde, ikincisi üst eşiğin altında olup olmadığına bakar.',
      'İki açık kolektör çıkış doğrudan birbirine bağlanmıştır. Karşılaştırıcılardan herhangi biri çıkışını toprağa çekerse ortak hat 0’a iner; hat ancak ikisi de bıraktığında R4 üzerinden yükselir ve LED’i yakar. Bu bağlantıya kablolu VE denir ve yalnızca açık kolektör çıkışlarla yapılabilir.',
      'Pencere karşılaştırıcılar bir gerilimin izin verilen aralıkta kalıp kalmadığını denetler: pil gerilimi izleme, besleme gözetimi gibi.',
    ],
    tryIt: ['Mili baştan sona çevirin: LED yalnızca orta bölgede yanar.'],
    parts: { BT1: battery9(), RV1: pot(10_000, 0.5), R1: r(10_000), R2: r(10_000), R3: r(10_000), U1: lm393(), R4: r(1000), D1: led('green') },
    nets: {
      ARTI: ['BT1.pos', 'RV1.p3', 'R1.1', 'U1.p8', 'R4.1'],
      UST_ESIK: ['R1.2', 'R2.1', 'U1.p5'],
      ALT_ESIK: ['R2.2', 'R3.1', 'U1.p2'],
      GIRIS: ['RV1.p2', 'U1.p3', 'U1.p6'],
      CIKIS: ['R4.2', 'U1.p1', 'U1.p7', 'D1.anode'],
      EKSI: ['BT1.neg', 'RV1.p1', 'R3.2', 'U1.p4', 'D1.cathode'],
    },
    ground: 'BT1.neg',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    analysis: { type: 'interactive' },
    checks: (() => {
      const low = when('giriş 1,8 V iken (sürgü %20)', { RV1: { position: 0.2 } });
      const inside = when('giriş 4,5 V iken (sürgü ortada)', { RV1: { position: 0.5 } });
      const high = when('giriş 7,2 V iken (sürgü %80)', { RV1: { position: 0.8 } });
      return [
        reports('LED', 'D1', 'lit', false, 'giriş alt eşiğin (3 V) altında', low),
        volt('Alt eşik', 'U1.p2', 3, 'V_pil / 3', { ...inside, tolerance: 0.01 }),
        volt('Üst eşik', 'U1.p5', 6, '2 · V_pil / 3', { ...inside, tolerance: 0.01 }),
        reports('LED', 'D1', 'lit', true, '3 V < giriş < 6 V', inside),
        amp('LED akımı', 'D1.anode', junctionLoopCurrent(9, 1000 + RI, LED_JUNCTION.green), 'I = (9 V − V_LED) / R4', { ...inside, tolerance: 0.02 }),
        reports('LED', 'D1', 'lit', false, 'giriş üst eşiğin (6 V) üstünde', high),
      ];
    })(),
  },
  {
    id: 'led-seviye-gostergesi',
    title: 'LED’li Seviye Göstergesi',
    category: CATEGORY,
    level: 3,
    topics: ['karşılaştırıcı', 'lm324', 'seviye göstergesi', 'direnç merdiveni', 'çubuk gösterge'],
    summary: 'Dört karşılaştırıcı ve direnç merdiveni: giriş gerilimi yükseldikçe LED’ler sırayla yanar.',
    explanation: [
      'Beş eşit direnç pil gerilimini beşe böler ve dört eşik üretir: 1,8 V, 3,6 V, 5,4 V ve 7,2 V. LM324’ün dört yükselteci karşılaştırıcı olarak kullanılır; her biri girişi kendi eşiğiyle karşılaştırır.',
      'Giriş bir eşiği geçtiğinde o yükseltecin çıkışı yükselir ve LED’ini yakar. Giriş arttıkça yanan LED sayısı artar; böylece gerilim bir çubuk gösterge gibi okunur. Ses düzeyi göstergeleri ve pil durum göstergeleri bu ilkeyle çalışır.',
      'İşlemsel yükselteç karşılaştırıcı olarak kullanılabilir ama gerçek karşılaştırıcılardan yavaştır; böyle yavaş değişen işaretlerde bu fark önem taşımaz.',
    ],
    tryIt: ['Etkileşimli simülasyonda mili çevirin ve LED’lerin sırayla yanışını izleyin.'],
    parts: {
      BT1: battery9(),
      RV1: pot(10_000, 0.5),
      R1: r(10_000),
      R2: r(10_000),
      R3: r(10_000),
      R4: r(10_000),
      R5: r(10_000),
      U1: lm324(),
      R6: r(1000),
      R7: r(1000),
      R8: r(1000),
      R9: r(1000),
      D1: led('green'),
      D2: led('green'),
      D3: led('yellow'),
      D4: led('red'),
    },
    nets: {
      ARTI: ['BT1.pos', 'RV1.p3', 'R1.1', 'U1.p4'],
      ESIK4: ['R1.2', 'R2.1', 'U1.p13'],
      ESIK3: ['R2.2', 'R3.1', 'U1.p9'],
      ESIK2: ['R3.2', 'R4.1', 'U1.p6'],
      ESIK1: ['R4.2', 'R5.1', 'U1.p2'],
      GIRIS: ['RV1.p2', 'U1.p3', 'U1.p5', 'U1.p10', 'U1.p12'],
      CIKIS1: ['U1.p1', 'R6.1'],
      CIKIS2: ['U1.p7', 'R7.1'],
      CIKIS3: ['U1.p8', 'R8.1'],
      CIKIS4: ['U1.p14', 'R9.1'],
      LED1: ['R6.2', 'D1.anode'],
      LED2: ['R7.2', 'D2.anode'],
      LED3: ['R8.2', 'D3.anode'],
      LED4: ['R9.2', 'D4.anode'],
      EKSI: ['BT1.neg', 'RV1.p1', 'R5.2', 'U1.p11', 'D1.cathode', 'D2.cathode', 'D3.cathode', 'D4.cathode'],
    },
    ground: 'BT1.neg',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    board: 'full',
    analysis: { type: 'interactive' },
    checks: (() => {
      const low = when('giriş 0,9 V iken (sürgü %10)', { RV1: { position: 0.1 } });
      const middle = when('giriş 4,5 V iken (sürgü ortada)', { RV1: { position: 0.5 } });
      const top = when('giriş 8,1 V iken (sürgü %90)', { RV1: { position: 0.9 } });
      return [
        reports('1. LED', 'D1', 'lit', false, 'giriş < 1,8 V', low),
        reports('1. LED', 'D1', 'lit', true, 'giriş > 1,8 V', middle),
        reports('2. LED', 'D2', 'lit', true, 'giriş > 3,6 V', middle),
        reports('3. LED', 'D3', 'lit', false, 'giriş < 5,4 V', middle),
        reports('4. LED', 'D4', 'lit', false, 'giriş < 7,2 V', middle),
        volt('İkinci eşik', 'U1.p6', (2 * 9) / 5, '2 · V_pil / 5 = 3,6 V', { ...middle, tolerance: 0.01 }),
        amp('1. LED akımı', 'D1.anode', junctionLoopCurrent(9 - RI * 0.0118 - LM358.highDrop, 1000 + LM358.outputResistance, LED_JUNCTION.green), 'I = (V_pil − 1,5 V − V_LED) / (R6 + 100 Ω); 100 Ω yükseltecin çıkış direncidir', { ...middle, tolerance: 0.02 }),
        reports('3. LED', 'D3', 'lit', true, 'giriş > 5,4 V', top),
        reports('4. LED', 'D4', 'lit', true, 'giriş > 7,2 V', top),
      ];
    })(),
  },
  {
    id: 'schmitt-tetikleyici',
    title: 'Schmitt Tetikleyici (Histerezisli Karşılaştırıcı)',
    category: CATEGORY,
    level: 3,
    topics: ['schmitt tetikleyici', 'histerezis', 'pozitif geri besleme', 'karşılaştırıcı', 'gürültü bağışıklığı'],
    summary: 'Pozitif geri besleme iki ayrı eşik yaratır: çıkış 5,47 V’ta düşer, 3,0 V’ta yeniden yükselir.',
    explanation: [
      'Çıkış bir dirençle evirmeyen girişe geri bağlanır. Bu pozitif geri besleme, eşiğin çıkışın durumuna göre kaymasına yol açar: çıkış yüksekken eşik yukarıda, alçakken aşağıdadır. Üç eşit dirençle eşikler V_üst = (V₊ + V_yüksek) / 3 ≈ 5,47 V ve V_alt = (V₊ + V_alçak) / 3 ≈ 3,0 V olur; burada V_yüksek ≈ 7,42 V, yük altındaki çıkış düzeyidir.',
      'Giriş üst eşiği geçince çıkış düşer; yeniden yükselmesi için girişin alt eşiğin altına inmesi gerekir. Aradaki 2,5 V’luk bölgeye histerezis denir. Tek eşikli bir karşılaştırıcı, eşik dolayında gezinen gürültülü bir işarette defalarca konum değiştirirdi; histerezis bunu önler.',
      'Giriş 0 V ile 9 V arasında salınan üçgen dalgadır. Çıkışın yüksek kalma oranı eşiklerden hesaplanabilir: D = (V_alt + V_üst) / (2 · 9 V) ≈ 0,47.',
    ],
    tryIt: ['R3’ü 470 kΩ yapın: geri besleme zayıflar, histerezis daralır.', 'Osiloskopta giriş ve çıkışı birlikte izleyin: çıkışın iki farklı giriş düzeyinde konum değiştirdiğini görürsünüz.'],
    parts: { BT1: battery9(), FG1: generator('triangle', 1, '10', 4.5, 4.5), U1: lm358(), R1: r(100_000), R2: r(100_000), R3: r(100_000), R4: r(10_000) },
    nets: {
      ARTI: ['BT1.pos', 'R1.1', 'U1.p8'],
      GIRIS: ['FG1.out', 'U1.p2'],
      ESIK: ['R1.2', 'R2.1', 'R3.1', 'U1.p3'],
      CIKIS: ['U1.p1', 'R3.2', 'R4.1'],
      BOS: ['U1.p6', 'U1.p7'],
      GND: ['BT1.neg', 'FG1.gnd', 'R2.2', 'R4.2', 'U1.p4', 'U1.p5'],
    },
    ground: 'BT1.neg',
    rails: { plus: 'ARTI', minus: 'GND' },
    analysis: { type: 'transient', stopTime: 0.5, timeStep: 0.0002 },
    instruments: { oscilloscope: ['FG1.out', 'U1.p1'] },
    checks: (() => {
      // High level under load: V = V₊ − 1,5 V − 100 Ω · (V / R4 + (V − V_üst) / R3), V_üst = (V₊ + V) / 3.
      const ro = LM358.outputResistance;
      const high = (9 - LM358.highDrop + (ro * 9) / (3 * 100_000)) / (1 + ro / 10_000 + (2 * ro) / (3 * 100_000));
      const upper = (9 + high) / 3;
      const lower = (9 + LM358.low) / 3;
      return [
        duty('Çıkışın yüksek kalma oranı', 'U1.p1', (lower + upper) / 18, 'D = (V_alt + V_üst) / (2 · 9 V); V_üst = (9 V + V_yüksek) / 3, V_alt = 9 V / 3', { tolerance: 0.01 }),
        extreme('Çıkışın yüksek düzeyi', 'max', 'U1.p1', high, 'V₊ − 1,5 V − 100 Ω · I_çıkış ≈ 7,42 V', { tolerance: 0.005 }),
        extreme('Çıkışın alçak düzeyi', 'min', 'U1.p1', LM358.low, 'V₋ + 20 mV', { tolerance: 0.05, absolute: true }),
        extreme('Üst eşik (evirmeyen girişin en yüksek değeri)', 'max', 'U1.p3', upper, 'V_üst = (V₊ + V_yüksek) / 3', { tolerance: 0.005 }),
        extreme('Alt eşik (evirmeyen girişin en düşük değeri)', 'min', 'U1.p3', lower, 'V_alt = (V₊ + V_alçak) / 3', { tolerance: 0.005 }),
        frequency('Çıkışın frekansı', 'U1.p1', 10, 'giriş frekansı: 10 Hz', { tolerance: 0.01 }),
      ];
    })(),
  },
  {
    id: 'opamp-gevseme-osilatoru',
    title: 'İşlemsel Yükselteçli Kare Dalga Üreteci',
    category: CATEGORY,
    level: 3,
    topics: ['osilatör', 'gevşeme osilatörü', 'kare dalga', 'schmitt tetikleyici', 'rc'],
    summary: 'Schmitt tetikleyici ile RC devresi birbirini sürer: devre yaklaşık 70 Hz’lik kare dalga üretir.',
    explanation: [
      'Kondansatör, çıkıştan R4 üzerinden dolar. Gerilimi üst eşiğe ulaştığında Schmitt tetikleyici çıkışını düşürür ve kondansatör aynı direnç üzerinden boşalmaya başlar; alt eşiğe indiğinde çıkış yeniden yükselir. Döngü kendiliğinden sürer.',
      'Kondansatör gerilimi iki eşik arasında (3,0 V ve 5,5 V) üstel parçalarla gidip gelir. Dolma süresi t₁ = R·C · ln((V_yüksek − V_alt) / (V_yüksek − V_üst)), boşalma süresi t₂ = R·C · ln((V_üst − V_alçak) / (V_alt − V_alçak)) ile bulunur. Çıkışın yüksek düzeyi 7,5 V, alçak düzeyi 0 V olduğundan iki süre eşit değildir.',
    ],
    tryIt: ['C1’i 10 nF yapın: frekans on katına çıkar.', 'Osiloskopta çıkışı ve kondansatör gerilimini birlikte izleyin.'],
    parts: { BT1: battery9(), U1: lm358(), R1: r(100_000), R2: r(100_000), R3: r(100_000), R4: r(100_000), C1: cFilm(100e-9) },
    nets: {
      ARTI: ['BT1.pos', 'R1.1', 'U1.p8'],
      ESIK: ['R1.2', 'R2.1', 'R3.1', 'U1.p3'],
      CIKIS: ['U1.p1', 'R3.2', 'R4.1'],
      ZAMAN: ['R4.2', 'C1.1', 'U1.p2'],
      BOS: ['U1.p6', 'U1.p7'],
      EKSI: ['BT1.neg', 'R2.2', 'C1.2', 'U1.p4', 'U1.p5'],
    },
    ground: 'BT1.neg',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    analysis: { type: 'transient', stopTime: 0.2, timeStep: 0.00005, start: 'zero-state' },
    instruments: { oscilloscope: ['U1.p1', 'C1.1'] },
    checks: (() => {
      const high = 9 - LM358.highDrop;
      const upper = (9 + high) / 3;
      const lower = (9 + LM358.low) / 3;
      const rc = 100_000 * 100e-9;
      const charge = rc * Math.log((high - lower) / (high - upper));
      const discharge = rc * Math.log((upper - LM358.low) / (lower - LM358.low));
      return [
        frequency('Salınım frekansı', 'U1.p1', 1 / (charge + discharge), 'T = t₁ + t₂ ≈ 1,42 · R4 · C1', { from: 0.05, tolerance: 0.02 }),
        duty('Çıkışın yüksek kalma oranı', 'U1.p1', charge / (charge + discharge), 'D = t₁ / (t₁ + t₂)', { from: 0.05, tolerance: 0.02 }),
        extreme('Kondansatör geriliminin en yüksek değeri', 'max', 'C1.1', upper, 'üst eşik: (V₊ + V_yüksek) / 3', { from: 0.05, tolerance: 0.02 }),
        extreme('Kondansatör geriliminin en düşük değeri', 'min', 'C1.1', lower, 'alt eşik: (V₊ + V_alçak) / 3', { from: 0.05, tolerance: 0.02 }),
      ];
    })(),
  },
  {
    id: 'opamp-integrator',
    title: 'İntegral Alıcı',
    category: CATEGORY,
    level: 3,
    topics: ['integral alıcı', 'integratör', 'üçgen dalga', 'işlemsel yükselteç', 'lm741'],
    summary: 'Geri beslemedeki kondansatör giriş akımını biriktirir: kare dalga girişten üçgen dalga elde edilir.',
    explanation: [
      'Eviren yükselteçte geri besleme direncinin yerine kondansatör konur. Giriş akımı I = V_giriş / R1 sanal toprak üzerinden kondansatöre akar ve onu sabit hızla doldurur: çıkış gerilimi, girişin zamana göre integraliyle orantılı olarak değişir: dV_çıkış / dt = −V_giriş / (R1 · C1).',
      'Kare dalganın her yarı periyodunda giriş sabittir, çıkış ise düz bir rampa çizer; sonuç üçgen dalgadır. Tepeden tepeye genlik ΔV = V_giriş · (T/2) / (R1 · C1) ≈ 1 V olur.',
      'İdeal integral alıcı, girişteki en küçük doğru gerilimi de biriktirir ve çıkışı zamanla besleme sınırına kayar. R2 bunu önler: çok alçak frekanslarda kazancı R2 / R1 ile sınırlar. Bu yüzden rampalar çok hafifçe eğridir.',
    ],
    tryIt: ['Üretecin dalga biçimini sinüs yapın: çıkış 90° kaymış bir sinüs olur.', 'Frekansı iki katına çıkarın: üçgenin genliği yarıya iner.'],
    parts: { ...DUAL_SUPPLY, FG1: generator('square', 5, '100', 1), U1: lm741(), R1: r(10_000), C1: cFilm(100e-9), R2: r(100_000) },
    nets: {
      ...dualNets(['FG1.gnd', 'U1.p3']),
      GIRIS: ['FG1.out', 'R1.1'],
      TOPLAMA: ['R1.2', 'C1.1', 'R2.1', 'U1.p2'],
      CIKIS: ['C1.2', 'R2.2', 'U1.p6'],
    },
    ground: 'PS1.neg',
    rails: { minus: 'GND' },
    analysis: { type: 'transient', stopTime: 0.1, timeStep: 0.000005, start: 'zero-state' },
    instruments: { oscilloscope: ['FG1.out', 'U1.p6'] },
    checks: [
      extreme('Üçgen dalganın tepeden tepeye genliği', 'peak-to-peak', 'U1.p6', 2 * ((1 * 100_000) / (10_000 + RG)) * Math.tanh(0.002 / (4 * 100_000 * 100e-9)), 'ΔV = 2 · V · (R2 / R1′) · tanh(T / (4 · R2 · C1)) ≈ V · (T/2) / (R1′ · C1); R1′ = R1 + 50 Ω', { from: 0.06, tolerance: 0.01 }),
      extreme('Çıkışın ortalama değeri', 'mean', 'U1.p6', 0, 'giriş simetrik: çıkış sıfır çevresinde salınır', { from: 0.06, tolerance: 0.02, absolute: true }),
      frequency('Çıkışın frekansı', 'U1.p6', 500, 'f = 500 Hz', { from: 0.06, tolerance: 0.005 }),
    ],
  },
  {
    id: 'opamp-turev-alici',
    title: 'Türev Alıcı',
    category: CATEGORY,
    level: 3,
    topics: ['türev alıcı', 'diferansiyatör', 'kare dalga', 'işlemsel yükselteç', 'eğim'],
    summary: 'Girişteki kondansatör yalnızca değişimi geçirir: üçgen dalga girişten ±2 V’luk kare dalga elde edilir.',
    explanation: [
      'Kondansatörden geçen akım, uçlarındaki gerilimin değişim hızıyla orantılıdır: I = C · dV/dt. Bu akım geri besleme direncinden geçerek çıkışı oluşturur: V_çıkış = −R2 · C1 · dV_giriş / dt.',
      'Üçgen dalganın eğimi her yarı periyotta sabittir: 1 V tepe değerli 500 Hz’lik üçgende 4 · 1 V · 500 Hz = 2000 V/s. Çıkış bu yüzden ∓R2 · C1 · 2000 V/s = ∓2 V düzeylerinde bir kare dalgadır; eğim işaret değiştirdiğinde çıkış sıçrar.',
      'Kondansatöre seri R1, yüksek frekanslardaki kazancı sınırlar. Bu direnç olmasaydı devre girişteki gürültüyü aşırı yükseltir ve kendi kendine salınıma yatkın olurdu.',
    ],
    tryIt: ['Üretecin dalga biçimini kare yapın: çıkışta yalnızca kenarlarda kısa iğne darbeler görülür.'],
    parts: { ...DUAL_SUPPLY, FG1: generator('triangle', 5, '100', 1), U1: lm741(), R1: r(470), C1: cFilm(100e-9), R2: r(10_000) },
    nets: {
      ...dualNets(['FG1.gnd', 'U1.p3']),
      GIRIS: ['FG1.out', 'R1.1'],
      ARA: ['R1.2', 'C1.1'],
      TOPLAMA: ['C1.2', 'R2.1', 'U1.p2'],
      CIKIS: ['R2.2', 'U1.p6'],
    },
    ground: 'PS1.neg',
    rails: { minus: 'GND' },
    analysis: { type: 'transient', stopTime: 0.01, timeStep: 0.000002 },
    instruments: { oscilloscope: ['FG1.out', 'U1.p6'] },
    checks: [
      volt('Çıkış, giriş yükselirken (t = 2,4 ms)', 'U1.p6', -10_000 * 100e-9 * 2000, 'V = −R2 · C1 · (+2000 V/s)', { at: 0.0024, tolerance: 0.02 }),
      volt('Çıkış, giriş düşerken (t = 3,4 ms)', 'U1.p6', 10_000 * 100e-9 * 2000, 'V = −R2 · C1 · (−2000 V/s)', { at: 0.0034, tolerance: 0.02 }),
      frequency('Çıkışın frekansı', 'U1.p6', 500, 'f = 500 Hz', { tolerance: 0.005 }),
    ],
  },
  {
    id: 'aktif-alcak-geciren-suzgec',
    title: 'Aktif Alçak Geçiren Süzgeç',
    category: CATEGORY,
    level: 3,
    topics: ['aktif süzgeç', 'alçak geçiren', 'işlemsel yükselteç', 'kesim frekansı', 'kazançlı süzgeç'],
    summary: 'Eviren yükseltecin geri besleme direncine paralel kondansatör: 2,2 kat kazanç ve 723 Hz kesim frekansı.',
    explanation: [
      'Alçak frekanslarda kondansatör açık devre gibidir ve devre, kazancı R2 / R1 = 2,2 olan eviren bir yükselteçtir. Frekans yükseldikçe kondansatörün reaktansı azalır, geri besleme kolunun empedansı düşer ve kazanç azalır.',
      'Kesim frekansı geri besleme kolundaki RC ile belirlenir: f_c = 1 / (2π · R2 · C1) ≈ 723 Hz. Pasif RC süzgeçten farkı, hem kazanç sağlaması hem de çıkışına bağlanan yükten etkilenmemesidir: yükselteç çıkışı tamponlar.',
    ],
    tryIt: ['AC taramasını çalıştırın: alçak frekansta kazanç 2,2’dir, kesimden sonra frekans on kat artınca on kat düşer.', 'C1’i 100 nF yapın: kesim frekansı 72 Hz’e iner.'],
    parts: { ...DUAL_SUPPLY, FG1: generator('sine', 1, '1000', 1), U1: lm741(), R1: r(10_000), R2: r(22_000), C1: c(10e-9) },
    nets: {
      ...dualNets(['FG1.gnd', 'U1.p3']),
      GIRIS: ['FG1.out', 'R1.1'],
      TOPLAMA: ['R1.2', 'R2.1', 'C1.1', 'U1.p2'],
      CIKIS: ['R2.2', 'C1.2', 'U1.p6'],
    },
    ground: 'PS1.neg',
    rails: { minus: 'GND' },
    analysis: { type: 'ac', from: 10, to: 100_000, pointsPerDecade: 20, input: 'FG1', output: 'U1.p6' },
    instruments: { oscilloscope: ['FG1.out', 'U1.p6'] },
    checks: (() => {
      const fc = 1 / (TAU * 22_000 * 10e-9);
      const h = (f: number): number => 22_000 / (10_000 + RG) / Math.hypot(1, f / fc);
      return [
        gain('Kazanç, 50 Hz', 50, h(50), 'geçirme bandı: |A| = R2 / (R1 + 50 Ω) ≈ 2,19', 0.01),
        gain('Kazanç, kesim frekansı (723 Hz)', fc, h(fc), '|A| = 2,19 / √2', 0.01),
        gain('Kazanç, 5 kHz', 5000, h(5000), '|A| = 2,19 / √(1 + (f / f_c)²)', 0.02),
      ];
    })(),
  },
  {
    id: 'sallen-key-alcak-geciren',
    title: 'Sallen–Key Alçak Geçiren Süzgeç',
    category: CATEGORY,
    level: 3,
    topics: ['aktif süzgeç', 'sallen-key', 'ikinci derece', 'butterworth', 'alçak geçiren'],
    summary: 'Tek yükselteç, iki direnç ve iki kondansatörle ikinci dereceden süzgeç: 1,07 kHz’in üstü −40 dB/dekat eğimle bastırılır.',
    explanation: [
      'Sallen–Key yapısında yükselteç gerilim izleyici olarak çalışır. C1 çıkıştan ara düğüme geri bağlanmıştır; köşe frekansı dolayında bu geri besleme çıkışı destekler ve iki kademeli pasif RC süzgecin yumuşak köşesini keskinleştirir.',
      'Köşe frekansı f₀ = 1 / (2π · R · √(C1 · C2)) ≈ 1,07 kHz, kalite katsayısı Q = √(C1 / C2) / 2 ≈ 0,74’tür. Q = 0,707 seçildiğinde geçirme bandı en düz olan Butterworth yanıtı elde edilir; standart 22 nF ve 10 nF değerleri buna çok yakındır. Köşe frekansında kazanç Q’ya eşittir.',
    ],
    tryIt: ['C1’i 100 nF yapın: Q yükselir ve köşe frekansında tepe oluşur.', 'Sonucu “İki Kademeli RC Alçak Geçiren Süzgeç” devresiyle karşılaştırın.'],
    parts: { ...DUAL_SUPPLY, FG1: generator('sine', 1, '1000', 1), U1: lm741(), R1: r(10_000), R2: r(10_000), C1: c(22e-9), C2: c(10e-9) },
    nets: {
      ...dualNets(['FG1.gnd', 'C2.2']),
      GIRIS: ['FG1.out', 'R1.1'],
      ARA: ['R1.2', 'R2.1', 'C1.1'],
      EVIRMEYEN: ['R2.2', 'C2.1', 'U1.p3'],
      CIKIS: ['U1.p6', 'U1.p2', 'C1.2'],
    },
    ground: 'PS1.neg',
    rails: { minus: 'GND' },
    analysis: { type: 'ac', from: 10, to: 100_000, pointsPerDecade: 20, input: 'FG1', output: 'U1.p6' },
    instruments: { oscilloscope: ['FG1.out', 'U1.p6'] },
    checks: (() => {
      const first = 10_000 + RG;
      const f0 = 1 / (TAU * Math.sqrt(first * 10_000 * 22e-9 * 10e-9));
      const h = (f: number): number => {
        const w = TAU * f;
        return 1 / Math.hypot(1 - w * w * first * 10_000 * 22e-9 * 10e-9, w * 10e-9 * (first + 10_000));
      };
      return [
        gain('Kazanç, 100 Hz', 100, h(100), 'geçirme bandı: |H| ≈ 1', 0.01),
        gain('Kazanç, köşe frekansı (1,07 kHz)', f0, h(f0), '|H(f₀)| = Q = √(R1′·R2·C1·C2) / (C2 · (R1′ + R2)) ≈ 0,74', 0.02),
        gain('Kazanç, 10 kHz', 10_000, h(10_000), '|H| ≈ (f₀ / f)²', 0.04),
      ];
    })(),
  },
  {
    id: 'kazanc-bant-genisligi',
    title: 'Kazanç–Bant Genişliği Çarpımı',
    category: CATEGORY,
    level: 3,
    topics: ['işlemsel yükselteç', 'bant genişliği', 'gbw', 'frekans tepkisi', 'açık çevrim kazancı'],
    summary: 'Kazancı 101 olan LM741 katı yalnızca yaklaşık 10 kHz’e kadar yükseltir: kazanç × bant genişliği ≈ 1 MHz.',
    explanation: [
      'İşlemsel yükseltecin açık çevrim kazancı frekansla azalır: LM741’de alçak frekansta 200 000 olan kazanç, 1 MHz’de 1’e iner. Bu iniş boyunca kazanç ile frekansın çarpımı sabittir ve kazanç–bant genişliği çarpımı (GBW) adını alır.',
      'Geri beslemeli katın bant genişliği, GBW’nin kapalı çevrim kazancına bölümüdür: 1 MHz / 101 ≈ 9,9 kHz. Bu frekansta kazanç 101 / √2 ≈ 71’e düşer. Aynı yükselteçle kazanç 11 seçilseydi bant genişliği 91 kHz olurdu.',
      'Yüksek kazanç ve geniş bant birlikte gerekiyorsa kazanç birkaç kata bölünür ya da GBW’si daha yüksek bir yükselteç seçilir.',
    ],
    tryIt: ['R2’yi 10 kΩ yapın (kazanç 11): AC taramasında bant genişliğinin yaklaşık 91 kHz’e çıktığını görün.'],
    parts: { ...DUAL_SUPPLY, FG1: generator('sine', 1, '1000', 0.01), U1: lm741(), R1: r(1000), R2: r(100_000) },
    nets: {
      ...dualNets(['FG1.gnd', 'R1.2']),
      GIRIS: ['FG1.out', 'U1.p3'],
      GERIBESLEME: ['U1.p2', 'R1.1', 'R2.1'],
      CIKIS: ['U1.p6', 'R2.2'],
    },
    ground: 'PS1.neg',
    rails: { minus: 'GND' },
    analysis: { type: 'ac', from: 10, to: 1_000_000, pointsPerDecade: 20, input: 'FG1', output: 'U1.p6' },
    instruments: { oscilloscope: ['FG1.out', 'U1.p6'] },
    checks: (() => {
      const beta = 1000 / 101_000;
      return [
        gain('Kazanç, 100 Hz', 100, closedLoop(beta, 100, LM741), 'A = 1 + R2 / R1 = 101', 0.01),
        gain('Kazanç, 9,9 kHz', LM741.gbw * beta, closedLoop(beta, LM741.gbw * beta, LM741), 'f = GBW / 101: A = 101 / √2', 0.02),
        gain('Kazanç, 100 kHz', 100_000, closedLoop(beta, 100_000, LM741), 'A ≈ GBW / f = 10', 0.02),
      ];
    })(),
  },
  {
    id: 'tek-beslemeli-ac-yukseltec',
    title: 'Tek Beslemeli AC Yükselteç',
    category: CATEGORY,
    level: 3,
    topics: ['işlemsel yükselteç', 'tek besleme', 'kutuplama', 'kuplaj kondansatörü', 'ses ön yükselteci', 'lm358'],
    summary: 'Giriş, pil geriliminin yarısına kutuplanır: tek pille çalışan kat alternatif işareti 11 kat yükseltir.',
    explanation: [
      'Tek beslemeyle çalışan yükselteç negatif gerilim üretemez; sıfır çevresinde salınan bir işareti olduğu gibi yükseltemez. Çözüm, çalışma noktasını beslemenin ortasına taşımaktır: R1 ve R2 evirmeyen girişi 4,5 V’a kutuplar, işaret C1 üzerinden bu düzeyin üzerine bindirilir.',
      'C2 doğru akımı geçirmediği için doğru gerilim kazancı 1’dir ve çıkış da 4,5 V’ta durur. İşaret frekanslarında C2 kısa devre gibidir; kazanç 1 + R4 / R3 = 11 olur. Çıkış, 4,5 V çevresinde yukarı ve aşağı salınabilir.',
      'Alt kesim frekansını giriş kuplajı (C1 ile 50 kΩ: 3,2 Hz) ve geri besleme kolu (C2 ile R3: 1,6 Hz) belirler; üst kesim frekansı GBW / 11 = 0,7 MHz / 11 ≈ 64 kHz’dir.',
    ],
    tryIt: ['AC taramasını çalıştırın: kazanç yaklaşık 10 Hz ile 30 kHz arasında düzdür.', 'DC çalışma noktasında çıkışı ölçün: 4,5 V.'],
    parts: { BT1: battery9(), FG1: generator('sine', 1, '1000', 0.1), C1: cFilm(1e-6), R1: r(100_000), R2: r(100_000), U1: lm358(), R3: r(10_000), C2: cPolar(10e-6, 0), R4: r(100_000) },
    nets: {
      GIRIS: ['FG1.out', 'C1.1'],
      EVIRMEYEN: ['C1.2', 'R1.2', 'R2.1', 'U1.p3'],
      ARTI: ['BT1.pos', 'R1.1', 'U1.p8'],
      GERIBESLEME: ['U1.p2', 'R3.1', 'R4.1'],
      KOPRU: ['R3.2', 'C2.pos'],
      CIKIS: ['U1.p1', 'R4.2'],
      BOS: ['U1.p6', 'U1.p7'],
      GND: ['BT1.neg', 'FG1.gnd', 'R2.2', 'C2.neg', 'U1.p4', 'U1.p5'],
    },
    ground: 'BT1.neg',
    rails: { plus: 'ARTI', minus: 'GND' },
    analysis: { type: 'ac', from: 1, to: 1_000_000, pointsPerDecade: 20, input: 'FG1', output: 'U1.p1' },
    instruments: { oscilloscope: ['FG1.out', 'U1.p1'] },
    checks: (() => {
      const h = (f: number): number => {
        const input = cx.abs(cx.div(cx.of(50_000), cx.add(cx.of(50_000 + RG), zc(f, 1e-6))));
        const lower = cx.add(cx.of(10_000), zc(f, 10e-6));
        const beta = cx.div(lower, cx.add(lower, cx.of(100_000)));
        return input * closedLoop(beta, f, LM358);
      };
      return [
        gain('Kazanç, 1 kHz', 1000, h(1000), 'orta bant: A = 1 + R4 / R3 = 11', 0.01),
        gain('Kazanç, 3,2 Hz', 3.2, h(3.2), 'alt kesim bölgesi: giriş kuplajı ve C2 birlikte', 0.02),
        gain('Kazanç, 64 kHz', LM358.gbw / 11, h(LM358.gbw / 11), 'f = GBW / 11: A ≈ 11 / √2', 0.02),
        volt('Çıkışın doğru gerilim düzeyi', 'U1.p1', (9 - RI * 2 * LM358.quiescent) / (1 + RI / 200_000) / 2, 'V = V_pil / 2', { analysis: { type: 'dc' }, tolerance: 0.003 }),
      ];
    })(),
  },
  {
    id: 'hassas-dogrultucu',
    title: 'Hassas Doğrultucu (Süper Diyot)',
    category: CATEGORY,
    level: 3,
    topics: ['hassas doğrultucu', 'süper diyot', 'işlemsel yükselteç', 'doğrultucu', 'küçük işaret'],
    summary: 'Diyot geri besleme döngüsünün içine alınır: 1 V’luk sinüs, diyot gerilimi kaybı olmadan doğrultulur.',
    explanation: [
      'Sıradan diyotlu doğrultucu, girişin ilk 0,6 V’unu diyoda kaptırır; 1 V tepe değerli bir işaretin ancak 0,4 V’u çıkışa ulaşır, 0,5 V’un altındaki işaretler ise hiç geçmez. Ölçü devrelerinde bu kabul edilemez.',
      'Burada diyot, yükseltecin çıkışı ile geri besleme noktası arasındadır. Giriş pozitifken yükselteç, çıkışını girişten bir diyot gerilimi kadar yukarıda tutar; geri besleme, diyodun katodundaki gerilimi girişe eşitler. Diyot gerilimi döngü kazancına bölünmüş olur ve fark edilmez.',
      'Giriş negatifken diyot tıkar, döngü açılır ve yükselteç eksi beslemeye doyar. Doyumdan çıkış zaman aldığı için bu basit devre yalnızca alçak frekanslarda iyi çalışır.',
    ],
    tryIt: ['Osiloskopta yükselteç çıkışını (6 numaralı bacak) izleyin: pozitif yarıda girişin 0,5 V üstünde, negatif yarıda −11 V’tadır.', 'Üretecin genliğini 0,1 V yapın: bu kadar küçük işaret bile doğrultulur.'],
    parts: { ...DUAL_SUPPLY, FG1: generator('sine', 1, '100', 1), U1: lm741(), D1: signalDiode(), R1: r(10_000) },
    nets: {
      ...dualNets(['FG1.gnd', 'R1.2']),
      GIRIS: ['FG1.out', 'U1.p3'],
      YUKSELTEC: ['U1.p6', 'D1.anode'],
      CIKIS: ['D1.cathode', 'U1.p2', 'R1.1'],
    },
    ground: 'PS1.neg',
    rails: { minus: 'GND' },
    analysis: { type: 'transient', stopTime: 0.03, timeStep: 0.00001 },
    instruments: { oscilloscope: ['FG1.out', 'R1.1'] },
    checks: [
      extreme('Çıkışın tepe değeri', 'max', 'R1.1', 1, 'V_çıkış = V_giriş: diyot gerilimi kaybı yok', { tolerance: 0.005 }),
      extreme('Çıkışın en düşük değeri', 'min', 'R1.1', 0, 'negatif yarı: diyot tıkamada', { tolerance: 0.005, absolute: true }),
      extreme('Yükselteç çıkışının tepe değeri', 'max', 'U1.p6', 1 + junctionVoltage(1 / 10_000, JUNCTION['1n4148']), 'V = V_giriş + V_D(100 µA) ≈ 1,48 V', { tolerance: 0.02 }),
      extreme('Yükselteç çıkışının en düşük değeri', 'min', 'U1.p6', -(12 - LM741.drop), 'döngü açık: eksi beslemeye doyum', { tolerance: 0.02 }),
    ],
  },
  {
    id: 'opamp-akim-kaynagi',
    title: 'Gerilim–Akım Dönüştürücü',
    category: CATEGORY,
    level: 3,
    topics: ['akım kaynağı', 'gerilim akım dönüştürücü', 'led sürücü', 'geri besleme', 'lm358'],
    summary: 'Yük geri besleme döngüsünün içindedir: LED akımı yalnızca referans gerilimi ile R3’e bağlıdır (8,2 mA).',
    explanation: [
      'Yükselteç, eviren girişini evirmeyen girişindeki referans gerilimine eşitler. Eviren giriş R3’ün üst ucuna bağlı olduğundan bu direncin üzerindeki gerilim referansa eşit olur ve içinden I = V_ref / R3 akımı geçer. Aynı akım LED’den de geçmek zorundadır.',
      'LED’in ileri gerilimi ne olursa olsun yükselteç, çıkış gerilimini bu akımı sağlayacak biçimde ayarlar. Kırmızı LED yerine ileri gerilimi 3,2 V olan mavi LED takıldığında çıkış gerilimi yükselir ama akım değişmez. Ön dirençli basit devrede akım yarıdan aza inerdi.',
    ],
    tryIt: ['D1’in ileri gerilimini 3,2 V yapın: akım aynı kalır, yükselteç çıkışı yaklaşık 1,2 V yükselir.', 'R3’ü 47 Ω yapın: akım iki katına çıkar.'],
    parts: { BT1: battery9(), R1: r(100_000), R2: r(10_000), U1: lm358(), D1: led('red'), R3: r(100) },
    nets: {
      ARTI: ['BT1.pos', 'R1.1', 'U1.p8'],
      REFERANS: ['R1.2', 'R2.1', 'U1.p3'],
      CIKIS: ['U1.p1', 'D1.anode'],
      ALGILAMA: ['D1.cathode', 'U1.p2', 'R3.1'],
      BOS: ['U1.p6', 'U1.p7'],
      EKSI: ['BT1.neg', 'R2.2', 'R3.2', 'U1.p4', 'U1.p5'],
    },
    ground: 'BT1.neg',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    analysis: { type: 'interactive' },
    checks: (() => {
      // V_ref = V_t · 10 / 110, I = V_ref / R3, V_t = 9 V − R_iç · (2 · I_q + I + V_t / 110 kΩ)
      const terminal = (9 - RI * 2 * LM358.quiescent) / (1 + RI / 110_000 + (RI * 10) / 110 / 100);
      const reference = (terminal * 10) / 110;
      const current = reference / 100;
      return [
        volt('Referans gerilimi', 'U1.p3', reference, 'V_ref = V_pil · R2 / (R1 + R2)', { tolerance: 0.003 }),
        amp('LED akımı', 'D1.anode', current, 'I = V_ref / R3', { tolerance: 0.005 }),
        volt('Yükselteç çıkış gerilimi', 'U1.p1', reference + junctionVoltage(current, LED_JUNCTION.red), 'V = V_ref + V_LED', { tolerance: 0.01 }),
        amp('LED akımı', 'D1.anode', current, 'LED değişse de I = V_ref / R3', { ...when('ileri gerilimi 3,2 V olan bir LED ile', { D1: { forwardVoltage: 3.2 } }), tolerance: 0.005 }),
      ];
    })(),
  },
];
