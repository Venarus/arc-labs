/**
 * Sayısal mantık: dört değerli doğruluk tabloları, yayılma gecikmesi, eylemsiz
 * gecikme, sürücü çakışması, zayıf/güçlü sürücüler, kararsız döngü ve olay
 * sınırı, belirlenimcilik.
 *
 * Referans: X/Z girişlerinin TÜM olası 0/1 tamamlamaları üzerinden hesaplanan
 * Boole işlevi (tamamlamalar aynı sonucu veriyorsa o değer, aksi halde X). Bu,
 * motorun "denetleyici değer" kurallarından bağımsız bir tanımdır.
 */

import { describe, expect, it } from 'vitest';
import { LogicGate, LogicInput, evaluateGate } from '../../src/digital/devices.ts';
import type { GateFunction } from '../../src/digital/devices.ts';
import { DigitalKernel } from '../../src/digital/kernel.ts';
import { LOGIC_HIGH, LOGIC_HIGH_Z, LOGIC_LOW, LOGIC_UNKNOWN, ProjectBuilder } from '../../src/index.ts';
import type { LogicSymbol, ScheduledStateChange } from '../../src/index.ts';
import type { LogicValue } from '../../src/shared/constants.ts';
import { diagnosticCodes, edgesTo, levelAt, runDigital, transitions } from '../helpers/digital.ts';
import { recordAccuracy } from '../helpers/harness.ts';

const SUITE = 'digital-logic';
const SYMBOLS: LogicSymbol[] = ['L', 'H', 'X', 'Z'];
const VALUE_OF: Record<LogicSymbol, LogicValue> = { L: LOGIC_LOW, H: LOGIC_HIGH, X: LOGIC_UNKNOWN, Z: LOGIC_HIGH_Z };
const SYMBOL_OF = (value: LogicValue): LogicSymbol => (value === LOGIC_LOW ? 'L' : value === LOGIC_HIGH ? 'H' : value === LOGIC_HIGH_Z ? 'Z' : 'X');
/** Nanosaniye → saniye; çekirdeğin ps tabanlı zaman dönüşümüyle bit düzeyinde aynı sonucu verir. */
const ns = (value: number): number => Math.round(value * 1000) / 1e12;

function booleanGate(kind: GateFunction, bits: boolean[]): boolean {
  const ones = bits.filter(Boolean).length;
  switch (kind) {
    case 'and':
      return ones === bits.length;
    case 'nand':
      return ones !== bits.length;
    case 'or':
      return ones > 0;
    case 'nor':
      return ones === 0;
    case 'xor':
      return ones % 2 === 1;
    case 'xnor':
      return ones % 2 === 0;
    case 'not':
      return !bits[0];
    case 'buffer':
      return bits[0] === true;
  }
}

/** Bağımsız referans: bilinmeyen girişlerin tüm tamamlamaları. */
function referenceGate(kind: GateFunction, inputs: LogicSymbol[]): LogicSymbol {
  const unknown: number[] = [];
  inputs.forEach((value, index) => {
    if (value === 'X' || value === 'Z') unknown.push(index);
  });
  let sawTrue = false;
  let sawFalse = false;
  for (let mask = 0; mask < 1 << unknown.length; mask++) {
    const bits = inputs.map((value) => value === 'H');
    unknown.forEach((position, k) => {
      bits[position] = ((mask >> k) & 1) === 1;
    });
    if (booleanGate(kind, bits)) sawTrue = true;
    else sawFalse = true;
  }
  return sawTrue && sawFalse ? 'X' : sawTrue ? 'H' : 'L';
}

function combinations(count: number): LogicSymbol[][] {
  let rows: LogicSymbol[][] = [[]];
  for (let i = 0; i < count; i++) rows = rows.flatMap((row) => SYMBOLS.map((symbol) => [...row, symbol]));
  return rows;
}

