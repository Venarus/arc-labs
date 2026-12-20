/**
 * Ardışıl sayısal mantık: flip-floplar, sayıcılar, kaydırmalı kaydedici ve saat
 * kaynağı. Beklenen değerler veri sayfası işlev tablolarından ve bağımsız
 * hesaplanan sayma/kaydırma dizilerinden gelir.
 */

import { describe, expect, it } from 'vitest';
import { ProjectBuilder } from '../../src/index.ts';
import type { LogicSymbol, ScheduledStateChange, SimulationResult } from '../../src/index.ts';
import { diagnosticCodes, edgesTo, levelAt, runDigital, transitions } from '../helpers/digital.ts';
import { recordAccuracy } from '../helpers/harness.ts';

const SUITE = 'digital-logic';
/** Nanosaniye → saniye (çekirdeğin ps tabanlı dönüşümüyle bit düzeyinde aynı). */
const ns = (value: number): number => Math.round(value * 1000) / 1e12;
const us = (value: number): number => ns(value * 1000);

/** [zaman (ns), bileşen, seviye] üçlülerinden olay listesi. */
function levels(...entries: [number, string, LogicSymbol][]): ScheduledStateChange[] {
  return entries.map(([time, componentId, level]) => ({ time: ns(time), componentId, state: { level } }));
}

function bitsOf(result: SimulationResult, nodes: string[], time: number): string {
  return nodes.map((node) => levelAt(result, node, time)).join('');
}

