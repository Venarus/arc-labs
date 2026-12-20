/**
 * Elektriksel bağlantı ve netlist testleri: bağlantının yalnızca açık meta
 * veriden (ağ, kablo, iç bağlantı grubu) türetildiğini ve hatalı girdilerin
 * yapılandırılmış tanılamalarla bildirildiğini doğrular.
 */

import { describe, expect, it } from 'vitest';
import { PotentialUnionFind, UnionFind } from '../../src/connectivity/unionFind.ts';
import { ProjectBuilder, parsePinShorthand } from '../../src/integration/projectBuilder.ts';
import type { ComponentDefinition, Project } from '../../src/shared/types.ts';
import { codes, compile, solveDc } from '../helpers/harness.ts';

function diagnosticsOf(project: Project) {
  return compile(project).diagnostics;
}

describe('ayrık küme yapıları', () => {
  it('union-find birleştirme ve sorgulama', () => {
    const uf = new UnionFind(2);
    const items = Array.from({ length: 10 }, () => uf.add());
    expect(uf.length).toBe(10);
    expect(uf.union(items[0] as number, items[1] as number)).toBe(true);
    expect(uf.union(items[1] as number, items[2] as number)).toBe(true);
    expect(uf.union(items[0] as number, items[2] as number)).toBe(false);
    expect(uf.connected(items[0] as number, items[2] as number)).toBe(true);
    expect(uf.connected(items[0] as number, items[3] as number)).toBe(false);
  });

  it('ağırlıklı union-find gerilim döngüsü tutarlılığını denetler', () => {
    const potentials = new PotentialUnionFind(5);
    expect(potentials.constrain(1, 0, 5)).toBe('merged'); // V1 − V0 = 5
    expect(potentials.constrain(2, 1, 3)).toBe('merged'); // V2 − V1 = 3
    expect(potentials.difference(2, 0)).toBeCloseTo(8, 12);
    expect(potentials.constrain(2, 0, 8)).toBe('redundant');
    expect(potentials.constrain(2, 0, 7)).toBe('conflict');
    expect(potentials.difference(3, 0)).toBeNull();
    expect(potentials.constrain(4, 3, -2)).toBe('merged');
    expect(potentials.constrain(3, 0, 1)).toBe('merged');
    expect(potentials.difference(4, 2)).toBeCloseTo(-1 - 8, 12);
  });
});

