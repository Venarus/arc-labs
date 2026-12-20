/** Ölçme ve laboratuvar aletleri: multimetre, osiloskop, fonksiyon üreteci ve ayarlı güç kaynağı ile ölçme. */
import type { CircuitRecipe } from '../builder/types';
import { amp, JUNCTION, junctionLoopCurrent, junctionVoltage, LED_JUNCTION, par, reports, timeTo, volt, when } from './helpers';
import { battery9, c, diode, generator, led, multimeter, oscilloscope, r, R_BATTERY_9V, R_GENERATOR, rocker, rPower, supply } from './parts';

const CATEGORY = 'olcme';
const RI = R_BATTERY_9V;
const RG = R_GENERATOR;
/** The multimeter of the library: 10 MΩ between VΩ and COM in the voltage modes, a 0,1 Ω shunt between A and COM. */
const METER = { input: 10e6, shunt: 0.1, ohmsVoltage: 0.5, ohmsResistance: 1000, diodeVoltage: 2.8, diodeResistance: 2200, continuity: 50 };
/** Input resistance of a channel of the oscilloscope, ohms. */
const SCOPE = 1e6;
/** Contact resistance of the rocker switch, ohms. */
const CONTACT = 0.01;

/** A transient run long enough for the measuring window of the multimeter (0,2 s). */
const windowed = { type: 'transient', stopTime: 0.3, timeStep: 0.0001 } as const;