describe('74HC74 çift D flip-flop', () => {
  function circuit(parameters: Record<string, string | number> = {}) {
    return new ProjectBuilder('hc74')
      .add('D', 'logic-input', { level: 'H' })
      .add('CLK', 'logic-input', { level: 'L' })
      .add('PRE', 'logic-input', { level: 'H' })
      .add('CLR', 'logic-input', { level: 'H' })
      .add('HI', 'logic-input', { level: 'H' })
      .add('U1', '74hc74', parameters)
      .connect('d', ['D.out', 'U1.1D'])
      .connect('clk', ['CLK.out', 'U1.1CLK', 'U1.11'])
      .connect('pre', ['PRE.out', 'U1.1PRE'])
      .connect('clr', ['CLR.out', 'U1.1CLR'])
      .connect('hi', ['HI.out', 'U1.2PRE', 'U1.2CLR'])
      .connect('q', ['U1.1Q'])
      .connect('qn', ['U1.1Qn'])
      // İkinci flip-flop ikiye bölücü olarak bağlanır (2Q̄ → 2D).
      .connect('t', ['U1.2Qn', 'U1.2D'])
      .connect('q2', ['U1.2Q'])
      .build();
  }

  it('işlev tablosu: saatli yükleme, tutma, eşzamansız kur/sil ve PRE=CLR=L durumu', async () => {
    const result = await runDigital(circuit(), ns(900), {
      events: levels(
        [100, 'CLK', 'H'], // ↑, D=H → Q=H
        [150, 'CLK', 'L'],
        [200, 'D', 'L'], // saat alçakken D değişimi: Q korunur
        [250, 'CLK', 'H'], // ↑, D=L → Q=L
        [300, 'CLK', 'L'],
        [350, 'PRE', 'L'], // eşzamansız kur
        [400, 'CLK', 'H'], // PRE etkinken saat: etkisiz
        [450, 'CLK', 'L'],
        [500, 'CLR', 'L'], // PRE=CLR=L → Q=Q̄=H
        [550, 'PRE', 'H'], // yalnız CLR etkin → Q=L
        [600, 'CLR', 'H'],
        [650, 'D', 'H'],
        [700, 'CLK', 'H'], // ↑, D=H → Q=H
        [750, 'CLK', 'L'],
        [800, 'D', 'L'], // saat alçak: Q0 korunur
      ),
    });
    expect(result.status).toBe('completed');
    // [zaman (ns), beklenen Q, beklenen Q̄, açıklama]
    const table: [number, LogicSymbol, LogicSymbol, string][] = [
      [50, 'L', 'H', 'başlangıç durumu (initialState=low)'],
      [140, 'H', 'L', 'PRE=H CLR=H CLK↑ D=H'],
      [190, 'H', 'L', 'CLK↓: Q0'],
      [240, 'H', 'L', 'CLK=L, D değişti: Q0'],
      [290, 'L', 'H', 'PRE=H CLR=H CLK↑ D=L'],
      [390, 'H', 'L', 'PRE=L CLR=H'],
      [440, 'H', 'L', 'PRE=L iken CLK↑ D=L: eşzamansız giriş öncelikli'],
      [540, 'H', 'H', 'PRE=L CLR=L'],
      [590, 'L', 'H', 'PRE=H CLR=L'],
      [640, 'L', 'H', 'CLR bırakıldı: Q0'],
      [740, 'H', 'L', 'CLK↑ D=H'],
      [850, 'H', 'L', 'CLK=L, D değişti: Q0'],
    ];
    let matching = 0;
    for (const [time, q, qn, label] of table) {
      const measured = [levelAt(result, 'q', ns(time)), levelAt(result, 'qn', ns(time))];
      if (measured[0] === q && measured[1] === qn) matching++;
      else expect.soft(measured, `${label} @ ${time} ns`).toEqual([q, qn]);
    }
    recordAccuracy(SUITE, '74HC74 işlev tablosu: eşleşen satır', table.length, matching, {
      absolute: 0,
      unit: 'satır',
      source: 'SN74HC74 veri sayfası işlev tablosu',
    });
    // Saat → çıkış gecikmesi (varsayılan 20 ns)
    recordAccuracy(SUITE, '74HC74 saat→Q gecikmesi', 20e-9, (edgesTo(result, 'q', 'H')[0] as number) - ns(100), {
      absolute: 1e-15,
      unit: 's',
      source: 'Yapılandırılan yayılma gecikmesi (20 ns)',
    });
  });

  it('ikinci flip-flop ikiye bölücü olarak çalışır (Q̄ → D)', async () => {
    const result = await runDigital(circuit(), ns(900), {
      events: levels([100, 'CLK', 'H'], [150, 'CLK', 'L'], [250, 'CLK', 'H'], [300, 'CLK', 'L'], [400, 'CLK', 'H'], [450, 'CLK', 'L'], [700, 'CLK', 'H']),
    });
    expect(transitions(result, 'q2')).toEqual([
      { time: 0, level: 'L' },
      { time: ns(120), level: 'H' },
      { time: ns(270), level: 'L' },
      { time: ns(420), level: 'H' },
      { time: ns(720), level: 'L' },
    ]);
  });

  it('PRE ve CLR birlikte bırakılırsa durum belirsizdir (X)', async () => {
    const result = await runDigital(circuit(), ns(400), {
      events: levels([100, 'PRE', 'L'], [100, 'CLR', 'L'], [200, 'PRE', 'H'], [200, 'CLR', 'H']),
    });
    expect([levelAt(result, 'q', ns(150)), levelAt(result, 'qn', ns(150))]).toEqual(['H', 'H']);
    expect([levelAt(result, 'q', ns(300)), levelAt(result, 'qn', ns(300))]).toEqual(['X', 'X']);
  });

  it('başlangıç durumu "unknown": Q, bilinen veri saatlenene kadar X kalır', async () => {
    const result = await runDigital(circuit({ initialState: 'unknown' }), ns(300), { events: levels([100, 'CLK', 'H']) });
    expect(levelAt(result, 'q', ns(50))).toBe('X');
    expect(levelAt(result, 'qn', ns(50))).toBe('X');
    expect(levelAt(result, 'q', ns(150))).toBe('H');
    expect(levelAt(result, 'qn', ns(150))).toBe('L');
    // İkinci flip-flop Q̄→D geri beslemelidir: X durumundan kendiliğinden çıkamaz.
    expect(levelAt(result, 'q2', ns(250))).toBe('X');
  });

  it('saat yüksek seviyede başlasa bile t = 0 sahte kenar sayılmaz', async () => {
    const project = circuit();
    const clock = project.components.find((component) => component.id === 'CLK');
    (clock?.parameters as Record<string, string>).level = 'H';
    const result = await runDigital(project, ns(300), { events: levels([100, 'CLK', 'L'], [200, 'CLK', 'H']) });
    expect(levelAt(result, 'q', ns(150))).toBe('L');
    expect(levelAt(result, 'q', ns(250))).toBe('H');
  });
});

