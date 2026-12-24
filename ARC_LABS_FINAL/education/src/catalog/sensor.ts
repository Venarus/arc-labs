/** Sensör devreleri: ışık, sıcaklık, manyetik alan, hareket ve nem algılayıcıları. */
import type { CircuitRecipe, PartSpec } from '../builder/types';
import { amp, junctionLoopCurrent, LED_JUNCTION, par, reports, volt, when } from './helpers';
import { battery9, c, hall, ldr, led, lm35, lm358, lm393, nmos, npn, ntc, other, photodiode, pir, pot, ptc, r, R_BATTERY_9V, supply, tmp36 } from './parts';

const RI = R_BATTERY_9V;
const CATEGORY = 'sensor';

/** Resistance of the GL5528 photoresistor of the library: R = 15 kΩ · (10 lx / E)^0,7. */
const ldrResistance = (lux: number): number => 15_000 * (10 / lux) ** 0.7;
/** Resistance of the 10 kΩ NTC of the library (β = 3977 K): R = R₂₅ · e^(β · (1/T − 1/298,15 K)). */
const ntcResistance = (celsius: number): number => 10_000 * Math.exp(3977 * (1 / (celsius + 273.15) - 1 / 298.15));
/** Resistance of the PTC of the library: 100 Ω below 80 °C, rising by 16 % per kelvin above. */
const ptcResistance = (celsius: number): number => 100 * (celsius > 80 ? Math.exp(0.16 * (celsius - 80)) : 1);

const soilSensor = (moisture: number): PartSpec => other('sensor-soil-moisture-capacitive', { soilMoisture: moisture });
const irReceiver = (): PartSpec => other('sensor-ir-receiver-tsop38238');

/** A share of the supply the way a formula of the library shows it: three decimals, a comma. */
const share3 = (value: number): string => value.toFixed(3).replace('.', ',');
const light = (lux: number, text: string) => when(text, { R1: { illuminance: lux } });
const heat = (celsius: number, reference = 'RT1') => when(`${celsius} °C’de`, { [reference]: { temperature: celsius } });