describe('dört değerli kapı işlevi (evaluateGate)', () => {
  const multi: GateFunction[] = ['and', 'or', 'nand', 'nor', 'xor', 'xnor'];
  for (const kind of multi) {
    for (const inputs of [2, 3, 4]) {
      it(`${kind.toUpperCase()} — ${inputs} giriş, ${4 ** inputs} satır (L/H/X/Z)`, () => {
        const rows = combinations(inputs);
        let matching = 0;
        for (const row of rows) {
          const measured = SYMBOL_OF(evaluateGate(kind, row.map((symbol) => VALUE_OF[symbol])));
          const expected = referenceGate(kind, row);
          if (measured === expected) matching++;
          else expect.soft(measured, `${kind}(${row.join(',')})`).toBe(expected);
        }
        recordAccuracy(SUITE, `${kind.toUpperCase()}-${inputs} doğruluk tablosu: eşleşen satır`, rows.length, matching, {
          absolute: 0,
          unit: 'satır',
          source: 'X/Z girişlerinin tüm 0/1 tamamlamaları üzerinden Boole işlevi',
        });
      });
    }
  }

  it.each(['not', 'buffer'] as GateFunction[])('%s — 4 satır (L/H/X/Z)', (kind) => {
    let matching = 0;
    for (const symbol of SYMBOLS) {
      const measured = SYMBOL_OF(evaluateGate(kind, [VALUE_OF[symbol]]));
      expect(measured).toBe(referenceGate(kind, [symbol]));
      matching++;
    }
    recordAccuracy(SUITE, `${kind.toUpperCase()} doğruluk tablosu: eşleşen satır`, 4, matching, {
      absolute: 0,
      unit: 'satır',
      source: 'X/Z girişlerinin tüm 0/1 tamamlamaları üzerinden Boole işlevi',
    });
  });
});

/** İki mantık girişini 16 birleşimden geçiren olay listesi (her 100 ns'de bir). */
function sweepEvents(rows: LogicSymbol[][], inputs: string[]): ScheduledStateChange[] {
  const events: ScheduledStateChange[] = [];
  rows.forEach((row, index) => {
    if (index === 0) return; // ilk satır başlangıç parametreleridir
    row.forEach((symbol, k) => {
      events.push({ time: ns(index * 100), componentId: inputs[k] as string, state: { level: symbol } });
    });
  });
  return events;
}

