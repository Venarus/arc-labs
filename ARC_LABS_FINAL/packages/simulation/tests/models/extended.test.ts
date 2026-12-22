/**
 * Genişletilmiş bileşen modelleri: köprü doğrultucu, direnç ağı, DIP anahtar, döner kodlayıcı,
 * pasif buzzer, PTC, fotodiyot, optokuplör, JFET, tristör, triyak, servo, adım motoru, karakter
 * LCD (HD44780), ultrasonik sensör, Hall sensörü, PIR, kızılötesi alıcı ve toprak nemi sensörü.
 *
 * Her beklenen değer, modelden bağımsız kapalı biçimli bir ifadeyle ya da bağımsız bir sayısal
 * çözümle (ikiye bölme) hesaplanır.
 */

import { describe, expect, it } from 'vitest';
import { ProjectBuilder } from '../../src/integration/projectBuilder.ts';
import { encoderContacts } from '../../src/models/library/extended.ts';
import type { ParameterMap, Project } from '../../src/shared/types.ts';
import { codes, interpolate, recordAccuracy, solveDc, solveTransient } from '../helpers/harness.ts';
import { bisect, parallel, solveDiodeResistor, vtAt } from '../helpers/reference.ts';

const SUITE = 'models-extended';
const EXACT = { numerical: { gmin: 0 } };
const VT = vtAt(25);

/** İşaretin `level` seviyesini kestiği anlar (doğrusal ara değerleme). */
function crossings(time: ArrayLike<number>, values: ArrayLike<number>, level: number): { rising: number[]; falling: number[] } {
  const rising: number[] = [];
  const falling: number[] = [];
  for (let i = 1; i < time.length; i++) {
    const a = (values[i - 1] as number) - level;
    const b = (values[i] as number) - level;
    if (a === b || a * b > 0 || (a === 0 && b === 0)) continue;
    const at = (time[i - 1] as number) + (((time[i] as number) - (time[i - 1] as number)) * a) / (a - b);
    if (a < 0 && b >= 0) rising.push(at);
    else if (a >= 0 && b < 0) falling.push(at);
  }
  return { rising, falling };
}

describe('köprü doğrultucu', () => {
  const VF = 1.0;
  const IF = 1.0;
  const N = 1.9;
  const RS = 0.04;
  const IS = IF / Math.expm1((VF - IF * RS) / (N * VT));

  it('DC: çıkış gerilimi iki diyot düşümü kadar eksiktir', () => {
    const VS = 12;
    const RL = 1000;
    const project = new ProjectBuilder('bridge-dc')
      .add('V1', 'dc-voltage-source', { voltage: VS })
      .add('BR1', 'bridge-rectifier')
      .add('RL', 'resistor', { resistance: RL })
      .connect('ac1', ['V1.pos', 'BR1.ac1'])
      .connect('ac2', ['V1.neg', 'BR1.ac2'])
      .connect('out', ['BR1.pos', 'RL.a'])
      .ground(['BR1.neg', 'RL.b'])
      .build();
    const solution = solveDc(project, EXACT);
    expect(solution.output.ok).toBe(true);
    // 12 = 2·(n·Vt·ln(I/Is + 1) + I·rs) + I·RL
    const current = bisect((i) => 2 * (N * VT * Math.log(i / IS + 1) + i * RS) + i * RL - VS, 1e-9, VS / RL);
    recordAccuracy(SUITE, 'Köprü doğrultucu DC çıkış gerilimi', current * RL, solution.v('out'), { relative: 1e-5, unit: 'V', source: 'Shockley denklemi, ikiye bölme' });
  });

  it('AC: iki yarı periyotta da pozitif çıkış verir (tam dalga)', () => {
    const project = new ProjectBuilder('bridge-ac')
      .add('V1', 'voltage-source', { waveform: 'sine', amplitude: 10, frequency: 50 })
      .add('BR1', 'bridge-rectifier')
      .add('RL', 'resistor', { resistance: 1000 })
      .connect('ac1', ['V1.pos', 'BR1.ac1'])
      .connect('ac2', ['V1.neg', 'BR1.ac2'])
      .connect('out', ['BR1.pos', 'RL.a'])
      .ground(['BR1.neg', 'RL.b'])
      .build();
    const solution = solveTransient(project, { stopTime: 0.04, timeStep: 1e-4 }, { probes: [{ kind: 'node-voltage', id: 'out', nodeId: 'out' }] });
    expect(solution.output.ok).toBe(true);
    const peak = bisect((i) => 2 * (N * VT * Math.log(i / IS + 1) + i * RS) + i * 1000 - 10, 1e-9, 0.01) * 1000;
    recordAccuracy(SUITE, 'Köprü doğrultucu pozitif tepe', peak, solution.at('out', 0.005), { relative: 2e-3, unit: 'V', source: 'Shockley denklemi, ikiye bölme' });
    recordAccuracy(SUITE, 'Köprü doğrultucu negatif yarı periyot tepesi', peak, solution.at('out', 0.015), { relative: 2e-3, unit: 'V', source: 'Tam dalga doğrultma: |v| aynı tepe' });
    const lowest = Math.min(...Array.from(solution.wave('out')));
    expect(lowest).toBeGreaterThan(-1e-3);
  });

  it('süzgeç kondansatörüyle: dört diyot birden tıkadığında da çözüm sürer; çıkış tepe değerinde tutulur', () => {
    // Kondansatör dolduktan sonra dört diyot da tıkar ve kaynağın iki ucu çıkışa göre yüzer. Diyotların
    // eklem kapasitesi olmadan bu düğümleri yalnızca gmin tanımlar ve zaman adımı sıfıra çöker
    // (NUM_TIMESTEP_TOO_SMALL): köprünün en yaygın kullanımı olan süzgeçli doğrultucu simüle edilemezdi.
    const RL = 22e3;
    const C = 2.2e-6;
    const RS_SOURCE = 50;
    const project = new ProjectBuilder('bridge-filter')
      .add('V1', 'voltage-source', { waveform: 'sine', amplitude: 10, frequency: 50 })
      .add('RG', 'resistor', { resistance: RS_SOURCE })
      .add('BR1', 'bridge-rectifier')
      .add('C1', 'capacitor', { capacitance: C })
      .add('RL', 'resistor', { resistance: RL })
      .connect('src', ['V1.pos', 'RG.a'])
      .connect('ac1', ['RG.b', 'BR1.ac1'])
      .connect('ac2', ['V1.neg', 'BR1.ac2'])
      .connect('out', ['BR1.pos', 'C1.pos', 'RL.a'])
      .ground(['BR1.neg', 'C1.neg', 'RL.b'])
      .build();
    const solution = solveTransient(project, { stopTime: 0.1, timeStep: 2e-5, startMode: 'initial-conditions' }, { probes: [{ kind: 'node-voltage', id: 'out', nodeId: 'out' }] });
    expect(solution.output.ok).toBe(true);
    const settled = Array.from(solution.wave('out')).filter((_value, index) => (solution.time[index] as number) >= 0.05);
    // Tepe ve dip noktalarında kondansatör akımı sıfırdır: diyotlardan yalnızca yük akımı geçer.
    const load = 8.8 / RL;
    const drop = 2 * (N * VT * Math.log(load / IS + 1) + load * RS) + RS_SOURCE * load;
    // Boşalma, bir tepeden sonraki yarım dalgayla kesişene dek sürer: 10·sin φ − düşüm = (10 − düşüm)·e^(−(φ + π/2)/(ω·R·C)).
    const omegaTau = 2 * Math.PI * 50 * RL * C;
    let angle = 1;
    for (let step = 0; step < 80; step++) angle = Math.asin((drop + (10 - drop) * Math.exp(-(angle + Math.PI / 2) / omegaTau)) / 10);
    recordAccuracy(SUITE, 'Süzgeçli köprü doğrultucu: çıkış tepe değeri', 10 - drop, Math.max(...settled), { relative: 2e-2, unit: 'V', source: 'V_p − 2·V_D(I_yük) − R_kaynak·I_yük' });
    recordAccuracy(SUITE, 'Süzgeçli köprü doğrultucu: çıkışın dip değeri', 10 * Math.sin(angle) - drop, Math.min(...settled), { relative: 2e-2, unit: 'V', source: 'Üstel boşalma ile sinüsün kesişimi (sabit nokta yinelemesi)' });
  });
});

