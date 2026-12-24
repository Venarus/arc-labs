/** 555 zamanlayıcı: kararsız, tek kararlı ve iki kararlı çalışma, darbe genişlik modülasyonu, ton üretimi. */
import type { CircuitRecipe } from '../builder/types';
import { amp, duty, extreme, frequency, junctionLoopCurrent, LED_JUNCTION, reports, timeTo, volt, when } from './helpers';
import { battery9, button, c, cFilm, cPolar, generator, led, ne555, other, pot, r, R_BATTERY_9V, signalDiode } from './parts';

const RI = R_BATTERY_9V;
const CATEGORY = 'zamanlayici';

/** NE555 of the library: output 1,4 V (and 3 Ω) below the supply when high, 0,1 V (and 10 Ω) when low, 10 Ω in the discharge path. */
const TIMER = { highDrop: 1.4, low: 0.1, outputResistance: 10, highResistance: 3, dischargeResistance: 10 };

export const ZAMANLAYICI: CircuitRecipe[] = [
  {
    id: 'ne555-kararsiz-flasor',
    title: '555 ile Kararsız Multivibratör (Flaşör)',
    category: CATEGORY,
    level: 2,
    topics: ['555', 'ne555', 'astable', 'osilatör', 'kare dalga', 'flaşör'],
    summary: 'NE555 kararsız çalışmada kare dalga üretir; LED yaklaşık 1,4 Hz ile yanıp söner.',
    explanation: [
      'Kararsız (astable) bağlantıda C1 kondansatörü R1 + R2 üzerinden dolar, R2 üzerinden boşalır. Gerilimi beslemenin 1/3’ü ile 2/3’ü arasında gidip gelir ve çıkış her seferinde konum değiştirir.',
      'Frekans f ≈ 1,44 / ((R1 + 2·R2) · C1) ile bulunur: 1,44 / ((10 kΩ + 2 · 47 kΩ) · 10 µF) ≈ 1,38 Hz. Çıkışın yüksek kalma oranı (R1 + R2) / (R1 + 2·R2) ≈ %55’tir.',
    ],
    tryIt: ['C1’i 1 µF yapın: frekans on katına çıkar.', 'Osiloskopta çıkışı (3 numaralı bacak) ve kondansatör gerilimini birlikte izleyin.'],
    parts: { BT1: battery9(), U1: ne555(), R1: r(10_000), R2: r(47_000), R3: r(470), C1: cPolar(10e-6, 0), C2: c(10e-9), D1: led('red') },
    nets: {
      VCC: ['BT1.pos', 'U1.p8', 'U1.p4', 'R1.1'],
      DESARJ: ['R1.2', 'R2.1', 'U1.p7'],
      ESIK: ['R2.2', 'U1.p6', 'U1.p2', 'C1.pos'],
      KONTROL: ['U1.p5', 'C2.1'],
      CIKIS: ['U1.p3', 'R3.1'],
      LED: ['R3.2', 'D1.anode'],
      GND: ['BT1.neg', 'U1.p1', 'C1.neg', 'C2.2', 'D1.cathode'],
    },
    ground: 'BT1.neg',
    rails: { plus: 'VCC', minus: 'GND' },
    analysis: { type: 'transient', stopTime: 4, timeStep: 0.002, start: 'zero-state' },
    instruments: { oscilloscope: ['U1.p3', 'C1.pos'] },
    checks: [
      frequency('Çıkış frekansı', 'U1.p3', 1.44 / ((10_000 + 2 * 47_000) * 10e-6), 'f ≈ 1,44 / ((R1 + 2·R2) · C1)', { tolerance: 0.03 }),
      duty('Yüksek kalma oranı', 'U1.p3', (10_000 + 47_000) / (10_000 + 2 * 47_000), 'D = (R1 + R2) / (R1 + 2·R2)', { tolerance: 0.03 }),
      extreme('Kondansatör geriliminin en yüksek değeri', 'max', 'C1.pos', 6, 'üst eşik: 2/3 · V_CC', { from: 1, tolerance: 0.01 }),
      extreme('Kondansatör geriliminin en düşük değeri', 'min', 'C1.pos', 3, 'alt eşik: 1/3 · V_CC', { from: 1, tolerance: 0.01 }),
    ],
  },
  {
    id: 'ne555-tek-kararli',
    title: '555 ile Tek Kararlı Zamanlayıcı',
    category: CATEGORY,
    level: 2,
    topics: ['555', 'tek kararlı', 'monostable', 'zamanlayıcı', 'merdiven otomatiği', 'gecikme'],
    summary: 'Tetiklenen 555, çıkışını t = 1,1 · R · C ≈ 1,1 s boyunca yüksek tutar ve kendiliğinden söner.',
    explanation: [
      'Tek kararlı (monostable) bağlantıda devrenin tek bir kararlı durumu vardır: çıkış alçak. Tetik girişi beslemenin 1/3’ünün altına çekildiğinde çıkış yükselir ve C1, R1 üzerinden dolmaya başlar. Kondansatör gerilimi beslemenin 2/3’üne ulaştığında çıkış düşer, kondansatör boşaltılır.',
      'Darbe süresi yalnızca R1 ve C1’e bağlıdır: t = R1 · C1 · ln 3 ≈ 1,1 · R1 · C1. Eşikler beslemenin oranları olduğundan pil gerilimi değişse de süre değişmez. Merdiven otomatiği bu devrenin uzun süreli bir uygulamasıdır.',
      'C3 ve R2, besleme verildiği anda tetik girişini kısa süre alçakta tutar; devre açılışta bir kez kendiliğinden tetiklenir. Sonraki tetiklemeler butonla yapılır.',
    ],
    tryIt: ['Etkileşimli simülasyonda butona basın: LED yaklaşık 1,1 s yanar.', 'C1’i 100 µF yapın: süre 11 s olur.'],
    parts: { BT1: battery9(), U1: ne555(), R1: r(100_000), C1: cPolar(10e-6, 0), R2: r(10_000), C3: c(100e-9), SW1: button(), C2: c(10e-9), R3: r(470), D1: led('red') },
    nets: {
      VCC: ['BT1.pos', 'U1.p8', 'U1.p4', 'R1.1', 'R2.1'],
      ZAMAN: ['R1.2', 'U1.p6', 'U1.p7', 'C1.pos'],
      TETIK: ['R2.2', 'U1.p2', 'C3.1', 'SW1.p1'],
      KONTROL: ['U1.p5', 'C2.1'],
      CIKIS: ['U1.p3', 'R3.1'],
      LED: ['R3.2', 'D1.anode'],
      GND: ['BT1.neg', 'U1.p1', 'C1.neg', 'C3.2', 'SW1.p3', 'C2.2', 'D1.cathode'],
    },
    ground: 'BT1.neg',
    rails: { plus: 'VCC', minus: 'GND' },
    analysis: { type: 'transient', stopTime: 2, timeStep: 0.001, start: 'zero-state' },
    instruments: { oscilloscope: ['U1.p3', 'C1.pos'] },
    checks: [
      timeTo('Çıkış darbesinin süresi', 'U1.p3', 4, 100_000 * 10e-6 * Math.log(3), 't = R1 · C1 · ln 3 ≈ 1,1 · R1 · C1', { from: 0.01, tolerance: 0.01 }),
      amp('LED akımı, darbe sırasında (t = 0,5 s)', 'R3.1', junctionLoopCurrent(9 - TIMER.highDrop, 470 + TIMER.highResistance + RI, LED_JUNCTION.red), 'I = (V_CC − 1,4 V − V_LED) / (R3 + 3 Ω)', { at: 0.5, tolerance: 0.02 }),
      extreme('Kondansatör geriliminin en yüksek değeri', 'max', 'C1.pos', 6, 'üst eşik: 2/3 · V_CC', { tolerance: 0.01 }),
      amp('LED akımı, darbeden sonra (t = 1,8 s)', 'R3.1', 0, 'çıkış alçak (0,1 V): LED sönük', { at: 1.8, tolerance: 0.00001, absolute: true }),
    ],
  },
  {
    id: 'ne555-iki-kararli',
    title: '555 ile İki Kararlı Devre (Kur–Sıfırla)',
    category: CATEGORY,
    level: 2,
    topics: ['555', 'iki kararlı', 'bistable', 'flip-flop', 'kur sıfırla', 'bellek'],
    summary: 'Bir buton çıkışı yükseltir, öteki düşürür; butonlar bırakılınca çıkış son durumunda kalır.',
    explanation: [
      '555’in içinde bir kur–sıfırla (SR) tutucu vardır. Zamanlama kondansatörü kullanılmazsa bu tutucuya doğrudan erişilir: tetik girişi (2) alçağa çekilince çıkış yükselir, sıfırlama girişi (4) alçağa çekilince düşer.',
      'İki giriş de dirençlerle beslemeye çekilidir; butonlar bırakıldığında tutucu durumunu korur. Böylece devre bir bitlik bellek gibi davranır: “aç” butonuna bir kez basmak yeter, LED “kapat” butonuna basılana kadar yanık kalır. Eşik girişi (6) kullanılmadığı için toprağa bağlanmıştır.',
    ],
    tryIt: ['Etkileşimli simülasyonda SW1’e basıp bırakın: LED yanık kalır. SW2’ye basın: söner.'],
    parts: { BT1: battery9(), U1: ne555(), R1: r(10_000), R2: r(10_000), SW1: button(), SW2: button(), C2: c(10e-9), R3: r(470), D1: led('green') },
    nets: {
      VCC: ['BT1.pos', 'U1.p8', 'R1.1', 'R2.1'],
      KUR: ['R1.2', 'U1.p2', 'SW1.p1'],
      SIFIRLA: ['R2.2', 'U1.p4', 'SW2.p1'],
      KONTROL: ['U1.p5', 'C2.1'],
      CIKIS: ['U1.p3', 'R3.1'],
      LED: ['R3.2', 'D1.anode'],
      GND: ['BT1.neg', 'U1.p1', 'U1.p6', 'SW1.p3', 'SW2.p3', 'C2.2', 'D1.cathode'],
    },
    ground: 'BT1.neg',
    rails: { plus: 'VCC', minus: 'GND' },
    analysis: { type: 'interactive' },
    checks: (() => {
      const set = when('kur butonuna (SW1) basılıyken', { SW1: { pressed: true } });
      const reset = when('sıfırla butonuna (SW2) basılıyken', { SW2: { pressed: true } });
      const current = junctionLoopCurrent(9 - TIMER.highDrop, 470 + TIMER.highResistance + RI, LED_JUNCTION.green);
      return [
        reports('LED', 'D1', 'lit', true, 'tetik alçak → çıkış yüksek', set),
        amp('LED akımı', 'D1.anode', current, 'I = (V_CC − 1,4 V − V_LED) / (R3 + 3 Ω)', { ...set, tolerance: 0.03 }),
        reports('LED', 'D1', 'lit', false, 'sıfırlama alçak → çıkış alçak', reset),
        volt('Çıkış gerilimi', 'U1.p3', TIMER.low, 'alçak düzey ≈ 0,1 V', { ...reset, tolerance: 0.02, absolute: true }),
      ];
    })(),
  },
  {
    id: 'ne555-iki-ledli-flasor',
    title: '555 ile Sırayla Yanan İki LED',
    category: CATEGORY,
    level: 2,
    topics: ['555', 'flaşör', 'akım verme', 'akım yutma', 'çıkış katı', 'çakar lamba'],
    summary: 'Çıkış yüksekken bir LED’e akım verir, alçakken ötekinin akımını yutar: iki LED sırayla yanar.',
    explanation: [
      '555’in çıkış katı iki yönde de akım taşıyabilir. Çıkış ile toprak arasına bağlı LED, çıkış yüksekken yanar (çıkış akım verir). Besleme ile çıkış arasına bağlı LED ise çıkış alçakken yanar (çıkış akım yutar). Böylece tek çıkışla iki LED sırayla sürülür.',
      'Yüksek düzey beslemenin yaklaşık 1,4 V altındadır, alçak düzey ise 0,1 V dolayındadır. Bu yüzden akım yutarak sürülen LED biraz daha parlak yanar: aynı dirençle üzerine daha yüksek gerilim düşer.',
      'Frekans f ≈ 1,44 / ((R1 + 2·R2) · C1) ≈ 1 Hz’dir. R2, R1’den çok büyük seçildiği için iki yarı periyot neredeyse eşittir.',
    ],
    tryIt: ['R2’yi 33 kΩ yapın: LED’ler iki kat hızlı yer değiştirir.'],
    parts: { BT1: battery9(), U1: ne555(), R1: r(4700), R2: r(68_000), C1: cPolar(10e-6, 0), C2: c(10e-9), R3: r(470), D1: led('red'), R4: r(470), D2: led('green') },
    nets: {
      VCC: ['BT1.pos', 'U1.p8', 'U1.p4', 'R1.1', 'R4.1'],
      DESARJ: ['R1.2', 'R2.1', 'U1.p7'],
      ESIK: ['R2.2', 'U1.p6', 'U1.p2', 'C1.pos'],
      KONTROL: ['U1.p5', 'C2.1'],
      CIKIS: ['U1.p3', 'R3.1', 'D2.cathode'],
      LED1: ['R3.2', 'D1.anode'],
      LED2: ['R4.2', 'D2.anode'],
      GND: ['BT1.neg', 'U1.p1', 'C1.neg', 'C2.2', 'D1.cathode'],
    },
    ground: 'BT1.neg',
    rails: { plus: 'VCC', minus: 'GND' },
    analysis: { type: 'transient', stopTime: 5, timeStep: 0.002, start: 'zero-state' },
    instruments: { oscilloscope: ['U1.p3', 'C1.pos'] },
    checks: (() => {
      const high = Math.LN2 * (4700 + 68_000) * 10e-6;
      const low = Math.LN2 * (68_000 + TIMER.dischargeResistance) * 10e-6;
      return [
        frequency('Yanıp sönme frekansı', 'U1.p3', 1 / (high + low), 'f = 1 / (ln 2 · (R1 + 2·R2) · C1) ≈ 1,44 / ((R1 + 2·R2) · C1)', { from: 1, tolerance: 0.02 }),
        duty('Çıkışın yüksek kalma oranı', 'U1.p3', high / (high + low), 'D = (R1 + R2) / (R1 + 2·R2)', { from: 1, tolerance: 0.02 }),
        extreme('Kırmızı LED akımı (R3 üzerindeki gerilimin tepe değeri)', 'max', 'R3.1', junctionLoopCurrent(9 - TIMER.highDrop, 470 + TIMER.highResistance + RI, LED_JUNCTION.red) * 470, 'çıkış yüksek: I = (V_CC − 1,4 V − V_LED) / (R3 + 3 Ω); V = I · R3', { minus: 'R3.2', from: 1, tolerance: 0.03 }),
        extreme('Yeşil LED akımı (R4 üzerindeki gerilimin tepe değeri)', 'max', 'R4.1', junctionLoopCurrent(9 - TIMER.low, 470 + TIMER.outputResistance + RI, LED_JUNCTION.green) * 470, 'çıkış alçak: I = (V_CC − 0,1 V − V_LED) / (R4 + 10 Ω); V = I · R4', { minus: 'R4.2', from: 1, tolerance: 0.03 }),
      ];
    })(),
  },
  {
    id: 'ne555-tek-direncli-kararsiz',
    title: '555: Tek Dirençli Kararsız Devre',
    category: CATEGORY,
    level: 3,
    topics: ['555', 'kararsız', 'kare dalga', 'görev oranı', 'schmitt tetikleyici'],
    summary: 'Kondansatör tek dirençle çıkıştan dolup boşalır: en az elemanla kare dalga, ama görev oranı %50 değil %60.',
    explanation: [
      'Zamanlama direnci beslemeye değil çıkışa bağlanır; boşaltma bacağı (7) kullanılmaz. Çıkış yüksekken kondansatör çıkıştan dolar, üst eşiğe (2/3 · V_CC) ulaşınca çıkış düşer ve kondansatör aynı dirençten çıkışa doğru boşalır. 555 burada eşikleri 1/3 ve 2/3 olan bir Schmitt tetikleyici gibi çalışır.',
      'Çıkış iki besleme ucuna tam ulaşsaydı iki süre eşit olurdu. Çift kutuplu NE555’te yüksek düzey beslemenin 1,4 V altındadır; kondansatör daha düşük bir gerilime doğru dolduğu için dolma daha uzun sürer: t₁ = R·C · ln((V_y − V_CC/3) / (V_y − 2·V_CC/3)) ≈ 1,06 · R·C, t₂ = R·C · ln((2·V_CC/3 − 0,1) / (V_CC/3 − 0,1)) ≈ 0,71 · R·C.',
      'Çıkışı beslemeye kadar yükselebilen CMOS 555’lerde (örneğin TLC555) aynı devre tam %50 görev oranı verir.',
    ],
    tryIt: ['R1’i 47 kΩ yapın: frekans yaklaşık iki katına çıkar, görev oranı değişmez.'],
    parts: { BT1: battery9(), U1: ne555(), R1: r(100_000), C1: cFilm(100e-9), C2: c(10e-9) },
    nets: {
      VCC: ['BT1.pos', 'U1.p8', 'U1.p4'],
      CIKIS: ['U1.p3', 'R1.1'],
      ZAMAN: ['R1.2', 'U1.p2', 'U1.p6', 'C1.1'],
      KONTROL: ['U1.p5', 'C2.1'],
      GND: ['BT1.neg', 'U1.p1', 'C1.2', 'C2.2'],
    },
    ground: 'BT1.neg',
    analysis: { type: 'transient', stopTime: 0.2, timeStep: 0.00005, start: 'zero-state' },
    instruments: { oscilloscope: ['U1.p3', 'C1.1'] },
    checks: (() => {
      const rc = 100_000 * 100e-9;
      const top = 9 - TIMER.highDrop;
      const charge = rc * Math.log((top - 3) / (top - 6));
      const discharge = rc * Math.log((6 - TIMER.low) / (3 - TIMER.low));
      return [
        frequency('Salınım frekansı', 'U1.p3', 1 / (charge + discharge), 'T = t₁ + t₂ ≈ 1,77 · R1 · C1', { from: 0.05, tolerance: 0.02 }),
        duty('Çıkışın yüksek kalma oranı', 'U1.p3', charge / (charge + discharge), 'D = t₁ / (t₁ + t₂) ≈ 0,60', { from: 0.05, tolerance: 0.02 }),
        extreme('Çıkışın yüksek düzeyi', 'max', 'U1.p3', top, 'V_CC − 1,4 V', { from: 0.05, tolerance: 0.01 }),
      ];
    })(),
  },
  {
    id: 'ne555-pwm-parlaklik',
    title: '555 ile Darbe Genişlik Modülasyonu (PWM)',
    category: CATEGORY,
    level: 3,
    topics: ['555', 'pwm', 'darbe genişlik modülasyonu', 'görev oranı', 'parlaklık ayarı', 'kısıcı'],
    summary: 'Potansiyometre görev oranını %3 ile %97 arasında değiştirir, frekans sabit kalır: LED parlaklığı ayarlanır.',
    explanation: [
      'LED’i kısmak için akımını azaltmak yerine çok hızlı açıp kapamak daha verimlidir: göz, yanık kalma oranına (görev oranı) bağlı ortalama parlaklığı görür. Buna darbe genişlik modülasyonu (PWM) denir; motor hız denetiminde de aynı yöntem kullanılır.',
      'İki diyot, kondansatörün dolma ve boşalma yollarını ayırır. Dolma akımı potansiyometrenin bir yanından (R1 + R_a), boşalma akımı öteki yanından (R_b) geçer. Mil çevrildiğinde biri artarken öteki azalır; toplamları, dolayısıyla periyot değişmez.',
      'Görev oranı D = (R1 + R_a) / (R1 + R_pot + 10 Ω) olur. Diyot gerilimleri iki yolu aynı ölçüde etkilediğinden orana yansımaz; yalnızca frekansı biraz düşürür: f = 1 / (ln((2·V_CC/3 − V_D) / (V_CC/3 − V_D)) · (R1 + R_pot) · C1) ≈ 127 Hz.',
    ],
    tryIt: ['Etkileşimli simülasyonda mili çevirin: LED parlaklığı değişir.', 'Osiloskopta çıkışı izleyin: darbelerin genişliği değişir, aralarındaki süre (periyot) aynı kalır.'],
    parts: { BT1: battery9(), U1: ne555(), R1: r(1000), RV1: pot(100_000, 0.5), D1: signalDiode(), D2: signalDiode(), C1: cFilm(100e-9), C2: c(10e-9), R2: r(470), D3: led('red') },
    nets: {
      VCC: ['BT1.pos', 'U1.p8', 'U1.p4', 'R1.1'],
      DESARJ: ['R1.2', 'U1.p7', 'D1.anode', 'D2.cathode'],
      DOLMA: ['D1.cathode', 'RV1.p1'],
      BOSALMA: ['D2.anode', 'RV1.p3'],
      ZAMAN: ['RV1.p2', 'U1.p2', 'U1.p6', 'C1.1'],
      KONTROL: ['U1.p5', 'C2.1'],
      CIKIS: ['U1.p3', 'R2.1'],
      LED: ['R2.2', 'D3.anode'],
      GND: ['BT1.neg', 'U1.p1', 'C1.2', 'C2.2', 'D3.cathode'],
    },
    ground: 'BT1.neg',
    rails: { plus: 'VCC', minus: 'GND' },
    analysis: { type: 'transient', stopTime: 0.1, timeStep: 0.00002, start: 'zero-state' },
    instruments: { oscilloscope: ['U1.p3', 'C1.1'] },
    checks: (() => {
      const ratio = (position: number): number => (1000 + position * 100_000) / (1000 + 100_000 + TIMER.dischargeResistance);
      const diode = 0.46;
      const period = Math.log((6 - diode) / (3 - diode)) * (1000 + 100_000 + TIMER.dischargeResistance) * 100e-9;
      return [
        duty('Görev oranı', 'U1.p3', ratio(0.5), 'D = (R1 + R_a) / (R1 + R_pot + 10 Ω)', { ...when('sürgü ortadayken', { RV1: { position: 0.5 } }), from: 0.02, tolerance: 0.02 }),
        frequency('Frekans', 'U1.p3', 1 / period, 'f = 1 / (ln((6 V − V_D) / (3 V − V_D)) · (R1 + R_pot) · C1); V_D ≈ 0,46 V', { ...when('sürgü ortadayken', { RV1: { position: 0.5 } }), from: 0.02, tolerance: 0.04 }),
        duty('Görev oranı', 'U1.p3', ratio(0.25), 'D = (R1 + 0,25 · R_pot) / (R1 + R_pot + 10 Ω)', { ...when('sürgü %25 konumundayken', { RV1: { position: 0.25 } }), from: 0.02, tolerance: 0.02 }),
        duty('Görev oranı', 'U1.p3', ratio(0.75), 'D = (R1 + 0,75 · R_pot) / (R1 + R_pot + 10 Ω)', { ...when('sürgü %75 konumundayken', { RV1: { position: 0.75 } }), from: 0.02, tolerance: 0.02 }),
        frequency('Frekans', 'U1.p3', 1 / period, 'görev oranı değişse de frekans aynı kalır', { ...when('sürgü %75 konumundayken', { RV1: { position: 0.75 } }), from: 0.02, tolerance: 0.04 }),
      ];
    })(),
  },
  {
    id: 'ne555-ton-ureteci',
    title: '555 ile Ton Üreteci (Kapı Zili)',
    category: CATEGORY,
    level: 2,
    topics: ['555', 'ton üreteci', 'buzzer', 'piezo', 'ses frekansı', 'zil'],
    summary: 'Butona basılınca 555 yaklaşık 990 Hz’lik kare dalga üretir ve pasif buzzer’dan ses çıkar.',
    explanation: [
      'Pasif (piezo) buzzer kendi başına ses üretmez; uçlarına ses frekansında değişen bir gerilim uygulanmalıdır. 555’in kararsız bağlantısı bu işareti üretir: f ≈ 1,44 / ((R1 + 2·R2) · C1) = 1,44 / (14,6 kΩ · 100 nF) ≈ 990 Hz.',
      'Sıfırlama girişi (4) alçakken 555 çalışmaz ve çıkışı alçakta kalır. Buton bu girişi beslemeye bağlar; bırakıldığında R3 onu toprağa çeker ve ses kesilir. Bir osilatörü böyle bir denetim girişiyle açıp kapamaya kapılama denir.',
    ],
    tryIt: ['Etkileşimli simülasyonda butona basılı tutun: buzzer öter.', 'R2’yi 3,3 kΩ yapın: ses yaklaşık bir oktav incelir.'],
    parts: { BT1: battery9(), U1: ne555(), R1: r(1000), R2: r(6800), C1: cFilm(100e-9), C2: c(10e-9), SW1: button(), R3: r(10_000), BZ1: other('buzzer-piezo-passive') },
    nets: {
      VCC: ['BT1.pos', 'U1.p8', 'R1.1', 'SW1.p1'],
      DESARJ: ['R1.2', 'R2.1', 'U1.p7'],
      ESIK: ['R2.2', 'U1.p6', 'U1.p2', 'C1.1'],
      KONTROL: ['U1.p5', 'C2.1'],
      SIFIRLA: ['SW1.p3', 'U1.p4', 'R3.1'],
      CIKIS: ['U1.p3', 'BZ1.1'],
      GND: ['BT1.neg', 'U1.p1', 'C1.2', 'C2.2', 'R3.2', 'BZ1.2'],
    },
    ground: 'BT1.neg',
    rails: { plus: 'VCC', minus: 'GND' },
    analysis: { type: 'transient', stopTime: 0.1, timeStep: 0.00001, start: 'zero-state' },
    instruments: { oscilloscope: ['U1.p3', 'C1.1'] },
    checks: (() => {
      const on = when('butona basılıyken', { SW1: { pressed: true } });
      const off = when('buton bırakılmışken', { SW1: { pressed: false } });
      const tone = 1 / (Math.LN2 * (1000 + 6800 + 6800 + TIMER.dischargeResistance) * 100e-9);
      return [
        frequency('Çıkış frekansı', 'U1.p3', tone, 'f = 1 / (ln 2 · (R1 + 2·R2) · C1)', { ...on, from: 0.01, tolerance: 0.02 }),
        reports('Buzzer’ın ölçtüğü ton', 'BZ1', 'toneFrequency', tone, 'çıkış frekansı', { ...on, tolerance: 0.03 }),
        reports('Buzzer', 'BZ1', 'sounding', true, 'ses frekansında kare dalga', on),
        reports('Buzzer', 'BZ1', 'sounding', false, 'sıfırlama alçak: osilatör durur', off),
        extreme('Çıkışın en yüksek değeri', 'max', 'U1.p3', TIMER.low, 'çıkış alçakta kalır (0,1 V)', { ...off, from: 0.01, tolerance: 0.05, absolute: true }),
      ];
    })(),
  },
  {
    id: 'ne555-gerilim-kontrollu-osilator',
    title: '555 ile Gerilim Kontrollü Osilatör',
    category: CATEGORY,
    level: 3,
    topics: ['555', 'gerilim kontrollü osilatör', 'vco', 'kontrol gerilimi', 'siren', 'frekans modülasyonu'],
    summary: 'Kontrol bacağındaki (5) gerilim eşikleri kaydırır: potansiyometre çevrildikçe sesin frekansı değişir.',
    explanation: [
      '555’in içindeki üç 5 kΩ’luk direnç eşikleri beslemenin 2/3’üne ve 1/3’üne ayarlar. Kontrol bacağı bu bölücünün üst düğümüdür; dışarıdan gerilim uygulanırsa üst eşik o gerilime, alt eşik yarısına eşit olur.',
      'Üst eşik yükseldikçe kondansatörün ona ulaşması uzar ve frekans düşer. Boşalma süresi ise değişmez: kondansatör her zaman üst eşikten yarısına iner, bu da R2 · C1 · ln 2 sürer. Dolma süresi t₁ = (R1 + R2) · C1 · ln((V_CC − V_k/2) / (V_CC − V_k)) olur.',
      'Potansiyometre iç bölücüyle paralel çalışır; kontrol gerilimi ikisinin birlikte belirlediği değerdir. Kontrol bacağına yavaş değişen bir işaret uygulanırsa siren sesi elde edilir.',
    ],
    tryIt: ['Etkileşimli simülasyonda mili çevirin: sesin perdesi değişir.', 'Osiloskopta kondansatör gerilimini izleyin: üçgenimsi dalganın tepe düzeyi kontrol gerilimini izler.'],
    parts: { BT1: battery9(), U1: ne555(), R1: r(4700), R2: r(47_000), C1: cFilm(100e-9), RV1: pot(10_000, 0.5), BZ1: other('buzzer-piezo-passive') },
    nets: {
      VCC: ['BT1.pos', 'U1.p8', 'U1.p4', 'R1.1', 'RV1.p3'],
      DESARJ: ['R1.2', 'R2.1', 'U1.p7'],
      ESIK: ['R2.2', 'U1.p6', 'U1.p2', 'C1.1'],
      KONTROL: ['U1.p5', 'RV1.p2'],
      CIKIS: ['U1.p3', 'BZ1.1'],
      GND: ['BT1.neg', 'U1.p1', 'C1.2', 'RV1.p1', 'BZ1.2'],
    },
    ground: 'BT1.neg',
    rails: { plus: 'VCC', minus: 'GND' },
    analysis: { type: 'transient', stopTime: 0.15, timeStep: 0.00002, start: 'zero-state' },
    instruments: { oscilloscope: ['U1.p3', 'C1.1'] },
    checks: (() => {
      /** Control voltage as a share of the supply: the wiper (position · V_CC behind R_pot · p · (1 − p)) against 2/3 · V_CC behind 3,33 kΩ. */
      const share = (position: number): number => {
        const wiper = 10_000 * position * (1 - position);
        return (2 / 3 / (10_000 / 3) + position / wiper) / (3 / 10_000 + 1 / wiper);
      };
      const tone = (position: number): number => {
        const k = share(position);
        const charge = (4700 + 47_000) * 100e-9 * Math.log((1 - k / 2) / (1 - k));
        const discharge = (47_000 + TIMER.dischargeResistance) * 100e-9 * Math.LN2;
        return 1 / (charge + discharge);
      };
      const at = (position: number, text: string) => when(text, { RV1: { position } });
      return [
        frequency('Frekans', 'U1.p3', tone(0.5), 'V_k = 0,571 · V_CC; f = 1 / (t₁ + t₂)', { ...at(0.5, 'sürgü ortadayken'), from: 0.03, tolerance: 0.02 }),
        extreme('Kondansatör geriliminin tepe değeri', 'max', 'C1.1', 9 * share(0.5), 'üst eşik = kontrol gerilimi', { ...at(0.5, 'sürgü ortadayken'), from: 0.03, tolerance: 0.02 }),
        frequency('Frekans', 'U1.p3', tone(0.3), 'kontrol gerilimi düşük: eşik yakın, frekans yüksek', { ...at(0.3, 'sürgü %30 konumundayken'), from: 0.03, tolerance: 0.02 }),
        frequency('Frekans', 'U1.p3', tone(0.8), 'kontrol gerilimi yüksek: eşik uzak, frekans düşük', { ...at(0.8, 'sürgü %80 konumundayken'), from: 0.03, tolerance: 0.02 }),
      ];
    })(),
  },
  {
    id: 'ne555-schmitt-tetikleyici',
    title: '555’in Schmitt Tetikleyici Olarak Kullanımı',
    category: CATEGORY,
    level: 3,
    topics: ['555', 'schmitt tetikleyici', 'histerezis', 'işaret biçimlendirme', 'kare dalga'],
    summary: 'Tetik ve eşik girişleri birleştirilirse 555, eşikleri 3 V ve 6 V olan evirici bir Schmitt tetikleyici olur.',
    explanation: [
      '555’in iki karşılaştırıcısı girişi beslemenin 1/3’ü ve 2/3’ü ile karşılaştırır. İki giriş birleştirilip tek bir işaret uygulandığında çıkış, giriş 2/3 · V_CC’yi aşınca düşer, 1/3 · V_CC’nin altına inince yükselir. Aradaki bölgede önceki durum korunur.',
      'Bu histerezis sayesinde yavaş değişen ya da gürültülü bir işaret temiz bir kare dalgaya dönüşür. Giriş 0 V ile 8 V arasında salınan üçgen dalgadır; çıkışın yüksek kalma oranı D = (V_alt + V_üst) / (2 · 8 V) ≈ 0,56 olur.',
    ],
    tryIt: ['Üretecin dalga biçimini sinüs yapın: çıkış yine kare dalgadır.', 'Üretecin genliğini 1 V yapın (3–5 V arası salınım): giriş eşiklere ulaşmaz, çıkış değişmez.'],
    parts: { BT1: battery9(), FG1: generator('triangle', 1, '10', 4, 4), U1: ne555(), C2: c(10e-9), R1: r(470), D1: led('red') },
    nets: {
      VCC: ['BT1.pos', 'U1.p8', 'U1.p4'],
      GIRIS: ['FG1.out', 'U1.p2', 'U1.p6'],
      KONTROL: ['U1.p5', 'C2.1'],
      CIKIS: ['U1.p3', 'R1.1'],
      LED: ['R1.2', 'D1.anode'],
      GND: ['BT1.neg', 'FG1.gnd', 'U1.p1', 'C2.2', 'D1.cathode'],
    },
    ground: 'BT1.neg',
    rails: { plus: 'VCC', minus: 'GND' },
    analysis: { type: 'transient', stopTime: 0.5, timeStep: 0.0002 },
    instruments: { oscilloscope: ['FG1.out', 'U1.p3'] },
    checks: (() => {
      // While the output is high the LED loads the battery: the upper threshold is 2/3 of the sagged supply.
      const current = junctionLoopCurrent(9 - TIMER.highDrop, 470 + TIMER.highResistance + RI, LED_JUNCTION.red);
      const upper = (2 / 3) * (9 - RI * (current + 0.0006));
      const lower = (1 / 3) * (9 - RI * 0.0006);
      return [
        duty('Çıkışın yüksek kalma oranı', 'U1.p3', (lower + upper) / 16, 'D = (V_CC/3 + 2·V_CC/3) / (2 · 8 V)', { tolerance: 0.01 }),
        frequency('Çıkışın frekansı', 'U1.p3', 10, 'giriş frekansı: 10 Hz', { tolerance: 0.005 }),
        extreme('Çıkışın yüksek düzeyi', 'max', 'U1.p3', 9 - RI * (current + 0.0056) - TIMER.highDrop - TIMER.highResistance * current, 'V_CC − 1,4 V − 3 Ω · I_LED', { tolerance: 0.01 }),
      ];
    })(),
  },
];