describe('genel kapılar — motor üzerinden sayısal analiz', () => {
  const kinds: GateFunction[] = ['and', 'or', 'nand', 'nor', 'xor', 'xnor'];
  it.each(kinds)('logic-%s: 16 satırlık L/H/X/Z tablosu olay güdümlü analizde doğrulanır', async (kind) => {
    const rows = combinations(2);
    const first = rows[0] as LogicSymbol[];
    const project = new ProjectBuilder(`gate-${kind}`)
      .add('A', 'logic-input', { level: first[0] as string })
      .add('B', 'logic-input', { level: first[1] as string })
      .add('U1', `logic-${kind}`)
      .add('P', 'logic-probe')
      .connect('a', ['A.out', 'U1.a'])
      .connect('b', ['B.out', 'U1.b'])
      .connect('y', ['U1.y', 'P.in'])
      .build();
    const result = await runDigital(project, ns(rows.length * 100), { events: sweepEvents(rows, ['A', 'B']) });
    expect(result.status).toBe('completed');
    expect(result.analysis).toBe('digital');
    let matching = 0;
    rows.forEach((row, index) => {
      const measured = levelAt(result, 'y', ns(index * 100 + 60));
      const expected = referenceGate(kind, row);
      if (measured === expected) matching++;
      else expect.soft(measured, `${kind}(${row.join(',')}) @ ${index * 100 + 60} ns`).toBe(expected);
    });
    recordAccuracy(SUITE, `logic-${kind} (motor): eşleşen satır`, rows.length, matching, {
      absolute: 0,
      unit: 'satır',
      source: 'X/Z girişlerinin tüm 0/1 tamamlamaları üzerinden Boole işlevi',
    });
  });

  it.each(['not', 'buffer'] as GateFunction[])('logic-%s: 4 satır', async (kind) => {
    const project = new ProjectBuilder(`gate-${kind}`)
      .add('A', 'logic-input', { level: 'L' })
      .add('U1', `logic-${kind}`)
      .add('P', 'logic-probe')
      .connect('a', ['A.out', 'U1.a'])
      .connect('y', ['U1.y', 'P.in'])
      .build();
    const rows = combinations(1);
    const result = await runDigital(project, ns(400), { events: sweepEvents(rows, ['A']) });
    expect(result.status).toBe('completed');
    rows.forEach((row, index) => {
      expect(levelAt(result, 'y', ns(index * 100 + 60)), `${kind}(${row.join(',')})`).toBe(referenceGate(kind, row));
    });
  });

  it('üç ve dört girişli kapı ("inputs" parametresi)', async () => {
    const project = new ProjectBuilder('gate-and4')
      .add('A', 'logic-input', { level: 'H' })
      .add('B', 'logic-input', { level: 'H' })
      .add('C', 'logic-input', { level: 'H' })
      .add('D', 'logic-input', { level: 'L' })
      .add('U1', 'logic-and', { inputs: 4 })
      .add('U2', 'logic-or', { inputs: 3 })
      .connect('a', ['A.out', 'U1.a', 'U2.a'])
      .connect('b', ['B.out', 'U1.b', 'U2.b'])
      .connect('c', ['C.out', 'U1.c', 'U2.c'])
      .connect('d', ['D.out', 'U1.d'])
      .connect('y4', ['U1.y'])
      .connect('y3', ['U2.y'])
      .build();
    const result = await runDigital(project, ns(400), {
      events: [
        { time: ns(100), componentId: 'D', state: { level: 'H' } },
        { time: ns(200), componentId: 'A', state: { level: 'L' } },
        { time: ns(300), componentId: 'B', state: { level: 'L' } },
        { time: ns(300), componentId: 'C', state: { level: 'L' } },
      ],
    });
    expect(result.status).toBe('completed');
    expect(levelAt(result, 'y4', ns(50))).toBe('L');
    expect(levelAt(result, 'y4', ns(150))).toBe('H');
    expect(levelAt(result, 'y4', ns(250))).toBe('L');
    expect(levelAt(result, 'y3', ns(250))).toBe('H');
    expect(levelAt(result, 'y3', ns(350))).toBe('L');
  });
});