describe('direnç ağı', () => {
  it('üç paralel eleman + seri direnç: gerilim bölücü', () => {
    const project = new ProjectBuilder('network')
      .add('V1', 'dc-voltage-source', { voltage: 10 })
      .add('RN1', 'resistor-network-bussed', { resistance: 10e3 })
      .add('R1', 'resistor', { resistance: 1000 })
      .connect('vin', ['V1.pos', 'RN1.com'])
      .connect('x', ['RN1.r1', 'RN1.r2', 'RN1.r3', 'R1.a'])
      .ground(['V1.neg', 'R1.b'])
      .build();
    const solution = solveDc(project, EXACT);
    const upper = parallel(10e3, 10e3, 10e3);
    recordAccuracy(SUITE, 'Direnç ağı bölücü gerilimi', (10 * 1000) / (upper + 1000), solution.v('x'), { relative: 1e-12, unit: 'V', source: 'Paralel/seri direnç' });
  });
});

describe('DIP anahtar ve döner kodlayıcı', () => {
  const dip = (parameters: ParameterMap): Project =>
    new ProjectBuilder('dip')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('SW1', 'dip-switch-4', parameters)
      .add('R1', 'resistor', { resistance: 1000 })
      .add('R2', 'resistor', { resistance: 1000 })
      .connect('vin', ['V1.pos', 'SW1.a1', 'SW1.a3'])
      .connect('o1', ['SW1.b1', 'R1.a'])
      .connect('o3', ['SW1.b3', 'R2.a'])
      .ground(['V1.neg', 'R1.b', 'R2.b'])
      .build();

  it('her kontak bağımsızdır', () => {
    const solution = solveDc(dip({ switch1: true }), EXACT);
    recordAccuracy(SUITE, 'DIP anahtar kapalı kontak', (5 * 1000) / 1000.05, solution.v('o1'), { relative: 1e-12, unit: 'V', source: 'Bölücü: 50 mΩ kontak' });
    recordAccuracy(SUITE, 'DIP anahtar açık kontak', (5 * 1000) / (1e9 + 1000), solution.v('o3'), { relative: 1e-9, unit: 'V', source: 'Bölücü: 1 GΩ kontak' });
    expect(solution.output.snapshot?.components.SW1?.state).toMatchObject({ switch1: true, switch2: false, switch3: false, switch4: false, value: 1 });
    expect(solveDc(dip({ switch2: true, switch4: true })).output.snapshot?.components.SW1?.state.value).toBe(10);
  });

  it('kodlayıcı: bir çevrimde karesel (Gray) dizi, A önce kapanır', () => {
    const cycle = 360 / 24;
    const sequence = [0, 0.25, 0.5, 0.75].map((phase) => encoderContacts(phase * cycle, 24));
    expect(sequence).toEqual([
      { a: false, b: false },
      { a: true, b: false },
      { a: true, b: true },
      { a: false, b: true },
    ]);
    // Ters yönde B önce kapanır; dinlenme konumları (tam çevrimler) hep açıktır.
    expect(encoderContacts(-0.25 * cycle, 24)).toEqual({ a: false, b: true });
    for (const detent of [0, 1, 7, 23, 24, -3]) expect(encoderContacts(detent * cycle, 24)).toEqual({ a: false, b: false });
  });

  it('kodlayıcı devrede: çekme dirençli A/B çıkışları ve buton', () => {
    const project = new ProjectBuilder('encoder')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('RA', 'resistor', { resistance: 10e3 })
      .add('RB', 'resistor', { resistance: 10e3 })
      .add('RS', 'resistor', { resistance: 10e3 })
      .add('ENC1', 'rotary-encoder', { angle: 3.75, pressed: true })
      .connect('vcc', ['V1.pos', 'RA.a', 'RB.a', 'RS.a'])
      .connect('a', ['RA.b', 'ENC1.a'])
      .connect('b', ['RB.b', 'ENC1.b'])
      .connect('s', ['RS.b', 'ENC1.s1'])
      .ground(['V1.neg', 'ENC1.c', 'ENC1.s2'])
      .build();
    const solution = solveDc(project, EXACT);
    recordAccuracy(SUITE, 'Kodlayıcı A çıkışı (kapalı)', (5 * 0.05) / 10000.05, solution.v('a'), { relative: 1e-9, unit: 'V', source: 'Bölücü' });
    recordAccuracy(SUITE, 'Kodlayıcı B çıkışı (açık)', (5 * 1e9) / (1e9 + 10e3), solution.v('b'), { relative: 1e-12, unit: 'V', source: 'Bölücü' });
    recordAccuracy(SUITE, 'Kodlayıcı butonu (basılı)', (5 * 0.05) / 10000.05, solution.v('s'), { relative: 1e-9, unit: 'V', source: 'Bölücü' });
    expect(solution.output.snapshot?.components.ENC1?.state).toMatchObject({ contactA: true, contactB: false, pressed: true, angleDeg: 3.75 });
  });
});