export const SENSOR: CircuitRecipe[] = [
  {
    id: 'ldr-gerilim-bolucu',
    title: 'LDR ile Işık Ölçme',
    category: CATEGORY,
    level: 1,
    topics: ['ldr', 'fotodirenç', 'ışık sensörü', 'gerilim bölücü', 'gl5528'],
    summary: 'Fotodirencin direnci ışıkla azalır; sabit bir dirençle bölücü kurulunca ışık şiddeti gerilime dönüşür.',
    explanation: [
      'Fotodirenç (LDR), üzerine düşen ışık arttıkça direnci azalan bir yarı iletkendir. GL5528’in direnci karanlıkta megaohm düzeyinde, 10 lükste yaklaşık 15 kΩ, parlak oda ışığında birkaç kiloohmdur: R = 15 kΩ · (10 / E)^0,7.',
      'Direnç değişimini ölçmenin en kolay yolu gerilim bölücüdür. LDR üstte, 10 kΩ altta olduğunda ışık arttıkça çıkış gerilimi yükselir: V = V_pil · R2 / (R2 + R_LDR). Bu gerilim bir karşılaştırıcıya ya da mikrodenetleyicinin analog girişine verilebilir.',
      'Sabit direnç, ölçülmek istenen aydınlık aralığındaki LDR direncine yakın seçilirse çıkış en geniş aralıkta değişir.',
    ],
    tryIt: ['Etkileşimli simülasyonda LDR’nin aydınlık değerini değiştirin ve çıkış gerilimini izleyin.', 'LDR ile R2’nin yerini değiştirin: çıkış bu kez karanlıkta yükselir.'],
    parts: { BT1: battery9(), R1: ldr(100), R2: r(10_000) },
    nets: { ARTI: ['BT1.pos', 'R1.1'], CIKIS: ['R1.2', 'R2.1'], EKSI: ['BT1.neg', 'R2.2'] },
    ground: 'BT1.neg',
    analysis: { type: 'interactive' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'R2.1', minus: 'R2.2' } },
    checks: (() => {
      const output = (lux: number): number => (9 * 10_000) / (10_000 + ldrResistance(lux) + RI);
      return [
        reports('LDR direnci', 'R1', 'resistance', ldrResistance(100), 'R = 15 kΩ · (10 / 100)^0,7 ≈ 2,99 kΩ', { ...light(100, '100 lükste (oda ışığı)'), tolerance: 0.001 }),
        volt('Çıkış gerilimi', 'R2.1', output(100), 'V = 9 V · R2 / (R2 + R_LDR)', { ...light(100, '100 lükste (oda ışığı)'), tolerance: 0.002 }),
        volt('Çıkış gerilimi', 'R2.1', output(10), 'R_LDR = 15 kΩ', { ...light(10, '10 lükste (loş)'), tolerance: 0.002 }),
        volt('Çıkış gerilimi', 'R2.1', output(1000), 'R_LDR ≈ 597 Ω', { ...light(1000, '1000 lükste (parlak)'), tolerance: 0.002 }),
      ];
    })(),
  },
  {
    id: 'karanlikta-yanan-led',
    title: 'Karanlıkta Yanan LED (Gece Lambası)',
    category: CATEGORY,
    level: 2,
    topics: ['ldr', 'gece lambası', 'transistör', 'karanlık anahtarı', 'otomatik aydınlatma'],
    summary: 'Ortam kararınca LDR’nin direnci artar, transistörün beyz gerilimi yükselir ve LED yanar.',
    explanation: [
      'R2 ile LDR bir gerilim bölücü oluşturur ve transistörün beyzini besler. Aydınlıkta LDR’nin direnci küçüktür: beyz gerilimi 0,3 V dolayında kalır, transistör kesimdedir.',
      'Ortam karardıkça LDR’nin direnci büyür ve beyz gerilimi yükselir. Yaklaşık 0,6 V’u geçtiğinde transistör iletmeye başlar; iyice karanlıkta doyuma girer ve LED tam parlaklıkta yanar.',
      'Geçiş keskin değildir: alacakaranlıkta LED yarı parlaklıkta yanar. Belirli bir eşikte kesin açıp kapamak için karşılaştırıcı kullanılır (“Alacakaranlık Anahtarı” devresi).',
    ],
    tryIt: ['LDR’nin aydınlık değerini 300 lüksten 5 lükse doğru azaltın: LED giderek parlar.', 'R2’yi 100 kΩ yapın: LED daha karanlıkta yanmaya başlar.'],
    parts: { BT1: battery9(), R1: ldr(300), R2: r(47_000), Q1: npn(), R3: r(470), D1: led('red') },
    nets: {
      ARTI: ['BT1.pos', 'R2.1', 'R3.1'],
      BEYZ: ['R2.2', 'R1.1', 'Q1.b'],
      LED: ['R3.2', 'D1.anode'],
      KOLEKTOR: ['D1.cathode', 'Q1.c'],
      EKSI: ['BT1.neg', 'R1.2', 'Q1.e'],
    },
    ground: 'BT1.neg',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    analysis: { type: 'interactive' },
    checks: (() => {
      const bright = light(300, '300 lükste (aydınlık)');
      const dark = light(5, '5 lükste (karanlık)');
      return [
        volt('Beyz gerilimi', 'Q1.b', (9 * ldrResistance(300)) / (47_000 + ldrResistance(300)), 'V_B = 9 V · R_LDR / (R2 + R_LDR) ≈ 0,26 V < 0,6 V', { ...bright, tolerance: 0.01 }),
        reports('LED', 'D1', 'lit', false, 'transistör kesimde', bright),
        amp('Beyz akımı', 'Q1.b', ((9 * ldrResistance(5)) / (47_000 + ldrResistance(5)) - 0.72) / par(47_000, ldrResistance(5)), 'I_B = (V_Th − V_BE) / R_Th; V_Th = 3,07 V, R_Th = 16 kΩ', { ...dark, tolerance: 0.03 }),
        amp('LED akımı', 'D1.anode', (9 - 2 - 0.15) / 470, 'doyum: I ≈ (9 V − V_LED − V_CE(doyum)) / R3', { ...dark, tolerance: 0.04 }),
        reports('LED', 'D1', 'lit', true, 'transistör doyumda', dark),
      ];
    })(),
  },
  {
    id: 'alacakaranlik-anahtari',
    title: 'Alacakaranlık Anahtarı (LDR ve Karşılaştırıcı)',
    category: CATEGORY,
    level: 3,
    topics: ['ldr', 'karşılaştırıcı', 'eşik', 'alacakaranlık anahtarı', 'lm393', 'otomatik aydınlatma'],
    summary: 'Karşılaştırıcı, LDR bölücüsünün gerilimini ayarlanan eşikle karşılaştırır: aydınlık yaklaşık 60 lüksün altına inince LED birden yanar.',
    explanation: [
      'LDR alt koldadır: karardıkça bölücünün gerilimi yükselir. Potansiyometre eşik gerilimini belirler (%30 konumunda 2,7 V). Karşılaştırıcı iki gerilimi karşılaştırır ve LED’i ya tümüyle açar ya tümüyle kapatır; transistörlü devredeki yarı yanık bölge yoktur.',
      'Eşiğin karşılık geldiği aydınlık hesaplanabilir: bölücü 2,7 V verdiğinde R_LDR = R2 · 2,7 / 6,3 ≈ 4,3 kΩ, bu da E = 10 · (15 kΩ / R_LDR)^(1/0,7) ≈ 60 lüks eder. Potansiyometre çevrilerek eşik istenen aydınlığa ayarlanır.',
      'Sokak lambalarını ve bahçe aydınlatmalarını hava kararınca yakan fotosel anahtarlar bu ilkeyle çalışır; onlarda ayrıca gidip gelmeyi önleyen histerezis ve gecikme bulunur.',
    ],
    tryIt: ['Aydınlığı 80 lüksten 45 lükse indirin: LED eşikte birden yanar.', 'Mili çevirin: eşik başka bir aydınlık değerine kayar.'],
    parts: { BT1: battery9(), R1: ldr(300), R2: r(10_000), RV1: pot(10_000, 0.3), U1: lm393(), R3: r(1000), D1: led('yellow') },
    nets: {
      ARTI: ['BT1.pos', 'R2.1', 'RV1.p3', 'U1.p8', 'R3.1'],
      ISIK: ['R2.2', 'R1.1', 'U1.p2'],
      ESIK: ['RV1.p2', 'U1.p3'],
      LED: ['R3.2', 'D1.anode'],
      CIKIS: ['D1.cathode', 'U1.p1'],
      EKSI: ['BT1.neg', 'R1.2', 'RV1.p1', 'U1.p4', 'U1.p5', 'U1.p6'],
    },
    ground: 'BT1.neg',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    analysis: { type: 'interactive' },
    checks: (() => {
      const sensed = (lux: number): number => ldrResistance(lux) / (10_000 + ldrResistance(lux));
      return [
        reports('LED', 'D1', 'lit', false, 'V_ışık = 1,1 V < 2,7 V', light(300, '300 lükste')),
        reports('LED', 'D1', 'lit', false, `V_ışık / V_pil = ${share3(sensed(80))} < 0,3`, light(80, '80 lükste (eşiğin üstü)')),
        reports('LED', 'D1', 'lit', true, `V_ışık / V_pil = ${share3(sensed(45))} > 0,3`, light(45, '45 lükste (eşiğin altı)')),
        reports('LED', 'D1', 'lit', true, 'V_ışık = 6,4 V > 2,7 V', light(5, '5 lükste')),
        amp('LED akımı', 'D1.anode', junctionLoopCurrent(9, 1000 + 33 + RI, LED_JUNCTION.yellow), 'I = (9 V − V_LED) / (R3 + 33 Ω)', { ...light(5, '5 lükste'), tolerance: 0.03 }),
      ];
    })(),
  },
  {
    id: 'ntc-sicaklik-bolucu',
    title: 'NTC Termistör ile Sıcaklık Ölçme',
    category: CATEGORY,
    level: 2,
    topics: ['ntc', 'termistör', 'sıcaklık sensörü', 'gerilim bölücü', 'beta denklemi'],
    summary: 'NTC’nin direnci ısındıkça azalır: 25 °C’de 10 kΩ, 50 °C’de 3,6 kΩ. Bölücü bu değişimi gerilime çevirir.',
    explanation: [
      'NTC (negatif sıcaklık katsayılı) termistörün direnci sıcaklık arttıkça üstel olarak azalır: R(T) = R₂₅ · e^(β · (1/T − 1/T₂₅)). Burada sıcaklıklar kelvin cinsindendir, β bu termistör için 3977 K’dir.',
      'Termistör üstte, 10 kΩ altta olduğunda çıkış gerilimi sıcaklıkla yükselir. 25 °C’de iki direnç eşittir ve çıkış pil geriliminin yarısıdır.',
      'Değişim doğrusal değildir: 0 °C ile 25 °C arası gerilimi, 25 °C ile 50 °C arasından farklı miktarda değiştirir. Mikrodenetleyicili termometreler ölçülen gerilimden direnci, dirençten de β denklemiyle sıcaklığı hesaplar.',
    ],
    tryIt: ['Termistörün sıcaklığını 0 °C ile 80 °C arasında değiştirin ve çıkışı izleyin.'],
    parts: { BT1: battery9(), RT1: ntc(25), R1: r(10_000) },
    nets: { ARTI: ['BT1.pos', 'RT1.1'], CIKIS: ['RT1.2', 'R1.1'], EKSI: ['BT1.neg', 'R1.2'] },
    ground: 'BT1.neg',
    analysis: { type: 'interactive' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'R1.1', minus: 'R1.2' } },
    checks: (() => {
      const output = (celsius: number): number => (9 * 10_000) / (10_000 + ntcResistance(celsius) + RI);
      return [
        reports('Termistör direnci', 'RT1', 'resistance', 10_000, 'R₂₅ = 10 kΩ', { ...heat(25), tolerance: 0.001 }),
        volt('Çıkış gerilimi', 'R1.1', output(25), 'V = 9 V · R1 / (R1 + R_NTC) = V_pil / 2', { ...heat(25), tolerance: 0.002 }),
        reports('Termistör direnci', 'RT1', 'resistance', ntcResistance(50), 'R = 10 kΩ · e^(3977 · (1/323,15 − 1/298,15)) ≈ 3,56 kΩ', { ...heat(50), tolerance: 0.001 }),
        volt('Çıkış gerilimi', 'R1.1', output(50), 'V = 9 V · R1 / (R1 + 3,56 kΩ)', { ...heat(50), tolerance: 0.002 }),
        volt('Çıkış gerilimi', 'R1.1', output(0), 'R_NTC ≈ 33,9 kΩ', { ...heat(0), tolerance: 0.002 }),
      ];
    })(),
  },
  {
    id: 'ntc-sicaklik-alarmi',
    title: 'Sıcaklık Alarmı (NTC ve Karşılaştırıcı)',
    category: CATEGORY,
    level: 3,
    topics: ['ntc', 'sıcaklık alarmı', 'karşılaştırıcı', 'termostat', 'lm393'],
    summary: 'Sıcaklık yaklaşık 38,5 °C’yi geçince karşılaştırıcı LED’i yakar.',
    explanation: [
      'Termistör bölücüsünün gerilimi sıcaklıkla yükselir. İkinci bölücü (R2, R3) sabit bir referans üretir: 9 V · 10 / 15,6 ≈ 5,77 V. Karşılaştırıcı, sensör gerilimi referansı geçtiğinde çıkışını toprağa çeker ve LED yanar.',
      'Eşik sıcaklığı dirençlerden bulunur: iki bölücünün alt dirençleri eşit olduğundan gerilimler, termistör direnci R2’ye eşit olduğunda eşitlenir. R_NTC = 5,6 kΩ koşulu β denkleminden T = 1 / (1/298,15 + ln(0,56) / 3977) ≈ 311,7 K, yani 38,5 °C verir.',
      'İki bölücü aynı pilden beslendiği için pil gerilimi düşse de eşik kaymaz: karşılaştırma oranlar arasındadır. Termostatlar ve aşırı ısınma korumaları bu yapıyı kullanır.',
    ],
    tryIt: ['Termistörün sıcaklığını 35 °C’den 42 °C’ye çıkarın: LED 38,5 °C dolayında yanar.', 'R2’yi 3,3 kΩ yapın: eşik yaklaşık 52 °C’ye çıkar.'],
    parts: { BT1: battery9(), RT1: ntc(25), R1: r(10_000), R2: r(5600), R3: r(10_000), U1: lm393(), R4: r(1000), D1: led('red') },
    nets: {
      ARTI: ['BT1.pos', 'RT1.1', 'R2.1', 'U1.p8', 'R4.1'],
      SICAKLIK: ['RT1.2', 'R1.1', 'U1.p2'],
      REFERANS: ['R2.2', 'R3.1', 'U1.p3'],
      LED: ['R4.2', 'D1.anode'],
      CIKIS: ['D1.cathode', 'U1.p1'],
      EKSI: ['BT1.neg', 'R1.2', 'R3.2', 'U1.p4', 'U1.p5', 'U1.p6'],
    },
    ground: 'BT1.neg',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    analysis: { type: 'interactive' },
    checks: (() => {
      const share = (celsius: number): string => share3(10_000 / (10_000 + ntcResistance(celsius)));
      return [
        reports('LED', 'D1', 'lit', false, `sensör / pil = ${share(25)} < 0,641`, heat(25)),
        reports('LED', 'D1', 'lit', false, `sensör / pil = ${share(35)} < 0,641`, heat(35)),
        volt('Referans gerilimi', 'U1.p3', (9 * 10) / 15.6, 'V_ref = 9 V · R3 / (R2 + R3)', { ...heat(35), tolerance: 0.01 }),
        reports('LED', 'D1', 'lit', true, `sensör / pil = ${share(42)} > 0,641`, heat(42)),
        reports('LED', 'D1', 'lit', true, `sensör / pil = ${share(60)} > 0,641`, heat(60)),
      ];
    })(),
  },
  {
    id: 'tmp36-sicaklik-olcumu',
    title: 'TMP36 ile Sıcaklık Ölçme',
    category: CATEGORY,
    level: 1,
    topics: ['tmp36', 'sıcaklık sensörü', 'doğrusal sensör', 'analog çıkış', 'termometre'],
    summary: 'TMP36 her santigrat derece için 10 mV verir ve 0 °C’de 0,5 V’tan başlar: 25 °C’de çıkış 0,75 V’tur.',
    explanation: [
      'Termistörden farklı olarak tümleşik sıcaklık sensörlerinin çıkışı sıcaklıkla doğrusaldır; hesap gerektirmez. TMP36’nın çıkış gerilimi V = 0,5 V + 10 mV/°C · T’dir. 0,5 V’luk kaydırma, tek beslemeyle sıfırın altındaki sıcaklıkların da ölçülmesini sağlar: −10 °C’de çıkış 0,4 V’tur.',
      'Sıcaklık, ölçülen gerilimden doğrudan bulunur: T = (V − 0,5 V) / 10 mV. Sensör 2,7 V ile 5,5 V arasında beslenir ve çok az akım çeker (50 µA); bu yüzden pilli cihazlara uygundur.',
    ],
    tryIt: ['Sensörün sıcaklığını değiştirin ve multimetredeki gerilimi sıcaklığa çevirin.'],
    parts: { PS1: supply(5), U1: tmp36(25), R1: r(100_000) },
    nets: { VCC: ['PS1.pos', 'U1.vs'], CIKIS: ['U1.vout', 'R1.1'], GND: ['PS1.neg', 'U1.gnd', 'R1.2'] },
    ground: 'PS1.neg',
    analysis: { type: 'interactive' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'U1.vout', minus: 'PS1.neg' } },
    checks: (() => {
      const output = (celsius: number): number => ((0.5 + 0.01 * celsius) * 100_000) / 100_001;
      return [
        volt('Çıkış gerilimi', 'U1.vout', output(25), 'V = 0,5 V + 10 mV/°C · 25 °C = 0,75 V', { ...heat(25, 'U1'), tolerance: 0.001 }),
        volt('Çıkış gerilimi', 'U1.vout', output(40), 'V = 0,5 V + 0,40 V', { ...heat(40, 'U1'), tolerance: 0.001 }),
        volt('Çıkış gerilimi', 'U1.vout', output(-10), 'V = 0,5 V − 0,10 V', { ...heat(-10, 'U1'), tolerance: 0.001 }),
        reports('Gösterilen sıcaklık', 'U1', 'indicatedTemperatureC', 40, 'T = (V − 0,5 V) / 10 mV', { ...heat(40, 'U1'), tolerance: 0.001 }),
      ];
    })(),
  },
  {
    id: 'lm35-yukseltecli-termometre',
    title: 'LM35 ve Yükselteçli Termometre',
    category: CATEGORY,
    level: 3,
    topics: ['lm35', 'sıcaklık sensörü', 'işaret koşullama', 'evirmeyen yükselteç', 'ölçek'],
    summary: 'LM35’in 10 mV/°C’lik çıkışı 4,9 kat yükseltilir: 0–100 °C aralığı 0–4,9 V’a yayılır.',
    explanation: [
      'LM35’in çıkışı doğrudan santigrat derecedir: V = 10 mV/°C · T (25 °C’de 0,25 V). İşaret küçük olduğu için, analog–sayısal dönüştürücünün 0–5 V’luk aralığını iyi kullanmak üzere önce yükseltilir.',
      'Evirmeyen yükselteç kazancı 1 + R2 / R1 = 4,9’dur. Sensörün çıkışı yükseltecin girişine doğrudan bağlanır; yükselteç akım çekmediği için sensör yüklenmez. Çıkış 49 mV/°C olur.',
      'Sensör işaretini ölçme aralığına uyduran bu ara kata işaret koşullama denir. LM358’in tek beslemede girişinin ve çıkışının toprağa kadar inebilmesi, 0 °C dolayındaki küçük gerilimlerin de doğru yükseltilmesini sağlar.',
    ],
    tryIt: ['Sıcaklığı 80 °C yapın: çıkış 3,92 V olur.', 'R2’yi 91 kΩ yapın: ölçek 101 mV/°C’ye çıkar; yükseltecin 7,5 V’luk sınırı ölçme aralığını daraltır.'],
    parts: { BT1: battery9(), U1: lm35(25), U2: lm358(), R1: r(10_000), R2: r(39_000) },
    nets: {
      ARTI: ['BT1.pos', 'U1.vs', 'U2.p8'],
      SENSOR: ['U1.vout', 'U2.p3'],
      GERIBESLEME: ['U2.p2', 'R1.1', 'R2.1'],
      CIKIS: ['U2.p1', 'R2.2'],
      BOS: ['U2.p6', 'U2.p7'],
      EKSI: ['BT1.neg', 'U1.gnd', 'R1.2', 'U2.p4', 'U2.p5'],
    },
    ground: 'BT1.neg',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    analysis: { type: 'interactive' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'U2.p1', minus: 'BT1.neg' } },
    checks: [
      volt('Sensör çıkışı', 'U1.vout', 0.25, 'V = 10 mV/°C · 25 °C', { ...heat(25, 'U1'), tolerance: 0.001 }),
      volt('Yükselteç çıkışı', 'U2.p1', 4.9 * 0.25, 'V = (1 + R2 / R1) · V_sensör = 4,9 · 0,25 V', { ...heat(25, 'U1'), tolerance: 0.002 }),
      volt('Yükselteç çıkışı', 'U2.p1', 4.9 * 0.5, 'V = 4,9 · 0,50 V', { ...heat(50, 'U1'), tolerance: 0.002 }),
      volt('Yükselteç çıkışı', 'U2.p1', 4.9 * 0.8, 'V = 4,9 · 0,80 V', { ...heat(80, 'U1'), tolerance: 0.002 }),
    ],
  },
  {
    id: 'ptc-asiri-sicaklik-korumasi',
    title: 'PTC Termistör ile Aşırı Sıcaklık Koruması',
    category: CATEGORY,
    level: 2,
    topics: ['ptc', 'termistör', 'aşırı sıcaklık', 'koruma', 'akım sınırlama'],
    summary: 'PTC’nin direnci 80 °C’nin üstünde hızla artar: yüke seri bağlandığında ısınınca akımı kendiliğinden kısar.',
    explanation: [
      'PTC (pozitif sıcaklık katsayılı) termistör, geçiş sıcaklığına kadar düşük ve hemen hemen sabit bir direnç gösterir (burada 100 Ω). Bu sıcaklığın üstünde direnci çok hızlı yükselir: her kelvinde yaklaşık %16.',
      'Yüke seri bağlandığında normal sıcaklıkta varlığı pek hissedilmez. Ortam ya da yük aşırı ısınırsa direnci binlerce ohma çıkar ve akımı kısar; soğuyunca kendiliğinden eski değerine döner. Motor sargılarının ve transformatörlerin ısıl koruması böyle yapılır.',
      'Bu örnekte sıcaklık dışarıdan ayarlanır; gerçek uygulamada PTC, korunan elemana ısıl olarak bağlanır ya da kendi içinden geçen akımla ısınır.',
    ],
    tryIt: ['Termistörün sıcaklığını 25 °C’den 120 °C’ye çıkarın: LED giderek söner.'],
    parts: { BT1: battery9(), RT1: ptc(25), R1: r(470), D1: led('red') },
    nets: { ARTI: ['BT1.pos', 'RT1.1'], ARA: ['RT1.2', 'R1.1'], LED: ['R1.2', 'D1.anode'], EKSI: ['BT1.neg', 'D1.cathode'] },
    ground: 'BT1.neg',
    analysis: { type: 'interactive' },
    checks: (() => {
      const current = (celsius: number): number => junctionLoopCurrent(9, 470 + ptcResistance(celsius) + RI, LED_JUNCTION.red);
      return [
        amp('LED akımı', 'D1.anode', current(25), 'I = (9 V − V_LED) / (R1 + 100 Ω)', { ...heat(25), tolerance: 0.01 }),
        amp('LED akımı', 'D1.anode', current(60), 'geçiş sıcaklığının altında direnç değişmez', { ...heat(60), tolerance: 0.01 }),
        reports('PTC direnci', 'RT1', 'resistance', ptcResistance(100), 'R = 100 Ω · e^(0,16 · (100 − 80)) ≈ 2,45 kΩ', { ...heat(100), tolerance: 0.001 }),
        amp('LED akımı', 'D1.anode', current(100), 'I = (9 V − V_LED) / (R1 + 2,45 kΩ)', { ...heat(100), tolerance: 0.01 }),
        amp('LED akımı', 'D1.anode', current(120), 'R ≈ 60 kΩ: akım neredeyse kesilir', { ...heat(120), tolerance: 0.02 }),
      ];
    })(),
  },
  {
    id: 'fotodiyot-isik-olcer',
    title: 'Fotodiyotlu Işık Ölçer (Akım–Gerilim Dönüştürücü)',
    category: CATEGORY,
    level: 3,
    topics: ['fotodiyot', 'bpw34', 'akım gerilim dönüştürücü', 'transempedans', 'lüksmetre', 'işlemsel yükselteç'],
    summary: 'Fotodiyodun ışıkla doğru orantılı akımı, geri besleme direncinde gerilime çevrilir: 500 lükste 3,5 V.',
    explanation: [
      'Fotodiyot, üzerine düşen ışıkla doğru orantılı bir akım üretir (BPW34 için yaklaşık 70 nA/lüks). LDR’nin tersine bu ilişki çok geniş bir aralıkta doğrusaldır ve tepkisi hızlıdır; ölçü aletlerinde ve optik haberleşmede bu yüzden fotodiyot kullanılır.',
      'Akım, işlemsel yükselteçle gerilime çevrilir. Fotodiyot eviren girişe bağlıdır; yükselteç bu girişi 0 V’ta tutar ve ışık akımının tamamını R1 üzerinden çıkışından sağlar: V_çıkış = I_ışık · R1. Diyodun üzerindeki gerilim sıfır kaldığı için karanlık akımı ve doğrusallık hatası en azdır.',
      '100 kΩ’luk geri besleme direnciyle ölçek 7 mV/lüks olur. Dirence paralel küçük kondansatör, gerçek devrede yükseltecin salınmasını önler.',
    ],
    tryIt: ['Fotodiyodun aydınlık değerini değiştirin: çıkış gerilimi aydınlıkla doğru orantılıdır.', 'R1’i 1 MΩ yapın: duyarlılık on katına çıkar, ölçme aralığı 107 lükse iner.'],
    parts: { BT1: battery9(), D1: photodiode(500), U1: lm358(), R1: r(100_000), C1: c(100e-12) },
    nets: {
      ARTI: ['BT1.pos', 'U1.p8'],
      TOPLAMA: ['D1.cathode', 'U1.p2', 'R1.1', 'C1.1'],
      CIKIS: ['U1.p1', 'R1.2', 'C1.2'],
      BOS: ['U1.p6', 'U1.p7'],
      EKSI: ['BT1.neg', 'D1.anode', 'U1.p3', 'U1.p4', 'U1.p5'],
    },
    ground: 'BT1.neg',
    rails: { minus: 'EKSI' },
    analysis: { type: 'interactive' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'U1.p1', minus: 'BT1.neg' } },
    checks: (() => {
      const at = (lux: number) => when(`${lux} lükste`, { D1: { illuminance: lux } });
      return [
        reports('Işık akımı', 'D1', 'photocurrent', 70e-9 * 500, 'I = 70 nA/lüks · 500 lüks = 35 µA', { ...at(500), tolerance: 0.001 }),
        volt('Çıkış gerilimi', 'U1.p1', 70e-9 * 500 * 100_000, 'V = I_ışık · R1 = 35 µA · 100 kΩ', { ...at(500), tolerance: 0.005 }),
        volt('Çıkış gerilimi', 'U1.p1', 70e-9 * 100 * 100_000, 'V = 7 µA · 100 kΩ', { ...at(100), tolerance: 0.005 }),
        volt('Çıkış gerilimi', 'U1.p1', 70e-9 * 1000 * 100_000, 'V = 70 µA · 100 kΩ', { ...at(1000), tolerance: 0.005 }),
        volt('Eviren giriş gerilimi', 'U1.p2', 0, 'sanal toprak: diyot üzerinde gerilim yok', { ...at(500), tolerance: 0.001, absolute: true }),
      ];
    })(),
  },
  {
    id: 'hall-sensor-led',
    title: 'Hall Etkili Sensör ile Mıknatıs Algılama',
    category: CATEGORY,
    level: 2,
    topics: ['hall sensörü', 'a3144', 'manyetik alan', 'açık kolektör', 'temassız anahtar'],
    summary: 'A3144, mıknatıs yaklaştığında (12 mT’nin üstünde) çıkışını toprağa çeker ve LED yanar.',
    explanation: [
      'Hall etkili anahtar, içinden akım geçen bir yarı iletkende manyetik alanın oluşturduğu küçük gerilimi algılar. A3144’te yükselteç, Schmitt tetikleyici ve çıkış transistörü tek gövdededir: alan çalışma noktasını (12 mT) aştığında çıkış iletir, bırakma noktasının (8 mT) altına indiğinde keser.',
      'Çıkış açık kolektörlüdür; R1 onu beslemeye çeker. LED, besleme ile çıkış arasına bağlandığı için sensör iletime geçince yanar. Mekanik parçası olmadığından aşınmaz ve çok hızlıdır: devir sayma, konum algılama ve fırçasız motorlarda kullanılır.',
    ],
    tryIt: ['Sensörün manyetik alan değerini 0’dan 0,02 T’ye çıkarın: LED yanar.', 'Alanı 0,010 T’ye indirin: 8–12 mT arası histerezis bölgesidir, LED yanık kalır; 0,005 T’de söner.'],
    parts: { PS1: supply(5), U1: hall(0), R1: r(10_000), R2: r(470), D1: led('red') },
    nets: { VCC: ['PS1.pos', 'U1.vcc', 'R1.1', 'R2.1'], LED: ['R2.2', 'D1.anode'], CIKIS: ['U1.out', 'R1.2', 'D1.cathode'], GND: ['PS1.neg', 'U1.gnd'] },
    ground: 'PS1.neg',
    logicSupply: 5,
    analysis: { type: 'interactive' },
    checks: (() => {
      const away = when('mıknatıs uzaktayken (0 mT)', { U1: { magneticField: 0 } });
      const near = when('mıknatıs yakınken (20 mT)', { U1: { magneticField: 0.02 } });
      const current = junctionLoopCurrent(5, 470 + 10, LED_JUNCTION.red);
      return [
        volt('Çıkış gerilimi', 'U1.out', 5, 'çıkış transistörü kesimde: R1 çıkışı beslemeye çeker', { ...away, tolerance: 0.002 }),
        reports('LED', 'D1', 'lit', false, 'B < 12 mT', away),
        amp('LED akımı', 'D1.anode', current, 'I = (5 V − V_LED) / (R2 + 10 Ω)', { ...near, tolerance: 0.02 }),
        volt('Çıkış gerilimi', 'U1.out', (current + 5 / 10_000) * 10, 'V = (I_LED + I_R1) · 10 Ω ≈ 70 mV', { ...near, tolerance: 0.03 }),
        reports('LED', 'D1', 'lit', true, 'B > 12 mT', near),
      ];
    })(),
  },
  {
    id: 'pir-hareket-lambasi',
    title: 'PIR Sensörlü Hareket Lambası',
    category: CATEGORY,
    level: 2,
    topics: ['pir', 'hareket sensörü', 'hc-sr501', 'mosfet', 'otomatik aydınlatma'],
    summary: 'HC-SR501 hareket algıladığında çıkışı 3,3 V olur; MOSFET iletir ve beyaz LED yanar.',
    explanation: [
      'PIR (pasif kızılötesi) sensör, görüş alanındaki sıcak cisimlerin, örneğin bir insanın hareketini, yaydıkları kızılötesi ışınımın değişiminden algılar. HC-SR501 modülü hareket gördüğünde çıkışını 3,3 V’a çıkarır, bir süre sonra yeniden 0 V’a indirir.',
      'Modülün çıkışı yalnızca birkaç miliamper verebilir. Yükü MOSFET anahtarlar: IRLZ44N lojik düzeyli bir MOSFET’tir, eşik gerilimi 1,5 V dolayındadır ve 3,3 V ile tümüyle iletir. Kapıdaki direnç, modül bağlı değilken MOSFET’i kapalı tutar.',
      'Aynı devrede LED yerine röle ya da LED şerit sürülürse merdiven ve koridor aydınlatması elde edilir.',
    ],
    tryIt: ['Etkileşimli simülasyonda sensörün “hareket algılandı” durumunu açıp kapatın.'],
    parts: { PS1: supply(5), A1: pir(false), Q1: nmos(), R1: r(100_000), R2: r(220), D1: led('white') },
    nets: {
      VCC: ['PS1.pos', 'A1.vcc', 'R2.1'],
      KAPI: ['A1.out', 'R1.1', 'Q1.g'],
      LED: ['R2.2', 'D1.anode'],
      SAVAK: ['D1.cathode', 'Q1.d'],
      GND: ['PS1.neg', 'A1.gnd', 'R1.2', 'Q1.s'],
    },
    ground: 'PS1.neg',
    rails: { minus: 'GND' },
    analysis: { type: 'interactive' },
    checks: (() => {
      const idle = when('hareket yokken', { A1: { motionDetected: false } });
      const motion = when('hareket algılandığında', { A1: { motionDetected: true } });
      return [
        volt('Kapı gerilimi', 'Q1.g', 0, 'sensör çıkışı 0 V', { ...idle, tolerance: 0.001, absolute: true }),
        reports('LED', 'D1', 'lit', false, 'V_GS < V_eşik', idle),
        volt('Kapı gerilimi', 'Q1.g', (3.3 * 100_000) / 101_000, 'V = 3,3 V · R1 / (R1 + 1 kΩ); 1 kΩ modülün çıkış direncidir', { ...motion, tolerance: 0.002 }),
        amp('LED akımı', 'D1.anode', junctionLoopCurrent(5, 220 + 0.03, LED_JUNCTION.white), 'I = (5 V − V_LED) / R2', { ...motion, tolerance: 0.02 }),
        reports('LED', 'D1', 'lit', true, 'V_GS = 3,27 V > 1,5 V', motion),
      ];
    })(),
  },
  {
    id: 'toprak-nemi-gostergesi',
    title: 'Toprak Nemi Göstergesi',
    category: CATEGORY,
    level: 2,
    topics: ['toprak nemi', 'nem sensörü', 'karşılaştırıcı', 'sulama', 'eşik'],
    summary: 'Toprak kuruyunca sensörün çıkış gerilimi yükselir; 2 V’u (%50 nem) geçtiğinde “sula” LED’i yanar.',
    explanation: [
      'Kapasitif toprak nemi sensörü, toprağın nemine göre değişen bir gerilim verir: kuru toprakta yaklaşık 2,8 V, ıslak toprakta 1,2 V. Çıkış nem arttıkça azalır.',
      'Karşılaştırıcı bu gerilimi, R1 ve R2 ile üretilen 2,0 V’luk eşikle karşılaştırır. Sensör gerilimi eşiğin üstündeyse, yani nem %50’nin altındaysa, LED yanar. Eşik dirençlerle değiştirilerek farklı bitkilere uyarlanabilir.',
      'LED yerine bir röle ya da MOSFET ile su pompası sürülürse otomatik sulama elde edilir. Dirençli (iki çubuklu) sensörler zamanla paslanır; kapasitif sensörde metal toprağa değmediği için bu sorun olmaz.',
    ],
    tryIt: ['Sensörün nem değerini %30’dan %70’e çıkarın: LED söner.'],
    parts: { PS1: supply(5), A1: soilSensor(30), R1: r(15_000), R2: r(10_000), U1: lm393(), R3: r(470), D1: led('red') },
    nets: {
      VCC: ['PS1.pos', 'A1.vcc', 'R1.1', 'U1.p8', 'R3.1'],
      NEM: ['A1.aout', 'U1.p2'],
      REFERANS: ['R1.2', 'R2.1', 'U1.p3'],
      LED: ['R3.2', 'D1.anode'],
      CIKIS: ['D1.cathode', 'U1.p1'],
      GND: ['PS1.neg', 'A1.gnd', 'R2.2', 'U1.p4', 'U1.p5', 'U1.p6'],
    },
    ground: 'PS1.neg',
    rails: { plus: 'VCC', minus: 'GND' },
    analysis: { type: 'interactive' },
    checks: (() => {
      const dry = when('nem %30 iken', { A1: { soilMoisture: 30 } });
      const wet = when('nem %70 iken', { A1: { soilMoisture: 70 } });
      return [
        volt('Sensör çıkışı', 'A1.aout', 2.8 - 1.6 * 0.3, 'V = 2,8 V − 1,6 V · 0,30', { ...dry, tolerance: 0.002 }),
        volt('Eşik gerilimi', 'U1.p3', 2, 'V = 5 V · R2 / (R1 + R2)', { ...dry, tolerance: 0.002 }),
        reports('LED', 'D1', 'lit', true, '2,32 V > 2,0 V: toprak kuru', dry),
        volt('Sensör çıkışı', 'A1.aout', 2.8 - 1.6 * 0.7, 'V = 2,8 V − 1,6 V · 0,70', { ...wet, tolerance: 0.002 }),
        reports('LED', 'D1', 'lit', false, '1,68 V < 2,0 V: toprak nemli', wet),
      ];
    })(),
  },
  {
    id: 'kizilotesi-alici-gostergesi',
    title: 'Kızılötesi Kumanda Alıcısı',
    category: CATEGORY,
    level: 2,
    topics: ['kızılötesi', 'ir alıcı', 'tsop38238', 'uzaktan kumanda', 'aktif düşük'],
    summary: 'TSOP38238, 38 kHz’lik kızılötesi işaret aldığında çıkışını alçağa çeker; LED kumandanın gönderdiği darbeleri gösterir.',
    explanation: [
      'Uzaktan kumandalar, veriyi 38 kHz’lik bir taşıyıcıyı açıp kapayarak gönderir; böylece güneş ve lamba ışığından ayırt edilir. TSOP38238 içinde fotodiyot, yükselteç, 38 kHz’e ayarlı süzgeç ve kip çözücü bulunur; çıkışında taşıyıcıdan arınmış sayısal işaret vardır.',
      'Çıkış aktif düşüktür: işaret yokken içerideki çekme direnciyle beslemede durur, taşıyıcı algılandığında toprağa çekilir. LED besleme ile çıkış arasına bağlandığı için kumandanın her darbesinde yanar.',
      'Çıkış doğrudan bir mikrodenetleyici girişine bağlanır; yazılım darbelerin sürelerinden hangi tuşa basıldığını çözer.',
    ],
    tryIt: ['Etkileşimli simülasyonda alıcının “kızılötesi işaret var” durumunu açın: LED yanar.'],
    parts: { PS1: supply(5), U1: irReceiver(), R1: r(470), D1: led('red') },
    nets: { VCC: ['PS1.pos', 'U1.vs', 'R1.1'], LED: ['R1.2', 'D1.anode'], CIKIS: ['D1.cathode', 'U1.out'], GND: ['PS1.neg', 'U1.gnd'] },
    ground: 'PS1.neg',
    logicSupply: 5,
    analysis: { type: 'interactive' },
    checks: (() => {
      const idle = when('işaret yokken', { U1: { irSignalPresent: false } });
      const active = when('kızılötesi işaret alınırken', { U1: { irSignalPresent: true } });
      return [
        volt('Çıkış gerilimi', 'U1.out', 5, 'iç çekme direnci çıkışı beslemede tutar', { ...idle, tolerance: 0.002 }),
        reports('LED', 'D1', 'lit', false, 'çıkış yüksek', idle),
        amp('LED akımı', 'D1.anode', junctionLoopCurrent(5, 470 + 60, LED_JUNCTION.red), 'I = (5 V − V_LED) / (R1 + 60 Ω)', { ...active, tolerance: 0.02 }),
        reports('LED', 'D1', 'lit', true, 'çıkış alçak', active),
      ];
    })(),
  },
];