describe('74HC kapı tümdevreleri', () => {
  const packages: [string, GateFunction][] = [
    ['74hc00', 'nand'],
    ['74hc08', 'and'],
    ['74hc32', 'or'],
    ['74hc86', 'xor'],
  ];
  it.each(packages)('%s: dört kapının tamamı için doğruluk tablosu (bacak adı ve bacak numarasıyla)', async (definition, kind) => {
    // 1. ve 2. kapılar bacak adıyla, 3. ve 4. kapılar bacak numarasıyla bağlanır.
    const project = new ProjectBuilder(`ic-${definition}`)
      .add('A', 'logic-input', { level: 'L' })
      .add('B', 'logic-input', { level: 'L' })
      .add('U1', definition)
      .connect('a', ['A.out', 'U1.1A', 'U1.2A', 'U1.9', 'U1.12'])
      .connect('b', ['B.out', 'U1.1B', 'U1.2B', 'U1.10', 'U1.13'])
      .connect('y1', ['U1.1Y'])
      .connect('y2', ['U1.2Y'])
      .connect('y3', ['U1.8'])
      .connect('y4', ['U1.11'])
      .build();
    const rows: LogicSymbol[][] = [
      ['L', 'L'],
      ['L', 'H'],
      ['H', 'L'],
      ['H', 'H'],
    ];
    const result = await runDigital(project, ns(400), { events: sweepEvents(rows, ['A', 'B']) });
    expect(result.status).toBe('completed');
    let matching = 0;
    rows.forEach((row, index) => {
      for (const output of ['y1', 'y2', 'y3', 'y4']) {
        const measured = levelAt(result, output, ns(index * 100 + 60));
        if (measured === referenceGate(kind, row)) matching++;
        else expect.soft(measured, `${definition} ${output} (${row.join(',')})`).toBe(referenceGate(kind, row));
      }
    });
    recordAccuracy(SUITE, `${definition.toUpperCase()}: eşleşen (kapı, satır) sayısı`, 16, matching, {
      absolute: 0,
      unit: 'satır',
      source: `${kind.toUpperCase()} Boole işlevi (veri sayfası işlev tablosu)`,
    });
  });

  it('74hc04: altı eviricinin tamamı', async () => {
    const builder = new ProjectBuilder('ic-74hc04').add('A', 'logic-input', { level: 'L' }).add('U1', '74hc04');
    builder.connect('a', ['A.out', 'U1.1A', 'U1.2A', 'U1.3A', 'U1.9', 'U1.11', 'U1.13']);
    ['1Y', '2Y', '3Y', '8', '10', '12'].forEach((pin, index) => builder.connect(`y${index + 1}`, [`U1.${pin}`]));
    const result = await runDigital(builder.build(), ns(200), {
      events: [{ time: ns(100), componentId: 'A', state: { level: 'H' } }],
    });
    expect(result.status).toBe('completed');
    let matching = 0;
    for (let index = 1; index <= 6; index++) {
      if (levelAt(result, `y${index}`, ns(60)) === 'H') matching++;
      if (levelAt(result, `y${index}`, ns(160)) === 'L') matching++;
    }
    recordAccuracy(SUITE, '74HC04: eşleşen (evirici, satır) sayısı', 12, matching, {
      absolute: 0,
      unit: 'satır',
      source: 'NOT Boole işlevi (veri sayfası işlev tablosu)',
    });
  });
});

describe('yayılma gecikmesi ve eylemsiz gecikme', () => {
  function andCircuit(parameters: Record<string, number> = {}) {
    return new ProjectBuilder('delay')
      .add('A', 'logic-input', { level: 'L' })
      .add('B', 'logic-input', { level: 'H' })
      .add('U1', '74hc08', parameters)
      .connect('a', ['A.out', 'U1.1A'])
      .connect('b', ['B.out', 'U1.1B'])
      .connect('y', ['U1.1Y'])
      .build();
  }

  it('çıkış, giriş değişiminden tam olarak yayılma gecikmesi kadar sonra değişir (varsayılan 10 ns)', async () => {
    const result = await runDigital(andCircuit(), ns(400), {
      events: [
        { time: ns(100), componentId: 'A', state: { level: 'H' } },
        { time: ns(250), componentId: 'A', state: { level: 'L' } },
      ],
    });
    expect(transitions(result, 'y')).toEqual([
      { time: 0, level: 'L' },
      { time: ns(110), level: 'H' },
      { time: ns(260), level: 'L' },
    ]);
    recordAccuracy(SUITE, '74HC08 yükselen kenar gecikmesi', 10e-9, (edgesTo(result, 'y', 'H')[0] as number) - ns(100), {
      absolute: 1e-15,
      unit: 's',
      source: 'Yapılandırılan yayılma gecikmesi (10 ns)',
    });
  });

  it('yayılma gecikmesi parametresi uygulanır (25 ns)', async () => {
    const result = await runDigital(andCircuit({ propagationDelay: 25e-9 }), ns(400), {
      events: [{ time: ns(100), componentId: 'A', state: { level: 'H' } }],
    });
    recordAccuracy(SUITE, '74HC08 yapılandırılmış gecikme (25 ns)', 25e-9, (edgesTo(result, 'y', 'H')[0] as number) - ns(100), {
      absolute: 1e-15,
      unit: 's',
      source: 'Yapılandırılan yayılma gecikmesi',
    });
  });

  it('eylemsiz gecikme: gecikmeden kısa darbe bastırılır, uzun darbe geçer', async () => {
    const result = await runDigital(andCircuit(), ns(400), {
      events: [
        { time: ns(100), componentId: 'A', state: { level: 'H' } },
        { time: ns(104), componentId: 'A', state: { level: 'L' } }, // 4 ns < 10 ns: bastırılır
        { time: ns(200), componentId: 'A', state: { level: 'H' } },
        { time: ns(220), componentId: 'A', state: { level: 'L' } }, // 20 ns > 10 ns: geçer
      ],
    });
    expect(transitions(result, 'y')).toEqual([
      { time: 0, level: 'L' },
      { time: ns(210), level: 'H' },
      { time: ns(230), level: 'L' },
    ]);
  });

  it('gecikmeler zincir boyunca toplanır (üç evirici: 3 · 10 ns)', async () => {
    const project = new ProjectBuilder('chain')
      .add('A', 'logic-input', { level: 'L' })
      .add('U1', '74hc04')
      .connect('a', ['A.out', 'U1.1A'])
      .connect('n1', ['U1.1Y', 'U1.2A'])
      .connect('n2', ['U1.2Y', 'U1.3A'])
      .connect('y', ['U1.3Y'])
      .build();
    const result = await runDigital(project, ns(300), { events: [{ time: ns(100), componentId: 'A', state: { level: 'H' } }] });
    expect(levelAt(result, 'y', 0)).toBe('H');
    recordAccuracy(SUITE, 'Üç eviricili zincir toplam gecikmesi', 30e-9, (edgesTo(result, 'y', 'L')[0] as number) - ns(100), {
      absolute: 1e-15,
      unit: 's',
      source: '3 · t_pd (10 ns)',
    });
  });
});