describe('pasif buzzer', () => {
  const buzzer = (source: ParameterMap): Project =>
    new ProjectBuilder('piezo')
      .add('V1', 'voltage-source', source)
      .add('BZ1', 'buzzer-passive')
      .connect('drive', ['V1.pos', 'BZ1.pos'])
      .ground(['V1.neg', 'BZ1.neg'])
      .build();

  it('kare dalgayla sürüldüğünde işaretin frekansında ses verir', () => {
    const solution = solveTransient(buzzer({ waveform: 'square', amplitude: 2.5, offset: 2.5, frequency: 2000 }), { stopTime: 0.12, timeStep: 1e-5 });
    expect(solution.output.ok).toBe(true);
    const component = solution.output.snapshot?.components.BZ1;
    expect(component?.state.sounding).toBe(true);
    expect(component?.visual?.buzzerActive).toBe(true);
    recordAccuracy(SUITE, 'Pasif buzzer ses frekansı', 2000, component?.quantities.toneFrequency ?? Number.NaN, { relative: 1e-3, unit: 'Hz', source: 'Sürme işaretinin frekansı' });
  });

  it('DC gerilimle ses vermez; yalnızca kaçak akımı çeker', () => {
    const solution = solveDc(buzzer({ waveform: 'dc', voltage: 5 }), EXACT);
    expect(solution.output.snapshot?.components.BZ1?.state.sounding).toBe(false);
    recordAccuracy(SUITE, 'Pasif buzzer DC kaçak akımı', 5 / 10e6, solution.i('BZ1', 'pos'), { relative: 1e-9, unit: 'A', source: 'V / R_kaçak' });
  });
});

describe('PTC termistör ve fotodiyot', () => {
  const ptc = (): Project =>
    new ProjectBuilder('ptc').add('V1', 'dc-voltage-source', { voltage: 5 }).add('RT1', 'thermistor-ptc').connect('v', ['V1.pos', 'RT1.a']).ground(['V1.neg', 'RT1.b']).build();

  it.each([
    [25, 100],
    [80, 100],
    [100, 100 * Math.exp(0.16 * 20)],
    [200, 100 * 1e4],
  ])('PTC %s °C: direnç %s Ω', (temperature, resistance) => {
    const solution = solveDc(ptc(), { ...EXACT, environment: { components: { RT1: { temperatureC: temperature } } } });
    recordAccuracy(SUITE, `PTC akımı (${temperature} °C)`, 5 / resistance, solution.i('RT1', 'a'), { relative: 1e-9, unit: 'A', source: 'R = R₂₅·exp(eğim·(T − T_geçiş)), üst sınırlı' });
  });

  const SENSITIVITY = 70e-9;
  const IS = 1e-10;
  const N = 1.1;

  it('fotodiyot ters kutuplamada: çıkış akımı aydınlıkla doğrusal', () => {
    const project = new ProjectBuilder('photodiode')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('D1', 'photodiode')
      .add('R1', 'resistor', { resistance: 10e3 })
      .connect('vcc', ['V1.pos', 'D1.cathode'])
      .connect('out', ['D1.anode', 'R1.a'])
      .ground(['V1.neg', 'R1.b'])
      .build();
    for (const lux of [0, 100, 1000]) {
      const solution = solveDc(project, { ...EXACT, environment: { components: { D1: { illuminanceLux: lux } } } });
      // Işık akımı + ters doyma akımı + 1 TΩ paralel yol
      const current = bisect((i) => SENSITIVITY * lux - IS * Math.expm1(-(5 - i * 10e3) / (N * VT)) + (5 - i * 10e3) / 1e12 - i, 0, 1e-3);
      recordAccuracy(SUITE, `Fotodiyot çıkış gerilimi (${lux} lx)`, current * 10e3, solution.v('out'), { relative: 1e-6, absolute: lux === 0 ? 1e-9 : undefined, unit: 'V', source: 'I = S·E + I_s (ters kutuplama)' });
    }
  });

  it('fotodiyot fotovoltaik kipte: açık devre gerilimi', () => {
    const project = new ProjectBuilder('photovoltaic')
      .add('D1', 'photodiode')
      .add('R1', 'resistor', { resistance: 100e6 })
      .connect('out', ['D1.anode', 'R1.a'])
      .ground(['D1.cathode', 'R1.b'])
      .build();
    const solution = solveDc(project, { ...EXACT, environment: { components: { D1: { illuminanceLux: 1000 } } } });
    const voltage = bisect((v) => SENSITIVITY * 1000 - IS * Math.expm1(v / (N * VT)) - v / 100e6 - v / 1e12, 0, 1);
    recordAccuracy(SUITE, 'Fotodiyot açık devre gerilimi (1000 lx)', voltage, solution.v('out'), { relative: 1e-7, unit: 'V', source: 'I_ph = I_s·(exp(V/nV_T) − 1) + V/R' });
    expect(voltage).toBeGreaterThan(0.3);
  });
});

describe('optokuplör', () => {
  const opto = (load: number): Project =>
    new ProjectBuilder('opto')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('RIN', 'resistor', { resistance: 330 })
      .add('U1', 'optocoupler')
      .add('V2', 'dc-voltage-source', { voltage: 5 })
      .add('RL', 'resistor', { resistance: load })
      .connect('in', ['V1.pos', 'RIN.a'])
      .connect('led', ['RIN.b', 'U1.anode'])
      .connect('vcc', ['V2.pos', 'RL.a'])
      .connect('out', ['RL.b', 'U1.collector'])
      .ground(['V1.neg', 'U1.cathode', 'V2.neg', 'U1.emitter'])
      .build();

  it('doğrusal bölgede I_C = CTR · I_F', () => {
    const solution = solveDc(opto(100), EXACT);
    expect(solution.output.ok).toBe(true);
    const ledCurrent = solution.i('U1', 'anode');
    expect(ledCurrent).toBeGreaterThan(8e-3);
    expect(ledCurrent).toBeLessThan(13e-3);
    recordAccuracy(SUITE, 'Optokuplör kolektör akımı (CTR = %100)', ledCurrent, solution.i('U1', 'collector'), { relative: 5e-4, unit: 'A', source: 'I_C = CTR·I_F' });
    // Giriş ile çıkış arasında akım yolu yoktur: giriş akımı katottan geri döner.
    recordAccuracy(SUITE, 'Optokuplör giriş akım dengesi', 0, solution.i('U1', 'anode') + solution.i('U1', 'cathode'), { absolute: 1e-12, unit: 'A', source: 'Yalıtım' });
  });

  it('yük akımı sınırlayınca transistör doyar', () => {
    const solution = solveDc(opto(10e3), EXACT);
    const vce = solution.v('out');
    expect(vce).toBeGreaterThan(0);
    expect(vce).toBeLessThan(0.3);
    expect(solution.i('U1', 'collector')).toBeCloseTo((5 - vce) / 10e3, 9);
  });
});

