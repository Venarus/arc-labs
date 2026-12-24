/** Arduino uygulamaları: sayısal giriş ve çıkış, PWM, analog okuma, zamanlayıcılar, servo ve röle sürme. */
import type { CircuitRecipe } from '../builder/types';
import { act, amp, duty, extreme, frequency, junctionLoopCurrent, LED_JUNCTION, level, reports, sequence, volt, when } from './helpers';
import { battery9, button, c, diode, led, ldr, nano, npn, ntc, other, pot, r, R_BATTERY_9V, relay, servo, uno } from './parts';
import { SKETCHES } from './sketches';

const CATEGORY = 'arduino';
const RI = R_BATTERY_9V;
/** Output resistance of an I/O pin of the boards of the library, ohms; a high output is the 5 V supply behind it. */
const PIN = 25;
/** Clock of the boards, hertz. */
const CLOCK = 16_000_000;
/** Time of one digitalWrite() on a 16 MHz board, seconds. */
const WRITE_TIME = 3.7e-6;
/** Contact resistance of the push button, ohms. */
const BUTTON = 0.1;
/** Resistance of the GL5528 photoresistor of the library: R = 15 kΩ · (10 lx / E)^0,7. */
const ldrResistance = (lux: number): number => 15_000 * (10 / lux) ** 0.7;
/** Resistance of the 10 kΩ NTC of the library (β = 3977 K). */
const ntcResistance = (celsius: number): number => 10_000 * Math.exp(3977 * (1 / (celsius + 273.15) - 1 / 298.15));
/** Current of an LED on an output pin through a series resistor. */
const ledCurrent = (resistance: number, color: keyof typeof LED_JUNCTION = 'red'): number => junctionLoopCurrent(5, resistance + PIN, LED_JUNCTION[color]);

/** A short transient run: the program needs some microseconds to set its pins. */
const settle = { type: 'transient', stopTime: 0.005, timeStep: 0.00001 } as const;

