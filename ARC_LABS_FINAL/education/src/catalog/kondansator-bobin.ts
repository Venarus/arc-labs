/** Kondansatör, bobin ve zaman sabitleri: RC ve RL devrelerinde dolma, boşalma, salınım. */
import type { CircuitRecipe } from '../builder/types';
import { amp, volt } from './helpers';
import { battery9, batteryAA, c, cFilm, cPolar, generator, l, r, R_BATTERY_9V, R_BATTERY_AA, R_GENERATOR } from './parts';

const RI = R_BATTERY_9V;
const RA = R_BATTERY_AA;
const RG = R_GENERATOR;
const CATEGORY = 'kondansator-bobin';

export const KONDANSATOR_BOBIN: CircuitRecipe[] = [
  {
    id: 'rc-sarj-egrisi',
    title: 'Kondansatörün Dirençle Şarjı (RC)',
    category: CATEGORY,
    level: 2,
    topics: ['kondansatör', 'zaman sabiti', 'rc', 'şarj'],
    summary: '100 µF kondansatör 10 kΩ üzerinden dolar: zaman sabiti τ = R · C = 1 s.',
    explanation: [
      'Boş bir kondansatör direnç üzerinden doldurulurken gerilimi üstel olarak yükselir: v(t) = V · (1 − e^(−t/τ)). τ = R · C süresine zaman sabiti denir.',
      'Bir zaman sabiti sonunda kondansatör kaynak geriliminin %63,2’sine, beş zaman sabiti sonunda %99’undan fazlasına ulaşır.',
    ],
    tryIt: ['Geçici durum analizini çalıştırıp osiloskopta eğriyi izleyin.', 'R1’i 4,7 kΩ yapın: eğri yaklaşık iki kat hızlanır.'],
    parts: { BT1: battery9(), R1: r(10_000), C1: cPolar(100e-6, 0) },
    nets: { ARTI: ['BT1.pos', 'R1.1'], CIKIS: ['R1.2', 'C1.pos'], EKSI: ['C1.neg', 'BT1.neg'] },
    ground: 'BT1.neg',
    analysis: { type: 'transient', stopTime: 5, timeStep: 0.01, start: 'zero-state' },
    instruments: { oscilloscope: ['C1.pos'] },
    checks: [
      volt('Kondansatör gerilimi, t = τ (1 s)', 'C1.pos', 9 * (1 - Math.exp(-1 / ((10_000 + RI) * 100e-6))), 'v(τ) = 9 V · (1 − e^−1) ≈ 0,632 · 9 V', { at: 1, tolerance: 0.01 }),
      volt('Kondansatör gerilimi, t = 5τ (5 s)', 'C1.pos', 9 * (1 - Math.exp(-5 / ((10_000 + RI) * 100e-6))), 'v(5τ) = 9 V · (1 − e^−5) ≈ 0,993 · 9 V', { at: 5, tolerance: 0.005 }),
    ],
  },
  {
    id: 'rc-sarj-desarj-kare-dalga',
    title: 'Kondansatörün Dolması ve Boşalması',
    category: CATEGORY,
    level: 2,
    topics: ['kondansatör', 'boşalma', 'deşarj', 'zaman sabiti', 'kare dalga'],
    summary: '1 Hz kare dalga kondansatörü yarım saniye doldurur, yarım saniye boşaltır: iki üstel eğri art arda görülür.',
    explanation: [
      'Fonksiyon üreteci 0 V ile 5 V arasında kare dalga verir. Yüksek yarı periyotta kondansatör 10 kΩ üzerinden dolar, alçak yarı periyotta aynı direnç üzerinden üretecin içine boşalır.',
      'Zaman sabiti τ = (R + 50 Ω) · C ≈ 0,1 s’dir. Boşalma v(t) = V0 · e^(−t/τ) eğrisini izler: bir zaman sabiti sonra gerilim başlangıcın %36,8’ine iner.',
    ],
    tryIt: ['Üretecin frekans kadranını 5’e getirin (5 Hz): kondansatör artık tam dolup boşalamaz, eğri üçgene benzer.'],
    parts: { FG1: generator('square', 1, '1', 2.5, 2.5), R1: r(10_000), C1: cPolar(10e-6, 0) },
    nets: { GIRIS: ['FG1.out', 'R1.1'], CIKIS: ['R1.2', 'C1.pos'], GND: ['FG1.gnd', 'C1.neg'] },
    ground: 'FG1.gnd',
    analysis: { type: 'transient', stopTime: 1, timeStep: 0.002, start: 'zero-state' },
    instruments: { oscilloscope: ['R1.1', 'C1.pos'] },
    checks: (() => {
      const tau = (10_000 + RG) * 10e-6;
      const charged = 5 * (1 - Math.exp(-0.5 / tau));
      return [
        volt('Dolma: t = τ (0,1 s)', 'C1.pos', 5 * (1 - Math.exp(-0.1005 / tau)), 'v = 5 V · (1 − e^−1)', { at: 0.1005, tolerance: 0.02 }),
        volt('Dolma sonu: t = 0,5 s', 'C1.pos', charged, 'v = 5 V · (1 − e^(−0,5/τ)) ≈ 4,97 V', { at: 0.498, tolerance: 0.01 }),
        volt('Boşalma: t = 0,5 s + τ', 'C1.pos', charged * Math.exp(-1), 'v = 4,97 V · e^−1 ≈ 0,368 · 4,97 V', { at: 0.5 + tau, tolerance: 0.03 }),
        volt('Boşalma: t = 0,5 s + 3τ', 'C1.pos', charged * Math.exp(-3), 'v = 4,97 V · e^−3', { at: 0.5 + 3 * tau, tolerance: 0.05 }),
      ];
    })(),
  },
  {
    id: 'paralel-kondansatorler',
    title: 'Paralel Bağlı Kondansatörler',
    category: CATEGORY,
    level: 2,
    topics: ['kondansatör', 'paralel bağlantı', 'eşdeğer sığa', 'zaman sabiti'],
    summary: 'Paralel kondansatörlerin sığaları toplanır: 1 µF + 2,2 µF = 3,2 µF, zaman sabiti buna göre uzar.',
    explanation: [
      'Paralel bağlı kondansatörlerin plakaları birleşmiş gibi davranır: C_eş = C1 + C2. Üzerlerindeki gerilim her an aynıdır.',
      'Toplam sığa 1 kΩ üzerinden dolduğunda zaman sabiti τ = R · (C1 + C2) = 3,2 ms olur; tek başına 1 µF ile 1 ms olurdu.',
    ],
    tryIt: ['C2’yi sökün: eğrinin üç kattan fazla hızlandığını görün.'],
    parts: { BT1: battery9(), R1: r(1000), C1: cFilm(1e-6), C2: cFilm(2.2e-6) },
    nets: { ARTI: ['BT1.pos', 'R1.1'], CIKIS: ['R1.2', 'C1.1', 'C2.1'], EKSI: ['C1.2', 'C2.2', 'BT1.neg'] },
    ground: 'BT1.neg',
    analysis: { type: 'transient', stopTime: 0.02, timeStep: 0.00002, start: 'zero-state' },
    instruments: { oscilloscope: ['C1.1'] },
    checks: (() => {
      const tau = (1000 + RI) * 3.2e-6;
      return [
        volt('Gerilim, t = τ (3,2 ms)', 'C1.1', 9 * (1 - Math.exp(-1)), 'τ = R · (C1 + C2); v(τ) = 0,632 · 9 V', { at: tau, tolerance: 0.01 }),
        volt('Gerilim, t = 2τ (6,4 ms)', 'C1.1', 9 * (1 - Math.exp(-2)), 'v(2τ) = 0,865 · 9 V', { at: 2 * tau, tolerance: 0.01 }),
      ];
    })(),
  },
  {
    id: 'seri-kondansatorler',
    title: 'Seri Bağlı Kondansatörler',
    category: CATEGORY,
    level: 3,
    topics: ['kondansatör', 'seri bağlantı', 'eşdeğer sığa', 'kapasitif bölücü'],
    summary: 'Seri kondansatörlerde yük aynıdır; gerilim sığalarla ters orantılı paylaşılır.',
    explanation: [
      'Seri bağlı kondansatörlerin eşdeğer sığası 1/C_eş = 1/C1 + 1/C2 ile bulunur ve en küçük sığadan da küçüktür. İkisinden de aynı yük geçtiği için gerilim V = Q / C uyarınca küçük sığanın üzerinde daha büyük olur.',
      'Dolma bittiğinde V1 = V · C2 / (C1 + C2) ve V2 = V · C1 / (C1 + C2)’dir. İki kondansatörün arasındaki düğümün başka hiçbir yere doğru akım yolu yoktur; simülasyon bunu “yüzen düğüm” uyarısıyla bildirir. Gerçek devrede bu düğümün gerilimi kaçak akımlarla yavaşça kayar.',
    ],
    tryIt: ['İki kondansatörü eşit yapın: gerilim ikisine eşit bölünür.'],
    parts: { BT1: battery9(), R1: r(1000), C1: cFilm(1e-6), C2: cFilm(2.2e-6) },
    nets: { ARTI: ['BT1.pos', 'R1.1'], UST: ['R1.2', 'C1.1'], ORTA: ['C1.2', 'C2.1'], EKSI: ['C2.2', 'BT1.neg'] },
    ground: 'BT1.neg',
    analysis: { type: 'transient', stopTime: 0.01, timeStep: 0.00001, start: 'zero-state' },
    instruments: { oscilloscope: ['C1.1', 'C2.1'] },
    allowedDiagnostics: ['CONN_FLOATING_NODE'],
    checks: [
      volt('C2 üzerindeki gerilim (dolma sonunda)', 'C2.1', (9 * 1) / 3.2, 'V2 = 9 V · C1 / (C1 + C2)', { at: 0.0099, tolerance: 0.01 }),
      volt('C1 üzerindeki gerilim (dolma sonunda)', 'C1.1', (9 * 2.2) / 3.2, 'V1 = 9 V · C2 / (C1 + C2)', { minus: 'C1.2', at: 0.0099, tolerance: 0.01 }),
      volt('Toplam gerilim, t = τ', 'C1.1', 9 * (1 - Math.exp(-1)), 'τ = R · C_eş, C_eş = 0,6875 µF', { at: (1000 + RI) * 0.6875e-6, tolerance: 0.02 }),
    ],
  },
  {
    id: 'rl-akim-yukselisi',
    title: 'Bobinde Akımın Yükselişi (RL)',
    category: CATEGORY,
    level: 2,
    topics: ['bobin', 'endüktans', 'zaman sabiti', 'rl'],
    summary: 'Bobin akımdaki değişime karşı koyar: akım τ = L / R zaman sabitiyle üstel olarak yükselir.',
    explanation: [
      'Bobine gerilim uygulandığında akım bir anda değişemez; i(t) = (V / R) · (1 − e^(−t/τ)) eğrisiyle son değerine yaklaşır. Zaman sabiti τ = L / R’dir ve R’ye bobinin sargı direnci de dahildir.',
      'Burada L = 100 mH, toplam direnç yaklaşık 110 Ω’dur: τ ≈ 0,9 ms. Kararlı durumda bobin yalnızca sargı direnci kadar (10 Ω) direnç gösterir.',
    ],
    tryIt: ['R1’i 220 Ω yapın: zaman sabiti yarıya iner, son akım da azalır.'],
    parts: { BT1: batteryAA(), BT2: batteryAA(), R1: r(100), L1: l(0.1, 10) },
    nets: { ARTI: ['BT2.pos', 'R1.1'], ARA: ['BT1.pos', 'BT2.neg'], BOBIN: ['R1.2', 'L1.1'], EKSI: ['L1.2', 'BT1.neg'] },
    ground: 'BT1.neg',
    analysis: { type: 'transient', stopTime: 0.006, timeStep: 0.000005, start: 'zero-state' },
    instruments: { oscilloscope: ['R1.2'] },
    checks: (() => {
      const total = 100 + 10 + 2 * RA;
      const tau = 0.1 / total;
      const final = 3 / total;
      return [
        amp('Akım, t = τ (0,91 ms)', 'R1.1', final * (1 - Math.exp(-1)), 'i(τ) = (3 V / 110 Ω) · (1 − e^−1)', { at: tau, tolerance: 0.02 }),
        amp('Akım, t = 5τ', 'R1.1', final * (1 - Math.exp(-5)), 'i(5τ) ≈ 3 V / 110 Ω = 27 mA', { at: 5 * tau, tolerance: 0.01 }),
        volt('Bobin gerilimi (kararlı durum)', 'L1.1', final * 10, 'v_L = I · R_sargı (endüktif gerilim sıfırlanır)', { at: 0.0059, tolerance: 0.02 }),
      ];
    })(),
  },
  {
    id: 'rlc-sonumlu-salinim',
    title: 'Seri RLC: Sönümlü Salınım',
    category: CATEGORY,
    level: 3,
    topics: ['rlc', 'sönüm', 'salınım', 'aşım', 'rezonans'],
    summary: 'Basamak gerilimi uygulanan seri RLC devresinde kondansatör gerilimi, son değerinin üzerine çıkıp salınarak yerleşir.',
    explanation: [
      'Direnç küçükse (R < 2·√(L/C)) devre az sönümlüdür: enerji bobin ile kondansatör arasında gidip gelirken dirençte azalır. Salınımın açısal frekansı ω_d = √(1/(LC) − (R/2L)²)’dir.',
      'L = 100 mH, C = 1 µF ve toplam 110 Ω için ilk tepe t = π/ω_d ≈ 1 ms’de oluşur ve gerilim V · (1 + e^(−α·π/ω_d)) ≈ 1,57 · V’ye ulaşır (α = R / 2L).',
    ],
    tryIt: ['R1’i 680 Ω yapın (kritik sönüm sınırının üstü): aşım ve salınım kaybolur.'],
    parts: { BT1: batteryAA(), BT2: batteryAA(), R1: r(100), L1: l(0.1, 10), C1: cFilm(1e-6) },
    nets: { ARTI: ['BT2.pos', 'R1.1'], ARA: ['BT1.pos', 'BT2.neg'], A: ['R1.2', 'L1.1'], CIKIS: ['L1.2', 'C1.1'], EKSI: ['C1.2', 'BT1.neg'] },
    ground: 'BT1.neg',
    analysis: { type: 'transient', stopTime: 0.012, timeStep: 0.000005, start: 'zero-state' },
    instruments: { oscilloscope: ['C1.1'] },
    checks: (() => {
      const total = 100 + 10 + 2 * RA;
      const alpha = total / (2 * 0.1);
      const omega = Math.sqrt(1 / (0.1 * 1e-6) - alpha * alpha);
      return [
        { kind: 'extreme' as const, of: 'max' as const, label: 'İlk tepe (aşım)', plus: 'C1.1', expected: 3 * (1 + Math.exp((-alpha * Math.PI) / omega)), formula: 'V_tepe = V · (1 + e^(−α·π/ω_d))', tolerance: 0.02 },
        { kind: 'frequency' as const, label: 'Salınım frekansı', plus: 'C1.1', level: 3, expected: omega / (2 * Math.PI), formula: 'f_d = (1/2π) · √(1/(LC) − (R/2L)²) ≈ 496 Hz', tolerance: 0.02 },
        volt('Son değer', 'C1.1', 3, 'salınım sönünce v_C = V', { at: 0.0119, tolerance: 0.01 }),
      ];
    })(),
  },
  {
    id: 'rc-turev-alici',
    title: 'RC Türev Alıcı: Kenar Darbeleri',
    category: CATEGORY,
    level: 3,
    topics: ['türev alıcı', 'yüksek geçiren', 'darbe', 'kare dalga'],
    summary: 'Seri kondansatör ve paralel dirençten oluşan devre, kare dalganın kenarlarında kısa darbeler üretir.',
    explanation: [
      'Zaman sabiti, giriş işaretinin periyodundan çok kısaysa (τ ≪ T) kondansatör her kenardan hemen sonra dolar. Çıkış yalnızca giriş değişirken görülür: yükselen kenarda artı, düşen kenarda eksi bir darbe.',
      'Burada τ = (R + 50 Ω) · C ≈ 0,1 ms, yarı periyot ise 5 ms’dir. Darbenin tepe değeri giriş basamağının R / (R + 50 Ω) katıdır; darbe yaklaşık 5τ içinde söner.',
    ],
    tryIt: ['C1’i 1 µF yapın (τ = 1 ms): darbeler genişler ve çıkış girişe benzemeye başlar.'],
    parts: { FG1: generator('square', 1, '100', 2.5, 2.5), C1: c(100e-9), R1: r(1000) },
    nets: { GIRIS: ['FG1.out', 'C1.1'], CIKIS: ['C1.2', 'R1.1'], GND: ['R1.2', 'FG1.gnd'] },
    ground: 'FG1.gnd',
    analysis: { type: 'transient', stopTime: 0.012, timeStep: 0.000004, start: 'zero-state' },
    instruments: { oscilloscope: ['C1.1', 'R1.1'] },
    checks: [
      { kind: 'extreme', of: 'max', label: 'Yükselen kenardaki darbe tepesi', plus: 'R1.1', expected: (5 * 1000) / (1000 + RG), formula: 'V = 5 V · R / (R + 50 Ω)', tolerance: 0.05 },
      { kind: 'extreme', of: 'min', label: 'Düşen kenardaki darbe tepesi', plus: 'R1.1', expected: (-5 * 1000) / (1000 + RG), formula: 'V = −5 V · R / (R + 50 Ω)', tolerance: 0.05 },
      volt('Kenardan 2 ms sonra çıkış', 'R1.1', 0, 't ≫ τ → çıkış sıfıra döner', { at: 0.002, tolerance: 0.01, absolute: true }),
    ],
  },
  {
    id: 'rc-integral-alici',
    title: 'RC İntegral Alıcı: Kare Dalgadan Üçgen Dalga',
    category: CATEGORY,
    level: 3,
    topics: ['integral alıcı', 'alçak geçiren', 'üçgen dalga', 'kare dalga'],
    summary: 'Zaman sabiti periyottan çok uzun olan RC devresi kare dalgayı yaklaşık üçgen dalgaya çevirir.',
    explanation: [
      'τ ≫ T olduğunda kondansatör bir yarı periyotta çok az dolar; gerilimi neredeyse sabit eğimle yükselir ve alçalır. Çıkış, girişin integraline benzer: kare dalga üçgene dönüşür.',
      'Çıkış, girişin ortalaması (2,5 V) çevresinde salınır. Tepeden tepeye genliği 5 V · tanh(T / 4τ) ≈ 5 V · T / (4τ) ile bulunur: τ = 10 ms ve T = 1 ms için yaklaşık 0,12 V.',
    ],
    tryIt: ['Üretecin frekansını 100 Hz’e indirin (kademe ×100 Hz): çıkış büyür ve üstel eğriler belirginleşir.'],
    parts: { FG1: generator('square', 1, '1000', 2.5, 2.5), R1: r(10_000), C1: cFilm(1e-6) },
    nets: { GIRIS: ['FG1.out', 'R1.1'], CIKIS: ['R1.2', 'C1.1'], GND: ['C1.2', 'FG1.gnd'] },
    ground: 'FG1.gnd',
    analysis: { type: 'transient', stopTime: 0.08, timeStep: 0.00002, start: 'zero-state' },
    instruments: { oscilloscope: ['R1.1', 'C1.1'] },
    checks: (() => {
      const tau = (10_000 + RG) * 1e-6;
      return [
        { kind: 'extreme' as const, of: 'peak-to-peak' as const, label: 'Üçgen dalganın tepeden tepeye genliği', plus: 'C1.1', from: 0.07, expected: 5 * Math.tanh(0.001 / (4 * tau)), formula: 'V_tt = 5 V · tanh(T / 4τ) ≈ 5 V · T / (4τ)', tolerance: 0.03 },
        { kind: 'extreme' as const, of: 'mean' as const, label: 'Çıkışın ortalaması', plus: 'C1.1', from: 0.07, expected: 2.5, formula: 'ortalama = girişin ortalaması = 2,5 V', tolerance: 0.01 },
      ];
    })(),
  },
  {
    id: 'kuplaj-kondansatoru',
    title: 'Kuplaj Kondansatörü: DC’yi Kesme',
    category: CATEGORY,
    level: 2,
    topics: ['kuplaj', 'dc engelleme', 'ac bağlaşım', 'yükselteç girişi'],
    summary: 'Seri bağlı kondansatör işaretin DC bileşenini keser, AC bileşenini geçirir.',
    explanation: [
      'Kondansatör doğru akımı geçirmez, ama yeterince yüksek frekanslı işaretlere karşı empedansı küçüktür. 2 V’luk DC seviyenin üzerine binmiş 1 kHz’lik sinüs, kondansatörden geçtikten sonra 0 V çevresinde salınır.',
      'Kondansatör ile yük direnci bir yüksek geçiren süzgeç oluşturur; kesim frekansı 1 / (2π·R·C) ≈ 16 Hz, işaretin frekansının çok altında seçilmiştir. Yükselteç katları birbirine bu şekilde bağlanır.',
    ],
    tryIt: ['C1’i 10 nF yapın: kesim frekansı 1,6 kHz’e çıkar ve işaret zayıflar.'],
    parts: { FG1: generator('sine', 1, '1000', 1, 2), C1: cFilm(1e-6), R1: r(10_000) },
    nets: { GIRIS: ['FG1.out', 'C1.1'], CIKIS: ['C1.2', 'R1.1'], GND: ['R1.2', 'FG1.gnd'] },
    ground: 'FG1.gnd',
    analysis: { type: 'transient', stopTime: 0.08, timeStep: 0.00002 },
    instruments: { oscilloscope: ['C1.1', 'R1.1'] },
    checks: [
      { kind: 'extreme', of: 'mean', label: 'Girişin ortalaması (DC seviye)', plus: 'C1.1', from: 0.07, expected: 2, formula: 'üretecin DC kayması: 2 V', tolerance: 0.01 },
      { kind: 'extreme', of: 'mean', label: 'Çıkışın ortalaması', plus: 'R1.1', from: 0.07, expected: 0, formula: 'kondansatör DC’yi keser → 0 V', tolerance: 0.01, absolute: true },
      { kind: 'extreme', of: 'peak-to-peak', label: 'Çıkışın tepeden tepeye genliği', plus: 'R1.1', from: 0.07, expected: (2 * 10_000) / (10_000 + RG), formula: 'V_tt ≈ 2 · 1 V · R / (R + 50 Ω)', tolerance: 0.02 },
    ],
  },
  {
    id: 'lc-tank-salinimi',
    title: 'LC Tank Devresinin Serbest Salınımı',
    category: CATEGORY,
    level: 3,
    topics: ['lc', 'tank devresi', 'rezonans', 'salınım', 'enerji alışverişi'],
    summary: 'Darbeyle uyarılan paralel LC devresi, kendi rezonans frekansında sönümlenerek salınır.',
    explanation: [
      'Bobin ile kondansatör paralel bağlandığında enerji ikisi arasında gidip gelir: kondansatörün elektrik alanından bobinin manyetik alanına ve geri. Salınımın frekansı yalnızca L ve C ile belirlenir: f0 = 1 / (2π·√(L·C)).',
      'Kare dalganın her kenarı devreyi 10 kΩ üzerinden dürter; salınım bobinin sargı direncindeki kayıplar yüzünden giderek söner. L = 10 mH ve C = 100 nF için f0 ≈ 5 kHz’dir.',
    ],
    tryIt: ['C1’i 1 µF yapın: salınım frekansı √10 kat düşer (≈ 1,6 kHz).'],
    parts: { FG1: generator('square', 1, '100', 2.5, 2.5), R1: r(10_000), L1: l(0.01, 10), C1: c(100e-9) },
    nets: { GIRIS: ['FG1.out', 'R1.1'], TANK: ['R1.2', 'L1.1', 'C1.1'], GND: ['L1.2', 'C1.2', 'FG1.gnd'] },
    ground: 'FG1.gnd',
    analysis: { type: 'transient', stopTime: 0.004, timeStep: 0.000002, start: 'zero-state' },
    instruments: { oscilloscope: ['C1.1'] },
    checks: (() => {
      // Parallel RLC with a lossy inductor: s² + s·(R_L/L + 1/(R·C)) + (1 + R_L/R)/(L·C) = 0.
      const alpha = (10 / 0.01 + 1 / ((10_000 + RG) * 100e-9)) / 2;
      const omega0 = Math.sqrt((1 + 10 / (10_000 + RG)) / (0.01 * 100e-9));
      const omega = Math.sqrt(omega0 * omega0 - alpha * alpha);
      const settled = (5 * 10) / (10_000 + RG + 10);
      return [
        { kind: 'frequency' as const, label: 'Salınım frekansı', plus: 'C1.1', level: settled, expected: omega / (2 * Math.PI), formula: 'f ≈ 1 / (2π·√(L·C)) = 5,03 kHz', tolerance: 0.02 },
        volt('Salınım sönünce tank gerilimi', 'C1.1', settled, 'bobin DC’de yalnızca sargı direncidir: V = 5 V · 10 Ω / 10,06 kΩ', { at: 0.0039, tolerance: 0.004, absolute: true }),
      ];
    })(),
  },
];
