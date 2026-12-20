/**
 * Survey of the educational circuit library across the workspaces (developer tool, not shipped):
 * every stored circuit is opened the way the application opens it, its schematic is drawn from its
 * nets and its board is made with the automatic steps of the PCB workspace. Prints one line per
 * circuit and a summary. The cross-module test tests/integration/circuit-library.test.ts runs the
 * same survey and requires every circuit to be clean.
 *
 *   node scripts/run-ts-module.mjs education/src/survey.ts [--detail] [--out file.json] [--dump folder] [id ...]
 *
 *   --detail   prints the transfer plan and the statistics of the router
 *   --fit-before / --fit-after   sets the board to the size of its content before / after the routing
 *   --out      writes the rows as JSON
 *   --dump     writes the routed board of every surveyed circuit as JSON (for a picture of it)
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { CircuitLibraryStore } from '../../apps/desktop/src/main/services/circuitLibraryStore';
import { isClean, surveyCircuit, type CircuitSurvey } from '../../tests/support/circuitSurvey';
import { workspaceRoot } from '../../tests/support/library';

export async function main(argv: string[]): Promise<number> {
  const valueOf = (flag: string): { index: number; value: string | undefined } => {
    const index = argv.indexOf(flag);
    return { index, value: index >= 0 ? argv[index + 1] : undefined };
  };
  const out = valueOf('--out');
  const dump = valueOf('--dump');
  const detail = argv.includes('--detail');
  const fitBoard = argv.includes('--fit-before') ? 'before-routing' : argv.includes('--fit-after') ? 'after-routing' : undefined;
  const only = argv.filter((argument, index) => !argument.startsWith('--') && (out.index < 0 || index !== out.index + 1) && (dump.index < 0 || index !== dump.index + 1));

  const store = new CircuitLibraryStore(path.join(workspaceRoot, 'education', 'library'));
  const index = await store.index();
  const rows: (CircuitSurvey | { id: string; error: string })[] = [];
  let clean = 0;
  for (const entry of index.circuits) {
    if (only.length > 0 && !only.includes(entry.id)) continue;
    try {
      const row = await surveyCircuit(store, entry, {
        ...(fitBoard ? { fitBoard } : {}),
        ...(detail ? { log: (line: string) => console.log(`      ${line}`) } : {}),
        ...(dump.value
          ? {
              onBoard: (board) => {
                const { project, pads, failed } = board;
                writeFileSync(
                  path.join(dump.value as string, `${entry.id}.json`),
                  JSON.stringify({ pcb: project.pcb, nets: project.nets, components: project.components.map((component) => ({ id: component.id, reference: component.reference })), pads, failed }),
                  'utf8',
                );
              },
            }
          : {}),
      });
      rows.push(row);
      const flags = [
        row.drawing.length > 0 ? `drawing:${row.drawing.length}` : '',
        row.symbols !== row.parts ? `symbols:${row.symbols}/${row.parts}` : '',
        row.footprints !== row.parts ? `footprints:${row.footprints}/${row.parts}` : '',
        row.pending > 0 ? `pending:${row.pending}` : '',
        row.unplaced > 0 ? `unplaced:${row.unplaced}` : '',
        row.routing !== '-' && !row.routing.startsWith('complete') ? `routing:${row.routing}` : '',
        row.drc.length > 0 ? `drc:${row.drc.length}` : '',
        row.notices.length > 0 ? `notices:${row.notices.length}` : '',
      ].filter(Boolean);
      if (isClean(row)) clean += 1;
      console.log(`${isClean(row) ? 'ok   ' : 'CHECK'} ${row.id}: ${row.parts} parts, ${row.symbols} symbols, ${row.footprints} footprints, ${row.routing}, ${row.seconds.toFixed(1)} s ${flags.join(' ')}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      rows.push({ id: entry.id, error: message });
      console.log(`ERROR ${entry.id}: ${message}`);
    }
  }
  if (out.value) writeFileSync(out.value, JSON.stringify(rows, null, 1), 'utf8');
  console.log(`[survey] ${rows.length} circuits, ${clean} clean`);
  return clean === rows.length ? 0 : 1;
}