describe('JFET', () => {
  const IDSS = 3e-3;
  const VP = -2;
  const LAMBDA = 0.01;

  it('V_GS = 0: I_D = I_DSS·(1 + λ·V_DS)', () => {
    const project = new ProjectBuilder('jfet').add('V1', 'dc-voltage-source', { voltage: 10 }).add('J1', 'jfet-n').connect('d', ['V1.pos', 'J1.d']).ground(['V1.neg', 'J1.g', 'J1.s']).build();
    const solution = solveDc(project, EXACT);
    recordAccuracy(SUITE, 'JFET I_DSS (V_GS = 0, V_DS = 10 V)', IDSS * (1 + LAMBDA * 10), solution.i('J1', 'd'), { relative: 1e-9, unit: 'A', source: 'Shichman–Hodges' });
  });

  it('kendinden kutuplama: I_D = I_DSS·(1 − V_GS/V_P)²·(1 + λ·V_DS)', () => {
    const RSOURCE = 1000;
    const project = new ProjectBuilder('jfet-bias')
      .add('V1', 'dc-voltage-source', { voltage: 10 })
      .add('J1', 'jfet-n')
      .add('RS', 'resistor', { resistance: RSOURCE })
      .connect('d', ['V1.pos', 'J1.d'])
      .connect('s', ['J1.s', 'RS.a'])
      .ground(['V1.neg', 'J1.g', 'RS.b'])
      .build();
    const solution = solveDc(project, EXACT);
    const current = bisect((i) => IDSS * (1 - (-i * RSOURCE) / VP) ** 2 * (1 + LAMBDA * (10 - i * RSOURCE)) - i, 0, 1.9e-3);
    recordAccuracy(SUITE, 'JFET kendinden kutuplama akımı', current, solution.i('J1', 'd'), { relative: 1e-7, unit: 'A', source: 'Karesel yasa, ikiye bölme' });
  });
});

describe('tristör ve triyak', () => {
  const VT0 = 1.0;
  const RON = 0.03;
  const scr = (gate: ParameterMap, supply: ParameterMap = { waveform: 'dc', voltage: 12 }): Project =>
    new ProjectBuilder('scr')
      .add('V1', 'voltage-source', supply)
      .add('RL', 'resistor', { resistance: 100 })
      .add('Q1', 'scr')
      .add('VG', 'voltage-source', gate)
      .add('RG', 'resistor', { resistance: 1000 })
      .connect('vin', ['V1.pos', 'RL.a'])
      .connect('a', ['RL.b', 'Q1.anode'])
      .connect('vg', ['VG.pos', 'RG.a'])
      .connect('g', ['RG.b', 'Q1.gate'])
      .ground(['V1.neg', 'Q1.cathode', 'VG.neg'])
      .build();

  it('kapı akımı yokken kesimdedir, tetiklenince iletir', () => {
    const off = solveDc(scr({ waveform: 'dc', voltage: 0 }), EXACT);
    expect(off.output.snapshot?.components.Q1?.state.conducting).toBe(false);
    recordAccuracy(SUITE, 'Tristör kesim akımı', 12 / (1e8 + 100), off.i('Q1', 'anode'), { relative: 1e-6, unit: 'A', source: 'V / (R_kesim + R_yük)' });
    const on = solveDc(scr({ waveform: 'dc', voltage: 5 }), EXACT);
    expect(on.output.snapshot?.components.Q1?.state.conducting).toBe(true);
    recordAccuracy(SUITE, 'Tristör iletim akımı', (12 - VT0) / (100 + RON), on.i('Q1', 'anode'), { relative: 1e-9, unit: 'A', source: '(V − V_T0) / (R_yük + R_iletim)' });
  });

  it('tetik darbesinden sonra kilitli kalır; akım tutma akımının altına inince söner', () => {
    // Kapı: 1–2 ms arasında tek darbe. Besleme: 6 ms'ye kadar 12 V, 7 ms'de 0,2 V, 9 ms'de yeniden 12 V.
    const gate = { waveform: 'pwl', points: [[0, 0], [1e-3, 0], [1.001e-3, 5], [2e-3, 5], [2.001e-3, 0], [1, 0]] };
    const supply = { waveform: 'pwl', points: [[0, 12], [6e-3, 12], [7e-3, 0.2], [8e-3, 0.2], [9e-3, 12], [1, 12]] };
    const solution = solveTransient(scr(gate, supply), { stopTime: 0.012, timeStep: 2e-5 }, { probes: [{ kind: 'component-current', id: 'i', componentId: 'RL', pinId: 'a' }] });
    expect(solution.output.ok).toBe(true);
    expect(Math.abs(solution.at('i', 0.5e-3))).toBeLessThan(1e-6);
    recordAccuracy(SUITE, 'Tristör kilitlenme (darbeden sonra akım)', (12 - VT0) / (100 + RON), solution.at('i', 5e-3), { relative: 1e-6, unit: 'A', source: '(V − V_T0) / (R_yük + R_iletim)' });
    // Besleme geri geldiğinde kapı akımı yok: sönmüş kalır.
    expect(Math.abs(solution.at('i', 0.0115))).toBeLessThan(1e-6);
    expect(solution.output.snapshot?.components.Q1?.state.conducting).toBe(false);
  });

  it('durum değiştirdiği anın kaydı, çözümün ait olduğu durumla yapılır (sahte akım sıçraması yok)', () => {
    // Düzeltmeden önce iletime geçilen an, yeni durumla ama eski (kesimdeki) çözümle değerlendiriliyordu:
    // kayıtta (12 V − V_T0) / r_iletim ≈ 367 A'lik gerçek olmayan bir örnek ve 12 A sınırlı tristörde
    // "akım sınırı aşıldı" uyarısı çıkıyordu.
    const gate = { waveform: 'pwl', points: [[0, 0], [1e-3, 0], [1.001e-3, 5], [2e-3, 5], [2.001e-3, 0], [1, 0]] };
    const project = scr(gate);
    Object.assign(project.components.find((component) => component.id === 'Q1')?.parameters as ParameterMap, { maxCurrent: 12 });
    const solution = solveTransient(project, { stopTime: 4e-3, timeStep: 2e-5 }, { probes: [{ kind: 'component-current', id: 'iq', componentId: 'Q1', pinId: 'anode' }] });
    expect(solution.output.ok).toBe(true);
    const conducting = (12 - VT0) / (100 + RON);
    const largest = Math.max(...Array.from(solution.wave('iq'), Math.abs));
    recordAccuracy(SUITE, 'Tristör akımının en büyük kayıtlı değeri (tetikleme anı dahil)', conducting, largest, { relative: 1e-6, unit: 'A', source: '(V − V_T0) / (R_yük + R_iletim)' });
    expect(codes(solution.diagnostics)).not.toContain('ELEC_OVERCURRENT');
    expect(solution.output.snapshot?.components.Q1?.state.conducting).toBe(true);
  });

  it('triyak sürekli kapı akımıyla iki yarı periyotta da iletir', () => {
    const triac = (gateVoltage: number): Project =>
      new ProjectBuilder('triac')
        .add('V1', 'voltage-source', { waveform: 'sine', amplitude: 24, frequency: 50 })
        .add('RL', 'resistor', { resistance: 100 })
        .add('Q1', 'triac')
        .add('VG', 'dc-voltage-source', { voltage: gateVoltage })
        .add('RG', 'resistor', { resistance: 330 })
        .connect('vin', ['V1.pos', 'RL.a'])
        .connect('mt2', ['RL.b', 'Q1.mt2'])
        .connect('vg', ['VG.pos', 'RG.a'])
        .connect('g', ['RG.b', 'Q1.gate'])
        .ground(['V1.neg', 'Q1.mt1', 'VG.neg'])
        .build();
    const probes = [{ kind: 'component-current' as const, id: 'i', componentId: 'RL', pinId: 'a' }];
    const driven = solveTransient(triac(5), { stopTime: 0.04, timeStep: 5e-5 }, { probes });
    expect(driven.output.ok).toBe(true);
    const peak = (24 - VT0) / (100 + RON);
    recordAccuracy(SUITE, 'Triyak pozitif yarı periyot tepe akımı', peak, driven.at('i', 0.005), { relative: 2e-3, unit: 'A', source: '(V_tepe − V_T0) / (R_yük + R_iletim)' });
    recordAccuracy(SUITE, 'Triyak negatif yarı periyot tepe akımı', -peak, driven.at('i', 0.015), { relative: 2e-3, unit: 'A', source: 'İki yönlü iletim' });
    const idle = solveTransient(triac(0), { stopTime: 0.04, timeStep: 5e-5 }, { probes });
    expect(Math.max(...Array.from(idle.wave('i'), Math.abs))).toBeLessThan(1e-6);
  });
});

