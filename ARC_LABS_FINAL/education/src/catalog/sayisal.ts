/** Sayısal elektronik: lojik kapılar, birleşik devreler, flip-floplar, sayıcılar ve kaydediciler. */
import type { Check, CircuitRecipe, PartSpec } from '../builder/types';
import { amp, frequency, junctionLoopCurrent, LED_JUNCTION, level, reports, volt, when } from './helpers';
import { battery9, button, c, cd4017, cFilm, cPolar, dip4, generator, hc00, hc04, hc08, hc32, hc74, hc86, hc595, led, ne555, other, r, sevenSegment, supply, toggle } from './parts';

const CATEGORY = 'sayisal';
const NAMES = ['A', 'B', 'C', 'D'] as const;

/** Expansion parts of the digital circuits. */
const hc02 = (): PartSpec => other('ntc.dig.74hc02.dip-14');
const hc14 = (): PartSpec => other('ntc.dig.74hc14.dip-14');
const hc138 = (): PartSpec => other('ntc.dig.74hc138.dip-16');
const hc283 = (): PartSpec => other('ntc.dig.74hc283.dip-16');
const hc161 = (): PartSpec => other('ntc.dig.74hc161.dip-16');
const cd4027 = (): PartSpec => other('ntc.dig.cd4027b.dip-16');
const cd4026 = (): PartSpec => other('ntc.dig.cd4026b.dip-16');
const cd4511 = (): PartSpec => other('ntc.dig.cd4511b.dip-16');
const sip9 = (resistance: number): PartSpec => other('resistor-network-sip9', { resistance });

/** The state of the input switches SW1, SW2 … (toggle switches between +5 V and ground): `inputs(1, 0)` is A = 1, B = 0. */
const inputs = (...bits: number[]) =>
  when(`${bits.map((bit, index) => `${NAMES[index]} = ${bit}`).join(', ')} iken`, Object.fromEntries(bits.map((bit, index) => [`SW${index + 1}`, { position: bit ? '1' : '3' }])));

/** Every combination of `count` inputs, the first input counting slowest. */
function combinations(count: number): number[][] {
  return Array.from({ length: 2 ** count }, (_, value) => Array.from({ length: count }, (_unused, index) => (value >> (count - 1 - index)) & 1));
}

/** One check per row of the truth table of an output. */
function truthTable(count: number, label: string, pin: string, name: string, logic: (...bits: number[]) => number): Check[] {
  return combinations(count).map((bits) => {
    const expected = logic(...bits) ? 1 : 0;
    return level(label, pin, expected, `${bits.map((bit, index) => `${NAMES[index]} = ${bit}`).join(', ')} → ${name} = ${expected}`, inputs(...bits));
  });
}

/** Nets of the input switches: the throws on the supply and on ground, the common pin on the named input pins. */
function switchNets(targets: string[][]): { vcc: string[]; gnd: string[]; nets: Record<string, string[]> } {
  const nets: Record<string, string[]> = {};
  targets.forEach((pins, index) => {
    nets[NAMES[index] as string] = [`SW${index + 1}.p2`, ...pins];
  });
  return { vcc: targets.map((_pins, index) => `SW${index + 1}.p1`), gnd: targets.map((_pins, index) => `SW${index + 1}.p3`), nets };
}

/** LED current of a 74HC output (50 Ω) through 470 Ω. */
const ledCurrent = junctionLoopCurrent(5, 470 + 50, LED_JUNCTION.green);

interface GateDemo {
  id: string;
  title: string;
  topics: string[];
  summary: string;
  explanation: string[];
  tryIt: string[];
  part: PartSpec;
  /** Pins of the gate that is used: inputs and output. */
  a: string;
  b: string;
  y: string;
  /** Inputs of the gates that are not used: tied to ground. */
  unused: string[];
  logic: (a: number, b: number) => number;
}

/** A two-input gate with two switches and an LED on its output. */
function gateDemo(demo: GateDemo): CircuitRecipe {
  const sw = switchNets([[demo.a], [demo.b]]);
  return {
    id: demo.id,
    title: demo.title,
    category: CATEGORY,
    level: 1,
    topics: demo.topics,
    summary: demo.summary,
    explanation: demo.explanation,
    tryIt: demo.tryIt,
    parts: { PS1: supply(5), U1: demo.part, SW1: toggle('3'), SW2: toggle('3'), R1: r(470), D1: led('green') },
    nets: {
      VCC: ['PS1.pos', 'U1.p14', ...sw.vcc],
      ...sw.nets,
      Y: [demo.y, 'R1.1'],
      LED: ['R1.2', 'D1.anode'],
      GND: ['PS1.neg', 'U1.p7', ...sw.gnd, 'D1.cathode', ...demo.unused],
    },
    ground: 'PS1.neg',
    rails: { plus: 'VCC', minus: 'GND' },
    logicSupply: 5,
    analysis: { type: 'interactive' },
    checks: [
      ...truthTable(2, 'Çıkış Y', demo.y, 'Y', demo.logic),
      amp('LED akımı (çıkış 1 iken)', 'D1.anode', ledCurrent, 'I = (5 V − V_LED) / (R1 + 50 Ω); 50 Ω kapının çıkış direncidir', { ...inputs(...(combinations(2).find((bits) => demo.logic(bits[0] as number, bits[1] as number) === 1) as number[])), tolerance: 0.02 }),
    ],
  };
}

const UNUSED_QUAD = ['U1.p4', 'U1.p5', 'U1.p9', 'U1.p10', 'U1.p12', 'U1.p13'];