describe('ağ ve kablo bağlantıları', () => {
  it('kablolar bacakları birleştirir; ağ tanımı gerekmez', () => {
    const project = new ProjectBuilder('wires')
      .add('V1', 'dc-voltage-source', { voltage: 6 })
      .add('R1', 'resistor', { resistance: 300 })
      .add('GND', 'ground')
      .wire('V1.pos', 'R1.a')
      .wire('R1.b', 'V1.neg')
      .wire('V1.neg', 'GND.gnd')
      .build();
    const solution = solveDc(project);
    expect(solution.output.ok).toBe(true);
    expect(solution.i('R1', 'a')).toBeCloseTo(0.02, 14);
    // Kararlı düğüm kimliği: ağ yoksa "node:<bileşen>.<bacak>" (elektriksel bacaklardan sözlük sırasıyla ilki)
    expect(Object.keys(solution.output.snapshot?.nodeVoltages ?? {}).sort()).toEqual(['node:R1.a', 'node:R1.b']);
    expect(solution.output.snapshot?.nodeVoltages['node:R1.b']).toBe(0);
  });

  it('görsel olarak kesişen ama ortak bacağı olmayan kablolar bağlanmaz', () => {
    // İki bağımsız devre: kabloların ekranda kesişmesi elektriksel bağlantı OLUŞTURMAZ.
    const project = new ProjectBuilder('crossing')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('R1', 'resistor', { resistance: 1000 })
      .add('V2', 'dc-voltage-source', { voltage: 9 })
      .add('R2', 'resistor', { resistance: 1000 })
      .wire('V1.pos', 'R1.a', 'yatay-kablo')
      .wire('R1.b', 'V1.neg')
      .wire('V2.pos', 'R2.a', 'dikey-kablo')
      .wire('R2.b', 'V2.neg')
      .build();
    const { compiled, diagnostics } = compile(project);
    expect(compiled.connectivity.islands.length).toBe(2);
    expect(codes(diagnostics)).toContain('CONN_MULTIPLE_CIRCUITS');
    const solution = solveDc(project);
    expect(solution.i('R1', 'a')).toBeCloseTo(5e-3, 14);
    expect(solution.i('R2', 'a')).toBeCloseTo(9e-3, 14);
  });

  it('açık bağlantı düğümü (junction) üç kabloyu birleştirir', () => {
    const project = new ProjectBuilder('junction')
      .add('V1', 'dc-voltage-source', { voltage: 10 })
      .add('J1', 'junction')
      .add('R1', 'resistor', { resistance: 1000 })
      .add('R2', 'resistor', { resistance: 1000 })
      .add('GND', 'ground')
      .wire('V1.pos', 'J1.j')
      .wire('J1.j', 'R1.a')
      .wire('J1.j', 'R2.a')
      .wire('R1.b', 'GND.gnd')
      .wire('R2.b', 'GND.gnd')
      .wire('V1.neg', 'GND.gnd')
      .build();
    const solution = solveDc(project);
    expect(solution.output.snapshot?.sources[0]?.current).toBeCloseTo(0.02, 14);
  });

  it('bacak takma adları (bacak numarası, büyük/küçük harf) çözülür', () => {
    const project = new ProjectBuilder('aliases')
      .add('V1', 'battery', { voltage: 3 })
      .add('R1', 'resistor', { resistance: 100 })
      .add('D1', 'diode')
      .connect('n1', ['V1.+', 'R1.1'])
      .connect('n2', ['R1.2', 'D1.A'])
      .ground(['V1.-', 'D1.K'])
      .build();
    const solution = solveDc(project);
    expect(solution.output.ok).toBe(true);
    expect(solution.diagnostics.hasErrors()).toBe(false);
    expect(solution.i('D1', 'anode')).toBeGreaterThan(0.02);
  });

  it('"R1.a" kısa gösterimi son noktadan ayrıştırılır', () => {
    expect(parsePinShorthand('U1.pin.3')).toEqual({ componentId: 'U1.pin', pinId: '3' });
    expect(() => parsePinShorthand('R1')).toThrow();
    expect(() => parsePinShorthand('.a')).toThrow();
  });
});

