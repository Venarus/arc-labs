/**
 * Integration example for PC 1 – a minimal HOST that owns the project state and
 * drives @notreda/pcb-schematic in controlled mode, without a user interface.
 *
 * In the NOTREDA Labs application every import below comes from
 * '@notreda/pcb-schematic'; inside this repository it points at the sources.
 *
 *   npx tsx docs/integration/controlled-host.ts          (prints the report)
 *
 * tests/integration-examples.test.ts runs both functions and checks their
 * reports, so this file cannot drift away from the real API.
 *
 * Nothing here was run against @notreda/core, @notreda/engine3d,
 * @notreda/components or @notreda/simulation; `HostStore` only stands in for
 * the store of the core application.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  applyCommand,
  commandScope,
  computeSyncPlan,
  createPcbSchematicModule,
  createSequentialIdGenerator,
  deleteItems,
  generateNetlist,
  mergeWorkspaceConnectivity,
  ModuleError,
  resolveInsideDirectory,
  setBoardRectangle,
  setFootprintPlacement,
  updateComponent,
  type EditCommand,
  type Project,
  type Selection,
} from '../../src/index';

/** Stand-in for the project store of @notreda/core: the only place where the project changes. */
class HostStore {
  project: Project;
  private readonly undoStack: EditCommand[] = [];
  private readonly redoStack: EditCommand[] = [];

