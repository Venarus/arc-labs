/** Temel DC devreleri: Ohm kanunu, seri ve paralel bağlantı, bölücüler, Kirchhoff kanunları, köprü ve eşdeğer devreler. */
import type { CircuitRecipe } from '../builder/types';
import { amp, par, reports, volt, when } from './helpers';
import { battery9, batteryAA, pot, r, R_BATTERY_9V, R_BATTERY_AA, toggle } from './parts';

const RI = R_BATTERY_9V;
const RA = R_BATTERY_AA;
const CATEGORY = 'temel-dc';

export const TEMEL_DC: CircuitRecipe[] = [
  {
    id: 'ohm-kanunu',
    title: 'Ohm Kanunu: Tek Dirençli Devre',
    category: CATEGORY,
    level: 1,
    topics: ['ohm kanunu', 'akım', 'gerilim', 'direnç'],
    summary: '9 V pile bağlı 1 kΩ direnç: akım I = V / R ile bulunur.',
    explanation: [
      'Bir direncin uçlarındaki gerilim ile içinden geçen akım doğru orantılıdır: V = I · R. Bu devrede 9 V’luk pil 1 kΩ’luk direnci besler.',
      'Gerçek bir pilin küçük bir iç direnci vardır (bu pilde 1,7 Ω). Akım bu yüzden 9 mA’in çok az altında kalır.',
    ],
    tryIt: ['R1 değerini 2,2 kΩ yapın: akım yaklaşık yarıya iner.', 'Simülasyon çalışma alanında multimetre R1 uçlarına bağlıdır; analizi çalıştırıp gerilimi okuyun.'],
    parts: { BT1: battery9(), R1: r(1000) },
    nets: { ARTI: ['BT1.pos', 'R1.1'], EKSI: ['BT1.neg', 'R1.2'] },
    ground: 'BT1.neg',
    analysis: { type: 'dc' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'R1.1', minus: 'R1.2' } },
    checks: [
      amp('Devre akımı', 'R1.1', 9 / (1000 + RI), 'I = V / (R1 + R_iç) = 9 V / 1001,7 Ω', { tolerance: 0.001 }),
      volt('R1 üzerindeki gerilim', 'R1.1', (9 * 1000) / (1000 + RI), 'V = I · R1', { minus: 'R1.2', tolerance: 0.001 }),
    ],
  },
  {
    id: 'direncte-guc',
    title: 'Dirençte Harcanan Güç',
    category: CATEGORY,
    level: 1,
    topics: ['güç', 'watt', 'ısı', 'ohm kanunu'],
    summary: '470 Ω direnç 9 V’ta yaklaşık 0,17 W harcar: P = V² / R = I² · R.',
    explanation: [
      'Dirençten geçen akım elektrik enerjisini ısıya çevirir. Harcanan güç P = V · I’dır; Ohm kanunuyla P = V² / R ya da P = I² · R biçiminde de yazılır.',
      'Dirençler taşıyabilecekleri güce göre seçilir. Buradaki direnç 1/4 W’lıktır; 0,17 W sınırın altındadır ama direnç elle hissedilecek kadar ısınır.',
    ],
    tryIt: ['R1’i 220 Ω yapın: güç 0,36 W’a çıkar ve 1/4 W’lık direncin sınırını aşar.'],
    parts: { BT1: battery9(), R1: r(470) },
    nets: { ARTI: ['BT1.pos', 'R1.1'], EKSI: ['BT1.neg', 'R1.2'] },
    ground: 'BT1.neg',
    analysis: { type: 'dc' },
    checks: [
      amp('Devre akımı', 'R1.1', 9 / (470 + RI), 'I = 9 V / (470 Ω + 1,7 Ω)', { tolerance: 0.001 }),
      reports('R1’de harcanan güç (W)', 'R1', 'power', (9 / (470 + RI)) ** 2 * 470, 'P = I² · R1', { tolerance: 0.002 }),
    ],
  },
  {
    id: 'seri-direncler',
    title: 'Seri Bağlı Dirençler',
    category: CATEGORY,
    level: 1,
    topics: ['seri bağlantı', 'eşdeğer direnç', 'kirchhoff gerilim kanunu'],
    summary: 'Üç direnç seri bağlanır: dirençler toplanır, akım hepsinde aynıdır, gerilim dirençlerle orantılı paylaşılır.',
    explanation: [
      'Seri bağlantıda akımın tek bir yolu vardır; bu yüzden bütün dirençlerden aynı akım geçer. Eşdeğer direnç R_eş = R1 + R2 + R3’tür.',
      'Kaynak gerilimi dirençler arasında değerleriyle orantılı paylaşılır ve parçaların toplamı kaynak gerilimine eşittir (Kirchhoff’un gerilim kanunu).',
    ],
    tryIt: ['R3’ü 10 kΩ yapın: gerilimin büyük bölümü R3 üzerine düşer.'],
    parts: { BT1: battery9(), R1: r(1000), R2: r(2200), R3: r(3300) },
    nets: { ARTI: ['BT1.pos', 'R1.1'], A: ['R1.2', 'R2.1'], B: ['R2.2', 'R3.1'], EKSI: ['R3.2', 'BT1.neg'] },
    ground: 'BT1.neg',
    analysis: { type: 'dc' },
    checks: [
      amp('Devre akımı', 'R1.1', 9 / (6500 + RI), 'I = 9 V / (1 kΩ + 2,2 kΩ + 3,3 kΩ)', { tolerance: 0.001 }),
      volt('R1 gerilimi', 'R1.1', (9 * 1000) / (6500 + RI), 'V1 = I · R1', { minus: 'R1.2', tolerance: 0.001 }),
      volt('R2 gerilimi', 'R2.1', (9 * 2200) / (6500 + RI), 'V2 = I · R2', { minus: 'R2.2', tolerance: 0.001 }),
      volt('R3 gerilimi', 'R3.1', (9 * 3300) / (6500 + RI), 'V3 = I · R3', { minus: 'R3.2', tolerance: 0.001 }),
    ],
  },
  {
    id: 'paralel-direncler',
    title: 'Paralel Bağlı Dirençler',
    category: CATEGORY,
    level: 1,
    topics: ['paralel bağlantı', 'eşdeğer direnç', 'kirchhoff akım kanunu'],
    summary: 'Üç direnç paralel bağlanır: gerilim hepsinde aynıdır, kol akımları toplanarak kaynak akımını verir.',
    explanation: [
      'Paralel bağlantıda her direncin iki ucu da aynı düğümlere bağlıdır; hepsinin üzerinde aynı gerilim vardır. Her kolun akımı kendi direnciyle belirlenir: I = V / R.',
      'Eşdeğer direnç 1/R_eş = 1/R1 + 1/R2 + 1/R3 ile bulunur ve en küçük dirençten de küçüktür. Kol akımlarının toplamı kaynaktan çekilen akıma eşittir (Kirchhoff’un akım kanunu).',
    ],
    tryIt: ['R3’ü devreden çıkarın: kaynak akımı o kolun akımı kadar azalır, öteki kollar değişmez.'],
    parts: { BT1: battery9(), R1: r(1000), R2: r(2200), R3: r(4700) },
    nets: { ARTI: ['BT1.pos', 'R1.1', 'R2.1', 'R3.1'], EKSI: ['BT1.neg', 'R1.2', 'R2.2', 'R3.2'] },
    ground: 'BT1.neg',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    analysis: { type: 'dc' },
    checks: (() => {
      const req = par(1000, 2200, 4700);
      const v = (9 * req) / (req + RI);
      return [
        volt('Kol gerilimi', 'R1.1', v, 'V = 9 V · R_eş / (R_eş + R_iç), R_eş = 599,8 Ω', { tolerance: 0.001 }),
        amp('R1 akımı', 'R1.1', v / 1000, 'I1 = V / R1', { tolerance: 0.001 }),
        amp('R2 akımı', 'R2.1', v / 2200, 'I2 = V / R2', { tolerance: 0.001 }),
        amp('R3 akımı', 'R3.1', v / 4700, 'I3 = V / R3', { tolerance: 0.001 }),
        amp('Kaynak akımı', 'BT1.pos', v / req, 'I = I1 + I2 + I3', { tolerance: 0.001 }),
      ];
    })(),
  },
  {
    id: 'seri-paralel-karisik',
    title: 'Karışık (Seri–Paralel) Devre',
    category: CATEGORY,
    level: 1,
    topics: ['karışık devre', 'eşdeğer direnç', 'indirgeme'],
    summary: 'R1, paralel bağlı R2 ve R3 grubuna seridir: önce paralel grup, sonra seri toplam hesaplanır.',
    explanation: [
      'Karışık devreler adım adım sadeleştirilir. Önce paralel kollar tek bir dirençle değiştirilir: R23 = R2 · R3 / (R2 + R3). Sonra bu direnç R1 ile seri toplanır.',
      'Toplam akım bulunduktan sonra geri dönülür: paralel grubun gerilimi V23 = I · R23’tür ve her kolun akımı bu gerilimden hesaplanır.',
    ],
    tryIt: ['R3’ü 470 Ω yapın: paralel grubun direnci düşer, R1 üzerindeki gerilim artar.'],
    parts: { BT1: battery9(), R1: r(470), R2: r(1000), R3: r(2200) },
    nets: { ARTI: ['BT1.pos', 'R1.1'], A: ['R1.2', 'R2.1', 'R3.1'], EKSI: ['BT1.neg', 'R2.2', 'R3.2'] },
    ground: 'BT1.neg',
    analysis: { type: 'dc' },
    checks: (() => {
      const r23 = par(1000, 2200);
      const i = 9 / (470 + r23 + RI);
      return [
        amp('Toplam akım', 'R1.1', i, 'I = 9 V / (R1 + R2 ∥ R3) = 9 V / (470 Ω + 687,5 Ω)', { tolerance: 0.001 }),
        volt('Paralel grubun gerilimi', 'R2.1', i * r23, 'V23 = I · (R2 ∥ R3)', { tolerance: 0.001 }),
        amp('R2 akımı', 'R2.1', (i * r23) / 1000, 'I2 = V23 / R2', { tolerance: 0.001 }),
        amp('R3 akımı', 'R3.1', (i * r23) / 2200, 'I3 = V23 / R3', { tolerance: 0.001 }),
      ];
    })(),
  },
  {
    id: 'gerilim-bolucu',
    title: 'Gerilim Bölücü',
    category: CATEGORY,
    level: 1,
    topics: ['gerilim bölücü', 'seri devre', 'referans gerilimi'],
    summary: 'İki seri direnç kaynak gerilimini böler: V_çıkış = V · R2 / (R1 + R2).',
    explanation: [
      'Seri bağlı iki dirençten alttakinin üzerindeki gerilim, kaynak geriliminin belli bir oranıdır. Bu oran yalnızca dirençlerin birbirine oranına bağlıdır.',
      'Gerilim bölücü; sensör okumada, referans gerilimi üretmede ve yüksek bir gerilimi ölçülebilir düzeye indirmede kullanılır. Çıkıştan akım çekilmediği sürece formül tam olarak geçerlidir.',
    ],
    tryIt: ['R1 ile R2’yi eşit yapın: çıkış tam olarak kaynak geriliminin yarısı olur.'],
    parts: { BT1: battery9(), R1: r(10_000), R2: r(4700) },
    nets: { ARTI: ['BT1.pos', 'R1.1'], CIKIS: ['R1.2', 'R2.1'], EKSI: ['R2.2', 'BT1.neg'] },
    ground: 'BT1.neg',
    analysis: { type: 'dc' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'R2.1', minus: 'R2.2' } },
    checks: [volt('Çıkış gerilimi', 'R2.1', (9 * 4700) / (14_700 + RI), 'V = 9 V · 4,7 kΩ / (10 kΩ + 4,7 kΩ)', { tolerance: 0.001 })],
  },
  {
    id: 'yuklu-gerilim-bolucu',
    title: 'Yük Altında Gerilim Bölücü',
    category: CATEGORY,
    level: 2,
    topics: ['gerilim bölücü', 'yük etkisi', 'paralel direnç'],
    summary: 'Bölücünün çıkışına bağlanan yük, alt dirence paralel gelir ve çıkış gerilimini düşürür.',
    explanation: [
      'Yüksüz bölücüde çıkış 9 V · 10 / (10 + 10) = 4,5 V olurdu. 10 kΩ’luk yük bağlanınca alt kol 10 kΩ ∥ 10 kΩ = 5 kΩ olur ve çıkış 3 V’a iner.',
      'Bu yüzden bölücü dirençleri, yük direncinden en az on kat küçük seçilir ya da çıkış bir tampon yükselteçle yalıtılır.',
    ],
    tryIt: ['SW1 anahtarını çevirerek yükü devreye alıp çıkarın ve çıkış gerilimini karşılaştırın.', 'R3’ü 100 kΩ yapın: yük etkisi küçülür.'],
    parts: { BT1: battery9(), R1: r(10_000), R2: r(10_000), R3: r(10_000), SW1: toggle('1') },
    nets: { ARTI: ['BT1.pos', 'R1.1'], CIKIS: ['R1.2', 'R2.1', 'SW1.p2'], YUK: ['SW1.p1', 'R3.1'], EKSI: ['R2.2', 'R3.2', 'BT1.neg'] },
    ground: 'BT1.neg',
    analysis: { type: 'interactive' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'R2.1', minus: 'R2.2' } },
    checks: [
      volt('Çıkış gerilimi', 'R2.1', (9 * 5000) / (15_000 + RI), 'V = 9 V · (R2 ∥ R3) / (R1 + R2 ∥ R3) = 9 V · 5 / 15', { ...when('yük bağlıyken', { SW1: { position: '1' } }), tolerance: 0.002 }),
      volt('Çıkış gerilimi', 'R2.1', (9 * 10_000) / (20_000 + RI), 'V = 9 V · R2 / (R1 + R2) = 4,5 V', { ...when('yük ayrıkken', { SW1: { position: '3' } }), tolerance: 0.002 }),
    ],
  },
  {
    id: 'potansiyometre-gerilim-bolucu',
    title: 'Potansiyometre ile Ayarlı Gerilim',
    category: CATEGORY,
    level: 1,
    topics: ['potansiyometre', 'gerilim bölücü', 'ayarlı gerilim', 'yük etkisi'],
    summary: '10 kΩ potansiyometrenin orta ucu, mil konumuna göre 0 V ile pil gerilimi arasında bir gerilim verir.',
    explanation: [
      'Potansiyometre, orta ucu (sürgü) dirençli yol üzerinde gezen üç uçlu bir dirençtir. İki dış uca gerilim uygulanırsa orta uç bir gerilim bölücünün çıkışı olur.',
      'Sürgü yolun ortasındayken iki parça eşittir ve yüksüz çıkış, kaynak geriliminin yarısıdır. Çıkışa bağlanan 100 kΩ yük, alt parçaya paralel gelir ve gerilimi çok az düşürür.',
    ],
    tryIt: ['Etkileşimli simülasyonda 3D görünümde potansiyometre milini çevirin ve çıkış gerilimini izleyin.', 'R1’i 1 kΩ yapın: yük etkisi belirginleşir, çıkış gerilimi düşer.'],
    parts: { BT1: battery9(), RV1: pot(10_000, 0.5), R1: r(100_000) },
    nets: { ARTI: ['BT1.pos', 'RV1.p3'], CIKIS: ['RV1.p2', 'R1.1'], EKSI: ['BT1.neg', 'RV1.p1', 'R1.2'] },
    ground: 'BT1.neg',
    analysis: { type: 'interactive' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'RV1.p2', minus: 'RV1.p1' } },
    checks: [
      volt('Orta uç gerilimi', 'RV1.p2', (9 * par(5000, 100_000)) / (5000 + par(5000, 100_000) + RI), 'V = 9 V · (5 kΩ ∥ 100 kΩ) / (5 kΩ + 5 kΩ ∥ 100 kΩ)', { ...when('sürgü ortadayken', { RV1: { position: 0.5 } }), tolerance: 0.003 }),
      volt('Orta uç gerilimi', 'RV1.p2', (9 * par(2500, 100_000)) / (7500 + par(2500, 100_000) + RI), 'V = 9 V · (2,5 kΩ ∥ 100 kΩ) / (7,5 kΩ + 2,5 kΩ ∥ 100 kΩ)', { ...when('sürgü çeyrek konumdayken', { RV1: { position: 0.25 } }), tolerance: 0.003 }),
    ],
  },
  {
    id: 'reosta-akim-ayari',
    title: 'Reosta ile Akım Ayarı',
    category: CATEGORY,
    level: 1,
    topics: ['reosta', 'potansiyometre', 'ayarlı direnç', 'akım sınırlama'],
    summary: 'Potansiyometrenin iki ucu kullanılarak ayarlı direnç (reosta) elde edilir ve devre akımı ayarlanır.',
    explanation: [
      'Potansiyometrenin bir dış ucu ile orta ucu arasındaki direnç, mil çevrildikçe sıfırdan tam değere kadar değişir. Bu bağlantıya reosta denir.',
      'Seri bağlı 1 kΩ koruma direnci, reosta sıfıra getirildiğinde bile akımı sınırlar: akım en çok 9 mA, en az 9 V / 11 kΩ ≈ 0,82 mA olur.',
    ],
    tryIt: ['Etkileşimli simülasyonda mili çevirin; akımın 0,8 mA ile 9 mA arasında değiştiğini görün.'],
    parts: { BT1: battery9(), RV1: pot(10_000, 0.5), R1: r(1000) },
    nets: { ARTI: ['BT1.pos', 'RV1.p1'], ARA: ['RV1.p2', 'R1.1'], EKSI: ['R1.2', 'BT1.neg'] },
    ground: 'BT1.neg',
    analysis: { type: 'interactive' },
    checks: [
      amp('Devre akımı', 'R1.1', 9 / (5000 + 1000 + RI), 'I = 9 V / (5 kΩ + 1 kΩ)', { ...when('sürgü ortadayken', { RV1: { position: 0.5 } }), tolerance: 0.003 }),
      amp('Devre akımı', 'R1.1', 9 / (10_000 + 1000 + RI), 'I = 9 V / (10 kΩ + 1 kΩ)', { ...when('reosta en büyük değerdeyken', { RV1: { position: 1 } }), tolerance: 0.003 }),
      amp('Devre akımı', 'R1.1', 9 / (1000 + RI), 'I = 9 V / 1 kΩ', { ...when('reosta sıfırdayken', { RV1: { position: 0 } }), tolerance: 0.003 }),
    ],
  },
  {
    id: 'akim-bolucu',
    title: 'Akım Bölücü',
    category: CATEGORY,
    level: 2,
    topics: ['akım bölücü', 'paralel devre', 'kirchhoff akım kanunu'],
    summary: 'Paralel iki kolda akım, dirençlerle ters orantılı paylaşılır: küçük dirençten büyük akım geçer.',
    explanation: [
      'Ortak bir akım iki paralel kola ayrıldığında her kolun payı, öteki kolun direnciyle orantılıdır: I1 = I · R2 / (R1 + R2).',
      'Seri bağlı R1 toplam akımı belirler; R2 = 1 kΩ ve R3 = 3,3 kΩ kolları bu akımı yaklaşık 3,3’e 1 oranında paylaşır.',
    ],
    tryIt: ['R3’ü R2’ye eşitleyin: akım iki kola eşit bölünür.'],
    parts: { BT1: battery9(), R1: r(1000), R2: r(1000), R3: r(3300) },
    nets: { ARTI: ['BT1.pos', 'R1.1'], DUGUM: ['R1.2', 'R2.1', 'R3.1'], EKSI: ['R2.2', 'R3.2', 'BT1.neg'] },
    ground: 'BT1.neg',
    analysis: { type: 'dc' },
    checks: (() => {
      const i = 9 / (1000 + par(1000, 3300) + RI);
      return [
        amp('Toplam akım', 'R1.1', i, 'I = 9 V / (R1 + R2 ∥ R3)', { tolerance: 0.001 }),
        amp('R2 kolunun akımı', 'R2.1', (i * 3300) / 4300, 'I2 = I · R3 / (R2 + R3)', { tolerance: 0.001 }),
        amp('R3 kolunun akımı', 'R3.1', (i * 1000) / 4300, 'I3 = I · R2 / (R2 + R3)', { tolerance: 0.001 }),
      ];
    })(),
  },
  {
    id: 'cok-kademeli-gerilim-bolucu',
    title: 'Çok Kademeli Gerilim Bölücü',
    category: CATEGORY,
    level: 1,
    topics: ['gerilim bölücü', 'seri devre', 'kademe'],
    summary: 'Dört eşit direnç 9 V’u dört eşit parçaya böler: düğümlerde 6,75 V, 4,5 V ve 2,25 V.',
    explanation: [
      'Eşit dirençlerden oluşan bir seri zincir, kaynak gerilimini eşit adımlara böler. Her düğümün gerilimi, altında kalan dirençlerin toplam dirence oranıyla bulunur.',
      'Bu yapı, karşılaştırıcılar için referans gerilimleri üretmekte ve analog–sayısal çeviricilerin iç yapısında kullanılır.',
    ],
    tryIt: ['Multimetrenin artı ucunu sırayla A, B ve C düğümlerine taşıyarak üç gerilimi ölçün.'],
    parts: { BT1: battery9(), R1: r(2200), R2: r(2200), R3: r(2200), R4: r(2200) },
    nets: { ARTI: ['BT1.pos', 'R1.1'], A: ['R1.2', 'R2.1'], B: ['R2.2', 'R3.1'], C: ['R3.2', 'R4.1'], EKSI: ['R4.2', 'BT1.neg'] },
    ground: 'BT1.neg',
    analysis: { type: 'dc' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'R2.1', minus: 'R4.2' } },
    checks: [
      volt('A düğümü', 'R2.1', (9 * 6600) / (8800 + RI), 'V_A = 9 V · 3/4', { tolerance: 0.001 }),
      volt('B düğümü', 'R3.1', (9 * 4400) / (8800 + RI), 'V_B = 9 V · 2/4', { tolerance: 0.001 }),
      volt('C düğümü', 'R4.1', (9 * 2200) / (8800 + RI), 'V_C = 9 V · 1/4', { tolerance: 0.001 }),
    ],
  },
  {
    id: 'wheatstone-koprusu-dengeli',
    title: 'Wheatstone Köprüsü (Dengeli)',
    category: CATEGORY,
    level: 2,
    topics: ['wheatstone köprüsü', 'köprü devresi', 'denge', 'direnç ölçme'],
    summary: 'Kolların direnç oranları eşit olduğunda köprünün orta uçları arasında gerilim kalmaz.',
    explanation: [
      'Wheatstone köprüsü iki gerilim bölücünün yan yana bağlanmasıdır. R1/R2 = R3/R4 olduğunda iki bölücünün çıkışı eşittir ve aralarına bağlanan dirençten akım geçmez; köprü dengededir.',
      'Denge koşulu kaynak geriliminden bağımsızdır. Bilinmeyen bir direnç, öteki üç direnç bilinerek ve köprü dengeye getirilerek çok hassas ölçülebilir.',
    ],
    tryIt: ['R4’ü 4,7 kΩ yapın: denge bozulur ve R5 üzerinden akım geçmeye başlar.'],
    parts: { BT1: battery9(), R1: r(1000), R2: r(2200), R3: r(1000), R4: r(2200), R5: r(10_000) },
    nets: { ARTI: ['BT1.pos', 'R1.1', 'R3.1'], A: ['R1.2', 'R2.1', 'R5.1'], B: ['R3.2', 'R4.1', 'R5.2'], EKSI: ['R2.2', 'R4.2', 'BT1.neg'] },
    ground: 'BT1.neg',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    analysis: { type: 'dc' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'R5.1', minus: 'R5.2' } },
    checks: [
      volt('Köprü gerilimi (A − B)', 'R5.1', 0, 'R1/R2 = R3/R4 → V_AB = 0', { minus: 'R5.2', tolerance: 1e-6, absolute: true }),
      amp('Köprü kolundan geçen akım', 'R5.1', 0, 'V_AB = 0 → I5 = 0', { tolerance: 1e-9, absolute: true }),
      volt('A düğümü', 'R1.2', (9 * 2200) / (3200 + 2 * RI), 'V_A = V · R2 / (R1 + R2)', { tolerance: 0.002 }),
    ],
  },
  {
    id: 'wheatstone-koprusu-dengesiz',
    title: 'Wheatstone Köprüsü (Dengesiz)',
    category: CATEGORY,
    level: 2,
    topics: ['wheatstone köprüsü', 'köprü devresi', 'fark gerilimi', 'sensör'],
    summary: 'Bir kolun direnci değişince köprünün orta uçları arasında, değişimle orantılı bir fark gerilimi oluşur.',
    explanation: [
      'Köprünün bir direnci ötekilerden farklı olduğunda iki bölücünün çıkışları ayrılır. Fark gerilimi V_AB = V · (R2/(R1+R2) − R4/(R3+R4)) ile bulunur.',
      'Sıcaklık, kuvvet ve ışık sensörleri çoğu kez bir köprünün koluna bağlanır: küçük direnç değişimleri, sıfır çevresinde okunabilen bir gerilime dönüşür.',
    ],
    tryIt: ['R4’ü 1 kΩ yapın: köprü dengeye gelir ve fark gerilimi sıfırlanır.'],
    parts: { BT1: battery9(), R1: r(1000), R2: r(1000), R3: r(1000), R4: r(1200) },
    nets: { ARTI: ['BT1.pos', 'R1.1', 'R3.1'], A: ['R1.2', 'R2.1'], B: ['R3.2', 'R4.1'], EKSI: ['R2.2', 'R4.2', 'BT1.neg'] },
    ground: 'BT1.neg',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    analysis: { type: 'dc' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'R4.1', minus: 'R2.1' } },
    checks: (() => {
      const v = (9 * par(2000, 2200)) / (par(2000, 2200) + RI);
      return [
        volt('A düğümü', 'R2.1', v / 2, 'V_A = V · R2 / (R1 + R2) = V / 2', { tolerance: 0.001 }),
        volt('B düğümü', 'R4.1', (v * 1200) / 2200, 'V_B = V · R4 / (R3 + R4)', { tolerance: 0.001 }),
        volt('Köprü fark gerilimi (B − A)', 'R4.1', v * (1200 / 2200 - 0.5), 'V_BA = V · (R4/(R3+R4) − 1/2)', { minus: 'R2.1', tolerance: 0.002 }),
      ];
    })(),
  },
  {
    id: 'thevenin-esdegeri',
    title: 'Thévenin Eşdeğeri',
    category: CATEGORY,
    level: 3,
    topics: ['thevenin', 'eşdeğer devre', 'yük', 'devre analizi'],
    summary: 'Gerilim bölücü, yükün gözünden tek bir kaynak (V_Th) ve tek bir seri dirençle (R_Th) aynı davranır.',
    explanation: [
      'Thévenin teoremine göre iki uçlu doğrusal bir devre, bir gerilim kaynağı ve ona seri bir dirençle değiştirilebilir. V_Th uçlar açıkken ölçülen gerilim, R_Th ise kaynaklar kısa devre edilince uçlardan görülen dirençtir.',
      'Burada V_Th = 9 V · 3,3 / (1 + 3,3) ≈ 6,9 V ve R_Th = 1 kΩ ∥ 3,3 kΩ ≈ 767 Ω’dur. Yük akımı doğrudan I = V_Th / (R_Th + R_yük) ile bulunur.',
    ],
    tryIt: ['R3’ü değiştirin ve her seferinde akımı V_Th / (R_Th + R3) ile hesaplayıp simülasyonla karşılaştırın.'],
    parts: { BT1: battery9(), R1: r(1000), R2: r(3300), R3: r(2200) },
    nets: { ARTI: ['BT1.pos', 'R1.1'], CIKIS: ['R1.2', 'R2.1', 'R3.1'], EKSI: ['R2.2', 'R3.2', 'BT1.neg'] },
    ground: 'BT1.neg',
    analysis: { type: 'dc' },
    checks: (() => {
      const vth = (9 * 3300) / (4300 + RI);
      const rth = par(1000 + RI, 3300);
      return [
        amp('Yük akımı', 'R3.1', vth / (rth + 2200), 'I = V_Th / (R_Th + R3) = 6,9 V / (767 Ω + 2,2 kΩ)', { tolerance: 0.001 }),
        volt('Yük gerilimi', 'R3.1', (vth * 2200) / (rth + 2200), 'V = V_Th · R3 / (R_Th + R3)', { tolerance: 0.001 }),
      ];
    })(),
  },
  {
    id: 'maksimum-guc-aktarimi',
    title: 'Maksimum Güç Aktarımı',
    category: CATEGORY,
    level: 3,
    topics: ['maksimum güç', 'iç direnç', 'yük uyumu', 'thevenin'],
    summary: 'Yük direnci kaynağın iç direncine eşit olduğunda yüke aktarılan güç en büyüktür.',
    explanation: [
      'İç direnci R_k olan bir kaynaktan yüke aktarılan güç P = V² · R_y / (R_k + R_y)² ile bulunur. Bu ifade R_y = R_k olduğunda en büyük değerini alır: P_maks = V² / (4 · R_k).',
      'Burada R1 kaynağın iç direncini temsil eder. Potansiyometre R1’e eşit değere (1 kΩ) ayarlandığında yük gerilimi kaynak geriliminin yarısıdır ve güç en büyüktür.',
    ],
    tryIt: ['Etkileşimli simülasyonda potansiyometreyi çevirin; yük gücünün 1 kΩ çevresinde en büyük olduğunu, iki yana doğru azaldığını gözleyin.'],
    parts: { BT1: battery9(), R1: r(1000), RV1: pot(2000, 0.5) },
    nets: { ARTI: ['BT1.pos', 'R1.1'], YUK: ['R1.2', 'RV1.p2'], EKSI: ['RV1.p1', 'BT1.neg'] },
    ground: 'BT1.neg',
    analysis: { type: 'interactive' },
    checks: [
      volt('Yük gerilimi', 'RV1.p2', (9 * 1000) / (2000 + RI), 'R_y = R_k → V_y = V / 2', { ...when('yük 1 kΩ iken', { RV1: { position: 0.5 } }), tolerance: 0.002 }),
      amp('Yük akımı', 'R1.1', 9 / (2000 + RI), 'I = 9 V / (1 kΩ + 1 kΩ); P = 20,2 mW', { ...when('yük 1 kΩ iken', { RV1: { position: 0.5 } }), tolerance: 0.002 }),
      amp('Yük akımı', 'R1.1', 9 / (1500 + RI), 'I = 9 V / (1 kΩ + 500 Ω); P = I² · 500 Ω = 18 mW', { ...when('yük 500 Ω iken', { RV1: { position: 0.25 } }), tolerance: 0.002 }),
      amp('Yük akımı', 'R1.1', 9 / (3000 + RI), 'I = 9 V / (1 kΩ + 2 kΩ); P = I² · 2 kΩ = 18 mW', { ...when('yük 2 kΩ iken', { RV1: { position: 1 } }), tolerance: 0.002 }),
    ],
  },
  {
    id: 'pil-ic-direnci',
    title: 'Pilin İç Direnci',
    category: CATEGORY,
    level: 2,
    topics: ['pil', 'iç direnç', 'uç gerilimi', 'yük'],
    summary: 'Yük akımı arttıkça pilin uç gerilimi düşer: V_uç = E − I · R_iç.',
    explanation: [
      'Her pilin bir iç direnci vardır. Yük akımı bu dirençten de geçer ve pilin içinde bir gerilim düşümü oluşur; uçlarda ölçülen gerilim, boştaki gerilimden bu kadar düşüktür.',
      'Yeni bir 9 V pilin iç direnci 2 Ω dolayındadır; pil eskidikçe büyür. Buradaki pil yıpranmış sayılmıştır (15 Ω): boşta 9 V gösterir, ama 330 Ω’luk yük bağlanınca uç gerilimi 8,6 V’a iner.',
    ],
    tryIt: ['Özellikler panelinden pilin iç direncini 1,7 Ω yapın (yeni pil): yük altındaki düşüş 0,05 V’un altına iner.', 'İç direnci 50 Ω yapın: pil yük altında 7,8 V’a çöker.'],
    parts: { BT1: { type: 'battery-9v', parameters: { voltage: 9, internalResistance: 15 } }, R1: r(330), SW1: toggle('1') },
    nets: { ARTI: ['BT1.pos', 'SW1.p2'], YUK: ['SW1.p1', 'R1.1'], EKSI: ['R1.2', 'BT1.neg'] },
    ground: 'BT1.neg',
    analysis: { type: 'interactive' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'BT1.pos', minus: 'BT1.neg' } },
    checks: [
      volt('Pil uç gerilimi', 'BT1.pos', (9 * 330) / 345, 'V = 9 V − I · 15 Ω, I = 9 V / 345 Ω = 26 mA', { ...when('yük bağlıyken', { SW1: { position: '1' } }), tolerance: 0.001 }),
      volt('Pil uç gerilimi', 'BT1.pos', 9, 'I = 0 → V = E = 9 V', { ...when('yük ayrıkken', { SW1: { position: '3' } }), tolerance: 0.001 }),
    ],
  },
  {
    id: 'seri-bagli-piller',
    title: 'Seri Bağlı Piller',
    category: CATEGORY,
    level: 1,
    topics: ['pil', 'seri bağlantı', 'gerilim toplama'],
    summary: 'İki 1,5 V kalem pil seri bağlanınca gerilimleri toplanır: 3 V.',
    explanation: [
      'Pillerin birinin artı ucu ötekinin eksi ucuna bağlandığında gerilimler toplanır. Akım kapasitesi değişmez; iç dirençler de toplanır.',
      'El fenerleri ve uzaktan kumandalar bu yüzden pilleri art arda dizer. Devrede 3 V’luk toplam gerilim 1 kΩ dirençten 3 mA geçirir.',
    ],
    tryIt: ['Pillerden birini ters çevirin: gerilimler birbirini götürür ve akım sıfıra iner.'],
    parts: { BT1: batteryAA(), BT2: batteryAA(), R1: r(1000) },
    nets: { ARTI: ['BT2.pos', 'R1.1'], ARA: ['BT1.pos', 'BT2.neg'], EKSI: ['BT1.neg', 'R1.2'] },
    ground: 'BT1.neg',
    analysis: { type: 'dc' },
    checks: [
      volt('Toplam gerilim', 'R1.1', (3 * 1000) / (1000 + 2 * RA), 'V = 1,5 V + 1,5 V', { tolerance: 0.001 }),
      amp('Devre akımı', 'R1.1', 3 / (1000 + 2 * RA), 'I = 3 V / 1 kΩ', { tolerance: 0.001 }),
    ],
  },
  {
    id: 'paralel-bagli-piller',
    title: 'Paralel Bağlı Piller',
    category: CATEGORY,
    level: 2,
    topics: ['pil', 'paralel bağlantı', 'akım paylaşımı', 'kapasite'],
    summary: 'İki eş pil paralel bağlanınca gerilim değişmez; yük akımı piller arasında eşit paylaşılır.',
    explanation: [
      'Aynı gerilimdeki piller artı uçları birlikte, eksi uçları birlikte bağlanırsa gerilim tek pilinkiyle aynı kalır. Her pil yük akımının yarısını verir; toplam kapasite iki katına çıkar ve eşdeğer iç direnç yarıya iner.',
      'Yalnızca aynı tür ve aynı doluluktaki piller paralel bağlanmalıdır; gerilimleri farklı piller arasında dolaşım akımı akar.',
    ],
    tryIt: ['Pillerden birinin gerilimini 1,2 V yapın: dolu pil, yükle birlikte zayıf pili de beslemeye başlar.'],
    parts: { BT1: batteryAA(), BT2: batteryAA(), R1: r(10) },
    nets: { ARTI: ['BT1.pos', 'BT2.pos', 'R1.1'], EKSI: ['BT1.neg', 'BT2.neg', 'R1.2'] },
    ground: 'BT1.neg',
    analysis: { type: 'dc' },
    checks: (() => {
      const i = 1.5 / (10 + RA / 2);
      return [
        amp('Yük akımı', 'R1.1', i, 'I = 1,5 V / (10 Ω + R_iç / 2)', { tolerance: 0.001 }),
        amp('BT1’in verdiği akım', 'BT1.pos', i / 2, 'I1 = I / 2', { tolerance: 0.001 }),
        amp('BT2’nin verdiği akım', 'BT2.pos', i / 2, 'I2 = I / 2', { tolerance: 0.001 }),
      ];
    })(),
  },
  {
    id: 'superpozisyon-iki-kaynak',
    title: 'Süperpozisyon: İki Kaynaklı Devre',
    category: CATEGORY,
    level: 3,
    topics: ['süperpozisyon', 'iki kaynak', 'düğüm gerilimi', 'devre analizi'],
    summary: 'İki kaynağın beslediği düğümün gerilimi, her kaynağın tek başına etkisinin toplamıdır.',
    explanation: [
      'Doğrusal devrelerde birden çok kaynağın etkisi ayrı ayrı hesaplanıp toplanabilir. Bir kaynağın etkisi bulunurken öteki kaynak kısa devre sayılır (iç direnci yerinde kalır).',
      'Orta düğüm için Millman bağıntısı aynı sonucu tek adımda verir: V = (V1/R1 + V2/R2) / (1/R1 + 1/R2 + 1/R3).',
    ],
    tryIt: ['BT2’nin gerilimini 0 V yapın ve düğüm gerilimini not edin; sonra BT1 için aynısını yapın. İki değerin toplamı ilk sonucu verir.'],
    parts: { BT1: battery9(), BT2: batteryAA(), R1: r(1000), R2: r(470), R3: r(2200) },
    nets: { V1: ['BT1.pos', 'R1.1'], V2: ['BT2.pos', 'R2.1'], DUGUM: ['R1.2', 'R2.2', 'R3.1'], EKSI: ['BT1.neg', 'BT2.neg', 'R3.2'] },
    ground: 'BT1.neg',
    analysis: { type: 'dc' },
    checks: (() => {
      const g1 = 1 / (1000 + RI);
      const g2 = 1 / (470 + RA);
      const g3 = 1 / 2200;
      const v = (9 * g1 + 1.5 * g2) / (g1 + g2 + g3);
      return [
        volt('Düğüm gerilimi', 'R3.1', v, 'V = (V1/R1 + V2/R2) / (1/R1 + 1/R2 + 1/R3)', { tolerance: 0.001 }),
        amp('R3 akımı', 'R3.1', v / 2200, 'I3 = V / R3', { tolerance: 0.001 }),
        amp('R2 akımı', 'R2.1', Math.abs(1.5 - v) * g2, 'I2 = (V − V2) / R2: 1,5 V’luk pil şarj yönünde akım alır', { tolerance: 0.002 }),
      ];
    })(),
  },
  {
    id: 'r-2r-merdiven',
    title: 'R–2R Merdiven Devresi (2 Bit DAC)',
    category: CATEGORY,
    level: 3,
    topics: ['r-2r', 'merdiven devresi', 'dac', 'sayısal analog çevirici'],
    summary: 'Yalnızca R ve 2R değerli dirençlerle kurulan merdiven, iki anahtarın konumunu dört basamaklı bir gerilime çevirir.',
    explanation: [
      'R–2R merdiveninde her anahtar kendi 2R direncini ya kaynak gerilimine ya da toprağa bağlar. Merdivenin her düğümünden bakıldığında direnç aynıdır; bu yüzden her bit, bir öncekinin yarısı kadar ağırlık taşır.',
      'Çıkış V = V_ref · (2·b1 + b0) / 4 olur: 00 → 0 V, 01 → V/4, 10 → V/2, 11 → 3V/4. Sayısal–analog çeviricilerin temel yapısı budur.',
    ],
    tryIt: ['Anahtarları dört birleşimde deneyin ve çıkışın eşit adımlarla arttığını görün.'],
    parts: { BT1: battery9(), SW1: toggle('3'), SW2: toggle('3'), R1: r(20_000), R2: r(20_000), R3: r(10_000), R4: r(20_000) },
    nets: {
      VREF: ['BT1.pos', 'SW1.p1', 'SW2.p1'],
      B0: ['SW1.p2', 'R2.1'],
      B1: ['SW2.p2', 'R4.1'],
      ALT: ['R1.1', 'R2.2', 'R3.1'],
      CIKIS: ['R3.2', 'R4.2'],
      EKSI: ['BT1.neg', 'R1.2', 'SW1.p3', 'SW2.p3'],
    },
    ground: 'BT1.neg',
    analysis: { type: 'interactive' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'R3.2', minus: 'R1.2' } },
    checks: [
      volt('Çıkış', 'R3.2', 0, 'kod 00 → 0 V', { ...when('b1 = 0, b0 = 0 iken', { SW1: { position: '3' }, SW2: { position: '3' } }), tolerance: 1e-4, absolute: true }),
      volt('Çıkış', 'R3.2', 9 / 4, 'kod 01 → V_ref / 4', { ...when('b1 = 0, b0 = 1 iken', { SW1: { position: '1' }, SW2: { position: '3' } }), tolerance: 0.002 }),
      volt('Çıkış', 'R3.2', 9 / 2, 'kod 10 → V_ref / 2', { ...when('b1 = 1, b0 = 0 iken', { SW1: { position: '3' }, SW2: { position: '1' } }), tolerance: 0.002 }),
      volt('Çıkış', 'R3.2', (9 * 3) / 4, 'kod 11 → 3 · V_ref / 4', { ...when('b1 = 1, b0 = 1 iken', { SW1: { position: '1' }, SW2: { position: '1' } }), tolerance: 0.002 }),
    ],
  },
  {
    id: 'yildiz-ucgen-donusumu',
    title: 'Yıldız–Üçgen Dönüşümü',
    category: CATEGORY,
    level: 3,
    topics: ['yıldız üçgen', 'delta', 'köprü devresi', 'eşdeğer direnç'],
    summary: 'Seri–paralel indirgenemeyen köprü devresinin eşdeğer direnci, üçgen kolu yıldıza çevrilerek bulunur.',
    explanation: [
      'Dengesiz bir köprüde hiçbir direnç çifti saf seri ya da saf paralel değildir. Üst üçgen (R1, R3, R5) eşdeğer yıldıza çevrilir: R_a = R1·R3 / (R1+R3+R5), R_b = R1·R5 / (…), R_c = R3·R5 / (…).',
      'Dönüşümden sonra devre sıradan bir seri–paralel devredir. Üç 1 kΩ’luk üçgen, üç 333 Ω’luk yıldıza eşdeğerdir; toplam direnç 333 + (333 + 1000) ∥ (333 + 2200) ≈ 1207 Ω bulunur.',
    ],
    tryIt: ['R4’ü 1 kΩ yapın: köprü dengelenir, R5’ten akım geçmez ve hesap sıradan seri–paralel indirgemeye döner.'],
    parts: { BT1: battery9(), R1: r(1000), R2: r(1000), R3: r(1000), R4: r(2200), R5: r(1000) },
    nets: { ARTI: ['BT1.pos', 'R1.1', 'R3.1'], A: ['R1.2', 'R2.1', 'R5.1'], B: ['R3.2', 'R4.1', 'R5.2'], EKSI: ['R2.2', 'R4.2', 'BT1.neg'] },
    ground: 'BT1.neg',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    analysis: { type: 'dc' },
    checks: (() => {
      const star = 1000 / 3;
      const total = star + par(star + 1000, star + 2200);
      const i = 9 / (total + RI);
      return [
        amp('Kaynak akımı', 'BT1.pos', i, 'I = 9 V / R_eş, R_eş = 333 Ω + (1333 Ω ∥ 2533 Ω) ≈ 1207 Ω', { tolerance: 0.001 }),
        volt('A düğümü', 'R2.1', ((i * par(star + 1000, star + 2200)) / (star + 1000)) * 1000, 'V_A = I_A · R2, I_A = I · 2533 / (1333 + 2533)', { tolerance: 0.001 }),
        volt('B düğümü', 'R4.1', ((i * par(star + 1000, star + 2200)) / (star + 2200)) * 2200, 'V_B = I_B · R4', { tolerance: 0.001 }),
      ];
    })(),
  },
];