describe('breadboard bağlantıları', () => {
  it('aynı şeritteki delikler bağlıdır; komşu şeritler ve orta oluk bağlı değildir', () => {
    // Direnç a5–a10 arasında, LED e10 (anot) – f10 (katot): orta oluk e ile f'yi AYIRIR → devre açık.
    const open = new ProjectBuilder('bb-open')
      .add('BB', 'breadboard-830')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('R1', 'resistor', { resistance: 330 })
      .add('LED1', 'led')
      .wire('V1.pos', 'BB.tp1')
      .wire('V1.neg', 'BB.tn1')
      .wire('BB.tp10', 'BB.c5') // güç rayından 5. satıra atlama
      .wire('R1.a', 'BB.a5')
      .wire('R1.b', 'BB.a10')
      .wire('LED1.anode', 'BB.e10')
      .wire('LED1.cathode', 'BB.f10')
      .wire('BB.tn30', 'BB.j11') // toprak rayı komşu satıra (11) bağlı: LED katodu 10. satırda
      .build();
    const openSolution = solveDc(open);
    expect(openSolution.output.ok).toBe(true);
    expect(Math.abs(openSolution.i('LED1', 'anode'))).toBeLessThan(1e-9);
    expect(codes(openSolution.diagnostics)).toContain('CONN_UNCONNECTED_PIN');

    // Katot satırı doğru şeride (j10) bağlanınca devre tamamlanır.
    const closed = new ProjectBuilder('bb-closed')
      .add('BB', 'breadboard-830')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('R1', 'resistor', { resistance: 330 })
      .add('LED1', 'led')
      .wire('V1.pos', 'BB.tp1')
      .wire('V1.neg', 'BB.tn1')
      .wire('BB.tp10', 'BB.c5')
      .wire('R1.a', 'BB.a5')
      .wire('R1.b', 'BB.a10')
      .wire('LED1.anode', 'BB.e10')
      .wire('LED1.cathode', 'BB.f10')
      .wire('BB.tn30', 'BB.j10')
      .build();
    const closedSolution = solveDc(closed);
    expect(closedSolution.i('LED1', 'anode')).toBeGreaterThan(5e-3);
    expect(closedSolution.output.snapshot?.components.LED1?.state.lit).toBe(true);
  });

  it('bölünmüş güç rayı seçeneği iki yarıyı ayırır', () => {
    const build = (splitPowerRails: boolean) =>
      new ProjectBuilder('bb-split')
        .add('BB', 'breadboard-830', { splitPowerRails })
        .add('V1', 'dc-voltage-source', { voltage: 5 })
        .add('R1', 'resistor', { resistance: 1000 })
        .wire('V1.pos', 'BB.tp1')
        .wire('V1.neg', 'BB.tn1')
        .wire('R1.a', 'BB.tp50')
        .wire('R1.b', 'BB.tn50')
        .build();
    expect(solveDc(build(false)).i('R1', 'a')).toBeCloseTo(5e-3, 12);
    const split = solveDc(build(true));
    // R1 devreden kopuk: ayrı bir ada oluşturur ve simülasyona alınmaz.
    expect(codes(split.diagnostics)).toContain('CONN_DISCONNECTED_COMPONENT');
  });

  it('bileşen tanımındaki internalConnections alanı modelin varsayılanından önceliklidir', () => {
    // Özel 2×3 mini kart: yalnızca satır grupları bildirilmiş.
    const definition: ComponentDefinition = {
      id: 'custom-proto-board',
      name: 'Özel prototip kartı',
      pins: ['r1a', 'r1b', 'r1c', 'r2a', 'r2b', 'r2c'].map((id) => ({ id })),
      internalConnections: [
        { id: 'row1', pinIds: ['r1a', 'r1b', 'r1c'] },
        { id: 'row2', pinIds: ['r2a', 'r2b', 'r2c'] },
      ],
      simulation: { modelId: 'breadboard-170' },
    };
    const project = new ProjectBuilder('custom-board')
      .define(definition)
      .add('PB', 'custom-proto-board')
      .add('V1', 'dc-voltage-source', { voltage: 4 })
      .add('R1', 'resistor', { resistance: 200 })
      .wire('V1.pos', 'PB.r1a')
      .wire('R1.a', 'PB.r1c')
      .wire('R1.b', 'PB.r2b')
      .wire('V1.neg', 'PB.r2a')
      .build();
    const solution = solveDc(project);
    expect(solution.output.ok).toBe(true);
    expect(solution.i('R1', 'a')).toBeCloseTo(0.02, 12);
    // Komşu ama bildirilmemiş bağlantı yok: r1b ile r2b ayrı düğümlerdir.
    const nodes = solution.compiled.connectivity;
    expect(nodes.nodeOfPin('PB', 'r1b')).not.toBe(nodes.nodeOfPin('PB', 'r2b'));
    expect(nodes.nodeOfPin('PB', 'r1a')).toBe(nodes.nodeOfPin('PB', 'r1c'));
  });

  it('4 bacaklı butonun iç bağlantıları (a1–a2, b1–b2) uygulanır', () => {
    const build = (pressed: boolean) =>
      new ProjectBuilder('tact')
        .add('V1', 'dc-voltage-source', { voltage: 5 })
        .add('B1', 'push-button-4pin', { pressed })
        .add('R1', 'resistor', { resistance: 500 })
        .wire('V1.pos', 'B1.a2') // a2'den giriş
        .wire('B1.b2', 'R1.a') // b2'den çıkış
        .wire('R1.b', 'V1.neg')
        .build();
    expect(solveDc(build(true)).i('R1', 'a')).toBeGreaterThan(9.9e-3);
    expect(solveDc(build(false)).i('R1', 'a')).toBeLessThan(1e-8);
  });
});