describe('sürücü çözümleme', () => {
  it('çakışan güçlü çıkışlar X üretir ve uyarı olarak bildirilir', async () => {
    const project = new ProjectBuilder('conflict')
      .add('A', 'logic-input', { level: 'H' })
      .add('B', 'logic-input', { level: 'H' })
      .add('P', 'logic-probe')
      .connect('n', ['A.out', 'B.out', 'P.in'])
      .build();
    const result = await runDigital(project, ns(300), {
      events: [
        { time: ns(100), componentId: 'B', state: { level: 'L' } },
        { time: ns(200), componentId: 'B', state: { level: 'Z' } },
      ],
    });
    expect(result.status).toBe('completed');
    expect(levelAt(result, 'n', ns(50))).toBe('H');
    expect(levelAt(result, 'n', ns(150))).toBe('X');
    expect(levelAt(result, 'n', ns(250))).toBe('H');
    const conflicts = result.diagnostics.filter((entry) => entry.code === 'DIG_OUTPUT_CONFLICT');
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]?.severity).toBe('warning');
    expect(conflicts[0]?.componentIds.sort()).toEqual(['A', 'B']);
    expect(conflicts[0]?.netIds).toEqual(['n']);
    expect(conflicts[0]?.time).toBeCloseTo(ns(100), 15);
    expect(conflicts[0]?.message).toContain('n');
  });

  it('zayıf sürücü (çekme direnci) güçlü sürücü tarafından ezilir; çakışma bildirilmez', async () => {
    const project = new ProjectBuilder('pull')
      .add('PU', 'logic-pull-up')
      .add('S', 'logic-input', { level: 'Z' })
      .add('U1', 'logic-not')
      .connect('n', ['PU.a', 'S.out', 'U1.a'])
      .connect('y', ['U1.y'])
      .build();
    const result = await runDigital(project, ns(300), {
      events: [
        { time: ns(100), componentId: 'S', state: { level: 'L' } },
        { time: ns(200), componentId: 'S', state: { level: 'Z' } },
      ],
    });
    expect(levelAt(result, 'n', ns(50))).toBe('H');
    expect(levelAt(result, 'n', ns(150))).toBe('L');
    expect(levelAt(result, 'n', ns(250))).toBe('H');
    expect(levelAt(result, 'y', ns(50))).toBe('L');
    expect(levelAt(result, 'y', ns(150))).toBe('H');
    expect(diagnosticCodes(result)).not.toContain('DIG_OUTPUT_CONFLICT');
  });

  it('karşıt zayıf sürücüler X üretir; sürücüsüz ağ Z kalır', async () => {
    const project = new ProjectBuilder('weak-conflict')
      .add('PU', 'logic-pull-up')
      .add('PD', 'logic-pull-down')
      .add('S', 'logic-input', { level: 'Z' })
      .add('P1', 'logic-probe')
      .add('P2', 'logic-probe')
      .connect('n', ['PU.a', 'PD.a', 'P1.in'])
      .connect('open', ['S.out', 'P2.in'])
      .build();
    const result = await runDigital(project, ns(100));
    expect(levelAt(result, 'n', ns(50))).toBe('X');
    expect(levelAt(result, 'open', ns(50))).toBe('Z');
    expect(result.digitalNodeLevels).toMatchObject({ n: 'X', open: 'Z' });
  });

  it('sürülmeyen giriş X sayılır ve uyarı verilir; denetleyici değer belirsizliği bastırır', async () => {
    const project = new ProjectBuilder('floating')
      .add('A', 'logic-input', { level: 'H' })
      .add('U1', 'logic-and')
      .connect('a', ['A.out', 'U1.a'])
      .connect('y', ['U1.y'])
      .build();
    const result = await runDigital(project, ns(200), { events: [{ time: ns(100), componentId: 'A', state: { level: 'L' } }] });
    expect(levelAt(result, 'y', ns(50))).toBe('X');
    expect(levelAt(result, 'y', ns(150))).toBe('L');
    const floating = result.diagnostics.filter((entry) => entry.code === 'DIG_FLOATING_INPUT');
    expect(floating).toHaveLength(1);
    expect(floating[0]?.pins).toEqual([{ componentId: 'U1', pinId: 'b' }]);
  });
});

