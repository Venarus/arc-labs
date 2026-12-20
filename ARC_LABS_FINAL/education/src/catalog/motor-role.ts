/** Motor, röle ve güç elemanları: DC motor sürme, röle devreleri, tristör, triyak, optokuplör ve buzzer. */
import type { CircuitRecipe, PartSpec } from '../builder/types';
import { act, amp, bisect, extreme, frequency, JUNCTION, type Junction, junctionLoopCurrent, junctionVoltage, LED_JUNCTION, level, ratedJunction, reports, sequence, timeTo, volt, when } from './helpers';
import { battery9, batteryAA, button, buzzer, c, cd4017, cFilm, diode, generator, led, lm393, motor, ne555, nmos, npn, ntc, optocoupler, other, r, R_BATTERY_9V, R_BATTERY_AA, reed, relay, rocker, schottky, scr, servo, signalDiode, supply, toggle, triac, uln2003 } from './parts';

const CATEGORY = 'motor-role';
/** Internal resistance of an AA cell. */
const RA = R_BATTERY_AA;
/** Internal resistance of the 9 V battery. */
const RI = R_BATTERY_9V;
/** Contact resistance of the rocker and toggle switches of the library, ohms. */
const CONTACT = 0.01;
/** Contact resistance of the push button and of the reed switch, ohms. */
const BUTTON = 0.1;

/** The 5 V relay of the library: coil 69,4 Ω and 50 mH, pulls in at 3,75 V, drops out at 0,5 V; contacts 50 mΩ. */
const RELAY = { coil: 69.4, inductance: 0.05, pickup: 3.75 / 69.4, dropout: 0.5 / 69.4, contact: 0.05 };
/** Collector-emitter voltage of the saturated 2N3904 at some tens of milliamperes (typical; the data sheet gives at most 0,3 V at 50 mA). */
const SATURATION = 0.15;
/** The active buzzer of the library: 30 mA at 5 V, sounds from 3 V. */
const BUZZER = 5 / 0.03;
/** Thyristors of the library in conduction: a threshold of 1 V and a slope resistance of 30 mΩ; the gate is a diode behind 30 Ω. */
const THYRISTOR = { threshold: 1, slope: 0.03, gateResistance: 30, gate: { is: 1e-12, n: 1, rs: 0 } satisfies Junction };
/** Input LED of the PC817 of the library: 1,2 V at 20 mA. */
const OPTO_LED = ratedJunction(1.2, 0.02, 2, 2);
/** Resistance of the 10 kΩ NTC of the library (β = 3977 K). */
const ntcResistance = (celsius: number): number => 10_000 * Math.exp(3977 * (1 / (celsius + 273.15) - 1 / 298.15));

/* ------------------------------------------------------------------ the 130 motor (hand calculations) */

/**
 * The DC motor of the library (Mabuchi FA-130RA-2270) by the three operating points of its data
 * sheet at 1,5 V - no load 9100 rev/min and 0,20 A, stall 2,55 mN·m and 2,20 A:
 *   R = 1,5 V / 2,20 A = 0,68 Ω,  k_t = 2,55 mN·m / (2,20 − 0,20) A,  T_s = k_t · 0,20 A,
 *   k_e = (1,5 V − 0,20 A · R) / (9100 rev/min · 2π / 60)
 */
const MOTOR = { resistance: 0.68, torque: 1.275e-3, emf: 1.4313e-3, friction: 2.55e-4, inertia: 1e-7, inductance: 2e-3 };

/** Steady state of the motor on a source with a series resistance: V = I·(R_s + R) + k_e·ω, k_t·I = T_s + T_yük. */
function running(voltage: number, series: number, load = 0): { current: number; speed: number } {
  const current = (MOTOR.friction + load) / MOTOR.torque;
  return { current, speed: (voltage - current * (series + MOTOR.resistance)) / MOTOR.emf };
}

/**
 * Start of the motor from rest on a source with a series resistance. With the friction torque
 * acting from the first moment the two equations are linear:
 *   L·i' = V − R·i − k_e·ω,   J·ω' = k_t·i − T_s   =>   i'' + (R/L)·i' + (k_e·k_t / (L·J))·(i − I₀) = 0
 * with i(0) = 0 and i'(0) = V / L. The current is I₀ + C₁·e^(s₁·t) + C₂·e^(s₂·t).
 */
function startUp(voltage: number, series: number): { current: (time: number) => number; peakTime: number; peak: number } {
  const total = series + MOTOR.resistance;
  const damping = total / MOTOR.inductance;
  const stiffness = (MOTOR.emf * MOTOR.torque) / (MOTOR.inductance * MOTOR.inertia);
  const root = Math.sqrt(damping * damping - 4 * stiffness);
  const slow = (-damping + root) / 2;
  const fast = (-damping - root) / 2;
  const idle = MOTOR.friction / MOTOR.torque;
  const c1 = (voltage / MOTOR.inductance + fast * idle) / (slow - fast);
  const c2 = -idle - c1;
  const current = (time: number): number => idle + c1 * Math.exp(slow * time) + c2 * Math.exp(fast * time);
  // i' = 0:  e^((s₁ − s₂)·t) = −s₂·C₂ / (s₁·C₁)
  const peakTime = Math.log((-fast * c2) / (slow * c1)) / (slow - fast);
  return { current, peakTime, peak: current(peakTime) };
}

/** 3 A Schottky diode of the expansion library (1N5822): pin p1 is the cathode, p2 the anode. */
const powerSchottky = (): PartSpec => other('ntc.dsc.1n582x.do-201ad');
const POWER_SCHOTTKY: Junction = { is: 1.1953388007395354e-8, n: 1.05, rs: 0 };

/** On-resistance of the IRLZ44N of the library at a gate voltage: channel 1 / (K·(V_GS − V_T)) with K = 60 A/V², plus 18 mΩ of the leads. */
const mosfetOn = (gate: number): number => 1 / (60 * (gate - 1.5)) + 0.018;

