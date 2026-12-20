/** Transistörlü devreler: anahtarlama, kutuplama, yükselteç katları, MOSFET ve JFET uygulamaları. */
import type { CircuitRecipe } from '../builder/types';
import { activeRegion, amp, CELSIUS, cx, duty, extreme, frequency, gain, JUNCTION, junctionVoltage, level, par, reports, solveCurrent, thermalVoltage, timeTo, TRANSISTOR, volt, when, zc } from './helpers';
import { battery9, button, cFilm, cPolar, generator, jfet, led, nmos, npn, pmos, pnp, pot, r, R_BATTERY_9V, R_GENERATOR, signalDiode, supply, toggle } from './parts';

const RI = R_BATTERY_9V;
const RG = R_GENERATOR;
const CATEGORY = 'transistor';
const VT = thermalVoltage(CELSIUS);
const pressed = when('butona basılıyken', { SW1: { pressed: true } });
const released = when('buton bırakılmışken', { SW1: { pressed: false } });

/* ------------------------------------------------------------------ operating points (hand calculations) */

/** Fixed base bias: V_CC = I_B·R_B + V_BE, I_C = β_etkin · I_B. */
function fixedBias(vcc: number, rb: number, rc: number, beta: number): { ic: number; ib: number; vc: number } {
  const ic = solveCurrent((current) => {
    const collector = vcc - current * rc;
    const point = activeRegion(current, collector - 0.65, beta);
    return vcc - point.ib * rb - point.vbe;
  }, vcc / rc);
  const point = activeRegion(ic, vcc - ic * rc - 0.65, beta);
  return { ic, ib: point.ib, vc: vcc - ic * rc };
}

/** Voltage divider bias with an emitter resistor (r1 to the supply, r2 to ground). */
function dividerBias(vcc: number, r1: number, r2: number, rc: number, re: number, beta: number): { ic: number; ib: number; vb: number; ve: number; vc: number; gain: number } {
  const at = (current: number): { ib: number; vb: number; ve: number; vc: number; gain: number } => {
    const collector = vcc - current * rc;
    // V_CB changes the gain only a little: one refinement of the base voltage is enough.
    let point = activeRegion(current, collector - 1.5, beta);
    let base = point.ie * re + point.vbe;
    point = activeRegion(current, collector - base, beta);
    base = point.ie * re + point.vbe;
    return { ib: point.ib, vb: base, ve: point.ie * re, vc: collector, gain: point.gain };
  };
  const ic = solveCurrent((current) => {
    const state = at(current);
    return (vcc - state.vb) / r1 - state.vb / r2 - state.ib;
  }, vcc / (rc + re));
  return { ic, ...at(ic) };
}

/** Collector feedback bias: the base resistor comes from the collector. */
function feedbackBias(vcc: number, rb: number, rc: number, beta: number): { ic: number; vc: number } {
  const collectorAt = (current: number): number => {
    let collector = vcc - current * rc;
    for (let step = 0; step < 20; step += 1) {
      const point = activeRegion(current, collector - 0.65, beta);
      collector = vcc - (current + point.ib) * rc;
    }
    return collector;
  };
  const ic = solveCurrent((current) => {
    const collector = collectorAt(current);
    const point = activeRegion(current, collector - 0.65, beta);
    return collector - point.vbe - point.ib * rb;
  }, vcc / rc);
  return { ic, vc: collectorAt(ic) };
}

/** Emitter follower fed from the wiper of a potentiometer across the supply. */
function follower(vcc: number, potResistance: number, position: number, re: number): { ve: number; vb: number; ib: number; ie: number } {
  const source = potResistance * position * (1 - position);
  const ic = solveCurrent((current) => {
    const point = activeRegion(current, vcc * (1 - position), 150);
    return vcc * position - point.ib * source - point.vbe - point.ie * re;
  }, vcc / re);
  const point = activeRegion(ic, vcc * (1 - position), 150);
  return { ve: point.ie * re, vb: point.ie * re + point.vbe, ib: point.ib, ie: point.ie };
}

/** Drain current of the IRLZ44N of the library in saturation: (K/2)·(V_GS − V_T)²·(1 + λ·V_DS), K = 60 A/V², λ = 0,003 1/V. */
const MOS = { k: 60, lambda: 0.003, threshold: 1.5, resistance: 0.018 };