describe('analog yardımcı bileşenlerin mantık düzeyinde uyarlanması', () => {
  function buttonCircuit(withCapacitor: boolean) {
    const builder = new ProjectBuilder('button')
      .add('V1', 'battery', { voltage: 5 })
      .add('R1', 'resistor', { resistance: 10000 })
      .add('SW1', 'push-button')
      .add('U1', '74hc04')
      .connect('vcc', ['V1.pos', 'R1.a', 'U1.VCC'])
      .connect('n', ['R1.b', 'SW1.a', 'U1.1A'])
      .connect('y', ['U1.1Y'])
      .ground(['V1.neg', 'SW1.b', 'U1.GND']);
    if (withCapacitor) builder.add('C1', 'capacitor', { capacitance: 1e-7 }).connect('n', ['C1.pos']).connect('gnd', ['C1.neg']);
    return builder.build();
  }

  it('raya bağlı direnç zayıf sürücü, raya bağlı buton güçlü sürücü olarak uyarlanır', async () => {
    const result = await runDigital(buttonCircuit(false), ns(300), {
      events: [
        { time: ns(100), componentId: 'SW1', state: { pressed: true } },
        { time: ns(200), componentId: 'SW1', state: { pressed: false } },
      ],
    });
    expect(result.status).toBe('completed');
    expect(levelAt(result, 'vcc', ns(50))).toBe('H');
    expect(levelAt(result, 'gnd', ns(50))).toBe('L');
    expect(transitions(result, 'n')).toEqual([
      { time: 0, level: 'H' },
      { time: ns(100), level: 'L' },
      { time: ns(200), level: 'H' },
    ]);
    expect(transitions(result, 'y')).toEqual([
      { time: 0, level: 'L' },
      { time: ns(110), level: 'H' },
      { time: ns(210), level: 'L' },
    ]);
    expect(diagnosticCodes(result)).not.toContain('DIG_COMPONENT_IGNORED');
    expect(result.components.U1?.visual?.digitalLevels?.['1Y']).toBe('L');
  });

  it('mantık düzeyinde karşılığı olmayan analog bileşen yok sayılır ve bildirilir', async () => {
    const result = await runDigital(buttonCircuit(true), ns(100));
    expect(result.status).toBe('completed');
    const ignored = result.diagnostics.filter((entry) => entry.code === 'DIG_COMPONENT_IGNORED');
    expect(ignored).toHaveLength(1);
    expect(ignored[0]?.componentIds).toEqual(['C1']);
    expect(ignored[0]?.severity).toBe('info');
  });
});