describe('genel D ve JK flip-flop', () => {
  it('D flip-flop ikiye bölücü: çıkış frekansı saat frekansının yarısıdır', async () => {
    const project = new ProjectBuilder('divider')
      .add('CLK', 'clock-source', { frequency: 1e6 })
      .add('FF', 'd-flip-flop')
      .connect('clk', ['CLK.out', 'FF.clk'])
      .connect('d', ['FF.qn', 'FF.d'])
      .connect('q', ['FF.q'])
      .build();
    const result = await runDigital(project, us(20));
    expect(result.status).toBe('completed');
    const rising = edgesTo(result, 'q', 'H');
    expect(rising.length).toBeGreaterThanOrEqual(9);
    recordAccuracy(SUITE, 'D flip-flop ikiye bölücü çıkış periyodu', 2e-6, (rising[5] as number) - (rising[4] as number), {
      absolute: 1e-15,
      unit: 's',
      source: '2 / f_saat (f_saat = 1 MHz)',
    });
    expect(diagnosticCodes(result)).not.toContain('DIG_FLOATING_INPUT');
  });

  it('kurulum ve tutma süresi ihlalleri uyarı olarak bildirilir', async () => {
    const project = new ProjectBuilder('timing')
      .add('D', 'logic-input', { level: 'L' })
      .add('CLK', 'logic-input', { level: 'L' })
      .add('FF', 'd-flip-flop', { setupTime: 5e-9, holdTime: 3e-9 })
      .connect('d', ['D.out', 'FF.d'])
      .connect('clk', ['CLK.out', 'FF.clk'])
      .connect('q', ['FF.q'])
      .build();
    const clean = await runDigital(project, ns(400), { events: levels([50, 'D', 'H'], [100, 'CLK', 'H'], [150, 'CLK', 'L'], [160, 'D', 'L']) });
    expect(diagnosticCodes(clean)).not.toContain('DIG_TIMING_VIOLATION');

    const setup = await runDigital(project, ns(400), { events: levels([98, 'D', 'H'], [100, 'CLK', 'H']) });
    const setupWarnings = setup.diagnostics.filter((entry) => entry.code === 'DIG_TIMING_VIOLATION');
    expect(setupWarnings).toHaveLength(1);
    expect(setupWarnings[0]?.message).toContain('kurulum');
    expect(setupWarnings[0]?.componentIds).toEqual(['FF']);
    expect(setupWarnings[0]?.severity).toBe('warning');

    const hold = await runDigital(project, ns(400), { events: levels([50, 'D', 'H'], [100, 'CLK', 'H'], [101, 'D', 'L']) });
    const holdWarnings = hold.diagnostics.filter((entry) => entry.code === 'DIG_TIMING_VIOLATION');
    expect(holdWarnings).toHaveLength(1);
    expect(holdWarnings[0]?.message).toContain('tutma');
  });

  it('JK flip-flop işlev tablosu: tut, kur, sil, değiştir', async () => {
    const project = new ProjectBuilder('jk')
      .add('J', 'logic-input', { level: 'L' })
      .add('K', 'logic-input', { level: 'L' })
      .add('CLK', 'logic-input', { level: 'L' })
      .add('FF', 'jk-flip-flop')
      .connect('j', ['J.out', 'FF.j'])
      .connect('k', ['K.out', 'FF.k'])
      .connect('clk', ['CLK.out', 'FF.clk'])
      .connect('q', ['FF.q'])
      .connect('qn', ['FF.qn'])
      .build();
    // Her 100 ns'de: 20 ns'de J/K ayarlanır, 50 ns'de saat yükselir, 80 ns'de düşer.
    const steps: [LogicSymbol, LogicSymbol, LogicSymbol][] = [
      ['L', 'L', 'L'], // tut (başlangıç L)
      ['H', 'L', 'H'], // kur
      ['L', 'L', 'H'], // tut
      ['L', 'H', 'L'], // sil
      ['H', 'H', 'H'], // değiştir
      ['H', 'H', 'L'], // değiştir
      ['L', 'L', 'L'], // tut
      ['X', 'L', 'X'], // belirsiz J → X
      ['H', 'L', 'H'], // kur: X durumundan çıkış
    ];
    const events: ScheduledStateChange[] = [];
    steps.forEach(([j, k], index) => {
      events.push(...levels([index * 100 + 20, 'J', j], [index * 100 + 20, 'K', k], [index * 100 + 50, 'CLK', 'H'], [index * 100 + 80, 'CLK', 'L']));
    });
    const result = await runDigital(project, ns(steps.length * 100), { events });
    let matching = 0;
    steps.forEach(([j, k, expected], index) => {
      const q = levelAt(result, 'q', ns(index * 100 + 95));
      const qn = levelAt(result, 'qn', ns(index * 100 + 95));
      const expectedBar: LogicSymbol = expected === 'H' ? 'L' : expected === 'L' ? 'H' : 'X';
      if (q === expected && qn === expectedBar) matching++;
      else expect.soft([q, qn], `adım ${index}: J=${j} K=${k}`).toEqual([expected, expectedBar]);
    });
    recordAccuracy(SUITE, 'JK flip-flop işlev tablosu: eşleşen adım', steps.length, matching, {
      absolute: 0,
      unit: 'adım',
      source: 'JK flip-flop karakteristik denklemi Q⁺ = J·Q̄ + K̄·Q',
    });
  });
});

