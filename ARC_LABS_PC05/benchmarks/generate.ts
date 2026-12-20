/**
 * Synthetic benchmark designs.
 *
 * A design is a grid of identical "stages" (five components each): an LED
 * driver made of a base resistor, an NPN transistor, a collector resistor, an
 * LED and a decoupling capacitor. Stages of a row are chained (the collector
 * of one stage drives the base resistor of the next), all stages share the
 * +5V and GND nets. Even stages use SMD parts, odd stages through-hole parts,
 * so both pad technologies, solder paste and drilling are exercised.
 *
 * The designs are generated with the same edit operations the editors use.
 */
import { ProjectBuilder } from '../src/integration/projectBuilder';
import { batch } from '../src/shared/commands';

export interface BenchDesign {
  builder: ProjectBuilder;
  components: number;
  stages: number;
  columns: number;
  rows: number;
  /** Milliseconds spent in the schematic edit operations (place + wire). */
  schematicMs: number;
  /** Average duration of the last 10 % of the schematic edit operations (edit latency at full size). */
  lateOperationMs: number;
  operations: number;
  placementMs: number;
}

const STAGE_W = 70;
const STAGE_H = 60;
const CELL_W = 17.78;
const CELL_H = 15.24;

export function stageCount(components: number): number {
  return Math.max(1, Math.round(components / 5));
}

export function generateBenchDesign(components: number, name = `Benchmark ${components}`): BenchDesign {
  const stages = stageCount(components);
  const columns = Math.ceil(Math.sqrt(stages));
  const rows = Math.ceil(stages / columns);
  const b = new ProjectBuilder(name, { idNamespace: `b${components}` });
  const sheet = b.project.schematic.sheets[0];
  if (sheet) {
    b.apply(
      batch('Sayfa boyutu', [{ type: 'schematic.sheet.update', sheetId: sheet.id, changes: { width: Math.max(297, columns * STAGE_W + 40), height: Math.max(210, rows * STAGE_H + 40) } }]),
    );
  }
  const durations: number[] = [];
  const op = (action: () => void): void => {
    const started = performance.now();
    action();
    durations.push(performance.now() - started);
  };

  const schematicStarted = performance.now();
  for (let index = 0; index < stages; index += 1) {
    const column = index % columns;
    const row = Math.floor(index / columns);
    const x = 30 + column * STAGE_W;
    const y = 40 + row * STAGE_H;
    const smd = index % 2 === 0;
    const n = index + 1;
    const ra = `R${2 * n - 1}`;
    const rc = `R${2 * n}`;
    const q = `Q${n}`;
    const d = `D${n}`;
    const c = `C${n}`;
    op(() => b.place('resistor', ra, x, y, { value: '4.7k', footprintId: smd ? 'chip_0805' : 'r_axial_p10.16' }));
    op(() => b.place(smd ? 'bc847' : 'bc547', q, x + 22.5, y, { footprintId: smd ? 'sot23' : 'to92_wide_p2.54' }));
    op(() => b.place('led', d, x + 25, y - 17.5, { value: 'LED', rotation: 270, footprintId: smd ? 'led_0805' : 'led_3mm' }));
    op(() => b.place('resistor', rc, x + 10, y - 25, { value: '330', footprintId: smd ? 'chip_0805' : 'r_axial_p10.16' }));
    op(() => b.place('capacitor', c, x + 45, y - 5, { value: '100n', rotation: 270, footprintId: smd ? 'chip_0805' : 'c_disc_p2.54' }));
    // base, LED and collector connections
    op(() => b.wire(`${ra}.2`, `${q}.B`));
    op(() => b.wire(`${rc}.2`, `${d}.A`));
    op(() => b.wire(`${d}.K`, `${q}.C`));
    op(() => b.supply('+5V', `${rc}.1`, 0, -5));
    op(() => b.ground(`${q}.E`, 0, 5));
    op(() => b.supply('+5V', `${c}.1`, 0, -5));
    op(() => b.ground(`${c}.2`, 0, 5));
    if (column === 0) {
      // First stage of a row is driven from the supply.
      op(() => b.supply('+5V', `${ra}.1`, -5, -5, 'horizontal'));
    } else {
      // Chained from the collector of the previous stage: around the bottom of the previous stage.
      const previous = `Q${n - 1}`;
      const from = b.pin(`${previous}.C`);
      const to = b.pin(`${ra}.1`);
      op(() =>
        b.wire(`${previous}.C`, `${ra}.1`, {
          bends: [
            { x: from.x + 10, y: from.y },
            { x: from.x + 10, y: to.y + 15 },
            { x: to.x - 5, y: to.y + 15 },
            { x: to.x - 5, y: to.y },
          ],
        }),
      );
    }
  }
  const schematicMs = performance.now() - schematicStarted;
  const tail = durations.slice(Math.floor(durations.length * 0.9));
  const lateOperationMs = tail.reduce((sum, value) => sum + value, 0) / Math.max(1, tail.length);

  // -- PCB placement ---------------------------------------------------------------
  const placementStarted = performance.now();
  const width = columns * CELL_W + 10.16;
  const height = rows * CELL_H + 10.16;
  b.board(Number(width.toFixed(2)), Number(height.toFixed(2)));
  for (let index = 0; index < stages; index += 1) {
    const column = index % columns;
    const row = Math.floor(index / columns);
    const x = 5.08 + column * CELL_W;
    const y = 5.08 + row * CELL_H;
    const smd = index % 2 === 0;
    const n = index + 1;
    if (smd) {
      b.footprint(`R${2 * n - 1}`, x + 2.54, y + 3.81);
      b.footprint(`Q${n}`, x + 7.62, y + 3.81);
      b.footprint(`R${2 * n}`, x + 2.54, y + 8.89);
      b.footprint(`D${n}`, x + 7.62, y + 8.89);
      b.footprint(`C${n}`, x + 12.7, y + 6.35, 90);
    } else {
      b.footprint(`R${2 * n - 1}`, x + 6.35, y + 2.54);
      b.footprint(`Q${n}`, x + 3.81, y + 7.62);
      b.footprint(`R${2 * n}`, x + 6.35, y + 12.7);
      b.footprint(`D${n}`, x + 10.16, y + 7.62);
      b.footprint(`C${n}`, x + 15.24, y + 7.62, 90);
    }
  }
  const placementMs = performance.now() - placementStarted;
  return { builder: b, components: b.project.components.length, stages, columns, rows, schematicMs, lateOperationMs, operations: durations.length, placementMs };
}