describe('kararsız döngüler ve sınırlar', () => {
  function ringOscillator(delay: number) {
    return new ProjectBuilder('ring')
      .add('EN', 'logic-input', { level: 'L' })
      .add('U1', 'logic-nand', { propagationDelay: delay })
      .connect('en', ['EN.out', 'U1.a'])
      .connect('y', ['U1.y', 'U1.b'])
      .build();
  }

  it('sıfır gecikmeli geri besleme döngüsü sonsuz döngüye girmez: açık hata ile durur', async () => {
    const result = await runDigital(ringOscillator(0), ns(1000), {
      events: [{ time: ns(100), componentId: 'EN', state: { level: 'H' } }],
      limits: { maxDeltaCycles: 200 },
    });
    expect(result.status).toBe('failed');
    const loop = result.diagnostics.filter((entry) => entry.code === 'DIG_UNSTABLE_LOOP');
    expect(loop).toHaveLength(1);
    expect(loop[0]?.severity).toBe('error');
    expect(result.simulationTime).toBeCloseTo(ns(100), 15);
    expect(result.convergence.converged).toBe(false);
  });

  it('gecikmeli aynı döngü geçerli bir osilatördür: periyot 2 · t_pd', async () => {
    const result = await runDigital(ringOscillator(10e-9), ns(1000), {
      events: [{ time: ns(100), componentId: 'EN', state: { level: 'H' } }],
    });
    expect(result.status).toBe('completed');
    const falling = edgesTo(result, 'y', 'L');
    expect(falling.length).toBeGreaterThan(40);
    expect(falling[0]).toBeCloseTo(ns(110), 15);
    recordAccuracy(SUITE, 'NAND halka osilatörü periyodu', 20e-9, (falling[10] as number) - (falling[9] as number), {
      absolute: 1e-15,
      unit: 's',
      source: '2 · t_pd (10 ns)',
    });
  });

  it('olay sınırı aşılınca simülasyon açık hata ile durur', async () => {
    const project = new ProjectBuilder('event-limit')
      .add('CLK', 'clock-source', { frequency: 1e6 })
      .add('P', 'logic-probe')
      .connect('clk', ['CLK.out', 'P.in'])
      .build();
    const result = await runDigital(project, 1, { limits: { maxDigitalEvents: 1000 } });
    expect(result.status).toBe('failed');
    expect(diagnosticCodes(result)).toContain('DIG_EVENT_LIMIT');
    expect(result.simulationTime).toBeLessThan(1e-3);
    expect(result.simulationTime).toBeGreaterThan(0);
  });

  it('iz olay sınırı: sınırlı bellek, seyreltme bildirimi', async () => {
    const project = new ProjectBuilder('trace-limit')
      .add('CLK', 'clock-source', { frequency: 1e6 })
      .add('P', 'logic-probe')
      .connect('clk', ['CLK.out', 'P.in'])
      .build();
    const result = await runDigital(project, 1e-3, { maxPoints: 100 });
    expect(result.status).toBe('completed');
    expect(transitions(result, 'clk')).toHaveLength(100);
    expect(diagnosticCodes(result)).toContain('DIG_TRACE_TRUNCATED');
    expect(result.waveforms?.decimated).toBe(true);
  });

  it('geçersiz istek: bitiş zamanı pozitif olmalı; bilinmeyen bileşene olay reddedilir', async () => {
    const project = ringOscillator(10e-9);
    const zero = await runDigital(project, 0);
    expect(zero.status).toBe('failed');
    expect(diagnosticCodes(zero)).toContain('REQUEST_INVALID');
    const unknown = await runDigital(project, ns(100), { events: [{ time: ns(10), componentId: 'YOK', state: { level: 'H' } }] });
    expect(unknown.status).toBe('failed');
    expect(diagnosticCodes(unknown)).toContain('REQUEST_INVALID');
  });
});