describe('servo motor', () => {
  const RISE = 100e-9;
  const servo = (width: number, supply = 5, angle = 0): Project =>
    new ProjectBuilder('servo')
      .add('V1', 'dc-voltage-source', { voltage: supply })
      .add('VS', 'voltage-source', { waveform: 'pulse', low: 0, high: 5, delay: 0, riseTime: RISE, fallTime: RISE, width, period: 0.02 })
      .add('M1', 'servo-motor', { angle })
      .connect('vcc', ['V1.pos', 'M1.vcc'])
      .connect('sig', ['VS.pos', 'M1.signal'])
      .ground(['V1.neg', 'VS.neg', 'M1.gnd'])
      .build();
  /** Eşik (1,5 V / 5 V) geçişleri arasındaki ölçülen darbe genişliği. */
  const measured = (width: number): number => width + 0.7 * RISE + 0.7 * RISE;
  const angleOf = (width: number): number => -90 + (180 * (measured(width) - 0.5e-3)) / (2.4e-3 - 0.5e-3);

  it.each([1.0e-3, 1.45e-3, 2.0e-3])('darbe genişliği %s s → açı', (width) => {
    const solution = solveTransient(servo(width), { stopTime: 0.3, timeStep: 1e-4 });
    expect(solution.output.ok).toBe(true);
    const state = solution.output.snapshot?.components.M1?.state;
    recordAccuracy(SUITE, `Servo açısı (${width * 1e3} ms darbe)`, angleOf(width), Number(state?.angleDeg), { absolute: 0.02, unit: '°', source: 'Doğrusal eşleme: 0,5 ms → −90°, 2,4 ms → +90°' });
    recordAccuracy(SUITE, `Servo ölçülen darbe genişliği (${width * 1e3} ms)`, measured(width), Number(state?.pulseWidth), { relative: 1e-4, unit: 's', source: 'Eşik geçişleri arası süre' });
    expect(state?.moving).toBe(false);
  });

  it('kol, besleme gerilimiyle orantılı hızla döner ve hareket ederken daha çok akım çeker', () => {
    const width = 2.0e-3;
    const solution = solveTransient(servo(width), { stopTime: 0.3, timeStep: 1e-4 }, { probes: [{ kind: 'component-current', id: 'i', componentId: 'M1', pinId: 'vcc' }] });
    const slew = 600 * (5 / 4.8);
    const duration = angleOf(width) / slew;
    // Hareket ilk darbenin düşen kenarında başlar; akım o süre boyunca yüksektir.
    const current = solution.wave('i');
    const { rising, falling } = crossings(solution.time, current, 0.1);
    expect(rising.length).toBe(1);
    recordAccuracy(SUITE, 'Servo dönüş süresi', duration, (falling[0] as number) - (rising[0] as number), { relative: 5e-3, unit: 's', source: 'Δaçı / (600 °/s · V/4,8 V)' });
    recordAccuracy(SUITE, 'Servo hareket akımı', (0.006 + 0.2) * (5 / 4.8), interpolate(solution.time, current, (rising[0] as number) + duration / 2), { relative: 1e-6, unit: 'A', source: '(I_boşta + I_hareket)·V/V_anma' });
    recordAccuracy(SUITE, 'Servo boşta akımı', 0.006 * (5 / 4.8), solution.at('i', 0.29), { relative: 1e-6, unit: 'A', source: 'I_boşta·V/V_anma' });
  });

  it('besleme düşükse ya da işaret yoksa konum değişmez', () => {
    const starved = solveTransient(servo(2.0e-3, 2.5, 10), { stopTime: 0.1, timeStep: 1e-4 });
    expect(starved.output.snapshot?.components.M1?.state).toMatchObject({ angleDeg: 10, powered: false });
    const project = new ProjectBuilder('servo-idle').add('V1', 'dc-voltage-source', { voltage: 5 }).add('M1', 'servo-motor', { angle: -30 }).connect('vcc', ['V1.pos', 'M1.vcc']).ground(['V1.neg', 'M1.gnd', 'M1.signal']).build();
    const idle = solveTransient(project, { stopTime: 0.1, timeStep: 1e-4 });
    expect(idle.output.snapshot?.components.M1?.state).toMatchObject({ angleDeg: -30, signalValid: false });
  });
});

