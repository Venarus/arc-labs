/** Diyot uygulamaları: kutuplama, doğrultma, zener regülasyonu, kırpıcı, kenetleyici ve diyotlu lojik. */
import type { CircuitRecipe } from '../builder/types';
import { amp, extreme, frequency, JUNCTION, junctionLoopCurrent, junctionVoltage, level, volt, when } from './helpers';
import { battery9, batteryAA, cFilm, diode, generator, r, R_BATTERY_9V, R_BATTERY_AA, R_GENERATOR, schottky, signalDiode, supply, toggle, zener } from './parts';

const RI = R_BATTERY_9V;
const RG = R_GENERATOR;
const CATEGORY = 'diyot';
const SI = JUNCTION['1n4007'];
const SIGNAL = JUNCTION['1n4148'];
const SCHOTTKY = JUNCTION['1n5819'];

/** Mean of a rectified sine after a constant drop: (k / π)·(V_p·cos θ₁ − V_drop·(π/2 − θ₁)) per conducting half wave. */
function rectifiedMean(peak: number, drop: number, share: number, halfWaves: 1 | 2): number {
  const start = Math.asin(drop / peak);
  return ((halfWaves * share) / Math.PI) * (peak * Math.cos(start) - drop * (Math.PI / 2 - start));
}