describe('bağlantı hataları', () => {
  it('geçersiz bağlantı noktası: etkilenen bileşen ve bacak bildirilir', () => {
    const project = new ProjectBuilder('invalid-pin')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('R1', 'resistor', { resistance: 100 })
      .connect('n1', ['V1.pos', 'R1.x'])
      .ground(['V1.neg', 'R1.b'])
      .build();
    const diagnostics = diagnosticsOf(project);
    const entry = diagnostics.list().find((d) => d.code === 'CONN_INVALID_PIN');
    expect(entry).toBeDefined();
    expect(entry?.message).toContain('Geçersiz bağlantı noktası');
    expect(entry?.severity).toBe('error');
    expect(entry?.componentIds).toEqual(['R1']);
    expect(entry?.pins).toEqual([{ componentId: 'R1', pinId: 'x' }]);
    expect(entry?.hint).toContain('a, b');
  });

  it('bilinmeyen bileşene giden ve ucu eksik kablolar "kopuk bağlantı" olarak bildirilir', () => {
    const project = new ProjectBuilder('broken-wire')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('R1', 'resistor', { resistance: 100 })
      .wire('V1.pos', 'R1.a')
      .wire('R1.b', 'R99.a', 'W-kopuk')
      .build();
    (project.wires as unknown[]).push({ id: 'W-ucsuz', from: { componentId: 'V1', pinId: 'neg' } });
    const list = diagnosticsOf(project).list();
    expect(list.some((d) => d.code === 'CONN_UNKNOWN_COMPONENT' && d.componentIds.includes('R99'))).toBe(true);
    const broken = list.filter((d) => d.code === 'CONN_BROKEN_WIRE');
    expect(broken.map((d) => d.params.wireId).sort()).toEqual(['W-kopuk', 'W-ucsuz']);
    expect(broken.every((d) => d.severity === 'error')).toBe(true);
  });

  it('yinelenen bileşen, ağ ve kablo kimlikleri bildirilir', () => {
    const project = new ProjectBuilder('duplicates')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('R1', 'resistor', { resistance: 100 })
      .add('R1', 'resistor', { resistance: 200 })
      .wire('V1.pos', 'R1.a', 'W1')
      .wire('R1.b', 'V1.neg', 'W1')
      .build();
    project.nets.push({ id: 'n1', pins: [] }, { id: 'n1', pins: [] });
    const kinds = diagnosticsOf(project)
      .list()
      .filter((d) => d.code === 'CONN_DUPLICATE_ID')
      .map((d) => d.params.kind);
    expect(kinds.sort()).toEqual(['ağ', 'bileşen', 'kablo']);
  });

  it('tutarsız ağ tanımları uyarı verir ve birleştirilerek çözülür', () => {
    const project = new ProjectBuilder('inconsistent')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('R1', 'resistor', { resistance: 100 })
      .connect('netA', ['V1.pos', 'R1.a'])
      .connect('netB', ['R1.a']) // aynı bacak iki ağda
      .ground(['V1.neg', 'R1.b'])
      .wire('V1.pos', 'R1.a', 'Wx', 'yok-ag') // tanımsız ağa atanmış kablo
      .build();
    const solution = solveDc(project);
    const inconsistent = solution.diagnostics.list().filter((d) => d.code === 'CONN_NET_INCONSISTENT');
    expect(inconsistent.length).toBeGreaterThanOrEqual(2);
    expect(inconsistent.every((d) => d.severity === 'warning')).toBe(true);
    expect(solution.output.ok).toBe(true);
    expect(solution.i('R1', 'a')).toBeCloseTo(0.05, 12);
  });

  it('farklı ağlara ait bacakları birleştiren kablo tutarsızlık olarak bildirilir', () => {
    const project = new ProjectBuilder('wire-merges-nets')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('R1', 'resistor', { resistance: 100 })
      .add('R2', 'resistor', { resistance: 100 })
      .connect('n1', ['V1.pos', 'R1.a'])
      .connect('n2', ['R1.b', 'R2.a'])
      .ground(['V1.neg', 'R2.b'])
      .wire('R1.a', 'R2.a', 'W-kisa') // R1'i kısa devre eden kablo
      .build();
    const solution = solveDc(project);
    expect(codes(solution.diagnostics)).toContain('CONN_NET_INCONSISTENT');
    expect(codes(solution.diagnostics)).toContain('CONN_SELF_SHORTED');
    // R1 kısa devre: tüm gerilim R2 üzerinde.
    expect(solution.i('R2', 'a')).toBeCloseTo(0.05, 12);
  });

  it('boşta düğüm: toprağa DC yolu olmayan düğüm bildirilir (etkilenen bacaklarla)', () => {
    const project = new ProjectBuilder('floating')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('C1', 'capacitor', { capacitance: 1e-6 })
      .add('C2', 'capacitor', { capacitance: 1e-6 })
      .connect('n1', ['V1.pos', 'C1.pos'])
      .connect('mid', ['C1.neg', 'C2.pos'])
      .ground(['V1.neg', 'C2.neg'])
      .build();
    const solution = solveDc(project);
    const floating = solution.diagnostics.list().find((d) => d.code === 'CONN_FLOATING_NODE');
    expect(floating).toBeDefined();
    expect(floating?.netIds).toContain('mid');
    expect(floating?.pins.map((p) => `${p.componentId}.${p.pinId}`).sort()).toEqual(['C1.neg', 'C2.pos']);
    expect(solution.output.ok).toBe(true); // şönt iletkenliği sayesinde çözülür, uyarı ile
  });

  it('toprak zorunlu kılındığında eksik toprak hata olur', () => {
    const project = new ProjectBuilder('require-ground')
      .add('V1', 'battery', { voltage: 9 })
      .add('R1', 'resistor', { resistance: 900 })
      .connect('p', ['V1.pos', 'R1.a'])
      .connect('m', ['V1.neg', 'R1.b'])
      .withSettings({ simulation: { groundPolicy: 'require' } })
      .build();
    const diagnostics = diagnosticsOf(project);
    const entry = diagnostics.list().find((d) => d.code === 'CONN_NO_GROUND_REQUIRED');
    expect(entry?.severity).toBe('error');
    expect(entry?.message).toBe('Devrede toprak bağlantısı bulunamadı.');
  });

  it('ayarlardaki groundNetId ve role="ground" ağları toprak sayılır', () => {
    const byRole = new ProjectBuilder('ground-role')
      .add('V1', 'battery', { voltage: 9 })
      .add('R1', 'resistor', { resistance: 900 })
      .connect('p', ['V1.pos', 'R1.a'])
      .connect('m', ['V1.neg', 'R1.b'], { role: 'ground' })
      .build();
    expect(codes(diagnosticsOf(byRole))).not.toContain('CONN_NO_GROUND');
    const bySetting = new ProjectBuilder('ground-setting')
      .add('V1', 'battery', { voltage: 9 })
      .add('R1', 'resistor', { resistance: 900 })
      .connect('p', ['V1.pos', 'R1.a'])
      .connect('m', ['V1.neg', 'R1.b'])
      .withSettings({ simulation: { groundNetId: 'p' } })
      .build();
    const solution = solveDc(bySetting);
    expect(codes(solution.diagnostics)).not.toContain('CONN_NO_GROUND');
    // Referans artı uç seçildiğinde eksi uç −9 V olur.
    expect(solution.v('m')).toBeCloseTo(-9, 12);
  });

  it('devreye bağlı olmayan bileşen bildirilir ve simülasyona alınmaz', () => {
    const project = new ProjectBuilder('disconnected')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('R1', 'resistor', { resistance: 100 })
      .add('R2', 'resistor', { resistance: 100 }) // hiçbir yere bağlı değil
      .connect('n1', ['V1.pos', 'R1.a'])
      .ground(['V1.neg', 'R1.b'])
      .build();
    const { compiled, diagnostics } = compile(project);
    const entry = diagnostics.list().find((d) => d.code === 'CONN_DISCONNECTED_COMPONENT');
    expect(entry?.componentIds).toEqual(['R2']);
    expect(compiled.components.get('R2')?.active).toBe(false);
    expect(compiled.components.get('R1')?.active).toBe(true);
  });

  it('desteklenmeyen bileşen: "Bu bileşen henüz simülasyonu desteklemiyor" uyarısı, açık devre sayılır', () => {
    const project = new ProjectBuilder('unsupported')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('R1', 'resistor', { resistance: 100 })
      .add('X1', 'oled-display-ssd1306')
      .connect('n1', ['V1.pos', 'R1.a', 'X1.vcc'])
      .ground(['V1.neg', 'R1.b', 'X1.gnd'])
      .build();
    const solution = solveDc(project);
    const entry = solution.diagnostics.list().find((d) => d.code === 'MODEL_UNSUPPORTED');
    expect(entry?.message.startsWith('Bu bileşen henüz simülasyonu desteklemiyor')).toBe(true);
    expect(entry?.componentIds).toEqual(['X1']);
    expect(entry?.severity).toBe('warning');
    expect(solution.output.ok).toBe(true);
    expect(solution.i('R1', 'a')).toBeCloseTo(0.05, 12);

    const strict = new ProjectBuilder('unsupported-strict')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('X1', 'oled-display-ssd1306')
      .connect('n1', ['V1.pos', 'X1.vcc'])
      .ground(['V1.neg', 'X1.gnd'])
      .withSettings({ simulation: { unsupportedComponentPolicy: 'error' } })
      .build();
    const strictEntry = diagnosticsOf(strict)
      .list()
      .find((d) => d.code === 'MODEL_UNSUPPORTED_ERROR');
    expect(strictEntry?.severity).toBe('error');
  });

  it('kısa devre edilmiş kaynak: "Kısa devre algılandı"', () => {
    const project = new ProjectBuilder('short')
      .add('V1', 'battery', { voltage: 9 })
      .add('R1', 'resistor', { resistance: 100 })
      .connect('n1', ['V1.pos', 'V1.neg', 'R1.a'])
      .ground(['R1.b'])
      .build();
    const entry = diagnosticsOf(project)
      .list()
      .find((d) => d.code === 'ELEC_SHORT_CIRCUIT');
    expect(entry?.message.startsWith('Kısa devre algılandı')).toBe(true);
    expect(entry?.severity).toBe('error');
    expect(entry?.componentIds).toEqual(['V1']);
  });

  it('çakışan ideal gerilim kaynakları ve gereksiz ideal döngüler bildirilir', () => {
    const conflict = new ProjectBuilder('conflict')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('V2', 'dc-voltage-source', { voltage: 9 })
      .add('R1', 'resistor', { resistance: 100 })
      .connect('n1', ['V1.pos', 'V2.pos', 'R1.a'])
      .ground(['V1.neg', 'V2.neg', 'R1.b'])
      .build();
    const entry = diagnosticsOf(conflict)
      .list()
      .find((d) => d.code === 'SRC_VOLTAGE_CONFLICT');
    expect(entry?.severity).toBe('error');
    expect(entry?.message).toContain('Çakışan ideal gerilim kaynakları');
    expect(entry?.componentIds).toEqual(['V2']);

    // Aynı gerilimli iki ideal kaynak: çelişki yok ama akım paylaşımı belirsiz → yine hata.
    const redundant = new ProjectBuilder('redundant')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('V2', 'dc-voltage-source', { voltage: 5 })
      .add('R1', 'resistor', { resistance: 100 })
      .connect('n1', ['V1.pos', 'V2.pos', 'R1.a'])
      .ground(['V1.neg', 'V2.neg', 'R1.b'])
      .build();
    expect(codes(diagnosticsOf(redundant))).toContain('SRC_VOLTAGE_CONFLICT');

    // İç dirençli kaynaklar paralel bağlanabilir.
    const resistive = new ProjectBuilder('resistive')
      .add('V1', 'battery', { voltage: 5, internalResistance: 1 })
      .add('V2', 'battery', { voltage: 9, internalResistance: 1 })
      .add('R1', 'resistor', { resistance: 100 })
      .connect('n1', ['V1.pos', 'V2.pos', 'R1.a'])
      .ground(['V1.neg', 'V2.neg', 'R1.b'])
      .build();
    const solution = solveDc(resistive);
    expect(codes(solution.diagnostics)).not.toContain('SRC_VOLTAGE_CONFLICT');
    // Millman: V = (5/1 + 9/1)/(1/1 + 1/1 + 1/100)
    expect(solution.v('n1')).toBeCloseTo(14 / 2.01, 10);
  });

  it('ideal kaynağı DC de kısa devre eden bobin bildirilir', () => {
    const project = new ProjectBuilder('inductor-short')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('L1', 'inductor', { inductance: 1e-3 })
      .connect('n1', ['V1.pos', 'L1.a'])
      .ground(['V1.neg', 'L1.b'])
      .build();
    expect(codes(diagnosticsOf(project))).toContain('SRC_VOLTAGE_CONFLICT');
    // Sargı direnci verilirse çözülebilir.
    const withResistance = new ProjectBuilder('inductor-dcr')
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('L1', 'inductor', { inductance: 1e-3, seriesResistance: 2 })
      .connect('n1', ['V1.pos', 'L1.a'])
      .ground(['V1.neg', 'L1.b'])
      .build();
    expect(solveDc(withResistance).i('L1', 'a')).toBeCloseTo(2.5, 12);
  });
});