describe('sayıcılar', () => {
  it('4 bit ikili sayıcı: 0..15 sayar, taşar; izin ve eşzamansız sıfırlama', async () => {
    const project = new ProjectBuilder('counter')
      .add('CLK', 'clock-source', { frequency: 1e6 })
      .add('RST', 'logic-input', { level: 'L' })
      .add('EN', 'logic-input', { level: 'H' })
      .add('U1', 'binary-counter-4bit')
      .connect('clk', ['CLK.out', 'U1.clk'])
      .connect('rst', ['RST.out', 'U1.rst'])
      .connect('en', ['EN.out', 'U1.en'])
      .connect('q0', ['U1.q0'])
      .connect('q1', ['U1.q1'])
      .connect('q2', ['U1.q2'])
      .connect('q3', ['U1.q3'])
      .build();
    // Yükselen kenarlar 0,5 µs, 1,5 µs, ... anlarındadır.
    const result = await runDigital(project, us(30), {
      events: [
        { time: us(20.2), componentId: 'EN', state: { level: 'L' } }, // 20 kenar sayıldı → 4
        { time: us(23.2), componentId: 'EN', state: { level: 'H' } }, // 3 kenar atlandı
        { time: us(26.2), componentId: 'RST', state: { level: 'H' } }, // 26. kenardan sonra sıfırla
        { time: us(27.2), componentId: 'RST', state: { level: 'L' } },
      ],
    });
    expect(result.status).toBe('completed');
    const value = (time: number): number => {
      const text = bitsOf(result, ['q3', 'q2', 'q1', 'q0'], time);
      return /^[LH]{4}$/.test(text) ? Number.parseInt(text.replaceAll('L', '0').replaceAll('H', '1'), 2) : Number.NaN;
    };
    let matching = 0;
    let total = 0;
    for (let k = 0; k <= 20; k++) {
      total++;
      if (value(us(k)) === k % 16) matching++;
      else expect.soft(value(us(k)), `t = ${k} µs`).toBe(k % 16);
    }
    // İzin kapalıyken 21., 22., 23. kenarlar sayılmaz; 24.–26. kenarlar sayılır: 4 → 7.
    const extra: [number, number][] = [
      [us(23), 4],
      [us(24), 5],
      [us(26), 7],
      [us(26.5), 0], // eşzamansız sıfırlama (kenarı beklemez)
      [us(27), 0], // sıfırlama etkinken kenar sayılmaz
      [us(28), 1],
      [us(29), 2],
      [us(29.9), 3],
    ];
    for (const [time, expected] of extra) {
      total++;
      if (value(time) === expected) matching++;
      else expect.soft(value(time), `t = ${time * 1e6} µs`).toBe(expected);
    }
    recordAccuracy(SUITE, '4 bit sayıcı: eşleşen örnek', total, matching, {
      absolute: 0,
      unit: 'örnek',
      source: 'n mod 16 sayma dizisi; izin ve sıfırlama tanımı',
    });
    expect(result.components.U1?.state.count).toBe(3);
  });

  function decade(clockDefinition: 'clock-source' | 'logic-input') {
    const builder = new ProjectBuilder('cd4017')
      .add('RST', 'logic-input', { level: 'L' })
      .add('INH', 'logic-input', { level: 'L' })
      .add('U1', 'cd4017');
    if (clockDefinition === 'clock-source') builder.add('CLK', 'clock-source', { frequency: 100e3 });
    else builder.add('CLK', 'logic-input', { level: 'L' });
    builder
      .connect('clk', ['CLK.out', 'U1.CLK'])
      .connect('rst', ['RST.out', 'U1.RST'])
      .connect('inh', ['INH.out', 'U1.INH'])
      .connect('co', ['U1.CO']);
    for (let i = 0; i < 10; i++) builder.connect(`q${i}`, [`U1.Q${i}`]);
    return builder.build();
  }
  const outputs = Array.from({ length: 10 }, (_, index) => `q${index}`);
  const oneHot = (count: number): string => outputs.map((_, index) => (index === count ? 'H' : 'L')).join('');

  it('CD4017: Q0..Q9 sırayla etkinleşir; elde çıkışı 0–4 arasında yüksektir', async () => {
    // 100 kHz: yükselen kenarlar 5 µs, 15 µs, ... ; gecikme 250 ns.
    const result = await runDigital(decade('clock-source'), us(250));
    expect(result.status).toBe('completed');
    let matching = 0;
    let total = 0;
    for (let k = 0; k <= 24; k++) {
      const time = us(k * 10 + 1);
      const count = k % 10;
      total += 2;
      if (bitsOf(result, outputs, time) === oneHot(count)) matching++;
      else expect.soft(bitsOf(result, outputs, time), `sayı ${k}`).toBe(oneHot(count));
      const carry = count < 5 ? 'H' : 'L';
      if (levelAt(result, 'co', time) === carry) matching++;
      else expect.soft(levelAt(result, 'co', time), `elde @ sayı ${k}`).toBe(carry);
    }
    recordAccuracy(SUITE, 'CD4017 sayma dizisi ve elde çıkışı: eşleşen örnek', total, matching, {
      absolute: 0,
      unit: 'örnek',
      source: 'CD4017B veri sayfası zamanlama diyagramı (Q_n tek-etkin, CO = sayı < 5)',
    });
    recordAccuracy(SUITE, 'CD4017 saat→çıkış gecikmesi', 250e-9, (edgesTo(result, 'q1', 'H')[0] as number) - us(5), {
      absolute: 1e-15,
      unit: 's',
      source: 'Yapılandırılan yayılma gecikmesi (250 ns)',
    });
  });

  it('CD4017: saat engelleme, INH düşen kenarıyla sayma ve sıfırlama', async () => {
    const result = await runDigital(decade('logic-input'), us(100), {
      events: [
        { time: us(5), componentId: 'CLK', state: { level: 'H' } }, // 1
        { time: us(10), componentId: 'CLK', state: { level: 'L' } },
        { time: us(12), componentId: 'INH', state: { level: 'H' } },
        { time: us(15), componentId: 'CLK', state: { level: 'H' } }, // engellendi
        { time: us(20), componentId: 'CLK', state: { level: 'L' } },
        { time: us(25), componentId: 'CLK', state: { level: 'H' } }, // engellendi (CLK yüksek kalır)
        { time: us(30), componentId: 'INH', state: { level: 'L' } }, // CLK=H iken INH↓ → 2
        { time: us(40), componentId: 'CLK', state: { level: 'L' } },
        { time: us(45), componentId: 'CLK', state: { level: 'H' } }, // 3
        { time: us(50), componentId: 'CLK', state: { level: 'L' } },
        { time: us(60), componentId: 'RST', state: { level: 'H' } }, // 0
        { time: us(65), componentId: 'CLK', state: { level: 'H' } }, // sıfırlama etkin: sayılmaz
        { time: us(70), componentId: 'CLK', state: { level: 'L' } },
        { time: us(75), componentId: 'RST', state: { level: 'L' } },
        { time: us(80), componentId: 'CLK', state: { level: 'H' } }, // 1
      ],
    });
    const expectations: [number, number][] = [
      [2, 0],
      [8, 1],
      [18, 1],
      [28, 1],
      [35, 2],
      [48, 3],
      [63, 0],
      [72, 0],
      [90, 1],
    ];
    for (const [time, count] of expectations) {
      expect(bitsOf(result, outputs, us(time)), `t = ${time} µs`).toBe(oneHot(count));
    }
  });
});