export const MOTOR_ROLE: CircuitRecipe[] = [
  {
    id: 'dc-motor-anahtarla-calistirma',
    title: 'DC Motoru Anahtarla Çalıştırma',
    category: CATEGORY,
    level: 1,
    topics: ['dc motor', 'anahtar', 'zıt emk', 'boşta akım', 'devir sayısı'],
    summary: 'Bir kalem pil ve bir anahtarla çalışan DC motor: boşta 0,2 A çeker ve dakikada yaklaşık 8900 devir yapar.',
    explanation: [
      'Fırçalı DC motorun sargısından akım geçince mil döner. Dönen sargıda, uygulanan gerilime karşı koyan bir gerilim oluşur: zıt elektromotor kuvvet (zıt EMK). Bu gerilim hızla doğru orantılıdır; motor, zıt EMK pil gerilimine yaklaşana kadar hızlanır.',
      'Boşta dönen motor yalnızca kendi sürtünmesini yenecek kadar akım çeker (bu motorda 0,2 A). Hız, pil geriliminden sargı direncindeki küçük düşüm çıkarılıp zıt EMK sabitine bölünerek bulunur: ω = (V − I · R) / k_e.',
      'Buradaki motor, hobi devrelerinde en çok kullanılan 130 tipi motordur; sabitleri üreticinin veri sayfasındaki değerlerden alınmıştır (1,5 V’ta boşta 9100 devir/dakika).',
    ],
    tryIt: ['Anahtarı kapatın: mil dönmeye başlar.', 'Motorun “Mil yükü” değerini 0,59 mN·m yapın: hız düşer, akım 0,66 A’e çıkar.'],
    parts: { BT1: batteryAA(), SW1: rocker(), M1: motor() },
    nets: { ARTI: ['BT1.pos', 'SW1.p1'], MOTOR: ['SW1.p2', 'M1.pos'], EKSI: ['BT1.neg', 'M1.neg'] },
    ground: 'BT1.neg',
    analysis: { type: 'interactive' },
    checks: (() => {
      const closed = when('anahtar kapalıyken', { SW1: { closed: true } });
      const open = when('anahtar açıkken', { SW1: { closed: false } });
      const state = running(1.5, RA + CONTACT);
      return [
        amp('Motor akımı', 'M1.pos', 0, 'devre açık', { ...open, tolerance: 1e-6, absolute: true }),
        reports('Motor hızı', 'M1', 'motorSpeed', 0, 'akım yok: mil durur', { ...open, tolerance: 1e-6, absolute: true }),
        amp('Motor akımı', 'M1.pos', state.current, 'boşta akım: I₀ = T_sürtünme / k_t = 0,2 A', { ...closed, tolerance: 0.001 }),
        reports('Motor hızı (rad/s)', 'M1', 'motorSpeed', state.speed, 'ω = (V − I₀ · (R_pil + R_motor)) / k_e', { ...closed, tolerance: 0.001 }),
        volt('Motor uçlarındaki gerilim', 'M1.pos', 1.5 - state.current * (RA + CONTACT), 'V = 1,5 V − I₀ · R_pil', { ...closed, tolerance: 0.001 }),
      ];
    })(),
  },
  {
    id: 'dc-motor-yon-degistirme',
    title: 'DC Motorun Dönüş Yönünü Değiştirme',
    category: CATEGORY,
    level: 2,
    topics: ['dc motor', 'yön değiştirme', 'kutup değiştirme', 'h köprüsü', 'frenleme', 'anahtar'],
    summary: 'İki konumlu iki anahtar motorun uçlarını artıya ya da eksiye bağlar: ileri, geri ve fren.',
    explanation: [
      'DC motorun dönüş yönü, uçlarına uygulanan gerilimin yönüne bağlıdır. Motorun her ucu, iki konumlu bir anahtarla ya artı ya da eksi hatta bağlanır. Uçlar farklı hatlardaysa motor döner; anahtarların ikisi de çevrilince gerilimin yönü ve dönüş yönü değişir.',
      'İki uç aynı hatta bağlandığında motorun uçları kısa devre olur. Dönmekte olan motor o anda üreteç gibi çalışır, kısa devre akımı mili frenler ve motor hemen durur: buna dinamik frenleme denir.',
      'Dört anahtarın transistörlerle yapıldığı düzene H köprüsü adı verilir; motor sürücü tümdevrelerinin (L293D, L298N) içinde bu devre vardır.',
    ],
    tryIt: ['SW1 ve SW2’yi ayrı ayrı çevirerek dört durumu deneyin.'],
    parts: { BT1: batteryAA(), SW1: toggle('1'), SW2: toggle('3'), M1: motor() },
    nets: { ARTI: ['BT1.pos', 'SW1.p1', 'SW2.p1'], EKSI: ['BT1.neg', 'SW1.p3', 'SW2.p3'], A: ['SW1.p2', 'M1.pos'], B: ['SW2.p2', 'M1.neg'] },
    ground: 'BT1.neg',
    analysis: { type: 'interactive' },
    checks: (() => {
      const forward = when('SW1 artıda, SW2 eksideyken', { SW1: { position: '1' }, SW2: { position: '3' } });
      const backward = when('SW1 ekside, SW2 artıdayken', { SW1: { position: '3' }, SW2: { position: '1' } });
      const braked = when('iki anahtar da artıdayken', { SW1: { position: '1' }, SW2: { position: '1' } });
      const state = running(1.5, RA + 2 * CONTACT);
      return [
        reports('Motor hızı', 'M1', 'motorSpeed', state.speed, 'ileri: ω = (V − I₀ · R_toplam) / k_e', { ...forward, tolerance: 0.001 }),
        volt('Motor gerilimi (M+ − M−)', 'M1.pos', 1.5 - state.current * (RA + 2 * CONTACT), 'V ≈ +1,47 V', { ...forward, minus: 'M1.neg', tolerance: 0.001 }),
        reports('Motor hızı', 'M1', 'motorSpeed', -state.speed, 'geri: gerilimin yönü değişti', { ...backward, tolerance: 0.001 }),
        volt('Motor gerilimi (M+ − M−)', 'M1.pos', -(1.5 - state.current * (RA + 2 * CONTACT)), 'V ≈ −1,47 V', { ...backward, minus: 'M1.neg', tolerance: 0.001 }),
        reports('Motor hızı', 'M1', 'motorSpeed', 0, 'uçlar aynı hatta: gerilim yok', { ...braked, tolerance: 1e-6, absolute: true }),
        amp('Motor akımı', 'M1.pos', 0, 'uçlar arasında gerilim yok', { ...braked, tolerance: 1e-6, absolute: true }),
      ];
    })(),
  },
  {
    id: 'dc-motor-yuk-ve-akim',
    title: 'DC Motorda Yük, Akım ve Hız',
    category: CATEGORY,
    level: 2,
    topics: ['dc motor', 'yük torku', 'kilitli rotor', 'motor akımı', 'verim', 'veri sayfası'],
    summary: 'Mile uygulanan yük arttıkça motor yavaşlar ve daha çok akım çeker; mil tutulursa akım 2,2 A’e çıkar.',
    explanation: [
      'DC motorun ürettiği tork akımla doğru orantılıdır: T = k_t · I. Mile yük bindikçe motor yavaşlar, zıt EMK küçülür ve akım yükü karşılayacak kadar artar. Akım ile tork, hız ile tork arasındaki ilişki doğrusaldır.',
      'Bu motorun veri sayfasına göre 1,5 V’ta boşta akım 0,20 A ve hız 9100 devir/dakikadır; en yüksek verim 0,59 mN·m yükte (6990 devir/dakika, 0,66 A) elde edilir. Mil tutulup döndürülmezse (kilitli rotor) zıt EMK sıfır olur ve akımı yalnızca sargı direnci sınırlar: I = V / R = 2,2 A.',
      'Kilitli rotor akımı boşta akımın on katından fazladır. Motor sürücüleri, sigortalar ve besleme kaynağı bu akıma göre seçilir; uzun süre kilitli kalan motor aşırı ısınır.',
    ],
    tryIt: ['Motorun “Mil yükü” değerini 0’dan 3 mN·m’ye adım adım artırın; güç kaynağının göstergesinden akımı izleyin.'],
    parts: { PS1: supply(1.5, 3), M1: motor() },
    nets: { ARTI: ['PS1.pos', 'M1.pos'], EKSI: ['PS1.neg', 'M1.neg'] },
    ground: 'PS1.neg',
    analysis: { type: 'interactive' },
    checks: (() => {
      const loaded = (millinewtonMetres: number) => when(`mil yükü ${String(millinewtonMetres).replace('.', ',')} mN·m iken`, { M1: { loadTorque: millinewtonMetres / 1000 } });
      const rpm = (speed: number): number => (speed * 60) / (2 * Math.PI);
      const free = running(1.5, 0);
      const efficient = running(1.5, 0, 0.59e-3);
      const heavy = running(1.5, 0, 2e-3);
      return [
        amp('Motor akımı', 'M1.pos', free.current, 'boşta: I₀ = 0,20 A (veri sayfası)', { ...loaded(0), tolerance: 0.001 }),
        reports('Devir sayısı (devir/dakika)', 'M1', 'rpm', rpm(free.speed), 'ω = (V − I₀ · R) / k_e → 9100 devir/dakika (veri sayfası)', { ...loaded(0), tolerance: 0.001 }),
        amp('Motor akımı', 'M1.pos', efficient.current, 'I = (T_yük + T_sürtünme) / k_t = 0,66 A (veri sayfası)', { ...loaded(0.59), tolerance: 0.001 }),
        reports('Devir sayısı (devir/dakika)', 'M1', 'rpm', rpm(efficient.speed), 'ω = (V − I · R) / k_e ≈ 7000 devir/dakika (veri sayfası: 6990)', { ...loaded(0.59), tolerance: 0.001 }),
        amp('Motor akımı', 'M1.pos', heavy.current, 'I = (2 mN·m + 0,255 mN·m) / k_t', { ...loaded(2), tolerance: 0.001 }),
        reports('Devir sayısı (devir/dakika)', 'M1', 'rpm', rpm(heavy.speed), 'ω = (V − I · R) / k_e', { ...loaded(2), tolerance: 0.001 }),
        amp('Motor akımı', 'M1.pos', 1.5 / MOTOR.resistance, 'kilitli rotor: I = V / R = 2,2 A (veri sayfası: 2,20 A)', { ...loaded(3), tolerance: 0.003 }),
        reports('Mil kilitli', 'M1', 'stalled', true, 'yük, motorun en büyük torkundan (2,55 mN·m) fazla', loaded(3)),
      ];
    })(),
  },
  {
    id: 'dc-motor-kalkis-akimi',
    title: 'DC Motorun Kalkış Akımı',
    category: CATEGORY,
    level: 3,
    topics: ['dc motor', 'kalkış akımı', 'geçici durum', 'zıt emk', 'pil iç direnci', 'gerilim çökmesi'],
    summary: 'Duran motor ilk anda boşta akımının yaklaşık sekiz katını çeker; hızlandıkça akım 0,2 A’e iner.',
    explanation: [
      'Motor dururken zıt EMK yoktur; gerilim uygulandığı anda akımı yalnızca sargının direnci ve endüktansı sınırlar. Akım birkaç milisaniyede tepe değerine çıkar. Mil hızlandıkça zıt EMK büyür ve akım boşta değerine (0,2 A) iner.',
      'Kalkış akımı pilin iç direncinde gerilim düşürür: motor uçlarındaki gerilim bir an için 1,5 V’tan yaklaşık 1,2 V’a çöker. Aynı pilden beslenen bir mikrodenetleyici bu yüzden motor çalışırken sıfırlanabilir; motorlar çoğu zaman ayrı bir kaynaktan ya da büyük bir kondansatörle desteklenerek beslenir.',
      'Kalkış süresini rotorun eylemsizliği belirler. Bu değer veri sayfasında verilmediği için modeldeki eylemsizlik bir tahmindir; süreler yaklaşıktır, tepe akımı ise sargı değerlerine bağlıdır.',
    ],
    tryIt: ['Geçici durum analizini çalıştırın; osiloskopta motor geriliminin ilk 10 ms içinde çöküp toparlandığını izleyin.'],
    parts: { BT1: batteryAA(), SW1: rocker(true), M1: motor() },
    nets: { ARTI: ['BT1.pos', 'SW1.p1'], MOTOR: ['SW1.p2', 'M1.pos'], EKSI: ['BT1.neg', 'M1.neg'] },
    ground: 'BT1.neg',
    analysis: { type: 'transient', stopTime: 0.5, timeStep: 0.0002, start: 'zero-state' },
    instruments: { oscilloscope: ['M1.pos'] },
    checks: (() => {
      const series = RA + CONTACT;
      const start = startUp(1.5, series);
      const steady = running(1.5, series);
      return [
        extreme('Motor geriliminin en düşük değeri', 'min', 'M1.pos', 1.5 - series * start.peak, 'V = 1,5 V − R_pil · I_tepe; I_tepe ≈ 1,6 A', { tolerance: 0.01 }),
        amp('Motor akımı, t = 10 ms (tepe dolayı)', 'M1.pos', start.current(0.01), 'i(t) = I₀ + C₁·e^(s₁·t) + C₂·e^(s₂·t); tepe: i′ = 0 → t ≈ 9 ms', { at: 0.01, tolerance: 0.01 }),
        amp('Motor akımı, t = 50 ms', 'M1.pos', start.current(0.05), 'akım, mil hızlandıkça üstel olarak iner', { at: 0.05, tolerance: 0.02 }),
        amp('Motor akımı, t = 100 ms', 'M1.pos', start.current(0.1), 'yavaş kök: s₁ ≈ −23 1/s (zaman sabiti ≈ 44 ms)', { at: 0.1, tolerance: 0.02 }),
        amp('Motor akımı, kararlı durum', 'M1.pos', steady.current, 'I₀ = 0,2 A', { tolerance: 0.005 }),
        reports('Motor hızı, kararlı durum (rad/s)', 'M1', 'motorSpeed', steady.speed, 'ω = (V − I₀ · R_toplam) / k_e', { tolerance: 0.005 }),
      ];
    })(),
  },
  {
    id: 'mosfet-motor-surucu',
    title: 'MOSFET ile DC Motor Sürme',
    category: CATEGORY,
    level: 2,
    topics: ['dc motor', 'mosfet', 'motor sürücü', 'serbest geçiş diyodu', 'alt taraf anahtarı', 'irlz44n'],
    summary: 'Buton MOSFET’in kapısını sürer, MOSFET motoru anahtarlar; diyot, motor kapanırken oluşan gerilimi söndürür.',
    explanation: [
      'Küçük bir buton ya da mikrodenetleyici bacağı motor akımını taşıyamaz: bu motor kalkışta 2 A’den fazla çeker. Akımı MOSFET taşır; buton yalnızca kapıyı sürer ve üzerinden mikroamperler geçer. Lojik seviyeli IRLZ44N, 3 V’luk kapı geriliminde 0,03 Ω’luk bir anahtar gibidir.',
      'Motorun sargısı bir bobindir. MOSFET kapandığında sargı akımı bir anda kesilemez; akacak yol bulamazsa savak geriliminde yüzlerce voltluk bir sıçrama oluşur ve MOSFET’i bozabilir. Motora ters paralel bağlanan D1 (serbest geçiş diyodu) bu akıma yol verir: sargı akımı diyot üzerinden dolanarak söner.',
      'R1, buton bırakıldığında kapı yükünü boşaltan aşağı çekme direncidir.',
    ],
    tryIt: ['Etkileşimli simülasyonda butona basın: motor döner. Savak–kaynak gerilimini ölçün: yalnızca birkaç milivolt.'],
    parts: { BT1: batteryAA(), BT2: batteryAA(), SW1: button(), R1: r(100_000), Q1: nmos(), D1: schottky(), M1: motor() },
    nets: {
      ARTI: ['BT1.pos', 'SW1.p1', 'M1.pos', 'D1.cathode'],
      ORTA: ['BT1.neg', 'BT2.pos'],
      KAPI: ['SW1.p3', 'R1.1', 'Q1.g'],
      SAVAK: ['M1.neg', 'D1.anode', 'Q1.d'],
      EKSI: ['BT2.neg', 'R1.2', 'Q1.s'],
    },
    ground: 'BT2.neg',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    analysis: { type: 'interactive' },
    checks: (() => {
      const pressed = when('butona basılıyken', { SW1: { pressed: true } });
      const released = when('buton bırakılmışken', { SW1: { pressed: false } });
      const idle = MOTOR.friction / MOTOR.torque;
      const on = mosfetOn(3 - idle * 2 * RA);
      const state = running(3, 2 * RA + on);
      return [
        amp('Motor akımı', 'M1.pos', 0, 'V_GS = 0: MOSFET kesimde', { ...released, tolerance: 1e-5, absolute: true }),
        reports('Motor hızı', 'M1', 'motorSpeed', 0, 'motor duruyor', { ...released, tolerance: 1e-3, absolute: true }),
        amp('Motor akımı', 'M1.pos', state.current, 'boşta akım: I₀ = 0,2 A', { ...pressed, tolerance: 0.001 }),
        volt('Savak–kaynak gerilimi', 'Q1.d', state.current * on, 'V_DS = I₀ · R_DS(açık) ≈ 0,2 A · 0,03 Ω = 6 mV', { ...pressed, tolerance: 0.001, absolute: true }),
        reports('Motor hızı (rad/s)', 'M1', 'motorSpeed', state.speed, 'ω = (3 V − I₀ · (R_pil + R_DS + R_motor)) / k_e', { ...pressed, tolerance: 0.001 }),
        amp('Kapı akımı', 'Q1.g', 0, 'kapı yalıtılmıştır: buton yalnızca R1 akımını (30 µA) taşır', { ...pressed, tolerance: 1e-8, absolute: true }),
      ];
    })(),
  },
  {
    id: 'pwm-ile-motor-hiz-kontrolu',
    title: 'PWM ile Motor Hız Kontrolü',
    category: CATEGORY,
    level: 3,
    topics: ['pwm', 'darbe genişlik modülasyonu', 'dc motor', 'hız kontrolü', 'mosfet', 'serbest geçiş diyodu', 'görev oranı'],
    summary: 'MOSFET saniyede 2000 kez açılıp kapanır; yarı sürede açık kalınca motor ortalama gerilimin yarısını görür.',
    explanation: [
      'Motorun hızını ayarlamanın en verimli yolu gerilimi düşürmek değil, tam gerilimi hızlıca açıp kapamaktır. MOSFET ya tam iletimde ya da tam kesimdedir; iki durumda da üzerinde güç harcanmaz. Açık kalma süresinin periyoda oranına görev oranı (D) denir.',
      'Sargının endüktansı akımı düzgünleştirir: MOSFET kapalıyken akım serbest geçiş diyodu üzerinden dolanmayı sürdürür. Motor, uçlarındaki gerilimin ortalamasını hisseder: V_ort ≈ D · V_besleme − (1 − D) · V_diyot. Rotorun eylemsizliği de hızı düzgün tutar.',
      'Burada görev oranı %50’dir; motor 3 V’ta boşta yaptığı hızın yarısından biraz azına oturur. Aradaki fark, kapalı sürede diyot üzerinde düşen gerilimden gelir. Diyot, motorun kalkış akımını taşıyabilmesi için 3 A’lik seçilmiştir (1N5822).',
    ],
    tryIt: ['Geçici durum analizini çalıştırın; osiloskopta savak geriliminin kare dalga olduğunu, motorun ise sabit hızda döndüğünü görün.', 'Fonksiyon üretecinin frekansını 200 Hz’e indirin: akım kesintili hale gelir ve hız değişir.'],
    parts: { BT1: batteryAA(), BT2: batteryAA(), FG1: generator('square', 2, '1000', 2.5, 2.5), R1: r(100_000), Q1: nmos(), D1: powerSchottky(), M1: motor() },
    nets: {
      ARTI: ['BT1.pos', 'M1.pos', 'D1.p1'],
      ORTA: ['BT1.neg', 'BT2.pos'],
      KAPI: ['FG1.out', 'R1.1', 'Q1.g'],
      SAVAK: ['M1.neg', 'D1.p2', 'Q1.d'],
      EKSI: ['BT2.neg', 'FG1.gnd', 'R1.2', 'Q1.s'],
    },
    ground: 'BT2.neg',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    analysis: { type: 'transient', stopTime: 0.2, timeStep: 0.00005, start: 'zero-state' },
    instruments: { oscilloscope: ['Q1.d', 'Q1.g'] },
    checks: (() => {
      const idle = MOTOR.friction / MOTOR.torque;
      const duty = 0.5;
      // Kapı 5 V·R1/(R1 + 50 Ω) ile sürülür.
      const on = mosfetOn(5);
      const diodeDrop = junctionVoltage(idle, POWER_SCHOTTKY);
      // Ortalama tork sürtünmeyi karşılar: ortalama akım I₀. Ortalama gerilim: D·(V − I₀·(R_pil + R_DS)) − (1 − D)·V_D.
      const average = duty * (3 - idle * (2 * RA + on)) - (1 - duty) * diodeDrop;
      const speed = (average - idle * MOTOR.resistance) / MOTOR.emf;
      return [
        reports('Motor hızı (rad/s)', 'M1', 'motorSpeed', speed, 'ω = (D · V_açık − (1 − D) · V_diyot − I₀ · R) / k_e', { tolerance: 0.03 }),
        extreme('Savak geriliminin en yüksek değeri', 'max', 'Q1.d', 3 + diodeDrop, 'kapalıyken: V_besleme + V_diyot', { from: 0.18, tolerance: 0.03 }),
        extreme('Savak geriliminin en düşük değeri', 'min', 'Q1.d', idle * on, 'açıkken: I · R_DS(açık) ≈ 0', { from: 0.18, tolerance: 0.02, absolute: true }),
      ];
    })(),
  },
  {
    id: 'role-ile-yuk-anahtarlama',
    title: 'Röle ile Yük Anahtarlama',
    category: CATEGORY,
    level: 1,
    topics: ['röle', 'bobin', 'kontak', 'normalde açık', 'normalde kapalı', 'yalıtım'],
    summary: 'Bobine gerilim verilince röle çeker: ortak uç normalde kapalı kontaktan ayrılıp normalde açık kontağa bağlanır.',
    explanation: [
      'Röle, elektromıknatısla çalışan bir anahtardır. Bobinden akım geçince oluşan manyetik alan paleti çeker ve kontakların konumunu değiştirir. Bobin devresi ile kontak devresi arasında elektriksel bağlantı yoktur: küçük bir akımla, başka bir gerilimde çalışan büyük bir yük anahtarlanabilir.',
      'Kontakların üç ucu vardır: ortak (COM), normalde kapalı (NK) ve normalde açık (NA). Röle çekmemişken COM–NK kapalıdır ve yeşil LED yanar; çektiğinde COM–NA kapanır ve kırmızı LED yanar.',
      'Bu röle 3,75 V’ta çeker, gerilim 0,5 V’un altına inince bırakır; 5 V’ta bobinden 72 mA geçer. D1, anahtar açılırken bobinde oluşan gerilim sıçramasını söndüren serbest geçiş diyodudur.',
    ],
    tryIt: ['Anahtarı kapatıp açın: LED’lerin yer değiştirdiğini ve rölenin 3 boyutlu modelinde kontağın hareketini izleyin.', 'Güç kaynağının gerilimini 5 V’tan aşağı doğru azaltın: röle 0,5 V’a kadar çekili kalır (histerezis).'],
    parts: { PS1: supply(5), SW1: rocker(), K1: relay(), D1: diode(), R1: r(220), D2: led('green'), R2: r(220), D3: led('red') },
    nets: {
      ARTI: ['PS1.pos', 'SW1.p1', 'K1.com'],
      BOBIN: ['SW1.p2', 'K1.coil1', 'D1.cathode'],
      NK: ['K1.nc', 'R1.1'],
      YESIL: ['R1.2', 'D2.anode'],
      NA: ['K1.no', 'R2.1'],
      KIRMIZI: ['R2.2', 'D3.anode'],
      EKSI: ['PS1.neg', 'K1.coil2', 'D1.anode', 'D2.cathode', 'D3.cathode'],
    },
    ground: 'PS1.neg',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    analysis: { type: 'interactive' },
    checks: (() => {
      const closed = when('anahtar kapalıyken', { SW1: { closed: true } });
      const open = when('anahtar açıkken', { SW1: { closed: false } });
      return [
        reports('Röle çekili', 'K1', 'energized', false, 'bobinde akım yok', open),
        amp('Yeşil LED akımı (NK kontak)', 'D2.anode', junctionLoopCurrent(5, 220 + RELAY.contact, LED_JUNCTION.green), 'I = (5 V − V_LED) / R1', { ...open, tolerance: 0.001 }),
        amp('Kırmızı LED akımı (NA kontak)', 'D3.anode', 0, 'NA kontak açık', { ...open, tolerance: 1e-6, absolute: true }),
        amp('Bobin akımı', 'K1.coil1', 5 / (RELAY.coil + CONTACT), 'I = 5 V / 69,4 Ω = 72 mA', { ...closed, tolerance: 0.001 }),
        reports('Röle çekili', 'K1', 'energized', true, 'bobin gerilimi 5 V > çekme gerilimi 3,75 V', closed),
        amp('Kırmızı LED akımı (NA kontak)', 'D3.anode', junctionLoopCurrent(5, 220 + RELAY.contact, LED_JUNCTION.red), 'I = (5 V − V_LED) / R2', { ...closed, tolerance: 0.001 }),
        amp('Yeşil LED akımı (NK kontak)', 'D2.anode', 0, 'NK kontak açıldı', { ...closed, tolerance: 1e-6, absolute: true }),
      ];
    })(),
  },
  {
    id: 'role-transistorlu-surucu',
    title: 'Transistörle Röle Sürme',
    category: CATEGORY,
    level: 2,
    topics: ['röle', 'transistör', 'röle sürücü', 'serbest geçiş diyodu', 'buzzer', 'doyum'],
    summary: 'Butondan geçen 2 mA’lik beyz akımı, transistör üzerinden rölenin 70 mA’lik bobinini sürer; röle de buzzer’ı çalıştırır.',
    explanation: [
      'Rölenin bobini 72 mA çeker; küçük bir buton, bir sensör çıkışı ya da mikrodenetleyici bacağı bu akımı veremez. Araya bir transistör konur: beyzden geçen küçük akım, bobin akımını anahtarlar. R1 beyz akımını 2 mA dolayında tutar; bu, transistörü doyuma sokmak için gerekenden (72 mA / 150 ≈ 0,5 mA) birkaç kat fazladır.',
      'Transistör kesime girdiğinde bobin akımı bir anda sıfırlanamaz. D1 olmasaydı bobin, akımını sürdürebilmek için kolektörde yüzlerce voltluk bir gerilim üretir ve transistörü bozardı. Serbest geçiş diyodu bu akıma kısa bir yol açar; gerilim besleme geriliminin yalnızca 0,7 V üstüne çıkar.',
      'R2, buton bırakıldığında beyzi toprağa çekerek transistörün kesimde kalmasını sağlar.',
    ],
    tryIt: ['Butona basın: röle çeker ve buzzer öter.', 'R1’i 22 kΩ yapın: beyz akımı yetmez, transistör doyuma giremez ve röle çekmez.'],
    parts: { PS1: supply(5), SW1: button(), R1: r(2200), R2: r(10_000), Q1: npn(), K1: relay(), D1: diode(), BZ1: buzzer() },
    nets: {
      ARTI: ['PS1.pos', 'SW1.p1', 'K1.coil1', 'D1.cathode', 'K1.com'],
      SURME: ['SW1.p3', 'R1.1'],
      BEYZ: ['R1.2', 'R2.1', 'Q1.b'],
      KOLEKTOR: ['Q1.c', 'K1.coil2', 'D1.anode'],
      YUK: ['K1.no', 'BZ1.pos'],
      EKSI: ['PS1.neg', 'R2.2', 'Q1.e', 'BZ1.neg'],
    },
    ground: 'PS1.neg',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    analysis: { type: 'interactive' },
    checks: (() => {
      const pressed = when('butona basılıyken', { SW1: { pressed: true } });
      const released = when('buton bırakılmışken', { SW1: { pressed: false } });
      return [
        reports('Röle çekili', 'K1', 'energized', false, 'transistör kesimde', released),
        reports('Buzzer ötüyor', 'BZ1', 'sounding', false, 'NA kontak açık', released),
        amp('Beyz akımı', 'Q1.b', (5 - 0.78) / 2200 - 0.78 / 10_000, 'I_B = (5 V − V_BE) / R1 − V_BE / R2 ≈ 1,8 mA', { ...pressed, tolerance: 0.03 }),
        amp('Bobin akımı', 'K1.coil1', (5 - SATURATION) / RELAY.coil, 'I = (5 V − V_CE(doyum)) / 69,4 Ω ≈ 70 mA', { ...pressed, tolerance: 0.02 }),
        volt('Kolektör gerilimi', 'Q1.c', SATURATION, 'doyum: V_CE ≈ 0,15 V (2N3904 veri sayfası: 50 mA’de en çok 0,3 V)', { ...pressed, tolerance: 0.1, absolute: true }),
        reports('Röle çekili', 'K1', 'energized', true, 'bobin gerilimi ≈ 4,9 V > 3,75 V', pressed),
        amp('Buzzer akımı', 'BZ1.pos', 5 / (BUZZER + RELAY.contact), 'I = 5 V / 167 Ω = 30 mA', { ...pressed, tolerance: 0.001 }),
        reports('Buzzer ötüyor', 'BZ1', 'sounding', true, 'buzzer gerilimi 5 V ≥ 3 V', pressed),
      ];
    })(),
  },
  {
    id: 'role-muhurleme-devresi',
    title: 'Röle Mühürleme (Start–Stop) Devresi',
    category: CATEGORY,
    level: 3,
    topics: ['röle', 'mühürleme', 'start stop', 'kendini tutma', 'bellek', 'kumanda devresi'],
    summary: 'START’a bir kez basmak yeter: röle kendi kontağı üzerinden beslenmeyi sürdürür, STOP’a basılana kadar çekili kalır.',
    explanation: [
      'Endüstriyel kumandanın temel devresidir. START butonu transistörün beyzine akım verir, röle çeker ve normalde açık kontağı START butonuna paralel bir yol oluşturur. Buton bırakılsa bile beyz akımı artık bu kontaktan gelir: röle kendini “mühürler”.',
      'STOP butonu beyzi toprağa bağlar. Beyz akımı kesilince transistör kesime girer, röle bırakır ve mühürleme kontağı açılır; STOP bırakıldığında devre başlangıç durumuna dönmüştür. Enerji kesilip geri geldiğinde de röle kendiliğinden çekmez; bu özellik makinelerin beklenmedik biçimde yeniden çalışmasını önler.',
      'Devre tek bitlik bir bellektir: son basılan butonu hatırlar. Yeşil LED, mühürleme hattından beslenen yükü temsil eder.',
    ],
    tryIt: ['Etkileşimli simülasyonda START’a (SW1) basıp bırakın: LED yanık kalır.', 'STOP’a (SW2) basın: röle bırakır ve LED söner.'],
    parts: { PS1: supply(5), SW1: button(), SW2: button(), R1: r(2200), R2: r(10_000), Q1: npn(), K1: relay(), D1: diode(), R3: r(330), D2: led('green') },
    nets: {
      ARTI: ['PS1.pos', 'SW1.p1', 'K1.coil1', 'D1.cathode', 'K1.com'],
      MUHUR: ['SW1.p3', 'K1.no', 'R1.1', 'R3.1'],
      BEYZ: ['R1.2', 'R2.1', 'Q1.b', 'SW2.p1'],
      KOLEKTOR: ['Q1.c', 'K1.coil2', 'D1.anode'],
      LED: ['R3.2', 'D2.anode'],
      EKSI: ['PS1.neg', 'R2.2', 'Q1.e', 'SW2.p3', 'D2.cathode'],
    },
    ground: 'PS1.neg',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    analysis: { type: 'interactive' },
    checks: (() => {
      const started = sequence('START’a basılıp bırakıldıktan sonra', 0.12, 0.0001, [act(0.02, { SW1: { pressed: true } }), act(0.06, { SW1: { pressed: false } })]);
      const stopped = sequence('ardından STOP’a basılıp bırakıldıktan sonra', 0.2, 0.0001, [
        act(0.02, { SW1: { pressed: true } }),
        act(0.06, { SW1: { pressed: false } }),
        act(0.1, { SW2: { pressed: true } }),
        act(0.14, { SW2: { pressed: false } }),
      ]);
      const ledCurrent = junctionLoopCurrent(5, 330 + RELAY.contact, LED_JUNCTION.green);
      return [
        reports('Röle çekili', 'K1', 'energized', false, 'başlangıçta beyz akımı yok', when('hiçbir butona basılmamışken', {})),
        amp('LED akımı', 'D2.anode', 0, 'mühürleme hattında gerilim yok', { ...when('hiçbir butona basılmamışken', {}), tolerance: 1e-6, absolute: true }),
        reports('Röle çekili', 'K1', 'energized', true, 'beyz akımı kendi NA kontağından gelir', started),
        volt('Mühürleme hattı gerilimi', 'R1.1', 5, 'NA kontak kapalı: hat besleme gerilimindedir', { ...started, tolerance: 0.002 }),
        amp('LED akımı', 'D2.anode', ledCurrent, 'I = (5 V − V_LED) / R3', { ...started, tolerance: 0.002 }),
        amp('Bobin akımı', 'K1.coil1', (5 - SATURATION) / RELAY.coil, 'I = (5 V − V_CE(doyum)) / 69,4 Ω', { ...started, tolerance: 0.02 }),
        reports('Röle çekili', 'K1', 'energized', false, 'STOP beyzi toprağa bağladı; kontak açıldı', stopped),
        amp('LED akımı', 'D2.anode', 0, 'mühür bozuldu', { ...stopped, tolerance: 1e-6, absolute: true }),
      ];
    })(),
  },
  {
    id: 'role-serbest-gecis-diyodu',
    title: 'Serbest Geçiş Diyodu ve Rölenin Gecikmeleri',
    category: CATEGORY,
    level: 3,
    topics: ['röle', 'serbest geçiş diyodu', 'endüktif yük', 'zaman sabiti', 'çekme gecikmesi', 'bırakma gecikmesi', 'mosfet'],
    summary: 'Bobin akımı L/R zaman sabitiyle yükselir ve diyot üzerinden söner: röle 1 ms’de çeker, yaklaşık 1,1 ms’de bırakır.',
    explanation: [
      'Bobin bir endüktanstır; akımı aniden değişemez. MOSFET iletime geçince akım τ = L / R = 50 mH / 69,4 Ω = 0,72 ms zaman sabitiyle yükselir. Röle, akım çekme değerine (54 mA) ulaştığında, yani yaklaşık 1 ms sonra çeker.',
      'MOSFET kesime girdiğinde bobin akımı serbest geçiş diyodu üzerinden dolanır. Savak gerilimi besleme geriliminin yalnızca bir diyot düşümü üstüne çıkar: 5,7 V. Akım, bobin direncinde ve diyotta harcanarak söner; bırakma değerinin (7,2 mA) altına inince röle bırakır.',
      'Diyot bobini korur ama bırakmayı geciktirir. Daha hızlı bırakma gerektiğinde diyoda seri bir zener ya da direnç eklenir: söndürme gerilimi büyüdükçe akım daha çabuk sıfırlanır.',
    ],
    tryIt: ['Geçici durum analizinde osiloskopla savak gerilimini ve yük gerilimini birlikte izleyin: yük, kapı işaretini yaklaşık 1 ms gecikmeyle izler.'],
    parts: { PS1: supply(5), FG1: generator('square', 5, '10', 2.5, 2.5), R1: r(100_000), Q1: nmos(), K1: relay(), D1: diode(), R2: r(220), D2: led('red') },
    nets: {
      ARTI: ['PS1.pos', 'K1.coil1', 'D1.cathode', 'K1.com'],
      KAPI: ['FG1.out', 'R1.1', 'Q1.g'],
      SAVAK: ['Q1.d', 'K1.coil2', 'D1.anode'],
      YUK: ['K1.no', 'R2.1'],
      LED: ['R2.2', 'D2.anode'],
      EKSI: ['PS1.neg', 'FG1.gnd', 'R1.2', 'Q1.s', 'D2.cathode'],
    },
    ground: 'PS1.neg',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    analysis: { type: 'transient', stopTime: 0.02, timeStep: 0.00001, start: 'zero-state' },
    instruments: { oscilloscope: ['Q1.d', 'R2.1'] },
    checks: (() => {
      const total = RELAY.coil + mosfetOn(5);
      const final = 5 / total;
      const pickupTime = -(RELAY.inductance / total) * Math.log(1 - RELAY.pickup / final);
      // Söndürme: L·di/dt = −(R·i + V_D(i)); bırakma süresi akımın I₀'dan bırakma değerine inmesidir (Simpson kuralı).
      const releaseTime = ((): number => {
        const steps = 2000;
        const width = (final - RELAY.dropout) / steps;
        const integrand = (current: number): number => RELAY.inductance / (RELAY.coil * current + junctionVoltage(current, JUNCTION['1n4007']));
        let sum = integrand(RELAY.dropout) + integrand(final);
        for (let index = 1; index < steps; index += 1) sum += (index % 2 === 0 ? 2 : 4) * integrand(RELAY.dropout + index * width);
        return (sum * width) / 3;
      })();
      return [
        timeTo('Çekme gecikmesi (kapı yükseldikten sonra)', 'R2.1', 2.5, pickupTime, 't = −(L/R) · ln(1 − I_çekme / I_son) ≈ 1,0 ms', { tolerance: 0.02 }),
        extreme('Savak geriliminin en yüksek değeri', 'max', 'Q1.d', 5 + junctionVoltage(final, JUNCTION['1n4007']), 'V = 5 V + V_diyot(72 mA) ≈ 5,7 V', { tolerance: 0.01 }),
        timeTo('Bırakma anı (kapı 10 ms’de düşer)', 'R2.1', 2.5, 0.01 + releaseTime, 't = 10 ms + ∫ L·di / (R·i + V_D), 72 mA → 7,2 mA ≈ 1,1 ms', { from: 0.009, tolerance: 0.02 }),
        volt('Yük gerilimi (röle çekiliyken)', 'R2.1', 5, 'NA kontak kapalı', { at: 0.005, tolerance: 0.002 }),
      ];
    })(),
  },
  {
    id: 'tristor-kilitleme',
    title: 'Tristör (SCR): Tetikleme ve Kilitlenme',
    category: CATEGORY,
    level: 2,
    topics: ['tristör', 'scr', 'kapı akımı', 'tutma akımı', 'kilitlenme', 'bt151'],
    summary: 'Kapıya kısa bir akım darbesi tristörü iletime sokar; kapı akımı kesilse de anot akımı sürdükçe iletimde kalır.',
    explanation: [
      'Tristör üç uçlu, tek yönlü bir anahtardır. Anot–katot arası ileri kutupluyken kapıya tetikleme akımı (BT151 için en az 2 mA) verilince iletime geçer. Transistörden farkı kilitlenmesidir: bir kez iletime geçtikten sonra kapı akımı kesilse de iletimde kalır.',
      'Tristörü söndürmenin tek yolu anot akımını tutma akımının (7 mA) altına düşürmektir: devreyi açmak ya da akımı başka bir yoldan dolaştırmak gerekir. Burada SW2 devreyi açarak tristörü sıfırlar. İletimdeki tristörün üzerinde yaklaşık 1 V düşer.',
      'Alternatif akımda akım her yarı periyotta kendiliğinden sıfırdan geçtiği için tristör kendi kendine söner; doğru akımda ise bu örnekteki gibi kilitli kalır. Alarm ve koruma devrelerinde bu özellikten yararlanılır.',
    ],
    tryIt: ['SW1’e basıp bırakın: LED yanık kalır.', 'SW2’yi açıp kapatın: tristör söner ve yeniden tetiklenmeyi bekler.', 'R1’i 2,2 kΩ yapın: anot akımı tutma akımının altında kalır, tristör kilitlenemez.'],
    parts: { BT1: battery9(), SW1: button(), SW2: rocker(true), R1: r(470), D1: led('red'), Q1: scr(), R2: r(1000), R3: r(1000) },
    nets: {
      ARTI: ['BT1.pos', 'SW2.p1'],
      HAT: ['SW2.p2', 'R1.1', 'SW1.p1'],
      LED: ['R1.2', 'D1.anode'],
      ANOT: ['D1.cathode', 'Q1.a'],
      TETIK: ['SW1.p3', 'R2.1'],
      KAPI: ['R2.2', 'Q1.g', 'R3.1'],
      EKSI: ['BT1.neg', 'Q1.k', 'R3.2'],
    },
    ground: 'BT1.neg',
    rails: { plus: 'HAT', minus: 'EKSI' },
    analysis: { type: 'interactive' },
    checks: (() => {
      const idle = when('SW1’e hiç basılmamışken', {});
      const triggered = sequence('SW1’e basılıp bırakıldıktan sonra', 0.1, 0.0001, [act(0.02, { SW1: { pressed: true } }), act(0.06, { SW1: { pressed: false } })]);
      const reset = sequence('ardından SW2 açılıp kapatıldıktan sonra', 0.2, 0.0001, [
        act(0.02, { SW1: { pressed: true } }),
        act(0.06, { SW1: { pressed: false } }),
        act(0.1, { SW2: { closed: false } }),
        act(0.14, { SW2: { closed: true } }),
      ]);
      const latched = junctionLoopCurrent(9 - THYRISTOR.threshold, 470 + RI + CONTACT + THYRISTOR.slope, LED_JUNCTION.red);
      return [
        reports('Tristör iletimde', 'Q1', 'conducting', false, 'kapı akımı verilmedi', idle),
        amp('LED akımı', 'D1.anode', 0, 'tristör kesimde', { ...idle, tolerance: 1e-6, absolute: true }),
        reports('Tristör iletimde', 'Q1', 'conducting', true, 'kilitlendi: anot akımı tutma akımından (7 mA) büyük', triggered),
        amp('LED akımı', 'D1.anode', latched, 'I = (9 V − V_LED − 1 V) / R1 ≈ 12,7 mA', { ...triggered, tolerance: 0.002 }),
        volt('Anot–katot gerilimi', 'Q1.a', THYRISTOR.threshold + THYRISTOR.slope * latched, 'iletimde ≈ 1 V', { ...triggered, tolerance: 0.002 }),
        volt('Kapı gerilimi', 'Q1.g', 0, 'buton bırakıldı: R3 kapıyı katoda çeker, kapı akımı yok', { ...triggered, tolerance: 1e-4, absolute: true }),
        reports('Tristör iletimde', 'Q1', 'conducting', false, 'anot akımı kesildi: tristör söndü', reset),
        amp('LED akımı', 'D1.anode', 0, 'yeniden tetiklenene kadar kesimde', { ...reset, tolerance: 1e-6, absolute: true }),
      ];
    })(),
  },
  {
    id: 'tristorlu-kapi-alarmi',
    title: 'Tristörlü Kapı Alarmı',
    category: CATEGORY,
    level: 3,
    topics: ['tristör', 'alarm', 'reed anahtar', 'buzzer', 'kilitlenme', 'güvenlik devresi'],
    summary: 'Kapı açılınca reed anahtar bırakır, tristör tetiklenir ve buzzer öter; kapı kapansa da alarm susmaz.',
    explanation: [
      'Kapıdaki mıknatıs reed anahtarı kapalı tutar; anahtar tristörün kapısını toprağa bağladığı için R2’den gelen akım kapıya giremez. Kapı açılınca mıknatıs uzaklaşır, reed anahtar açılır ve R2 üzerinden gelen yaklaşık 3,8 mA’lik akım tristörü tetikler.',
      'Tristör kilitlenir: kapı yeniden kapatılıp reed anahtar kapıyı toprağa bağlasa da buzzer ötmeyi sürdürür. Alarmı yalnızca SW2 ile besleme kesilerek susturmak mümkündür. Hırsız alarmlarının istenen davranışı budur.',
      'R1, buzzer gerilimini anma aralığında tutar: 9 V’un 1 V’u tristörde, yaklaşık 1,7 V’u R1’de kalır.',
    ],
    tryIt: ['Reed anahtarın “mıknatıs var” değerini kapatın (kapı açıldı): buzzer öter.', 'Mıknatısı geri getirin: alarm sürer. SW2’yi açıp kapatarak alarmı sıfırlayın.'],
    parts: { BT1: battery9(), SW1: reed(true), SW2: rocker(true), R1: r(47), BZ1: buzzer(), Q1: scr(), R2: r(2200) },
    nets: {
      ARTI: ['BT1.pos', 'SW2.p1'],
      HAT: ['SW2.p2', 'R1.1', 'R2.1'],
      BUZZER: ['R1.2', 'BZ1.pos'],
      ANOT: ['BZ1.neg', 'Q1.a'],
      KAPI: ['R2.2', 'Q1.g', 'SW1.1'],
      EKSI: ['BT1.neg', 'Q1.k', 'SW1.2'],
    },
    ground: 'BT1.neg',
    rails: { plus: 'HAT', minus: 'EKSI' },
    analysis: { type: 'interactive' },
    checks: (() => {
      const closed = when('kapı kapalıyken (mıknatıs yanında)', {});
      const opened = sequence('kapı açılıp yeniden kapatıldıktan sonra', 0.1, 0.0001, [act(0.02, { SW1: { magnetPresent: false } }), act(0.06, { SW1: { magnetPresent: true } })]);
      const reset = sequence('ardından SW2 açılıp kapatıldıktan sonra', 0.2, 0.0001, [
        act(0.02, { SW1: { magnetPresent: false } }),
        act(0.06, { SW1: { magnetPresent: true } }),
        act(0.1, { SW2: { closed: false } }),
        act(0.14, { SW2: { closed: true } }),
      ]);
      // Alarm çalarken: pil akımı = buzzer kolu + R2 kolu (reed anahtar üzerinden toprağa).
      const gateBranch = 9 / (2200 + BUTTON + RI + CONTACT);
      const alarm = (9 - THYRISTOR.threshold - gateBranch * (RI + CONTACT)) / (47 + BUZZER + RI + CONTACT + THYRISTOR.slope);
      return [
        reports('Tristör iletimde', 'Q1', 'conducting', false, 'reed anahtar kapıyı toprağa bağlıyor', closed),
        reports('Buzzer ötüyor', 'BZ1', 'sounding', false, 'tristör kesimde', closed),
        amp('Reed anahtardan geçen akım', 'SW1.1', 9 / (2200 + BUTTON + RI + CONTACT), 'I = 9 V / R2 ≈ 4,1 mA', { ...closed, tolerance: 0.002 }),
        reports('Tristör iletimde', 'Q1', 'conducting', true, 'kapı açılınca tetiklendi ve kilitlendi', opened),
        amp('Buzzer akımı', 'BZ1.pos', alarm, 'I = (9 V − 1 V) / (R1 + R_buzzer) ≈ 37 mA', { ...opened, tolerance: 0.003 }),
        reports('Buzzer ötüyor', 'BZ1', 'sounding', true, 'buzzer gerilimi ≈ 6,2 V ≥ 3 V', opened),
        reports('Tristör iletimde', 'Q1', 'conducting', false, 'besleme kesilince söndü', reset),
        reports('Buzzer ötüyor', 'BZ1', 'sounding', false, 'alarm sıfırlandı', reset),
      ];
    })(),
  },
  {
    id: 'triyak-ile-ac-anahtarlama',
    title: 'Triyak ile Alternatif Akım Anahtarlama',
    category: CATEGORY,
    level: 3,
    topics: ['triyak', 'alternatif akım', 'ac anahtar', 'tetikleme', 'tutma akımı', 'bt136'],
    summary: 'Triyak iki yönde de iletir: kapı direnci bağlıyken her yarı periyodun başında tetiklenir ve yükü besler.',
    explanation: [
      'Triyak, ters paralel bağlı iki tristör gibi davranır: kapısına hangi yönde akım verilirse verilsin tetiklenir ve akımı iki yönde de taşır. Bu yüzden alternatif akım yüklerini (lamba, ısıtıcı, motor) anahtarlamakta kullanılır.',
      'Kapı akımı, R2 üzerinden yükün kendisinden alınır. Her yarı periyotta gerilim yükselirken kapı akımı tetikleme değerine (5 mA) ulaşır ve triyak iletime geçer; üzerindeki gerilim 1 V’a düştüğü için kapı akımı da kendiliğinden azalır. Akım tutma değerinin (10 mA) altına inince, yani sıfır geçişinin hemen öncesinde triyak söner ve sonraki yarı periyotta yeniden tetiklenir.',
      'SW1 açıkken kapı akımı yoktur ve yük gerilimsiz kalır. Küçük bir anahtar yalnızca birkaç miliamperlik kapı akımını taşır; yük akımı triyaktan geçer. Burada şebeke yerine güvenli bir 10 V’luk sinüs kullanılmıştır.',
    ],
    tryIt: ['Geçici durum analizinde yük gerilimini osiloskopla izleyin: sinüsün sıfır geçişleri dolayında kısa boşluklar vardır.', 'SW1’i açın: yük gerilimi sıfırlanır.'],
    parts: { FG1: generator('sine', 5, '10', 10, 0), SW1: rocker(true), R1: r(220), Q1: triac(), R2: r(330) },
    nets: {
      FAZ: ['FG1.out', 'R1.1'],
      YUK: ['R1.2', 'Q1.mt2', 'SW1.p1'],
      TETIK: ['SW1.p2', 'R2.1'],
      KAPI: ['R2.2', 'Q1.g'],
      NOTR: ['FG1.gnd', 'Q1.mt1'],
    },
    ground: 'FG1.gnd',
    analysis: { type: 'transient', stopTime: 0.04, timeStep: 0.00002, start: 'zero-state' },
    instruments: { oscilloscope: ['R1.1', 'Q1.mt2'] },
    checks: (() => {
      const open = when('SW1 açıkken', { SW1: { closed: false } });
      const source = 50;
      // Tetikleme: kapı akımı 5 mA olduğunda. Yol: üreteç (50 Ω) – R1 – SW1 – R2 – kapı (30 Ω + eklem).
      const firing = 0.005 * (source + 220 + CONTACT + 330 + THYRISTOR.gateResistance) + junctionVoltage(0.005, THYRISTOR.gate);
      const firingTime = Math.asin(firing / 10) / (2 * Math.PI * 50);
      const peak = ((10 - THYRISTOR.threshold) * 220) / (source + 220 + THYRISTOR.slope);
      return [
        extreme('Yük geriliminin pozitif tepe değeri', 'max', 'R1.1', peak, 'V = (10 V − 1 V) · R1 / (R1 + 50 Ω) ≈ 7,3 V', { minus: 'R1.2', tolerance: 0.01 }),
        extreme('Yük geriliminin negatif tepe değeri', 'min', 'R1.1', -peak, 'triyak iki yönde de iletir', { minus: 'R1.2', tolerance: 0.01 }),
        timeTo('İlk tetikleme anı', 'Q1.mt2', firing - 0.005 * (source + 220), firingTime, 'kapı akımı 5 mA: v = I_GT · R_toplam + V_GK ≈ 3,7 V → t = arcsin(v / 10 V) / ω ≈ 1,2 ms', { tolerance: 0.03 }),
        extreme('Yük geriliminin tepe değeri', 'max', 'R1.1', 0, 'kapı akımı yok: triyak kesimde', { ...open, minus: 'R1.2', tolerance: 0.001, absolute: true }),
      ];
    })(),
  },
  {
    id: 'aktif-buzzer-surme',
    title: 'Aktif Buzzer’ı Butonla Çalıştırma',
    category: CATEGORY,
    level: 1,
    topics: ['buzzer', 'aktif buzzer', 'sesli uyarı', 'buton', 'kutup'],
    summary: 'Aktif buzzer’ın içinde osilatör vardır: doğru gerilim verildiğinde kendiliğinden öter.',
    explanation: [
      'Aktif buzzer, içindeki osilatör sayesinde yalnızca doğru gerilim uygulanarak çalışır; işaret üretmek gerekmez. Buradaki buzzer 5 V’ta 30 mA çeker ve yaklaşık 2,3 kHz’lik bir ses verir. Pasif buzzer ise bir hoparlör gibidir: ses çıkarması için kare dalgayla sürülmesi gerekir.',
      'Aktif buzzer kutupludur; artı ucu (uzun bacak, gövdede “+” işareti) beslemenin artısına bağlanır. Gerilim 3 V’un altına inerse osilatör çalışmaz ve ses kesilir.',
      'Buzzer’ın 30 mA’lik akımı butonun taşıyabileceği sınırın (50 mA) altındadır; daha büyük yükler transistörle sürülür.',
    ],
    tryIt: ['Butona basın: buzzer öter.', 'Güç kaynağının gerilimini 2,5 V’a indirin: buzzer susar.'],
    parts: { PS1: supply(5), SW1: button(), BZ1: buzzer() },
    nets: { ARTI: ['PS1.pos', 'SW1.p1'], BUZZER: ['SW1.p3', 'BZ1.pos'], EKSI: ['PS1.neg', 'BZ1.neg'] },
    ground: 'PS1.neg',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    analysis: { type: 'interactive' },
    checks: (() => {
      const pressed = when('butona basılıyken', { SW1: { pressed: true } });
      const released = when('buton bırakılmışken', { SW1: { pressed: false } });
      const weak = when('butona basılıyken, besleme 2,5 V iken', { SW1: { pressed: true }, PS1: { voltage: 2.5 } });
      return [
        reports('Buzzer ötüyor', 'BZ1', 'sounding', false, 'devre açık', released),
        amp('Buzzer akımı', 'BZ1.pos', 5 / (BUZZER + BUTTON), 'I = 5 V / 167 Ω = 30 mA', { ...pressed, tolerance: 0.001 }),
        reports('Buzzer ötüyor', 'BZ1', 'sounding', true, 'buzzer gerilimi ≈ 5 V ≥ 3 V', pressed),
        amp('Buzzer akımı', 'BZ1.pos', 2.5 / (BUZZER + BUTTON), 'I = 2,5 V / 167 Ω = 15 mA', { ...weak, tolerance: 0.001 }),
        reports('Buzzer ötüyor', 'BZ1', 'sounding', false, 'buzzer gerilimi 2,5 V < 3 V: osilatör çalışmaz', weak),
      ];
    })(),
  },
  {
    id: 'optokuplor-yalitimli-anahtar',
    title: 'Optokuplör ile Yalıtımlı Anahtarlama',
    category: CATEGORY,
    level: 2,
    topics: ['optokuplör', 'pc817', 'galvanik yalıtım', 'fototransistör', 'kızılötesi led', 'yalıtım'],
    summary: 'Giriş tarafındaki LED yanınca çıkıştaki fototransistör iletir: iki devre arasında yalnızca ışık vardır.',
    explanation: [
      'Optokuplörün içinde bir kızılötesi LED ile ona bakan bir fototransistör bulunur. Giriş akımı LED’i yakar, ışık fototransistörü iletime sokar. İki taraf arasında iletken bağlantı yoktur: giriş ve çıkış devrelerinin toprakları ayrıdır.',
      'Bu yalıtım, farklı gerilimlerde çalışan devreleri (örneğin bir mikrodenetleyici ile şebeke tarafı) güvenle birbirine bağlar ve gürültünün bir devreden ötekine geçmesini önler. PC817 5000 V’luk yalıtım sağlar.',
      'Çıkış akımı giriş akımının akım aktarım oranı (CTR) kadarıdır; burada %100. Giriş akımı 18 mA olduğundan fototransistör 18 mA’e kadar iletebilir; yük yalnızca 13 mA istediği için transistör doyuma girer ve bir anahtar gibi davranır.',
    ],
    tryIt: ['Butona basın: 3 V’luk pil devresi, 5 V’luk devredeki LED’i yakar.', 'İki devre arasında ortak bir tel bulunmadığına dikkat edin.'],
    parts: { BT1: batteryAA(), BT2: batteryAA(), SW1: button(), R1: r(100), U1: optocoupler(), PS1: supply(5), R2: r(220), D1: led('red') },
    nets: {
      GIRIS: ['BT1.pos', 'SW1.p1'],
      ORTA: ['BT1.neg', 'BT2.pos'],
      SURME: ['SW1.p3', 'R1.1'],
      ANOT: ['R1.2', 'U1.p1'],
      GIRIS_EKSI: ['BT2.neg', 'U1.p2'],
      ARTI: ['PS1.pos', 'R2.1'],
      LED: ['R2.2', 'D1.anode'],
      KOLEKTOR: ['D1.cathode', 'U1.p4'],
      EKSI: ['PS1.neg', 'U1.p3'],
    },
    ground: 'PS1.neg',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    analysis: { type: 'interactive' },
    checks: (() => {
      const pressed = when('butona basılıyken', { SW1: { pressed: true } });
      const released = when('buton bırakılmışken', { SW1: { pressed: false } });
      const input = junctionLoopCurrent(3, 100 + 2 * RA + BUTTON, OPTO_LED);
      return [
        amp('Giriş LED’i akımı', 'U1.p1', 0, 'giriş devresi açık', { ...released, tolerance: 1e-6, absolute: true }),
        amp('Çıkış LED’i akımı', 'D1.anode', 0, 'fototransistör kesimde', { ...released, tolerance: 1e-6, absolute: true }),
        amp('Giriş LED’i akımı', 'U1.p1', input, 'I_F = (3 V − V_F) / R1 ≈ 18 mA', { ...pressed, tolerance: 0.002 }),
        amp('Çıkış LED’i akımı', 'D1.anode', junctionLoopCurrent(5 - 0.15, 220, LED_JUNCTION.red), 'I = (5 V − V_LED − V_CE(doyum)) / R2 ≈ 13 mA < CTR · I_F', { ...pressed, tolerance: 0.02 }),
        volt('Kolektör–emiter gerilimi', 'U1.p4', 0.15, 'doyum: V_CE ≈ 0,1–0,2 V', { ...pressed, tolerance: 0.1, absolute: true }),
        reports('Fototransistör iletimde', 'U1', 'conducting', true, 'giriş LED’i yanıyor', pressed),
      ];
    })(),
  },
  {
    id: 'optokuplor-akim-aktarim-orani',
    title: 'Optokuplörün Akım Aktarım Oranı (CTR)',
    category: CATEGORY,
    level: 3,
    topics: ['optokuplör', 'ctr', 'akım aktarım oranı', 'doğrusal bölge', 'dc tarama', 'pc817'],
    summary: 'Giriş gerilimi taranır: kolektör akımı, LED akımını CTR oranıyla izler (%100’de bire bir).',
    explanation: [
      'Akım aktarım oranı, çıkış akımının giriş akımına oranıdır: CTR = I_C / I_F. PC817’nin CTR değeri sınıfına göre %50 ile %600 arasında değişir; bu modelde %100 alınmıştır. Fototransistör doyuma girmediği sürece kolektör akımı LED akımıyla doğru orantılıdır.',
      'Giriş gerilimi LED’in ileri geriliminin (yaklaşık 1,1 V) altındayken akım akmaz; üstünde I_F = (V − V_F) / R1 olur. Çıkışta R2 üzerinde düşen gerilim kolektör akımını gösterir: V_R2 = I_C · R2.',
      'Bu doğrusallık, analog işaretlerin yalıtılarak aktarılmasında kullanılır. CTR sıcaklıkla ve yaşlanmayla değiştiği için hassas uygulamalarda geri beslemeli devreler tercih edilir.',
    ],
    tryIt: ['DC taramasında kolektör akımını giriş gerilimine karşı çizdirin: 1 V dolayına kadar sıfır, sonra doğrusal.', 'CTR değerini 50 yapın: eğrinin eğimi yarıya iner.'],
    parts: { PS1: supply(5, 0.1), R1: r(1000), U1: optocoupler(), BT1: battery9(), R2: r(470) },
    nets: {
      GIRIS: ['PS1.pos', 'R1.1'],
      ANOT: ['R1.2', 'U1.p1'],
      GIRIS_EKSI: ['PS1.neg', 'U1.p2'],
      ARTI: ['BT1.pos', 'R2.1'],
      KOLEKTOR: ['R2.2', 'U1.p4'],
      EKSI: ['BT1.neg', 'U1.p3'],
    },
    ground: 'BT1.neg',
    analysis: { type: 'dc-sweep', source: 'PS1', from: 0, to: 5, step: 0.05 },
    checks: (() => {
      const input = (voltage: number): number => junctionLoopCurrent(voltage, 1000, OPTO_LED);
      const half = when('CTR %50 iken', { U1: { ctr: 50 } });
      return [
        amp('Kolektör akımı, V = 0,5 V', 'R2.1', 0, 'LED henüz iletmiyor', { at: 0.5, tolerance: 2e-6, absolute: true }),
        amp('Kolektör akımı, V = 2 V', 'R2.1', input(2), 'I_C = CTR · I_F; I_F = (2 V − V_F) / R1 ≈ 0,95 mA', { at: 2, tolerance: 0.005 }),
        amp('Kolektör akımı, V = 3,5 V', 'R2.1', input(3.5), 'I_C = I_F ≈ 2,4 mA', { at: 3.5, tolerance: 0.005 }),
        amp('Kolektör akımı, V = 5 V', 'R2.1', input(5), 'I_C = I_F ≈ 3,9 mA', { at: 5, tolerance: 0.005 }),
        volt('Kolektör gerilimi, V = 5 V', 'U1.p4', 9 - input(5) * (470 + RI), 'V_C = 9 V − I_C · R2 ≈ 7,2 V: transistör doğrusal bölgede', { at: 5, tolerance: 0.005 }),
        amp('Kolektör akımı, V = 5 V', 'R2.1', input(5) / 2, 'I_C = 0,5 · I_F', { ...half, at: 5, tolerance: 0.005 }),
      ];
    })(),
  },
  {
    id: 'uln2003-ile-yuk-surme',
    title: 'ULN2003 ile Röle ve Buzzer Sürme',
    category: CATEGORY,
    level: 2,
    topics: ['uln2003', 'darlington', 'sürücü tümdevresi', 'röle', 'buzzer', 'açık kolektör'],
    summary: 'ULN2003’ün her kanalı lojik seviyeli bir girişle 500 mA’e kadar yük sürer; serbest geçiş diyotları içindedir.',
    explanation: [
      'ULN2003, yedi Darlington transistör çiftini tek kılıfta toplar. Her girişte 2,7 kΩ’luk beyz direnci bulunduğundan girişler doğrudan mikrodenetleyici ya da lojik tümdevre çıkışına bağlanabilir. Çıkışlar açık kolektördür: yük, besleme ile çıkış arasına bağlanır ve giriş yüksek olduğunda toprağa çekilir.',
      'COM bacağı, her çıkıştaki serbest geçiş diyotlarının ortak ucudur; yük beslemesine bağlandığında röle ve motor gibi endüktif yükler için ayrıca diyot kullanmak gerekmez.',
      'Darlington çiftinin doyum gerilimi tek transistörünkinden yüksektir (yaklaşık 0,8 V). 5 V’luk rölede bobine 4,2 V kalır; bu, çekme geriliminin (3,75 V) üstündedir ama payı azdır. ULN2003 bu yüzden çoğunlukla 12 V’luk yüklerle kullanılır.',
    ],
    tryIt: ['SW1’i kapatın: röle çeker ve LED yanar. SW2’yi kapatın: buzzer öter.', 'Multimetreyle çıkış bacağındaki (16) doyum gerilimini ölçün.'],
    parts: { PS1: supply(5), SW1: rocker(), SW2: rocker(), R1: r(10_000), R2: r(10_000), U1: uln2003(), K1: relay(), BZ1: buzzer(), R3: r(220), D1: led('green') },
    nets: {
      ARTI: ['PS1.pos', 'SW1.p1', 'SW2.p1', 'U1.p9', 'K1.coil1', 'K1.com', 'BZ1.pos'],
      GIRIS1: ['SW1.p2', 'R1.1', 'U1.p1'],
      GIRIS2: ['SW2.p2', 'R2.1', 'U1.p2'],
      CIKIS1: ['U1.p16', 'K1.coil2'],
      CIKIS2: ['U1.p15', 'BZ1.neg'],
      YUK: ['K1.no', 'R3.1'],
      LED: ['R3.2', 'D1.anode'],
      EKSI: ['PS1.neg', 'R1.2', 'R2.2', 'U1.p8', 'D1.cathode'],
    },
    ground: 'PS1.neg',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    analysis: { type: 'interactive' },
    checks: (() => {
      const first = when('SW1 kapalıyken', { SW1: { closed: true }, SW2: { closed: false } });
      const second = when('SW2 kapalıyken', { SW1: { closed: false }, SW2: { closed: true } });
      const none = when('iki anahtar da açıkken', { SW1: { closed: false }, SW2: { closed: false } });
      const darlington = 0.8;
      return [
        reports('Röle çekili', 'K1', 'energized', false, 'giriş alçak: çıkış transistörü kesimde', none),
        reports('Buzzer ötüyor', 'BZ1', 'sounding', false, 'giriş alçak', none),
        volt('1. çıkış gerilimi (16. bacak)', 'U1.p16', darlington, 'Darlington doyum gerilimi ≈ 0,8 V (V_BE + V_CE(doyum))', { ...first, tolerance: 0.1, absolute: true }),
        amp('Bobin akımı', 'K1.coil1', (5 - darlington) / RELAY.coil, 'I = (5 V − 0,8 V) / 69,4 Ω ≈ 60 mA', { ...first, tolerance: 0.03 }),
        reports('Röle çekili', 'K1', 'energized', true, 'bobin gerilimi ≈ 4,2 V > 3,75 V', first),
        amp('LED akımı', 'D1.anode', junctionLoopCurrent(5, 220 + RELAY.contact, LED_JUNCTION.green), 'I = (5 V − V_LED) / R3', { ...first, tolerance: 0.001 }),
        amp('Giriş akımı (1. bacak)', 'U1.p1', (5 - 1.35) / 2700, 'I = (5 V − 2 · V_BE) / 2,7 kΩ ≈ 1,35 mA', { ...first, tolerance: 0.05 }),
        amp('Buzzer akımı', 'BZ1.pos', (5 - darlington) / BUZZER, 'I = (5 V − V_CE(doyum)) / 167 Ω ≈ 25 mA', { ...second, tolerance: 0.03 }),
        reports('Buzzer ötüyor', 'BZ1', 'sounding', true, 'buzzer gerilimi ≈ 4,2 V ≥ 3 V', second),
        reports('Röle çekili', 'K1', 'energized', false, 'kanallar birbirinden bağımsızdır', second),
      ];
    })(),
  },
  {
    id: 'sicaklik-kontrollu-fan',
    title: 'Sıcaklık Kontrollü Fan',
    category: CATEGORY,
    level: 3,
    topics: ['termistör', 'ntc', 'karşılaştırıcı', 'lm393', 'mosfet', 'dc motor', 'termostat', 'fan'],
    summary: 'NTC termistör sıcaklığı ölçer, karşılaştırıcı 34 °C’nin üstünde MOSFET’i açar ve fan motoru çalışır.',
    explanation: [
      'Devre üç kattan oluşur: algılama, karar ve sürme. NTC termistör ile R1 bir gerilim bölücü kurar; sıcaklık arttıkça termistörün direnci düşer ve bölücünün çıkışı yükselir. R2 ile R3 sabit bir eşik gerilimi üretir.',
      'LM393 karşılaştırıcı iki gerilimi karşılaştırır. Çıkışı açık kolektördür: sıcaklık eşiğin altındayken çıkış transistörü iletir ve MOSFET’in kapısını toprağa çeker; eşiğin üstünde transistör kesime girer, R4 kapıyı besleme gerilimine çeker ve MOSFET iletir. Eşik, termistör direncinin R1 · R2 / R3 = 6,8 kΩ’a indiği sıcaklıktır: yaklaşık 34 °C.',
      'İki bölücü de aynı kaynaktan beslendiği için motor çalışınca pil gerilimindeki düşüş eşiği değiştirmez. Motor 0,2 A çeker; MOSFET’in üzerinde yalnızca birkaç milivolt düşer.',
    ],
    tryIt: ['Termistörün sıcaklığını 25 °C’den 45 °C’ye çıkarın: fan çalışır.', 'R2’yi 4,7 kΩ yapın: eşik yaklaşık 43 °C’ye yükselir.'],
    parts: { BT1: batteryAA(), BT2: batteryAA(), RT1: ntc(25), R1: r(10_000), R2: r(6800), R3: r(10_000), U1: lm393(), R4: r(10_000), Q1: nmos(), D1: schottky(), M1: motor() },
    nets: {
      ARTI: ['BT1.pos', 'RT1.1', 'R2.1', 'U1.p8', 'R4.1', 'M1.pos', 'D1.cathode'],
      ORTA: ['BT1.neg', 'BT2.pos'],
      SICAKLIK: ['RT1.2', 'R1.1', 'U1.p3'],
      ESIK: ['R2.2', 'R3.1', 'U1.p2'],
      KAPI: ['U1.p1', 'R4.2', 'Q1.g'],
      SAVAK: ['M1.neg', 'D1.anode', 'Q1.d'],
      EKSI: ['BT2.neg', 'R1.2', 'R3.2', 'U1.p4', 'U1.p5', 'U1.p6', 'Q1.s'],
    },
    ground: 'BT2.neg',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    analysis: { type: 'interactive' },
    checks: (() => {
      const heat = (celsius: number) => when(`${celsius} °C’de`, { RT1: { temperature: celsius } });
      const idle = MOTOR.friction / MOTOR.torque;
      const share = (celsius: number): number => 10_000 / (10_000 + ntcResistance(celsius));
      // Motor çalışırken pil gerilimi: 3 V − (I₀ + bölücü ve karşılaştırıcı akımları) · 0,3 Ω ≈ 2,94 V.
      const loaded = 3 - idle * 2 * RA;
      const state = running(3, 2 * RA + mosfetOn(loaded));
      return [
        volt('Eşik gerilimi', 'U1.p2', (3 * 10_000) / 16_800, 'V = 3 V · R3 / (R2 + R3) ≈ 1,79 V', { ...heat(25), tolerance: 0.002 }),
        volt('Sıcaklık bölücüsünün gerilimi', 'U1.p3', 3 * share(25), 'V = 3 V · R1 / (R1 + R_NTC) = 1,5 V < eşik', { ...heat(25), tolerance: 0.002 }),
        amp('Motor akımı', 'M1.pos', 0, 'karşılaştırıcı kapıyı toprağa çeker: fan duruyor', { ...heat(25), tolerance: 1e-5, absolute: true }),
        volt('Sıcaklık bölücüsünün gerilimi', 'U1.p3', loaded * share(45), 'R_NTC(45 °C) ≈ 4,3 kΩ → V ≈ 2,05 V > eşik', { ...heat(45), tolerance: 0.005 }),
        volt('Kapı gerilimi', 'Q1.g', loaded, 'karşılaştırıcı çıkışı açık: R4 kapıyı beslemeye çeker', { ...heat(45), tolerance: 0.005 }),
        amp('Motor akımı', 'M1.pos', state.current, 'boşta akım: I₀ = 0,2 A', { ...heat(45), tolerance: 0.002 }),
        reports('Motor hızı (rad/s)', 'M1', 'motorSpeed', state.speed, 'ω = (V − I₀ · R_toplam) / k_e', { ...heat(45), tolerance: 0.005 }),
        amp('Motor akımı', 'M1.pos', 0, '30 °C: R_NTC ≈ 8,0 kΩ > 6,8 kΩ, eşiğin altında', { ...heat(30), tolerance: 1e-5, absolute: true }),
        amp('Motor akımı', 'M1.pos', state.current, '38 °C: R_NTC ≈ 5,7 kΩ < 6,8 kΩ, eşiğin üstünde', { ...heat(38), tolerance: 0.002 }),
      ];
    })(),
  },
  {
    id: 'servo-motor-kontrol-darbesi',
    title: 'Servo Motorun 555 ile Konumlandırılması',
    category: CATEGORY,
    level: 3,
    topics: ['servo motor', 'sg90', 'darbe genişliği', '555', 'konum kontrolü', 'pwm'],
    summary: 'Servo, 20 ms’de bir gelen darbenin genişliğine bakar: 0,5 ms bir uç, 2,4 ms öteki uç. Darbeyi 555 üretir.',
    explanation: [
      'Hobi servosu konumunu, işaret ucuna yaklaşık 20 ms aralıklarla gelen darbelerin genişliğinden okur. SG90’da 0,5 ms’lik darbe −90°, 1,45 ms’lik darbe orta konum, 2,4 ms’lik darbe +90° demektir. İçindeki denetim devresi mili istenen açıya döndürür ve orada tutar.',
      'Darbeyi kararsız bağlı 555 üretir. D1 diyodu sayesinde kondansatör yalnızca R1 üzerinden dolar ve R2 üzerinden boşalır: çıkışın yüksek kaldığı süre R1 ile, darbeler arasındaki süre R2 ile ayarlanır. R2 = 27 kΩ ve C1 = 1 µF ile aralık yaklaşık 19 ms’dir.',
      'Dolma sırasında diyot üzerinde yaklaşık 0,6 V düştüğü için darbe genişliği 0,69 · R1 · C1’den uzundur: t = R1 · C1 · ln((V_CC − V_D − V_CC/3) / (V_CC − V_D − 2·V_CC/3)) ≈ 0,94 · R1 · C1. R1 yerine bir potansiyometre konursa mil elle çevrilebilir.',
    ],
    tryIt: ['Geçici durum analizini çalıştırın; servonun kolunun yeni konumuna döndüğünü izleyin.', 'R1’i 1 kΩ ve 2,2 kΩ yapın: kol yaklaşık −47° ve +56° konumlarına gider.'],
    parts: { PS1: supply(5), U1: ne555(), R1: r(1500), R2: r(27_000), D1: signalDiode(), C1: cFilm(1e-6), C2: c(10e-9), M1: servo() },
    nets: {
      VCC: ['PS1.pos', 'U1.p8', 'U1.p4', 'R1.1', 'M1.vcc'],
      DESARJ: ['R1.2', 'U1.p7', 'D1.anode', 'R2.1'],
      ZAMAN: ['D1.cathode', 'R2.2', 'U1.p6', 'U1.p2', 'C1.1'],
      KONTROL: ['U1.p5', 'C2.1'],
      ISARET: ['U1.p3', 'M1.signal'],
      GND: ['PS1.neg', 'U1.p1', 'C1.2', 'C2.2', 'M1.gnd'],
    },
    ground: 'PS1.neg',
    rails: { plus: 'VCC', minus: 'GND' },
    analysis: { type: 'transient', stopTime: 0.4, timeStep: 0.00005, start: 'zero-state' },
    instruments: { oscilloscope: ['U1.p3', 'C1.1'] },
    checks: (() => {
      const capacitance = 1e-6;
      // Dolma: V_CC − v = I·R1 + V_D(I_D), I = I_D + V_D / R2 (R2 diyoda paraleldir); t = ∫ C·dv / I, v: V_CC/3 → 2·V_CC/3.
      const high = (r1: number): number => {
        const current = (v: number): number => {
          const diodeCurrent = bisect((i) => (i + junctionVoltage(i, JUNCTION['1n4148']) / 27_000) * r1 + junctionVoltage(i, JUNCTION['1n4148']) - (5 - v), 1e-9, 5 / r1);
          return diodeCurrent + junctionVoltage(diodeCurrent, JUNCTION['1n4148']) / 27_000;
        };
        const steps = 200;
        const from = 5 / 3;
        const width = 5 / 3 / steps;
        let sum = 1 / current(from) + 1 / current(from + steps * width);
        for (let index = 1; index < steps; index += 1) sum += (index % 2 === 0 ? 2 : 4) / current(from + index * width);
        return (capacitance * sum * width) / 3;
      };
      // Boşalma: R2 üzerinden 7. bacağa (10 Ω); R1 akımı da aynı transistörden geçer.
      const low = (r1: number): number => {
        const pin7 = (5 / (r1 + 10)) * 10;
        return (27_000 + 10) * capacitance * Math.log(((2 * 5) / 3 - pin7) / (5 / 3 - pin7));
      };
      const angle = (r1: number): number => -90 + (180 * (high(r1) - 0.5e-3)) / (2.4e-3 - 0.5e-3);
      const with1k = when('R1 = 1 kΩ iken', { R1: { resistance: 1000 } });
      const with2k2 = when('R1 = 2,2 kΩ iken', { R1: { resistance: 2200 } });
      return [
        frequency('Darbe frekansı', 'U1.p3', 1 / (high(1500) + low(1500)), 'f = 1 / (t_yüksek + t_alçak) ≈ 49 Hz', { from: 0.05, tolerance: 0.02 }),
        reports('Darbe genişliği (s)', 'M1', 'pulseWidth', high(1500), 't = ∫ C·dv / I ≈ 0,94 · R1 · C1 ≈ 1,41 ms', { tolerance: 0.01 }),
        reports('Servo açısı (°)', 'M1', 'angleDeg', angle(1500), 'açı = −90° + 180° · (t − 0,5 ms) / 1,9 ms ≈ −4°', { tolerance: 1, absolute: true }),
        reports('Servo açısı (°)', 'M1', 'angleDeg', angle(1000), 't ≈ 0,95 ms → açı ≈ −47°', { ...with1k, tolerance: 1, absolute: true }),
        reports('Servo açısı (°)', 'M1', 'angleDeg', angle(2200), 't ≈ 2,04 ms → açı ≈ +56°', { ...with2k2, tolerance: 1, absolute: true }),
      ];
    })(),
  },
  {
    id: 'adim-motoru-surme',
    title: 'Adım Motorunu CD4017 ve ULN2003 ile Sürme',
    category: CATEGORY,
    level: 3,
    topics: ['adım motoru', 'step motor', '28byj-48', 'uln2003', 'cd4017', 'faz sırası', 'dalga sürüşü'],
    summary: 'Sayıcı her saat darbesinde bir sonraki fazı seçer, ULN2003 o bobini enerjiler ve motor bir adım atar.',
    explanation: [
      'Adım motoru, bobinlerine sırayla akım verildikçe belirli açılarla döner; kaç adım atıldığı sayılarak konum geri besleme olmadan bilinir. 28BYJ-48’in dört fazı (mavi, pembe, sarı, turuncu) ve kırmızı ortak ucu vardır; ortak uç beslemeye bağlanır, fazlar toprağa çekilerek enerjilenir.',
      'CD4017, Q4 çıkışı sıfırlama girişine bağlandığı için 0–3 arasında sayar ve her an yalnızca bir çıkışı yüksektir. ULN2003 bu çıkışlarla bobinleri sürer: her bobinden (5 V − 0,8 V) / 50 Ω ≈ 84 mA geçer. Her an tek fazın enerjili olduğu bu yönteme dalga sürüşü denir.',
      'Motorun içindeki 1:64 dişli nedeniyle çıkış mili bir tam adımda 360° / 2048 ≈ 0,176° döner. Saat frekansı dönüş hızını, faz sırası dönüş yönünü belirler; fazların sırası ters çevrilirse motor geri döner.',
    ],
    tryIt: ['Geçici durum analizinde mil açısının her 10 ms’de 0,176° arttığını izleyin.', 'Fonksiyon üretecinin frekansını 200 Hz yapın: motor iki kat hızlı döner.', 'Mavi ile turuncu, pembe ile sarı uçların yerlerini değiştirin: dönüş yönü tersine döner.'],
    parts: { PS1: supply(5), FG1: generator('square', 1, '100', 2.5, 2.5), U1: cd4017(), U2: uln2003(), M1: other('motor-stepper-28byj48') },
    nets: {
      VCC: ['PS1.pos', 'U1.p16', 'U2.p9', 'M1.red'],
      SAAT: ['FG1.out', 'U1.p14'],
      Q0: ['U1.p3', 'U2.p1'],
      Q1: ['U1.p2', 'U2.p2'],
      Q2: ['U1.p4', 'U2.p3'],
      Q3: ['U1.p7', 'U2.p4'],
      SIFIR: ['U1.p10', 'U1.p15'],
      FAZ_A: ['U2.p16', 'M1.blue'],
      FAZ_B: ['U2.p15', 'M1.pink'],
      FAZ_C: ['U2.p14', 'M1.yellow'],
      FAZ_D: ['U2.p13', 'M1.orange'],
      GND: ['PS1.neg', 'FG1.gnd', 'U1.p8', 'U1.p13', 'U2.p8'],
    },
    ground: 'PS1.neg',
    rails: { plus: 'VCC', minus: 'GND' },
    logicSupply: 5,
    analysis: { type: 'transient', stopTime: 0.205, timeStep: 0.0001, start: 'zero-state' },
    instruments: { logicAnalyzer: ['U1.p3', 'U1.p2', 'U1.p4', 'U1.p7'] },
    checks: (() => {
      const step = 360 / 2048;
      // Üretecin kare dalgası t = 0'da yükselen kenarla başlar: 205 ms'ye kadar 21 kenar (0, 10, …, 200 ms).
      // İlk enerjilenen faz rotoru bulunduğu yerde kilitler (adım sayılmaz); sonraki 20 kenarın her biri bir adımdır.
      const steps = 20;
      return [
        reports('Mil açısı (°)', 'M1', 'angleDeg', steps * step, '20 adım · 360° / 2048 ≈ 3,52° (ilk darbe rotoru kilitler)', { tolerance: 0.01, absolute: true }),
        reports('Atılan yarım adım sayısı', 'M1', 'halfSteps', 2 * steps, 'dalga sürüşünde her saat darbesi iki yarım adımdır', { tolerance: 0.01, absolute: true }),
        amp('Ortak uç (kırmızı) akımı, t = 35 ms', 'M1.red', (5 - 0.8) / 50, 'tek faz enerjili: I = (5 V − V_CE(doyum)) / 50 Ω ≈ 84 mA', { at: 0.035, tolerance: 0.03 }),
        level('Mavi faz ucu, t = 35 ms (Q0 yüksek)', 'U2.p16', 0, 'seçili faz toprağa çekilir (≈ 0,8 V)', { at: 0.035 }),
        level('Mavi faz ucu, t = 25 ms (Q3 yüksek)', 'U2.p16', 1, 'seçili olmayan fazın ucu besleme gerilimindedir', { at: 0.025 }),
        level('Turuncu faz ucu, t = 25 ms (Q3 yüksek)', 'U2.p13', 0, 'sıra: mavi → pembe → sarı → turuncu', { at: 0.025 }),
      ];
    })(),
  },
];