describe('adım motoru', () => {
  const STEP = 5e-3;
  /** k. fazı [k·STEP, (k+1)·STEP) aralığında toprağa çeken (bobini enerjileyen) sürücü. */
  const phase = (index: number, order: readonly number[]): ParameterMap => {
    const slot = order.indexOf(index);
    const start = slot * STEP;
    const end = start + STEP;
    const edge = 1e-6;
    const points: [number, number][] = [];
    if (slot === 0) points.push([0, 0], [end, 0], [end + edge, 5], [4 * STEP - edge, 5], [4 * STEP, 0]);
    else if (slot === 3) points.push([0, 5], [start, 5], [start + edge, 0], [4 * STEP - edge, 0], [4 * STEP, 5]);
    else points.push([0, 5], [start, 5], [start + edge, 0], [end, 0], [end + edge, 5], [4 * STEP, 5]);
    return { waveform: 'pwl', points, repeat: true };
  };
  const stepper = (order: readonly number[]): Project => {
    const builder = new ProjectBuilder('stepper').add('V1', 'dc-voltage-source', { voltage: 5 }).add('M1', 'stepper-motor');
    builder.connect('vcc', ['V1.pos', 'M1.common']);
    const grounds = ['V1.neg'];
    ['a', 'b', 'c', 'd'].forEach((name, index) => {
      builder.add(`VP${index}`, 'voltage-source', phase(index, order));
      builder.connect(`p${index}`, [`VP${index}.pos`, `M1.${name}`]);
      grounds.push(`VP${index}.neg`);
    });
    return builder.ground(grounds).build();
  };

  it('dalga sürüşünde her tam adım iki yarım adımdır; mil açısı adım sayısıyla orantılıdır', () => {
    // 8 tam adım = 2 elektriksel tur; 42 ms'de dizi yeniden ilk faza döner ve akım oturur.
    const solution = solveTransient(stepper([0, 1, 2, 3]), { stopTime: 0.042, timeStep: 2e-5 }, { probes: [{ kind: 'component-current', id: 'ia', componentId: 'M1', pinId: 'a' }] });
    expect(solution.output.ok).toBe(true);
    const state = solution.output.snapshot?.components.M1?.state;
    recordAccuracy(SUITE, 'Adım motoru mil açısı (8 tam adım)', (16 * 360) / 4096, Number(state?.angleDeg), { absolute: 0.01, unit: '°', source: 'Yarım adım = 360° / 4096' });
    recordAccuracy(SUITE, 'Adım motoru yarım adım sayısı', 16, Number(state?.halfSteps), { absolute: 0.1, unit: '', source: 'Tam adım = 2 yarım adım' });
    // Faz akımı: bobin 5 V'tan toprağa çekilir; akım pinden dışarı akar.
    recordAccuracy(SUITE, 'Adım motoru faz akımı', -5 / 50, solution.at('ia', 4.9e-3), { relative: 1e-3, unit: 'A', source: 'V / R_bobin (L/R = 0,6 ms)' });
  });

  it('ters faz sırası ters yöne döndürür', () => {
    const solution = solveTransient(stepper([0, 3, 2, 1]), { stopTime: 0.042, timeStep: 2e-5 });
    recordAccuracy(SUITE, 'Adım motoru ters yön mil açısı', -(16 * 360) / 4096, Number(solution.output.snapshot?.components.M1?.state.angleDeg), { absolute: 0.01, unit: '°', source: 'Ters dizi' });
  });
});