export const DIYOT: CircuitRecipe[] = [
  {
    id: 'diyot-ileri-kutuplama',
    title: 'Diyot: İleri Kutuplama',
    category: CATEGORY,
    level: 1,
    topics: ['diyot', 'ileri kutuplama', '1n4007', 'eşik gerilimi', 'yarı iletken'],
    summary: 'Anodu artıya bağlanan 1N4007 iletir; üzerinde yaklaşık 0,6 V düşer, akımı direnç belirler.',
    explanation: [
      'Diyot akımı tek yönde geçiren bir yarı iletken elemandır. Anot katoda göre pozitif yapıldığında (ileri kutuplama) iletime geçer. Silisyum diyotta iletim yaklaşık 0,5–0,7 V’ta başlar ve bu gerilim akım büyüse de çok az değişir.',
      'Akımı seri direnç belirler: I ≈ (9 V − 0,6 V) / 1 kΩ ≈ 8,4 mA. Tam değer diyot denklemi I = I_S · (e^(V_D / (n·V_T)) − 1) ile bulunur; bu denkleme göre akım on katına çıktığında diyot gerilimi yalnızca 0,11 V kadar artar. Doyma akımı I_S sıcaklıkla hızla büyür: 1N4007 için 25 °C’de 30,5 nA, simülasyonun yapıldığı 27 °C’de 35,9 nA’dir.',
    ],
    tryIt: ['R1’i 10 kΩ yapın: akım onda birine iner ama diyot gerilimi yalnızca yaklaşık 0,1 V azalır.', 'Diyodu ters çevirip sonucu “Diyot: Ters Kutuplama” devresiyle karşılaştırın.'],
    parts: { BT1: battery9(), R1: r(1000), D1: diode() },
    nets: { ARTI: ['BT1.pos', 'R1.1'], ANOT: ['R1.2', 'D1.anode'], EKSI: ['D1.cathode', 'BT1.neg'] },
    ground: 'BT1.neg',
    analysis: { type: 'dc' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'D1.anode', minus: 'D1.cathode' } },
    checks: (() => {
      const current = junctionLoopCurrent(9, 1000 + RI, SI);
      return [
        amp('Diyot akımı', 'D1.anode', current, '9 V = I · (R1 + R_iç) + V_D(I); V_D = n·V_T·ln(I / I_S)', { tolerance: 0.005 }),
        volt('Diyot ileri gerilimi', 'D1.anode', junctionVoltage(current, SI), 'V_D = n·V_T·ln(I / I_S) = 1,9 · 25,9 mV · ln(8,4 mA / 35,9 nA) ≈ 0,61 V (27 °C’de I_S ≈ 35,9 nA)', { minus: 'D1.cathode', tolerance: 0.01 }),
        amp('Diyot akımı (yaklaşık hesap)', 'D1.anode', (9 - 0.6) / 1000, 'I ≈ (9 V − 0,6 V) / R1', { tolerance: 0.02 }),
      ];
    })(),
  },
  {
    id: 'diyot-ters-kutuplama',
    title: 'Diyot: Ters Kutuplama',
    category: CATEGORY,
    level: 1,
    topics: ['diyot', 'ters kutuplama', 'kaçak akım', 'tıkama'],
    summary: 'Ters bağlanan diyot akım geçirmez: kaynak geriliminin tamamı diyodun üzerinde kalır.',
    explanation: [
      'Katot anoda göre pozitif olduğunda diyot ters kutuplanır ve tıkamadadır. İçinden yalnızca nanoamper düzeyinde bir kaçak akım geçer; bu akım dirençte ölçülebilir bir gerilim düşürmez.',
      'Devrede akım olmadığı için direnç üzerinde gerilim düşmez ve pil geriliminin tamamı diyodun uçlarında görülür. 1N4007 ters yönde 1000 V’a kadar dayanır; bu sınır aşılırsa diyot kırılır.',
    ],
    tryIt: ['Multimetreyi direnç uçlarına alın: gerilim sıfıra çok yakındır.'],
    parts: { BT1: battery9(), R1: r(1000), D1: diode() },
    nets: { ARTI: ['BT1.pos', 'R1.1'], KATOT: ['R1.2', 'D1.cathode'], EKSI: ['D1.anode', 'BT1.neg'] },
    ground: 'BT1.neg',
    analysis: { type: 'dc' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'D1.cathode', minus: 'D1.anode' } },
    checks: [
      amp('Devre akımı', 'R1.1', 0, 'ters kutuplama: yalnızca kaçak akım (≈ 36 nA)', { tolerance: 1e-6, absolute: true }),
      volt('Diyot üzerindeki ters gerilim', 'D1.cathode', 9, 'akım yok → dirençte düşüm yok: V_R = 9 V', { minus: 'D1.anode', tolerance: 0.001 }),
      volt('Direnç üzerindeki gerilim', 'R1.1', 0, 'V = I · R1 ≈ 36 nA · 1 kΩ', { minus: 'R1.2', tolerance: 0.001, absolute: true }),
    ],
  },
  {
    id: 'diyot-karakteristik-egrisi',
    title: 'Diyodun Akım–Gerilim Eğrisi',
    category: CATEGORY,
    level: 2,
    topics: ['diyot', 'karakteristik eğri', 'dc tarama', 'diyot denklemi', 'eşik gerilimi'],
    summary: 'Kaynak gerilimi 0 V’tan 5 V’a taranır: diyot akımı 0,5 V dolayında hızla yükselmeye başlar.',
    explanation: [
      'Diyodun akımı gerilimiyle üstel olarak artar. Düşük gerilimde akım çok küçüktür; 0,5–0,6 V dolayında eğri dikleşir ve bundan sonra gerilim neredeyse sabit kalırken akımı dış devre belirler. Bu yüzden diyodun “eşik gerilimi” kesin bir sınır değil, eğrinin dizidir.',
      'DC taraması kaynak gerilimini adım adım artırıp her adımda devreyi çözer. 100 Ω’luk seri direnç akımı sınırlar: kaynak 5 V iken akım yaklaşık (5 − 0,7) / 100 = 43 mA’dir.',
    ],
    tryIt: ['DC taramasını çalıştırıp diyot akımını kaynak gerilimine karşı çizdirin.', 'Diyot yerine 1N5819 Schottky diyot koyun: diz 0,2 V dolayına iner.'],
    parts: { PS1: supply(5, 0.5), R1: r(100), D1: diode() },
    nets: { ARTI: ['PS1.pos', 'R1.1'], ANOT: ['R1.2', 'D1.anode'], GND: ['D1.cathode', 'PS1.neg'] },
    ground: 'PS1.neg',
    analysis: { type: 'dc-sweep', source: 'PS1', from: 0, to: 5, step: 0.05 },
    checks: (() => {
      const at = (source: number): number => junctionLoopCurrent(source, 100, SI);
      return [
        amp('Diyot akımı, kaynak 0,3 V', 'D1.anode', at(0.3), 'dizin altı: I = I_S · (e^(V_D / (n·V_T)) − 1) ≈ 15,5 µA', { at: 0.3, tolerance: 0.01 }),
        amp('Diyot akımı, kaynak 1 V', 'D1.anode', at(1), '1 V = I · R1 + V_D(I)', { at: 1, tolerance: 0.005 }),
        volt('Diyot gerilimi, kaynak 1 V', 'D1.anode', junctionVoltage(at(1), SI), 'V_D = n·V_T·ln(I / I_S)', { at: 1, tolerance: 0.005 }),
        amp('Diyot akımı, kaynak 5 V', 'D1.anode', at(5), '5 V = I · R1 + V_D(I) → I ≈ 43 mA', { at: 5, tolerance: 0.01 }),
        volt('Diyot gerilimi, kaynak 5 V', 'D1.anode', junctionVoltage(at(5), SI), 'V_D ≈ 0,69 V', { at: 5, tolerance: 0.005 }),
      ];
    })(),
  },
  {
    id: 'schottky-silisyum-karsilastirma',
    title: 'Silisyum ve Schottky Diyot Karşılaştırması',
    category: CATEGORY,
    level: 2,
    topics: ['schottky', '1n5819', '1n4007', 'ileri gerilim', 'diyot çeşitleri'],
    summary: 'Aynı akımda 1N4007 üzerinde yaklaşık 0,6 V, 1N5819 Schottky diyot üzerinde yaklaşık 0,23 V düşer.',
    explanation: [
      'Schottky diyotta eklem, yarı iletken ile metal arasındadır. İleri gerilimi silisyum p–n ekleminin yarısından azdır ve çok hızlı anahtarlanır; buna karşılık ters kaçak akımı daha büyük, dayanabildiği ters gerilim daha düşüktür.',
      'İki kol aynı pilden 1 kΩ dirençlerle beslenir. Düşük ileri gerilim, düşük gerilimli güç devrelerinde kaybı azaltır: 1 A taşıyan bir diyotta 0,7 V yerine 0,35 V düşmesi, harcanan gücün yarıya inmesi demektir.',
    ],
    tryIt: ['Multimetreyi sırayla iki diyodun uçlarına bağlayıp gerilimleri karşılaştırın.'],
    parts: { BT1: battery9(), R1: r(1000), D1: diode(), R2: r(1000), D2: schottky() },
    nets: { ARTI: ['BT1.pos', 'R1.1', 'R2.1'], SI: ['R1.2', 'D1.anode'], SCH: ['R2.2', 'D2.anode'], EKSI: ['BT1.neg', 'D1.cathode', 'D2.cathode'] },
    ground: 'BT1.neg',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    analysis: { type: 'dc' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'D2.anode', minus: 'D2.cathode' } },
    checks: (() => {
      // The two branches share the internal resistance of the battery: its terminal voltage first.
      const terminal = 9 - RI * ((9 - 0.6) / 1000 + (9 - 0.25) / 1000);
      const silicon = junctionLoopCurrent(terminal, 1000, SI);
      const barrier = junctionLoopCurrent(terminal, 1000, SCHOTTKY);
      return [
        volt('1N4007 ileri gerilimi', 'D1.anode', junctionVoltage(silicon, SI), 'V_D = 1,9 · V_T · ln(I / 35,9 nA) ≈ 0,61 V', { tolerance: 0.03 }),
        volt('1N5819 ileri gerilimi', 'D2.anode', junctionVoltage(barrier, SCHOTTKY), 'V_D = 1,05 · V_T · ln(I / 1,98 µA) ≈ 0,23 V', { tolerance: 0.02 }),
        amp('1N5819 kolunun akımı', 'D2.anode', barrier, 'I = (V_pil − V_D) / R2', { tolerance: 0.005 }),
      ];
    })(),
  },
  {
    id: 'yarim-dalga-dogrultucu',
    title: 'Yarım Dalga Doğrultucu',
    category: CATEGORY,
    level: 2,
    topics: ['doğrultucu', 'yarım dalga', 'alternatif akım', 'ortalama değer', '1n4007'],
    summary: 'Tek diyot sinüsün yalnızca pozitif yarısını geçirir: çıkış 50 Hz’lik darbeli bir doğru gerilimdir.',
    explanation: [
      'Alternatif gerilimin pozitif yarı periyodunda diyot iletir ve akım yük direncinden geçer; negatif yarı periyotta diyot tıkar, çıkış sıfırda kalır. Böylece yönü değişmeyen ama darbeli bir gerilim elde edilir.',
      'Çıkışın tepe değeri girişin tepe değerinden diyot gerilimi kadar düşüktür; üretecin 50 Ω iç direnci de yükle bölücü oluşturur: V_tepe ≈ (10 V − 0,65 V) · 1000 / 1050 ≈ 8,9 V. Ortalama değer tepe değerin yaklaşık 1/π’si kadardır.',
    ],
    tryIt: ['Osiloskopta giriş ve çıkışı birlikte izleyin: çıkış, girişin pozitif yarısının biraz altında kalır.', 'Diyodu ters çevirin: bu kez yalnızca negatif yarı periyotlar geçer.'],
    parts: { FG1: generator('sine', 5, '10', 10), D1: diode(), R1: r(1000) },
    nets: { GIRIS: ['FG1.out', 'D1.anode'], CIKIS: ['D1.cathode', 'R1.1'], GND: ['FG1.gnd', 'R1.2'] },
    ground: 'FG1.gnd',
    analysis: { type: 'transient', stopTime: 0.06, timeStep: 0.00005, start: 'zero-state' },
    instruments: { oscilloscope: ['D1.anode', 'R1.1'] },
    checks: (() => {
      const peakCurrent = junctionLoopCurrent(10, 1000 + RG, SI);
      return [
        extreme('Çıkışın tepe değeri', 'max', 'R1.1', peakCurrent * 1000, '10 V = I · (R1 + 50 Ω) + V_D(I); V_tepe = I · R1', { tolerance: 0.01 }),
        extreme('Çıkışın en düşük değeri', 'min', 'R1.1', 0, 'negatif yarı periyot: diyot tıkamada', { tolerance: 0.02, absolute: true }),
        extreme('Çıkışın ortalama değeri', 'mean', 'R1.1', rectifiedMean(10, 0.6, 1000 / 1050, 1), 'V_ort ≈ (k / π) · (V_p·cos θ₁ − V_D·(π/2 − θ₁)); k = 1000 / 1050, V_D ≈ 0,6 V', { tolerance: 0.03 }),
        frequency('Çıkışın frekansı', 'R1.1', 50, 'her periyotta bir darbe: f = 50 Hz', { tolerance: 0.005 }),
      ];
    })(),
  },
  {
    id: 'tam-dalga-kopru-dogrultucu',
    title: 'Köprü Tipi Tam Dalga Doğrultucu',
    category: CATEGORY,
    level: 2,
    topics: ['doğrultucu', 'tam dalga', 'köprü doğrultucu', 'graetz', '1n4007'],
    summary: 'Dört diyotlu köprü her iki yarı periyodu da yüke aynı yönde verir: çıkış 100 Hz’lik darbelerdir.',
    explanation: [
      'Köprüde her yarı periyotta çapraz iki diyot iletir. Pozitif yarıda akım D1 → yük → D4 yolunu, negatif yarıda D2 → yük → D3 yolunu izler; yükten geçen akımın yönü her iki durumda aynıdır.',
      'Akım yolunda her an iki diyot bulunduğundan çıkışın tepe değeri iki diyot gerilimi kadar düşer: V_tepe ≈ (10 V − 2 · 0,62 V) · 1000 / 1050 ≈ 8,3 V. Darbe frekansı giriş frekansının iki katıdır ve ortalama değer yarım dalga doğrultucunun yaklaşık iki katıdır.',
      'Osiloskobun şasesi yükün eksi ucuna bağlıdır. Üretecin iki ucu da bu noktaya göre gerilim taşır; bu yüzden köprünün girişi ile çıkışı aynı şaseye göre birlikte ölçülmez.',
    ],
    tryIt: ['Diyotlardan birini sökün: devre yarım dalga doğrultucuya döner, her iki darbeden biri kaybolur.'],
    parts: { FG1: generator('sine', 5, '10', 10), D1: diode(), D2: diode(), D3: diode(), D4: diode(), R1: r(1000) },
    nets: {
      AC1: ['FG1.out', 'D1.anode', 'D3.cathode'],
      AC2: ['FG1.gnd', 'D2.anode', 'D4.cathode'],
      ARTI: ['D1.cathode', 'D2.cathode', 'R1.1'],
      EKSI: ['D3.anode', 'D4.anode', 'R1.2'],
    },
    ground: 'R1.2',
    analysis: { type: 'transient', stopTime: 0.06, timeStep: 0.00005, start: 'zero-state' },
    instruments: { oscilloscope: ['R1.1'] },
    checks: (() => {
      const peakCurrent = junctionLoopCurrent(10, 1000 + RG, SI, 2);
      return [
        extreme('Çıkışın tepe değeri', 'max', 'R1.1', peakCurrent * 1000, '10 V = I · (R1 + 50 Ω) + 2 · V_D(I); V_tepe = I · R1', { tolerance: 0.01 }),
        extreme('Çıkışın ortalama değeri', 'mean', 'R1.1', rectifiedMean(10, 1.2, 1000 / 1050, 2), 'V_ort ≈ (2k / π) · (V_p·cos θ₁ − 2·V_D·(π/2 − θ₁)); V_D ≈ 0,6 V', { tolerance: 0.03 }),
        frequency('Çıkışın frekansı', 'R1.1', 100, 'her yarı periyotta bir darbe: f = 2 · 50 Hz', { tolerance: 0.005 }),
      ];
    })(),
  },
  {
    id: 'suzgecli-dogrultucu',
    title: 'Kondansatör Süzgeçli Doğrultucu',
    category: CATEGORY,
    level: 3,
    topics: ['doğrultucu', 'süzgeç kondansatörü', 'dalgalanma', 'ripple', 'tepe doğrultucu'],
    summary: 'Yüke paralel kondansatör darbelerin arasını doldurur: çıkış, üzerinde küçük bir dalgalanma olan doğru gerilimdir.',
    explanation: [
      'Kondansatör, giriş tepe değerine yaklaşırken diyot üzerinden dolar. Giriş düşmeye başlayınca diyot tıkar ve yükü kondansatör besler; gerilimi τ = R · C zaman sabitiyle yavaşça düşer. Bir sonraki tepede diyot yeniden iletir ve eksilen yükü tamamlar.',
      'İki tepe arasındaki düşüş dalgalanma (ripple) gerilimidir. Boşalma süresi neredeyse bir periyot olduğundan ΔV ≈ V_tepe / (f · R · C) yazılabilir; burada 9,55 V / (50 Hz · 100 kΩ · 4,7 µF) ≈ 0,41 V. Boşalmanın, kondansatörün yeniden dolmaya başladığı ana kadar sürdüğü hesaba katılırsa değer biraz küçülür.',
      'Üretecin 50 Ω iç direnci dolma akımını sınırladığı için burada küçük bir kondansatör ve büyük bir yük direnci seçilmiştir. Transformatörlü güç kaynaklarında yük akımı büyük olduğundan yüzlerce mikrofaradlık kondansatörler kullanılır.',
    ],
    tryIt: ['C1’i 1 µF yapın: dalgalanma yaklaşık beş katına çıkar.', 'R1’i 10 kΩ yapın: yük akımı artar; kondansatör üretecin iç direnci yüzünden tepe değere ulaşamaz, çıkış belirgin biçimde düşer.'],
    parts: { FG1: generator('sine', 5, '10', 10), D1: diode(), C1: cFilm(4.7e-6), R1: r(100_000) },
    nets: { GIRIS: ['FG1.out', 'D1.anode'], CIKIS: ['D1.cathode', 'C1.1', 'R1.1'], GND: ['FG1.gnd', 'C1.2', 'R1.2'] },
    ground: 'FG1.gnd',
    analysis: { type: 'transient', stopTime: 0.1, timeStep: 0.00005, start: 'zero-state' },
    instruments: { oscilloscope: ['D1.anode', 'R1.1'] },
    checks: (() => {
      const peak = 10 - 0.45;
      const tau = 100_000 * 4.7e-6;
      // The capacitor discharges from the crest until the rising input meets it again: e^(−(θ − π/2) / (ω·τ)) = sin θ.
      const omegaTau = 2 * Math.PI * 50 * tau;
      let angle = 2.5 * Math.PI;
      for (let step = 0; step < 50; step += 1) angle = 2 * Math.PI + Math.asin(Math.exp(-(angle - Math.PI / 2) / omegaTau));
      return [
        extreme('Çıkışın tepe değeri', 'max', 'R1.1', peak, 'V_tepe ≈ V_p − V_D; küçük akımda V_D ≈ 0,45 V', { from: 0.04, tolerance: 0.02 }),
        extreme('Dalgalanma (tepeden tepeye)', 'peak-to-peak', 'R1.1', peak * (1 - Math.sin(angle)), 'ΔV = V_tepe · (1 − sin θ); e^(−(θ − π/2) / (ω·R·C)) = sin θ', { from: 0.04, tolerance: 0.08 }),
        extreme('Çıkışın ortalama değeri', 'mean', 'R1.1', peak * (1 - (1 - Math.sin(angle)) / 2), 'V_ort ≈ V_tepe − ΔV / 2', { from: 0.04, tolerance: 0.02 }),
      ];
    })(),
  },
  {
    id: 'zener-regulatoru',
    title: 'Zener Diyotlu Gerilim Regülatörü',
    category: CATEGORY,
    level: 2,
    topics: ['zener', 'regülatör', 'gerilim sabitleme', '1n4733a', 'paralel regülatör'],
    summary: '5,1 V zener diyot, pil gerilimi ya da yük değişse de çıkışı 5,1 V dolayında tutar.',
    explanation: [
      'Zener diyot ters yönde belirli bir gerilimde (zener gerilimi) kırılır ve bu bölgede akımı çok değişse bile üzerindeki gerilim neredeyse sabit kalır. Yüke paralel bağlanınca çıkış gerilimini sabitler.',
      'Seri direnç, kaynak ile zener gerilimi arasındaki farkı üzerine alır: I_R = (9 V − 5,1 V) / 220 Ω ≈ 17,6 mA. Bu akımın 5,1 mA’i yüke gider, kalanı zenerden akar. Yük akımı değiştiğinde zener akımı ters yönde değişir, toplam sabit kalır.',
      'Regülasyon, zenerden akım aktığı sürece sürer. Yük çok büyük akım çekerse (R2 = 220 Ω) bölücünün gerilimi zener geriliminin altına düşer, zener kesime gider ve çıkış artık sabit tutulamaz.',
    ],
    tryIt: ['R2’yi 10 kΩ ile 470 Ω arasında değiştirin: çıkış 5,1 V dolayında kalır.', 'R2’yi 220 Ω yapın: çıkış 4,5 V’a düşer, regülasyon bozulur.'],
    parts: { BT1: battery9(), R1: r(220), D1: zener(5.1), R2: r(1000) },
    nets: { ARTI: ['BT1.pos', 'R1.1'], CIKIS: ['R1.2', 'D1.cathode', 'R2.1'], EKSI: ['BT1.neg', 'D1.anode', 'R2.2'] },
    ground: 'BT1.neg',
    analysis: { type: 'interactive' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'R2.1', minus: 'R2.2' } },
    checks: [
      volt('Çıkış gerilimi', 'R2.1', 5.1, 'V_çıkış ≈ V_Z = 5,1 V', { tolerance: 0.015 }),
      amp('Seri direnç akımı', 'R1.1', (9 - 5.1) / (220 + RI), 'I_R = (9 V − V_Z) / (R1 + R_iç)', { tolerance: 0.02 }),
      amp('Zener akımı', 'D1.cathode', (9 - 5.1) / (220 + RI) - 5.1 / 1000, 'I_Z = I_R − V_Z / R2', { tolerance: 0.03 }),
      volt('Çıkış gerilimi', 'R2.1', 5.1, 'yük azalınca zener akımı artar, gerilim değişmez', { ...when('R2 = 10 kΩ iken', { R2: { resistance: 10_000 } }), tolerance: 0.015 }),
      volt('Çıkış gerilimi', 'R2.1', 5.1, 'kaynak düşse de V_çıkış ≈ V_Z', { ...when('pil 7,5 V’a düştüğünde', { BT1: { voltage: 7.5 } }), tolerance: 0.015 }),
      volt('Çıkış gerilimi', 'R2.1', (9 * 220) / (220 + 220 + RI), 'zener kesimde: V = 9 V · R2 / (R1 + R2 + R_iç)', { ...when('R2 = 220 Ω iken (aşırı yük)', { R2: { resistance: 220 } }), tolerance: 0.01 }),
    ],
  },
  {
    id: 'zener-karakteristik-egrisi',
    title: 'Zener Diyodun Kırılma Eğrisi',
    category: CATEGORY,
    level: 2,
    topics: ['zener', 'kırılma gerilimi', 'dc tarama', 'karakteristik eğri'],
    summary: 'Giriş 0 V’tan 12 V’a taranır: çıkış 5,1 V’a kadar girişi izler, sonra sabit kalır.',
    explanation: [
      'Ters kutuplanmış zener diyot, gerilimi zener gerilimine ulaşana kadar akım geçirmez; bu bölgede çıkış girişe eşittir. Zener gerilimine ulaşılınca diyot kırılır: giriş artmaya devam etse de fazla gerilim seri dirençte düşer.',
      'Kırılma tahrip edici değildir; akım, diyodun güç sınırını aşmayacak biçimde dirençle sınırlandığı sürece zener sürekli bu bölgede çalışabilir. Giriş 12 V iken akım (12 − 5,1) / 470 ≈ 14,7 mA, zenerde harcanan güç yaklaşık 75 mW’tır.',
    ],
    tryIt: ['DC taramasında çıkış gerilimini giriş gerilimine karşı çizdirin: eğri 5,1 V’ta düzleşir.'],
    parts: { PS1: supply(12, 0.5), R1: r(470), D1: zener(5.1) },
    nets: { ARTI: ['PS1.pos', 'R1.1'], CIKIS: ['R1.2', 'D1.cathode'], GND: ['PS1.neg', 'D1.anode'] },
    ground: 'PS1.neg',
    analysis: { type: 'dc-sweep', source: 'PS1', from: 0, to: 12, step: 0.1 },
    checks: [
      volt('Çıkış gerilimi, giriş 3 V', 'D1.cathode', 3, 'zener kesimde: V_çıkış = V_giriş', { at: 3, tolerance: 0.001 }),
      volt('Çıkış gerilimi, giriş 12 V', 'D1.cathode', 5.1, 'zener kırılmada: V_çıkış ≈ V_Z', { at: 12, tolerance: 0.015 }),
      amp('Zener akımı, giriş 12 V', 'D1.anode', (12 - 5.1) / 470, 'I = (12 V − V_Z) / R1', { at: 12, tolerance: 0.02 }),
      amp('Zener akımı, giriş 4 V', 'D1.anode', 0, 'kırılma geriliminin altında akım akmaz', { at: 4, tolerance: 1e-6, absolute: true }),
    ],
  },
  {
    id: 'diyot-kirpici',
    title: 'Diyotlu Kırpıcı',
    category: CATEGORY,
    level: 2,
    topics: ['kırpıcı', 'sınırlayıcı', 'clipper', '1n4148', 'dalga biçimlendirme'],
    summary: 'Çıkışa paralel diyot, sinüsün pozitif yarısını yaklaşık 0,7 V’ta keser; negatif yarı aynen geçer.',
    explanation: [
      'Çıkış gerilimi diyodun iletim gerilimini aşmaya çalıştığında diyot iletir ve fazla gerilim seri dirençte düşer. Negatif yarı periyotta diyot tıkamadadır; çıkış girişi izler.',
      'Kırpma düzeyi diyot denkleminden bulunur: tepe anında akım (5 V − 0,7 V) / 1050 Ω ≈ 4,1 mA’dir ve 1N4148 bu akımda yaklaşık 0,66 V düşürür. Kırpıcılar, bir devrenin girişini aşırı gerilimden korumak için sık kullanılır.',
    ],
    tryIt: ['Diyodu ters çevirin: bu kez negatif yarı kırpılır.', 'Üretecin genliğini 0,4 V yapın: işaret kırpma düzeyine ulaşmaz ve bozulmadan geçer.'],
    parts: { FG1: generator('sine', 1, '1000', 5), R1: r(1000), D1: signalDiode() },
    nets: { GIRIS: ['FG1.out', 'R1.1'], CIKIS: ['R1.2', 'D1.anode'], GND: ['FG1.gnd', 'D1.cathode'] },
    ground: 'FG1.gnd',
    analysis: { type: 'transient', stopTime: 0.005, timeStep: 0.000002, start: 'zero-state' },
    instruments: { oscilloscope: ['R1.1', 'D1.anode'] },
    checks: (() => {
      const current = junctionLoopCurrent(5, 1000 + RG, SIGNAL);
      return [
        extreme('Çıkışın en yüksek değeri (kırpma düzeyi)', 'max', 'D1.anode', junctionVoltage(current, SIGNAL), 'V_D = n·V_T·ln(I / I_S); I = (5 V − V_D) / 1050 Ω', { tolerance: 0.03 }),
        extreme('Çıkışın en düşük değeri', 'min', 'D1.anode', -5, 'diyot tıkamada: çıkış girişi izler', { tolerance: 0.005 }),
      ];
    })(),
  },
  {
    id: 'cift-yonlu-kirpici',
    title: 'Çift Yönlü Kırpıcı (Sınırlayıcı)',
    category: CATEGORY,
    level: 2,
    topics: ['kırpıcı', 'sınırlayıcı', 'ters paralel diyot', 'giriş koruması'],
    summary: 'Ters paralel iki diyot işareti ±0,66 V arasına sıkıştırır: sinüs, kare dalgaya benzer.',
    explanation: [
      'Birbirine ters paralel bağlı iki diyottan biri pozitif, öteki negatif yarı periyotta iletir. Çıkış her iki yönde de bir diyot gerilimiyle sınırlanır.',
      'Giriş genliği kırpma düzeyinden çok büyük olduğunda çıkışın kenarları dikleşir ve dalga kare dalgaya yaklaşır. Bu devre, hassas yükselteç girişlerini korumak ve genliği sınırlamak için kullanılır.',
    ],
    tryIt: ['Diyotlara seri birer diyot daha ekleyin: sınırlar yaklaşık iki katına çıkar.'],
    parts: { FG1: generator('sine', 1, '1000', 5), R1: r(1000), D1: signalDiode(), D2: signalDiode() },
    nets: { GIRIS: ['FG1.out', 'R1.1'], CIKIS: ['R1.2', 'D1.anode', 'D2.cathode'], GND: ['FG1.gnd', 'D1.cathode', 'D2.anode'] },
    ground: 'FG1.gnd',
    analysis: { type: 'transient', stopTime: 0.005, timeStep: 0.000002, start: 'zero-state' },
    instruments: { oscilloscope: ['R1.1', 'D1.anode'] },
    checks: (() => {
      const limit = junctionVoltage(junctionLoopCurrent(5, 1000 + RG, SIGNAL), SIGNAL);
      return [
        extreme('Üst sınır', 'max', 'D1.anode', limit, '+V_D ≈ +0,66 V', { tolerance: 0.03 }),
        extreme('Alt sınır', 'min', 'D1.anode', -limit, '−V_D ≈ −0,66 V', { tolerance: 0.03 }),
        extreme('Tepeden tepeye genlik', 'peak-to-peak', 'D1.anode', 2 * limit, '2 · V_D', { tolerance: 0.03 }),
      ];
    })(),
  },
  {
    id: 'kutuplamali-kirpici',
    title: 'Kutuplamalı Kırpıcı',
    category: CATEGORY,
    level: 3,
    topics: ['kırpıcı', 'kutuplamalı kırpıcı', 'kırpma düzeyi', 'referans gerilimi'],
    summary: 'Diyoda seri 1,5 V’luk pil, kırpma düzeyini 0,66 V’tan yaklaşık 2,14 V’a taşır.',
    explanation: [
      'Diyodun katoduna bir doğru gerilim kaynağı bağlanırsa diyot, çıkış bu gerilimi bir diyot gerilimi kadar aştığında iletir. Kırpma düzeyi V_ref + V_D olur.',
      'Burada referans 1,5 V’luk kalem pildir: düzey ≈ 1,5 V + 0,65 V. Pil yerine ayarlı bir gerilim kullanılırsa kırpma düzeyi istenen değere getirilebilir. Kırpma sırasında akım pilin içine doğru aktığından pil hafifçe şarj olur.',
    ],
    tryIt: ['İki pili seri bağlayın: kırpma düzeyi yaklaşık 3,7 V’a çıkar.'],
    parts: { FG1: generator('sine', 1, '1000', 5), R1: r(1000), D1: signalDiode(), BT1: batteryAA() },
    nets: { GIRIS: ['FG1.out', 'R1.1'], CIKIS: ['R1.2', 'D1.anode'], REFERANS: ['D1.cathode', 'BT1.pos'], GND: ['FG1.gnd', 'BT1.neg'] },
    ground: 'FG1.gnd',
    analysis: { type: 'transient', stopTime: 0.005, timeStep: 0.000002, start: 'zero-state' },
    instruments: { oscilloscope: ['R1.1', 'D1.anode'] },
    checks: (() => {
      const current = junctionLoopCurrent(5 - 1.5, 1000 + RG + R_BATTERY_AA, SIGNAL);
      return [
        extreme('Kırpma düzeyi', 'max', 'D1.anode', 1.5 + current * R_BATTERY_AA + junctionVoltage(current, SIGNAL), 'V = V_pil + V_D(I); I = (5 V − 1,5 V − V_D) / 1050 Ω', { tolerance: 0.02 }),
        extreme('Çıkışın en düşük değeri', 'min', 'D1.anode', -5, 'diyot tıkamada: çıkış girişi izler', { tolerance: 0.005 }),
      ];
    })(),
  },
  {
    id: 'zener-kirpici',
    title: 'Zener Diyotlu Kırpıcı',
    category: CATEGORY,
    level: 3,
    topics: ['zener', 'kırpıcı', 'sınırlayıcı', 'aşırı gerilim koruması'],
    summary: 'Zener diyot pozitif yarıyı 5,1 V’ta, negatif yarıyı −0,7 V’ta keser.',
    explanation: [
      'Zener diyot iki yönde de iletebilir: ters yönde zener geriliminde kırılır, ileri yönde sıradan bir diyot gibi yaklaşık 0,7 V’ta iletir. Çıkışa paralel bağlandığında işareti bu iki düzey arasında tutar.',
      '10 V tepe değerli sinüsün pozitif yarısı 5,1 V’ta, negatif yarısı −0,7 V’ta kırpılır. Lojik devrelerin girişlerini 5 V’un üzerindeki gerilimlerden korumak için bu bağlantı kullanılır.',
    ],
    tryIt: ['Üretecin genliğini 4 V yapın: pozitif yarı kırpılmadan geçer, negatif yarı yine −0,7 V’ta kesilir.'],
    parts: { FG1: generator('sine', 1, '1000', 10), R1: r(1000), D1: zener(5.1) },
    nets: { GIRIS: ['FG1.out', 'R1.1'], CIKIS: ['R1.2', 'D1.cathode'], GND: ['FG1.gnd', 'D1.anode'] },
    ground: 'FG1.gnd',
    analysis: { type: 'transient', stopTime: 0.005, timeStep: 0.000002, start: 'zero-state' },
    instruments: { oscilloscope: ['R1.1', 'D1.cathode'] },
    checks: [
      extreme('Üst kırpma düzeyi', 'max', 'D1.cathode', 5.1, '+V_Z = 5,1 V', { tolerance: 0.02 }),
      extreme('Alt kırpma düzeyi', 'min', 'D1.cathode', -0.7, '−V_F ≈ −0,7 V (ileri yön)', { tolerance: 0.04 }),
    ],
  },
  {
    id: 'cift-zener-kirpici',
    title: 'Sırt Sırta İki Zener: Simetrik Sınırlayıcı',
    category: CATEGORY,
    level: 3,
    topics: ['zener', 'sınırlayıcı', 'simetrik kırpma', 'aşırı gerilim koruması'],
    summary: 'Ters yönlerde seri bağlı iki zener, işareti ±5,8 V arasında sınırlar.',
    explanation: [
      'Seri ve ters yönlü iki zenerden her yarı periyotta biri ileri yönde (0,7 V), öteki kırılma bölgesinde (5,1 V) çalışır. Kol, uçlarındaki gerilim V_Z + V_F ≈ 5,8 V’u aşınca iletir; bu iki yönde de aynıdır.',
      'Sınırların altındaki işaretler için kol açık devre gibidir ve dalga biçimi bozulmaz. Bu yapı ses ve veri hatlarında simetrik aşırı gerilim koruması olarak kullanılır.',
    ],
    tryIt: ['Üretecin genliğini 5 V’a indirin: işaret sınırlara ulaşmaz, çıkış girişle aynıdır.'],
    parts: { FG1: generator('sine', 1, '1000', 10), R1: r(1000), D1: zener(5.1), D2: zener(5.1) },
    nets: { GIRIS: ['FG1.out', 'R1.1'], CIKIS: ['R1.2', 'D1.cathode'], ORTA: ['D1.anode', 'D2.anode'], GND: ['FG1.gnd', 'D2.cathode'] },
    ground: 'FG1.gnd',
    analysis: { type: 'transient', stopTime: 0.005, timeStep: 0.000002, start: 'zero-state' },
    instruments: { oscilloscope: ['R1.1', 'D1.cathode'] },
    checks: [
      extreme('Üst sınır', 'max', 'D1.cathode', 5.1 + 0.7, 'V_Z + V_F = 5,1 V + 0,7 V', { tolerance: 0.02 }),
      extreme('Alt sınır', 'min', 'D1.cathode', -(5.1 + 0.7), '−(V_Z + V_F)', { tolerance: 0.02 }),
    ],
  },
  {
    id: 'kenetleyici-devre',
    title: 'Kenetleyici (DC Düzey Kaydırıcı)',
    category: CATEGORY,
    level: 3,
    topics: ['kenetleyici', 'clamper', 'dc düzey', 'kondansatör', 'dalga kaydırma'],
    summary: 'Kondansatör ve diyot, sinüsü biçimini bozmadan yukarı kaydırır: çıkış yaklaşık −0,6 V ile +9,4 V arasında salınır.',
    explanation: [
      'İlk negatif yarı periyotta diyot iletir ve kondansatörü girişin tepe değerine yakın bir gerilime doldurur. Bundan sonra kondansatör seri bir pil gibi davranır ve giriş işaretinin üzerine bu doğru gerilimi ekler.',
      'Dalganın tepeden tepeye genliği değişmez (10 V), yalnızca düzeyi kayar: en alt nokta bir diyot gerilimi kadar sıfırın altına “kenetlenir”. Yük direnci kondansatörü bir periyotta çok az boşaltacak kadar büyük seçilmelidir: R · C = 0,1 s, periyot ise 1 ms’dir.',
    ],
    tryIt: ['Diyodu ters çevirin: dalga bu kez aşağı kayar, en üst noktası +0,6 V’a kenetlenir.', 'R1’i 1 kΩ yapın: kondansatör periyot içinde boşalır, dalga biçimi bozulur.'],
    parts: { FG1: generator('sine', 1, '1000', 5), C1: cFilm(1e-6), D1: signalDiode(), R1: r(100_000) },
    nets: { GIRIS: ['FG1.out', 'C1.1'], CIKIS: ['C1.2', 'D1.cathode', 'R1.1'], GND: ['FG1.gnd', 'D1.anode', 'R1.2'] },
    ground: 'FG1.gnd',
    analysis: { type: 'transient', stopTime: 0.03, timeStep: 0.000005, start: 'zero-state' },
    instruments: { oscilloscope: ['C1.1', 'R1.1'] },
    checks: [
      extreme('Tepeden tepeye genlik', 'peak-to-peak', 'R1.1', 10, 'biçim korunur: 2 · V_p = 10 V', { from: 0.02, tolerance: 0.01 }),
      extreme('En düşük değer (kenetleme düzeyi)', 'min', 'R1.1', -0.6, '−V_D ≈ −0,6 V', { from: 0.02, tolerance: 0.1, absolute: true }),
      extreme('Ortalama değer (eklenen doğru gerilim)', 'mean', 'R1.1', 5 - 0.6, 'V_DC ≈ V_p − V_D', { from: 0.02, tolerance: 0.03 }),
    ],
  },
  {
    id: 'gerilim-katlayici',
    title: 'Gerilim İkileyici',
    category: CATEGORY,
    level: 3,
    topics: ['gerilim katlayıcı', 'ikileyici', 'voltage doubler', 'kenetleyici', 'tepe doğrultucu'],
    summary: 'İki diyot ve iki kondansatör, 5 V tepe değerli sinüsten yaklaşık 8,7 V doğru gerilim üretir.',
    explanation: [
      'Devre iki bölümden oluşur. C1 ve D1 bir kenetleyicidir: sinüsü yukarı kaydırır, ara düğümde gerilim yaklaşık 0 V ile 2·V_p arasında salınır. D2 ve C2 bir tepe doğrultucudur: bu salınımın tepe değerini C2 üzerinde tutar.',
      'Çıkış, girişin tepe değerinin iki katından iki diyot gerilimi eksiktir: V_çıkış ≈ 2 · (V_p − V_D) = 2 · (5 − 0,65) ≈ 8,7 V. Transformatör kullanmadan gerilim yükseltmenin basit bir yoludur; kademeler art arda eklenerek üçleyici, dörtleyici yapılır. Çekilebilecek akım küçüktür.',
    ],
    tryIt: ['R1’i 10 kΩ yapın: yük akımı artar, çıkış gerilimi düşer ve dalgalanma büyür.', 'Osiloskopta ara düğümü (D1 katodu) izleyin: yukarı kaydırılmış sinüsü görürsünüz.'],
    parts: { FG1: generator('sine', 1, '1000', 5), C1: cFilm(1e-6), D1: signalDiode(), D2: signalDiode(), C2: cFilm(1e-6), R1: r(100_000) },
    nets: {
      GIRIS: ['FG1.out', 'C1.1'],
      ARA: ['C1.2', 'D1.cathode', 'D2.anode'],
      CIKIS: ['D2.cathode', 'C2.1', 'R1.1'],
      GND: ['FG1.gnd', 'D1.anode', 'C2.2', 'R1.2'],
    },
    ground: 'FG1.gnd',
    analysis: { type: 'transient', stopTime: 0.06, timeStep: 0.000005, start: 'zero-state' },
    instruments: { oscilloscope: ['D1.cathode', 'R1.1'] },
    checks: [
      extreme('Çıkış gerilimi (ortalama)', 'mean', 'R1.1', 2 * (5 - 0.65), 'V_çıkış ≈ 2 · (V_p − V_D); V_D ≈ 0,65 V', { from: 0.04, tolerance: 0.03 }),
      extreme('Ara düğümün tepe değeri', 'max', 'D1.cathode', 2 * 5 - 0.65, '2 · V_p − V_D', { from: 0.04, tolerance: 0.04 }),
    ],
  },
  {
    id: 'diyot-ve-kapisi',
    title: 'Diyotlu VE Kapısı',
    category: CATEGORY,
    level: 2,
    topics: ['diyot lojiği', 've kapısı', 'and', 'lojik', 'yukarı çekme direnci'],
    summary: 'İki diyot ve bir yukarı çekme direnci: çıkış yalnızca iki giriş de 1 iken 1’dir.',
    explanation: [
      'Girişlerden biri 0 V’a çekildiğinde o girişin diyodu iletir ve çıkışı bir diyot gerilimine (≈ 0,55 V) indirir. Çıkışın 5 V’a çıkabilmesi için hiçbir diyodun iletmemesi, yani bütün girişlerin 1 olması gerekir.',
      'Lojik 0 çıkışı tam 0 V değil, bir diyot gerilimi kadardır. Bu kayma kapılar art arda bağlandıkça birikir; bu yüzden diyot lojiği tek başına büyük devreler kurmaya elverişli değildir ve transistörlü kapılar geliştirilmiştir.',
    ],
    tryIt: ['Anahtarlarla dört giriş birleşimini deneyin ve çıkışı multimetreyle ölçün.'],
    parts: { PS1: supply(5), SW1: toggle('3'), SW2: toggle('3'), D1: signalDiode(), D2: signalDiode(), R1: r(10_000) },
    nets: {
      VCC: ['PS1.pos', 'SW1.p1', 'SW2.p1', 'R1.1'],
      A: ['SW1.p2', 'D1.cathode'],
      B: ['SW2.p2', 'D2.cathode'],
      Y: ['R1.2', 'D1.anode', 'D2.anode'],
      GND: ['PS1.neg', 'SW1.p3', 'SW2.p3'],
    },
    ground: 'PS1.neg',
    logicSupply: 5,
    analysis: { type: 'interactive' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'R1.2', minus: 'PS1.neg' } },
    checks: (() => {
      const low = junctionVoltage(junctionLoopCurrent(5, 10_000, SIGNAL), SIGNAL);
      return [
        level('Çıkış Y', 'R1.2', 0, 'A = 0, B = 0 → Y = 0', when('A = 0, B = 0 iken', { SW1: { position: '3' }, SW2: { position: '3' } })),
        level('Çıkış Y', 'R1.2', 0, 'A = 1, B = 0 → Y = 0', when('A = 1, B = 0 iken', { SW1: { position: '1' }, SW2: { position: '3' } })),
        level('Çıkış Y', 'R1.2', 0, 'A = 0, B = 1 → Y = 0', when('A = 0, B = 1 iken', { SW1: { position: '3' }, SW2: { position: '1' } })),
        level('Çıkış Y', 'R1.2', 1, 'A = 1, B = 1 → Y = 1', when('A = 1, B = 1 iken', { SW1: { position: '1' }, SW2: { position: '1' } })),
        volt('Lojik 0 çıkış gerilimi', 'R1.2', low, 'V_Y = V_D(I); I = (5 V − V_D) / R1', { ...when('A = 0, B = 1 iken', { SW1: { position: '3' }, SW2: { position: '1' } }), tolerance: 0.03 }),
        volt('Lojik 1 çıkış gerilimi', 'R1.2', 5, 'hiçbir diyot iletmez: V_Y = 5 V', { ...when('A = 1, B = 1 iken', { SW1: { position: '1' }, SW2: { position: '1' } }), tolerance: 0.001 }),
      ];
    })(),
  },
  {
    id: 'diyot-veya-kapisi',
    title: 'Diyotlu VEYA Kapısı',
    category: CATEGORY,
    level: 2,
    topics: ['diyot lojiği', 'veya kapısı', 'or', 'lojik', 'aşağı çekme direnci'],
    summary: 'İki diyot ve bir aşağı çekme direnci: girişlerden biri 1 olunca çıkış 1 olur.',
    explanation: [
      'Girişlerden biri 5 V olduğunda o girişin diyodu iletir ve çıkışı 5 V’un bir diyot gerilimi altına (≈ 4,45 V) çeker. İki giriş de 0 iken diyotlar iletmez; aşağı çekme direnci çıkışı 0 V’ta tutar.',
      'Aynı bağlantı, iki ayrı kaynaktan birini yüke bağlamak için de kullanılır (diyotlu VEYA’lama): örneğin şebeke adaptörü varken devre ondan, yokken yedek pilden beslenir ve kaynaklar birbirine akım basamaz.',
    ],
    tryIt: ['Anahtarlarla dört giriş birleşimini deneyin.'],
    parts: { PS1: supply(5), SW1: toggle('3'), SW2: toggle('3'), D1: signalDiode(), D2: signalDiode(), R1: r(10_000) },
    nets: {
      VCC: ['PS1.pos', 'SW1.p1', 'SW2.p1'],
      A: ['SW1.p2', 'D1.anode'],
      B: ['SW2.p2', 'D2.anode'],
      Y: ['D1.cathode', 'D2.cathode', 'R1.1'],
      GND: ['PS1.neg', 'SW1.p3', 'SW2.p3', 'R1.2'],
    },
    ground: 'PS1.neg',
    logicSupply: 5,
    analysis: { type: 'interactive' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'R1.1', minus: 'PS1.neg' } },
    checks: (() => {
      const current = junctionLoopCurrent(5, 10_000, SIGNAL);
      return [
        level('Çıkış Y', 'R1.1', 0, 'A = 0, B = 0 → Y = 0', when('A = 0, B = 0 iken', { SW1: { position: '3' }, SW2: { position: '3' } })),
        level('Çıkış Y', 'R1.1', 1, 'A = 1, B = 0 → Y = 1', when('A = 1, B = 0 iken', { SW1: { position: '1' }, SW2: { position: '3' } })),
        level('Çıkış Y', 'R1.1', 1, 'A = 0, B = 1 → Y = 1', when('A = 0, B = 1 iken', { SW1: { position: '3' }, SW2: { position: '1' } })),
        level('Çıkış Y', 'R1.1', 1, 'A = 1, B = 1 → Y = 1', when('A = 1, B = 1 iken', { SW1: { position: '1' }, SW2: { position: '1' } })),
        volt('Lojik 1 çıkış gerilimi', 'R1.1', 5 - junctionVoltage(current, SIGNAL), 'V_Y = 5 V − V_D(I)', { ...when('A = 1, B = 0 iken', { SW1: { position: '1' }, SW2: { position: '3' } }), tolerance: 0.01 }),
      ];
    })(),
  },
  {
    id: 'ters-kutup-korumasi',
    title: 'Ters Kutup Koruması',
    category: CATEGORY,
    level: 2,
    topics: ['ters kutup', 'koruma', 'schottky', 'besleme girişi', '1n5819'],
    summary: 'Beslemeye seri Schottky diyot: pil ters takılırsa akım geçmez, yük zarar görmez.',
    explanation: [
      'Beslemenin ters bağlanması elektronik devrelere zarar verir. En basit önlem, artı hatta seri bir diyottur: doğru yönde bağlanınca iletir, ters bağlanınca tıkar ve yüke gerilim ulaşmaz.',
      'Diyodun bedeli, üzerinde düşen gerilimdir. Bu yüzden ileri gerilimi küçük olan Schottky diyot seçilir: 9 mA’de 1N5819 üzerinde yaklaşık 0,23 V düşer, yük 8,76 V görür. İki anahtar birlikte çevrilerek pilin uçları yer değiştirilir.',
    ],
    tryIt: ['Etkileşimli simülasyonda iki anahtarı da çevirin: pil ters bağlanmış olur, yük gerilimi sıfıra iner.', 'Diyot yerine 1N4007 koyun: doğru bağlantıda yük gerilimi yaklaşık 0,4 V daha düşük olur.'],
    parts: { BT1: battery9(), SW1: toggle('1'), SW2: toggle('1'), D1: schottky(), R1: r(1000) },
    nets: {
      PIL_ARTI: ['BT1.pos', 'SW1.p1', 'SW2.p3'],
      PIL_EKSI: ['BT1.neg', 'SW1.p3', 'SW2.p1'],
      HAT_A: ['SW1.p2', 'D1.anode'],
      YUK: ['D1.cathode', 'R1.1'],
      HAT_B: ['SW2.p2', 'R1.2'],
    },
    ground: 'R1.2',
    analysis: { type: 'interactive' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'R1.1', minus: 'R1.2' } },
    checks: (() => {
      const current = junctionLoopCurrent(9, 1000 + RI, SCHOTTKY);
      const normal = when('pil doğru bağlıyken', { SW1: { position: '1' }, SW2: { position: '1' } });
      const reversed = when('pil ters bağlıyken', { SW1: { position: '3' }, SW2: { position: '3' } });
      return [
        volt('Yük gerilimi', 'R1.1', current * 1000, 'V_yük = 9 V − V_D − I · R_iç ≈ 8,76 V', { ...normal, tolerance: 0.005 }),
        volt('Diyot üzerindeki düşüm', 'D1.anode', junctionVoltage(current, SCHOTTKY), 'V_D = 1,05 · V_T · ln(I / 1,98 µA) ≈ 0,23 V', { ...normal, minus: 'D1.cathode', tolerance: 0.02 }),
        volt('Yük gerilimi', 'R1.1', 0, 'diyot tıkamada: yalnızca kaçak akım (≈ 2 µA · 1 kΩ = 2 mV)', { ...reversed, tolerance: 0.005, absolute: true }),
        volt('Diyot üzerindeki ters gerilim', 'D1.cathode', 9, 'pil geriliminin tamamı diyotta kalır', { ...reversed, minus: 'D1.anode', tolerance: 0.01 }),
      ];
    })(),
  },
];