export const TRANSISTOR_CIRCUITS: CircuitRecipe[] = [
  {
    id: 'npn-anahtar-led',
    title: 'NPN Transistörle LED Anahtarlama',
    category: CATEGORY,
    level: 2,
    topics: ['transistör', 'npn', 'anahtar', 'doyum', 'kesim', '2n3904'],
    summary: 'Butonla verilen küçük beyz akımı, 2N3904’ü doyuma sokar ve kolektördeki LED’i yakar.',
    explanation: [
      'Transistör anahtar olarak kullanıldığında iki uç durumda çalışır: beyz akımı yokken kesimdedir (kolektörden akım geçmez), yeterli beyz akımı verildiğinde doyumdadır (kolektör–emiter gerilimi yaklaşık 0,1–0,2 V’a düşer).',
      'Butona basılınca beyz akımı I_B ≈ (9 − 0,7) / 10 kΩ ≈ 0,83 mA olur. Kolektör akımını LED ve 470 Ω direnç sınırlar: I_C ≈ (9 − 2 − 0,2) / 470 ≈ 14,5 mA. β·I_B bundan çok büyük olduğundan transistör doyumdadır.',
    ],
    tryIt: ['R2’yi 1 MΩ yapın: beyz akımı yetmez, transistör doyumdan çıkar ve LED kısılır.'],
    parts: { BT1: battery9(), SW1: button(), R1: r(470), R2: r(10_000), D1: led('red'), Q1: npn() },
    nets: {
      ARTI: ['BT1.pos', 'R1.1', 'SW1.p1'],
      LED: ['R1.2', 'D1.anode'],
      KOLEKTOR: ['D1.cathode', 'Q1.c'],
      BUTON: ['SW1.p3', 'R2.1'],
      BEYZ: ['R2.2', 'Q1.b'],
      EKSI: ['Q1.e', 'BT1.neg'],
    },
    ground: 'BT1.neg',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    analysis: { type: 'interactive' },
    checks: [
      amp('Kolektör akımı', 'Q1.c', 0, 'kesim: I_B = 0 → I_C ≈ 0', { ...released, tolerance: 5e-6, absolute: true }),
      amp('Beyz akımı', 'Q1.b', (9 - 0.7) / 10_000, 'I_B ≈ (9 V − 0,7 V) / 10 kΩ', { ...pressed, tolerance: 0.05 }),
      amp('Kolektör akımı', 'Q1.c', (9 - 2 - 0.15) / 470, 'I_C ≈ (9 V − V_LED − V_CE(doyum)) / 470 Ω', { ...pressed, tolerance: 0.05 }),
      volt('Kolektör–emiter gerilimi', 'Q1.c', 0.15, 'doyum: V_CE ≈ 0,1–0,2 V', { ...pressed, tolerance: 0.12, absolute: true }),
      reports('Çalışma bölgesi', 'Q1', 'region', 'saturation', 'β · I_B ≫ I_C → doyum', pressed),
    ],
  },
  {
    id: 'pnp-anahtar-led',
    title: 'PNP Transistörle Üst Taraftan Anahtarlama',
    category: CATEGORY,
    level: 2,
    topics: ['transistör', 'pnp', 'anahtar', 'üst taraf anahtarı', '2n3906'],
    summary: 'PNP transistör yükü artı hattan anahtarlar; beyzi toprağa çekilince iletir.',
    explanation: [
      'PNP transistörde akım yönleri NPN’in tersidir: emiter artı hatta bağlanır ve transistör, beyzinden dışarı doğru akım aktığında iletir. Beyz emiterden yaklaşık 0,7 V daha düşük gerilime çekilince emiterden kolektöre akım geçer.',
      'Buton basılı değilken R3, beyzi emiter gerilimine çeker ve transistörü kesimde tutar. Butona basılınca beyz akımı I_B ≈ (9 − 0,7) / 10 kΩ olur ve transistör doyar. Yükün bir ucu sürekli toprakta kaldığı için bu bağlantıya üst taraf anahtarı denir.',
    ],
    tryIt: ['R3’ü sökün: buton bırakıldığında beyz boşta kalır; gerçek devrede bu, parazitlerle istenmeyen iletime yol açabilir.'],
    parts: { BT1: battery9(), SW1: button(), R1: r(470), R2: r(10_000), R3: r(100_000), D1: led('red'), Q1: pnp() },
    nets: {
      ARTI: ['BT1.pos', 'Q1.e', 'R3.1'],
      BEYZ: ['Q1.b', 'R3.2', 'R2.1'],
      BUTON: ['R2.2', 'SW1.p1'],
      KOLEKTOR: ['Q1.c', 'R1.1'],
      LED: ['R1.2', 'D1.anode'],
      EKSI: ['BT1.neg', 'SW1.p3', 'D1.cathode'],
    },
    ground: 'BT1.neg',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    analysis: { type: 'interactive' },
    checks: [
      amp('LED akımı', 'D1.anode', 0, 'kesim: beyz emiter geriliminde', { ...released, tolerance: 5e-6, absolute: true }),
      amp('Beyz direnci akımı', 'R2.1', (9 - 0.7) / 10_000, 'I ≈ (9 V − V_EB) / R2', { ...pressed, tolerance: 0.03 }),
      amp('LED akımı', 'D1.anode', (9 - 2 - 0.1) / 470, 'I_C ≈ (9 V − V_EC(doyum) − V_LED) / R1', { ...pressed, tolerance: 0.04 }),
      volt('Emiter–kolektör gerilimi', 'Q1.e', 0.1, 'doyum: V_EC ≈ 0,1 V', { ...pressed, minus: 'Q1.c', tolerance: 0.1, absolute: true }),
    ],
  },
  {
    id: 'transistor-calisma-bolgeleri',
    title: 'Transistörün Üç Çalışma Bölgesi',
    category: CATEGORY,
    level: 2,
    topics: ['transistör', 'kesim', 'aktif bölge', 'doyum', 'yük doğrusu', 'akım kazancı'],
    summary: 'Potansiyometre beyz akımını ayarlar: transistör kesimden aktif bölgeye, oradan doyuma geçer.',
    explanation: [
      'Beyz akımı sıfırken transistör kesimdedir: kolektörden akım geçmez, kolektör gerilimi beslemeye eşittir. Beyz akımı arttıkça kolektör akımı I_C = β · I_B bağıntısıyla artar; bu aktif bölgedir ve yükselteçler burada çalışır.',
      'Kolektör akımı, kolektör direncinin izin verdiği en büyük değere (9 V / 1 kΩ = 9 mA) yaklaştığında artık beyz akımını izleyemez: transistör doyumdadır ve kolektör–emiter gerilimi 0,1 V dolayına düşer.',
      'Aktif bölgede akım kazancı katalog değerinden (β = 150) biraz büyüktür, çünkü kolektör–beyz gerilimi arttıkça kazanç da artar (Early etkisi, V_A = 100 V).',
    ],
    tryIt: ['Etkileşimli simülasyonda mili yavaşça çevirin; kolektör geriliminin 9 V’tan 0,1 V’a inişini multimetreyle izleyin.'],
    parts: { BT1: battery9(), RV1: pot(10_000, 0.2), R1: r(100_000), R2: r(1000), Q1: npn() },
    nets: {
      ARTI: ['BT1.pos', 'RV1.p3', 'R2.1'],
      SURGU: ['RV1.p2', 'R1.1'],
      BEYZ: ['R1.2', 'Q1.b'],
      KOLEKTOR: ['R2.2', 'Q1.c'],
      EKSI: ['BT1.neg', 'RV1.p1', 'Q1.e'],
    },
    ground: 'BT1.neg',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    analysis: { type: 'interactive' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'Q1.c', minus: 'Q1.e' } },
    checks: (() => {
      const cutoff = when('sürgü en alttayken', { RV1: { position: 0 } });
      const active = when('sürgü %20 konumundayken', { RV1: { position: 0.2 } });
      const saturated = when('sürgü en üstteyken', { RV1: { position: 1 } });
      // Active region: the battery feeds the potentiometer (0,9 mA) and the collector.
      const ic = solveCurrent((current) => {
        const supplyVoltage = 9 - RI * (current + 0.0009);
        const point = activeRegion(current, supplyVoltage - current * 1000 - 0.65);
        return supplyVoltage * 0.2 - point.ib * (100_000 + par(2000, 8000)) - point.vbe;
      }, 0.009);
      const vcc = 9 - RI * (ic + 0.0009);
      return [
        volt('Kolektör gerilimi', 'Q1.c', 9, 'kesim: I_C = 0 → V_C = V_CC', { ...cutoff, tolerance: 0.002 }),
        reports('Çalışma bölgesi', 'Q1', 'region', 'cutoff', 'I_B = 0', cutoff),
        amp('Kolektör akımı', 'Q1.c', ic, 'I_B = (0,2 · V_CC − V_BE) / (R1 + R_pot); I_C = β_etkin · I_B', { ...active, tolerance: 0.02 }),
        volt('Kolektör gerilimi', 'Q1.c', vcc - ic * 1000, 'V_C = V_CC − I_C · R2', { ...active, tolerance: 0.02 }),
        reports('Çalışma bölgesi', 'Q1', 'region', 'active', 'V_CE > V_CE(doyum)', active),
        amp('Kolektör akımı', 'Q1.c', (9 - 0.1) / (1000 + RI), 'doyum: I_C ≈ (V_CC − 0,1 V) / R2', { ...saturated, tolerance: 0.02 }),
        volt('Kolektör–emiter gerilimi', 'Q1.c', 0.1, 'doyum: V_CE ≈ 0,1 V', { ...saturated, tolerance: 0.08, absolute: true }),
        reports('Çalışma bölgesi', 'Q1', 'region', 'saturation', 'β · I_B > I_C', saturated),
      ];
    })(),
  },
  {
    id: 'sabit-beyz-kutuplamasi',
    title: 'Sabit Beyz Akımıyla Kutuplama',
    category: CATEGORY,
    level: 2,
    topics: ['kutuplama', 'sabit beyz', 'çalışma noktası', 'akım kazancı', 'beta'],
    summary: 'Tek dirençle kutuplama basittir ama çalışma noktası transistörün β değerine sıkıca bağlıdır.',
    explanation: [
      'Beyz direnci beslemeden beyze sabit bir akım verir: I_B = (V_CC − V_BE) / R_B ≈ 8,4 µA. Kolektör akımı bunun β katıdır; kolektör gerilimi V_C = V_CC − I_C · R_C ile bulunur.',
      'Bu devrenin zayıf yanı β’ya bağımlılığıdır. Aynı tip iki transistörün β değerleri iki kat farklı olabilir; β = 300 olan bir transistör takıldığında kolektör akımı da iki katına çıkar ve çalışma noktası doyuma doğru kayar. Seri üretimde bu yüzden tercih edilmez.',
    ],
    tryIt: ['Q1’in akım kazancını 300 yapın: kolektör gerilimi yaklaşık 6,1 V’tan 3,2 V’a iner.', 'Sonucu “Gerilim Bölücülü Kutuplama” devresiyle karşılaştırın.'],
    parts: { BT1: battery9(), R1: r(1_000_000), R2: r(2200), Q1: npn() },
    nets: { ARTI: ['BT1.pos', 'R1.1', 'R2.1'], BEYZ: ['R1.2', 'Q1.b'], KOLEKTOR: ['R2.2', 'Q1.c'], EKSI: ['BT1.neg', 'Q1.e'] },
    ground: 'BT1.neg',
    analysis: { type: 'dc' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'Q1.c', minus: 'Q1.e' } },
    checks: (() => {
      const nominal = fixedBias(9, 1_000_000, 2200 + RI, 150);
      const high = fixedBias(9, 1_000_000, 2200 + RI, 300);
      return [
        amp('Beyz akımı', 'Q1.b', nominal.ib, 'I_B = (V_CC − V_BE) / R1', { tolerance: 0.01 }),
        amp('Kolektör akımı', 'Q1.c', nominal.ic, 'I_C = β_etkin · I_B; β_etkin = β · (1 + V_CB / V_A)', { tolerance: 0.02 }),
        volt('Kolektör gerilimi', 'Q1.c', 9 - nominal.ic * (2200 + RI), 'V_C = V_CC − I_C · R2', { tolerance: 0.02 }),
        amp('Kolektör akımı', 'Q1.c', high.ic, 'β iki katına çıkınca I_C de yaklaşık iki katına çıkar', { ...when('β = 300 olan bir transistörle', { Q1: { beta: 300 } }), tolerance: 0.02 }),
      ];
    })(),
  },
  {
    id: 'gerilim-bolucu-kutuplama',
    title: 'Gerilim Bölücülü Kutuplama',
    category: CATEGORY,
    level: 3,
    topics: ['kutuplama', 'gerilim bölücü', 'emiter direnci', 'çalışma noktası', 'kararlılık'],
    summary: 'Bölücü beyz gerilimini, emiter direnci akımı belirler: çalışma noktası β değişse de yerinde kalır.',
    explanation: [
      'R1 ve R2 beyz gerilimini sabitler: V_B ≈ 9 V · 10 / 57 ≈ 1,58 V (beyz akımı bölücüyü biraz yükler). Emiter bunun bir V_BE altındadır ve emiter akımı I_E = V_E / R_E ile belirlenir. Kolektör akımı neredeyse emiter akımına eşittir.',
      'Emiter direnci negatif geri besleme sağlar: akım artmaya çalışırsa V_E yükselir, V_BE küçülür ve akım geri çekilir. Bu yüzden β iki katına çıksa bile kolektör akımı yalnızca yüzde birkaç değişir. Yükselteç katlarında en yaygın kutuplama budur.',
    ],
    tryIt: ['Q1’in akım kazancını 300 yapın: çalışma noktası neredeyse hiç değişmez.', 'R4’ü kısa devre edin (1 Ω yapın): geri besleme kalkar, transistör doyuma gider.'],
    parts: { BT1: battery9(), R1: r(47_000), R2: r(10_000), R3: r(2200), R4: r(470), Q1: npn() },
    nets: {
      ARTI: ['BT1.pos', 'R1.1', 'R3.1'],
      BEYZ: ['R1.2', 'R2.1', 'Q1.b'],
      KOLEKTOR: ['R3.2', 'Q1.c'],
      EMITER: ['Q1.e', 'R4.1'],
      EKSI: ['BT1.neg', 'R2.2', 'R4.2'],
    },
    ground: 'BT1.neg',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    analysis: { type: 'dc' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'Q1.c', minus: 'BT1.neg' } },
    checks: (() => {
      const nominal = dividerBias(9, 47_000, 10_000, 2200, 470, 150);
      const high = dividerBias(9, 47_000, 10_000, 2200, 470, 300);
      return [
        volt('Beyz gerilimi', 'Q1.b', nominal.vb, '(V_CC − V_B) / R1 = V_B / R2 + I_B', { tolerance: 0.01 }),
        volt('Emiter gerilimi', 'Q1.e', nominal.ve, 'V_E = V_B − V_BE', { tolerance: 0.02 }),
        amp('Kolektör akımı', 'Q1.c', nominal.ic, 'I_C ≈ I_E = V_E / R4', { tolerance: 0.02 }),
        volt('Kolektör gerilimi', 'Q1.c', nominal.vc, 'V_C = V_CC − I_C · R3', { tolerance: 0.02 }),
        amp('Kolektör akımı', 'Q1.c', high.ic, 'β iki katına çıksa da I_C yalnızca birkaç yüzde artar', { ...when('β = 300 olan bir transistörle', { Q1: { beta: 300 } }), tolerance: 0.02 }),
      ];
    })(),
  },
  {
    id: 'kolektor-geri-beslemeli-kutuplama',
    title: 'Kolektör Geri Beslemeli Kutuplama',
    category: CATEGORY,
    level: 3,
    topics: ['kutuplama', 'geri besleme', 'çalışma noktası', 'kararlılık'],
    summary: 'Beyz direnci kolektörden beslenir: kolektör akımı artarsa beyz akımı kendiliğinden azalır.',
    explanation: [
      'Beyz direnci beslemeye değil kolektöre bağlanır. Kolektör akımı artarsa kolektör gerilimi düşer, beyz direncinin uçlarındaki gerilim azalır ve beyz akımı küçülür: devre kendini dengeler.',
      'Çalışma noktası I_C ≈ β · (V_CC − V_BE) / (R_B + β · R_C) ile bulunur. Sabit beyz kutuplamasına göre β değişimlerinden daha az etkilenir, üstelik yalnızca iki direnç gerektirir. Bu bağlantıda transistör hiçbir zaman doyuma giremez, çünkü kolektör gerilimi beyz geriliminin altına inemez.',
    ],
    tryIt: ['Q1’in akım kazancını 300 yapın: kolektör gerilimi düşer ama sabit beyz kutuplamasındaki kadar değil.'],
    parts: { BT1: battery9(), R1: r(220_000), R2: r(2200), Q1: npn() },
    nets: { ARTI: ['BT1.pos', 'R2.1'], KOLEKTOR: ['R2.2', 'R1.1', 'Q1.c'], BEYZ: ['R1.2', 'Q1.b'], EKSI: ['BT1.neg', 'Q1.e'] },
    ground: 'BT1.neg',
    analysis: { type: 'dc' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'Q1.c', minus: 'Q1.e' } },
    checks: (() => {
      const nominal = feedbackBias(9, 220_000, 2200 + RI, 150);
      const high = feedbackBias(9, 220_000, 2200 + RI, 300);
      return [
        amp('Kolektör akımı', 'Q1.c', nominal.ic, 'I_C ≈ β · (V_CC − V_BE) / (R1 + β · R2)', { tolerance: 0.02 }),
        volt('Kolektör gerilimi', 'Q1.c', nominal.vc, 'V_C = V_CC − (I_C + I_B) · R2', { tolerance: 0.02 }),
        volt('Kolektör gerilimi', 'Q1.c', high.vc, 'β iki katına çıkınca V_C düşer ama transistör aktif bölgede kalır', { ...when('β = 300 olan bir transistörle', { Q1: { beta: 300 } }), tolerance: 0.03 }),
        reports('Çalışma bölgesi', 'Q1', 'region', 'active', 'V_C > V_B: doyum olanaksız', when('β = 300 olan bir transistörle', { Q1: { beta: 300 } })),
      ];
    })(),
  },
  {
    id: 'emiter-izleyici',
    title: 'Emiter İzleyici (Tampon Kat)',
    category: CATEGORY,
    level: 2,
    topics: ['emiter izleyici', 'ortak kolektör', 'tampon', 'empedans uyumu', 'akım kazancı'],
    summary: 'Çıkış girişi bir V_BE altından izler; gerilim kazancı 1’e yakındır ama akım kazancı β + 1’dir.',
    explanation: [
      'Yük emitere bağlanır ve çıkış emiterden alınır. Emiter gerilimi beyz gerilimini yaklaşık 0,67 V aşağıdan izler: V_E = V_B − V_BE. Gerilim yükseltmez, ama yükün çektiği akımın yalnızca 1 / (β + 1)’i beyzden, yani işaret kaynağından çekilir.',
      'Bu özellik onu tampon yapar: 10 kΩ’luk potansiyometrenin orta ucuna 1 kΩ’luk yük doğrudan bağlansaydı gerilim çok düşerdi. Emiter izleyiciyle potansiyometre yalnızca yaklaşık 25 µA beyz akımı görür.',
    ],
    tryIt: ['Mili çevirin: çıkış gerilimi orta uç gerilimini hep yaklaşık 0,7 V aşağıdan izler.', 'R1’i 100 Ω yapın: yük akımı on katına çıkar ama orta uç gerilimi çok az değişir.'],
    parts: { BT1: battery9(), RV1: pot(10_000, 0.5), Q1: npn(), R1: r(1000) },
    nets: { ARTI: ['BT1.pos', 'RV1.p3', 'Q1.c'], BEYZ: ['RV1.p2', 'Q1.b'], CIKIS: ['Q1.e', 'R1.1'], EKSI: ['BT1.neg', 'RV1.p1', 'R1.2'] },
    ground: 'BT1.neg',
    analysis: { type: 'interactive' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'Q1.e', minus: 'BT1.neg' } },
    checks: (() => {
      // The battery also feeds the potentiometer (0,9 mA) and the collector (≈ V_E / R1).
      const middle = follower(9 - RI * 0.0047, 10_000, 0.5, 1000);
      const upper = follower(9 - RI * 0.0074, 10_000, 0.8, 1000);
      const half = when('sürgü ortadayken', { RV1: { position: 0.5 } });
      return [
        volt('Çıkış (emiter) gerilimi', 'Q1.e', middle.ve, 'V_E = V_B − V_BE', { ...half, tolerance: 0.01 }),
        volt('Beyz–emiter gerilimi', 'Q1.b', middle.vb - middle.ve, 'V_BE = V_T · ln(I_C / I_S) ≈ 0,67 V', { ...half, minus: 'Q1.e', tolerance: 0.01 }),
        amp('Beyz akımı', 'Q1.b', middle.ib, 'I_B = I_E / (β_etkin + 1)', { ...half, tolerance: 0.02 }),
        amp('Yük akımı', 'R1.1', middle.ie, 'I_E = V_E / R1', { ...half, tolerance: 0.01 }),
        volt('Çıkış (emiter) gerilimi', 'Q1.e', upper.ve, 'V_E = V_B − V_BE', { ...when('sürgü %80 konumundayken', { RV1: { position: 0.8 } }), tolerance: 0.01 }),
      ];
    })(),
  },
  {
    id: 'ortak-emiterli-yukseltec',
    title: 'Ortak Emiterli Yükselteç',
    category: CATEGORY,
    level: 3,
    topics: ['yükselteç', 'ortak emiter', 'gerilim kazancı', 'kuplaj kondansatörü', 'küçük işaret'],
    summary: 'Gerilim bölücüyle kutuplanmış kat, işareti yaklaşık 4,5 kat yükseltir ve fazını ters çevirir.',
    explanation: [
      'Giriş işareti kuplaj kondansatörü üzerinden beyze uygulanır; kondansatör, kutuplama gerilimini üreteçten ayırır. Beyz gerilimindeki küçük değişim emiter akımını, o da kolektör direncindeki gerilimi değiştirir. Çıkış kolektörden alınır ve girişe göre ters fazdadır.',
      'Emiter direnci köprülenmediğinde kazanç dirençlerin oranıyla belirlenir: A ≈ R_C / (R_E + r_e); burada r_e = V_T / I_E ≈ 15 Ω transistörün iç emiter direncidir. Sonuç 2200 / (470 + 15) ≈ 4,5 olur ve transistörün β değerinden neredeyse bağımsızdır.',
      'Alt kesim frekansını kuplaj kondansatörü ile katın giriş direnci (yaklaşık 7,4 kΩ) belirler: f ≈ 1 / (2π · 7,4 kΩ · 1 µF) ≈ 21 Hz.',
    ],
    tryIt: ['AC taramasını çalıştırın: kazanç 21 Hz’in üstünde düzleşir.', 'Geçici durum analizinde osiloskopla giriş ve çıkışı izleyin: çıkış ters fazlıdır.', 'R3’ü 4,7 kΩ yapın: kazanç yaklaşık iki katına çıkar.'],
    parts: { BT1: battery9(), FG1: generator('sine', 1, '1000', 0.2), C1: cFilm(1e-6), R1: r(47_000), R2: r(10_000), R3: r(2200), R4: r(470), Q1: npn() },
    nets: {
      GIRIS: ['FG1.out', 'C1.1'],
      BEYZ: ['C1.2', 'R1.2', 'R2.1', 'Q1.b'],
      ARTI: ['BT1.pos', 'R1.1', 'R3.1'],
      KOLEKTOR: ['R3.2', 'Q1.c'],
      EMITER: ['Q1.e', 'R4.1'],
      GND: ['FG1.gnd', 'BT1.neg', 'R2.2', 'R4.2'],
    },
    ground: 'BT1.neg',
    rails: { plus: 'ARTI', minus: 'GND' },
    analysis: { type: 'ac', from: 1, to: 1_000_000, pointsPerDecade: 20, input: 'FG1', output: 'Q1.c' },
    instruments: { oscilloscope: ['C1.1', 'Q1.c'] },
    checks: (() => {
      const bias = dividerBias(9, 47_000, 10_000, 2200, 470, 150);
      const re = VT / (bias.ic + bias.ib);
      const base = (bias.gain + 1) * (re + 470);
      const input = par(47_000, 10_000, base);
      const stage = ((bias.gain / (bias.gain + 1)) * 2200) / (re + 470);
      const h = (f: number): number => stage * cx.abs(cx.div(cx.of(input), cx.add(cx.of(input + RG), zc(f, 1e-6))));
      return [
        gain('Gerilim kazancı, 1 kHz', 1000, h(1000), 'A ≈ R3 / (R4 + r_e); r_e = V_T / I_E', 0.03),
        gain('Gerilim kazancı, 100 kHz', 100_000, h(100_000), 'orta bant: kazanç frekanstan bağımsız', 0.03),
        gain('Gerilim kazancı, 21 Hz (alt kesim)', 1 / (2 * Math.PI * (input + RG) * 1e-6), stage * (input / (input + RG)) * Math.SQRT1_2, 'f_alt = 1 / (2π · (R_giriş + 50 Ω) · C1); kazanç orta bandın 1/√2’si', 0.03),
        volt('Kolektör çalışma gerilimi', 'Q1.c', bias.vc, 'V_C = V_CC − I_C · R3', { analysis: { type: 'dc' }, tolerance: 0.02 }),
      ];
    })(),
  },
  {
    id: 'emiter-kopruleme-kondansatoru',
    title: 'Emiter Köprüleme Kondansatörü',
    category: CATEGORY,
    level: 3,
    topics: ['yükselteç', 'ortak emiter', 'köprüleme kondansatörü', 'geçiş iletkenliği', 'kazanç'],
    summary: 'Emiter direncine paralel kondansatör, işaret için emiteri toprağa bağlar: kazanç 4,5’ten yaklaşık 140’a çıkar.',
    explanation: [
      'Emiter direnci çalışma noktasını kararlı tutar ama kazancı düşürür. Dirence paralel büyük bir kondansatör bağlanırsa doğru akım için direnç yerinde kalır, işaret frekansları içinse emiter toprağa kısa devre olur.',
      'Bu durumda kazanç A = g_m · R_C olur; g_m = I_C / V_T transistörün geçiş iletkenliğidir (burada yaklaşık 67 mA/V). Hesapta kolektör çıkış direnci r_o = (V_A + V_CE) / I_C ve katın üreteci yüklemesi de hesaba katılmıştır.',
      'Kazanç artık kolektör akımına, dolayısıyla sıcaklığa ve çalışma noktasına bağlıdır; ayrıca yalnızca birkaç milivoltluk girişlerde bozulmasız çalışır. Yüksek kazanç ile kararlılık arasındaki bu ödünleşim yükselteç tasarımının temel konusudur.',
    ],
    tryIt: ['C2’yi sökün: kazanç 4,5’e düşer.', 'Üretecin genliğini 50 mV yapıp geçici durum analizini çalıştırın: çıkış dalgası belirgin biçimde bozulur.'],
    parts: { BT1: battery9(), FG1: generator('sine', 1, '10000', 0.005), C1: cFilm(1e-6), R1: r(47_000), R2: r(10_000), R3: r(2200), R4: r(470), C2: cPolar(100e-6, 0), Q1: npn() },
    nets: {
      GIRIS: ['FG1.out', 'C1.1'],
      BEYZ: ['C1.2', 'R1.2', 'R2.1', 'Q1.b'],
      ARTI: ['BT1.pos', 'R1.1', 'R3.1'],
      KOLEKTOR: ['R3.2', 'Q1.c'],
      EMITER: ['Q1.e', 'R4.1', 'C2.pos'],
      GND: ['FG1.gnd', 'BT1.neg', 'R2.2', 'R4.2', 'C2.neg'],
    },
    ground: 'BT1.neg',
    rails: { plus: 'ARTI', minus: 'GND' },
    analysis: { type: 'ac', from: 10, to: 1_000_000, pointsPerDecade: 20, input: 'FG1', output: 'Q1.c' },
    instruments: { oscilloscope: ['C1.1', 'Q1.c'] },
    checks: (() => {
      const bias = dividerBias(9, 47_000, 10_000, 2200, 470, 150);
      const gm = bias.ic / VT;
      const input = par(47_000, 10_000, bias.gain / gm);
      const output = par(2200, (100 + bias.vc - bias.ve) / bias.ic);
      const h = (f: number): number => gm * output * cx.abs(cx.div(cx.of(input), cx.add(cx.of(input + RG), zc(f, 1e-6))));
      return [
        gain('Gerilim kazancı, 10 kHz', 10_000, h(10_000), 'A = g_m · (R3 ∥ r_o) · R_giriş / (R_giriş + 50 Ω); g_m = I_C / V_T', 0.04),
        gain('Gerilim kazancı, 50 kHz', 50_000, h(50_000), 'orta bant: kazanç frekanstan bağımsız', 0.04),
      ];
    })(),
  },
  {
    id: 'darlington-cifti',
    title: 'Darlington Çifti',
    category: CATEGORY,
    level: 3,
    topics: ['darlington', 'akım kazancı', 'yüksek kazanç', 'dokunmatik anahtar'],
    summary: 'Art arda iki transistörün kazançları çarpılır: 1 MΩ üzerinden gelen 7 µA, LED’i tam parlaklıkta yakar.',
    explanation: [
      'Birinci transistörün emiter akımı ikincinin beyz akımıdır. Toplam akım kazancı yaklaşık β₁ · β₂ olur; β = 150 olan iki transistörle bu 20 000’i geçer. Çok küçük bir akım büyük bir yükü anahtarlayabilir.',
      'Bedeli iki yerde ödenir: iletime geçmek için iki V_BE gerekir (yaklaşık 1,3 V) ve doyum gerilimi tek transistördeki 0,1 V yerine yaklaşık 0,75 V’tur, çünkü çıkış transistörünün kolektörü, beyzinin altına inemez. Tek transistör 8 µA beyz akımıyla yalnızca 1,2 mA verebilirdi.',
      'Yüksek kazanç kaçak akımları da yükseltir. Giriş boşta bırakılırsa birinci transistörün nanoamper düzeyindeki kaçağı on binlerce kat büyür ve LED hafifçe ışır. R3 bu kaçağı toprağa akıtarak buton bırakıldığında çifti kesimde tutar.',
    ],
    tryIt: ['R1’i 4,7 MΩ yapın: LED hâlâ tam yanar. Parmakla dokunarak çalışan anahtarlar bu yüksek kazançtan yararlanır.', 'R3’ü sökün ve butonu bırakın: LED tam sönmez; yaklaşık 0,2 mA kaçak akım akar.'],
    parts: { BT1: battery9(), SW1: button(), R1: r(1_000_000), R3: r(2_200_000), Q1: npn(), Q2: npn(), R2: r(470), D1: led('red') },
    nets: {
      ARTI: ['BT1.pos', 'SW1.p1', 'R2.1'],
      BUTON: ['SW1.p3', 'R1.1'],
      BEYZ: ['R1.2', 'R3.1', 'Q1.b'],
      ARA: ['Q1.e', 'Q2.b'],
      LED: ['R2.2', 'D1.anode'],
      KOLEKTOR: ['D1.cathode', 'Q1.c', 'Q2.c'],
      EKSI: ['BT1.neg', 'R3.2', 'Q2.e'],
    },
    ground: 'BT1.neg',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    analysis: { type: 'interactive' },
    checks: [
      amp('LED akımı', 'D1.anode', 0, 'kesim', { ...released, tolerance: 5e-6, absolute: true }),
      volt('Giriş (beyz) gerilimi', 'Q1.b', 1.3, 'iki eklem: V_B ≈ 2 · V_BE', { ...pressed, tolerance: 0.05 }),
      amp('R1 akımı', 'R1.1', (9 - 1.3) / 1_000_000, 'I = (9 V − 2 · V_BE) / R1 ≈ 7,7 µA', { ...pressed, tolerance: 0.02 }),
      amp('Q1 beyz akımı', 'Q1.b', (9 - 1.3) / 1_000_000 - 1.3 / 2_200_000, 'I_B = I_R1 − 2 · V_BE / R3 ≈ 7,1 µA', { ...pressed, tolerance: 0.03 }),
      volt('Kolektör–emiter gerilimi', 'Q2.c', 0.75, 'V_CE(doyum) ≈ V_BE(Q2) + V_CE(doyum)(Q1)', { ...pressed, tolerance: 0.1 }),
      amp('LED akımı', 'D1.anode', (9 - 2 - 0.75) / 470, 'I = (9 V − V_LED − 0,75 V) / R2', { ...pressed, tolerance: 0.04 }),
    ],
  },
  {
    id: 'akim-aynasi',
    title: 'Akım Aynası',
    category: CATEGORY,
    level: 3,
    topics: ['akım aynası', 'sabit akım', 'eş transistörler', 'early etkisi', 'tümdevre tekniği'],
    summary: 'Eş iki transistör: R1 ile belirlenen 1 mA’lik referans akımı, yük direncinden bağımsız olarak çıkışa kopyalanır.',
    explanation: [
      'Q1’in kolektörü beyzine bağlıdır; R1 üzerinden gelen akım onun V_BE gerilimini belirler: I_ref = (V_CC − V_BE) / R1 ≈ 1 mA. Q2’nin beyz–emiter gerilimi Q1’inkiyle aynıdır; transistörler eş olduğundan Q2’nin kolektör akımı da aynı olur.',
      'Çıkış akımı referanstan iki küçük nedenle ayrılır: referans akımının bir kısmı iki beyze gider (2/β kadar eksilme) ve Q2’nin kolektör gerilimi daha yüksek olduğu için Early etkisi akımını artırır (V_CB / V_A kadar). Yük direnci değiştiğinde akım yalnızca bu ikinci etki kadar değişir.',
      'Akım aynası, işlemsel yükselteçlerin ve hemen bütün analog tümdevrelerin temel yapı taşıdır.',
    ],
    tryIt: ['R2’yi 100 Ω ile 4,7 kΩ arasında değiştirin: akım yaklaşık 1 mA dolayında kalır.', 'R2’yi 10 kΩ yapın: Q2 doyuma girer, ayna bozulur.'],
    parts: { BT1: battery9(), R1: r(8200), Q1: npn(), Q2: npn(), R2: r(1000) },
    nets: { ARTI: ['BT1.pos', 'R1.1', 'R2.1'], REFERANS: ['R1.2', 'Q1.c', 'Q1.b', 'Q2.b'], CIKIS: ['R2.2', 'Q2.c'], EKSI: ['BT1.neg', 'Q1.e', 'Q2.e'] },
    ground: 'BT1.neg',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    analysis: { type: 'dc' },
    checks: (() => {
      const mirror = (load: number): { reference: number; output: number } => {
        const vcc = 9 - RI * 0.0021;
        // Both transistors share V_BE: the reference current feeds Q1 and the two bases.
        const reference = solveCurrent((ic1) => {
          const first = activeRegion(ic1, 0);
          const ic2 = solveCurrent((current) => {
            const second = activeRegion(current, vcc - current * load - first.vbe);
            return first.vbe - second.vbe;
          }, 0.005);
          const second = activeRegion(ic2, vcc - ic2 * load - first.vbe);
          return (vcc - first.vbe) / 8200 - ic1 - first.ib - second.ib;
        }, 0.002);
        const first = activeRegion(reference, 0);
        const output = solveCurrent((current) => first.vbe - activeRegion(current, vcc - current * load - first.vbe).vbe, 0.005);
        return { reference: (vcc - first.vbe) / 8200, output };
      };
      const light = mirror(1000);
      const heavy = mirror(4700);
      return [
        amp('Referans akımı', 'R1.1', light.reference, 'I_ref = (V_CC − V_BE) / R1', { tolerance: 0.01 }),
        amp('Çıkış akımı', 'R2.1', light.output, 'I_çıkış ≈ I_ref · (1 − 2/β) · (1 + V_CB / V_A)', { tolerance: 0.02 }),
        amp('Çıkış akımı', 'R2.1', heavy.output, 'yük 4,7 katına çıktı; akım yalnızca Early etkisi kadar değişir', { ...when('R2 = 4,7 kΩ iken', { R2: { resistance: 4700 } }), tolerance: 0.02 }),
      ];
    })(),
  },
  {
    id: 'sabit-akim-kaynagi-led',
    title: 'Transistörlü Sabit Akım Kaynağı',
    category: CATEGORY,
    level: 3,
    topics: ['sabit akım', 'akım kaynağı', 'led sürücü', 'diyot referansı', 'emiter direnci'],
    summary: 'İki diyot beyzi yaklaşık 1,15 V’ta tutar; LED akımı pil gerilimi düşse de neredeyse değişmez.',
    explanation: [
      'Seri iki diyodun üzerindeki gerilim, içlerinden geçen akım değişse de yaklaşık sabittir (2 · V_D ≈ 1,15 V). Bu gerilim transistörün beyzine uygulanır. Emiter bir V_BE aşağıdadır, dolayısıyla emiter direncinin üzerindeki gerilim V_D + V_D − V_BE ≈ 0,45 V’ta sabitlenir.',
      'Emiter akımı I = V_E / R_E ile belirlenir ve kolektördeki yükten ya da besleme geriliminden neredeyse bağımsızdır. Pil 9 V’tan 7 V’a düştüğünde ön dirençli bir LED’in akımı yaklaşık %30 azalırdı; burada değişim yüzde birkaçtır.',
    ],
    tryIt: ['Pil gerilimini 7 V yapın: LED parlaklığı değişmez.', 'R2’yi 22 Ω yapın: akım yaklaşık iki katına çıkar.'],
    parts: { BT1: battery9(), R1: r(10_000), D1: signalDiode(), D2: signalDiode(), Q1: npn(), R2: r(47), D3: led('red') },
    nets: {
      ARTI: ['BT1.pos', 'R1.1', 'D3.anode'],
      KOLEKTOR: ['D3.cathode', 'Q1.c'],
      BEYZ: ['R1.2', 'D1.anode', 'Q1.b'],
      ARA: ['D1.cathode', 'D2.anode'],
      EMITER: ['Q1.e', 'R2.1'],
      EKSI: ['BT1.neg', 'D2.cathode', 'R2.2'],
    },
    ground: 'BT1.neg',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    analysis: { type: 'interactive' },
    checks: (() => {
      const source = (battery: number): { ic: number; ve: number } => {
        const ic = solveCurrent((current) => {
          const vcc = battery - RI * (current + 0.0007);
          const point = activeRegion(current, vcc - 1.9 - 1.15);
          const base = point.ie * 47 + point.vbe;
          const reference = (vcc - base) / 10_000 - point.ib;
          return 2 * junctionVoltage(reference, JUNCTION['1n4148']) - base;
        }, 0.03);
        const vcc = battery - RI * (ic + 0.0007);
        return { ic, ve: activeRegion(ic, vcc - 1.9 - 1.15).ie * 47 };
      };
      const fresh = source(9);
      const weak = source(7);
      return [
        amp('LED akımı', 'D3.anode', fresh.ic, '2 · V_D(I_ref) = V_BE(I_C) + I_E · R2', { tolerance: 0.02 }),
        volt('Emiter direnci üzerindeki gerilim', 'Q1.e', fresh.ve, 'V_E = 2 · V_D − V_BE ≈ 0,45 V', { tolerance: 0.02 }),
        amp('LED akımı', 'D3.anode', weak.ic, 'kaynak 2 V düştü; akım yalnızca birkaç yüzde azalır', { ...when('pil 7 V’a düştüğünde', { BT1: { voltage: 7 } }), tolerance: 0.02 }),
      ];
    })(),
  },
  {
    id: 'mosfet-anahtar',
    title: 'N Kanal MOSFET ile Anahtarlama',
    category: CATEGORY,
    level: 2,
    topics: ['mosfet', 'n kanal', 'anahtar', 'kapı gerilimi', 'irlz44n', 'alt taraf anahtarı'],
    summary: 'Kapıya gerilim uygulanınca IRLZ44N iletir; kapıdan akım çekmez ve üzerinde yalnızca milivoltlar düşer.',
    explanation: [
      'MOSFET gerilimle kumanda edilir: kapı (G) ile kaynak (S) arasındaki gerilim eşik değerini (burada 1,5 V) aştığında savak (D) ile kaynak arasında iletken bir kanal oluşur. Kapı yalıtılmıştır; sürekli durumda kapıdan akım akmaz.',
      'İletimdeki MOSFET küçük bir direnç gibidir: IRLZ44N’de R_DS(açık) yaklaşık 0,02 Ω’dur. 15 mA’lik LED akımında üzerinde 0,3 mV düşer; bipolar transistördeki 0,1 V’luk doyum gerilimiyle karşılaştırıldığında kayıp çok küçüktür. Bu yüzden büyük akımlı yükler MOSFET’le anahtarlanır.',
      'R1 aşağı çekme direncidir: buton bırakıldığında kapıda kalan yükü boşaltır. Bu direnç olmasaydı kapı sığası yükünü korur ve MOSFET iletimde kalırdı.',
    ],
    tryIt: ['Etkileşimli simülasyonda butona basın; multimetreyle savak–kaynak gerilimini ölçün.'],
    parts: { BT1: battery9(), SW1: button(), R1: r(100_000), R2: r(470), D1: led('red'), Q1: nmos() },
    nets: {
      ARTI: ['BT1.pos', 'SW1.p1', 'R2.1'],
      KAPI: ['SW1.p3', 'R1.1', 'Q1.g'],
      LED: ['R2.2', 'D1.anode'],
      SAVAK: ['D1.cathode', 'Q1.d'],
      EKSI: ['BT1.neg', 'R1.2', 'Q1.s'],
    },
    ground: 'BT1.neg',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    analysis: { type: 'interactive' },
    checks: [
      amp('LED akımı', 'D1.anode', 0, 'V_GS = 0 < V_eşik: kanal yok', { ...released, tolerance: 5e-6, absolute: true }),
      volt('Kapı gerilimi', 'Q1.g', 0, 'R1 kapıyı toprağa çeker', { ...released, tolerance: 0.001, absolute: true }),
      amp('LED akımı', 'D1.anode', (9 - 2) / (470 + RI), 'I ≈ (9 V − V_LED) / R2', { ...pressed, tolerance: 0.03 }),
      volt('Savak–kaynak gerilimi', 'Q1.d', 0, 'V_DS = I · R_DS(açık) ≈ 15 mA · 0,02 Ω = 0,3 mV', { ...pressed, tolerance: 0.002, absolute: true }),
      amp('Kapı akımı', 'Q1.g', 0, 'kapı yalıtılmıştır', { ...pressed, tolerance: 1e-9, absolute: true }),
    ],
  },
  {
    id: 'mosfet-aktarim-egrisi',
    title: 'MOSFET Aktarım Eğrisi ve Eşik Gerilimi',
    category: CATEGORY,
    level: 3,
    topics: ['mosfet', 'eşik gerilimi', 'aktarım eğrisi', 'dc tarama', 'karesel yasa'],
    summary: 'Kapı gerilimi 0 V’tan 3 V’a taranır: savak akımı 1,5 V’ta başlar ve karesel yasayla hızla yükselir.',
    explanation: [
      'Eşik geriliminin altında kanal yoktur ve akım sıfırdır. Eşiğin üstünde, doyma bölgesinde akım kapı geriliminin fazlasının karesiyle artar: I_D = (K/2) · (V_GS − V_eşik)². IRLZ44N güç MOSFET’i olduğundan K çok büyüktür (60 A/V²): eşiğin yalnızca 20 mV üstünde akım 12 mA’i bulur.',
      'Akım, yük direncinin izin verdiği değere (9 V / 470 Ω ≈ 19 mA) ulaşınca MOSFET doğrusal (direnç) bölgesine girer; bundan sonra kapı gerilimini artırmak akımı değiştirmez, yalnızca kanal direncini düşürür. Anahtar uygulamalarında kapı bu yüzden eşiğin çok üstünde sürülür.',
    ],
    tryIt: ['DC taramasında savak akımını kapı gerilimine karşı çizdirin.', 'Q1’in eşik gerilimini 2 V yapın: eğri sağa kayar.'],
    parts: { BT1: battery9(), PS1: supply(3, 0.1), R1: r(470), Q1: nmos() },
    nets: { ARTI: ['BT1.pos', 'R1.1'], SAVAK: ['R1.2', 'Q1.d'], KAPI: ['PS1.pos', 'Q1.g'], GND: ['BT1.neg', 'PS1.neg', 'Q1.s'] },
    ground: 'BT1.neg',
    analysis: { type: 'dc-sweep', source: 'PS1', from: 0, to: 3, step: 0.01 },
    checks: (() => {
      const saturation = (gate: number): number =>
        solveCurrent((current) => (MOS.k / 2) * (gate - MOS.threshold) ** 2 * (1 + MOS.lambda * (9 - current * (470 + RI))) - current, 0.019);
      const on = 9 / (470 + RI + 1 / (MOS.k * 1.5) + MOS.resistance);
      return [
        amp('Savak akımı, V_GS = 1,0 V', 'R1.1', 0, 'eşiğin altında: I_D = 0', { at: 1, tolerance: 1e-6, absolute: true }),
        amp('Savak akımı, V_GS = 1,51 V', 'R1.1', saturation(1.51), 'I_D = (K/2) · (0,01 V)² · (1 + λ·V_DS) ≈ 3 mA', { at: 1.51, tolerance: 0.02 }),
        amp('Savak akımı, V_GS = 1,52 V', 'R1.1', saturation(1.52), 'I_D = (K/2) · (0,02 V)² · (1 + λ·V_DS) ≈ 12 mA', { at: 1.52, tolerance: 0.02 }),
        amp('Savak akımı, V_GS = 3 V', 'R1.1', on, 'doğrusal bölge: I_D = 9 V / (R1 + R_iç + R_DS(açık))', { at: 3, tolerance: 0.005 }),
      ];
    })(),
  },
  {
    id: 'p-mosfet-ust-taraf-anahtar',
    title: 'P Kanal MOSFET ile Üst Taraf Anahtarı',
    category: CATEGORY,
    level: 3,
    topics: ['mosfet', 'p kanal', 'üst taraf anahtarı', 'irf9540n', 'güç anahtarlama'],
    summary: 'P kanal MOSFET, kapısı kaynağından en az 3 V aşağı çekilince iletir ve yükü artı hattan besler.',
    explanation: [
      'P kanal MOSFET’te kaynak (S) artı hatta bağlanır. Kapı kaynakla aynı gerilimdeyken (V_GS = 0) MOSFET kesimdedir; kapı toprağa çekilince V_GS = −9 V olur, eşik (−3 V) aşılır ve MOSFET iletir.',
      'R1 kapıyı kaynağa çeker ve buton bırakıldığında MOSFET’i kapalı tutar. Yükün eksi ucu sürekli toprakta kaldığı için bu bağlantı, gövdesi şaseye bağlı yüklerde (örneğin otomotivde) ve besleme hattını açıp kapamak gereken yerlerde kullanılır.',
    ],
    tryIt: ['Butona basın: kapı gerilimi 9 V’tan 0 V’a iner ve LED yanar.'],
    parts: { BT1: battery9(), SW1: button(), R1: r(100_000), Q1: pmos(), R2: r(470), D1: led('green') },
    nets: {
      ARTI: ['BT1.pos', 'Q1.s', 'R1.1'],
      KAPI: ['R1.2', 'Q1.g', 'SW1.p1'],
      SAVAK: ['Q1.d', 'R2.1'],
      LED: ['R2.2', 'D1.anode'],
      EKSI: ['BT1.neg', 'SW1.p3', 'D1.cathode'],
    },
    ground: 'BT1.neg',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    analysis: { type: 'interactive' },
    checks: [
      amp('LED akımı', 'D1.anode', 0, 'V_GS = 0: kesim', { ...released, tolerance: 5e-6, absolute: true }),
      volt('Kapı–kaynak gerilimi', 'Q1.g', 0, 'R1 kapıyı kaynağa çeker', { ...released, minus: 'Q1.s', tolerance: 0.001, absolute: true }),
      volt('Kapı–kaynak gerilimi', 'Q1.g', -9, 'kapı toprakta: V_GS = −V_CC', { ...pressed, minus: 'Q1.s', tolerance: 0.01 }),
      amp('LED akımı', 'D1.anode', (9 - 2.15) / 470, 'I ≈ (9 V − V_LED) / R2; yeşil LED ≈ 2,15 V', { ...pressed, tolerance: 0.04 }),
      volt('Kaynak–savak gerilimi', 'Q1.s', 0, 'V_SD = I · R_DS(açık) ≈ 15 mA · 0,12 Ω ≈ 2 mV', { ...pressed, minus: 'Q1.d', tolerance: 0.005, absolute: true }),
    ],
  },
  {
    id: 'mosfet-acilis-gecikmesi',
    title: 'MOSFET’li Açılış Gecikmesi',
    category: CATEGORY,
    level: 3,
    topics: ['mosfet', 'zaman gecikmesi', 'rc', 'eşik gerilimi', 'gecikmeli açma'],
    summary: 'Besleme verildikten yaklaşık 1,8 s sonra LED yanar: kapıdaki RC devresi eşik gerilimine o kadar sürede ulaşır.',
    explanation: [
      'Kapı akım çekmediği için çok büyük dirençlerle sürülebilir. Burada kapıdaki kondansatör 1 MΩ üzerinden dolar: zaman sabiti τ = 1 MΩ · 10 µF = 10 s. Kapı gerilimi eşik değerine ulaşana kadar MOSFET kesimdedir.',
      'Gecikme, v(t) = V_CC · (1 − e^(−t/τ)) eğrisinin 1,5 V’a ulaştığı andır: t = τ · ln(V_CC / (V_CC − V_eşik)) = 10 s · ln(9 / 7,5) ≈ 1,82 s. Aynı devreyi bipolar transistörle kurmak zordur, çünkü beyz akımı kondansatörü boşaltır.',
    ],
    tryIt: ['R1’i 2,2 MΩ yapın: gecikme yaklaşık 4 s olur.', 'Geçici durum analizinde osiloskopla kapı gerilimini ve savak gerilimini izleyin.'],
    parts: { BT1: battery9(), R1: r(1_000_000), C1: cPolar(10e-6, 0), Q1: nmos(), R2: r(470), D1: led('red') },
    nets: {
      ARTI: ['BT1.pos', 'R1.1', 'R2.1'],
      KAPI: ['R1.2', 'C1.pos', 'Q1.g'],
      LED: ['R2.2', 'D1.anode'],
      SAVAK: ['D1.cathode', 'Q1.d'],
      EKSI: ['BT1.neg', 'C1.neg', 'Q1.s'],
    },
    ground: 'BT1.neg',
    rails: { plus: 'ARTI', minus: 'EKSI' },
    analysis: { type: 'transient', stopTime: 5, timeStep: 0.005, start: 'zero-state' },
    instruments: { oscilloscope: ['Q1.g', 'Q1.d'] },
    checks: [
      timeTo('Kapı geriliminin eşiğe (1,5 V) ulaşma süresi', 'Q1.g', 1.5, 10 * Math.log(9 / 7.5), 't = R1 · C1 · ln(V_CC / (V_CC − V_eşik))', { tolerance: 0.01 }),
      timeTo('Savak geriliminin 4,5 V’a inme süresi', 'Q1.d', 4.5, 10 * Math.log(9 / (9 - 1.5 - Math.sqrt((2 * 0.0055) / MOS.k))), 'I_D ≈ 5,5 mA için V_GS = V_eşik + √(2·I_D / K) ≈ 1,514 V', { from: 0.1, tolerance: 0.02 }),
      amp('LED akımı, t = 5 s', 'R2.1', (9 - 2) / (470 + RI), 'I ≈ (9 V − V_LED) / R2', { at: 5, tolerance: 0.03 }),
    ],
  },
  {
    id: 'jfet-sabit-akim-kaynagi',
    title: 'JFET ile Sabit Akım Kaynağı',
    category: CATEGORY,
    level: 3,
    topics: ['jfet', 'sabit akım', 'idss', '2n5457', 'akım kaynağı'],
    summary: 'Kapısı kaynağına bağlı JFET, yük değişse de yaklaşık I_DSS = 3 mA geçirir.',
    explanation: [
      'JFET, kapı gerilimi sıfırken iletimde olan bir transistördür. Kapı kaynağa bağlandığında (V_GS = 0) ve savak–kaynak gerilimi kısılma gerilimini (2 V) aştığında akım I_DSS değerinde doyar: kanal “kısılmıştır” ve gerilim arttıkça akım neredeyse artmaz.',
      'İki uçlu bu bağlantı hazır bir sabit akım kaynağıdır. Akımın gerilime küçük bağımlılığı kanal boyu modülasyonundan gelir: I_D = I_DSS · (1 + λ · V_DS), λ = 0,01 1/V. Yük direnci 100 Ω’dan 2,2 kΩ’a çıktığında akım yalnızca yaklaşık %6 değişir.',
    ],
    tryIt: ['R1’i değiştirin: akım 3 mA dolayında kalır.', 'R1’i 4,7 kΩ yapın: V_DS kısılma geriliminin altına düşer, JFET artık akımı sabit tutamaz.'],
    parts: { BT1: battery9(), Q1: jfet(), R1: r(1000) },
    nets: { ARTI: ['BT1.pos', 'R1.1'], SAVAK: ['R1.2', 'Q1.d'], EKSI: ['BT1.neg', 'Q1.s', 'Q1.g'] },
    ground: 'BT1.neg',
    analysis: { type: 'dc' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'R1.1', minus: 'R1.2' } },
    checks: (() => {
      const current = (load: number): number => (0.003 * (1 + 0.01 * 9)) / (1 + 0.003 * 0.01 * (load + RI));
      return [
        amp('Yük akımı', 'R1.1', current(1000), 'I_D = I_DSS · (1 + λ · V_DS); V_DS = 9 V − I_D · R1', { tolerance: 0.01 }),
        amp('Yük akımı', 'R1.1', current(100), 'yük 100 Ω: V_DS büyür, akım çok az artar', { ...when('R1 = 100 Ω iken', { R1: { resistance: 100 } }), tolerance: 0.01 }),
        amp('Yük akımı', 'R1.1', current(2200), 'yük 2,2 kΩ: V_DS = 2,25 V > |V_P|, akım hâlâ sabit', { ...when('R1 = 2,2 kΩ iken', { R1: { resistance: 2200 } }), tolerance: 0.01 }),
      ];
    })(),
  },
  {
    id: 'jfet-kendinden-kutuplama',
    title: 'JFET: Kendinden Kutuplama',
    category: CATEGORY,
    level: 3,
    topics: ['jfet', 'kutuplama', 'kaynak direnci', 'shockley denklemi', 'çalışma noktası'],
    summary: 'Kaynak direnci üzerindeki gerilim kapıyı kendiliğinden negatif kutuplar: I_D ≈ 1,4 mA.',
    explanation: [
      'N kanal JFET’in kapısı kaynağa göre negatif olmalıdır. Ayrı bir negatif kaynak kullanmak yerine kaynak ucuna bir direnç konur: savak akımı bu dirençte V_S = I_D · R_S gerilimini düşürür. Kapı R3 üzerinden topraktadır, dolayısıyla V_GS = −I_D · R_S olur.',
      'Çalışma noktası, bu doğru ile JFET’in aktarım eğrisinin kesiştiği yerdir: I_D = I_DSS · (1 − V_GS / V_P)². Akım artarsa V_GS daha negatif olur ve akımı kısar; devre kendini dengeler. Kapıdan akım akmadığı için R3 çok büyük seçilebilir ve katın giriş direnci megaohmlar düzeyindedir.',
    ],
    tryIt: ['R2’yi 1 kΩ yapın: V_GS daha negatif olur, akım azalır.'],
    parts: { BT1: battery9(), Q1: jfet(), R1: r(2200), R2: r(470), R3: r(1_000_000) },
    nets: { ARTI: ['BT1.pos', 'R1.1'], SAVAK: ['R1.2', 'Q1.d'], KAYNAK: ['Q1.s', 'R2.1'], KAPI: ['Q1.g', 'R3.1'], EKSI: ['BT1.neg', 'R2.2', 'R3.2'] },
    ground: 'BT1.neg',
    analysis: { type: 'dc' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'Q1.g', minus: 'Q1.s' } },
    checks: (() => {
      const id = solveCurrent((current) => 0.003 * (1 - (current * 470) / 2) ** 2 * (1 + 0.01 * (9 - current * (2200 + 470 + RI))) - current, 0.003);
      return [
        amp('Savak akımı', 'R1.1', id, 'I_D = I_DSS · (1 − I_D·R2 / |V_P|)² · (1 + λ·V_DS)', { tolerance: 0.01 }),
        volt('Kapı–kaynak gerilimi', 'Q1.g', -id * 470, 'V_GS = −I_D · R2', { minus: 'Q1.s', tolerance: 0.01 }),
        volt('Savak gerilimi', 'Q1.d', 9 - id * (2200 + RI), 'V_D = V_CC − I_D · R1', { tolerance: 0.01 }),
      ];
    })(),
  },
  {
    id: 'kararsiz-multivibrator',
    title: 'Transistörlü Kararsız Multivibratör',
    category: CATEGORY,
    level: 3,
    topics: ['multivibratör', 'kararsız', 'osilatör', 'kare dalga', 'flip-flop'],
    summary: 'Çapraz bağlı iki transistör sırayla iletir: devre kendiliğinden yaklaşık 1,9 Hz’lik kare dalga üretir.',
    explanation: [
      'Her transistörün kolektörü bir kondansatör üzerinden ötekinin beyzine bağlıdır. Transistörlerden biri iletime geçtiğinde kolektör gerilimi aniden düşer; kondansatör bu düşüşü öteki transistörün beyzine aktarır ve onu kesime sokar. Kondansatör beyz direnci üzerinden dolup beyz gerilimi yeniden 0,6 V’a ulaşınca roller değişir.',
      'Kesimde kalma süresi t ≈ 0,735 · R · C kadardır: beyz gerilimi −(V_CC − 0,7 V)’tan V_CC’ye doğru üstel olarak yükselir ve yaklaşık 0,55 V’ta transistör iletmeye başlar. Sık kullanılan 0,69 · R · C bağıntısı, V_BE’nin beslemeye göre ihmal edildiği durum içindir. İki kondansatör farklı olduğundan iki yarı periyot eşit değildir.',
      'Gerçek 2N3904’ün beyz–emiter eklemi yaklaşık 6 V ters gerilimde kırılır. Besleme burada 5 V seçildiği için beyz en çok −4,3 V’a iner ve bu sınır aşılmaz. Kondansatörler kutupsuz seçilmiştir: transistör iletimdeyken kondansatörün beyz tarafı kolektör tarafından yaklaşık 0,6 V daha yüksektir; kutuplu kondansatör bu sürede ters gerilim görürdü.',
    ],
    tryIt: ['C2’yi 1 µF yapın: dalga simetrikleşir.', 'Osiloskopta bir kolektörü ve karşı beyzi birlikte izleyin: beyz geriliminin negatife inip üstel olarak yükseldiğini görürsünüz.'],
    parts: { PS1: supply(5), R1: r(10_000), R2: r(470_000), R3: r(470_000), R4: r(10_000), C1: cFilm(1e-6), C2: cFilm(0.47e-6), Q1: npn(), Q2: npn() },
    nets: {
      VCC: ['PS1.pos', 'R1.1', 'R2.1', 'R3.1', 'R4.1'],
      K1: ['R1.2', 'Q1.c', 'C1.1'],
      B2: ['C1.2', 'R2.2', 'Q2.b'],
      K2: ['R4.2', 'Q2.c', 'C2.1'],
      B1: ['C2.2', 'R3.2', 'Q1.b'],
      GND: ['PS1.neg', 'Q1.e', 'Q2.e'],
    },
    ground: 'PS1.neg',
    rails: { plus: 'VCC', minus: 'GND' },
    analysis: { type: 'transient', stopTime: 3, timeStep: 0.0005, start: 'zero-state' },
    instruments: { oscilloscope: ['Q1.c', 'Q2.b'] },
    checks: (() => {
      // The base starts at V_BE(doyum) − (V_CC − V_CE(doyum)) and rises towards V_CC until the transistor conducts (≈ 0,55 V).
      const factor = Math.log((5 + 5 - 0.63 - 0.09) / (5 - 0.55));
      const offQ2 = factor * 470_000 * 1e-6;
      const offQ1 = factor * 470_000 * 0.47e-6;
      return [
        frequency('Salınım frekansı', 'Q1.c', 1 / (offQ1 + offQ2), 'T = ln((2·V_CC − 0,72 V) / (V_CC − 0,55 V)) · R · (C1 + C2) ≈ 0,735 · R · (C1 + C2)', { from: 0.5, tolerance: 0.03 }),
        duty('Q1 kolektörünün yüksek kalma oranı', 'Q1.c', (offQ1 - 10_000 * 1e-6 * Math.LN2) / (offQ1 + offQ2), '(t₁ − R1·C1·ln 2) / T; t₁ ≈ 0,735 · R3 · C2 (kolektör, C1 dolarken yavaş yükselir)', { from: 0.5, tolerance: 0.05 }),
        extreme('Q2 beyzinin en düşük gerilimi', 'min', 'Q2.b', -(5 - 0.63 - 0.09), '−(V_CC − V_BE − V_CE(doyum))', { from: 0.5, tolerance: 0.04 }),
      ];
    })(),
  },
  {
    id: 'rtl-degil-kapisi',
    title: 'Transistörlü DEĞİL Kapısı (RTL)',
    category: CATEGORY,
    level: 2,
    topics: ['lojik', 'değil kapısı', 'evirici', 'rtl', 'transistör lojiği'],
    summary: 'Giriş 1 iken transistör doyar ve çıkışı 0’a çeker; giriş 0 iken çıkış 5 V’tur.',
    explanation: [
      'Anahtar olarak çalışan tek transistör bir eviricidir. Giriş 5 V olduğunda beyz akımı transistörü doyurur ve çıkış yaklaşık 0,05 V’a iner (lojik 0). Giriş 0 V olduğunda transistör kesimdedir ve kolektör direnci çıkışı 5 V’a çeker (lojik 1).',
      'Direnç–transistör lojiği (RTL), ilk tümleşik lojik ailesidir. Doyum için β · I_B > I_C koşulu sağlanmalıdır: burada I_B ≈ 0,43 mA ve I_C ≈ 5 mA’dir; β = 150 ile koşul bol bol sağlanır.',
    ],
    tryIt: ['Anahtarı çevirip çıkışı multimetreyle ölçün.', 'R1’i 220 kΩ yapın: beyz akımı yetmez, çıkış 0’a inemez; lojik düzey belirsizleşir.'],
    parts: { PS1: supply(5), SW1: toggle('3'), R1: r(10_000), R2: r(1000), Q1: npn() },
    nets: { VCC: ['PS1.pos', 'SW1.p1', 'R2.1'], GIRIS: ['SW1.p2', 'R1.1'], BEYZ: ['R1.2', 'Q1.b'], CIKIS: ['R2.2', 'Q1.c'], GND: ['PS1.neg', 'SW1.p3', 'Q1.e'] },
    ground: 'PS1.neg',
    logicSupply: 5,
    analysis: { type: 'interactive' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'Q1.c', minus: 'Q1.e' } },
    checks: (() => {
      const low = when('giriş 0 iken', { SW1: { position: '3' } });
      const high = when('giriş 1 iken', { SW1: { position: '1' } });
      return [
        level('Çıkış', 'Q1.c', 1, 'A = 0 → Y = 1', low),
        volt('Çıkış gerilimi', 'Q1.c', 5, 'kesim: V_Y = V_CC', { ...low, tolerance: 0.001 }),
        level('Çıkış', 'Q1.c', 0, 'A = 1 → Y = 0', high),
        volt('Çıkış gerilimi', 'Q1.c', 0.06, 'doyum: V_CE ≈ 0,05–0,1 V', { ...high, tolerance: 0.05, absolute: true }),
        amp('Beyz akımı', 'Q1.b', (5 - 0.7) / 10_000, 'I_B = (5 V − V_BE) / R1', { ...high, tolerance: 0.02 }),
      ];
    })(),
  },
  {
    id: 'rtl-veya-degil-kapisi',
    title: 'Transistörlü VEYA DEĞİL Kapısı (RTL)',
    category: CATEGORY,
    level: 3,
    topics: ['lojik', 'veya değil', 'nor', 'rtl', 'transistör lojiği'],
    summary: 'Kolektörleri ortak iki transistör: girişlerden biri 1 olunca çıkış 0’a iner.',
    explanation: [
      'İki transistörün kolektörleri aynı dirence bağlıdır. Transistörlerden herhangi biri iletirse ortak çıkışı toprağa çeker; çıkışın 1 olması için ikisinin de kesimde, yani iki girişin de 0 olması gerekir. Bu, VEYA DEĞİL (NOR) işlevidir.',
      'NOR kapısı evrenseldir: yalnızca NOR kapıları kullanılarak öteki bütün lojik işlevler kurulabilir. Apollo yönlendirme bilgisayarının lojiği baştan sona bu tür üç girişli RTL NOR kapılarından oluşuyordu.',
    ],
    tryIt: ['Anahtarlarla dört giriş birleşimini deneyin.'],
    parts: { PS1: supply(5), SW1: toggle('3'), SW2: toggle('3'), R1: r(10_000), R2: r(10_000), R3: r(1000), Q1: npn(), Q2: npn() },
    nets: {
      VCC: ['PS1.pos', 'SW1.p1', 'SW2.p1', 'R3.1'],
      A: ['SW1.p2', 'R1.1'],
      B: ['SW2.p2', 'R2.1'],
      BEYZ1: ['R1.2', 'Q1.b'],
      BEYZ2: ['R2.2', 'Q2.b'],
      Y: ['R3.2', 'Q1.c', 'Q2.c'],
      GND: ['PS1.neg', 'SW1.p3', 'SW2.p3', 'Q1.e', 'Q2.e'],
    },
    ground: 'PS1.neg',
    rails: { plus: 'VCC', minus: 'GND' },
    logicSupply: 5,
    analysis: { type: 'interactive' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'Q1.c', minus: 'PS1.neg' } },
    checks: [
      level('Çıkış Y', 'Q1.c', 1, 'A = 0, B = 0 → Y = 1', when('A = 0, B = 0 iken', { SW1: { position: '3' }, SW2: { position: '3' } })),
      level('Çıkış Y', 'Q1.c', 0, 'A = 1, B = 0 → Y = 0', when('A = 1, B = 0 iken', { SW1: { position: '1' }, SW2: { position: '3' } })),
      level('Çıkış Y', 'Q1.c', 0, 'A = 0, B = 1 → Y = 0', when('A = 0, B = 1 iken', { SW1: { position: '3' }, SW2: { position: '1' } })),
      level('Çıkış Y', 'Q1.c', 0, 'A = 1, B = 1 → Y = 0', when('A = 1, B = 1 iken', { SW1: { position: '1' }, SW2: { position: '1' } })),
    ],
  },
  {
    id: 'rtl-ve-degil-kapisi',
    title: 'Transistörlü VE DEĞİL Kapısı',
    category: CATEGORY,
    level: 3,
    topics: ['lojik', 've değil', 'nand', 'transistör lojiği', 'seri transistörler'],
    summary: 'Seri bağlı iki transistör: çıkış yalnızca iki giriş de 1 iken 0’a iner.',
    explanation: [
      'İki transistör seri bağlıdır: akımın çıkıştan toprağa akabilmesi için ikisinin birden iletmesi gerekir. Girişlerden biri 0 ise yol kesilir ve kolektör direnci çıkışı 5 V’a çeker. Bu, VE DEĞİL (NAND) işlevidir.',
      'Lojik 0 çıkış gerilimi iki doyum geriliminin toplamıdır ve tek transistörlü eviricidekinden yüksektir. Üstteki transistörün emiteri toprakta olmadığı için beyz akımı da biraz farklıdır; seri transistör sayısı arttıkça bu sorunlar büyür.',
    ],
    tryIt: ['Anahtarlarla dört giriş birleşimini deneyin.'],
    parts: { PS1: supply(5), SW1: toggle('3'), SW2: toggle('3'), R1: r(10_000), R2: r(10_000), R3: r(1000), Q1: npn(), Q2: npn() },
    nets: {
      VCC: ['PS1.pos', 'SW1.p1', 'SW2.p1', 'R3.1'],
      A: ['SW1.p2', 'R1.1'],
      B: ['SW2.p2', 'R2.1'],
      BEYZ1: ['R1.2', 'Q1.b'],
      BEYZ2: ['R2.2', 'Q2.b'],
      Y: ['R3.2', 'Q1.c'],
      ARA: ['Q1.e', 'Q2.c'],
      GND: ['PS1.neg', 'SW1.p3', 'SW2.p3', 'Q2.e'],
    },
    ground: 'PS1.neg',
    rails: { plus: 'VCC', minus: 'GND' },
    logicSupply: 5,
    analysis: { type: 'interactive' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'Q1.c', minus: 'PS1.neg' } },
    checks: [
      level('Çıkış Y', 'Q1.c', 1, 'A = 0, B = 0 → Y = 1', when('A = 0, B = 0 iken', { SW1: { position: '3' }, SW2: { position: '3' } })),
      level('Çıkış Y', 'Q1.c', 1, 'A = 1, B = 0 → Y = 1', when('A = 1, B = 0 iken', { SW1: { position: '1' }, SW2: { position: '3' } })),
      level('Çıkış Y', 'Q1.c', 1, 'A = 0, B = 1 → Y = 1', when('A = 0, B = 1 iken', { SW1: { position: '3' }, SW2: { position: '1' } })),
      level('Çıkış Y', 'Q1.c', 0, 'A = 1, B = 1 → Y = 0', when('A = 1, B = 1 iken', { SW1: { position: '1' }, SW2: { position: '1' } })),
      volt('Lojik 0 çıkış gerilimi', 'Q1.c', 0.12, 'iki doyum gerilimi: V_Y ≈ 2 · V_CE(doyum)', { ...when('A = 1, B = 1 iken', { SW1: { position: '1' }, SW2: { position: '1' } }), tolerance: 0.08, absolute: true }),
    ],
  },
  {
    id: 'diferansiyel-cift',
    title: 'Diferansiyel Çift (Fark Yükselteci)',
    category: CATEGORY,
    level: 3,
    topics: ['diferansiyel çift', 'fark yükselteci', 'kuyruk akımı', 'simetrik besleme', 'işlemsel yükselteç'],
    summary: 'Emiterleri ortak iki transistör kuyruk akımını paylaşır: girişler eşitken yarı yarıya, aralarında 0,5 V varken tamamı tek kolda.',
    explanation: [
      'İki emiter ortak bir dirençle −9 V’a bağlıdır. Bu dirençten geçen kuyruk akımı I ≈ (9 V − V_BE) / 8,2 kΩ ≈ 1 mA’dir ve girişler ne olursa olsun yaklaşık sabit kalır. Transistörler yalnızca bu akımın aralarında nasıl paylaşılacağını belirler.',
      'İki beyz aynı gerilimdeyken akım eşit bölünür ve iki kolektör aynı gerilimdedir. Beyzlerden biri ötekinden yalnızca 60 mV yüksek olduğunda akımın %90’ı o kola kayar; fark 0,5 V olduğunda öteki transistör tümüyle kesimdedir. Devre girişlerin ortak düzeyine değil, farkına tepki verir.',
      'Diferansiyel çift, işlemsel yükselteçlerin ve karşılaştırıcıların giriş katıdır. Simetrik besleme için iki pil seri bağlanmış, orta nokta toprak alınmıştır.',
    ],
    tryIt: ['Anahtarı çevirin: Q1’in beyzi 0 V’tan 0,49 V’a çıkar ve kuyruk akımının tamamı Q1’e geçer.'],
    parts: { BT1: battery9(), BT2: battery9(), Q1: npn(), Q2: npn(), R1: r(4700), R2: r(4700), R3: r(8200), SW1: toggle('3'), R4: r(8200), R5: r(470) },
    nets: {
      ARTI: ['BT1.pos', 'R1.1', 'R2.1', 'R4.1'],
      K1: ['R1.2', 'Q1.c'],
      K2: ['R2.2', 'Q2.c'],
      KUYRUK: ['Q1.e', 'Q2.e', 'R3.1'],
      EKSI: ['BT2.neg', 'R3.2'],
      BOLUCU: ['R4.2', 'R5.1', 'SW1.p1'],
      B1: ['SW1.p2', 'Q1.b'],
      GND: ['BT1.neg', 'BT2.pos', 'R5.2', 'SW1.p3', 'Q2.b'],
    },
    ground: 'BT1.neg',
    rails: { plus: 'ARTI', minus: 'GND' },
    analysis: { type: 'interactive' },
    instruments: { multimeter: { mode: 'dc-voltage', plus: 'Q1.c', minus: 'Q2.c' } },
    checks: (() => {
      const balanced = when('iki giriş de 0 V iken', { SW1: { position: '3' } });
      const steered = when('Q1 girişi 0,49 V iken', { SW1: { position: '1' } });
      // Balanced: each transistor carries half of the tail current.
      const half = solveCurrent((current) => {
        const point = activeRegion(current, 9 - current * 4700);
        return (9 - point.vbe) / (8200 + RI) - 2 * point.ie;
      }, 0.001);
      // Steered: Q1 carries all of it; its base sits on the divider (loaded by the base current).
      const supplyVoltage = 9 - RI * 0.0021;
      const all = solveCurrent((current) => {
        const point = activeRegion(current, supplyVoltage - current * 4700 - 0.48);
        const base = (supplyVoltage * 470) / 8670 - point.ib * par(8200, 470);
        return (base - point.vbe + 9) / (8200 + RI) - point.ie;
      }, 0.0015);
      return [
        volt('Q1 kolektör gerilimi', 'Q1.c', 9 - RI * (2 * half + 0.001) - half * 4700, 'V_C = V_CC − (I_kuyruk / 2) · R1', { ...balanced, tolerance: 0.01 }),
        volt('Kolektörler arası fark', 'Q1.c', 0, 'girişler eşit: akım eşit bölünür', { ...balanced, minus: 'Q2.c', tolerance: 0.005, absolute: true }),
        amp('Kuyruk akımı', 'R3.1', (9 - activeRegion(half, 9 - half * 4700).vbe) / (8200 + RI), 'I = (9 V − V_BE) / R3', { ...balanced, tolerance: 0.01 }),
        volt('Q1 kolektör gerilimi', 'Q1.c', supplyVoltage - all * 4700, 'akımın tamamı Q1’de: V_C1 = V_CC − I_kuyruk · R1', { ...steered, tolerance: 0.02 }),
        volt('Q2 kolektör gerilimi', 'Q2.c', supplyVoltage, 'Q2 kesimde: V_C2 = V_CC', { ...steered, tolerance: 0.002 }),
      ];
    })(),
  },
  {
    id: 'push-pull-cikis-kati',
    title: 'Tamamlayıcı (Push-Pull) Çıkış Katı',
    category: CATEGORY,
    level: 3,
    topics: ['push-pull', 'b sınıfı', 'çıkış katı', 'geçiş bozulması', 'tamamlayıcı transistörler'],
    summary: 'NPN pozitif, PNP negatif yarı periyodu yüke aktarır; sıfır geçişlerinde ikisi de kesimde kalır.',
    explanation: [
      'Bir NPN ve bir PNP emiter izleyici sırt sırta bağlanmıştır. Giriş pozitifken NPN iletir ve yüke artı kaynaktan akım verir; giriş negatifken PNP iletir ve akımı eksi kaynağa çeker. Girişte işaret yokken iki transistör de akım çekmez; bu yüzden verim yüksektir (B sınıfı çalışma).',
      'Her transistör ancak giriş V_BE’yi (yaklaşık 0,6 V) aştığında iletir. Giriş −0,6 V ile +0,6 V arasındayken çıkış sıfırda kalır; dalganın sıfır geçişlerinde bir basamak oluşur. Buna geçiş bozulması denir. Çıkışın tepe değeri de girişten bir V_BE kadar küçüktür.',
      'Ses yükselteçlerinde bu bozulma, beyzler arasına iki diyot konup transistörler hafifçe iletimde tutularak (AB sınıfı) giderilir.',
    ],
    tryIt: ['Osiloskopta giriş ve çıkışı üst üste izleyin: sıfır geçişlerindeki düz bölgeyi görürsünüz.', 'Üretecin genliğini 0,5 V yapın: çıkışta neredeyse hiç işaret kalmaz.'],
    parts: { BT1: battery9(), BT2: battery9(), FG1: generator('sine', 1, '1000', 3), Q1: npn(), Q2: pnp(), R1: r(1000) },
    nets: {
      ARTI: ['BT1.pos', 'Q1.c'],
      EKSI: ['BT2.neg', 'Q2.c'],
      GIRIS: ['FG1.out', 'Q1.b', 'Q2.b'],
      CIKIS: ['Q1.e', 'Q2.e', 'R1.1'],
      GND: ['FG1.gnd', 'BT1.neg', 'BT2.pos', 'R1.2'],
    },
    ground: 'FG1.gnd',
    analysis: { type: 'transient', stopTime: 0.005, timeStep: 0.000002 },
    instruments: { oscilloscope: ['FG1.out', 'R1.1'] },
    checks: (() => {
      const crest = (device: typeof TRANSISTOR.npn | typeof TRANSISTOR.pnp): number => {
        const ic = solveCurrent((current) => {
          const point = activeRegion(current, 9 - 3, 150, device);
          return 3 - point.ib * RG - point.vbe - point.ie * 1000;
        }, 0.003);
        return activeRegion(ic, 9 - 3, 150, device).ie * 1000;
      };
      return [
        extreme('Çıkışın pozitif tepe değeri', 'max', 'R1.1', crest(TRANSISTOR.npn), 'V = V_p − V_BE(NPN) ≈ 3 V − 0,68 V', { tolerance: 0.01 }),
        extreme('Çıkışın negatif tepe değeri', 'min', 'R1.1', -crest(TRANSISTOR.pnp), 'V = −(V_p − V_EB(PNP)) ≈ −(3 V − 0,66 V)', { tolerance: 0.01 }),
        frequency('Çıkışın frekansı', 'R1.1', 1000, 'f = 1 kHz', { level: 1, tolerance: 0.005 }),
      ];
    })(),
  },
];
