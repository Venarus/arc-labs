import { describe, expect, it } from 'vitest';
import { ProjectBuilder } from '../src/integration/projectBuilder';

describe('end-to-end smoke test', () => {
  it('builds, routes, checks and exports a small LED circuit', async () => {
    const b = new ProjectBuilder('LED Devresi', { idNamespace: 'smoke' });
    b.place('battery', 'BT1', 50, 60);
    b.place('resistor', 'R1', 80, 40, { value: '330' });
    b.place('led', 'D1', 110, 40);
    b.wire('BT1.POS', 'R1.1', { first: 'vertical' });
    b.wire('R1.2', 'D1.A');
    b.wire('D1.K', { x: 125, y: 75 }, { first: 'horizontal' });
    b.wire({ x: 125, y: 75 }, 'BT1.NEG', { bends: [{ x: 50, y: 75 }] });
    b.ground({ x: 125, y: 75 }, 0, 5);

    expect(b.project.nets.map((net) => `${net.name}:${net.pins.length}`).sort()).toEqual(['GND:2', 'N$1:2', 'N$2:2']);
    expect(b.net('GND').pins).toHaveLength(2);

    // A battery has no PCB package: the ERC asks for a decision instead of inventing a footprint.
    const erc = b.erc();
    expect(erc.errorCount).toBe(0);
    expect(erc.violations.map((violation) => violation.ruleId)).toEqual(['ERC_MISSING_FOOTPRINT']);
    expect(erc.violations[0]!.message).toContain('PCB ayak izi bulunamadı');

    // The user decides to wire the battery through a screw terminal.
    b.apply({ type: 'component.update', componentId: b.component('BT1').id, changes: { footprintId: 'screw_terminal_1x02_p5.08', padMap: { '1': 'POS', '2': 'NEG' } } });
    expect(b.erc().violations).toEqual([]);
    b.board(40, 25);
    b.footprint('BT1', 8.89, 12.7, 90);
    b.footprint('R1', 21.59, 7.62);
    b.footprint('D1', 31.75, 16.51);
    const routed = await b.autoroute();
    expect(routed.status).toBe('complete');
    expect(routed.stats).toMatchObject({ connections: 3, routedCount: 3, failedCount: 0 });
    expect(routed.failed).toEqual([]);

    const drc = b.drc();
    expect(drc.unroutedCount).toBe(0);
    expect(drc.violations).toEqual([]);

    const pack = b.export({ creationDate: '2026-12-02T00:00:00Z' });
    expect(pack.files.map((file) => file.name.replace('LED_Devresi', ''))).toEqual([
      '.GTL',
      '.GBL',
      '.GTS',
      '.GTO',
      '.GBS',
      '.GBO',
      '.GKO',
      '-PTH.DRL',
      '-BOM.csv',
      '-PickPlace.csv',
      '-report.json',
      '-rapor.txt',
    ]);
    expect(pack.report.validation.allFilesPassed).toBe(true);
    // Verified footprints, routed, no rule violation: nothing blocks the package. It still waits for the review of the user.
    expect(pack.report.blockers).toEqual([]);
    expect(pack.report.status).toBe('not_reviewed');
    expect(pack.zip && pack.zip.length).toBeGreaterThan(500);
  });
});