describe('74HC595 kaydırmalı kaydedici', () => {
  const names = ['qa', 'qb', 'qc', 'qd', 'qe', 'qf', 'qg', 'qh'];
  function circuit() {
    const builder = new ProjectBuilder('hc595')
      .add('SER', 'logic-input', { level: 'L' })
      .add('SRCLK', 'logic-input', { level: 'L' })
      .add('RCLK', 'logic-input', { level: 'L' })
      .add('SRCLR', 'logic-input', { level: 'H' })
      .add('OE', 'logic-input', { level: 'L' })
      .add('U1', '74hc595')
      .connect('ser', ['SER.out', 'U1.SER'])
      .connect('srclk', ['SRCLK.out', 'U1.SRCLK'])
      .connect('rclk', ['RCLK.out', 'U1.RCLK'])
      .connect('srclr', ['SRCLR.out', 'U1.SRCLR'])
      .connect('oe', ['OE.out', 'U1.OE'])
      .connect('qhs', ['U1.9']);
    ['QA', 'QB', 'QC', 'QD', 'QE', 'QF', 'QG', 'QH'].forEach((pin, index) => builder.connect(names[index] as string, [`U1.${pin}`]));
    return builder.build();
  }

  /** Baytı MSB önce kaydıran olaylar; her bit 100 ns sürer. */
  function shiftByte(value: number, startNs: number): ScheduledStateChange[] {
    const events: ScheduledStateChange[] = [];
    for (let bit = 0; bit < 8; bit++) {
      const base = startNs + bit * 100;
      const level: LogicSymbol = ((value >> (7 - bit)) & 1) === 1 ? 'H' : 'L';
      events.push(...levels([base + 20, 'SER', level], [base + 50, 'SRCLK', 'H'], [base + 80, 'SRCLK', 'L']));
    }
    return events;
  }

  /** QH..QA seviyelerinden bayt (QA = bit 0). */
  function byteAt(result: SimulationResult, time: number): number | string {
    const text = names
      .slice()
      .reverse()
      .map((node) => levelAt(result, node, time))
      .join('');
    return /^[LH]{8}$/.test(text) ? Number.parseInt(text.replaceAll('L', '0').replaceAll('H', '1'), 2) : text;
  }

  it('seri yükleme, tutucu, çıkış etkinleştirme, sıfırlama ve seri çıkış', async () => {
    const result = await runDigital(circuit(), ns(2600), {
      events: [
        ...shiftByte(0xa5, 0),
        ...levels(
          [850, 'RCLK', 'H'],
          [900, 'RCLK', 'L'],
          [1000, 'OE', 'H'],
          [1100, 'OE', 'L'],
          [1200, 'SRCLR', 'L'],
          [1250, 'SRCLR', 'H'],
          [1300, 'RCLK', 'H'],
          [1350, 'RCLK', 'L'],
        ),
        ...shiftByte(0x3c, 1400),
        ...levels([2250, 'RCLK', 'H']),
      ],
    });
    expect(result.status).toBe('completed');
    const checks: [string, number | string, number | string][] = [
      ['tutucu saatinden önce çıkışlar değişmez', byteAt(result, ns(840)), 0x00],
      ['RCLK↑ sonrası çıkışlar 0xA5', byteAt(result, ns(890)), 0xa5],
      ['OE yüksek: çıkışlar yüksek empedans', byteAt(result, ns(1050)), 'ZZZZZZZZ'],
      ['OE alçak: tutucu içeriği geri gelir', byteAt(result, ns(1150)), 0xa5],
      ['SRCLR yalnız kaydırma içeriğini siler: çıkışlar korunur', byteAt(result, ns(1280)), 0xa5],
      ['RCLK↑: silinmiş içerik çıkışa aktarılır', byteAt(result, ns(1340)), 0x00],
      ['ikinci bayt (0x3C) yüklendi', byteAt(result, ns(2300)), 0x3c],
      ["QH′ ilk kaydırmadan sonra hâlâ 0 (bit 7'ye ulaşmadı)", levelAt(result, 'qhs', ns(90)), 'L'],
      ["QH′ sekizinci kaydırmadan sonra baytın MSB'si (1)", levelAt(result, 'qhs', ns(790)), 'H'],
      ['QH′ çıkış etkinleştirmeden etkilenmez', levelAt(result, 'qhs', ns(1050)), 'H'],
      ['QH′ SRCLR ile sıfırlanır', levelAt(result, 'qhs', ns(1240)), 'L'],
    ];
    let matching = 0;
    for (const [label, measured, expected] of checks) {
      if (measured === expected) matching++;
      else expect.soft(measured, label).toBe(expected);
    }
    recordAccuracy(SUITE, '74HC595 işlev denetimleri: eşleşen', checks.length, matching, {
      absolute: 0,
      unit: 'denetim',
      source: 'SN74HC595 veri sayfası işlev tablosu ve zamanlama diyagramı',
    });
    expect(result.components.U1?.state.latch).toBe('00111100');
  });

  it('tüm 256 bayt değeri doğru yüklenir', async () => {
    // Her bayt 900 ns: 8 kaydırma + tutucu saati.
    const events: ScheduledStateChange[] = [];
    const samples: number[] = [];
    for (let value = 0; value < 256; value += 17) samples.push(value);
    samples.push(0x01, 0x80, 0x7f, 0xfe);
    samples.forEach((value, index) => {
      const base = index * 1000;
      events.push(...shiftByte(value, base), ...levels([base + 850, 'RCLK', 'H'], [base + 900, 'RCLK', 'L']));
    });
    const result = await runDigital(circuit(), ns(samples.length * 1000), { events });
    let matching = 0;
    samples.forEach((value, index) => {
      const measured = byteAt(result, ns(index * 1000 + 950));
      if (measured === value) matching++;
      else expect.soft(measured, `bayt 0x${value.toString(16)}`).toBe(value);
    });
    recordAccuracy(SUITE, '74HC595 seri→paralel bayt yükleme: eşleşen bayt', samples.length, matching, {
      absolute: 0,
      unit: 'bayt',
      source: 'MSB önce kaydırılan bayt değeri (QA = bit 0)',
    });
  });

  it('iki saat aynı hatta: çıkış yazmacı kaydırmalı yazmacın bir saat gerisindedir', async () => {
    // SRCLK ve RCLK aynı anda yükselir (ortak saat hattı); SER sürekli yüksek.
    const events: ScheduledStateChange[] = [...levels([10, 'SER', 'H'])];
    for (let pulse = 0; pulse < 4; pulse++) {
      const base = 100 + pulse * 100;
      events.push(...levels([base, 'SRCLK', 'H'], [base, 'RCLK', 'H'], [base + 50, 'SRCLK', 'L'], [base + 50, 'RCLK', 'L']));
    }
    const result = await runDigital(circuit(), ns(600), { events });
    expect(result.status).toBe('completed');
    // n. darbeden sonra kaydırma içeriği n bit, çıkışlar n − 1 bit taşır.
    const checks: [string, number | string, number | string][] = [
      ['1. darbeden sonra çıkışlar hâlâ 0', byteAt(result, ns(140)), 0b0000],
      ['2. darbeden sonra QA', byteAt(result, ns(240)), 0b0001],
      ['3. darbeden sonra QA, QB', byteAt(result, ns(340)), 0b0011],
      ['4. darbeden sonra QA, QB, QC', byteAt(result, ns(440)), 0b0111],
    ];
    let matching = 0;
    for (const [label, measured, expected] of checks) {
      if (measured === expected) matching++;
      else expect.soft(measured, label).toBe(expected);
    }
    recordAccuracy(SUITE, '74HC595 ortak saat hattı (tutucu bir saat geride): eşleşen', checks.length, matching, {
      absolute: 0,
      unit: 'denetim',
      source: 'SN74HC595 veri sayfası: "the shift register always is one clock pulse ahead of the storage register"',
    });
    expect(result.components.U1?.state.shift).toBe('00001111');
  });
});