export const SAYISAL: CircuitRecipe[] = [
  gateDemo({
    id: 've-kapisi-74hc08',
    title: 'VE Kapısı (74HC08)',
    topics: ['lojik kapı', 've', 'and', '74hc08', 'doğruluk tablosu'],
    summary: 'İki anahtarla sürülen VE kapısı: çıkış yalnızca iki giriş de 1 iken 1 olur.',
    explanation: [
      'VE (AND) kapısının çıkışı, bütün girişleri lojik 1 olduğunda 1’dir; girişlerden biri bile 0 ise çıkış 0 olur. Boole cebrinde Y = A · B biçiminde yazılır.',
      'Girişler iki konumlu anahtarlarla +5 V’a (lojik 1) ya da toprağa (lojik 0) bağlanır. Çıkıştaki LED, sonucu gösterir.',
      '74HC08 içinde dört VE kapısı vardır; burada birincisi kullanılır. CMOS tümdevrelerde kullanılmayan girişler boşta bırakılmaz: öteki üç kapının girişleri toprağa bağlanmıştır.',
    ],
    tryIt: ['Etkileşimli simülasyonda anahtarları çevirip doğruluk tablosunun dört satırını deneyin.'],
    part: hc08(),
    a: 'U1.p1',
    b: 'U1.p2',
    y: 'U1.p3',
    unused: UNUSED_QUAD,
    logic: (a, b) => a & b,
  }),
  gateDemo({
    id: 'veya-kapisi-74hc32',
    title: 'VEYA Kapısı (74HC32)',
    topics: ['lojik kapı', 'veya', 'or', '74hc32', 'doğruluk tablosu'],
    summary: 'VEYA kapısının çıkışı, girişlerinden en az biri 1 olduğunda 1’dir.',
    explanation: [
      'VEYA (OR) kapısının çıkışı yalnızca bütün girişleri 0 iken 0’dır. Boole cebrinde Y = A + B biçiminde yazılır; buradaki artı işareti aritmetik toplama değil, lojik toplamadır: 1 + 1 = 1.',
      'Günlük bir karşılığı alarm devresidir: kapı anahtarı ya da pencere anahtarından herhangi biri açılırsa alarm çalar. 74HC32 dört VEYA kapısı içerir.',
    ],
    tryIt: ['Anahtarlarla dört birleşimi deneyin: LED yalnızca iki anahtar da 0 konumundayken söner.'],
    part: hc32(),
    a: 'U1.p1',
    b: 'U1.p2',
    y: 'U1.p3',
    unused: UNUSED_QUAD,
    logic: (a, b) => a | b,
  }),
  gateDemo({
    id: 've-degil-kapisi-74hc00',
    title: 'VE DEĞİL Kapısı (74HC00)',
    topics: ['lojik kapı', 've değil', 'nand', '74hc00', 'evrensel kapı'],
    summary: 'VE DEĞİL kapısı, VE kapısının tersini verir: çıkış yalnızca iki giriş de 1 iken 0’dır.',
    explanation: [
      'VE DEĞİL (NAND) kapısı, bir VE kapısının çıkışına evirici eklenmiş hâlidir: Y = (A · B)′. Girişlerden herhangi biri 0 ise çıkış 1’dir.',
      'NAND evrensel bir kapıdır: yalnızca NAND kapıları kullanılarak DEĞİL, VE, VEYA ve öteki bütün lojik işlevler kurulabilir. Tümdevre üretiminde en az transistörle yapılan kapılardan biri olduğu için sayısal tasarımın temel yapı taşıdır.',
    ],
    tryIt: ['İki girişi birbirine bağlayın (aynı anahtara): kapı eviriciye dönüşür.'],
    part: hc00(),
    a: 'U1.p1',
    b: 'U1.p2',
    y: 'U1.p3',
    unused: UNUSED_QUAD,
    logic: (a, b) => 1 - (a & b),
  }),
  gateDemo({
    id: 'veya-degil-kapisi-74hc02',
    title: 'VEYA DEĞİL Kapısı (74HC02)',
    topics: ['lojik kapı', 'veya değil', 'nor', '74hc02', 'evrensel kapı'],
    summary: 'VEYA DEĞİL kapısının çıkışı yalnızca iki giriş de 0 iken 1’dir.',
    explanation: [
      'VEYA DEĞİL (NOR) kapısı, VEYA kapısının evrilmiş hâlidir: Y = (A + B)′. Girişlerden herhangi biri 1 olduğunda çıkış 0’a iner.',
      'NOR da NAND gibi evrenseldir. 74HC02’nin bacak dizilimi öteki dörtlü kapılardan farklıdır: her kapının çıkışı girişlerinden önce gelir (1 numaralı bacak çıkış, 2 ve 3 giriştir). Tümdevre değiştirirken bacak dizilimini veri sayfasından denetlemek gerekir.',
    ],
    tryIt: ['Sonucu “Transistörlü VEYA DEĞİL Kapısı (RTL)” devresiyle karşılaştırın: aynı doğruluk tablosu.'],
    part: hc02(),
    a: 'U1.p2',
    b: 'U1.p3',
    y: 'U1.p1',
    unused: ['U1.p5', 'U1.p6', 'U1.p8', 'U1.p9', 'U1.p11', 'U1.p12'],
    logic: (a, b) => 1 - (a | b),
  }),
  gateDemo({
    id: 'ozel-veya-kapisi-74hc86',
    title: 'ÖZEL VEYA Kapısı (74HC86)',
    topics: ['lojik kapı', 'özel veya', 'xor', '74hc86', 'karşılaştırma', 'toplama'],
    summary: 'ÖZEL VEYA kapısının çıkışı, girişleri birbirinden farklı olduğunda 1’dir.',
    explanation: [
      'ÖZEL VEYA (XOR) kapısı girişlerini karşılaştırır: ikisi aynıysa çıkış 0, farklıysa 1’dir. Y = A ⊕ B biçiminde yazılır.',
      'İki kullanımı çok yaygındır. Birincisi toplamadır: iki bitin toplamının birler basamağı A ⊕ B’dir (1 + 1 = 10, birler basamağı 0). İkincisi denetimli eviricidir: girişlerden biri 1 yapılırsa öteki giriş evrilerek, 0 yapılırsa olduğu gibi çıkışa aktarılır.',
      'Vaviyen tesisatı da bir XOR’dur: iki anahtardan herhangi birinin konumu değişince lamba durum değiştirir.',
    ],
    tryIt: ['Bir anahtarı 1’de bırakıp ötekini çevirin: çıkış o girişin tersidir.'],
    part: hc86(),
    a: 'U1.p1',
    b: 'U1.p2',
    y: 'U1.p3',
    unused: UNUSED_QUAD,
    logic: (a, b) => a ^ b,
  }),
  {
    id: 'degil-kapisi-74hc04',
    title: 'DEĞİL Kapısı (74HC04)',
    category: CATEGORY,
    level: 1,
    topics: ['lojik kapı', 'değil', 'not', 'evirici', '74hc04'],
    summary: 'Evirici girişinin tersini verir: giriş 0 iken çıkış 1, giriş 1 iken çıkış 0’dır.',
    explanation: [
      'DEĞİL (NOT) kapısının tek girişi vardır ve çıkışı her zaman girişin tersidir: Y = A′. Bu yüzden evirici de denir.',
      '74HC04 altı evirici içerir. Burada ikisi art arda da bağlanmıştır: ikinci eviricinin çıkışı yeniden girişe eşittir (A″ = A). Çift evirme lojik olarak bir şey değiştirmez ama işareti tazeler; zayıf bir işareti güçlendirmek için tampon olarak kullanılır.',
    ],
    tryIt: ['Anahtarı çevirin: iki LED’den her zaman yalnızca biri yanar.'],
    parts: { PS1: supply(5), U1: hc04(), SW1: toggle('3'), R1: r(470), D1: led('red'), R2: r(470), D2: led('green') },
    nets: {
      VCC: ['PS1.pos', 'U1.p14', 'SW1.p1'],
      A: ['SW1.p2', 'U1.p1'],
      Y1: ['U1.p2', 'U1.p3', 'R1.1'],
      Y2: ['U1.p4', 'R2.1'],
      LED1: ['R1.2', 'D1.anode'],
      LED2: ['R2.2', 'D2.anode'],
      GND: ['PS1.neg', 'U1.p7', 'SW1.p3', 'D1.cathode', 'D2.cathode', 'U1.p5', 'U1.p9', 'U1.p11', 'U1.p13'],
    },
    ground: 'PS1.neg',
    rails: { plus: 'VCC', minus: 'GND' },
    logicSupply: 5,
    analysis: { type: 'interactive' },
    checks: [
      level('Birinci eviricinin çıkışı', 'U1.p2', 1, 'A = 0 → A′ = 1', inputs(0)),
      level('İkinci eviricinin çıkışı', 'U1.p4', 0, 'A″ = A = 0', inputs(0)),
      level('Birinci eviricinin çıkışı', 'U1.p2', 0, 'A = 1 → A′ = 0', inputs(1)),
      level('İkinci eviricinin çıkışı', 'U1.p4', 1, 'A″ = A = 1', inputs(1)),
    ],
  },
  (() => {
    const sw = switchNets([['U1.p1', 'U1.p2'], ['U1.p4', 'U1.p5']]);
    return {
      id: 'nand-evrensel-kapi',
      title: 'NAND Kapılarıyla VEYA İşlevi',
      category: CATEGORY,
      level: 2,
      topics: ['nand', 'evrensel kapı', 'veya', 'de morgan', '74hc00'],
      summary: 'Üç NAND kapısı bir VEYA kapısı oluşturur: iki giriş evrilir, sonuçları NAND’lenir.',
      explanation: [
        'Girişleri birbirine bağlanan NAND kapısı evirici olur: (A · A)′ = A′. İlk iki kapı böylece A′ ve B′ işaretlerini üretir.',
        'Üçüncü kapı bunları NAND’ler: (A′ · B′)′. De Morgan teoremine göre bu ifade A + B’ye eşittir. Yani tek tip kapıyla, tek bir tümdevreyle VEYA işlevi elde edilmiştir.',
        'Aynı yöntemle VE (NAND + evirici) ve öteki bütün işlevler kurulabilir. Tasarımcılar çoğu zaman elde kalan boş kapıları böyle değerlendirir; ayrı bir tümdevre eklemek gerekmez.',
      ],
      tryIt: ['Doğruluk tablosunu “VEYA Kapısı (74HC32)” devresiyle karşılaştırın.'],
      parts: { PS1: supply(5), U1: hc00(), SW1: toggle('3'), SW2: toggle('3'), R1: r(470), D1: led('green') },
      nets: {
        VCC: ['PS1.pos', 'U1.p14', ...sw.vcc],
        ...sw.nets,
        A_DEGIL: ['U1.p3', 'U1.p9'],
        B_DEGIL: ['U1.p6', 'U1.p10'],
        Y: ['U1.p8', 'R1.1'],
        LED: ['R1.2', 'D1.anode'],
        GND: ['PS1.neg', 'U1.p7', ...sw.gnd, 'D1.cathode', 'U1.p12', 'U1.p13'],
      },
      ground: 'PS1.neg',
      rails: { plus: 'VCC', minus: 'GND' },
      logicSupply: 5,
      analysis: { type: 'interactive' },
      checks: [
        ...truthTable(2, 'Çıkış Y', 'U1.p8', 'Y', (a, b) => a | b),
        level('A′ (birinci kapının çıkışı)', 'U1.p3', 0, 'A = 1 → A′ = 0', inputs(1, 0)),
        level('B′ (ikinci kapının çıkışı)', 'U1.p6', 1, 'B = 0 → B′ = 1', inputs(1, 0)),
      ],
    } satisfies CircuitRecipe;
  })(),
  (() => {
    const sw = switchNets([['U1.p1', 'U2.p1'], ['U1.p2', 'U2.p3']]);
    return {
      id: 'de-morgan-teoremi',
      title: 'De Morgan Teoremi',
      category: CATEGORY,
      level: 2,
      topics: ['de morgan', 'boole cebri', 'nand', 'sadeleştirme', 'lojik eşdeğerlik'],
      summary: '(A · B)′ ile A′ + B′ aynı işlevdir: iki ayrı devre, her giriş birleşiminde aynı çıkışı verir.',
      explanation: [
        'De Morgan teoremi, bir çarpımın tümleyeninin, tümleyenlerin toplamına eşit olduğunu söyler: (A · B)′ = A′ + B′. Benzer biçimde (A + B)′ = A′ · B′.',
        'Solda ifade bir NAND kapısıyla doğrudan kurulmuştur (kırmızı LED). Sağda girişler önce eviricilerden geçer, sonra VEYA kapısına girer (yeşil LED). Dört giriş birleşiminin hepsinde iki LED aynı durumdadır.',
        'Teorem, bir devreyi eldeki kapı türlerine uyarlamayı ve lojik ifadeleri sadeleştirmeyi sağlar.',
      ],
      tryIt: ['Anahtarları çevirip iki LED’in her zaman birlikte yanıp söndüğünü doğrulayın.'],
      parts: { PS1: supply(5), U1: hc00(), U2: hc04(), U3: hc32(), SW1: toggle('3'), SW2: toggle('3'), R1: r(470), D1: led('red'), R2: r(470), D2: led('green') },
      nets: {
        VCC: ['PS1.pos', 'U1.p14', 'U2.p14', 'U3.p14', ...sw.vcc],
        ...sw.nets,
        Y1: ['U1.p3', 'R1.1'],
        A_DEGIL: ['U2.p2', 'U3.p1'],
        B_DEGIL: ['U2.p4', 'U3.p2'],
        Y2: ['U3.p3', 'R2.1'],
        LED1: ['R1.2', 'D1.anode'],
        LED2: ['R2.2', 'D2.anode'],
        GND: [
          'PS1.neg', 'U1.p7', 'U2.p7', 'U3.p7', ...sw.gnd, 'D1.cathode', 'D2.cathode',
          'U1.p4', 'U1.p5', 'U1.p9', 'U1.p10', 'U1.p12', 'U1.p13',
          'U2.p5', 'U2.p9', 'U2.p11', 'U2.p13',
          'U3.p4', 'U3.p5', 'U3.p9', 'U3.p10', 'U3.p12', 'U3.p13',
        ],
      },
      ground: 'PS1.neg',
      rails: { plus: 'VCC', minus: 'GND' },
      logicSupply: 5,
      board: 'full',
      analysis: { type: 'interactive' },
      checks: [...truthTable(2, '(A · B)′ — NAND çıkışı', 'U1.p3', 'Y', (a, b) => 1 - (a & b)), ...truthTable(2, 'A′ + B′ — VEYA çıkışı', 'U3.p3', 'Y', (a, b) => (1 - a) | (1 - b))],
    } satisfies CircuitRecipe;
  })(),
  (() => {
    const sw = switchNets([['U1.p1', 'U2.p1'], ['U1.p2', 'U2.p2']]);
    return {
      id: 'yarim-toplayici',
      title: 'Yarım Toplayıcı',
      category: CATEGORY,
      level: 2,
      topics: ['toplayıcı', 'yarım toplayıcı', 'ikili toplama', 'xor', 'elde'],
      summary: 'İki biti toplar: toplam biti ÖZEL VEYA, elde biti VE kapısıyla elde edilir.',
      explanation: [
        'İkili toplamada 0 + 0 = 0, 0 + 1 = 1, 1 + 1 = 10’dur. Sonucun birler basamağına toplam (S), bir üst basamağa taşan bite elde (C) denir.',
        'Doğruluk tablosuna bakıldığında toplam bitinin girişler farklıyken 1 olduğu görülür: S = A ⊕ B. Elde yalnızca iki giriş de 1 iken oluşur: C = A · B. Böylece iki kapı bir toplama devresi oluşturur.',
        'Bu devre alt basamaktan gelen eldeyi hesaba katamadığı için yarım toplayıcı adını alır; çok bitli sayıları toplamak için tam toplayıcı gerekir.',
      ],
      tryIt: ['İki anahtarı da 1 yapın: toplam LED’i söner, elde LED’i yanar (1 + 1 = 10).'],
      parts: { PS1: supply(5), U1: hc86(), U2: hc08(), SW1: toggle('3'), SW2: toggle('3'), R1: r(470), D1: led('green'), R2: r(470), D2: led('red') },
      nets: {
        VCC: ['PS1.pos', 'U1.p14', 'U2.p14', ...sw.vcc],
        ...sw.nets,
        TOPLAM: ['U1.p3', 'R1.1'],
        ELDE: ['U2.p3', 'R2.1'],
        LED1: ['R1.2', 'D1.anode'],
        LED2: ['R2.2', 'D2.anode'],
        GND: ['PS1.neg', 'U1.p7', 'U2.p7', ...sw.gnd, 'D1.cathode', 'D2.cathode', ...UNUSED_QUAD, ...UNUSED_QUAD.map((pin) => pin.replace('U1', 'U2'))],
      },
      ground: 'PS1.neg',
      rails: { plus: 'VCC', minus: 'GND' },
      logicSupply: 5,
      analysis: { type: 'interactive' },
      checks: [...truthTable(2, 'Toplam (S)', 'U1.p3', 'S', (a, b) => a ^ b), ...truthTable(2, 'Elde (C)', 'U2.p3', 'C', (a, b) => a & b)],
    } satisfies CircuitRecipe;
  })(),
  (() => {
    const sw = switchNets([['U1.p1', 'U2.p1'], ['U1.p2', 'U2.p2'], ['U1.p5', 'U2.p5']]);
    return {
      id: 'tam-toplayici',
      title: 'Tam Toplayıcı',
      category: CATEGORY,
      level: 3,
      topics: ['toplayıcı', 'tam toplayıcı', 'ikili toplama', 'elde girişi', 'aritmetik'],
      summary: 'Üç biti toplar (A, B ve önceki basamağın eldesi): iki yarım toplayıcı ve bir VEYA kapısı.',
      explanation: [
        'Çok bitli sayılar toplanırken her basamakta üç bit toplanır: iki sayının o basamaktaki bitleri ve alt basamaktan gelen elde. Tam toplayıcı bunu yapar; burada üçüncü anahtar (C) elde girişidir.',
        'Devre iki yarım toplayıcıdan oluşur. Birincisi A ile B’yi toplar; ikincisi bu ara toplamı elde girişiyle toplar: S = (A ⊕ B) ⊕ C. Yarım toplayıcılardan herhangi biri elde üretirse çıkış eldesi 1 olur: C_çıkış = A · B + (A ⊕ B) · C.',
        'Dört tam toplayıcı elde çıkışlarından zincirlenirse dört bitlik iki sayı toplanır. İşlemcilerin aritmetik birimi bu yapının hızlandırılmış biçimlerini kullanır.',
      ],
      tryIt: ['Üç anahtarı da 1 yapın: 1 + 1 + 1 = 11, iki LED de yanar.'],
      parts: { PS1: supply(5), U1: hc86(), U2: hc08(), U3: hc32(), SW1: toggle('3'), SW2: toggle('3'), SW3: toggle('3'), R1: r(470), D1: led('green'), R2: r(470), D2: led('red') },
      nets: {
        VCC: ['PS1.pos', 'U1.p14', 'U2.p14', 'U3.p14', ...sw.vcc],
        ...sw.nets,
        ARA_TOPLAM: ['U1.p3', 'U1.p4', 'U2.p4'],
        TOPLAM: ['U1.p6', 'R1.1'],
        ELDE1: ['U2.p3', 'U3.p1'],
        ELDE2: ['U2.p6', 'U3.p2'],
        ELDE: ['U3.p3', 'R2.1'],
        LED1: ['R1.2', 'D1.anode'],
        LED2: ['R2.2', 'D2.anode'],
        GND: [
          'PS1.neg', 'U1.p7', 'U2.p7', 'U3.p7', ...sw.gnd, 'D1.cathode', 'D2.cathode',
          'U1.p9', 'U1.p10', 'U1.p12', 'U1.p13',
          'U2.p9', 'U2.p10', 'U2.p12', 'U2.p13',
          'U3.p4', 'U3.p5', 'U3.p9', 'U3.p10', 'U3.p12', 'U3.p13',
        ],
      },
      ground: 'PS1.neg',
      rails: { plus: 'VCC', minus: 'GND' },
      logicSupply: 5,
      board: 'full',
      analysis: { type: 'interactive' },
      checks: [...truthTable(3, 'Toplam (S)', 'U1.p6', 'S', (a, b, carry) => a ^ b ^ carry), ...truthTable(3, 'Elde çıkışı', 'U3.p3', 'C_çıkış', (a, b, carry) => (a & b) | ((a ^ b) & carry))],
    } satisfies CircuitRecipe;
  })(),
  (() => {
    const sw = switchNets([['U2.p1'], ['U2.p4'], ['U1.p1', 'U2.p5']]);
    return {
      id: 'coklayici-2-1',
      title: '2’den 1’e Çoklayıcı (Veri Seçici)',
      category: CATEGORY,
      level: 2,
      topics: ['çoklayıcı', 'multiplexer', 'mux', 'veri seçici', 'seçme girişi'],
      summary: 'Seçme girişi (C) hangi verinin çıkışa aktarılacağını belirler: C = 0 iken A, C = 1 iken B.',
      explanation: [
        'Çoklayıcı, birden çok girişten birini seçip çıkışa bağlayan sayısal bir anahtardır. Burada iki veri girişi (A, B) ve bir seçme girişi (üçüncü anahtar, C) vardır.',
        'Her veri girişi bir VE kapısından geçer. Kapılardan biri seçme işaretinin kendisiyle, öteki tersiyle açılır; böylece her an yalnızca bir kapı verisini geçirir. VEYA kapısı iki yolu birleştirir: Y = A · C′ + B · C.',
        'Çoklayıcılar, tek bir hattı birkaç kaynak arasında paylaştırmak için kullanılır: bellek adresleme, veri yolu seçimi, gösterge taraması gibi.',
      ],
      tryIt: ['C = 0 iken A anahtarını çevirin: çıkış onu izler, B’nin etkisi yoktur. C = 1 yapıp aynısını B ile deneyin.'],
      parts: { PS1: supply(5), U1: hc04(), U2: hc08(), U3: hc32(), SW1: toggle('3'), SW2: toggle('3'), SW3: toggle('3'), R1: r(470), D1: led('green') },
      nets: {
        VCC: ['PS1.pos', 'U1.p14', 'U2.p14', 'U3.p14', ...sw.vcc],
        ...sw.nets,
        C_DEGIL: ['U1.p2', 'U2.p2'],
        YOL_A: ['U2.p3', 'U3.p1'],
        YOL_B: ['U2.p6', 'U3.p2'],
        Y: ['U3.p3', 'R1.1'],
        LED: ['R1.2', 'D1.anode'],
        GND: [
          'PS1.neg', 'U1.p7', 'U2.p7', 'U3.p7', ...sw.gnd, 'D1.cathode',
          'U1.p3', 'U1.p5', 'U1.p9', 'U1.p11', 'U1.p13',
          'U2.p9', 'U2.p10', 'U2.p12', 'U2.p13',
          'U3.p4', 'U3.p5', 'U3.p9', 'U3.p10', 'U3.p12', 'U3.p13',
        ],
      },
      ground: 'PS1.neg',
      rails: { plus: 'VCC', minus: 'GND' },
      logicSupply: 5,
      board: 'full',
      analysis: { type: 'interactive' },
      checks: truthTable(3, 'Çıkış Y', 'U3.p3', 'Y', (a, b, select) => (select ? b : a)),
    } satisfies CircuitRecipe;
  })(),
  (() => {
    const sw = switchNets([['U1.p1', 'U2.p1', 'U3.p1'], ['U1.p3', 'U2.p5', 'U3.p2']]);
    return {
      id: 'bir-bit-karsilastirici',
      title: 'Bir Bitlik Büyüklük Karşılaştırıcı',
      category: CATEGORY,
      level: 2,
      topics: ['karşılaştırıcı', 'büyüklük karşılaştırma', 'eşitlik', 'xnor', 'sayısal karşılaştırıcı'],
      summary: 'İki biti karşılaştırır ve üç çıkıştan birini 1 yapar: A > B, A = B ya da A < B.',
      explanation: [
        'A, B’den büyükse A = 1 ve B = 0’dır: A > B çıkışı A · B′ ile bulunur. Tersi için A < B = A′ · B yazılır. İki bit eşitse ÖZEL VEYA 0 verir; evrildiğinde eşitlik çıkışı elde edilir: (A ⊕ B)′.',
        'Her an üç LED’den yalnızca biri yanar. Çok bitli sayılar en yüksek basamaktan başlanarak aynı mantıkla karşılaştırılır; 74HC85 dört bitlik sayılar için bu işi tek tümdevrede yapar.',
      ],
      tryIt: ['Dört giriş birleşimini deneyin; eşitlik LED’i iki durumda (00 ve 11) yanar.'],
      parts: {
        PS1: supply(5),
        U1: hc04(),
        U2: hc08(),
        U3: hc86(),
        SW1: toggle('3'),
        SW2: toggle('3'),
        R1: r(470),
        D1: led('red'),
        R2: r(470),
        D2: led('green'),
        R3: r(470),
        D3: led('yellow'),
      },
      nets: {
        VCC: ['PS1.pos', 'U1.p14', 'U2.p14', 'U3.p14', ...sw.vcc],
        ...sw.nets,
        A_DEGIL: ['U1.p2', 'U2.p4'],
        B_DEGIL: ['U1.p4', 'U2.p2'],
        FARKLI: ['U3.p3', 'U1.p5'],
        BUYUK: ['U2.p3', 'R1.1'],
        ESIT: ['U1.p6', 'R2.1'],
        KUCUK: ['U2.p6', 'R3.1'],
        LED1: ['R1.2', 'D1.anode'],
        LED2: ['R2.2', 'D2.anode'],
        LED3: ['R3.2', 'D3.anode'],
        GND: [
          'PS1.neg', 'U1.p7', 'U2.p7', 'U3.p7', ...sw.gnd, 'D1.cathode', 'D2.cathode', 'D3.cathode',
          'U1.p9', 'U1.p11', 'U1.p13',
          'U2.p9', 'U2.p10', 'U2.p12', 'U2.p13',
          'U3.p4', 'U3.p5', 'U3.p9', 'U3.p10', 'U3.p12', 'U3.p13',
        ],
      },
      ground: 'PS1.neg',
      rails: { plus: 'VCC', minus: 'GND' },
      logicSupply: 5,
      board: 'full',
      analysis: { type: 'interactive' },
      checks: [
        ...truthTable(2, 'A > B çıkışı', 'U2.p3', 'A > B', (a, b) => a & (1 - b)),
        ...truthTable(2, 'A = B çıkışı', 'U1.p6', 'A = B', (a, b) => 1 - (a ^ b)),
        ...truthTable(2, 'A < B çıkışı', 'U2.p6', 'A < B', (a, b) => (1 - a) & b),
      ],
    } satisfies CircuitRecipe;
  })(),
  (() => {
    const sw = switchNets([['U1.p1'], ['U1.p2'], ['U1.p5']]);
    return {
      id: 'eslik-biti-uretici',
      title: 'Eşlik (Parite) Biti Üreteci',
      category: CATEGORY,
      level: 2,
      topics: ['eşlik biti', 'parite', 'hata sezme', 'xor', 'veri iletimi'],
      summary: 'Art arda iki ÖZEL VEYA kapısı, üç girişteki 1’lerin sayısı tek olduğunda çıkışı 1 yapar.',
      explanation: [
        'ÖZEL VEYA kapıları zincirlendiğinde çıkış, girişlerdeki 1’lerin sayısının tek mi çift mi olduğunu gösterir: P = A ⊕ B ⊕ C. 1’lerin sayısı tekse P = 1’dir.',
        'Veri iletiminde bu bit veriyle birlikte gönderilir; böylece toplam 1 sayısı hep çift olur (çift eşlik). Alıcı aynı hesabı yapar: yolda tek bir bit bozulmuşsa sayı tek çıkar ve hata fark edilir. Hangi bitin bozulduğu ise bu yöntemle bulunamaz.',
      ],
      tryIt: ['Anahtarlardan herhangi birini çevirin: çıkış her seferinde durum değiştirir.'],
      parts: { PS1: supply(5), U1: hc86(), SW1: toggle('3'), SW2: toggle('3'), SW3: toggle('3'), R1: r(470), D1: led('green') },
      nets: {
        VCC: ['PS1.pos', 'U1.p14', ...sw.vcc],
        ...sw.nets,
        ARA: ['U1.p3', 'U1.p4'],
        P: ['U1.p6', 'R1.1'],
        LED: ['R1.2', 'D1.anode'],
        GND: ['PS1.neg', 'U1.p7', ...sw.gnd, 'D1.cathode', 'U1.p9', 'U1.p10', 'U1.p12', 'U1.p13'],
      },
      ground: 'PS1.neg',
      rails: { plus: 'VCC', minus: 'GND' },
      logicSupply: 5,
      analysis: { type: 'interactive' },
      checks: truthTable(3, 'Eşlik biti P', 'U1.p6', 'P', (a, b, third) => a ^ b ^ third),
    } satisfies CircuitRecipe;
  })(),
  (() => {
    const sw = switchNets([['U1.p1'], ['U1.p2'], ['U1.p3']]);
    const outputs = ['U1.p15', 'U1.p14', 'U1.p13', 'U1.p12', 'U1.p11', 'U1.p10', 'U1.p9', 'U1.p7'];
    const leds = Object.fromEntries(outputs.map((_pin, index) => [`D${index + 1}`, led(index % 2 === 0 ? 'red' : 'yellow')]));
    const outputNets = Object.fromEntries(outputs.map((pin, index) => [`Y${index}`, [pin, `D${index + 1}.cathode`]]));
    const selected = (value: number) => inputs(value & 1, (value >> 1) & 1, (value >> 2) & 1);
    return {
      id: 'kod-cozucu-74hc138',
      title: '3’ten 8’e Kod Çözücü (74HC138)',
      category: CATEGORY,
      level: 2,
      topics: ['kod çözücü', 'decoder', '74hc138', 'adres çözme', 'aktif düşük'],
      summary: 'Üç bitlik ikili sayı, sekiz çıkıştan yalnızca birini seçer: seçilen çıkış 0’a iner ve LED’i yanar.',
      explanation: [
        'Kod çözücü, n bitlik bir ikili sayıyı 2ⁿ ayrı çıkıştan birine çevirir. 74HC138’in üç adres girişi (A en düşük, C en yüksek basamak) ve sekiz çıkışı vardır.',
        'Çıkışlar aktif düşüktür: seçilen çıkış 0, ötekiler 1’dir. LED’lerin anotları ortak bir dirençle +5 V’a, katotları çıkışlara bağlıdır; yalnızca seçilen çıkışın LED’inden akım geçer. Aynı anda tek LED yandığı için tek direnç yeter.',
        'Üç yetkilendirme girişi (G1 = 1, G2A′ = G2B′ = 0) tümdevreyi etkinleştirir. Kod çözücüler bellek ve çevre birimi seçmede (adres çözme) kullanılır.',
      ],
      tryIt: ['Anahtarlarla 000’dan 111’e kadar sayın: yanan LED sırayla ilerler.'],
      parts: { PS1: supply(5), U1: hc138(), SW1: toggle('3'), SW2: toggle('3'), SW3: toggle('3'), R1: r(330), ...leds },
      nets: {
        VCC: ['PS1.pos', 'U1.p16', 'U1.p6', 'R1.1', ...sw.vcc],
        ...sw.nets,
        ANOT: ['R1.2', ...outputs.map((_pin, index) => `D${index + 1}.anode`)],
        ...outputNets,
        GND: ['PS1.neg', 'U1.p8', 'U1.p4', 'U1.p5', ...sw.gnd],
      },
      ground: 'PS1.neg',
      rails: { plus: 'VCC', minus: 'GND' },
      logicSupply: 5,
      board: 'full',
      analysis: { type: 'interactive' },
      checks: [
        level('Y0 çıkışı', 'U1.p15', 0, 'CBA = 000 → Y0 seçili (0)', selected(0)),
        level('Y5 çıkışı', 'U1.p10', 1, 'CBA = 000 → Y5 seçili değil (1)', selected(0)),
        reports('1. LED (Y0)', 'D1', 'lit', true, 'seçilen çıkışın LED’i yanar', selected(0)),
        level('Y5 çıkışı', 'U1.p10', 0, 'CBA = 101 → Y5 seçili (0)', selected(5)),
        level('Y0 çıkışı', 'U1.p15', 1, 'CBA = 101 → Y0 seçili değil (1)', selected(5)),
        reports('6. LED (Y5)', 'D6', 'lit', true, 'seçilen çıkışın LED’i yanar', selected(5)),
        reports('1. LED (Y0)', 'D1', 'lit', false, 'öteki LED’ler sönük', selected(5)),
        level('Y7 çıkışı', 'U1.p7', 0, 'CBA = 111 → Y7 seçili (0)', selected(7)),
        amp('Yanan LED’in akımı', 'R1.1', junctionLoopCurrent(5, 330 + 50, LED_JUNCTION.yellow), 'I = (5 V − V_LED) / (R1 + 50 Ω)', { ...selected(7), tolerance: 0.03 }),
      ],
    } satisfies CircuitRecipe;
  })(),
  (() => {
    const sum = ['U1.p4', 'U1.p1', 'U1.p13', 'U1.p10', 'U1.p9'];
    const dip = (value: number) => ({ switch1: (value & 1) === 1, switch2: (value & 2) === 2, switch3: (value & 4) === 4, switch4: (value & 8) === 8 });
    const numbers = (a: number, b: number) => when(`A = ${a}, B = ${b} iken`, { SW1: dip(a), SW2: dip(b) });
    const result = (a: number, b: number): Check[] =>
      sum.map((pin, index) => {
        const bit = ((a + b) >> index) & 1;
        return level(index === 4 ? 'Elde çıkışı (C4)' : `Toplam biti S${index + 1}`, pin, bit as 0 | 1, `${a} + ${b} = ${a + b} = ${(a + b).toString(2).padStart(5, '0')}₂`, numbers(a, b));
      });
    return {
      id: 'dort-bit-toplayici-74hc283',
      title: 'Dört Bitlik Toplayıcı (74HC283)',
      category: CATEGORY,
      level: 3,
      topics: ['toplayıcı', '74hc283', 'ikili toplama', 'dip anahtar', 'aritmetik'],
      summary: 'İki DIP anahtarla girilen dört bitlik iki sayı toplanır; sonuç beş LED’de ikili olarak görülür.',
      explanation: [
        '74HC283, dört tam toplayıcıyı ve aralarındaki elde zincirini tek tümdevrede toplar. A1–A4 ve B1–B4 girişlerine verilen iki sayının toplamı S1–S4 çıkışlarında, taşan elde C4 çıkışında görülür. 1 numaralı bitler en düşük basamaktır.',
        'Sayılar DIP anahtarlarla girilir. Açık bir anahtar girişi boşta bırakacağı için her giriş 10 kΩ’luk bir dirençle toprağa çekilmiştir; dokuz bacaklı direnç ağı sekiz direnci tek gövdede sağlar. Anahtar kapandığında giriş +5 V’a bağlanır.',
        'Örnek: 5 + 6 = 11 için A = 0101, B = 0110 girilir; çıkış 01011 olur (elde 0, toplam 1011).',
      ],
      tryIt: ['A = 9 (1001), B = 8 (1000) girin: sonuç 17’dir; toplam bitleri 0001 olur ve elde LED’i yanar.', 'C0 girişini +5 V’a bağlayın: sonuca 1 eklenir.'],
      parts: {
        PS1: supply(5),
        U1: hc283(),
        SW1: dip4([true, false, true, false]),
        SW2: dip4([false, true, true, false]),
        RN1: sip9(10_000),
        R1: r(470),
        R2: r(470),
        R3: r(470),
        R4: r(470),
        R5: r(470),
        D1: led('green'),
        D2: led('green'),
        D3: led('green'),
        D4: led('green'),
        D5: led('red'),
      },
      nets: {
        VCC: ['PS1.pos', 'U1.p16', 'SW1.p1', 'SW1.p2', 'SW1.p3', 'SW1.p4', 'SW2.p1', 'SW2.p2', 'SW2.p3', 'SW2.p4'],
        A1: ['SW1.p8', 'U1.p5', 'RN1.p2'],
        A2: ['SW1.p7', 'U1.p3', 'RN1.p3'],
        A3: ['SW1.p6', 'U1.p14', 'RN1.p4'],
        A4: ['SW1.p5', 'U1.p12', 'RN1.p5'],
        B1: ['SW2.p8', 'U1.p6', 'RN1.p6'],
        B2: ['SW2.p7', 'U1.p2', 'RN1.p7'],
        B3: ['SW2.p6', 'U1.p15', 'RN1.p8'],
        B4: ['SW2.p5', 'U1.p11', 'RN1.p9'],
        S1: ['U1.p4', 'R1.1'],
        S2: ['U1.p1', 'R2.1'],
        S3: ['U1.p13', 'R3.1'],
        S4: ['U1.p10', 'R4.1'],
        C4: ['U1.p9', 'R5.1'],
        LED1: ['R1.2', 'D1.anode'],
        LED2: ['R2.2', 'D2.anode'],
        LED3: ['R3.2', 'D3.anode'],
        LED4: ['R4.2', 'D4.anode'],
        LED5: ['R5.2', 'D5.anode'],
        GND: ['PS1.neg', 'U1.p8', 'U1.p7', 'RN1.p1', 'D1.cathode', 'D2.cathode', 'D3.cathode', 'D4.cathode', 'D5.cathode'],
      },
      ground: 'PS1.neg',
      rails: { plus: 'VCC', minus: 'GND' },
      logicSupply: 5,
      board: 'full',
      analysis: { type: 'interactive' },
      checks: [...result(5, 6), ...result(9, 8), ...result(15, 15)],
    } satisfies CircuitRecipe;
  })(),
  (() => {
    const segments = { a: ['U1.p13', 'DS1.p7'], b: ['U1.p12', 'DS1.p6'], c: ['U1.p11', 'DS1.p4'], d: ['U1.p10', 'DS1.p2'], e: ['U1.p9', 'DS1.p1'], f: ['U1.p15', 'DS1.p9'], g: ['U1.p14', 'DS1.p10'] } as const;
    const resistors = Object.fromEntries(Object.keys(segments).map((_segment, index) => [`R${index + 1}`, r(330)]));
    const segmentNets = Object.fromEntries(
      Object.entries(segments).flatMap(([segment, [output, display]], index) => [
        [`CIKIS_${segment.toUpperCase()}`, [output, `R${index + 1}.1`]],
        [`PARCA_${segment.toUpperCase()}`, [`R${index + 1}.2`, display]],
      ]),
    );
    const digit = (value: number) =>
      when(`giriş ${value.toString(2).padStart(4, '0')} (${value}) iken`, { SW1: { switch1: (value & 1) === 1, switch2: (value & 2) === 2, switch3: (value & 4) === 4, switch4: (value & 8) === 8 } });
    return {
      id: 'bcd-yedi-parcali-cd4511',
      title: 'BCD’den Yedi Parçalı Göstergeye Kod Çözücü (CD4511)',
      category: CATEGORY,
      level: 3,
      topics: ['bcd', 'yedi parçalı gösterge', 'cd4511', 'kod çözücü', 'gösterge sürücü'],
      summary: 'DIP anahtarla girilen dört bitlik sayı, CD4511 tarafından rakama çevrilip göstergede gösterilir.',
      explanation: [
        'İkili kodlanmış onlu (BCD) gösterimde her onluk rakam dört bitle yazılır: 0000 = 0 … 1001 = 9. Bir rakamı yedi parçalı göstergede göstermek için hangi parçaların yanacağı belirlenmelidir; CD4511 bu dönüşümü yapar.',
        'Tümdevrenin dört girişi (A en düşük basamak) ve yedi parça çıkışı (a–g) vardır. Çıkışlar ortak katotlu göstergeyi dirençler üzerinden doğrudan sürer. Lamba sınama (LT′) ve karartma (BL′) girişleri +5 V’a, tutma girişi (LE) toprağa bağlıdır: çıkış girişi sürekli izler.',
        '1001’den büyük girişler geçerli bir BCD rakamı değildir; CD4511 bu durumda göstergeyi karartır. CD4000 ailesinin sıradan çıkışları ancak birkaç miliamper verebilir; CD4511’in çıkışlarında ise gösterge için güçlü bir transistör katı vardır ve parça başına 25 mA’e kadar akım verir. Bedeli küçük bir gerilim kaybıdır: 5 V beslemede yüksek çıkış yükteyken yaklaşık 4,3 V’tur.',
      ],
      tryIt: ['DIP anahtarlarla 0’dan 9’a kadar sayın.', '1010 (10) girin: gösterge kararır.'],
      parts: { PS1: supply(5), U1: cd4511(), SW1: dip4([true, false, true, false]), R8: r(10_000), R9: r(10_000), R10: r(10_000), R11: r(10_000), DS1: sevenSegment(), ...resistors },
      nets: {
        VCC: ['PS1.pos', 'U1.p16', 'U1.p3', 'U1.p4', 'SW1.p1', 'SW1.p2', 'SW1.p3', 'SW1.p4'],
        A: ['SW1.p8', 'U1.p7', 'R8.1'],
        B: ['SW1.p7', 'U1.p1', 'R9.1'],
        C: ['SW1.p6', 'U1.p2', 'R10.1'],
        D: ['SW1.p5', 'U1.p6', 'R11.1'],
        ...segmentNets,
        GND: ['PS1.neg', 'U1.p8', 'U1.p5', 'R8.2', 'R9.2', 'R10.2', 'R11.2', 'DS1.p3', 'DS1.p8'],
      },
      ground: 'PS1.neg',
      rails: { plus: 'VCC', minus: 'GND' },
      logicSupply: 5,
      board: 'full',
      analysis: { type: 'interactive' },
      checks: [
        reports('Göstergedeki rakam', 'DS1', 'character', '5', '0101 → a, c, d, f, g parçaları', digit(5)),
        volt('a parçası çıkış gerilimi', 'U1.p13', 4.55 - 40 * junctionLoopCurrent(4.55, 330 + 40, LED_JUNCTION.red), 'V = 4,55 V − I · 40 Ω (CD4511’in tipik çıkışı): yük altında ≈ 4,3 V', { ...digit(5), tolerance: 0.02 }),
        level('b parçası çıkışı', 'U1.p12', 0, '5 rakamında b sönüktür', digit(5)),
        reports('Göstergedeki rakam', 'DS1', 'character', '2', '0010 → a, b, d, e, g parçaları', digit(2)),
        reports('Göstergedeki rakam', 'DS1', 'character', '8', '1000 → yedi parçanın tümü', digit(8)),
        reports('Göstergedeki rakam', 'DS1', 'character', '0', '0000 → g dışındaki parçalar', digit(0)),
        amp('a parçasının akımı', 'DS1.p7', junctionLoopCurrent(4.55, 330 + 40, LED_JUNCTION.red), 'I = (4,55 V − V_LED) / (R1 + 40 Ω); 4,55 V ve 40 Ω CD4511’in çıkışıdır', { ...digit(8), tolerance: 0.03 }),
      ],
    } satisfies CircuitRecipe;
  })(),
  {
    id: 'sr-mandal-nand',
    title: 'NAND Kapılı SR Mandal',
    category: CATEGORY,
    level: 2,
    topics: ['mandal', 'latch', 'sr', 'bellek', 'çapraz bağlı kapılar', 'nand'],
    summary: 'Çapraz bağlı iki NAND kapısı bir bit saklar: bir buton kurar (Q = 1), öteki siler (Q = 0).',
    explanation: [
      'Her kapının çıkışı ötekinin girişine geri bağlıdır. Bu geri besleme devreye iki kararlı durum kazandırır: Q = 1 ya da Q = 0. Girişlere dokunulmadıkça devre bulunduğu durumu korur; bu, en basit bellek elemanıdır.',
      'Girişler aktif düşüktür ve dirençlerle +5 V’a çekilidir. S′ butonu Q’yu 1 yapar (kur), R′ butonu 0 yapar (sil). Butonlar bırakıldığında son durum saklanır.',
      'İki butona birden basılırsa iki çıkış da 1 olur; Q ile Q′ artık birbirinin tersi değildir. Butonlar aynı anda bırakıldığında hangi durumun kalacağı belli olmaz; bu yüzden bu birleşim yasaktır.',
    ],
    tryIt: ['Etkileşimli simülasyonda SW1’e basıp bırakın: Q yanık kalır. SW2’ye basıp bırakın: söner.'],
    parts: { PS1: supply(5), U1: hc00(), R1: r(10_000), R2: r(10_000), SW1: button(), SW2: button(), R3: r(470), D1: led('green'), R4: r(470), D2: led('red') },
    nets: {
      VCC: ['PS1.pos', 'U1.p14', 'R1.1', 'R2.1'],
      KUR: ['R1.2', 'U1.p1', 'SW1.p1'],
      SIL: ['R2.2', 'U1.p5', 'SW2.p1'],
      Q: ['U1.p3', 'U1.p4', 'R3.1'],
      Q_DEGIL: ['U1.p6', 'U1.p2', 'R4.1'],
      LED1: ['R3.2', 'D1.anode'],
      LED2: ['R4.2', 'D2.anode'],
      GND: ['PS1.neg', 'U1.p7', 'SW1.p3', 'SW2.p3', 'D1.cathode', 'D2.cathode', 'U1.p9', 'U1.p10', 'U1.p12', 'U1.p13'],
    },
    ground: 'PS1.neg',
    rails: { plus: 'VCC', minus: 'GND' },
    logicSupply: 5,
    analysis: { type: 'interactive' },
    checks: (() => {
      const set = when('kur butonuna (SW1) basılıyken', { SW1: { pressed: true }, SW2: { pressed: false } });
      const reset = when('sil butonuna (SW2) basılıyken', { SW1: { pressed: false }, SW2: { pressed: true } });
      const both = when('iki butona birden basılıyken', { SW1: { pressed: true }, SW2: { pressed: true } });
      return [
        level('Q', 'U1.p3', 1, 'S′ = 0 → Q = 1', set),
        level('Q′', 'U1.p6', 0, 'Q′ = (Q · R′)′ = 0', set),
        level('Q', 'U1.p3', 0, 'R′ = 0 → Q′ = 1 → Q = 0', reset),
        level('Q′', 'U1.p6', 1, 'R′ = 0 → Q′ = 1', reset),
        level('Q', 'U1.p3', 1, 'yasak durum: iki çıkış da 1', both),
        level('Q′', 'U1.p6', 1, 'yasak durum: iki çıkış da 1', both),
      ];
    })(),
  },
  {
    id: 'd-flip-flop-74hc74',
    title: 'D Flip-Flop (74HC74)',
    category: CATEGORY,
    level: 2,
    topics: ['flip-flop', 'd flip-flop', '74hc74', 'saat darbesi', 'yükselen kenar', 'bellek'],
    summary: 'D girişindeki değer, saat işaretinin yükselen kenarında Q çıkışına aktarılır ve bir sonraki kenara kadar saklanır.',
    explanation: [
      'Mandal, girişi etkin olduğu sürece çıkışını değiştirir. Flip-flop ise yalnızca saat işaretinin kenarında, yani bir anda örnekler: 74HC74, saat 0’dan 1’e geçerken D girişine bakar ve gördüğü değeri Q’ya yazar. Kenarlar arasında D ne olursa olsun Q değişmez.',
      'Fonksiyon üreteci saniyede bir saat darbesi verir. Anahtarı çevirdiğinizde Q hemen değil, bir sonraki yükselen kenarda değişir. Q′ her zaman Q’nun tersidir.',
      'Kurma (PRE′) ve silme (CLR′) girişleri saatten bağımsızdır ve aktif düşüktür; burada +5 V’a bağlanıp devre dışı bırakılmıştır. Kullanılmayan ikinci flip-flopun girişleri de sabit düzeylere bağlıdır.',
    ],
    tryIt: ['Etkileşimli simülasyonda anahtarı çevirin ve Q’nun ancak saat kenarında değiştiğini izleyin.', 'Lojik analizörde saat, D ve Q işaretlerini birlikte görüntüleyin.'],
    parts: { PS1: supply(5), FG1: generator('square', 1, '1', 2.5, 2.5), U1: hc74(), SW1: toggle('1'), R1: r(470), D1: led('green'), R2: r(470), D2: led('red') },
    nets: {
      VCC: ['PS1.pos', 'U1.p14', 'U1.p1', 'U1.p4', 'U1.p10', 'U1.p13', 'SW1.p1'],
      D: ['SW1.p2', 'U1.p2'],
      SAAT: ['FG1.out', 'U1.p3'],
      Q: ['U1.p5', 'R1.1'],
      Q_DEGIL: ['U1.p6', 'R2.1'],
      LED1: ['R1.2', 'D1.anode'],
      LED2: ['R2.2', 'D2.anode'],
      GND: ['PS1.neg', 'FG1.gnd', 'U1.p7', 'SW1.p3', 'U1.p11', 'U1.p12', 'D1.cathode', 'D2.cathode'],
    },
    ground: 'PS1.neg',
    rails: { plus: 'VCC', minus: 'GND' },
    logicSupply: 5,
    analysis: { type: 'transient', stopTime: 2.5, timeStep: 0.005 },
    instruments: { logicAnalyzer: ['U1.p3', 'U1.p2', 'U1.p5'] },
    checks: [
      level('Q (t = 0,3 s)', 'U1.p5', 1, 'üreteç t = 0’da yükselerek başlar: ilk kenarda D = 1 örneklenir', { ...inputs(1), at: 0.3 }),
      level('Q′ (t = 0,3 s)', 'U1.p6', 0, 'Q′ = Q’nun tersi', { ...inputs(1), at: 0.3 }),
      level('Q (t = 2,4 s)', 'U1.p5', 1, 'D değişmedikçe sonraki kenarlar da 1 yazar', { ...inputs(1), at: 2.4 }),
      level('Q (t = 2,4 s)', 'U1.p5', 0, 'D = 0: kenarlarda 0 örneklenir', { ...inputs(0), at: 2.4 }),
      level('Q′ (t = 2,4 s)', 'U1.p6', 1, 'Q′ = Q’nun tersi', { ...inputs(0), at: 2.4 }),
    ],
  },
  {
    id: 'frekans-bolucu-74hc74',
    title: 'Frekans Bölücü ve İki Bitlik Sayıcı (74HC74)',
    category: CATEGORY,
    level: 3,
    topics: ['frekans bölücü', 'sayıcı', 'asenkron sayıcı', 't flip-flop', '74hc74', 'ikili sayma'],
    summary: 'Q′ çıkışı D girişine bağlanan flip-flop her saat darbesinde durum değiştirir: frekans ikiye bölünür.',
    explanation: [
      'D girişi kendi Q′ çıkışına bağlanırsa flip-flop her yükselen kenarda bir önceki durumunun tersini alır. Çıkış, saat işaretinin iki periyodunda bir tam periyot tamamlar: frekans yarıya iner, görev oranı tam %50 olur.',
      'İkinci flip-flop birincinin Q′ çıkışıyla saatlenir ve frekansı bir kez daha ikiye böler: 8 Hz’lik saat işaretinden 4 Hz ve 2 Hz elde edilir. İki çıkış birlikte okunduğunda 00, 01, 10, 11 diye sayan iki bitlik bir ikili sayıcı görülür.',
      'Her kat bir öncekinin çıkışıyla tetiklendiği için bu yapıya asenkron (dalgacıklı) sayıcı denir. Kuvars saatlerde 32 768 Hz’lik kristal işareti, böyle on beş kat art arda ikiye bölünerek saniyede bir darbeye indirilir.',
    ],
    tryIt: ['Lojik analizörde saat, Q1 ve Q2 işaretlerini üst üste izleyin.', 'Üretecin frekansını değiştirin: çıkışlar hep girişin yarısı ve dörtte biridir.'],
    parts: { PS1: supply(5), FG1: generator('square', 8, '1', 2.5, 2.5), U1: hc74(), R1: r(470), D1: led('green'), R2: r(470), D2: led('red') },
    nets: {
      VCC: ['PS1.pos', 'U1.p14', 'U1.p1', 'U1.p4', 'U1.p10', 'U1.p13'],
      SAAT: ['FG1.out', 'U1.p3'],
      Q1_DEGIL: ['U1.p6', 'U1.p2', 'U1.p11'],
      Q1: ['U1.p5', 'R1.1'],
      Q2_DEGIL: ['U1.p8', 'U1.p12'],
      Q2: ['U1.p9', 'R2.1'],
      LED1: ['R1.2', 'D1.anode'],
      LED2: ['R2.2', 'D2.anode'],
      GND: ['PS1.neg', 'FG1.gnd', 'U1.p7', 'D1.cathode', 'D2.cathode'],
    },
    ground: 'PS1.neg',
    rails: { plus: 'VCC', minus: 'GND' },
    logicSupply: 5,
    analysis: { type: 'transient', stopTime: 3, timeStep: 0.002 },
    instruments: { logicAnalyzer: ['U1.p3', 'U1.p5', 'U1.p9'] },
    checks: [
      frequency('Q1 frekansı', 'U1.p5', 4, 'f / 2 = 8 Hz / 2', { tolerance: 0.005 }),
      frequency('Q2 frekansı', 'U1.p9', 2, 'f / 4 = 8 Hz / 4', { tolerance: 0.005 }),
      { kind: 'duty', label: 'Q1 görev oranı', plus: 'U1.p5', expected: 0.5, formula: 'her saat periyodunda bir kez durum değiştirir: %50', tolerance: 0.01 },
    ],
  },
  (() => {
    const sw = switchNets([['U1.p10'], ['U1.p11']]);
    const jk = (j: number, k: number) => when(`J = ${j}, K = ${k} iken`, { SW1: { position: j ? '1' : '3' }, SW2: { position: k ? '1' : '3' } });
    return {
      id: 'jk-flip-flop-cd4027',
      title: 'JK Flip-Flop (CD4027)',
      category: CATEGORY,
      level: 3,
      topics: ['flip-flop', 'jk flip-flop', 'cd4027', 'toggle', 'kur', 'sil'],
      summary: 'J ve K girişleri saat kenarında ne olacağını seçer: koru, sil, kur ya da tersle.',
      explanation: [
        'JK flip-flop, SR mandalın yasak durumunu kullanışlı bir işleve çevirir. Saat işaretinin yükselen kenarında: J = K = 0 ise durum korunur; J = 0, K = 1 ise Q silinir; J = 1, K = 0 ise Q kurulur; J = K = 1 ise Q terslenir.',
        'Dördüncü durum flip-flopu frekans bölücüye çevirir: 4 Hz’lik saat işaretiyle Q, 2 Hz’lik kare dalga verir. Sayıcılar ve durum makineleri bu esneklik nedeniyle çoğunlukla JK flip-floplarla anlatılır.',
        'CD4027 iki JK flip-flop içerir. Kurma ve silme girişleri aktif yüksektir ve toprağa bağlanarak devre dışı bırakılmıştır.',
      ],
      tryIt: ['Dört J–K birleşimini deneyin ve Q’yu izleyin.'],
      parts: { PS1: supply(5), FG1: generator('square', 4, '1', 2.5, 2.5), U1: cd4027(), SW1: toggle('1'), SW2: toggle('1'), R1: r(1000), D1: led('green') },
      nets: {
        VCC: ['PS1.pos', 'U1.p16', ...sw.vcc],
        J: sw.nets.A as string[],
        K: sw.nets.B as string[],
        SAAT: ['FG1.out', 'U1.p13'],
        Q: ['U1.p15', 'R1.1'],
        LED: ['R1.2', 'D1.anode'],
        GND: ['PS1.neg', 'FG1.gnd', 'U1.p8', 'U1.p9', 'U1.p12', 'U1.p3', 'U1.p4', 'U1.p5', 'U1.p6', 'U1.p7', ...sw.gnd, 'D1.cathode'],
      },
      ground: 'PS1.neg',
      rails: { plus: 'VCC', minus: 'GND' },
      logicSupply: 5,
      analysis: { type: 'transient', stopTime: 3, timeStep: 0.002 },
      instruments: { logicAnalyzer: ['U1.p13', 'U1.p15'] },
      checks: [
        frequency('Q frekansı', 'U1.p15', 2, 'J = K = 1: her kenarda terslenir, f / 2 = 2 Hz', { ...jk(1, 1), tolerance: 0.005 }),
        level('Q (t = 2,9 s)', 'U1.p15', 1, 'J = 1, K = 0: kur', { ...jk(1, 0), at: 2.9 }),
        level('Q (t = 2,9 s)', 'U1.p15', 0, 'J = 0, K = 1: sil', { ...jk(0, 1), at: 2.9 }),
        { kind: 'extreme', of: 'max', label: 'Q’nun en yüksek değeri', plus: 'U1.p15', expected: 0, formula: 'J = K = 0: açılıştaki durum (0) korunur', tolerance: 0.5, absolute: true, ...jk(0, 0) },
      ],
    } satisfies CircuitRecipe;
  })(),
  {
    id: 'ikili-sayici-74hc161',
    title: 'Dört Bitlik Eşzamanlı Sayıcı (74HC161)',
    category: CATEGORY,
    level: 3,
    topics: ['sayıcı', 'eşzamanlı sayıcı', '74hc161', 'ikili sayma', 'frekans bölme'],
    summary: 'Her saat darbesinde bir artar ve 0000’dan 1111’e kadar sayar; dört çıkış saat frekansını 2, 4, 8 ve 16’ya böler.',
    explanation: [
      '74HC161 dört flip-flop içerir ve hepsi aynı saat işaretiyle tetiklenir (eşzamanlı sayıcı). Çıkışlar aynı anda değiştiği için, katları birbirini tetikleyen asenkron sayıcılardaki ara durumlar oluşmaz.',
      'Sayıcı 1111’e ulaştıktan sonraki darbede 0000’a döner. En düşük bit (QA) her darbede, QB iki darbede bir, QC dört, QD sekiz darbede bir durum değiştirir: 16 Hz’lik saat işaretinden 8, 4, 2 ve 1 Hz elde edilir.',
      'Sayma yetkilendirme girişleri (ENP, ENT), silme (CLR′) ve yükleme (LOAD′) girişleri +5 V’a bağlıdır. Yükleme girişi kullanılırsa sayıcı istenen bir değerden başlatılabilir.',
    ],
    tryIt: ['LED’leri ikili sayı olarak okuyun: QD en yüksek basamaktır.', 'CLR′ girişini (1 numaralı bacak) bir an toprağa bağlayın: sayıcı sıfırlanır.'],
    parts: { PS1: supply(5), FG1: generator('square', 1.6, '10', 2.5, 2.5), U1: hc161(), R1: r(470), R2: r(470), R3: r(470), R4: r(470), D1: led('green'), D2: led('green'), D3: led('green'), D4: led('red') },
    nets: {
      VCC: ['PS1.pos', 'U1.p16', 'U1.p1', 'U1.p7', 'U1.p9', 'U1.p10'],
      SAAT: ['FG1.out', 'U1.p2'],
      QA: ['U1.p14', 'R1.1'],
      QB: ['U1.p13', 'R2.1'],
      QC: ['U1.p12', 'R3.1'],
      QD: ['U1.p11', 'R4.1'],
      LED1: ['R1.2', 'D1.anode'],
      LED2: ['R2.2', 'D2.anode'],
      LED3: ['R3.2', 'D3.anode'],
      LED4: ['R4.2', 'D4.anode'],
      GND: ['PS1.neg', 'FG1.gnd', 'U1.p8', 'U1.p3', 'U1.p4', 'U1.p5', 'U1.p6', 'D1.cathode', 'D2.cathode', 'D3.cathode', 'D4.cathode'],
    },
    ground: 'PS1.neg',
    rails: { plus: 'VCC', minus: 'GND' },
    logicSupply: 5,
    board: 'full',
    analysis: { type: 'transient', stopTime: 4.5, timeStep: 0.002 },
    instruments: { logicAnalyzer: ['U1.p2', 'U1.p14', 'U1.p13', 'U1.p12'] },
    checks: [
      frequency('QA frekansı', 'U1.p14', 8, 'f / 2', { tolerance: 0.005 }),
      frequency('QB frekansı', 'U1.p13', 4, 'f / 4', { tolerance: 0.005 }),
      frequency('QC frekansı', 'U1.p12', 2, 'f / 8', { tolerance: 0.005 }),
      frequency('QD frekansı', 'U1.p11', 1, 'f / 16', { tolerance: 0.005 }),
    ],
  },
  (() => {
    const segments = { a: ['U1.p10', 'DS1.p7'], b: ['U1.p12', 'DS1.p6'], c: ['U1.p13', 'DS1.p4'], d: ['U1.p9', 'DS1.p2'], e: ['U1.p11', 'DS1.p1'], f: ['U1.p6', 'DS1.p9'], g: ['U1.p7', 'DS1.p10'] } as const;
    const resistors = Object.fromEntries(Object.keys(segments).map((_segment, index) => [`R${index + 1}`, r(330)]));
    const segmentNets = Object.fromEntries(
      Object.entries(segments).flatMap(([segment, [output, display]], index) => [
        [`CIKIS_${segment.toUpperCase()}`, [output, `R${index + 1}.1`]],
        [`PARCA_${segment.toUpperCase()}`, [`R${index + 1}.2`, display]],
      ]),
    );
    return {
      id: 'onluk-sayici-cd4026',
      title: 'Göstergeli Onluk Sayıcı (CD4026)',
      category: CATEGORY,
      level: 3,
      topics: ['sayıcı', 'onluk sayıcı', 'cd4026', 'yedi parçalı gösterge', 'sayaç'],
      summary: 'CD4026 saat darbelerini sayar ve sonucu yedi parçalı göstergede doğrudan gösterir: 0’dan 9’a, sonra yeniden 0.',
      explanation: [
        'CD4026 bir onluk sayıcı ile yedi parçalı kod çözücüyü tek gövdede birleştirir. Saat girişinin her yükselen kenarında sayı bir artar; a–g çıkışları o rakamın parçalarını yakar. 9’dan sonra 0’a döner ve elde çıkışından bir darbe verir; bu darbe ikinci bir CD4026’yı saatlerse iki haneli sayaç elde edilir.',
        'Fonksiyon üreteci saniyede iki darbe verir. Sıfırlama butonu (RST) basıldığı anda sayıyı 0 yapar. Saat engelleme girişi toprağa, gösterge yetkilendirme girişi +5 V’a bağlıdır.',
        'Ürün sayaçları, skor tabelaları ve kronometreler bu yapının çoğaltılmış hâlidir.',
      ],
      tryIt: ['Etkileşimli simülasyonda göstergenin saymasını izleyin; butona basarak sıfırlayın.', 'Üretecin frekans kadranını çevirin: sayma hızı değişir.'],
      parts: { PS1: supply(5), FG1: generator('square', 2, '1', 2.5, 2.5), U1: cd4026(), SW1: button(), R8: r(10_000), DS1: sevenSegment(), ...resistors },
      nets: {
        VCC: ['PS1.pos', 'U1.p16', 'U1.p3', 'SW1.p1'],
        SAAT: ['FG1.out', 'U1.p1'],
        SIFIRLA: ['SW1.p3', 'U1.p15', 'R8.1'],
        ...segmentNets,
        GND: ['PS1.neg', 'FG1.gnd', 'U1.p8', 'U1.p2', 'R8.2', 'DS1.p3', 'DS1.p8'],
      },
      ground: 'PS1.neg',
      rails: { plus: 'VCC', minus: 'GND' },
      logicSupply: 5,
      board: 'full',
      analysis: { type: 'transient', stopTime: 2.8, timeStep: 0.002 },
      instruments: { logicAnalyzer: ['U1.p1', 'U1.p10', 'U1.p7'] },
      checks: [
        reports('Göstergedeki rakam (t = 2,8 s)', 'DS1', 'character', '6', 'yükselen kenarlar t = 0; 0,5; 1; 1,5; 2; 2,5 s: altı darbe', {}),
        reports('Göstergedeki rakam', 'DS1', 'character', '0', 'sıfırlama girişi 1: sayı 0’da tutulur', when('sıfırlama butonuna basılıyken', { SW1: { pressed: true } })),
      ],
    } satisfies CircuitRecipe;
  })(),
  {
    id: 'kaydirmali-kaydedici-74hc595',
    title: 'Kaydırmalı Kaydedici (74HC595)',
    category: CATEGORY,
    level: 3,
    topics: ['kaydırmalı kaydedici', 'shift register', '74hc595', 'seri paralel dönüşüm', 'çıkış genişletme'],
    summary: 'Seri girişteki bitler her saat darbesinde bir basamak kayar: LED’ler sırayla yanarak dolar.',
    explanation: [
      'Kaydırmalı kaydedici art arda bağlı flip-floplardan oluşur. Saat işaretinin her yükselen kenarında seri girişteki (SER) bit ilk basamağa girer, içerideki bitler birer basamak ilerler. Böylece tek hattan gelen veri sekiz paralel çıkışa dağıtılır.',
      '74HC595’te iki kaydedici vardır: kaydırma kaydedicisi ve çıkışları süren tutucu. Tutucu, kendi saatinin (RCLK) yükselen kenarında kaydırma kaydedicisinin içeriğini alır. Burada iki saat birbirine bağlıdır; bu durumda tutucu bir darbe geriden gelir: ilk LED ikinci darbede yanar.',
      'Seri giriş 1’de tutulduğu için kaydedici her darbede bir 1 daha alır. Mikrodenetleyiciler az sayıda pinle çok sayıda LED ya da göstergeyi bu tümdevreyle sürer.',
    ],
    tryIt: ['Anahtarı (seri giriş) 0 yapın: bu kez LED’ler sırayla söner.', 'SRCLR′ girişini (10 numaralı bacak) bir an toprağa bağlayın: kaydedici silinir.'],
    parts: { PS1: supply(5), FG1: generator('square', 2, '1', 2.5, 2.5), U1: hc595(), SW1: toggle('1'), R1: r(470), R2: r(470), R3: r(470), R4: r(470), D1: led('red'), D2: led('red'), D3: led('red'), D4: led('red') },
    nets: {
      VCC: ['PS1.pos', 'U1.p16', 'U1.p10', 'SW1.p1'],
      SER: ['SW1.p2', 'U1.p14'],
      SAAT: ['FG1.out', 'U1.p11', 'U1.p12'],
      QA: ['U1.p15', 'R1.1'],
      QB: ['U1.p1', 'R2.1'],
      QC: ['U1.p2', 'R3.1'],
      QD: ['U1.p3', 'R4.1'],
      LED1: ['R1.2', 'D1.anode'],
      LED2: ['R2.2', 'D2.anode'],
      LED3: ['R3.2', 'D3.anode'],
      LED4: ['R4.2', 'D4.anode'],
      GND: ['PS1.neg', 'FG1.gnd', 'U1.p8', 'U1.p13', 'SW1.p3', 'D1.cathode', 'D2.cathode', 'D3.cathode', 'D4.cathode'],
    },
    ground: 'PS1.neg',
    rails: { plus: 'VCC', minus: 'GND' },
    logicSupply: 5,
    board: 'full',
    analysis: { type: 'transient', stopTime: 3, timeStep: 0.002 },
    instruments: { logicAnalyzer: ['U1.p11', 'U1.p15', 'U1.p1', 'U1.p2'] },
    checks: [
      level('QA (t = 0,3 s)', 'U1.p15', 0, 'birinci darbe (t = 0) biti kaydırdı; tutucu henüz almadı', { at: 0.3 }),
      level('QA (t = 0,8 s)', 'U1.p15', 1, 'ikinci darbede (0,5 s) tutucu birinci biti aldı', { at: 0.8 }),
      level('QB (t = 0,8 s)', 'U1.p1', 0, 'ikinci bit henüz çıkışta değil', { at: 0.8 }),
      level('QB (t = 1,2 s)', 'U1.p1', 1, 'üçüncü darbe (1,0 s)', { at: 1.2 }),
      level('QC (t = 1,2 s)', 'U1.p2', 0, 'üçüncü bit dördüncü darbeyi bekler', { at: 1.2 }),
      level('QC (t = 1,7 s)', 'U1.p2', 1, 'dördüncü darbe (1,5 s)', { at: 1.7 }),
      level('QD (t = 1,7 s)', 'U1.p3', 0, 'dördüncü bit beşinci darbeyi bekler', { at: 1.7 }),
      level('QD (t = 2,2 s)', 'U1.p3', 1, 'beşinci darbe (2,0 s)', { at: 2.2 }),
    ],
  },
  {
    id: 'cd4017-yuruyen-isik',
    title: 'Yürüyen Işık (555 + CD4017)',
    category: CATEGORY,
    level: 3,
    topics: ['yürüyen ışık', 'cd4017', '555', 'onluk sayıcı', 'sıralı çıkış', 'kara şimşek'],
    summary: '555’in ürettiği darbeler CD4017’yi ilerletir: beş LED sırayla yanar ve baştan başlar.',
    explanation: [
      'CD4017 on çıkışlı bir sayıcıdır: her saat darbesinde bir sonraki çıkışı 1 yapar, ötekileri 0’da tutar. Çıkışlara bağlı LED’ler sırayla yanar ve ışık yürüyormuş gibi görünür.',
      'Beş LED kullanıldığı için altıncı çıkış (Q5) sıfırlama girişine bağlanmıştır: sayıcı 5’e ulaştığı anda kendini sıfırlar ve Q0’dan yeniden başlar. Böylece her LED, beş darbede bir yanar.',
      'Saat işaretini 555 kararsız devresi üretir (yaklaşık 4,5 Hz). Aynı anda yalnızca bir LED yandığı için ortak katot hattındaki tek direnç yeterlidir.',
    ],
    tryIt: ['C1’i 1 µF yapın: ışık iki kat hızlı yürür.', 'Q5 ile sıfırlama arasındaki bağlantıyı Q3’e taşıyın: yalnızca üç LED sırayla yanar.'],
    parts: {
      BT1: battery9(),
      U1: ne555(),
      R1: r(10_000),
      R2: r(68_000),
      C1: cPolar(2.2e-6, 0),
      C2: c(10e-9),
      U2: cd4017(),
      D1: led('red'),
      D2: led('red'),
      D3: led('red'),
      D4: led('red'),
      D5: led('red'),
      R3: r(470),
    },
    nets: {
      VCC: ['BT1.pos', 'U1.p8', 'U1.p4', 'R1.1', 'U2.p16'],
      DESARJ: ['R1.2', 'R2.1', 'U1.p7'],
      ESIK: ['R2.2', 'U1.p6', 'U1.p2', 'C1.pos'],
      KONTROL: ['U1.p5', 'C2.1'],
      SAAT: ['U1.p3', 'U2.p14'],
      Q0: ['U2.p3', 'D1.anode'],
      Q1: ['U2.p2', 'D2.anode'],
      Q2: ['U2.p4', 'D3.anode'],
      Q3: ['U2.p7', 'D4.anode'],
      Q4: ['U2.p10', 'D5.anode'],
      SIFIRLA: ['U2.p1', 'U2.p15'],
      KATOT: ['D1.cathode', 'D2.cathode', 'D3.cathode', 'D4.cathode', 'D5.cathode', 'R3.1'],
      GND: ['BT1.neg', 'U1.p1', 'C1.neg', 'C2.2', 'U2.p8', 'U2.p13', 'R3.2'],
    },
    ground: 'BT1.neg',
    rails: { plus: 'VCC', minus: 'GND' },
    logicSupply: 9,
    board: 'full',
    analysis: { type: 'transient', stopTime: 5, timeStep: 0.002, start: 'zero-state' },
    instruments: { logicAnalyzer: ['U1.p3', 'U2.p3', 'U2.p2', 'U2.p4'] },
    checks: (() => {
      const clock = 1 / (Math.LN2 * (10_000 + 2 * 68_000 + 10) * 2.2e-6);
      return [
        frequency('Saat frekansı (555 çıkışı)', 'U1.p3', clock, 'f = 1 / (ln 2 · (R1 + 2·R2) · C1)', { from: 0.5, tolerance: 0.02 }),
        frequency('Q0 çıkışının frekansı', 'D1.anode', clock / 5, 'beş darbede bir: f / 5', { from: 0.5, tolerance: 0.02 }),
        { kind: 'duty', label: 'Q0’ın yüksek kalma oranı', plus: 'D1.anode', expected: 0.2, formula: 'beş adımdan biri: %20', from: 0.5, tolerance: 0.03 },
        { kind: 'extreme', of: 'max', label: 'Ortak direnç üzerindeki gerilim', plus: 'R3.1', expected: junctionLoopCurrent(9, 470 + 400 + 1.7, LED_JUNCTION.red) * 470, formula: 'I = (9 V − V_LED) / (R3 + 400 Ω); V = I · R3', from: 0.5, tolerance: 0.03 },
      ];
    })(),
  },
  {
    id: 'schmitt-rc-osilator-74hc14',
    title: 'Schmitt Tetikleyicili RC Osilatör (74HC14)',
    category: CATEGORY,
    level: 3,
    topics: ['osilatör', 'schmitt tetikleyici', '74hc14', 'rc osilatör', 'saat üreteci', 'histerezis'],
    summary: 'Tek evirici, bir direnç ve bir kondansatör: 74HC14 yaklaşık 120 Hz’lik saat işareti üretir.',
    explanation: [
      '74HC14’ün eviricileri Schmitt tetikleyici girişlidir: giriş yükselirken beslemenin yaklaşık %56’sında, düşerken %36’sında konum değiştirir. Aradaki histerezis, bir RC devresiyle osilatör kurmaya yeter.',
      'Kondansatör, çıkıştan direnç üzerinden dolar. Gerilimi üst eşiğe ulaşınca çıkış 0’a iner ve kondansatör aynı dirençten boşalır; alt eşikte çıkış yeniden yükselir. Periyot T = R·C · (ln((V_CC − V_alt) / (V_CC − V_üst)) + ln(V_üst / V_alt)) ≈ 0,82 · R·C olur.',
      'İkinci evirici çıkışı tamponlar; zamanlama devresi yükten etkilenmez. Sıradan bir eviricide (74HC04) histerezis olmadığından bu devre çalışmaz. Eşikler tümdevreden tümdevreye değiştiği için frekans kesin değildir; hassas zamanlama gereken yerde kristal kullanılır.',
    ],
    tryIt: ['C1’i 1 µF yapın: frekans 12 Hz’e iner ve LED’in yanıp söndüğü görülür.'],
    parts: { PS1: supply(5), U1: hc14(), R1: r(100_000), C1: cFilm(100e-9), R2: r(470), D1: led('green') },
    nets: {
      VCC: ['PS1.pos', 'U1.p14'],
      ZAMAN: ['U1.p1', 'R1.2', 'C1.1'],
      CIKIS: ['U1.p2', 'R1.1', 'U1.p3'],
      TAMPON: ['U1.p4', 'R2.1'],
      LED: ['R2.2', 'D1.anode'],
      GND: ['PS1.neg', 'U1.p7', 'C1.2', 'D1.cathode', 'U1.p5', 'U1.p9', 'U1.p11', 'U1.p13'],
    },
    ground: 'PS1.neg',
    rails: { plus: 'VCC', minus: 'GND' },
    logicSupply: 5,
    analysis: { type: 'transient', stopTime: 0.1, timeStep: 0.00002, start: 'zero-state' },
    instruments: { oscilloscope: ['U1.p2', 'C1.1'] },
    checks: (() => {
      const upper = 0.556 * 5;
      const lower = 0.356 * 5;
      const rc = (100_000 + 50) * 100e-9;
      const high = rc * Math.log((5 - lower) / (5 - upper));
      const low = rc * Math.log(upper / lower);
      return [
        frequency('Salınım frekansı', 'U1.p2', 1 / (high + low), 'T = R·C · (ln((5 − 1,78) / (5 − 2,78)) + ln(2,78 / 1,78)) ≈ 0,82 · R1 · C1', { from: 0.02, tolerance: 0.02 }),
        { kind: 'duty', label: 'Çıkışın yüksek kalma oranı', plus: 'U1.p2', expected: high / (high + low), formula: 'D = t₁ / (t₁ + t₂) ≈ 0,45', from: 0.02, tolerance: 0.02 },
        { kind: 'extreme', of: 'max', label: 'Kondansatör geriliminin en yüksek değeri', plus: 'C1.1', expected: upper, formula: 'üst eşik: 0,556 · V_CC', from: 0.02, tolerance: 0.02 },
        { kind: 'extreme', of: 'min', label: 'Kondansatör geriliminin en düşük değeri', plus: 'C1.1', expected: lower, formula: 'alt eşik: 0,356 · V_CC', from: 0.02, tolerance: 0.02 },
      ];
    })(),
  },
];