export const OLCME: CircuitRecipe[] = [
  {
    id: 'multimetre-ile-gerilim-olcme',
    title: 'Multimetre ile Gerilim Ölçme',
    category: CATEGORY,
    level: 1,
    topics: ['multimetre', 'voltmetre', 'gerilim ölçme', 'paralel bağlama', 'gerilim bölücü'],
    summary: 'Voltmetre, gerilimi ölçülecek elemana paralel bağlanır: R2 üzerinde 6,1 V okunur.',
    explanation: [
      'Gerilim iki nokta arasındaki farktır; multimetrenin probları bu iki noktaya dokundurulur. Kırmızı prob VΩ girişine, siyah prob COM girişine takılır ve seçici düğme doğru gerilim (V⎓) konumuna getirilir.',
      'Voltmetre ölçülen elemana paralel bağlandığı için devreyi kesmek gerekmez. İç direnci çok büyüktür (10 MΩ); kiloohm düzeyindeki dirençlerin yanında devreyi fark edilir ölçüde etkilemez.',
      'Burada 9 V’luk pil iki dirence bölünür: R2 üzerinde 9 V · 10 / 14,7 ≈ 6,12 V düşer. Problar ters tutulursa gösterge aynı değeri eksi işaretle verir.',
    ],
    tryIt: ['Probları R1’in uçlarına taşıyın: 2,88 V okunur; iki gerilimin toplamı pil gerilimidir.', 'Seçici düğmeyi çevirerek öteki kipleri deneyin.'],
    parts: { BT1: battery9(), R1: r(4700), R2: r(10_000), MM1: multimeter('dc-voltage') },
    nets: { ARTI: ['BT1.pos', 'R1.1'], ORTA: ['R1.2', 'R2.1', 'MM1.v'], EKSI: ['BT1.neg', 'R2.2', 'MM1.com'] },
    ground: 'BT1.neg',
    analysis: { type: 'interactive' },
    checks: (() => {
      const loaded = par(10_000, METER.input);
      const reading = (9 * loaded) / (4700 + RI + loaded);
      return [
        reports('Multimetre göstergesi (V)', 'MM1', 'reading', reading, 'V = 9 V · R2 / (R1 + R2) ≈ 6,12 V', { tolerance: 0.0005 }),
        reports('Gösterge birimi', 'MM1', 'unit', 'V', 'doğru gerilim kipi', {}),
        volt('R2 üzerindeki gerilim', 'R2.1', reading, 'alet, bağlandığı düğümün gerilimini gösterir', { tolerance: 0.0005 }),
        amp('Multimetreden geçen akım', 'MM1.v', reading / METER.input, 'I = V / 10 MΩ ≈ 0,6 µA: devre yüklenmez', { tolerance: 0.001 }),
      ];
    })(),
  },
  {
    id: 'multimetre-ile-akim-olcme',
    title: 'Multimetre ile Akım Ölçme',
    category: CATEGORY,
    level: 1,
    topics: ['multimetre', 'ampermetre', 'akım ölçme', 'seri bağlama', 'şönt direnci'],
    summary: 'Ampermetre devreye seri girer: akım aletin içinden geçer. LED devresinde 15 mA okunur.',
    explanation: [
      'Akımı ölçmek için devre bir noktadan açılır ve multimetre araya seri bağlanır; akımın tamamı aletin içinden geçer. Kırmızı prob A girişine takılır, seçici düğme akım (A⎓) konumuna alınır.',
      'Aletin akım girişi ile COM arasında çok küçük bir direnç (şönt, 0,1 Ω) vardır; alet bu direnç üzerindeki gerilimi ölçerek akımı hesaplar. Şönt küçük olduğu için devreyi etkilemez: 15 mA’de üzerinde yalnızca 1,5 mV düşer.',
      'Ampermetre asla bir kaynağa ya da elemana paralel bağlanmaz: şönt kısa devre gibi davranır ve çok büyük bir akım geçer. Gerçek aletlerde bu, sigortayı attırır.',
    ],
    tryIt: ['R1’i 1 kΩ yapın: akım yaklaşık 7 mA’e iner.', 'Kırmızı probu VΩ girişine takılı bırakıp akım kipini seçin: alet “akım girişi boş” uyarısı verir.'],
    parts: { BT1: battery9(), R1: r(470), D1: led('red'), MM1: multimeter('dc-current') },
    nets: { ARTI: ['BT1.pos', 'R1.1'], OLCUM: ['R1.2', 'MM1.a'], LED: ['MM1.com', 'D1.anode'], EKSI: ['BT1.neg', 'D1.cathode'] },
    ground: 'BT1.neg',
    analysis: { type: 'interactive' },
    checks: (() => {
      const current = junctionLoopCurrent(9, 470 + RI + METER.shunt, LED_JUNCTION.red);
      return [
        reports('Multimetre göstergesi (A)', 'MM1', 'reading', current, 'I = (9 V − V_LED) / (R1 + R_pil + R_şönt) ≈ 15 mA', { tolerance: 0.0005 }),
        reports('Gösterge birimi', 'MM1', 'unit', 'A', 'doğru akım kipi', {}),
        amp('LED akımı', 'D1.anode', current, 'seri devrede akım her yerde aynıdır', { tolerance: 0.0005 }),
        volt('Şönt üzerindeki gerilim', 'MM1.a', current * METER.shunt, 'V = I · 0,1 Ω ≈ 1,5 mV', { minus: 'MM1.com', tolerance: 0.001 }),
      ];
    })(),
  },
  {
    id: 'multimetre-ile-direnc-olcme',
    title: 'Multimetre ile Direnç Ölçme',
    category: CATEGORY,
    level: 1,
    topics: ['multimetre', 'ohmmetre', 'direnç ölçme', 'seri bağlantı', 'paralel bağlantı', 'eşdeğer direnç'],
    summary: 'Ohmmetre, elemana küçük bir sınama akımı verip gerilimini ölçer: paralel 4,7 kΩ ve 10 kΩ için 3,2 kΩ okunur.',
    explanation: [
      'Direnç kipinde multimetre kendi iç kaynağından ölçülen elemana küçük bir akım verir ve problar arasındaki gerilimi ölçer; direnç R = V / I ile hesaplanır. Bu yüzden direnç her zaman enerjisiz devrede ölçülür: devrede başka bir kaynak varsa okuma yanlış olur, alet de zarar görebilir.',
      'Burada iki direnç paralel bağlıdır; alet eşdeğer direnci gösterir: 4,7 kΩ · 10 kΩ / (4,7 kΩ + 10 kΩ) ≈ 3,2 kΩ. Devredeki bir direnci tek başına ölçmek için en az bir ucu devreden ayrılmalıdır; yoksa paralel yollar da ölçüme girer.',
      'SW1 açılınca yalnızca R1 ölçülür.',
    ],
    tryIt: ['SW1’i açın: alet yalnızca R1’i (4,7 kΩ) gösterir.', 'Probları boşta bırakın: gösterge “OL” (aşım) olur.'],
    parts: { MM1: multimeter('resistance'), R1: r(4700), R2: r(10_000), SW1: rocker(true) },
    nets: { A: ['MM1.v', 'R1.1', 'SW1.p1'], ARA: ['SW1.p2', 'R2.1'], B: ['MM1.com', 'R1.2', 'R2.2'] },
    ground: 'MM1.com',
    analysis: { type: 'interactive' },
    checks: (() => {
      const closed = when('SW1 kapalıyken', { SW1: { closed: true } });
      const open = when('SW1 açıkken', { SW1: { closed: false } });
      const both = par(4700, 10_000 + CONTACT);
      return [
        reports('Multimetre göstergesi (Ω)', 'MM1', 'reading', both, 'R = R1 · R2 / (R1 + R2) ≈ 3,2 kΩ', { ...closed, tolerance: 0.0005 }),
        reports('Gösterge birimi', 'MM1', 'unit', 'Ω', 'direnç kipi', closed),
        volt('Problar arasındaki sınama gerilimi', 'MM1.v', (METER.ohmsVoltage * both) / (METER.ohmsResistance + both), 'V = 0,5 V · R / (1 kΩ + R): alet akımı kendi verir', { ...closed, tolerance: 0.001 }),
        reports('Multimetre göstergesi (Ω)', 'MM1', 'reading', 4700, 'yalnızca R1: 4,7 kΩ', { ...open, tolerance: 0.0005 }),
      ];
    })(),
  },
  {
    id: 'voltmetrenin-yukleme-etkisi',
    title: 'Voltmetrenin Yükleme Etkisi',
    category: CATEGORY,
    level: 2,
    topics: ['multimetre', 'yükleme etkisi', 'iç direnç', 'ölçme hatası', 'gerilim bölücü', 'megaohm'],
    summary: 'İki 4,7 MΩ’luk bölücünün ortasında 4,5 V olması gerekir; 10 MΩ’luk voltmetre 3,64 V gösterir.',
    explanation: [
      'Her ölçü aleti bağlandığı devreyi az da olsa değiştirir. Voltmetre, ölçtüğü elemana paralel 10 MΩ’luk bir direnç gibi davranır. Devredeki dirençler kiloohm düzeyindeyse bunun etkisi görülmez; megaohm düzeyindeyse ölçülen gerilim gerçeğinden belirgin biçimde düşük çıkar.',
      'Burada R2’ye paralel giren 10 MΩ, alt kolu 4,7 MΩ ∥ 10 MΩ = 3,2 MΩ’a düşürür. Bölücünün çıkışı 9 V · 3,2 / (4,7 + 3,2) ≈ 3,64 V olur: alet yanlış göstermez, bağlandığı devrenin gerilimini gerçekten düşürür.',
      'Kural: voltmetrenin iç direnci, ölçülen devrenin direncinden en az yüz kat büyük olmalıdır. Aynı etki osiloskop problarında (1 MΩ ya da 10 MΩ) da görülür.',
    ],
    tryIt: ['Dirençleri 4,7 kΩ yapın: okuma 4,5 V’a çok yaklaşır.', 'Multimetrenin probunu çıkarın ve düğüm gerilimini simülasyon sonuçlarından okuyun: 4,5 V.'],
    parts: { BT1: battery9(), R1: r(4_700_000), R2: r(4_700_000), MM1: multimeter('dc-voltage') },
    nets: { ARTI: ['BT1.pos', 'R1.1'], ORTA: ['R1.2', 'R2.1', 'MM1.v'], EKSI: ['BT1.neg', 'R2.2', 'MM1.com'] },
    ground: 'BT1.neg',
    analysis: { type: 'interactive' },
    checks: (() => {
      const reading = (ohms: number): number => (9 * par(ohms, METER.input)) / (ohms + RI + par(ohms, METER.input));
      const small = when('dirençler 4,7 kΩ iken', { R1: { resistance: 4700 }, R2: { resistance: 4700 } });
      return [
        reports('Multimetre göstergesi (V)', 'MM1', 'reading', reading(4_700_000), 'V = 9 V · (R2 ∥ 10 MΩ) / (R1 + R2 ∥ 10 MΩ) ≈ 3,64 V (alet yokken 4,5 V)', { tolerance: 0.0005 }),
        amp('Multimetreden geçen akım', 'MM1.v', reading(4_700_000) / METER.input, 'I = V / 10 MΩ ≈ 0,36 µA: R2’den geçen akımın yarısı kadar', { tolerance: 0.001 }),
        reports('Multimetre göstergesi (V)', 'MM1', 'reading', reading(4700), 'kiloohm düzeyinde yükleme hatası on binde iki: ≈ 4,5 V', { ...small, tolerance: 0.0005 }),
      ];
    })(),
  },
  {
    id: 'multimetre-sureklilik-testi',
    title: 'Multimetre ile Süreklilik Testi',
    category: CATEGORY,
    level: 1,
    topics: ['multimetre', 'süreklilik', 'kısa devre testi', 'anahtar', 'kablo kontrolü', 'arıza arama'],
    summary: 'Süreklilik kipinde alet, problar arasındaki direnç 50 Ω’un altındaysa öter: anahtar ve kablo kontrolü böyle yapılır.',
    explanation: [
      'Süreklilik kipi, iki nokta arasında iletken bir yol olup olmadığını hızlıca sınar. Alet direnç kipindeki gibi küçük bir sınama akımı verir; ölçülen direnç eşiğin (50 Ω) altındaysa sesli uyarı verir. Göze bakmadan, yalnızca sesi dinleyerek kablo, sigorta, anahtar ve lehim kontrolü yapılabilir.',
      'Kapalı anahtarın direnci miliohm düzeyindedir: alet öter. Açık anahtarda problar arasında iletim yoktur: gösterge “OL” olur ve ses kesilir.',
      'Direnç ölçümünde olduğu gibi süreklilik testi de yalnızca enerjisiz devrede yapılır.',
    ],
    tryIt: ['Anahtarı açıp kapatın ve multimetrenin sesli uyarısını izleyin.'],
    parts: { MM1: multimeter('continuity'), SW1: rocker(true), R1: r(1) },
    nets: { A: ['MM1.v', 'SW1.p1'], ARA: ['SW1.p2', 'R1.1'], B: ['MM1.com', 'R1.2'] },
    ground: 'MM1.com',
    analysis: { type: 'interactive' },
    checks: (() => {
      const closed = when('anahtar kapalıyken', { SW1: { closed: true } });
      const open = when('anahtar açıkken', { SW1: { closed: false } });
      const high = when('R1 = 100 Ω iken', { SW1: { closed: true }, R1: { resistance: 100 } });
      return [
        reports('Multimetre göstergesi (Ω)', 'MM1', 'reading', 1 + CONTACT, 'kablo direnci 1 Ω + kontak direnci', { ...closed, tolerance: 0.001 }),
        reports('Sesli uyarı', 'MM1', 'beep', true, 'R < 50 Ω: iletim var', closed),
        reports('Aşım (OL)', 'MM1', 'overload', true, 'açık anahtar: iletim yok', open),
        reports('Sesli uyarı', 'MM1', 'beep', false, 'iletim yok: ses yok', open),
        reports('Sesli uyarı', 'MM1', 'beep', false, '100 Ω > 50 Ω: yol var ama “kısa” sayılmaz', high),
      ];
    })(),
  },
  {
    id: 'multimetre-diyot-testi',
    title: 'Multimetre ile Diyot Testi',
    category: CATEGORY,
    level: 2,
    topics: ['multimetre', 'diyot testi', 'ileri gerilim', 'sağlamlık kontrolü', 'anot', 'katot'],
    summary: 'Diyot kipinde alet yaklaşık 1 mA verir ve ileri gerilimi gösterir: 1N4007 için 0,51 V.',
    explanation: [
      'Diyot kipinde multimetre, problar arasına yaklaşık 1 mA’lik bir sınama akımı verir ve oluşan gerilimi gösterir. Kırmızı prob anotta, siyah prob katottayken sağlam bir silisyum diyot 0,5–0,7 V gösterir; problar ters çevrilince akım geçmez ve gösterge “OL” olur.',
      'İki yönde de “OL” okunuyorsa diyot açık devre, iki yönde de sıfıra yakın okunuyorsa kısa devre olmuştur. Aynı kiple transistörlerin eklemleri de sınanır ve bacakları bulunur.',
      'Okunan değer, diyodun 1 mA dolayındaki ileri gerilimidir; anma akımındaki (1 A) değerden düşüktür. LED’ler 1,6–3 V gösterir ve sınama akımıyla hafifçe yanar.',
    ],
    tryIt: ['SW1’i açıp SW2’yi kapatın: alet bu kez LED’in ileri gerilimini (≈ 1,75 V) gösterir.', 'İki anahtarı da açın: gösterge “OL” olur.'],
    parts: { MM1: multimeter('diode'), SW1: rocker(true), D1: diode(), SW2: rocker(false), D2: led('red') },
    nets: { A: ['MM1.v', 'SW1.p1', 'SW2.p1'], DIYOT: ['SW1.p2', 'D1.anode'], LED: ['SW2.p2', 'D2.anode'], B: ['MM1.com', 'D1.cathode', 'D2.cathode'] },
    ground: 'MM1.com',
    analysis: { type: 'interactive' },
    checks: (() => {
      const rectifier = when('SW1 kapalı, SW2 açıkken (1N4007)', { SW1: { closed: true }, SW2: { closed: false } });
      const light = when('SW1 açık, SW2 kapalıyken (LED)', { SW1: { closed: false }, SW2: { closed: true } });
      const none = when('iki anahtar da açıkken', { SW1: { closed: false }, SW2: { closed: false } });
      const currentOf = (junction: Parameters<typeof junctionLoopCurrent>[2]): number => junctionLoopCurrent(METER.diodeVoltage, METER.diodeResistance + CONTACT, junction);
      const rectifierCurrent = currentOf(JUNCTION['1n4007']);
      const ledTestCurrent = currentOf(LED_JUNCTION.red);
      return [
        reports('Multimetre göstergesi (V)', 'MM1', 'reading', METER.diodeVoltage - rectifierCurrent * METER.diodeResistance, 'V_F(≈ 1 mA) = n · V_T · ln(I / I_S) ≈ 0,51 V', { ...rectifier, tolerance: 0.002 }),
        amp('Sınama akımı', 'D1.anode', rectifierCurrent, 'I = (2,8 V − V_F) / 2,2 kΩ ≈ 1,04 mA', { ...rectifier, tolerance: 0.002 }),
        reports('Multimetre göstergesi (V)', 'MM1', 'reading', METER.diodeVoltage - ledTestCurrent * METER.diodeResistance, 'kırmızı LED: V_F ≈ 1,75 V', { ...light, tolerance: 0.002 }),
        amp('LED’den geçen sınama akımı', 'D2.anode', ledTestCurrent, 'I = (2,8 V − V_LED) / 2,2 kΩ ≈ 0,5 mA: LED hafifçe yanar', { ...light, tolerance: 0.002 }),
        reports('Aşım (OL)', 'MM1', 'overload', true, 'açık devre: gerilim 2,8 V’a çıkar', none),
        volt('Açık devre sınama gerilimi', 'MM1.v', junctionVoltage(0, JUNCTION['1n4007']) + METER.diodeVoltage, 'alet 2,8 V verir', { ...none, tolerance: 0.001 }),
      ];
    })(),
  },
  {
    id: 'pilin-ic-direncini-olcme',
    title: 'Pilin İç Direncini Ölçme',
    category: CATEGORY,
    level: 2,
    topics: ['pil', 'iç direnç', 'yüklü gerilim', 'boşta gerilim', 'voltmetre', 'ampermetre'],
    summary: 'Pil yüklendiğinde uç gerilimi düşer: iki okumanın farkı akıma bölünerek iç direnç bulunur (1,7 Ω).',
    explanation: [
      'Gerçek pil, ideal bir gerilim kaynağı ile ona seri bir iç dirençten oluşur. Yük yokken uçlarında elektromotor kuvveti (9 V) ölçülür. Akım çekildikçe iç dirençte gerilim düşer ve uç gerilimi azalır: V = E − I · R_iç.',
      'İç direnç iki ölçümle bulunur: boşta gerilim (V₀) ve yük altındaki gerilim (V_y) ile yük akımı (I). R_iç = (V₀ − V_y) / I. Burada 100 Ω’luk yükle akım 88 mA, uç gerilimi 8,85 V’tur: R_iç = 0,15 V / 0,088 A = 1,7 Ω.',
      'Pil boşaldıkça iç direnci artar. Yalnızca boşta gerilime bakmak yanıltıcıdır: bitmek üzere olan bir pil boşta 9 V’a yakın gösterip yük altında çökebilir. Piller bu yüzden yük altında sınanır.',
      'Yük direnci burada P = V² / R ≈ 0,78 W harcar. 1/4 W’lık bir direnç bu güçte aşırı ısınıp yanar; bu yüzden yük olarak 2 W’lık metal oksit direnç kullanılmıştır. Yük direnci seçilirken harcayacağı güç her zaman hesaplanır.',
    ],
    tryIt: ['Anahtarı kapatıp açarak voltmetrenin gösterdiği değerin değişimini izleyin.', 'R1’i 47 Ω yapın: akım artar, uç gerilimi daha çok düşer; hesaplanan iç direnç aynı kalır (direnç 1,6 W harcar: 2 W’lık sınırın altında).'],
    parts: { BT1: battery9(), MM1: multimeter('dc-voltage'), SW1: rocker(false), MM2: multimeter('dc-current'), R1: rPower(100) },
    nets: { ARTI: ['BT1.pos', 'MM1.v', 'SW1.p1'], YUK: ['SW1.p2', 'MM2.a'], DIRENC: ['MM2.com', 'R1.p1'], EKSI: ['BT1.neg', 'MM1.com', 'R1.p2'] },
    ground: 'BT1.neg',
    analysis: { type: 'interactive' },
    checks: (() => {
      const open = when('anahtar açıkken (boşta)', { SW1: { closed: false } });
      const closed = when('anahtar kapalıyken (yük altında)', { SW1: { closed: true } });
      const load = par(100 + CONTACT + METER.shunt, METER.input);
      const terminal = (9 * load) / (RI + load);
      const current = terminal / (100 + CONTACT + METER.shunt);
      return [
        reports('Voltmetre göstergesi (V)', 'MM1', 'reading', (9 * METER.input) / (METER.input + RI), 'boşta: V₀ = E = 9 V', { ...open, tolerance: 0.0001 }),
        reports('Voltmetre göstergesi (V)', 'MM1', 'reading', terminal, 'yük altında: V = E · R_y / (R_y + R_iç) ≈ 8,85 V', { ...closed, tolerance: 0.0002 }),
        reports('Ampermetre göstergesi (A)', 'MM2', 'reading', current, 'I = V / R1 ≈ 88 mA', { ...closed, tolerance: 0.0002 }),
        volt('İç dirençte düşen gerilim (9 V − uç gerilimi)', 'BT1.pos', 9 - current * RI, 'V₀ − V_y = I · R_iç ≈ 0,15 V → R_iç = 0,15 V / 0,088 A = 1,7 Ω', { ...closed, tolerance: 0.0002 }),
      ];
    })(),
  },
  {
    id: 'ayarli-guc-kaynagi-akim-siniri',
    title: 'Ayarlı Güç Kaynağı: Sabit Gerilim ve Akım Sınırı',
    category: CATEGORY,
    level: 2,
    topics: ['güç kaynağı', 'sabit gerilim', 'sabit akım', 'akım sınırı', 'cv', 'cc', 'laboratuvar'],
    summary: 'Kaynak, yük akımı sınırın altındayken gerilimi sabit tutar; sınıra gelince akımı sabitler ve gerilimi düşürür.',
    explanation: [
      'Laboratuvar güç kaynağında iki ayar vardır: gerilim ve akım sınırı. Yük az akım çekiyorsa kaynak sabit gerilim (CV) kipinde çalışır ve ayarlanan gerilimi verir. Yük, sınırdan fazla akım çekmek isterse kaynak sabit akım (CC) kipine geçer: akımı sınırda tutar, bunun için çıkış gerilimini düşürür.',
      'Burada gerilim 5 V, akım sınırı 100 mA’dir. 100 Ω’luk yük 50 mA çeker: kaynak CV kipinde kalır. 22 Ω’luk yük 227 mA isterdi; kaynak akımı 100 mA’de tutar ve gerilim 100 mA · 22 Ω = 2,2 V’a iner.',
      'Akım sınırı, yeni kurulan bir devreyi korumanın en kolay yoludur: yanlış bağlantıda akım sınırlanır ve elemanlar yanmaz. Devre ilk kez çalıştırılırken sınır, beklenen akımın biraz üstüne ayarlanır.',
      'Yük olarak 2 W’lık metal oksit direnç kullanılmıştır: 22 Ω’luk yük 5 V’ta P = V² / R ≈ 1,1 W harcar; 1/4 W’lık bir direnç bu güce dayanmaz.',
    ],
    tryIt: ['R1’i 22 Ω yapın: kaynağın göstergesinde kırmızı CC ışığı yanar.', 'Akım sınırını 0,3 A’e çıkarın: kaynak yeniden sabit gerilime döner.'],
    parts: { PS1: supply(5, 0.1), R1: rPower(100), MM1: multimeter('dc-voltage') },
    nets: { ARTI: ['PS1.pos', 'R1.p1', 'MM1.v'], EKSI: ['PS1.neg', 'R1.p2', 'MM1.com'] },
    ground: 'PS1.neg',
    analysis: { type: 'interactive' },
    checks: (() => {
      const light = when('R1 = 100 Ω iken', { R1: { resistance: 100 } });
      const heavy = when('R1 = 22 Ω iken', { R1: { resistance: 22 } });
      const relaxed = when('R1 = 22 Ω, akım sınırı 0,3 A iken', { R1: { resistance: 22 }, PS1: { currentLimit: 0.3 } });
      return [
        reports('Kaynağın kipi', 'PS1', 'mode', 'CV', 'I = 5 V / 100 Ω = 50 mA < 100 mA', light),
        reports('Voltmetre göstergesi (V)', 'MM1', 'reading', 5, 'sabit gerilim: 5 V', { ...light, tolerance: 0.0005 }),
        amp('Yük akımı', 'R1.p1', 5 / 100, 'I = V / R1 = 50 mA', { ...light, tolerance: 0.0005 }),
        reports('Kaynağın kipi', 'PS1', 'mode', 'CC', '5 V / 22 Ω = 227 mA > 100 mA: akım sınırlanır', heavy),
        amp('Yük akımı', 'R1.p1', 0.1, 'sabit akım: I = 100 mA', { ...heavy, tolerance: 0.001 }),
        reports('Voltmetre göstergesi (V)', 'MM1', 'reading', 0.1 * par(22, METER.input), 'V = I · R1 = 2,2 V', { ...heavy, tolerance: 0.001 }),
        reports('Kaynağın kipi', 'PS1', 'mode', 'CV', '227 mA < 300 mA: yeniden sabit gerilim', relaxed),
      ];
    })(),
  },
  {
    id: 'osiloskop-ile-sinus-olcme',
    title: 'Osiloskop ile Sinüs İşaretini Ölçme',
    category: CATEGORY,
    level: 2,
    topics: ['osiloskop', 'fonksiyon üreteci', 'sinüs', 'tepeden tepeye', 'periyot', 'frekans', 'etkin değer'],
    summary: 'Fonksiyon üretecinin 1 kHz’lik sinüsü osiloskopta izlenir: genlik, periyot ve etkin değer ekrandan okunur.',
    explanation: [
      'Osiloskop gerilimin zamanla değişimini çizer. Düşey eksen gerilimdir (volt/bölme), yatay eksen zamandır (saniye/bölme). Tepeden tepeye gerilim, dalganın en üst ve en alt noktaları arasındaki bölme sayısı ile düşey ölçeğin çarpımıdır; periyot, bir tam dalganın yatayda kapladığı bölme sayısı ile zaman tabanının çarpımıdır.',
      'Üreteç 2 V tepe genlikli sinüs verir ve 50 Ω’luk çıkış direnci vardır. 1 kΩ’luk yükte gerilim 2 V · 1000 / 1050 = 1,90 V tepeye düşer: tepeden tepeye 3,81 V. Frekans f = 1 / T = 1 kHz, etkin değer V_tepe / √2 = 1,35 V’tur.',
      'Osiloskobun toprak ucu, üretecin toprağına bağlanır; kanalın giriş direnci 1 MΩ olduğu için bu devreyi yüklemez.',
    ],
    tryIt: ['Zaman tabanını 0,2 ms/bölme yapın: ekranda iki periyot görünür.', 'Üretecin genliğini ve frekansını değiştirin; ekrandaki ölçümleri izleyin.'],
    parts: { FG1: generator('sine', 1, '1000', 2, 0), R1: r(1000), OSC1: oscilloscope('0.0002', '1', '1') },
    nets: { ISARET: ['FG1.out', 'R1.1', 'OSC1.ch1'], TOPRAK: ['FG1.gnd', 'R1.2', 'OSC1.gnd'] },
    ground: 'FG1.gnd',
    analysis: { type: 'transient', stopTime: 0.02, timeStep: 0.00001 },
    checks: (() => {
      const load = par(1000, SCOPE);
      const peak = (2 * load) / (RG + load);
      return [
        reports('Tepeden tepeye gerilim (V)', 'OSC1', 'vpp1', 2 * peak, 'V_tt = 2 · 2 V · R1 / (R1 + 50 Ω) ≈ 3,81 V', { tolerance: 0.005 }),
        reports('Frekans (Hz)', 'OSC1', 'freq1', 1000, 'f = kadran · kademe = 1 · 1000 Hz', { tolerance: 0.002 }),
        reports('Etkin değer (V)', 'OSC1', 'vrms1', peak / Math.SQRT2, 'V_etkin = V_tepe / √2 ≈ 1,35 V', { tolerance: 0.005 }),
        reports('Ortalama değer (V)', 'OSC1', 'vmean1', 0, 'simetrik sinüsün ortalaması sıfırdır', { tolerance: 0.01, absolute: true }),
      ];
    })(),
  },
  {
    id: 'dalga-bicimleri-ve-etkin-deger',
    title: 'Dalga Biçimleri ve Etkin Değer',
    category: CATEGORY,
    level: 2,
    topics: ['etkin değer', 'rms', 'sinüs', 'kare dalga', 'üçgen dalga', 'ac voltmetre', 'tepe faktörü'],
    summary: 'Aynı tepe gerilimli sinüs, kare ve üçgen dalganın etkin değerleri farklıdır: 1,41 V, 2,00 V ve 1,15 V.',
    explanation: [
      'Etkin değer (RMS), bir alternatif gerilimin bir dirençte aynı ısıyı üretecek doğru gerilim karşılığıdır. Dalganın biçimine bağlıdır: sinüste V_tepe / √2, kare dalgada V_tepe, üçgen dalgada V_tepe / √3.',
      'Multimetre alternatif gerilim kipinde etkin değeri gösterir. Burada üç dalganın tepe değeri de 2 V’tur; okumalar 1,41 V, 2,00 V ve 1,15 V olur. Gerçek etkin değer ölçen (true RMS) aletler her dalga biçiminde doğru sonuç verir; ucuz aletler yalnızca sinüs için doğrudur.',
      'Osiloskop ise tepe değerini doğrudan gösterir: üç dalga da ekranda aynı yükseklikte görünür.',
    ],
    tryIt: ['Üretecin dalga biçimini değiştirin ve multimetrenin gösterdiği değeri izleyin.', 'Osiloskopta üç dalganın da tepeden tepeye 4 V olduğunu doğrulayın.'],
    parts: { FG1: generator('sine', 1, '100', 2, 0), MM1: multimeter('ac-voltage'), OSC1: oscilloscope('0.005', '1', '1') },
    nets: { ISARET: ['FG1.out', 'MM1.v', 'OSC1.ch1'], TOPRAK: ['FG1.gnd', 'MM1.com', 'OSC1.gnd'] },
    ground: 'FG1.gnd',
    analysis: windowed,
    checks: (() => {
      const shape = (waveform: 'sine' | 'square' | 'triangle', text: string) => when(text, { FG1: { waveform } });
      // Yük: multimetre (10 MΩ) ∥ osiloskop (1 MΩ); 50 Ω'luk çıkış direncinin yanında etkisi yüz binde beş.
      const peak = (2 * par(METER.input, SCOPE)) / (RG + par(METER.input, SCOPE));
      return [
        reports('Multimetre göstergesi (V)', 'MM1', 'reading', peak / Math.SQRT2, 'sinüs: V_etkin = V_tepe / √2 = 1,414 V', { ...shape('sine', 'sinüs dalgada'), tolerance: 0.005 }),
        reports('Tepeden tepeye gerilim (V)', 'OSC1', 'vpp1', 2 * peak, 'V_tt = 2 · V_tepe = 4 V', { ...shape('sine', 'sinüs dalgada'), tolerance: 0.005 }),
        reports('Multimetre göstergesi (V)', 'MM1', 'reading', peak, 'kare dalga: V_etkin = V_tepe = 2 V', { ...shape('square', 'kare dalgada'), tolerance: 0.005 }),
        reports('Multimetre göstergesi (V)', 'MM1', 'reading', peak / Math.sqrt(3), 'üçgen dalga: V_etkin = V_tepe / √3 = 1,155 V', { ...shape('triangle', 'üçgen dalgada'), tolerance: 0.005 }),
        reports('Tepeden tepeye gerilim (V)', 'OSC1', 'vpp1', 2 * peak, 'üç dalganın tepe değeri aynıdır', { ...shape('triangle', 'üçgen dalgada'), tolerance: 0.005 }),
      ];
    })(),
  },
  {
    id: 'ac-ve-dc-bilesenleri-olcme',
    title: 'Bir İşaretin AC ve DC Bileşenlerini Ölçme',
    category: CATEGORY,
    level: 2,
    topics: ['dc bileşen', 'ac bileşen', 'ofset', 'ortalama değer', 'etkin değer', 'multimetre'],
    summary: '2 V’luk doğru gerilimin üstüne binmiş 1 V tepe genlikli sinüs: DC kipi 2 V, AC kipi 0,71 V gösterir.',
    explanation: [
      'Gerçek işaretlerin çoğu bir doğru bileşen ile onun üzerine binmiş alternatif bir bileşenden oluşur: yükselteç girişindeki kutuplama gerilimi ve ses işareti, doğrultucu çıkışındaki ortalama gerilim ve dalgalanma gibi.',
      'Multimetre doğru gerilim kipinde işaretin ortalamasını (DC bileşen, 2 V), alternatif gerilim kipinde yalnızca değişen kısmın etkin değerini (AC bileşen, 1 V / √2 = 0,707 V) gösterir. İşaretin toplam etkin değeri ikisinin karelerinin toplamının köküdür: √(2² + 0,707²) = 2,12 V.',
      'Osiloskopta DC bağlaşımda işaret 1 V ile 3 V arasında salınır; ortalama değeri 2 V’tur.',
    ],
    tryIt: ['Üretecin ofsetini sıfırlayın: DC kipindeki okuma sıfır olur, AC okuması değişmez.'],
    parts: { FG1: generator('sine', 1, '100', 1, 2), MM1: multimeter('dc-voltage'), MM2: multimeter('ac-voltage'), OSC1: oscilloscope('0.005', '1', '1') },
    nets: { ISARET: ['FG1.out', 'MM1.v', 'MM2.v', 'OSC1.ch1'], TOPRAK: ['FG1.gnd', 'MM1.com', 'MM2.com', 'OSC1.gnd'] },
    ground: 'FG1.gnd',
    analysis: windowed,
    checks: (() => {
      const load = par(METER.input, METER.input, SCOPE);
      const share = load / (RG + load);
      return [
        reports('DC kipindeki multimetre (V)', 'MM1', 'reading', 2 * share, 'ortalama değer = ofset = 2 V', { tolerance: 0.005 }),
        reports('AC kipindeki multimetre (V)', 'MM2', 'reading', share / Math.SQRT2, 'AC bileşenin etkin değeri = 1 V / √2 = 0,707 V', { tolerance: 0.005 }),
        reports('Osiloskop: toplam etkin değer (V)', 'OSC1', 'vrms1', share * Math.hypot(2, 1 / Math.SQRT2), 'V = √(V_DC² + V_AC²) = √(4 + 0,5) = 2,12 V', { tolerance: 0.005 }),
        reports('Osiloskop: tepeden tepeye (V)', 'OSC1', 'vpp1', 2 * share, 'işaret 1 V ile 3 V arasında salınır', { tolerance: 0.005 }),
        reports('Osiloskop: ortalama (V)', 'OSC1', 'vmean1', 2 * share, 'DC bileşen', { tolerance: 0.005 }),
      ];
    })(),
  },
  {
    id: 'multimetre-ile-frekans-olcme',
    title: 'Multimetre ile Frekans Ölçme',
    category: CATEGORY,
    level: 1,
    topics: ['frekans', 'multimetre', 'fonksiyon üreteci', 'periyot', 'hertz'],
    summary: 'Multimetre frekans kipinde işaretin saniyedeki tekrar sayısını gösterir: üreteç 250 Hz’e ayarlıdır.',
    explanation: [
      'Frekans, bir işaretin saniyede kaç kez yinelendiğidir; birimi hertzdir (Hz). Periyot ile ilişkisi f = 1 / T’dir: 250 Hz’lik işaretin periyodu 4 ms’dir.',
      'Fonksiyon üretecinde frekans, kadran değeri ile kademe çarpanının çarpımıdır: 2,5 · 100 = 250 Hz. Multimetre frekans kipinde işaretin yükselen geçişlerini sayar ve frekansı doğrudan gösterir.',
      'Frekans ölçümü genlikten bağımsızdır; yalnızca işaretin aletin algılayabileceği kadar büyük olması yeterlidir.',
    ],
    tryIt: ['Kademeyi ×1000 yapın: okuma 2,5 kHz olur.', 'Dalga biçimini kare yapın: frekans değişmez.'],
    parts: { FG1: generator('sine', 2.5, '100', 2, 0), MM1: multimeter('frequency') },
    nets: { ISARET: ['FG1.out', 'MM1.v'], TOPRAK: ['FG1.gnd', 'MM1.com'] },
    ground: 'FG1.gnd',
    analysis: windowed,
    checks: (() => {
      const fast = when('kademe ×1000 iken', { FG1: { range: '1000' } });
      const square = when('kare dalgada', { FG1: { waveform: 'square' } });
      return [
        reports('Multimetre göstergesi (Hz)', 'MM1', 'reading', 250, 'f = 2,5 · 100 = 250 Hz', { tolerance: 0.002 }),
        reports('Gösterge birimi', 'MM1', 'unit', 'Hz', 'frekans kipi', {}),
        reports('Multimetre göstergesi (Hz)', 'MM1', 'reading', 2500, 'f = 2,5 · 1000 = 2,5 kHz', { ...fast, tolerance: 0.002 }),
        reports('Multimetre göstergesi (Hz)', 'MM1', 'reading', 250, 'frekans dalga biçimine bağlı değildir', { ...square, tolerance: 0.002 }),
      ];
    })(),
  },
  {
    id: 'osiloskop-iki-kanal-faz-farki',
    title: 'İki Kanallı Osiloskopla Faz Farkı Ölçme',
    category: CATEGORY,
    level: 3,
    topics: ['osiloskop', 'iki kanal', 'faz farkı', 'rc devresi', 'kesim frekansı', 'zaman gecikmesi'],
    summary: 'RC süzgecin girişi ve çıkışı iki kanalda izlenir: kesim frekansında çıkış 0,707 katına düşer ve 45° geride kalır.',
    explanation: [
      'İki kanallı osiloskop iki işareti aynı zaman ekseninde gösterir; aralarındaki genlik oranı ve zaman kayması doğrudan okunur. Faz farkı, zaman kaymasının periyoda oranıdır: φ = 360° · Δt / T.',
      'RC alçak geçiren süzgecin kesim frekansı f_c = 1 / (2π · R · C)’dir; burada 1,6 kΩ ve 100 nF ile yaklaşık 1 kHz. Bu frekansta çıkışın genliği girişin 1 / √2’sine iner ve çıkış girişten 45° geride kalır: 1 ms’lik periyotta 125 µs.',
      'Kanalların toprak uçları ortaktır ve devrenin toprağına bağlanır. Üretecin 50 Ω’luk çıkış direnci R1’e seri sayılır.',
    ],
    tryIt: ['Üretecin frekansını 100 Hz yapın: iki iz neredeyse üst üste biner.', 'Frekansı 10 kHz yapın: çıkış küçülür ve gecikme 90°’ye yaklaşır.'],
    parts: { FG1: generator('sine', 1, '1000', 2, 0), R1: r(1600), C1: c(100e-9), OSC1: oscilloscope('0.0002', '1', '1') },
    nets: { GIRIS: ['FG1.out', 'R1.1', 'OSC1.ch1'], CIKIS: ['R1.2', 'C1.1', 'OSC1.ch2'], TOPRAK: ['FG1.gnd', 'C1.2', 'OSC1.gnd'] },
    ground: 'FG1.gnd',
    // Osiloskobun ölçümleri 20 ms’lik ardışık pencerelerde alınır (0–20 ms, 20–40 ms, …) ve tamamlanan son pencere
    // gösterilir. Üreteç açıldığında süzgeç çıkışında τ = R · C ≈ 0,17 ms ile sönen bir geçici bileşen oluşur: ilk tepe
    // kalıcı durumdakinden 0,1 V yüksektir ve ilk pencerenin tepeden tepeye değerine girer. 45 ms’lik çalışmada
    // gösterilen pencere (20–40 ms) yalnız kalıcı durumu kapsar.
    analysis: { type: 'transient', stopTime: 0.045, timeStep: 0.0000125 },
    checks: (() => {
      // Fazörlerle: Z_C = 1 / (jωC); çıkış kolunda Z_C ∥ 1 MΩ (kanal 2), girişte kanal 1 (1 MΩ) üretece paraleldir.
      const omega = 2 * Math.PI * 1000;
      type Complex = [number, number];
      const add = (a: Complex, b: Complex): Complex => [a[0] + b[0], a[1] + b[1]];
      const mul = (a: Complex, b: Complex): Complex => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
      const div = (a: Complex, b: Complex): Complex => {
        const d = b[0] * b[0] + b[1] * b[1];
        return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d];
      };
      const parallel = (a: Complex, b: Complex): Complex => div(mul(a, b), add(a, b));
      const capacitor: Complex = [0, -1 / (omega * 100e-9)];
      const lower = parallel(capacitor, [SCOPE, 0]);
      const branch = add([1600, 0], lower);
      const input = div(parallel(branch, [SCOPE, 0]), add([RG, 0], parallel(branch, [SCOPE, 0])));
      const output = mul(input, div(lower, branch));
      const magnitude = (value: Complex): number => Math.hypot(value[0], value[1]);
      const phase = (value: Complex): number => Math.atan2(value[1], value[0]);
      const delay = (phase(input) - phase(output)) / omega;
      // 10. periyodun yükselen sıfır geçişleri (t = 10 ms dolayı): giriş üretecin biraz gerisinde, çıkış girişin 45° gerisinde.
      const inputCrossing = 0.01 - phase(input) / omega;
      return [
        reports('Giriş, tepeden tepeye (kanal 1, V)', 'OSC1', 'vpp1', 4 * magnitude(input), 'V_tt ≈ 4 V (üretecin 50 Ω’u nedeniyle biraz az)', { tolerance: 0.005 }),
        reports('Çıkış, tepeden tepeye (kanal 2, V)', 'OSC1', 'vpp2', 4 * magnitude(output), 'V_ç = V_g / √(1 + (f / f_c)²) ≈ 0,7 · V_g', { tolerance: 0.005 }),
        timeTo('Girişin yükselen sıfır geçişi', 'R1.1', 0, inputCrossing, 't ≈ 10 ms', { from: 0.0098, tolerance: 0.0002 }),
        timeTo('Çıkışın yükselen sıfır geçişi', 'C1.1', 0, inputCrossing + delay, 'Δt = φ / (360° · f) ≈ 45° / 360° · 1 ms ≈ 125 µs sonra', { from: 0.0098, tolerance: 0.0005 }),
      ];
    })(),
  },
];
