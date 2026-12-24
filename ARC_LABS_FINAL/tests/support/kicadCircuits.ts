/** Finished boards of small circuits, made with the automatic steps, and their KiCad files. */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Project } from '@notreda/shared';
import { exportKicad, updateComponent, type KicadExport, type Project as EdaProject } from '@notreda/pcb-schematic';
import { createEdaBench } from './eda';
import { Lab } from './lab';
import { workspaceRoot } from './library';

export interface KicadCase {
  id: string;
  eda: EdaProject;
  result: KicadExport;
}

/** Opens a circuit of the library, lets the application draw, place and route it, and writes it for KiCad. */
export async function kicadCase(id: string): Promise<KicadCase> {
  const lab = await Lab.create(id, { expansions: true });
  lab.session.load(JSON.parse(readFileSync(path.join(workspaceRoot, 'education/library/projects', `${id}.json`), 'utf8')) as Project);
  const bench = createEdaBench(lab);
  try {
    bench.project();
    for (const change of bench.module.computeSyncPlan().changes) {
      if (change.type !== 'decision_required') continue;
      bench.module.dispatch(
        updateComponent(bench.project(), bench.module.schematicContext(), {
          componentId: change.componentId,
          changes: change.recommended ? { footprintId: change.recommended, pcbPolicy: 'include' } : { pcbPolicy: 'exclude' },
        }),
      );
    }
    bench.module.applySyncPlan(bench.module.computeSyncPlan());
    bench.module.autoPlace();
    const routed = await bench.module.autoRoute({}).promise;
    bench.module.applyAutoroute(routed);
    const eda = bench.project();
    return { id, eda, result: exportKicad(eda, bench.module.footprints, bench.module.symbols) };
  } finally {
    bench.dispose();
  }
}