export const ARDUINO: CircuitRecipe[] = [
  {
    id: 'arduino-buton-ile-led',
    title: 'Arduino: Buton ile LED (Sayısal Giriş)',
    category: CATEGORY,
    level: 1,
    topics: ['arduino', 'sayısal giriş', 'buton', 'iç çekme direnci', 'pull-up', 'dijital okuma'],
    summary: 'D4 pini iç çekme dirençli giriştir: buton pini toprağa bağladığında program D13’teki LED’i söndürür.',
    explanation: [
      'Mikrodenetleyicinin bir pini giriş yapıldığında gerilimini okur: beslemenin %60’ının üstü lojik 1, %30’unun altı lojik 0’dır. Hiçbir yere bağlı olmayan giriş kararsızdır; bu yüzden pin, işlemcinin içindeki yaklaşık 35 kΩ’luk çekme direnciyle beslemeye bağlanır.',
      'Buton pin ile toprak arasındadır. Bırakılmışken pin 5 V’ta (lojik 1) durur; basılınca toprağa bağlanır (lojik 0) ve çekme direncinden yalnızca 0,14 mA geçer. Bu bağlantıda mantık terstir: “basılı” durumu 0 okunur.',
      'Program girişi sürekli okur ve D13 çıkışına aktarır. Çıkış pini 5 V’u yaklaşık 25 Ω’luk iç direnci üzerinden verir; 220 Ω’luk ön direnç LED akımını 12 mA dolayında tutar.',
    ],
    tryIt: ['Etkileşimli simülasyonda butona basın: LED söner.', 'Kod sekmesinde digitalWrite(LED, durum) satırını digitalWrite(LED, !durum) yapın: LED artık basılınca yanar.'],
    parts: { A1: uno(), SW1: button(), R1: r(220), D1: led('red') },
    nets: { GIRIS: ['A1.d4', 'SW1.p1'], CIKIS: ['A1.d13', 'R1.1'], LED: ['R1.2', 'D1.anode'], GND: ['A1.gnd', 'SW1.p3', 'D1.cathode'] },
    ground: 'A1.gnd',
    rails: { minus: 'GND' },
    logicSupply: 5,
    analysis: { type: 'interactive' },
    sketch: { A1: SKETCHES.button },
    checks: (() => {
      const released = { ...when('buton bırakılmışken', { SW1: { pressed: false } }), analysis: settle };
      const pressed = { ...when('butona basılıyken', { SW1: { pressed: true } }), analysis: settle };
      const toggled = sequence('butona basılıp bırakıldıktan sonra', 0.006, 0.00001, [act(0.002, { SW1: { pressed: true } }), act(0.004, { SW1: { pressed: false } })]);
      return [
        volt('D4 giriş gerilimi', 'A1.d4', 5, 'iç çekme direnci pini beslemeye çeker', { ...released, tolerance: 0.001 }),
        level('D13 çıkışı', 'A1.d13', 1, 'giriş 1 → çıkış 1', released),
        amp('LED akımı', 'D1.anode', ledCurrent(220), 'I = (5 V − V_LED) / (R1 + 25 Ω) ≈ 12 mA', { ...released, tolerance: 0.002 }),
        volt('D4 giriş gerilimi', 'A1.d4', (5 * BUTTON) / (35_000 + BUTTON), 'buton pini toprağa bağlar', { ...pressed, tolerance: 0.001, absolute: true }),
        level('D13 çıkışı', 'A1.d13', 0, 'giriş 0 → çıkış 0', pressed),
        amp('LED akımı', 'D1.anode', 0, 'çıkış 0 V: LED söner', { ...pressed, tolerance: 1e-6, absolute: true }),
        level('D13 çıkışı, t = 3 ms (basılı)', 'A1.d13', 0, 'program girişi sürekli okur', { ...toggled, at: 0.003 }),
        level('D13 çıkışı, t = 6 ms (bırakıldı)', 'A1.d13', 1, 'bırakılınca LED yeniden yanar', toggled),
      ];
    })(),
  },
  {
    id: 'arduino-nano-kare-dalga',
    title: 'Arduino Nano ile Kare Dalga Üretme',
    category: CATEGORY,
    level: 1,
    topics: ['arduino nano', 'kare dalga', 'gecikme döngüsü', 'osiloskop', 'frekans', 'çevrim sayma'],
    summary: 'Program D13 pinini her yarım milisaniyede bir tersler: çıkışta yaklaşık 1 kHz’lik kare dalga oluşur.',
    explanation: [
      'Program pini yükseltir, delayMicroseconds() ile 500 µs bekler, alçaltır ve yine 500 µs bekler. digitalWrite() işlevinin kendisi de birkaç mikrosaniye sürer; bu yüzden periyot 1 ms’den az da olsa uzundur.',
      'Frekans f = 1 / (2 · (500 µs + t_yazma)) olur: 1 kHz’in biraz altı. Bekleyerek zamanlama basit ama kabadır: işlemci beklerken başka iş yapamaz. Kesin zamanlama için zamanlayıcı (timer), örneğin tone() kullanılır.',
      'Arduino Nano, Uno ile aynı işlemciyi (ATmega328P) taşır; küçük olduğu için doğrudan breadboard’a oturur.',
    ],
    tryIt: ['Geçici durum analizinde osiloskopla D13’ü izleyin ve periyodu ölçün.', 'Kod sekmesinde YARIM_PERIYOT değerini 250 yapın: frekans yaklaşık iki katına çıkar.'],
    parts: { A1: nano(), R1: r(1000), D1: led('green') },
    nets: { CIKIS: ['A1.d13', 'R1.1'], LED: ['R1.2', 'D1.anode'], GND: ['A1.gnd', 'D1.cathode'] },
    ground: 'A1.gnd',
    logicSupply: 5,
    analysis: { type: 'transient', stopTime: 0.006, timeStep: 0.000005 },
    instruments: { oscilloscope: ['A1.d13'] },
    sketch: { A1: SKETCHES.square },
    checks: [
      frequency('D13 frekansı', 'A1.d13', 1 / (2 * (500e-6 + WRITE_TIME)), 'f = 1 / (2 · (500 µs + 3,7 µs)) ≈ 993 Hz', { tolerance: 0.005 }),
      duty('Görev oranı', 'A1.d13', 0.5, 'iki yarı periyot eşit: %50', { tolerance: 0.005 }),
      extreme('Yüksek seviye', 'max', 'A1.d13', 5 - ledCurrent(1000, 'green') * PIN, 'V = 5 V − I_LED · 25 Ω', { tolerance: 0.002 }),
      extreme('Alçak seviye', 'min', 'A1.d13', 0, 'çıkış toprağa çekilir', { tolerance: 0.001, absolute: true }),
    ],
  },
  {
    id: 'arduino-pwm-ortalama-gerilim',
    title: 'Arduino: PWM ve Ortalama Gerilim',
    category: CATEGORY,
    level: 2,
    topics: ['arduino', 'pwm', 'zamanlayıcı', 'görev oranı', 'alçak geçiren süzgeç', 'analog çıkış'],
    summary: 'analogWrite(), D6 pininden %25 görev oranlı 977 Hz’lik PWM üretir; RC süzgeç bunu yaklaşık 1,2 V’luk doğru gerilime çevirir.',
    explanation: [
      'Arduino’nun “analog çıkışı” gerçekte hızlı bir kare dalgadır. analogWrite(6, 64) yazınca bir zamanlayıcı 0’dan 255’e sayar; sayaç 64’ün altındayken pin yüksek, üstündeyken alçaktır. Görev oranı 64 / 256 = %25, frekans 16 MHz / 64 / 256 = 977 Hz’dir.',
      'Kare dalganın ortalaması görev oranıyla orantılıdır: V_ort = D · 5 V = 1,25 V. R2–C1 alçak geçiren süzgeci (τ = 10 ms, kesim frekansı 16 Hz) bu ortalamayı ayıklar; geriye yaklaşık 90 mV’luk dalgalanma kalır.',
      'LED ise süzgeçsiz sürülür: saniyede 977 kez yanıp söner, göz ortalama parlaklığı görür. Parlaklık, akımın görev oranı kadarıdır.',
    ],
    tryIt: ['Osiloskopta D6’yı ve süzgeç çıkışını birlikte izleyin.', 'Kod sekmesinde GOREV değerini 128 yapın: ortalama iki katına çıkar.'],
    parts: { A1: uno(), R1: r(220), D1: led('red'), R2: r(10_000), C1: c(1e-6) },
    nets: { PWM: ['A1.d6', 'R1.1', 'R2.1'], LED: ['R1.2', 'D1.anode'], SUZGEC: ['R2.2', 'C1.1'], GND: ['A1.gnd', 'D1.cathode', 'C1.2'] },
    ground: 'A1.gnd',
    rails: { minus: 'GND' },
    logicSupply: 5,
    analysis: { type: 'transient', stopTime: 0.08, timeStep: 0.00002 },
    instruments: { oscilloscope: ['A1.d6', 'C1.1'] },
    sketch: { A1: SKETCHES.pwm },
    checks: (() => {
      // LED yanarken pin gerilimi biraz düşer: süzgecin gördüğü yüksek seviye 5 V − I_LED · 25 Ω.
      const high = 5 - ledCurrent(220) * PIN;
      // Kenarları tam yerinde görmek için kısa bir pencere (12 periyot): her adım kaydedilir.
      const close = { analysis: { type: 'transient', stopTime: 0.0125, timeStep: 0.000005 } as const };
      return [
        frequency('PWM frekansı', 'A1.d6', CLOCK / 64 / 256, 'f = 16 MHz / 64 / 256 = 976,6 Hz', { ...close, tolerance: 0.002 }),
        duty('Görev oranı', 'A1.d6', 64 / 256, 'D = 64 / 256 = %25', { ...close, tolerance: 0.02 }),
        extreme('Süzgeç çıkışının ortalaması', 'mean', 'C1.1', 0.25 * high, 'V_ort = D · V_yüksek ≈ 0,25 · 4,7 V', { from: 0.06, tolerance: 0.025 }),
        extreme('Süzgeç çıkışındaki dalgalanma (tepeden tepeye)', 'peak-to-peak', 'C1.1', (high * 0.25 * 0.75 * 1.024e-3) / 1e-2, 'ΔV ≈ V · D · (1 − D) · T / (R2 · C1) ≈ 90 mV', { from: 0.06, tolerance: 0.1 }),
      ];
    })(),
  },
  {
    id: 'arduino-analog-esik',
    title: 'Arduino: Analog Okuma ve Eşik',
    category: CATEGORY,
    level: 2,
    topics: ['arduino', 'adc', 'analog giriş', 'potansiyometre', 'eşik', 'analog sayısal dönüştürücü'],
    summary: 'Potansiyometrenin gerilimi A0’dan okunur; 2,5 V’un üstünde program D13’teki LED’i yakar.',
    explanation: [
      'Analog–sayısal dönüştürücü (ADC), 0–5 V arasındaki gerilimi 0–1023 arasında bir sayıya çevirir: sayı = V / 5 V · 1024. analogRead(A0) bu sayıyı verir; 512 ve üstü, 2,5 V ve üstü demektir.',
      'Potansiyometre 5 V ile toprak arasında bir gerilim bölücüdür; orta ucundaki gerilim mil konumuyla doğru orantılıdır. ADC girişi akım çekmediği için bölücü yüklenmez.',
      'analogRead() dönüşümü başlatır ve bitmesini bekler (yaklaşık 0,1 ms); program sonucu ESIK ile karşılaştırır ve çıkışı ona göre sürer. Aynı yapı, bir sensörden okunan değere göre karar veren her programın temelidir.',
    ],
    tryIt: ['Etkileşimli simülasyonda potansiyometreyi çevirin: LED tam orta konumda yanar.', 'Kod sekmesinde ESIK değerini 256 yapın: LED 1,25 V’ta yanmaya başlar.'],
    parts: { A1: uno(), RV1: pot(10_000, 0.3), R1: r(220), D1: led('yellow') },
    nets: { BESLEME: ['A1.5v', 'RV1.p3'], ANALOG: ['RV1.p2', 'A1.a0'], CIKIS: ['A1.d13', 'R1.1'], LED: ['R1.2', 'D1.anode'], GND: ['A1.gnd', 'RV1.p1', 'D1.cathode'] },
    ground: 'A1.gnd',
    rails: { minus: 'GND' },
    logicSupply: 5,
    analysis: { type: 'interactive' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'A1.a0', minus: 'A1.gnd' } },
    sketch: { A1: SKETCHES.threshold },
    checks: (() => {
      const at = (position: number) => ({ ...when(`mil %${Math.round(position * 100)} konumundayken`, { RV1: { position } }), analysis: settle });
      return [
        volt('A0 gerilimi', 'A1.a0', 1.5, 'V = 5 V · 0,30', { ...at(0.3), tolerance: 0.001 }),
        level('D13 çıkışı', 'A1.d13', 0, '1,5 V → 307 < 512', at(0.3)),
        level('D13 çıkışı', 'A1.d13', 0, '2,45 V → 501 < 512', at(0.49)),
        level('D13 çıkışı', 'A1.d13', 1, '2,55 V → 522 ≥ 512', at(0.51)),
        volt('A0 gerilimi', 'A1.a0', 3.5, 'V = 5 V · 0,70', { ...at(0.7), tolerance: 0.001 }),
        amp('LED akımı', 'D1.anode', ledCurrent(220, 'yellow'), 'I = (5 V − V_LED) / (R1 + 25 Ω)', { ...at(0.7), tolerance: 0.002 }),
      ];
    })(),
  },
  {
    id: 'arduino-gece-lambasi',
    title: 'Arduino: LDR ile Gece Lambası',
    category: CATEGORY,
    level: 2,
    topics: ['arduino', 'ldr', 'ışık sensörü', 'adc', 'gece lambası', 'gerilim bölücü'],
    summary: 'LDR’li bölücünün gerilimi A0’dan okunur; ortam yaklaşık 18 lüksün altına inince LED yanar.',
    explanation: [
      'LDR’nin direnci ışık azaldıkça artar. R1 ile kurulan bölücüde LDR alttadır: karanlıkta A0 gerilimi yükselir. Program gerilim 2,5 V’u geçtiğinde, yani LDR’nin direnci R1’e (10 kΩ) eşit olduğunda LED’i yakar.',
      'GL5528’in direnci R = 15 kΩ · (10 / E)^0,7 ile verilir; 10 kΩ’a eşit olduğu aydınlık yaklaşık 18 lükstür. Eşik R1 değiştirilerek ayarlanır: R1 büyüdükçe lamba daha aydınlıkta yanar.',
      'Aynı işi bir karşılaştırıcı da yapar; mikrodenetleyicinin üstünlüğü, eşiğin ve davranışın (gecikme, yanıp sönme, kademeli parlaklık) programla değiştirilebilmesidir.',
    ],
    tryIt: ['LDR’nin aydınlık değerini 100 lüksten 5 lükse indirin: LED yanar.', 'R1’i 22 kΩ yapın: eşik yaklaşık 6 lükse iner.'],
    parts: { A1: uno(), R1: r(10_000), R2: ldr(100), R3: r(220), D1: led('white') },
    nets: { BESLEME: ['A1.5v', 'R1.1'], ANALOG: ['R1.2', 'R2.1', 'A1.a0'], CIKIS: ['A1.d13', 'R3.1'], LED: ['R3.2', 'D1.anode'], GND: ['A1.gnd', 'R2.2', 'D1.cathode'] },
    ground: 'A1.gnd',
    rails: { minus: 'GND' },
    logicSupply: 5,
    analysis: { type: 'interactive' },
    sketch: { A1: SKETCHES.threshold },
    checks: (() => {
      const light = (lux: number) => ({ ...when(`${lux} lükste`, { R2: { illuminance: lux } }), analysis: settle });
      const sensed = (lux: number): number => (5 * ldrResistance(lux)) / (10_000 + ldrResistance(lux));
      return [
        volt('A0 gerilimi', 'A1.a0', sensed(100), 'V = 5 V · R_LDR / (R1 + R_LDR); R_LDR ≈ 3,0 kΩ → 1,15 V', { ...light(100), tolerance: 0.002 }),
        level('D13 çıkışı', 'A1.d13', 0, 'aydınlık: gerilim 2,5 V’un altında', light(100)),
        volt('A0 gerilimi', 'A1.a0', sensed(5), 'R_LDR ≈ 24,4 kΩ → 3,55 V', { ...light(5), tolerance: 0.002 }),
        level('D13 çıkışı', 'A1.d13', 1, 'karanlık: gerilim 2,5 V’un üstünde', light(5)),
        amp('LED akımı', 'D1.anode', ledCurrent(220, 'white'), 'I = (5 V − V_LED) / (R3 + 25 Ω) ≈ 7 mA', { ...light(5), tolerance: 0.002 }),
        level('D13 çıkışı', 'A1.d13', 0, '25 lüks: R_LDR ≈ 7,9 kΩ < 10 kΩ', light(25)),
        level('D13 çıkışı', 'A1.d13', 1, '12 lüks: R_LDR ≈ 13,2 kΩ > 10 kΩ', light(12)),
      ];
    })(),
  },
  {
    id: 'arduino-sicaklik-uyarisi',
    title: 'Arduino: NTC ile Sıcaklık Uyarısı',
    category: CATEGORY,
    level: 2,
    topics: ['arduino', 'ntc', 'termistör', 'sıcaklık', 'adc', 'uyarı'],
    summary: 'NTC’li bölücü A0’a bağlıdır; sıcaklık yaklaşık 34 °C’yi geçince program kırmızı LED’i yakar.',
    explanation: [
      'NTC termistörün direnci sıcaklık arttıkça azalır: R = 10 kΩ · e^(β · (1/T − 1/298 K)). Termistör üstte, R1 alttadır; ısındıkça A0 gerilimi yükselir. Program 2,5 V eşiğini, yani termistör direncinin R1’e (6,8 kΩ) eşit olduğu sıcaklığı izler: yaklaşık 34 °C.',
      'Eşik sıcaklığı R1 seçilerek belirlenir: R1, termistörün istenen sıcaklıktaki direncine eşit alınır. 40 °C için 5,3 kΩ, 50 °C için 3,6 kΩ gerekir.',
      'Gerçek bir uygulamada program ölçülen sayıyı sıcaklığa çevirir, eşiğe küçük bir histerezis ekler ve çıkışla bir röleyi ya da fanı sürer.',
    ],
    tryIt: ['Termistörün sıcaklığını 25 °C’den 45 °C’ye çıkarın: LED yanar.', 'Kod sekmesinde ESIK değerini 614 yapın: LED ancak 3 V’ta, yaklaşık 44 °C’de yanar.'],
    parts: { A1: uno(), RT1: ntc(25), R1: r(6800), R2: r(220), D1: led('red') },
    nets: { BESLEME: ['A1.5v', 'RT1.1'], ANALOG: ['RT1.2', 'R1.1', 'A1.a0'], CIKIS: ['A1.d13', 'R2.1'], LED: ['R2.2', 'D1.anode'], GND: ['A1.gnd', 'R1.2', 'D1.cathode'] },
    ground: 'A1.gnd',
    rails: { minus: 'GND' },
    logicSupply: 5,
    analysis: { type: 'interactive' },
    sketch: { A1: SKETCHES.threshold },
    checks: (() => {
      const heat = (celsius: number) => ({ ...when(`${celsius} °C’de`, { RT1: { temperature: celsius } }), analysis: settle });
      const sensed = (celsius: number): number => (5 * 6800) / (6800 + ntcResistance(celsius));
      return [
        volt('A0 gerilimi', 'A1.a0', sensed(25), 'V = 5 V · R1 / (R1 + R_NTC) = 5 · 6,8 / 16,8 ≈ 2,02 V', { ...heat(25), tolerance: 0.002 }),
        level('D13 çıkışı', 'A1.d13', 0, 'eşiğin altında', heat(25)),
        volt('A0 gerilimi', 'A1.a0', sensed(45), 'R_NTC(45 °C) ≈ 4,3 kΩ → 3,06 V', { ...heat(45), tolerance: 0.002 }),
        level('D13 çıkışı', 'A1.d13', 1, 'eşiğin üstünde: uyarı', heat(45)),
        level('D13 çıkışı', 'A1.d13', 0, '30 °C: R_NTC ≈ 8,0 kΩ > 6,8 kΩ', heat(30)),
        level('D13 çıkışı', 'A1.d13', 1, '38 °C: R_NTC ≈ 5,7 kΩ < 6,8 kΩ', heat(38)),
      ];
    })(),
  },
  {
    id: 'arduino-role-ile-lamba',
    title: 'Arduino ile Röle Sürme: Karanlıkta Yanan Lamba',
    category: CATEGORY,
    level: 3,
    topics: ['arduino', 'röle', 'transistör', 'ldr', 'yalıtım', 'yük sürme', 'serbest geçiş diyodu'],
    summary: 'Program karanlığı algılar, D13 transistörü sürer, transistör röleyi çeker; röle ayrı bir devredeki lambayı yakar.',
    explanation: [
      'Bir Arduino pini en çok 20 mA verebilir; rölenin bobini ise 72 mA ister. Pin transistörün beyzini sürer (yaklaşık 4 mA), transistör bobin akımını anahtarlar. Bobin gücünü kartın 5 V çıkışından alır; D1 serbest geçiş diyodudur.',
      'Rölenin kontakları bambaşka bir devreyi anahtarlar: 9 V’luk pil ve lamba (burada LED). İki devre arasında iletken bağlantı yoktur; lamba devresi şebeke geriliminde de olabilirdi. Röle, mikrodenetleyiciyi yükten yalıtır.',
      'Işık algılama, önceki gece lambası devresiyle aynıdır: LDR’nin direnci 10 kΩ’u geçince (yaklaşık 18 lüksün altında) program çıkışı yüksek yapar.',
    ],
    tryIt: ['LDR’nin aydınlık değerini 5 lükse indirin: röle çeker ve lamba yanar.', 'Simülasyon sonuçlarında lamba devresinin “yalıtılmış devre” olarak bildirildiğine dikkat edin.'],
    parts: { A1: uno(), R1: r(10_000), R2: ldr(100), R3: r(1000), Q1: npn(), K1: relay(), D1: diode(), BT1: battery9(), R4: r(470), D2: led('white') },
    nets: {
      BESLEME: ['A1.5v', 'R1.1', 'K1.coil1', 'D1.cathode'],
      ANALOG: ['R1.2', 'R2.1', 'A1.a0'],
      SURME: ['A1.d13', 'R3.1'],
      BEYZ: ['R3.2', 'Q1.b'],
      KOLEKTOR: ['Q1.c', 'K1.coil2', 'D1.anode'],
      GND: ['A1.gnd', 'R2.2', 'Q1.e'],
      LAMBA_ARTI: ['BT1.pos', 'K1.com'],
      LAMBA: ['K1.no', 'R4.1'],
      LED: ['R4.2', 'D2.anode'],
      LAMBA_EKSI: ['BT1.neg', 'D2.cathode'],
    },
    ground: 'A1.gnd',
    rails: { plus: 'BESLEME', minus: 'GND' },
    logicSupply: 5,
    analysis: { type: 'interactive' },
    sketch: { A1: SKETCHES.threshold },
    checks: (() => {
      const light = (lux: number) => ({ ...when(`${lux} lükste`, { R2: { illuminance: lux } }), analysis: { type: 'transient', stopTime: 0.02, timeStep: 0.00002 } as const });
      return [
        reports('Röle çekili', 'K1', 'energized', false, 'aydınlık: D13 alçak, transistör kesimde', light(100)),
        amp('Lamba akımı', 'D2.anode', 0, 'NA kontak açık', { ...light(100), tolerance: 1e-6, absolute: true }),
        amp('Beyz akımı (R3 üzerinden)', 'R3.1', (5 - 0.78) / (1000 + PIN), 'I_B = (5 V − V_BE) / (R3 + 25 Ω) ≈ 4,1 mA', { ...light(5), tolerance: 0.03 }),
        reports('Röle çekili', 'K1', 'energized', true, 'karanlık: bobinden ≈ 70 mA geçer', light(5)),
        amp('Lamba akımı', 'D2.anode', junctionLoopCurrent(9, 470 + RI + 0.05, LED_JUNCTION.white), 'I = (9 V − V_LED) / R4 ≈ 12 mA (ayrı devre)', { ...light(5), tolerance: 0.002 }),
      ];
    })(),
  },
  {
    id: 'arduino-trafik-isigi',
    title: 'Arduino: Trafik Işığı',
    category: CATEGORY,
    level: 2,
    topics: ['arduino', 'trafik ışığı', 'sıralı çıkış', 'işlev', 'gecikme', 'durum sırası'],
    summary: 'Üç LED trafik ışığı sırasıyla yanar: kırmızı, kırmızı + sarı, yeşil, sarı. Çevrim 2,5 saniyedir.',
    explanation: [
      'Program dört durumu sırayla yürütür: kırmızı (1 s), kırmızı + sarı (0,25 s), yeşil (1 s), sarı (0,25 s). Her durumu isiklar() işlevi kurar: üç LED’in değerini alır, pinlere yazar ve verilen süre kadar bekler.',
      'Aynı dört satırı her durum için yeniden yazmak yerine bir işlev tanımlanır; durumlar loop() içinde dört kısa satırdır. İşlev, programı hem kısaltır hem okunur yapar: süreleri değiştirmek için tek bir sayıya dokunmak yeter.',
      'Sabit süreli durumların bu şekilde sıralanması en basit durum makinesidir. Yaya butonu ya da araç sensörü eklendiğinde durum geçişleri girişlere de bağlı hale gelir.',
    ],
    tryIt: ['Etkileşimli simülasyonu başlatın ve ışıkların sırasını izleyin.', 'Kod sekmesinde yeşilin süresini 1000 yerine 3000 yapın.', 'Lojik analizörle üç çıkışı kaydedin: sarı, kırmızı ile yeşil arasındaki geçişlerde yanar.'],
    parts: { A1: uno(), R1: r(220), D1: led('red'), R2: r(220), D2: led('yellow'), R3: r(220), D3: led('green') },
    nets: {
      KIRMIZI: ['A1.d8', 'R1.1'],
      SARI: ['A1.d9', 'R2.1'],
      YESIL: ['A1.d10', 'R3.1'],
      LED1: ['R1.2', 'D1.anode'],
      LED2: ['R2.2', 'D2.anode'],
      LED3: ['R3.2', 'D3.anode'],
      GND: ['A1.gnd', 'D1.cathode', 'D2.cathode', 'D3.cathode'],
    },
    ground: 'A1.gnd',
    rails: { minus: 'GND' },
    logicSupply: 5,
    analysis: { type: 'transient', stopTime: 2.6, timeStep: 0.001 },
    instruments: { logicAnalyzer: ['A1.d8', 'A1.d9', 'A1.d10'] },
    sketch: { A1: SKETCHES.traffic },
    checks: [
      level('Kırmızı (D8), t = 0,5 s', 'A1.d8', 1, '0–1 s: kırmızı', { at: 0.5 }),
      level('Yeşil (D10), t = 0,5 s', 'A1.d10', 0, 'kırmızı yanarken yeşil sönüktür', { at: 0.5 }),
      amp('Kırmızı LED akımı, t = 0,5 s', 'D1.anode', ledCurrent(220), 'I = (5 V − V_LED) / (R1 + 25 Ω)', { at: 0.5, tolerance: 0.002 }),
      level('Kırmızı (D8), t = 1,12 s', 'A1.d8', 1, '1–1,25 s: kırmızı + sarı', { at: 1.12 }),
      level('Sarı (D9), t = 1,12 s', 'A1.d9', 1, 'yeşile geçiş uyarısı', { at: 1.12 }),
      level('Yeşil (D10), t = 1,75 s', 'A1.d10', 1, '1,25–2,25 s: yeşil', { at: 1.75 }),
      level('Kırmızı (D8), t = 1,75 s', 'A1.d8', 0, 'yeşil yanarken kırmızı sönüktür', { at: 1.75 }),
      level('Sarı (D9), t = 2,37 s', 'A1.d9', 1, '2,25–2,5 s: sarı', { at: 2.37 }),
      level('Yeşil (D10), t = 2,37 s', 'A1.d10', 0, 'kırmızıya geçiş', { at: 2.37 }),
      level('Kırmızı (D8), t = 2,58 s', 'A1.d8', 1, '2,5 s’de çevrim baştan başlar', { at: 2.58 }),
    ],
  },
  {
    id: 'arduino-ikili-sayici',
    title: 'Arduino: Dört Bitlik İkili Sayıcı',
    category: CATEGORY,
    level: 2,
    topics: ['arduino', 'ikili sayı', 'sayıcı', 'bit', 'bitRead', 'frekans bölme'],
    summary: 'Dört LED 0’dan 15’e ikili olarak sayar; her bit bir öncekinin yarı frekansında yanıp söner.',
    explanation: [
      'Program sayi değişkenini her 0,1 saniyede bir artırır; bitRead(sayi, bit) sayının her basamağını verir ve o basamağın pinine yazılır. D8 en düşük anlamlı bittir (1’ler basamağı), D9 2’ler, D10 4’ler, D11 8’ler basamağıdır. LED’ler o anki sayının ikili yazılışını gösterir: 5 için 0101.',
      'En düşük bit her sayımda değişir: 0,2 saniyelik periyotla (5 Hz) yanıp söner. Her üst bit bir alttakinin yarı frekansındadır: 2,5 Hz, 1,25 Hz ve 0,625 Hz. İkili sayıcı bu yüzden aynı zamanda bir frekans bölücüdür.',
      'Sayı 16 olunca yeniden 0 yapılır: dört bitle 16 farklı değer (0–15) gösterilebilir.',
    ],
    tryIt: ['Etkileşimli simülasyonda LED’lerin gösterdiği sayıyı okuyun.', 'Kod sekmesinde delay(100) değerini 500 yapın ve sayıları yavaşça okuyun.', 'Lojik analizörle dört çıkışı kaydedin: frekansların ikiye bölündüğünü görün.'],
    parts: { A1: uno(), R1: r(330), D1: led('red'), R2: r(330), D2: led('red'), R3: r(330), D3: led('red'), R4: r(330), D4: led('red') },
    nets: {
      BIT0: ['A1.d8', 'R1.1'],
      BIT1: ['A1.d9', 'R2.1'],
      BIT2: ['A1.d10', 'R3.1'],
      BIT3: ['A1.d11', 'R4.1'],
      LED0: ['R1.2', 'D1.anode'],
      LED1: ['R2.2', 'D2.anode'],
      LED2: ['R3.2', 'D3.anode'],
      LED3: ['R4.2', 'D4.anode'],
      GND: ['A1.gnd', 'D1.cathode', 'D2.cathode', 'D3.cathode', 'D4.cathode'],
    },
    ground: 'A1.gnd',
    rails: { minus: 'GND' },
    logicSupply: 5,
    analysis: { type: 'transient', stopTime: 0.95, timeStep: 0.001 },
    instruments: { logicAnalyzer: ['A1.d8', 'A1.d9', 'A1.d10', 'A1.d11'] },
    sketch: { A1: SKETCHES.counter },
    checks: [
      frequency('D8 (bit 0) frekansı', 'A1.d8', 5, 'f = 1 / (2 · 0,1 s) = 5 Hz', { tolerance: 0.003 }),
      level('Bit 0 (D8), t = 0,55 s', 'A1.d8', 1, 'sayı 5 = 0101', { at: 0.55 }),
      level('Bit 1 (D9), t = 0,55 s', 'A1.d9', 0, 'sayı 5 = 0101', { at: 0.55 }),
      level('Bit 2 (D10), t = 0,55 s', 'A1.d10', 1, 'sayı 5 = 0101', { at: 0.55 }),
      level('Bit 3 (D11), t = 0,55 s', 'A1.d11', 0, 'sayı 5 = 0101', { at: 0.55 }),
      level('Bit 3 (D11), t = 0,85 s', 'A1.d11', 1, 'sayı 8 = 1000', { at: 0.85 }),
      level('Bit 0 (D8), t = 0,85 s', 'A1.d8', 0, 'sayı 8 = 1000', { at: 0.85 }),
    ],
  },
  {
    id: 'arduino-yuruyen-isik',
    title: 'Arduino: Yürüyen Işık',
    category: CATEGORY,
    level: 2,
    topics: ['arduino', 'yürüyen ışık', 'for döngüsü', 'işlev', 'led dizisi'],
    summary: 'Altı LED’den biri yanar; ışık 0,1 saniyede bir yana kayar ve uçlara gelince geri döner.',
    explanation: [
      'yak() işlevi bir pini yükseltir, 0,1 saniye bekler ve alçaltır. Sırayla komşu pinler için çağrılınca ışık yürüyor gibi görünür.',
      'loop() iki for döngüsünden oluşur: ilki ışığı D2’den D7’ye, ikincisi D7’den D2’ye doğru yürütür. Uçtaki LED’ler iki kez yanmasın diye ilk döngü D6’da, ikincisi D3’te biter. Tam bir gidiş–geliş on adım, yani bir saniye sürer.',
      'D0 ve D1 seri haberleşme pinleri olduğu için kullanılmamıştır; LED’ler D2’den başlar.',
    ],
    tryIt: ['Etkileşimli simülasyonda ışığın gidip gelmesini izleyin.', 'Kod sekmesinde ADIM değerini 40 yapın: ışık hızlanır.', 'Lojik analizörle altı çıkışı kaydedin: her an yalnızca biri yüksektir.'],
    parts: {
      A1: uno(),
      R1: r(330),
      D1: led('red'),
      R2: r(330),
      D2: led('red'),
      R3: r(330),
      D3: led('red'),
      R4: r(330),
      D4: led('red'),
      R5: r(330),
      D5: led('red'),
      R6: r(330),
      D6: led('red'),
    },
    nets: {
      C2: ['A1.d2', 'R1.1'],
      C3: ['A1.d3', 'R2.1'],
      C4: ['A1.d4', 'R3.1'],
      C5: ['A1.d5', 'R4.1'],
      C6: ['A1.d6', 'R5.1'],
      C7: ['A1.d7', 'R6.1'],
      L2: ['R1.2', 'D1.anode'],
      L3: ['R2.2', 'D2.anode'],
      L4: ['R3.2', 'D3.anode'],
      L5: ['R4.2', 'D4.anode'],
      L6: ['R5.2', 'D5.anode'],
      L7: ['R6.2', 'D6.anode'],
      GND: ['A1.gnd', 'D1.cathode', 'D2.cathode', 'D3.cathode', 'D4.cathode', 'D5.cathode', 'D6.cathode'],
    },
    ground: 'A1.gnd',
    rails: { minus: 'GND' },
    logicSupply: 5,
    analysis: { type: 'transient', stopTime: 1.1, timeStep: 0.001 },
    instruments: { logicAnalyzer: ['A1.d2', 'A1.d3', 'A1.d4', 'A1.d5'] },
    sketch: { A1: SKETCHES.running },
    checks: [
      level('D2, t = 0,05 s', 'A1.d2', 1, '1. adım: D2', { at: 0.05 }),
      level('D5, t = 0,35 s', 'A1.d5', 1, '4. adım: D5', { at: 0.35 }),
      level('D2, t = 0,35 s', 'A1.d2', 0, 'her an yalnızca bir LED yanar', { at: 0.35 }),
      level('D7, t = 0,55 s', 'A1.d7', 1, '6. adım: D7 (uç)', { at: 0.55 }),
      level('D5, t = 0,75 s', 'A1.d5', 1, '8. adım: geri dönüşte D5', { at: 0.75 }),
      level('D3, t = 0,95 s', 'A1.d3', 1, '10. adım: D3', { at: 0.95 }),
      level('D2, t = 1,05 s', 'A1.d2', 1, '11. adım: çevrim baştan', { at: 1.05 }),
      amp('Yanan LED’in akımı, t = 0,05 s', 'D1.anode', ledCurrent(330), 'I = (5 V − V_LED) / (R + 25 Ω) ≈ 8,3 mA', { at: 0.05, tolerance: 0.002 }),
    ],
  },
  {
    id: 'arduino-ton-uretme',
    title: 'Arduino: Zamanlayıcı ile Ton Üretme',
    category: CATEGORY,
    level: 2,
    topics: ['arduino', 'zamanlayıcı', 'tone', 'ton', 'buzzer', 'frekans', 'la notası'],
    summary: 'tone() işlevi D6 pininden 440 Hz’lik kare dalga verir: pasif buzzer la notasını çalar.',
    explanation: [
      'tone(6, 440) bir zamanlayıcıyı kurar: zamanlayıcı saat darbelerini sayar ve her yarım periyotta, 1 / (2 · 440 Hz) = 1,136 ms’de bir, pini tersler. Sonuç 440 Hz’lik kare dalgadır: orta oktavdaki la notası.',
      'NOTA değiştirilerek başka notalar elde edilir. Sesi donanım ürettiği için program bu sırada başka işler yapabilir; delay() ile beklemeye gerek kalmaz. noTone(6) sesi keser.',
      'Pasif (piezo) buzzer bir hoparlör gibidir: kendisi ses üretmez, uçlarındaki gerilim değiştikçe titreşir.',
    ],
    tryIt: ['Geçici durum analizinde osiloskopla D6’daki kare dalgayı izleyin.', 'Kod sekmesinde NOTA değerini 494 yapın: si notası çalar.'],
    parts: { A1: uno(), BZ1: other('buzzer-piezo-passive') },
    nets: { TON: ['A1.d6', 'BZ1.1'], GND: ['A1.gnd', 'BZ1.2'] },
    ground: 'A1.gnd',
    logicSupply: 5,
    analysis: { type: 'transient', stopTime: 0.08, timeStep: 0.00002 },
    instruments: { oscilloscope: ['A1.d6'] },
    sketch: { A1: SKETCHES.tone },
    checks: [
      frequency('D6 frekansı', 'A1.d6', 440, 'tone(6, 440): f = 440 Hz', { from: 0.01, tolerance: 0.002 }),
      duty('Görev oranı', 'A1.d6', 0.5, 'pin her yarım periyotta terslenir: %50', { from: 0.01, tolerance: 0.01 }),
      reports('Buzzer’ın duyduğu frekans (Hz)', 'BZ1', 'toneFrequency', 440, 'buzzer, uçlarındaki işaretin frekansında titreşir', { tolerance: 0.01 }),
      reports('Buzzer ötüyor', 'BZ1', 'sounding', true, '5 V tepeden tepeye, 20 Hz – 20 kHz arasında', {}),
    ],
  },
  {
    id: 'arduino-servo-kontrolu',
    title: 'Arduino ile Servo Motor Kontrolü',
    category: CATEGORY,
    level: 3,
    topics: ['arduino', 'servo motor', 'servo kitaplığı', 'darbe genişliği', 'pwm', 'konum kontrolü'],
    summary: 'Servo kitaplığı 20 ms’de bir darbe üretir: buton bırakılmışken 1,0 ms (−43°), basılıyken 2,0 ms (+52°).',
    explanation: [
      'Servo, işaret ucuna 20 ms aralıklarla gelen darbelerin genişliğine göre konum alır. Servo kitaplığı bu darbeleri zamanlayıcıyla kendisi üretir; attach(9) işaretin çıkacağı pini söyler.',
      'writeMicroseconds() darbe genişliğini doğrudan verir. Program butonu okur ve 1000 µs (1,0 ms) ya da 2000 µs (2,0 ms) yazar; write(açı) işlevi aynı işi derece cinsinden yapar. SG90’da açı = −90° + 180° · (t − 0,5 ms) / 1,9 ms olduğundan kol −43° ile +52° arasında döner.',
      'Servo hareket ederken yaklaşık 0,2 A çeker. Burada kartın 5 V çıkışından beslenmiştir; birden çok servo ya da yük altındaki servo için ayrı bir besleme gerekir.',
    ],
    tryIt: ['Etkileşimli simülasyonda butona basılı tutun: servo kolu öteki konuma döner.', 'Kod sekmesinde 2000 yerine 1500 yazın: kol ortaya yakın durur.', 'Osiloskopla D9’u izleyin: darbe genişliği 1 ms’den 2 ms’ye çıkar, periyot değişmez.'],
    parts: { A1: uno(), SW1: button(), M1: servo() },
    nets: { BESLEME: ['A1.5v', 'M1.vcc'], ISARET: ['A1.d9', 'M1.signal'], BUTON: ['A1.d4', 'SW1.p1'], GND: ['A1.gnd', 'SW1.p3', 'M1.gnd'] },
    ground: 'A1.gnd',
    rails: { minus: 'GND' },
    logicSupply: 5,
    analysis: { type: 'interactive' },
    instruments: { oscilloscope: ['A1.d9'] },
    sketch: { A1: SKETCHES.servo },
    checks: (() => {
      const run = { type: 'transient', stopTime: 0.3, timeStep: 0.00005 } as const;
      const released = { ...when('buton bırakılmışken', { SW1: { pressed: false } }), analysis: run };
      const pressed = { ...when('butona basılıyken', { SW1: { pressed: true } }), analysis: run };
      const angle = (width: number): number => -90 + (180 * (width - 0.5e-3)) / (2.4e-3 - 0.5e-3);
      const moved = sequence('0,3 s’de butona basıldıktan sonra', 0.6, 0.00005, [act(0.3, { SW1: { pressed: true } })]);
      return [
        frequency('Darbe frekansı', 'A1.d9', 50, 'f = 1 / 20 ms = 50 Hz', { ...released, from: 0.05, tolerance: 0.002 }),
        reports('Darbe genişliği (s)', 'M1', 'pulseWidth', 0.001, 'writeMicroseconds(1000): t = 1,0 ms', { ...released, tolerance: 0.005 }),
        reports('Servo açısı (°)', 'M1', 'angleDeg', angle(0.001), 'açı = −90° + 180° · (1,0 − 0,5) / 1,9 ≈ −42,6°', { ...released, tolerance: 0.1, absolute: true }),
        reports('Darbe genişliği (s)', 'M1', 'pulseWidth', 0.002, 'writeMicroseconds(2000): t = 2,0 ms', { ...pressed, tolerance: 0.005 }),
        reports('Servo açısı (°)', 'M1', 'angleDeg', angle(0.002), 'açı = −90° + 180° · (2,0 − 0,5) / 1,9 ≈ +52,1°', { ...pressed, tolerance: 0.1, absolute: true }),
        reports('Servo açısı (°)', 'M1', 'angleDeg', angle(0.002), 'kol −42,6°’den +52,1°’ye döner (yaklaşık 0,15 s)', { ...moved, tolerance: 0.1, absolute: true }),
      ];
    })(),
  },
  {
    id: 'arduino-potansiyometre-ile-parlaklik',
    title: 'Arduino: Potansiyometre ile LED Parlaklığı',
    category: CATEGORY,
    level: 3,
    topics: ['arduino', 'adc', 'pwm', 'analog okuma', 'parlaklık ayarı', 'potansiyometre', 'kısıcı'],
    summary: 'Program A0’daki gerilimi okur ve PWM’in görev oranı yapar: potansiyometre LED’in parlaklığını ayarlar.',
    explanation: [
      'Bu devre bir girişi bir çıkışa bağlayan en yalın “ölç ve ayarla” döngüsüdür. analogRead() potansiyometrenin gerilimini 0–1023 arasında bir sayıya çevirir; program bunu 4’e bölüp analogWrite()’a verir. Görev oranı sayı / 256 olur.',
      'Mil %45 konumundayken gerilim 2,25 V, ölçüm 460, parlaklık 115, görev oranı 115 / 256 = %44,9’dur. PWM frekansı 16 MHz / 64 / 256 = 977 Hz’dir; göz bu hızda yanıp sönmeyi seçemez ve ortalama parlaklığı görür.',
      'LED yerine bir MOSFET ve motor bağlanırsa aynı program motorun hızını ayarlar. Girişle çıkış arasındaki ilişki programla değiştirilebilir: ters çevrilebilir, kademelendirilebilir ya da bir eğriye uydurulabilir.',
    ],
    tryIt: ['Etkileşimli simülasyonda potansiyometreyi çevirin: LED’in parlaklığı değişir.', 'Kod sekmesinde analogWrite(LED, 255 - parlaklik) yazın: potansiyometre ters çalışır.', 'Osiloskopla D6’yı izleyin: darbe genişliği mil konumunu izler.'],
    parts: { A1: uno(), RV1: pot(10_000, 0.45), R1: r(220), D1: led('blue') },
    nets: { BESLEME: ['A1.5v', 'RV1.p3'], ANALOG: ['RV1.p2', 'A1.a0'], PWM: ['A1.d6', 'R1.1'], LED: ['R1.2', 'D1.anode'], GND: ['A1.gnd', 'RV1.p1', 'D1.cathode'] },
    ground: 'A1.gnd',
    rails: { minus: 'GND' },
    logicSupply: 5,
    analysis: { type: 'interactive' },
    instruments: { oscilloscope: ['A1.d6'] },
    sketch: { A1: SKETCHES.dimmer },
    checks: (() => {
      const run = { type: 'transient', stopTime: 0.012, timeStep: 0.000005 } as const;
      const at = (position: number) => ({ ...when(`mil %${Math.round(position * 100)} konumundayken`, { RV1: { position } }), analysis: run });
      const ratio = (position: number): number => Math.floor(256 * position) / 256;
      return [
        frequency('PWM frekansı', 'A1.d6', CLOCK / 64 / 256, 'f = 16 MHz / 64 / 256 = 976,6 Hz', { ...at(0.45), from: 0.003, tolerance: 0.003 }),
        duty('Görev oranı', 'A1.d6', ratio(0.45), '2,25 V → 460 / 4 = 115 → D = 115 / 256 = %44,9', { ...at(0.45), from: 0.003, tolerance: 0.006, absolute: true }),
        duty('Görev oranı', 'A1.d6', ratio(0.2), '1,0 V → 204 / 4 = 51 → D = 51 / 256 = %19,9', { ...at(0.2), from: 0.003, tolerance: 0.006, absolute: true }),
        duty('Görev oranı', 'A1.d6', ratio(0.8), '4,0 V → 819 / 4 = 204 → D = 204 / 256 = %79,7', { ...at(0.8), from: 0.003, tolerance: 0.006, absolute: true }),
      ];
    })(),
  },
];