describe('saat kaynağı', () => {
  function clock(parameters: Record<string, number | boolean>) {
    return new ProjectBuilder('clock')
      .add('CLK', 'clock-source', parameters)
      .add('P', 'logic-probe')
      .connect('clk', ['CLK.out', 'P.in'])
      .build();
  }

  it('periyot, görev oranı ve başlangıç gecikmesi', async () => {
    const result = await runDigital(clock({ frequency: 1000, dutyCycle: 0.25, delay: 100e-6 }), 10e-3);
    const rising = edgesTo(result, 'clk', 'H');
    const falling = edgesTo(result, 'clk', 'L');
    expect(levelAt(result, 'clk', 0)).toBe('L');
    recordAccuracy(SUITE, 'Saat kaynağı ilk yükselen kenar', 850e-6, rising[0] as number, {
      absolute: 1e-15,
      unit: 's',
      source: 'gecikme + (1 − D)·T = 100 µs + 750 µs',
    });
    recordAccuracy(SUITE, 'Saat kaynağı periyodu', 1e-3, (rising[5] as number) - (rising[4] as number), {
      absolute: 1e-15,
      unit: 's',
      source: 'T = 1 / f (f = 1 kHz)',
    });
    recordAccuracy(SUITE, 'Saat kaynağı görev oranı', 0.25, ((falling[4] as number) - (rising[4] as number)) / 1e-3, {
      absolute: 1e-12,
      unit: '',
      source: 'Yapılandırılan görev oranı',
    });
    expect(rising.length).toBe(10);
  });

  it('yüksek seviyede başlama', async () => {
    const result = await runDigital(clock({ frequency: 1e6, startHigh: true }), us(3));
    expect(transitions(result, 'clk')).toEqual([
      { time: 0, level: 'H' },
      { time: us(0.5), level: 'L' },
      { time: us(1), level: 'H' },
      { time: us(1.5), level: 'L' },
      { time: us(2), level: 'H' },
      { time: us(2.5), level: 'L' },
      { time: us(3), level: 'H' },
    ]);
  });

  it('geçersiz görev oranı parametre hatası olarak bildirilir', async () => {
    const result = await runDigital(clock({ frequency: 1000, dutyCycle: 1 }), 1e-3);
    expect(result.status).toBe('failed');
    expect(diagnosticCodes(result)).toContain('PARAM_INVALID');
  });
});
