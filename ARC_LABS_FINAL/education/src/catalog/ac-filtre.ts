/** AC devreler ve süzgeçler: reaktans, empedans, rezonans ve frekans tepkisi. */
import type { CircuitRecipe } from '../builder/types';
import { cx, divider, gain, zc, zl } from './helpers';
import { c, cFilm, generator, l, r, R_GENERATOR } from './parts';

const RG = R_GENERATOR;
/** Winding resistance of the axial inductor of the library, ohms. */
const RW = 10;
const CATEGORY = 'ac-filtre';
const TAU = 2 * Math.PI;

/** Resonant frequency of 10 mH with 100 nF: 5,03 kHz. */
const L_RES = 10e-3;
const C_RES = 100e-9;
const F_RES = 1 / (TAU * Math.sqrt(L_RES * C_RES));

export const AC_FILTRE: CircuitRecipe[] = [
  {
    id: 'rc-alcak-geciren-suzgec',
    title: 'RC Alçak Geçiren Süzgeç',
    category: CATEGORY,
    level: 2,
    topics: ['süzgeç', 'filtre', 'alçak geçiren', 'kesim frekansı', 'bode', 'fonksiyon üreteci'],
    summary: '1 kΩ ve 100 nF: kesim frekansı f_c = 1 / (2π·R·C) ≈ 1,5 kHz.',
    explanation: [
      'Direnç ile kondansatörden oluşan bölücüde kondansatörün tepkisi frekansla azalır. Alçak frekanslar çıkışa neredeyse aynen ulaşır, yüksek frekanslar zayıflar.',
      'Kesim frekansında çıkış genliği girişin 1/√2’sine (−3 dB) düşer. Fonksiyon üretecinin 50 Ω çıkış direnci dirençle seri sayılır: f_c = 1 / (2π · (R1 + 50 Ω) · C1) ≈ 1,52 kHz.',
    ],
    tryIt: ['AC taramasını çalıştırıp kazancın frekansla düşüşünü izleyin.', 'C1’i 10 nF yapın: kesim frekansı on katına çıkar.', 'Analiz türünü geçici durum yapıp üretecin frekans kadranını çevirin; osiloskopta çıkış genliğini karşılaştırın.'],
    parts: { FG1: generator('sine', 1, '1000', 1), R1: r(1000), C1: c(100e-9) },
    nets: { GIRIS: ['FG1.out', 'R1.1'], CIKIS: ['R1.2', 'C1.1'], GND: ['FG1.gnd', 'C1.2'] },
    ground: 'FG1.gnd',
    analysis: { type: 'ac', from: 10, to: 100_000, pointsPerDecade: 20, input: 'FG1', output: 'C1.1' },
    instruments: { oscilloscope: ['R1.1', 'C1.1'] },
    checks: [
      gain('Kazanç, 100 Hz', 100, 1 / Math.hypot(1, TAU * 100 * 1050 * 100e-9), '|H| = 1 / √(1 + (f/f_c)²)', 0.01),
      gain('Kazanç, kesim frekansı (1,52 kHz)', 1 / (TAU * 1050 * 100e-9), Math.SQRT1_2, '|H(f_c)| = 1/√2 ≈ 0,707', 0.01),
      gain('Kazanç, 10 kHz', 10_000, 1 / Math.hypot(1, TAU * 10_000 * 1050 * 100e-9), '|H| = 1 / √(1 + (f/f_c)²)', 0.01),
    ],
  },
  {
    id: 'rc-yuksek-geciren-suzgec',
    title: 'RC Yüksek Geçiren Süzgeç',
    category: CATEGORY,
    level: 2,
    topics: ['süzgeç', 'filtre', 'yüksek geçiren', 'kesim frekansı', 'bode'],
    summary: 'Kondansatör seri, direnç çıkışta: 1,5 kHz’in altındaki frekanslar zayıflar.',
    explanation: [
      'Alçak geçiren süzgeçte iki elemanın yeri değiştirilirse yüksek geçiren süzgeç elde edilir. Kondansatörün reaktansı X_C = 1 / (2π·f·C) alçak frekansta büyüktür; gerilimin çoğu kondansatörde kalır, çıkışa az gerilim ulaşır.',
      'Frekans yükseldikçe X_C küçülür ve çıkış girişe yaklaşır. Kesim frekansı f_c = 1 / (2π · (R1 + 50 Ω) · C1) ≈ 1,52 kHz’dir. Üretecin 50 Ω iç direnci çıkışla seri bir bölücü oluşturduğundan geçirme bandındaki kazanç 1000 / 1050 ≈ 0,95’tir.',
    ],
    tryIt: ['AC taramasında eğrinin alçak frekansta 20 dB/dekat eğimle yükseldiğini görün.', 'R1’i 10 kΩ yapın: kesim frekansı yaklaşık onda birine iner.'],
    parts: { FG1: generator('sine', 1, '1000', 1), C1: c(100e-9), R1: r(1000) },
    nets: { GIRIS: ['FG1.out', 'C1.1'], CIKIS: ['C1.2', 'R1.1'], GND: ['FG1.gnd', 'R1.2'] },
    ground: 'FG1.gnd',
    analysis: { type: 'ac', from: 10, to: 100_000, pointsPerDecade: 20, input: 'FG1', output: 'R1.1' },
    instruments: { oscilloscope: ['C1.1', 'R1.1'] },
    checks: (() => {
      const h = (f: number): number => divider(cx.add(cx.of(RG), zc(f, 100e-9)), cx.of(1000));
      const fc = 1 / (TAU * 1050 * 100e-9);
      return [
        gain('Kazanç, 100 Hz', 100, h(100), '|H| = R1 / |R1 + 50 Ω − j·X_C|', 0.01),
        gain('Kazanç, kesim frekansı (1,52 kHz)', fc, (1000 / 1050) * Math.SQRT1_2, '|H(f_c)| = (R1 / (R1 + 50 Ω)) / √2', 0.01),
        gain('Kazanç, 20 kHz', 20_000, h(20_000), 'geçirme bandı: |H| → R1 / (R1 + 50 Ω) ≈ 0,95', 0.01),
      ];
    })(),
  },
  {
    id: 'rl-alcak-geciren-suzgec',
    title: 'RL Alçak Geçiren Süzgeç',
    category: CATEGORY,
    level: 2,
    topics: ['süzgeç', 'bobin', 'endüktif reaktans', 'alçak geçiren', 'kesim frekansı'],
    summary: 'Seri bobin yüksek frekansları engeller: f_c = R / (2π·L) ≈ 16,9 kHz.',
    explanation: [
      'Bobinin reaktansı X_L = 2π·f·L frekansla artar. Seri bağlı bobin alçak frekansta kısa devre gibi davranır ve işaret yük direncine ulaşır; yüksek frekansta gerilimin çoğu bobinde düşer.',
      'Kesim frekansında X_L devrenin toplam direncine eşittir: f_c = (R1 + 50 Ω + R_sargı) / (2π · L1) = 1060 Ω / (2π · 10 mH) ≈ 16,9 kHz. Bobinin 10 Ω sargı direnci ve üretecin 50 Ω iç direnci hesaba katılmıştır.',
    ],
    tryIt: ['L1’i 100 mH yapın: kesim frekansı onda birine iner.', 'Bu süzgeci aynı kesim frekanslı RC süzgeçle karşılaştırın: eğrilerin biçimi aynıdır.'],
    parts: { FG1: generator('sine', 1, '10000', 1), L1: l(10e-3), R1: r(1000) },
    nets: { GIRIS: ['FG1.out', 'L1.1'], CIKIS: ['L1.2', 'R1.1'], GND: ['FG1.gnd', 'R1.2'] },
    ground: 'FG1.gnd',
    analysis: { type: 'ac', from: 100, to: 1_000_000, pointsPerDecade: 20, input: 'FG1', output: 'R1.1' },
    instruments: { oscilloscope: ['L1.1', 'R1.1'] },
    checks: (() => {
      const h = (f: number): number => divider(cx.add(cx.of(RG), zl(f, 10e-3, RW)), cx.of(1000));
      const fc = (1000 + RG + RW) / (TAU * 10e-3);
      return [
        gain('Kazanç, 1 kHz', 1000, h(1000), 'geçirme bandı: |H| ≈ R1 / (R1 + 60 Ω) ≈ 0,94', 0.01),
        gain('Kazanç, kesim frekansı (16,9 kHz)', fc, (1000 / 1060) * Math.SQRT1_2, '|H(f_c)| = (R1 / 1060 Ω) / √2', 0.01),
        gain('Kazanç, 200 kHz', 200_000, h(200_000), '|H| = R1 / |1060 Ω + j·X_L|', 0.01),
      ];
    })(),
  },
  {
    id: 'rl-yuksek-geciren-suzgec',
    title: 'RL Yüksek Geçiren Süzgeç',
    category: CATEGORY,
    level: 2,
    topics: ['süzgeç', 'bobin', 'endüktif reaktans', 'yüksek geçiren'],
    summary: 'Çıkış bobinin üzerinden alınır: alçak frekansta bobin çıkışı kısa devre eder.',
    explanation: [
      'Çıkış bobinin uçlarından alındığında süzgeç yüksek geçiren olur. Alçak frekansta bobinin reaktansı küçüktür ve çıkışta yalnızca sargı direncine düşen küçük gerilim kalır; yüksek frekansta reaktans büyür ve giriş gerilimi çıkışta görülür.',
      'Kesim frekansı yine X_L = R_toplam koşuluyla bulunur: f_c = 1060 Ω / (2π · 10 mH) ≈ 16,9 kHz. Çok alçak frekansta kazanç sıfıra değil, sargı direncinin belirlediği R_sargı / R_toplam ≈ 0,009 değerine iner.',
    ],
    tryIt: ['AC taramasında eğrinin 100 Hz civarında düzleştiğini görün: bu taban, sargı direncinden kaynaklanır.'],
    parts: { FG1: generator('sine', 1, '10000', 1), R1: r(1000), L1: l(10e-3) },
    nets: { GIRIS: ['FG1.out', 'R1.1'], CIKIS: ['R1.2', 'L1.1'], GND: ['FG1.gnd', 'L1.2'] },
    ground: 'FG1.gnd',
    analysis: { type: 'ac', from: 10, to: 1_000_000, pointsPerDecade: 20, input: 'FG1', output: 'L1.1' },
    instruments: { oscilloscope: ['R1.1', 'L1.1'] },
    checks: (() => {
      const h = (f: number): number => divider(cx.of(RG + 1000), zl(f, 10e-3, RW));
      const fc = (1000 + RG + RW) / (TAU * 10e-3);
      return [
        gain('Kazanç, 10 Hz (taban)', 10, h(10), '|H| → R_sargı / (R1 + 50 Ω + R_sargı) = 10 / 1060', 0.01),
        gain('Kazanç, 1 kHz', 1000, h(1000), '|H| = |R_sargı + j·X_L| / |1060 Ω + j·X_L|', 0.01),
        gain('Kazanç, kesim frekansı (16,9 kHz)', fc, h(fc), 'X_L = 1060 Ω: |H| ≈ 1/√2', 0.01),
        gain('Kazanç, 500 kHz', 500_000, h(500_000), 'geçirme bandı: |H| → 1', 0.01),
      ];
    })(),
  },
  {
    id: 'seri-rc-empedans',
    title: 'Seri RC Devresinde Empedans',
    category: CATEGORY,
    level: 2,
    topics: ['empedans', 'kapasitif reaktans', 'fazör', 'alternatif akım', 'seri rc'],
    summary: 'Direnç ve kondansatör gerilimlerinin tepe değerleri toplanınca kaynak geriliminden büyük çıkar: gerilimler fazör olarak toplanır.',
    explanation: [
      'Alternatif akımda kondansatör, X_C = 1 / (2π·f·C) büyüklüğünde bir reaktans gösterir. 1 kHz’de 100 nF için X_C ≈ 1592 Ω’dur. Seri devrenin empedansı Z = √(R² + X_C²) ile bulunur; direnç ile reaktans doğrudan toplanmaz.',
      'Kondansatör gerilimi akımdan 90° geridedir. Bu yüzden V_R ve V_C aynı anda tepe değerine ulaşmaz: tepe değerlerinin toplamı kaynak geriliminden büyüktür, ama V_R² + V_C² = V² eşitliği sağlanır. Hesapta üretecin 50 Ω iç direnci R1 ile seri alınmıştır.',
    ],
    tryIt: ['Osiloskopta iki kanalı birlikte izleyin: kondansatör gerilimi girişin gerisinde kalır.', 'Üretecin frekansını 10 kHz yapın: X_C onda birine iner, gerilimin çoğu dirençte kalır.'],
    parts: { FG1: generator('sine', 1, '1000', 1), R1: r(1500), C1: c(100e-9) },
    nets: { GIRIS: ['FG1.out', 'R1.1'], ORTA: ['R1.2', 'C1.1'], GND: ['FG1.gnd', 'C1.2'] },
    ground: 'FG1.gnd',
    analysis: { type: 'transient', stopTime: 0.01, timeStep: 0.000005, start: 'zero-state' },
    instruments: { oscilloscope: ['R1.1', 'C1.1'] },
    checks: (() => {
      const xc = 1 / (TAU * 1000 * 100e-9);
      const z = Math.hypot(1500 + RG, xc);
      return [
        { kind: 'extreme', of: 'max', label: 'Kondansatör geriliminin tepe değeri', plus: 'C1.1', expected: xc / z, formula: 'V_C = V · X_C / Z; Z = √((R1 + 50 Ω)² + X_C²) ≈ 2222 Ω', from: 0.005, tolerance: 0.01 },
        { kind: 'extreme', of: 'max', label: 'Direnç geriliminin tepe değeri', plus: 'R1.1', minus: 'R1.2', expected: 1500 / z, formula: 'V_R = V · R1 / Z', from: 0.005, tolerance: 0.01 },
        { kind: 'frequency', label: 'Kondansatör geriliminin frekansı', plus: 'C1.1', expected: 1000, formula: 'doğrusal devre frekansı değiştirmez: f = 1 kHz', from: 0.002, tolerance: 0.005 },
      ];
    })(),
  },
  {
    id: 'seri-rl-empedans',
    title: 'Seri RL Devresinde Empedans',
    category: CATEGORY,
    level: 2,
    topics: ['empedans', 'endüktif reaktans', 'fazör', 'alternatif akım', 'seri rl'],
    summary: '10 kHz’de 10 mH bobinin reaktansı 628 Ω’dur; devrenin empedansı Z = √(R² + X_L²).',
    explanation: [
      'Bobin alternatif akıma X_L = 2π·f·L büyüklüğünde bir reaktans gösterir: 10 kHz’de 10 mH için X_L ≈ 628 Ω. Bobin gerilimi akımdan 90° ileridedir.',
      'Devredeki toplam direnç R1 + 50 Ω (üreteç) + 10 Ω (sargı) = 530 Ω’dur; empedans Z = √(530² + 628²) ≈ 822 Ω olur. Gerçek bobinin uçlarında ölçülen gerilim, sargı direncinin payını da içerir: V_L = V · √(10² + 628²) / Z.',
    ],
    tryIt: ['Üretecin frekansını 1 kHz yapın: X_L 63 Ω’a iner, gerilimin çoğu dirençte kalır.'],
    parts: { FG1: generator('sine', 1, '10000', 1), R1: r(470), L1: l(10e-3) },
    nets: { GIRIS: ['FG1.out', 'R1.1'], ORTA: ['R1.2', 'L1.1'], GND: ['FG1.gnd', 'L1.2'] },
    ground: 'FG1.gnd',
    analysis: { type: 'transient', stopTime: 0.001, timeStep: 0.0000005, start: 'zero-state' },
    instruments: { oscilloscope: ['R1.1', 'L1.1'] },
    checks: (() => {
      const xl = TAU * 10_000 * 10e-3;
      const z = Math.hypot(470 + RG + RW, xl);
      return [
        { kind: 'extreme', of: 'max', label: 'Bobin geriliminin tepe değeri', plus: 'L1.1', expected: Math.hypot(RW, xl) / z, formula: 'V_L = V · √(R_sargı² + X_L²) / Z; Z ≈ 822 Ω', from: 0.0005, tolerance: 0.01 },
        { kind: 'extreme', of: 'max', label: 'Direnç geriliminin tepe değeri', plus: 'R1.1', minus: 'R1.2', expected: 470 / z, formula: 'V_R = V · R1 / Z', from: 0.0005, tolerance: 0.01 },
      ];
    })(),
  },
  {
    id: 'seri-rlc-bant-geciren',
    title: 'Seri RLC Bant Geçiren Süzgeç',
    category: CATEGORY,
    level: 3,
    topics: ['rezonans', 'bant geçiren', 'seri rlc', 'kalite katsayısı', 'bant genişliği'],
    summary: 'Seri LC kolu yalnızca rezonans frekansı çevresindeki işaretleri geçirir: f₀ ≈ 5,03 kHz.',
    explanation: [
      'Seri bağlı bobin ve kondansatörün reaktansları ters işaretlidir. Rezonans frekansında f₀ = 1 / (2π·√(L·C)) birbirlerini tam götürürler; kol yalnızca sargı direnci kadar direnç gösterir ve akım en büyük değerini alır.',
      'Rezonansta kazanç dirençlerin oranıdır: R1 / (R1 + 50 Ω + 10 Ω) = 0,625. Kalite katsayısı Q = √(L/C) / R_toplam ≈ 1,98; bant genişliği B = f₀ / Q = R_toplam / (2π·L) ≈ 2,55 kHz’dir. Bandın iki ucunda kazanç tepe değerinin 1/√2’sine iner.',
    ],
    tryIt: ['R1’i 22 Ω yapın: toplam direnç azalır, Q yükselir ve eğri sivrileşir.', 'C1’i 10 nF yapın: rezonans frekansı √10 katına çıkar.'],
    parts: { FG1: generator('sine', 5, '1000', 1), L1: l(L_RES), C1: cFilm(C_RES), R1: r(100) },
    nets: { GIRIS: ['FG1.out', 'L1.1'], LC: ['L1.2', 'C1.1'], CIKIS: ['C1.2', 'R1.1'], GND: ['FG1.gnd', 'R1.2'] },
    ground: 'FG1.gnd',
    analysis: { type: 'ac', from: F_RES / 100, to: F_RES * 100, pointsPerDecade: 20, input: 'FG1', output: 'R1.1' },
    instruments: { oscilloscope: ['L1.1', 'R1.1'] },
    checks: (() => {
      const total = 100 + RG + RW;
      const h = (f: number): number => divider(cx.add(cx.of(RG), zl(f, L_RES, RW), zc(f, C_RES)), cx.of(100));
      const q = Math.sqrt(L_RES / C_RES) / total;
      const lower = F_RES * (Math.sqrt(1 + 1 / (4 * q * q)) - 1 / (2 * q));
      const upper = F_RES * (Math.sqrt(1 + 1 / (4 * q * q)) + 1 / (2 * q));
      return [
        gain('Kazanç, rezonans frekansı (5,03 kHz)', F_RES, 100 / total, '|H(f₀)| = R1 / (R1 + 50 Ω + R_sargı) = 100 / 160', 0.01),
        gain('Kazanç, alt kesim frekansı (3,92 kHz)', lower, 100 / total / Math.SQRT2, 'f₁ = f₀ · (√(1 + 1/(4Q²)) − 1/(2Q)); |H| = 0,625 / √2', 0.02),
        gain('Kazanç, üst kesim frekansı (6,46 kHz)', upper, 100 / total / Math.SQRT2, 'f₂ = f₀ · (√(1 + 1/(4Q²)) + 1/(2Q)); |H| = 0,625 / √2', 0.02),
        gain('Kazanç, 500 Hz', 500, h(500), '|H| = R1 / |160 Ω + j·(X_L − X_C)|', 0.01),
        gain('Kazanç, 50 kHz', 50_000, h(50_000), '|H| = R1 / |160 Ω + j·(X_L − X_C)|', 0.01),
      ];
    })(),
  },
  {
    id: 'rlc-rezonans-gerilim-yukselmesi',
    title: 'Seri Rezonansta Gerilim Yükselmesi',
    category: CATEGORY,
    level: 3,
    topics: ['rezonans', 'kalite katsayısı', 'q', 'seri rlc', 'gerilim yükselmesi'],
    summary: 'Rezonansta kondansatör üzerindeki gerilim kaynak geriliminin Q katına çıkar: 1 V girişle yaklaşık 4,5 V.',
    explanation: [
      'Seri rezonansta bobin ve kondansatör gerilimleri eşit büyüklükte ve zıt yönlüdür; birbirlerini götürdükleri için kaynak yalnızca dirençleri görür. Ancak her birinin üzerindeki gerilim tek başına kaynaktan çok büyük olabilir.',
      'Rezonansta akım I = V / R_toplam, kondansatör gerilimi V_C = I · X_C = V · Q olur. Burada R_toplam = 10 + 50 + 10 = 70 Ω ve X_C = √(L/C) ≈ 316 Ω olduğundan Q ≈ 4,5’tir. Bu olay radyo alıcılarında istenen istasyonu seçmek için kullanılır; güç devrelerinde ise elemanları zorlayan aşırı gerilimlere yol açabilir.',
    ],
    tryIt: ['R1’i 100 Ω yapın: Q düşer, tepe alçalır ve genişler.', 'Geçici durum analizinde üreteci 5 kHz’e ayarlayıp kondansatör geriliminin girişten büyük olduğunu osiloskopta görün.'],
    parts: { FG1: generator('sine', 5, '1000', 1), R1: r(10), L1: l(L_RES), C1: cFilm(C_RES) },
    nets: { GIRIS: ['FG1.out', 'R1.1'], RL: ['R1.2', 'L1.1'], CIKIS: ['L1.2', 'C1.1'], GND: ['FG1.gnd', 'C1.2'] },
    ground: 'FG1.gnd',
    analysis: { type: 'ac', from: F_RES / 100, to: F_RES * 100, pointsPerDecade: 20, input: 'FG1', output: 'C1.1' },
    instruments: { oscilloscope: ['R1.1', 'C1.1'] },
    checks: (() => {
      const total = 10 + RG + RW;
      const h = (f: number): number => divider(cx.add(cx.of(RG + 10), zl(f, L_RES, RW)), zc(f, C_RES));
      return [
        gain('Kondansatör gerilimi / kaynak gerilimi, f₀', F_RES, Math.sqrt(L_RES / C_RES) / total, 'Q = √(L/C) / R_toplam = 316,2 Ω / 70 Ω', 0.01),
        gain('Kazanç, 50 Hz', F_RES / 100, h(F_RES / 100), 'alçak frekans: kondansatör açık devre gibi, |H| ≈ 1', 0.01),
        gain('Kazanç, 50 kHz', F_RES * 10, h(F_RES * 10), '|H| ≈ (f₀ / f)² = 0,01', 0.02),
      ];
    })(),
  },
  {
    id: 'paralel-lc-rezonans',
    title: 'Paralel LC Rezonans (Tank) Devresi',
    category: CATEGORY,
    level: 3,
    topics: ['rezonans', 'paralel rezonans', 'tank devresi', 'bant geçiren', 'dinamik direnç'],
    summary: 'Paralel LC devresi rezonansta en büyük empedansı gösterir; çıkış gerilimi f₀’da tepe yapar.',
    explanation: [
      'Paralel bağlı bobin ve kondansatörün akımları zıt yönlüdür. Rezonans frekansında birbirlerini götürürler; kaynaktan çekilen akım en küçük değerine iner, yani devre en büyük empedansını gösterir.',
      'İdeal elemanlarla bu empedans sonsuz olurdu. Gerçek bobinin sargı direnci onu sınırlar: rezonanstaki dinamik direnç R_d ≈ L / (C · R_sargı) = 10 mH / (100 nF · 10 Ω) = 10 kΩ’dur. Seri 10 kΩ dirençle bölücü oluşturduğundan f₀’da kazanç yaklaşık 0,5 olur; rezonanstan uzaklaştıkça tank devresi işareti toprağa kısa devre eder.',
    ],
    tryIt: ['Bobinin sargı direncini 2 Ω yapın: dinamik direnç beş katına çıkar ve tepe yükselir.'],
    parts: { FG1: generator('sine', 5, '1000', 1), R1: r(10_000), L1: l(L_RES), C1: cFilm(C_RES) },
    nets: { GIRIS: ['FG1.out', 'R1.1'], CIKIS: ['R1.2', 'L1.1', 'C1.1'], GND: ['FG1.gnd', 'L1.2', 'C1.2'] },
    ground: 'FG1.gnd',
    analysis: { type: 'ac', from: F_RES / 100, to: F_RES * 100, pointsPerDecade: 20, input: 'FG1', output: 'L1.1' },
    instruments: { oscilloscope: ['R1.1', 'L1.1'] },
    checks: (() => {
      const h = (f: number): number => divider(cx.of(RG + 10_000), cx.par(zl(f, L_RES, RW), zc(f, C_RES)));
      return [
        gain('Kazanç, rezonans frekansı (5,03 kHz)', F_RES, h(F_RES), '|H(f₀)| ≈ R_d / (R1 + 50 Ω + R_d); R_d ≈ L / (C · R_sargı) = 10 kΩ', 0.01),
        gain('Kazanç, f₀ / 4', F_RES / 4, h(F_RES / 4), '|H| = |Z_LC| / |R1 + 50 Ω + Z_LC|', 0.01),
        gain('Kazanç, 4 · f₀', F_RES * 4, h(F_RES * 4), '|H| = |Z_LC| / |R1 + 50 Ω + Z_LC|', 0.01),
      ];
    })(),
  },
  {
    id: 'bant-durduran-suzgec',
    title: 'Bant Durduran (Çentik) Süzgeç',
    category: CATEGORY,
    level: 3,
    topics: ['bant durduran', 'çentik süzgeç', 'notch', 'seri rezonans', 'süzgeç'],
    summary: 'Çıkışa paralel seri LC kolu, 5,03 kHz’i toprağa kısa devre eder: bu frekans yaklaşık 100 kat zayıflar.',
    explanation: [
      'Seri LC kolunun empedansı rezonansta en küçük değerine, yani bobinin sargı direncine iner. Kol çıkışa paralel bağlanırsa rezonans frekansındaki işaret toprağa akar ve çıkışta görülmez; öteki frekanslar için kol yüksek empedans gösterir.',
      'Çentiğin derinliğini sargı direnci belirler: |H(f₀)| = R_sargı / (R1 + 50 Ω + R_sargı) = 10 / 1060 ≈ 0,0094 (−40,5 dB). Böyle süzgeçler, örneğin ölçü devrelerine karışan şebeke gürültüsünü bastırmak için kullanılır.',
    ],
    tryIt: ['R1’i 10 kΩ yapın: çentik derinleşir ve daralır.'],
    parts: { FG1: generator('sine', 5, '1000', 1), R1: r(1000), L1: l(L_RES), C1: cFilm(C_RES) },
    nets: { GIRIS: ['FG1.out', 'R1.1'], CIKIS: ['R1.2', 'L1.1'], LC: ['L1.2', 'C1.1'], GND: ['FG1.gnd', 'C1.2'] },
    ground: 'FG1.gnd',
    analysis: { type: 'ac', from: F_RES / 100, to: F_RES * 100, pointsPerDecade: 20, input: 'FG1', output: 'L1.1' },
    instruments: { oscilloscope: ['R1.1', 'L1.1'] },
    checks: (() => {
      const h = (f: number): number => divider(cx.of(RG + 1000), cx.add(zl(f, L_RES, RW), zc(f, C_RES)));
      return [
        gain('Kazanç, çentik frekansı (5,03 kHz)', F_RES, RW / (1000 + RG + RW), '|H(f₀)| = R_sargı / (R1 + 50 Ω + R_sargı) = 10 / 1060', 0.02),
        gain('Kazanç, f₀ / 10', F_RES / 10, h(F_RES / 10), '|H| = |Z_LC| / |R1 + 50 Ω + Z_LC| ≈ 0,95', 0.01),
        gain('Kazanç, 10 · f₀', F_RES * 10, h(F_RES * 10), '|H| = |Z_LC| / |R1 + 50 Ω + Z_LC| ≈ 0,95', 0.01),
      ];
    })(),
  },
  {
    id: 'lc-alcak-geciren-suzgec',
    title: 'LC Alçak Geçiren Süzgeç (İkinci Derece)',
    category: CATEGORY,
    level: 3,
    topics: ['süzgeç', 'lc süzgeç', 'ikinci derece', 'alçak geçiren', '40 db/dekat'],
    summary: 'Seri bobin ve paralel kondansatör birlikte iki kat dik keser: kesimden sonra frekans on katına çıkınca kazanç yüz kat düşer.',
    explanation: [
      'RC süzgeçte kesim frekansının üstünde kazanç frekansla ters orantılı düşer (−20 dB/dekat). LC süzgeçte hem bobin yüksek frekansı engeller hem kondansatör onu toprağa akıtır; kazanç frekansın karesiyle düşer (−40 dB/dekat).',
      'Köşe frekansı f₀ = 1 / (2π·√(L·C)) ≈ 5,03 kHz’dir. Yük direnci devreyi sönümler: 330 Ω, karakteristik empedans √(L/C) ≈ 316 Ω’a yakın seçildiğinden köşede belirgin bir tepe oluşmaz. Geçirme bandında kazanç 330 / (330 + 60) ≈ 0,85’tir.',
    ],
    tryIt: ['R1’i 3,3 kΩ yapın: sönüm azalır, köşe frekansında rezonans tepesi oluşur.', 'Anahtarlamalı güç kaynaklarının çıkışındaki süzgeç de bu yapıdadır.'],
    parts: { FG1: generator('sine', 1, '1000', 1), L1: l(L_RES), C1: cFilm(C_RES), R1: r(330) },
    nets: { GIRIS: ['FG1.out', 'L1.1'], CIKIS: ['L1.2', 'C1.1', 'R1.1'], GND: ['FG1.gnd', 'C1.2', 'R1.2'] },
    ground: 'FG1.gnd',
    analysis: { type: 'ac', from: F_RES / 100, to: F_RES * 100, pointsPerDecade: 20, input: 'FG1', output: 'R1.1' },
    instruments: { oscilloscope: ['L1.1', 'R1.1'] },
    checks: (() => {
      const h = (f: number): number => divider(cx.add(cx.of(RG), zl(f, L_RES, RW)), cx.par(zc(f, C_RES), cx.of(330)));
      return [
        gain('Kazanç, 50 Hz', F_RES / 100, h(F_RES / 100), 'geçirme bandı: |H| ≈ R1 / (R1 + 60 Ω) ≈ 0,85', 0.01),
        gain('Kazanç, köşe frekansı (5,03 kHz)', F_RES, h(F_RES), '|H| = |Z_C ∥ R1| / |60 Ω + j·X_L + Z_C ∥ R1|', 0.01),
        gain('Kazanç, 10 · f₀', F_RES * 10, h(F_RES * 10), '|H| ≈ (f₀ / f)² = 0,01', 0.02),
        gain('Kazanç, 100 · f₀', F_RES * 100, h(F_RES * 100), '|H| ≈ (f₀ / f)² = 0,0001', 0.02),
      ];
    })(),
  },
  {
    id: 'iki-kademeli-rc-alcak-geciren',
    title: 'İki Kademeli RC Alçak Geçiren Süzgeç',
    category: CATEGORY,
    level: 3,
    topics: ['süzgeç', 'alçak geçiren', 'ikinci derece', 'kademeli süzgeç', 'yükleme etkisi'],
    summary: 'Art arda iki RC kademesi: yüksek frekanslar tek kademeye göre iki kat dik bastırılır.',
    explanation: [
      'İki RC alçak geçiren kademe art arda bağlanınca kesim bölgesindeki eğim −40 dB/dekat olur. İkinci kademe birinciyi yükler; bu etkiyi azaltmak için ikinci kademenin direnci on kat büyük, kondansatörü on kat küçük seçilmiştir. İki kademenin zaman sabiti aynıdır: R·C ≈ 100 µs.',
      'Aktarım işlevi H = 1 / (1 + jω·(R1′·C1 + R1′·C2 + R2·C2) + (jω)²·R1′·C1·R2·C2) biçimindedir; burada R1′ = R1 + 50 Ω. Tek kademenin kesim frekansı dolayındaki 1,59 kHz’de kazanç artık 0,707 değil, yaklaşık 0,46’dır.',
    ],
    tryIt: ['R2’yi 1 kΩ, C2’yi 100 nF yapın (iki eş kademe): yükleme artar, köşe daha da yumuşar.'],
    parts: { FG1: generator('sine', 1, '1000', 1), R1: r(1000), C1: c(100e-9), R2: r(10_000), C2: c(10e-9) },
    nets: { GIRIS: ['FG1.out', 'R1.1'], ARA: ['R1.2', 'C1.1', 'R2.1'], CIKIS: ['R2.2', 'C2.1'], GND: ['FG1.gnd', 'C1.2', 'C2.2'] },
    ground: 'FG1.gnd',
    analysis: { type: 'ac', from: 10, to: 1_000_000, pointsPerDecade: 20, input: 'FG1', output: 'C2.1' },
    instruments: { oscilloscope: ['R1.1', 'C2.1'] },
    checks: (() => {
      const h = (f: number): number => {
        const second = cx.add(cx.of(10_000), zc(f, 10e-9));
        const loaded = cx.par(zc(f, 100e-9), second);
        const middle = cx.div(loaded, cx.add(cx.of(RG + 1000), loaded));
        return cx.abs(cx.mul(middle, cx.div(zc(f, 10e-9), second)));
      };
      return [
        gain('Kazanç, 100 Hz', 100, h(100), 'geçirme bandı: |H| ≈ 1', 0.01),
        gain('Kazanç, 1,59 kHz', 1 / (TAU * 100e-6), h(1 / (TAU * 100e-6)), 'ω·R·C = 1: |H| = 1 / |1 − 1,05 + j·2,155| ≈ 0,46', 0.01),
        gain('Kazanç, 10 kHz', 10_000, h(10_000), '|H| = 1 / |1 + jω·ΣRC − ω²·R1′C1·R2C2|', 0.01),
        gain('Kazanç, 100 kHz', 100_000, h(100_000), 'yüksek frekans: |H| ≈ 1 / (ω²·R1′C1·R2C2)', 0.02),
      ];
    })(),
  },
  {
    id: 'rc-bant-geciren-suzgec',
    title: 'RC Bant Geçiren Süzgeç',
    category: CATEGORY,
    level: 3,
    topics: ['süzgeç', 'bant geçiren', 'yüksek geçiren', 'alçak geçiren', 'ses bandı'],
    summary: 'Önce yüksek geçiren, ardından alçak geçiren kademe: yaklaşık 150 Hz ile 16 kHz arası geçer.',
    explanation: [
      'Yüksek geçiren bir kademe (C1, R1) alt sınırı, alçak geçiren bir kademe (R2, C2) üst sınırı belirler. İkisi art arda bağlanınca yalnızca aradaki bant geçer.',
      'Alt kesim f₁ ≈ 1 / (2π · (R1 + 50 Ω) · C1) ≈ 152 Hz, üst kesim f₂ ≈ 1 / (2π · R2 · C2) ≈ 15,9 kHz’dir. İki frekans birbirinden çok uzak olduğu için kademeler birbirini pek etkilemez; orta bantta kazanç R1 / (R1 + 50 Ω) ≈ 0,95’e yaklaşır.',
    ],
    tryIt: ['C2’yi 10 nF yapın: üst kesim 1,6 kHz’e iner ve bant daralır.'],
    parts: { FG1: generator('sine', 1, '1000', 1), C1: cFilm(1e-6), R1: r(1000), R2: r(10_000), C2: c(1e-9) },
    nets: { GIRIS: ['FG1.out', 'C1.1'], ARA: ['C1.2', 'R1.1', 'R2.1'], CIKIS: ['R2.2', 'C2.1'], GND: ['FG1.gnd', 'R1.2', 'C2.2'] },
    ground: 'FG1.gnd',
    analysis: { type: 'ac', from: 10, to: 1_000_000, pointsPerDecade: 20, input: 'FG1', output: 'C2.1' },
    instruments: { oscilloscope: ['C1.1', 'C2.1'] },
    checks: (() => {
      const h = (f: number): number => {
        const second = cx.add(cx.of(10_000), zc(f, 1e-9));
        const shunt = cx.par(cx.of(1000), second);
        const middle = cx.div(shunt, cx.add(cx.of(RG), zc(f, 1e-6), shunt));
        return cx.abs(cx.mul(middle, cx.div(zc(f, 1e-9), second)));
      };
      return [
        gain('Kazanç, 15 Hz', 15, h(15), 'alt durdurma bandı: |H| ≈ f / f₁', 0.01),
        gain('Kazanç, 1,5 kHz (orta bant)', 1500, h(1500), 'orta bant: |H| ≈ R1 / (R1 + 50 Ω) ≈ 0,9', 0.01),
        gain('Kazanç, 15,9 kHz', 15_900, h(15_900), 'üst kesim: |H| ≈ orta bant / √2', 0.01),
        gain('Kazanç, 300 kHz', 300_000, h(300_000), 'üst durdurma bandı: |H| ≈ f₂ / f', 0.01),
      ];
    })(),
  },
  {
    id: 'wien-koprusu-agi',
    title: 'Wien Ağı: Frekans Seçici RC Devresi',
    category: CATEGORY,
    level: 3,
    topics: ['wien köprüsü', 'frekans seçici', 'osilatör', 'bant geçiren', 'rc ağı'],
    summary: 'Seri RC ve paralel RC kolundan oluşan ağ, f₀ = 1 / (2π·R·C) frekansında girişin üçte birini verir.',
    explanation: [
      'Wien ağında üst kol seri bağlı R ve C’den, alt kol paralel bağlı R ve C’den oluşur. Alçak frekansta seri kondansatör işareti engeller, yüksek frekansta paralel kondansatör çıkışı kısa devre eder; arada bir frekansta çıkış en büyük değerini alır.',
      'Bu frekans f₀ = 1 / (2π·R·C) ≈ 1,59 kHz’dir ve burada çıkış girişin tam üçte biri olur; ayrıca giriş ile çıkış aynı fazdadır. Wien köprülü osilatör bu özelliği kullanır: kazancı 3 olan bir yükselteç ağın zayıflatmasını tam karşılayınca devre f₀ frekansında sinüs üretir. Üretecin 50 Ω iç direnci yüzünden oran 1/3’ün çok az altındadır.',
    ],
    tryIt: ['İki kondansatörü birlikte 100 nF yapın: tepe 159 Hz’e kayar, yüksekliği değişmez.'],
    parts: { FG1: generator('sine', 1.6, '1000', 1), R1: r(10_000), C1: c(10e-9), R2: r(10_000), C2: c(10e-9) },
    nets: { GIRIS: ['FG1.out', 'R1.1'], SERI: ['R1.2', 'C1.1'], CIKIS: ['C1.2', 'R2.1', 'C2.1'], GND: ['FG1.gnd', 'R2.2', 'C2.2'] },
    ground: 'FG1.gnd',
    analysis: { type: 'ac', from: 10, to: 1_000_000, pointsPerDecade: 20, input: 'FG1', output: 'R2.1' },
    instruments: { oscilloscope: ['R1.1', 'R2.1'] },
    checks: (() => {
      const f0 = 1 / (TAU * 10_000 * 10e-9);
      const h = (f: number): number => divider(cx.add(cx.of(RG + 10_000), zc(f, 10e-9)), cx.par(cx.of(10_000), zc(f, 10e-9)));
      return [
        gain('Kazanç, f₀ (1,59 kHz)', f0, 1 / 3, '|H(f₀)| = 1/3', 0.01),
        gain('Kazanç, f₀ / 10', f0 / 10, h(f0 / 10), '|H| = |Z_p| / |Z_s + Z_p|', 0.01),
        gain('Kazanç, 10 · f₀', f0 * 10, h(f0 * 10), '|H| = |Z_p| / |Z_s + Z_p|', 0.01),
      ];
    })(),
  },
];