  constructor(project: Project) {
    this.project = project;
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  /** Applies a command and remembers its exact inverse for undo. */
  apply(command: EditCommand): Project {
    const result = applyCommand(this.project, command);
    this.undoStack.push(result.inverse);
    this.redoStack.length = 0;
    this.project = result.project;
    return this.project;
  }

  undo(): Project {
    return this.step(this.undoStack, this.redoStack);
  }

  redo(): Project {
    return this.step(this.redoStack, this.undoStack);
  }

  /** Applies the newest command of `from`; its inverse becomes the newest command of `to`. */
  private step(from: EditCommand[], to: EditCommand[]): Project {
    const command = from.pop();
    if (command) {
      const result = applyCommand(this.project, command);
      to.push(result.inverse);
      this.project = result.project;
    }
    return this.project;
  }
}

export interface ControlledHostReport {
  loadNotes: string[];
  rejectedSnapshot: { ok: boolean; issues: number; errorEvents: string[] };
  erc: { errors: number; warnings: number };
  simulationNetlist: { components: number; nets: number; groundNet: string | null; analysis: string };
  valueAfterEdit: string;
  valueAfterHostUndo: string;
  valueAfterHostRedo: string;
  historyRequests: string[];
  commandScopes: string[];
  selectionEvents: number;
  syncPlan: { changes: string[]; destructive: boolean };
  unroutedBeforeRouting: number;
  autoroute: { status: string; routed: number; failed: number; progressEvents: number };
  drc: { errors: number; warnings: number; unrouted: number };
  export: { status: string; files: string[]; blockers: string[]; savedTo: string[]; unsafeNameRefused: boolean };
  destructiveReview: {
    plannedChanges: string[];
    footprintsAfterUnreviewedApply: number;
    footprintsAfterAcceptedApply: number;
    tracksBefore: number;
    tracksAfterAcceptedApply: number;
  };
  disposedCallRefused: boolean;
}

/**
 * The whole life cycle PC 1 has to implement: load a snapshot, apply the
 * commands the module emits, hand the new snapshot back, run the checks, route,
 * export and dispose.
 *
 * @param snapshot        a project snapshot (here: an example project without its PCB)
 * @param outputDirectory where the manufacturing files are written (optional)
 */
export async function runControlledHostExample(snapshot: unknown, outputDirectory?: string): Promise<ControlledHostReport> {
  // 1. Create the module. A browser or Electron host also passes `workerFactory`
  //    (see INTEGRATION_GUIDE.md); without it the engines run on this thread.
  const module = createPcbSchematicModule({ mode: 'controlled', locale: 'tr' });

  // 2. Load the snapshot. It is validated; missing documents are created.
  const loaded = module.loadProject(snapshot);
  if (!loaded.ok) {
    throw new ModuleError('INVALID_DOCUMENT', 'The example snapshot was rejected', loaded.issues);
  }
  // The adapter repaired the snapshot (it created the missing PCB document), so
  // the host adopts the repaired snapshot as its state.
  const host = new HostStore(module.getProject());

  // 3. Wire the events. In controlled mode the module never changes the project
  //    itself: every edit arrives here as a command.
  const commandScopes: string[] = [];
  const errorEvents: string[] = [];
  const selections: Selection[] = [];
  module.on('command', (command) => {
    const scope = commandScope(command); // which parts of the project the command touches
    commandScopes.push(
      Object.entries(scope)
        .filter(([, touched]) => touched)
        .map(([name]) => name)
        .join('+'),
    );
    host.apply(command);
    module.loadProject(host.project); // hand the new snapshot back
    module.setHistoryState({ canUndo: host.canUndo, canRedo: host.canRedo }); // enables the undo buttons of the editors
  });
  // Undo / redo is the host's: Ctrl+Z inside an editor arrives here as a request.
  const historyRequests: string[] = [];
  module.on('history', ({ action }) => {
    historyRequests.push(action);
    module.loadProject(action === 'undo' ? host.undo() : host.redo());
    module.setHistoryState({ canUndo: host.canUndo, canRedo: host.canRedo });
  });
  module.on('error', (error) => errorEvents.push(error.code));
  module.on('selection', (selection) => selections.push(selection)); // forward to the 3D workspace

  // An invalid snapshot is refused and changes nothing.
  const rejected = module.loadProject({ schemaVersion: '9.9.9', id: 'x', name: 'x' });
  const rejectedSnapshot = { ok: rejected.ok, issues: rejected.issues.length, errorEvents: [...errorEvents] };

  // 4. Electrical rule check and the netlist for the simulation engine (PC 4).
  const erc = module.runErc();
  const request = module.createSimulationRequest({ type: 'dc_operating_point' });
  const netlist = module.generateNetlist('simulation');

  // 5. An edit: the same operation builder the properties panel uses.
  const resistor = host.project.components.find((component) => component.reference === 'R1');
  if (!resistor) {
    throw new Error('The example project has no R1');
  }
  module.dispatch(updateComponent(module.getProject(), module.schematicContext(), { componentId: resistor.id, changes: { value: '470' } }));
  const valueAfterEdit = module.getProject().components.find((component) => component.id === resistor.id)?.value ?? '';
  // What the undo button (or Ctrl+Z) of an editor does: it asks the host.
  const valueOfResistor = (): string => module.getProject().components.find((component) => component.id === resistor.id)?.value ?? '';
  module.undo();
  const valueAfterHostUndo = valueOfResistor();
  module.redo();
  const valueAfterHostRedo = valueOfResistor();
  module.undo();

  // Selection made elsewhere (for example in the 3D workspace) is shared through the module.
  module.setSelection({ componentIds: [resistor.id], netIds: [], items: [] });

  // 6. Schematic -> PCB: board outline, then the reviewed update.
  module.dispatch(setBoardRectangle(module.getProject(), 0, 0, 36, 22));
  const plan = module.computeSyncPlan();
  module.applySyncPlan(plan); // applies the non-destructive changes only
  const placements: Record<string, { x: number; y: number; rotation: number }> = {
    J1: { x: 7.62, y: 11.43, rotation: 270 },
    R1: { x: 20.32, y: 6.35, rotation: 0 },
    D1: { x: 29.21, y: 15.24, rotation: 0 },
  };
  for (const [reference, placement] of Object.entries(placements)) {
    const project = module.getProject();
    const component = project.components.find((entry) => entry.reference === reference);
    const footprint = project.pcb.footprints.find((entry) => entry.componentId === component?.id);
    if (!footprint) {
      throw new Error(`The PCB update did not create a footprint for ${reference}`);
    }
    module.dispatch(setFootprintPlacement(project, module.pcbContext(), { id: footprint.id, changes: placement }).command);
  }
  const unroutedBeforeRouting = module.getRatsnest().length;

  // 7. Automatic routing: the result is only applied when the host says so.
  let progressEvents = 0;
  const routing = module.autoRoute({}, () => {
    progressEvents += 1;
  });
  const routed = await routing.promise; // routing.cancel() / module.cancelAutoRoute() stop it early
  module.applyAutoroute(routed);

  // 8. Design rule check (in a worker when a workerFactory was given).
  const drc = await module.runDrc().promise;

  // 9. Manufacturing export. The files only have relative names; the host
  //    decides where they go and resolves every name inside that folder.
  const pack = await module.exportManufacturing({ creationDate: '2026-12-02T00:00:00Z' }).promise;
  const savedTo: string[] = [];
  if (outputDirectory) {
    mkdirSync(outputDirectory, { recursive: true });
    for (const file of pack.files) {
      const target = resolveInsideDirectory(outputDirectory, file.name, sep as '/' | '\\');
      writeFileSync(target, file.content, 'utf8');
      savedTo.push(target);
    }
    if (pack.zip) {
      const target = resolveInsideDirectory(outputDirectory, pack.zipName, sep as '/' | '\\');
      writeFileSync(target, pack.zip);
      savedTo.push(target);
    }
  }
  let unsafeNameRefused = false;
  try {
    resolveInsideDirectory(outputDirectory ?? 'out', '../outside.txt');
  } catch (error) {
    unsafeNameRefused = error instanceof ModuleError && error.code === 'UNSAFE_PATH';
  }

  // 10. A destructive schematic change: the LED is deleted from the schematic.
  const sheet = module.getSchematicDocument().sheets[0];
  const led = module.getProject().components.find((component) => component.reference === 'D1');
  const ledSymbol = sheet?.symbols.find((symbol) => symbol.componentId === led?.id);
  if (!sheet || !ledSymbol) {
    throw new Error('The example schematic has no LED symbol');
  }
  const tracksBefore = module.getPcbDocument().tracks.length;
  module.dispatch(deleteItems(module.getProject(), module.schematicContext(), { sheetId: sheet.id, items: [{ kind: 'symbol', id: ledSymbol.id }] }).command);
  const review = module.computeSyncPlan();
  // Without explicit acceptance nothing is removed from the board.
  module.applySyncPlan(review);
  const footprintsAfterUnreviewedApply = module.getPcbDocument().footprints.length;
  // The host shows `review.changes` to the user and passes the accepted ids.
  const accepted = new Set(review.changes.filter((change) => change.destructive).map((change) => change.id));
  module.applySyncPlan(review, { acceptedChangeIds: accepted });
  const footprintsAfterAcceptedApply = module.getPcbDocument().footprints.length;
  const tracksAfterAcceptedApply = module.getPcbDocument().tracks.length;

  // 11. Release everything: workers, listeners, running jobs.
  module.dispose();
  let disposedCallRefused = false;
  try {
    module.dispatch({ type: 'project.rename', name: 'after dispose' });
  } catch (error) {
    disposedCallRefused = error instanceof ModuleError && error.code === 'DISPOSED';
  }

  return {
    loadNotes: loaded.notes,
    rejectedSnapshot,
    erc: { errors: erc.errorCount, warnings: erc.warningCount },
    simulationNetlist: {
      components: netlist.components.length,
      nets: netlist.nets.length,
      groundNet: netlist.nets.find((net) => net.id === netlist.groundNetId)?.name ?? null,
      analysis: request.analysis.type,
    },
    valueAfterEdit,
    valueAfterHostUndo,
    valueAfterHostRedo,
    historyRequests,
    commandScopes,
    selectionEvents: selections.length,
    syncPlan: { changes: plan.changes.map((change) => change.type), destructive: plan.hasDestructive },
    unroutedBeforeRouting,
    autoroute: { status: routed.status, routed: routed.stats.routedCount, failed: routed.stats.failedCount, progressEvents },
    drc: { errors: drc.errorCount, warnings: drc.warningCount, unrouted: drc.unroutedCount },
    export: {
      status: pack.report.status,
      files: pack.files.map((file) => file.name),
      blockers: pack.report.blockers,
      savedTo,
      unsafeNameRefused,
    },
    destructiveReview: {
      plannedChanges: review.changes.map((change) => `${change.type}${change.destructive ? ' (destructive)' : ''}`),
      footprintsAfterUnreviewedApply,
      footprintsAfterAcceptedApply,
      tracksBefore,
      tracksAfterAcceptedApply,
    },
    disposedCallRefused,
  };
}

export interface BreadboardReport {
  netsBefore: number;
  netsAfter: number;
  resistorAndLedShareANet: boolean;
  pcbNetlistComponents: string[];
  excludedFromPcb: string[];
  footprintsPlanned: string[];
}

/**
 * Connectivity that comes from the 3D workspace (PC 2): parts plugged into a
 * breadboard and a jumper wire. The breadboard rows and the jumper are folded
 * into plain nets; the breadboard and the jumper never become footprints.
 *
 * The breadboard definition below is a stand-in. The real one, with the real
 * row map in `internalConnections`, belongs to @notreda/components (PC 3).
 */
export function runBreadboardExample(snapshot: Project): BreadboardReport {
  const module = createPcbSchematicModule({ mode: 'controlled' });
  module.registerComponentDefinition({
    id: 'breadboard',
    name: { tr: 'Breadboard', en: 'Breadboard' },
    category: 'prototyping',
    role: 'prototyping',
    referencePrefix: 'BB',
    pins: [],
    internalConnections: [
      ['A1', 'B1', 'C1'],
      ['A2', 'B2', 'C2'],
    ],
  });
  const resistor = snapshot.components.find((component) => component.reference === 'R1');
  const led = snapshot.components.find((component) => component.reference === 'D1');
  if (!resistor || !led) {
    throw new Error('The example project needs R1 and D1');
  }
  // Workspace state: R1.2 is plugged into row 1, D1.A into row 2 and a jumper joins the two rows.
  const workspace: Project = {
    ...snapshot,
    components: [
      ...snapshot.components,
      { id: 'bb1', definitionId: 'breadboard', reference: 'BB1', value: '' },
      { id: 'jw1', definitionId: 'jumper_wire', reference: 'JW1', value: '' },
    ],
    nets: [
      ...snapshot.nets.filter((net) => !net.pins.some((pin) => pin.componentId === resistor.id && pin.pinId === '2')),
      { id: 'n_row1', name: 'N$row1', pins: [{ componentId: resistor.id, pinId: '2' }, { componentId: 'bb1', pinId: 'A1' }] },
      { id: 'n_row2', name: 'N$row2', pins: [{ componentId: led.id, pinId: 'A' }, { componentId: 'bb1', pinId: 'B2' }] },
    ],
    wires: [{ id: 'w1', from: { componentId: 'bb1', pinId: 'C1' }, to: { componentId: 'bb1', pinId: 'C2' } }],
  };
  const nets = mergeWorkspaceConnectivity(workspace, module.symbols, createSequentialIdGenerator('merged'));
  const merged: Project = { ...workspace, nets };
  const shared = nets.find((net) => net.pins.some((pin) => pin.componentId === resistor.id && pin.pinId === '2'));
  const netlist = generateNetlist(merged, module.symbols, 'pcb');
  const plan = computeSyncPlan({ ...merged, pcb: { ...merged.pcb, footprints: [], tracks: [], vias: [], zones: [] } }, module.pcbContext());
  module.dispose();
  return {
    netsBefore: workspace.nets.length,
    netsAfter: nets.length,
    resistorAndLedShareANet: shared?.pins.some((pin) => pin.componentId === led.id && pin.pinId === 'A') ?? false,
    pcbNetlistComponents: netlist.components.map((component) => component.reference).sort(),
    excludedFromPcb: netlist.excluded.map((entry) => `${entry.reference}:${entry.reason}`).sort(),
    footprintsPlanned: plan.changes.flatMap((change) => (change.type === 'add_footprint' ? [`${change.reference}:${change.footprintId}`] : [])).sort(),
  };
}

/** Loads the committed LED example; `withoutPcb` drops its board so the example starts from the schematic. */
export function loadExampleSnapshot(withoutPcb: boolean): Project {
  const here = dirname(fileURLToPath(import.meta.url));
  const file = resolve(here, '..', '..', 'examples', 'led-resistor', 'project.json');
  const project = JSON.parse(readFileSync(file, 'utf8')) as Project;
  if (!withoutPcb) {
    return project;
  }
  const { pcb: _board, ...rest } = project;
  return rest as Project;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const output = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'dist', 'integration-example-output');
  const report = await runControlledHostExample(loadExampleSnapshot(true), output);
  console.log(JSON.stringify({ controlledHost: report, breadboard: runBreadboardExample(loadExampleSnapshot(false)) }, null, 2));
}