describe('bileşen tanımı bağdaştırma', () => {
  it('kütüphane tanımındaki bacak adları pinMap ile model bacaklarına eşlenir', () => {
    const definition: ComponentDefinition = {
      id: 'pc3-led-5mm-red',
      name: 'Kırmızı LED 5 mm (kütüphane tanımı)',
      pins: [
        { id: 'P1', name: 'Uzun bacak' },
        { id: 'P2', name: 'Kısa bacak' },
      ],
      simulation: { modelId: 'led', parameters: { color: 'red' }, pinMap: { anode: 'P1', cathode: 'P2' } },
      ratings: { maxCurrent: 0.03, source: 'test tanımı' },
    };
    const project = new ProjectBuilder('adapter')
      .define(definition)
      .add('V1', 'dc-voltage-source', { voltage: 5 })
      .add('R1', 'resistor', { resistance: 220 })
      .add('LED1', 'pc3-led-5mm-red')
      .connect('vcc', ['V1.pos', 'R1.a'])
      .connect('a', ['R1.b', 'LED1.P1'])
      .ground(['V1.neg', 'LED1.P2'])
      .build();
    const solution = solveDc(project);
    expect(solution.output.ok).toBe(true);
    const result = solution.output.snapshot?.components.LED1;
    // Sonuçlar tanım bacak kimlikleriyle raporlanır.
    expect(Object.keys(result?.pinCurrents ?? {}).sort()).toEqual(['P1', 'P2']);
    expect(result?.pinCurrents.P1).toBeGreaterThan(0.01);
    expect(result?.modelId).toBe('led');
    expect(result?.visual?.ledIntensity).toBeGreaterThan(0.5);
    // Tanımdaki sınır değeri kullanılır.
    const hot = new ProjectBuilder('adapter-hot')
      .define(definition)
      .add('V1', 'dc-voltage-source', { voltage: 9 })
      .add('R1', 'resistor', { resistance: 47 })
      .add('LED1', 'pc3-led-5mm-red')
      .connect('vcc', ['V1.pos', 'R1.a'])
      .connect('a', ['R1.b', 'LED1.P1'])
      .ground(['V1.neg', 'LED1.P2'])
      .build();
    expect(codes(solveDc(hot).diagnostics)).toContain('ELEC_OVERCURRENT');
  });

  it('tanım bacak numarası/adı ile otomatik eşleme', () => {
    const definition: ComponentDefinition = {
      id: 'pc3-resistor-axial',
      name: 'Eksenel direnç',
      pins: [
        { id: 'lead-left', number: '1' },
        { id: 'lead-right', number: '2' },
      ],
      simulation: { modelId: 'resistor', parameters: { resistance: '2k2' } },
    };
    const project = new ProjectBuilder('auto-map')
      .define(definition)
      .add('V1', 'dc-voltage-source', { voltage: 11 })
      .add('R1', 'pc3-resistor-axial')
      .connect('n1', ['V1.pos', 'R1.lead-left'])
      .ground(['V1.neg', 'R1.lead-right'])
      .build();
    const solution = solveDc(project);
    expect(solution.i('R1', 'lead-left')).toBeCloseTo(11 / 2200, 14);
  });
});