describe('çekirdek: yerleşme kipi ve belirlenimcilik', () => {
  it('yerleşmeyen sıfır gecikmeli döngüde settleNow hata vermez; normal yürütme gecikmeli sürer', () => {
    const kernel = new DigitalKernel({ maxEvents: 100000, maxDeltaCycles: 100 });
    const enable = kernel.addSignal('en');
    const output = kernel.addSignal('y');
    const enableDriver = kernel.addDriver(enable);
    const outputDriver = kernel.addDriver(output, null, 'strong', LOGIC_UNKNOWN);
    kernel.addDevice(new LogicInput('EN', 'EN', enableDriver, LOGIC_LOW));
    kernel.addDevice(new LogicGate('U1', 'U1', 'nand', [enable, output], outputDriver, { riseDelayPs: 10, fallDelayPs: 10 }));
    kernel.initialize();
    expect(kernel.lastSettleConverged).toBe(true);
    expect(kernel.read(output)).toBe(LOGIC_HIGH); // t = 0: gecikmesiz yerleşmiş değer
    kernel.force(enableDriver, LOGIC_HIGH);
    expect(kernel.settleNow(50)).toBe(false);
    expect(kernel.halt).toBe('none');
    const seen: number[] = [];
    kernel.addObserver((signal, _value, timePs) => {
      if (signal === output) seen.push(timePs);
    });
    kernel.run(100);
    expect(kernel.halt).toBe('none');
    const steps = seen.slice(1).map((time, index) => time - (seen[index] as number));
    expect(steps.length).toBeGreaterThan(5);
    expect(steps.slice(1).every((step) => step === 10)).toBe(true);
  });

  it('aynı devre iki kez çalıştırıldığında izler bit düzeyinde aynıdır', async () => {
    const build = () =>
      new ProjectBuilder('determinism')
        .add('CLK', 'clock-source', { frequency: 5e6 })
        .add('EN', 'logic-input', { level: 'H' })
        .add('U1', '74hc00')
        .add('U2', '74hc86')
        .add('U3', 'binary-counter-4bit')
        .connect('clk', ['CLK.out', 'U1.1A', 'U3.clk'])
        .connect('en', ['EN.out', 'U1.1B'])
        .connect('n1', ['U1.1Y', 'U1.2A', 'U1.2B', 'U2.1A'])
        .connect('n2', ['U1.2Y', 'U2.1B'])
        .connect('q0', ['U3.q0', 'U2.2A'])
        .connect('q1', ['U3.q1', 'U2.2B'])
        .connect('x1', ['U2.1Y'])
        .connect('x2', ['U2.2Y'])
        .build();
    const events: ScheduledStateChange[] = [
      { time: ns(333), componentId: 'EN', state: { level: 'L' } },
      { time: ns(777), componentId: 'EN', state: { level: 'H' } },
    ];
    const first = await runDigital(build(), ns(2000), { events });
    const second = await runDigital(build(), ns(2000), { events });
    expect(first.status).toBe('completed');
    const nodes = ['clk', 'en', 'n1', 'n2', 'q0', 'q1', 'x1', 'x2'];
    for (const node of nodes) expect(transitions(second, node)).toEqual(transitions(first, node));
    expect(second.convergence.iterations).toBe(first.convergence.iterations);
    expect(transitions(first, 'x1').length).toBeGreaterThan(10);
  });
});