describe('karakter LCD (HD44780)', () => {
  interface Write {
    rs: 0 | 1;
    nibble: number;
  }
  const byte = (rs: 0 | 1, value: number): Write[] => [
    { rs, nibble: value >> 4 },
    { rs, nibble: value & 15 },
  ];
  const text = (value: string): Write[] => Array.from(value).flatMap((character) => byte(1, character.charCodeAt(0)));
  const INIT: Write[] = [{ rs: 0, nibble: 3 }, { rs: 0, nibble: 3 }, { rs: 0, nibble: 3 }, { rs: 0, nibble: 2 }, ...byte(0, 0x28), ...byte(0, 0x0c), ...byte(0, 0x01), ...byte(0, 0x06)];
  const SLOT = 2.5e-3;

  /** Yazma dizisini altı hattın (RS, E, D4–D7) parçalı doğrusal gerilimlerine çevirir. */
  function lcdProject(writes: Write[], options: { groundRw?: boolean; groundContrast?: boolean; slot?: number; lcd?: Record<string, number> } = {}): { project: Project; stopTime: number } {
    const slot = options.slot ?? SLOT;
    const lines: Record<string, [number, number][]> = { rs: [[0, 0]], e: [[0, 0]], d4: [[0, 0]], d5: [[0, 0]], d6: [[0, 0]], d7: [[0, 0]] };
    const edge = 1e-6;
    const set = (name: string, time: number, level: number): void => {
      const points = lines[name] as [number, number][];
      const last = points[points.length - 1] as [number, number];
      if (last[1] === level) return;
      points.push([Math.max(time, last[0] + edge), last[1]], [Math.max(time, last[0] + edge) + edge, level]);
    };
    writes.forEach((write, index) => {
      const start = 1e-3 + index * slot;
      set('rs', start, write.rs ? 5 : 0);
      for (let bit = 0; bit < 4; bit++) set(`d${4 + bit}`, start, (write.nibble >> bit) & 1 ? 5 : 0);
      set('e', start + 0.2 * slot, 5);
      set('e', start + 0.6 * slot, 0);
    });
    const stopTime = 1e-3 + writes.length * slot + 1e-3;
    for (const points of Object.values(lines)) points.push([stopTime + 1, (points[points.length - 1] as [number, number])[1]]);
    const builder = new ProjectBuilder('lcd').add('V1', 'dc-voltage-source', { voltage: 5 }).add('LCD1', 'lcd-1602', options.lcd ?? {});
    builder.connect('vcc', ['V1.pos', 'LCD1.vdd']);
    const grounds = ['V1.neg', 'LCD1.vss'];
    if (options.groundRw !== false) grounds.push('LCD1.rw');
    if (options.groundContrast !== false) grounds.push('LCD1.v0');
    for (const [name, points] of Object.entries(lines)) {
      builder.add(`V${name}`, 'voltage-source', { waveform: 'pwl', points });
      builder.connect(name, [`V${name}.pos`, `LCD1.${name}`]);
      grounds.push(`V${name}.neg`);
    }
    return { project: builder.ground(grounds).build(), stopTime };
  }

  const run = (writes: Write[], options?: Parameters<typeof lcdProject>[1]) => {
    const { project, stopTime } = lcdProject(writes, options);
    const solution = solveTransient(project, { stopTime, timeStep: 5e-5 });
    expect(solution.output.ok).toBe(true);
    return solution.output.snapshot?.components.LCD1;
  };

  it('4 bit başlatma dizisinden sonra iki satıra yazı yazılır', () => {
    const component = run([...INIT, ...text('ARC'), ...byte(0, 0x80 | 0x40), ...text('LABS 16x2')]);
    expect(component?.state.displayText).toBe(`${'ARC'.padEnd(16)}\n${'LABS 16x2'.padEnd(16)}`);
    expect(component?.state).toMatchObject({ displayOn: true, interface: 4, lines: 2, ignoredWrites: 0, readAttempts: 0, contrast: 1 });
    // İmleç son yazılan karakterin sağında: 2. satır, 9. sütun.
    expect(component?.state.cursorPosition).toBe(16 + 9);
  });

  it('ekran kaydırma, başa dönme ve özel karakter', () => {
    const custom = [0x0e, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11, 0x00];
    const component = run([
      ...INIT,
      ...byte(0, 0x40),
      ...custom.flatMap((row) => byte(1, row)),
      ...byte(0, 0x80),
      ...byte(1, 0x00),
      ...text('BC'),
      ...byte(0, 0x18), // ekranı bir sola kaydır
    ]);
    // Pencere bir karakter sola kaydı: ilk sütunda "B" görünür.
    expect(String(component?.state.displayText).split('\n')[0]).toBe('BC'.padEnd(16));
    expect(String(component?.state.cgram).slice(0, 16)).toBe(custom.map((row) => row.toString(16).padStart(2, '0')).join(''));
    const home = run([...INIT, ...byte(1, 0x00), ...text('BC'), ...byte(0, 0x18), ...byte(0, 0x02)]);
    expect(String(home?.state.displayText).split('\n')[0]).toBe('\u25a1BC'.padEnd(16));
    expect(String(home?.state.displayCodes).slice(0, 6)).toBe('004243');
  });

  it('20×4 modül: üçüncü ve dördüncü satır, birinci ve ikinci satırın devamıdır (0x14, 0x54)', () => {
    const component = run(
      [...INIT, ...text('BIR'), ...byte(0, 0x80 | 0x40), ...text('IKI'), ...byte(0, 0x80 | 0x14), ...text('UC'), ...byte(0, 0x80 | 0x54), ...text('DORT')],
      { lcd: { columns: 20, rows: 4 } },
    );
    expect(String(component?.state.displayText).split('\n')).toEqual(['BIR', 'IKI', 'UC', 'DORT'].map((line) => line.padEnd(20)));
    // İmleç dördüncü satırın beşinci sütununda.
    expect(component?.state.cursorPosition).toBe(3 * 20 + 4);
  });

  it('R/W toprağa bağlı değilse yazmalar kabul edilmez (iç çekme)', () => {
    const component = run([...INIT, ...text('ARC')], { groundRw: false });
    expect(component?.state.displayText).toBe(`${''.padEnd(16)}\n${''.padEnd(16)}`);
    expect(Number(component?.state.readAttempts)).toBeGreaterThan(0);
    expect(component?.state.displayOn).toBe(false);
  });

  it('kontrast ucu bağlı değilse karakterler görünmez', () => {
    const component = run([...INIT, ...text('ARC')], { groundContrast: false });
    expect(component?.state.displayText).toBe(`${'ARC'.padEnd(16)}\n${''.padEnd(16)}`);
    expect(component?.state.contrast).toBe(0);
  });

  it('meşgulken gelen komut yok sayılır (ekranı silme 1,52 ms sürer)', () => {
    // 0,3 ms aralıkla yazma: silme komutundan hemen sonraki komutlar kaybolur.
    const component = run([...INIT, ...text('ARC')], { slot: 0.3e-3 });
    expect(Number(component?.state.ignoredWrites)).toBeGreaterThan(0);
  });

  it('arka ışık akımı: seri dirençli LED', () => {
    const project = new ProjectBuilder('lcd-backlight')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('LCD1', 'lcd-1602')
      .connect('vcc', ['V1.pos', 'LCD1.vdd', 'LCD1.a'])
      .ground(['V1.neg', 'LCD1.vss', 'LCD1.k', 'LCD1.v0', 'LCD1.rw'])
      .build();
    const solution = solveDc(project, EXACT);
    const is = 0.02 / Math.expm1((3.1 - 0.02 * 2) / (3 * VT));
    const reference = solveDiodeResistor(5, 102, is, 3, VT);
    recordAccuracy(SUITE, 'LCD arka ışık akımı', reference.current, solution.i('LCD1', 'a'), { relative: 1e-7, unit: 'A', source: 'Shockley + Lambert W (100 Ω + 2 Ω seri)' });
    expect(Number(solution.output.snapshot?.components.LCD1?.state.backlight)).toBeGreaterThan(0.8);
  });
});

describe('sensör modülleri', () => {
  it('ultrasonik sensör: yankı darbesi 2·d/c sürer', () => {
    const project = new ProjectBuilder('sonar')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('VT', 'voltage-source', { waveform: 'pulse', low: 0, high: 5, delay: 1e-3, riseTime: 1e-7, fallTime: 1e-7, width: 12e-6, period: 1 })
      .add('U1', 'ultrasonic-hc-sr04')
      .add('RL', 'resistor', { resistance: 100e3 })
      .connect('vcc', ['V1.pos', 'U1.vcc'])
      .connect('trig', ['VT.pos', 'U1.trig'])
      .connect('echo', ['U1.echo', 'RL.a'])
      .ground(['V1.neg', 'VT.neg', 'U1.gnd', 'RL.b'])
      .build();
    for (const distance of [0.1, 0.5, 2]) {
      const solution = solveTransient(project, { stopTime: 0.02, timeStep: 2e-5 }, { probes: [{ kind: 'node-voltage', id: 'echo', nodeId: 'echo' }], environment: { components: { U1: { distanceM: distance } } } });
      expect(solution.output.ok).toBe(true);
      const { rising, falling } = crossings(solution.time, solution.wave('echo'), 2.5);
      expect(rising.length).toBe(1);
      recordAccuracy(SUITE, `Ultrasonik yankı genişliği (${distance} m)`, (2 * distance) / 343, (falling[0] as number) - (rising[0] as number), { relative: 5e-3, unit: 's', source: 't = 2·d / c' });
      recordAccuracy(SUITE, `Ultrasonik ölçülen mesafe (${distance} m)`, distance, Number(solution.output.snapshot?.components.U1?.state.measuredDistance), { relative: 1e-9, unit: 'm', source: 'd = c·t / 2' });
      // Yankı, tetiğin düşen kenarından 450 µs sonra başlar.
      expect(rising[0] as number).toBeGreaterThan(1e-3 + 12e-6 + 440e-6);
      expect(rising[0] as number).toBeLessThan(1e-3 + 12e-6 + 480e-6);
    }
  });

  it('ultrasonik sensör: ölçüm aralığı dışında zaman aşımı', () => {
    const project = new ProjectBuilder('sonar-timeout')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('VT', 'voltage-source', { waveform: 'pulse', low: 0, high: 5, delay: 1e-3, riseTime: 1e-7, fallTime: 1e-7, width: 12e-6, period: 1 })
      .add('U1', 'ultrasonic-hc-sr04')
      .add('RL', 'resistor', { resistance: 100e3 })
      .connect('vcc', ['V1.pos', 'U1.vcc'])
      .connect('trig', ['VT.pos', 'U1.trig'])
      .connect('echo', ['U1.echo', 'RL.a'])
      .ground(['V1.neg', 'VT.neg', 'U1.gnd', 'RL.b'])
      .build();
    const solution = solveTransient(project, { stopTime: 0.045, timeStep: 5e-5 }, { environment: { components: { U1: { distanceM: 9 } } } });
    recordAccuracy(SUITE, 'Ultrasonik zaman aşımı', 38e-3, Number(solution.output.snapshot?.components.U1?.state.echoWidth), { relative: 1e-9, unit: 's', source: 'Zaman aşımı parametresi' });
  });

  const module = (definitionId: string, parameters: ParameterMap, pins: [string, string, string], load: { to: 'supply' | 'ground'; resistance: number }): Project => {
    const builder = new ProjectBuilder(definitionId).add('V1', 'dc-voltage-source', { voltage: 5 }).add('U1', definitionId, parameters).add('RL', 'resistor', { resistance: load.resistance });
    builder.connect('vcc', ['V1.pos', `U1.${pins[0]}`, ...(load.to === 'supply' ? ['RL.a'] : [])]);
    builder.connect('out', [`U1.${pins[2]}`, load.to === 'supply' ? 'RL.b' : 'RL.a']);
    return builder.ground(['V1.neg', `U1.${pins[1]}`, ...(load.to === 'ground' ? ['RL.b'] : [])]).build();
  };

  it('Hall sensörü: histerezisli açık kollektör çıkış', () => {
    const project = module('hall-sensor', {}, ['vcc', 'gnd', 'out'], { to: 'supply', resistance: 10e3 });
    const at = (field: number) => solveDc(project, { ...EXACT, environment: { components: { U1: { magneticFieldT: field } } } });
    recordAccuracy(SUITE, 'Hall çıkışı (alan yok)', 5 * (1 - 10e3 / (10e3 + 1e12)), at(0).v('out'), { relative: 1e-9, unit: 'V', source: 'Açık kollektör + çekme direnci' });
    recordAccuracy(SUITE, 'Hall çıkışı (B > B_OP)', (5 * 10) / (10e3 + 10), at(0.015).v('out'), { relative: 1e-9, unit: 'V', source: 'Bölücü: 10 Ω iletim direnci' });
    // Çalışma ve bırakma noktaları arasındaki alan tek başına çıkışı çekmez.
    expect(at(0.01).v('out')).toBeGreaterThan(4.9);

    // Histerezis: 0 → 15 mT (çeker) → 10 mT (çekili kalır) → 5 mT (bırakır) → 10 mT (bırakılmış kalır)
    const events = [0.015, 0.01, 0.005, 0.01].map((field, index) => ({ time: (index + 1) * 1e-3, componentId: 'U1', state: { magneticFieldT: field } }));
    const solution = solveTransient(project, { stopTime: 5e-3, timeStep: 1e-5, events }, { probes: [{ kind: 'node-voltage', id: 'out', nodeId: 'out' }], environment: { components: { U1: { magneticFieldT: 0 } } } });
    expect(solution.output.ok).toBe(true);
    const levels = [0.5e-3, 1.5e-3, 2.5e-3, 3.5e-3, 4.5e-3].map((time) => solution.at('out', time) > 2.5);
    expect(levels).toEqual([true, false, false, true, true]);
  });

  it('PIR modülü: hareket durumuna göre 3,3 V çıkış', () => {
    const moving = solveDc(module('pir-sensor', { motionDetected: true }, ['vcc', 'gnd', 'out'], { to: 'ground', resistance: 10e3 }), EXACT);
    recordAccuracy(SUITE, 'PIR çıkışı (hareket var, 10 kΩ yük)', (3.3 * 10e3) / 11e3, moving.v('out'), { relative: 1e-9, unit: 'V', source: 'Thévenin: 3,3 V / 1 kΩ' });
    const still = solveDc(module('pir-sensor', { motionDetected: false }, ['vcc', 'gnd', 'out'], { to: 'ground', resistance: 10e3 }), EXACT);
    expect(Math.abs(still.v('out'))).toBeLessThan(1e-9);
  });

  it('kızılötesi alıcı: boşta yüksek, işaret alınırken alçak', () => {
    const idle = solveDc(module('ir-receiver', { irSignalPresent: false }, ['vs', 'gnd', 'out'], { to: 'ground', resistance: 1e6 }), EXACT);
    recordAccuracy(SUITE, 'IR alıcı boşta çıkış', 5 / (1 + 30e3 * (1 / 1e6 + 1e-12)), idle.v('out'), { relative: 1e-9, unit: 'V', source: 'İç çekme 30 kΩ, yük 1 MΩ' });
    const active = solveDc(module('ir-receiver', { irSignalPresent: true }, ['vs', 'gnd', 'out'], { to: 'ground', resistance: 1e6 }), EXACT);
    recordAccuracy(SUITE, 'IR alıcı etkin çıkış', 5 / (1 + 30e3 * (1 / 1e6 + 1 / 60)), active.v('out'), { relative: 1e-9, unit: 'V', source: 'İç çekme 30 kΩ, çıkış 60 Ω' });
  });

  it('toprak nemi sensörü: nemle doğrusal analog çıkış', () => {
    for (const moisture of [0, 50, 100]) {
      const solution = solveDc(module('soil-moisture-sensor', { soilMoisture: moisture }, ['vcc', 'gnd', 'aout'], { to: 'ground', resistance: 10e6 }), EXACT);
      const level = 2.8 + (1.2 - 2.8) * (moisture / 100);
      recordAccuracy(SUITE, `Toprak nemi çıkışı (%${moisture})`, (level * 10e6) / (10e6 + 1e3), solution.v('out'), { relative: 1e-9, unit: 'V', source: 'Doğrusal ara değer, 1 kΩ çıkış direnci' });
    }
  });

  it('besleme yoksa sensör çıkışı sürülmez', () => {
    const project = new ProjectBuilder('pir-unpowered')
      .add('V1', 'dc-voltage-source', { voltage: 2 })
      .add('U1', 'pir-sensor', { motionDetected: true })
      .add('RL', 'resistor', { resistance: 10e3 })
      .connect('vcc', ['V1.pos', 'U1.vcc'])
      .connect('out', ['U1.out', 'RL.a'])
      .ground(['V1.neg', 'U1.gnd', 'RL.b'])
      .build();
    const solution = solveDc(project, EXACT);
    expect(Math.abs(solution.v('out'))).toBeLessThan(1e-6);
    expect(solution.output.snapshot?.components.U1?.state.powered).toBe(false);
  });
});
