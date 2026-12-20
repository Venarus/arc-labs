/**
 * Public module API (@notreda/pcb-schematic), the engine client and the worker protocol.
 *
 * The fake worker below behaves like src/workers/engine.worker.ts and copies every
 * message with structuredClone, exactly as a real Worker boundary does.
 */
import { describe, expect, it } from 'vitest';
import { createDefaultFootprintLibrary } from '../src/footprints/registry';
import { createPcbSchematicModule, syncNetsFromSchematic, type ModuleOptions, type PcbSchematicModule } from '../src/integration/module';
import { placeComponent } from '../src/schematic/operations';
import { applyCommand } from '../src/shared/applyCommand';
import { batch, type EditCommand } from '../src/shared/commands';
import { CancelledError, ModuleError, createTaskContext, isCancelledError, type CancellationHandle } from '../src/shared/errors';
import { createSequentialIdGenerator } from '../src/shared/ids';
import type { Project, Selection } from '../src/shared/types';
import { boxUnit, definePart } from '../src/symbols/builders';
import { createDefaultSymbolLibrary } from '../src/symbols/registry';
import { EngineClient, type EngineProgress, type WorkerFactory, type WorkerLike } from '../src/workers/client';
import { EMPTY_LIBRARY_PAYLOAD, type EngineRequest, type EngineResponse } from '../src/workers/protocol';
import { librariesFromPayload, runEngineTask } from '../src/workers/runTask';
import { ledCircuit } from './helpers';

class FakeWorker implements WorkerLike {
  onmessage: ((event: { data: EngineResponse }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  terminated = false;
  readonly received: EngineRequest[] = [];
  private readonly running = new Map<number, CancellationHandle>();

  postMessage(message: EngineRequest): void {
    if (this.terminated) {
      throw new Error('postMessage on a terminated worker');
    }
    const request = structuredClone(message);
    this.received.push(request);
    if (request.type === 'cancel') {
      this.running.get(request.id)?.cancel();
      return;
    }
    const { id, kind, input, libraries } = request;
    const { context, handle } = createTaskContext({
      yieldIntervalMs: 1,
      onProgress: (done, total, phase) => {
        this.reply(phase === undefined ? { type: 'progress', id, done, total } : { type: 'progress', id, done, total, phase });
      },
    });
    this.running.set(id, handle);
    setTimeout(() => {
      runEngineTask(kind, input, librariesFromPayload(libraries), context)
        .then(
          (result) => this.reply({ type: 'result', id, result }),
          (error: unknown) =>
            this.reply({
              type: 'error',
              id,
              code: isCancelledError(error) ? 'CANCELLED' : 'WORKER_FAILED',
              message: error instanceof Error ? error.message : String(error),
            }),
        )
        .finally(() => this.running.delete(id));
    }, 0);
  }

  private reply(message: EngineResponse): void {
    if (!this.terminated) {
      this.onmessage?.({ data: structuredClone(message) });
    }
  }

  terminate(): void {
    this.terminated = true;
    for (const handle of this.running.values()) {
      handle.cancel();
    }
  }
}

/** Accepts messages and never answers – a worker stuck in a long synchronous computation. */
class SilentWorker implements WorkerLike {
  onmessage: ((event: { data: EngineResponse }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  terminated = false;
  readonly received: EngineRequest[] = [];

  postMessage(message: EngineRequest): void {
    this.received.push(message);
  }

  terminate(): void {
    this.terminated = true;
  }
}

class CrashingWorker extends SilentWorker {
  override postMessage(message: EngineRequest): void {
    super.postMessage(message);
    if (message.type === 'run') {
      setTimeout(() => this.onerror?.({ message: 'script error in worker' }), 0);
    }
  }
}

function fakeWorkers(): { factory: WorkerFactory; created: FakeWorker[] } {
  const created: FakeWorker[] = [];
  return {
    created,
    factory: () => {
      const worker = new FakeWorker();
      created.push(worker);
      return worker;
    },
  };
}

function engineClient(workerFactory?: WorkerFactory, terminateGraceMs = 40): EngineClient {
  const symbols = createDefaultSymbolLibrary();
  const footprints = createDefaultFootprintLibrary();
  return new EngineClient({
    workerFactory,
    getLibraries: () => ({ symbols, footprints }),
    getLibraryPayload: () => EMPTY_LIBRARY_PAYLOAD,
    terminateGraceMs,
  });
}

function standalone(options: ModuleOptions = {}): PcbSchematicModule {
  return createPcbSchematicModule({ project: ledCircuit().project, idGenerator: createSequentialIdGenerator('m'), ...options });
}

function rename(name: string): EditCommand {
  return batch('Projeyi yeniden adlandır', [{ type: 'project.rename', name }]);
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('the promise was expected to reject');
}

describe('module lifecycle and capability detection', () => {
  it('reports what it supports, including experimental and unsupported features', () => {
    const module = createPcbSchematicModule();
    const capabilities = module.getCapabilities();
    expect(module.schemaVersion).toBe('1.0.0');
    expect(capabilities.schemaVersion).toBe('1.0.0');
    expect(capabilities.moduleVersion).toBe(module.version);
    expect(capabilities).toMatchObject({ schematicEditor: true, pcbEditor: true, manualRouting: true, autoRouting: true, copperZones: true, workers: false });
    expect(capabilities.copperLayers).toEqual([1, 2, 4]);
    expect(capabilities.exports).toEqual(expect.arrayContaining(['gerber-x2', 'excellon-xnc', 'bom-csv', 'pick-place-csv', 'zip']));
    expect(capabilities.experimental).toEqual(expect.arrayContaining(['autorouter', 'copper-zones', 'four-layer-boards']));
    expect(capabilities.unsupported).toEqual(expect.arrayContaining(['blind-buried-vias', 'differential-pairs', 'hierarchical-sheets']));
    // WebGL is only known once a 3D viewer was mounted.
    expect(capabilities.viewer3d).toBeNull();
    module.reportWebgl(false);
    expect(module.getCapabilities().viewer3d).toBe(false);
    expect(module.locale).toBe('tr');
    expect(module.mode).toBe('standalone');
    // A fresh module has an empty, valid project.
    expect(module.getProject().components).toEqual([]);
    expect(module.getSchematicDocument().sheets).toHaveLength(1);
    expect(module.getPcbDocument().board.outline.length).toBeGreaterThanOrEqual(3);
    module.dispose();
  });

  it('loads valid snapshots and rejects invalid ones without touching the current project', () => {
    const module = createPcbSchematicModule();
    const projects: Project[] = [];
    const errors: ModuleError[] = [];
    module.on('project', (project) => projects.push(project));
    module.on('error', (error) => errors.push(error));
    const snapshot = JSON.parse(JSON.stringify(ledCircuit().project)) as Project;
    expect(module.loadProject(snapshot)).toMatchObject({ ok: true, issues: [] });
    expect(projects).toHaveLength(1);
    expect(module.getProject()).toEqual(snapshot);
    expect(module.getSchematicDocument()).toBe(module.getProject().schematic);
    expect(module.getPcbDocument()).toBe(module.getProject().pcb);

    const broken = JSON.parse(JSON.stringify(snapshot)) as Record<string, any>;
    broken.pcb.tracks = [{ id: 't', netId: 'n', layer: 'no_such_layer', width: -1, x1: 0, y1: 0, x2: 1, y2: 1 }];
    const result = module.loadProject(broken);
    expect(result.ok).toBe(false);
    expect(result.issues.length).toBeGreaterThan(0);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toBeInstanceOf(ModuleError);
    expect(errors[0]!.code).toBe('INVALID_DOCUMENT');
    expect(module.getProject()).toEqual(snapshot);
    expect(projects).toHaveLength(1);
    for (const garbage of [null, undefined, 42, 'project', [], { schemaVersion: '7.0.0' }]) {
      expect(module.loadProject(garbage).ok).toBe(false);
    }
    expect(module.getProject()).toEqual(snapshot);
    module.dispose();
  });

  it('applies commands itself in standalone mode, with undo and redo', () => {
    const module = standalone();
    const events: string[] = [];
    module.on('command', () => events.push('command'));
    module.on('project', (project) => events.push(`project:${project.name}`));
    expect(module.canUndo()).toBe(false);
    module.dispatch(rename('Bir'));
    module.dispatch(rename('İki'));
    expect(events).toEqual(['command', 'project:Bir', 'command', 'project:İki']);
    expect(module.getProject().name).toBe('İki');
    expect(module.canUndo()).toBe(true);
    expect(module.undo()).toBe(true);
    expect(module.getProject().name).toBe('Bir');
    expect(module.canRedo()).toBe(true);
    expect(module.redo()).toBe(true);
    expect(module.getProject().name).toBe('İki');
    expect(module.redo()).toBe(false);
    expect(module.undo()).toBe(true);
    expect(module.undo()).toBe(true);
    expect(module.undo()).toBe(false);
    expect(module.getProject().name).toBe('Test LED');
    // Empty batches are ignored and never reach the host.
    const before = events.length;
    module.dispatch(batch('boş', []));
    expect(events).toHaveLength(before);
    module.dispose();
  });

  it('only emits commands in controlled mode; the host stays the owner of the project', () => {
    const initial = ledCircuit().project;
    const module = createPcbSchematicModule({ mode: 'controlled', project: initial });
    const commands: EditCommand[] = [];
    const unsubscribe = module.on('command', (command) => commands.push(command));
    module.dispatch(rename('Ana uygulama'));
    expect(commands).toHaveLength(1);
    expect(module.getProject()).toBe(initial);
    expect(module.getProject().name).toBe('Test LED');
    expect(module.canUndo()).toBe(false);
    expect(module.undo()).toBe(false);
    // The host applies the command with its own reducer (here: the reference reducer) and sends the new snapshot.
    const next = applyCommand(initial, commands[0]!).project;
    expect(module.loadProject(next).ok).toBe(true);
    expect(module.getProject().name).toBe('Ana uygulama');
    // With an unchanged snapshot the module holds the very object the host passed.
    expect(module.getProject()).toBe(next);
    unsubscribe();
    module.dispatch(rename('Dinlenmiyor'));
    expect(commands).toHaveLength(1);
    module.dispose();
  });

  it('hands undo and redo requests to the host in controlled mode', () => {
    let hostProject = ledCircuit().project;
    const undoStack: EditCommand[] = [];
    const redoStack: EditCommand[] = [];
    const module = createPcbSchematicModule({ mode: 'controlled', project: hostProject });
    const availability: Array<{ canUndo: boolean; canRedo: boolean }> = [];
    const requests: string[] = [];
    const report = (): void => module.setHistoryState({ canUndo: undoStack.length > 0, canRedo: redoStack.length > 0 });
    module.on('historyState', (state) => availability.push(state));
    module.on('command', (command) => {
      const applied = applyCommand(hostProject, command);
      hostProject = applied.project;
      undoStack.push(applied.inverse);
      redoStack.length = 0;
      module.loadProject(hostProject);
      report();
    });
    module.on('history', ({ action }) => {
      requests.push(action);
      const [from, to] = action === 'undo' ? [undoStack, redoStack] : [redoStack, undoStack];
      const applied = applyCommand(hostProject, from.pop()!);
      hostProject = applied.project;
      to.push(applied.inverse);
      module.loadProject(hostProject);
      report();
    });
    // Nothing to undo yet: no request reaches the host.
    expect(module.canUndo()).toBe(false);
    expect(module.undo()).toBe(false);
    expect(module.redo()).toBe(false);
    expect(requests).toEqual([]);
    module.dispatch(rename('Yeni ad'));
    expect(module.getProject().name).toBe('Yeni ad');
    expect([module.canUndo(), module.canRedo()]).toEqual([true, false]);
    // The editors call module.undo(): the host does the work.
    expect(module.undo()).toBe(true);
    expect(module.getProject().name).toBe('Test LED');
    expect([module.canUndo(), module.canRedo()]).toEqual([false, true]);
    expect(module.redo()).toBe(true);
    expect(module.getProject().name).toBe('Yeni ad');
    expect(requests).toEqual(['undo', 'redo']);
    // One event per change of the availability, none for repeated reports.
    report();
    expect(availability).toEqual([
      { canUndo: true, canRedo: false },
      { canUndo: false, canRedo: true },
      { canUndo: true, canRedo: false },
    ]);
    module.dispose();
    expect(module.undo()).toBe(false);

    // Standalone mode keeps its own history and ignores the report.
    const own = standalone();
    own.setHistoryState({ canUndo: true, canRedo: true });
    expect([own.canUndo(), own.canRedo()]).toEqual([false, false]);
    own.dispose();
  });

  it('refuses invalid commands, reports them and keeps the project', () => {
    const module = standalone();
    const errors: ModuleError[] = [];
    module.on('error', (error) => errors.push(error));
    const before = module.getProject();
    const invalid = { type: 'component.remove', componentId: 'does-not-exist' } as unknown as EditCommand;
    expect(() => module.dispatch(invalid)).toThrowError(ModuleError);
    expect(errors).toHaveLength(1);
    expect(errors[0]!.code).toBe('INVALID_COMMAND');
    expect(module.getProject()).toBe(before);
    expect(module.canUndo()).toBe(false);
    module.dispose();
  });

  it('synchronises the selection with the host', () => {
    const module = standalone();
    const seen: Selection[] = [];
    module.on('selection', (selection) => seen.push(selection));
    expect(module.getSelection().items).toEqual([]);
    const componentId = module.getProject().components[0]!.id;
    const selection: Selection = { componentIds: [componentId], netIds: [], items: [] };
    module.setSelection(selection);
    expect(module.getSelection()).toBe(selection);
    expect(seen).toEqual([selection]);
    module.dispose();
  });

  it('cancels running jobs, clears listeners and rejects further use after dispose', async () => {
    const workers = fakeWorkers();
    const module = standalone({ workerFactory: workers.factory });
    let disposedEvents = 0;
    let projectEvents = 0;
    module.on('disposed', () => {
      disposedEvents += 1;
    });
    module.on('project', () => {
      projectEvents += 1;
    });
    const running = module.runDrc();
    module.dispose();
    module.dispose();
    expect(disposedEvents).toBe(1);
    const error = await rejection(running.promise);
    expect(error).toBeInstanceOf(ModuleError);
    expect(['DISPOSED', 'CANCELLED']).toContain((error as ModuleError).code);
    expect(workers.created.every((worker) => worker.terminated)).toBe(true);
    const calls: Array<() => unknown> = [
      () => module.dispatch(rename('x')),
      () => module.loadProject(ledCircuit().project),
      () => module.runDrc(),
      () => module.autoRoute(),
      () => module.refillZones(),
      () => module.exportManufacturing(),
      () => module.registerFootprint(createDefaultFootprintLibrary().get('dip8')!),
      () => module.registerSymbol(createDefaultSymbolLibrary().getSymbol('ne555')!),
    ];
    for (const call of calls) {
      let thrown: unknown = null;
      try {
        call();
      } catch (caught) {
        thrown = caught;
      }
      expect(thrown).toBeInstanceOf(ModuleError);
      expect((thrown as ModuleError).code).toBe('DISPOSED');
    }
    expect(projectEvents).toBe(0);
  });
});

describe('module engines', () => {
  it('generates netlists, simulation requests and Turkish ERC results from the current project', () => {
    const module = standalone();
    const netlist = module.generateNetlist();
    expect(netlist.components.map((component) => component.reference).sort()).toEqual(['D1', 'J1', 'R1']);
    expect(netlist.nets).toHaveLength(3);
    const request = module.createSimulationRequest({ type: 'dc_operating_point' });
    expect(request).toMatchObject({ schemaVersion: '1.0.0', projectId: module.getProject().id, analysis: { type: 'dc_operating_point' } });
    const erc = module.runErc();
    expect(erc.errorCount).toBe(0);
    // Remove the ground of the LED: the ERC of the module must notice it, in Turkish by default.
    const project = module.getProject();
    const ground = project.nets.find((net) => net.name === 'GND')!;
    const led = project.components.find((component) => component.reference === 'D1')!;
    const nets = project.nets.map((net) => (net === ground ? { ...net, pins: net.pins.filter((pin) => pin.componentId !== led.id) } : net));
    module.dispatch(batch('Bağlantıyı kopar', [{ type: 'nets.replace', nets }]));
    const after = module.runErc();
    expect(after.violations.length).toBeGreaterThan(0);
    module.locale = 'en';
    const english = module.runErc();
    expect(english.violations.map((violation) => violation.ruleId)).toEqual(after.violations.map((violation) => violation.ruleId));
    expect(english.violations[0]!.message).not.toBe(after.violations[0]!.message);
    module.dispose();
  });

  it('routes, checks and exports through jobs; routing results are applied explicitly', async () => {
    const module = standalone();
    expect(module.getRatsnest().length).toBeGreaterThan(0);
    const before = await module.runDrc().promise;
    expect(before.unroutedCount).toBe(module.getRatsnest().length);
    expect(before.violations.some((violation) => violation.ruleId === 'DRC_UNROUTED')).toBe(true);

    const progress: EngineProgress[] = [];
    const routed = await module.autoRoute({}, (event) => progress.push(event)).promise;
    expect(routed.status).toBe('complete');
    expect(routed.stats.routedCount).toBe(before.unroutedCount);
    // Nothing was applied yet.
    expect(module.getPcbDocument().tracks).toHaveLength(0);
    module.applyAutoroute(routed);
    expect(module.getPcbDocument().tracks.length).toBe(routed.tracks.length);
    expect(module.getRatsnest()).toHaveLength(0);
    const after = await module.runDrc().promise;
    expect(after.unroutedCount).toBe(0);
    expect(after.errorCount).toBe(0);
    // One undo removes the whole routing result.
    expect(module.undo()).toBe(true);
    expect(module.getPcbDocument().tracks).toHaveLength(0);
    expect(module.redo()).toBe(true);

    const exported = await module.exportManufacturing({ creationDate: '2026-01-01T00:00:00Z', zip: true }).promise;
    expect(exported.files.some((file) => file.kind === 'gerber')).toBe(true);
    expect(exported.files.some((file) => file.kind === 'drill')).toBe(true);
    expect(exported.zip).toBeInstanceOf(Uint8Array);
    expect(exported.report.routing.unroutedConnections).toBe(0);
    expect(exported.report.status).not.toBe('reviewed_by_user');
    module.dispose();
  });

  it('returns an explicit cancelled result for automatic routing and rejects cancelled checks', async () => {
    const module = standalone();
    const job = module.autoRoute();
    module.cancelAutoRoute();
    const result = await job.promise;
    expect(result.status).toBe('cancelled');
    expect(result.stats.routedCount).toBe(0);
    expect(result.failed.every((entry) => entry.reason === 'cancelled')).toBe(true);
    // A cancelled result contains no copper, so applying it changes nothing.
    module.applyAutoroute(result);
    expect(module.getPcbDocument().tracks).toHaveLength(0);
    expect(module.canUndo()).toBe(false);

    const drc = module.runDrc();
    drc.cancel();
    expect(await rejection(drc.promise)).toBeInstanceOf(CancelledError);
    module.dispose();
  });

  it('starting a new automatic routing run cancels the previous one', async () => {
    const module = standalone();
    const first = module.autoRoute();
    const second = module.autoRoute();
    const [firstResult, secondResult] = await Promise.all([first.promise, second.promise]);
    expect(firstResult.status).toBe('cancelled');
    expect(secondResult.status).toBe('complete');
    module.dispose();
  });

  it('stores regenerated zone fills only when the project did not change meanwhile', async () => {
    const builder = ledCircuit();
    builder.zone('GND', 'bottom_copper', [{ x: 1, y: 1 }, { x: 35, y: 1 }, { x: 35, y: 21 }, { x: 1, y: 21 }]);
    const module = createPcbSchematicModule({ project: builder.project });
    expect(module.zonesAreStale()).toBe(true);
    const outcome = await module.refillZones().promise;
    expect(Object.keys(outcome.fills)).toEqual([module.getPcbDocument().zones[0]!.id]);
    expect(module.getPcbDocument().zones[0]!.fill?.polygons.length).toBeGreaterThan(0);
    expect(module.zonesAreStale()).toBe(false);
    expect(module.canUndo()).toBe(true);

    // A fill computed for an older snapshot is discarded.
    module.undo();
    expect(module.zonesAreStale()).toBe(true);
    const stale = module.refillZones();
    module.dispatch(rename('Değişti'));
    await stale.promise;
    expect(module.getPcbDocument().zones[0]!.fill).toBeUndefined();
    module.dispose();
  });

  it('plans schematic to PCB updates and applies only what was accepted', () => {
    const module = standalone();
    expect(module.computeSyncPlan().upToDate).toBe(true);
    const sheetId = module.getSchematicDocument().sheets[0]!.id;
    const placed = placeComponent(module.getProject(), module.schematicContext(), { sheetId, definitionId: 'resistor', x: 150, y: 100, value: '10k' });
    module.dispatch(placed.command);
    const plan = module.computeSyncPlan();
    expect(plan.upToDate).toBe(false);
    expect(plan.changes).toHaveLength(1);
    expect(plan.changes[0]).toMatchObject({ type: 'add_footprint', destructive: false, reference: 'R2' });
    const footprints = module.getPcbDocument().footprints.length;
    module.applySyncPlan(plan);
    expect(module.getPcbDocument().footprints).toHaveLength(footprints + 1);
    expect(module.computeSyncPlan().upToDate).toBe(true);

    // Removing the component is destructive for the PCB: it is listed, but not applied by default.
    module.dispatch(batch('Bileşeni sil', [{ type: 'component.remove', componentId: placed.componentIds[0]! }]));
    syncNetsFromSchematic(module);
    const removal = module.computeSyncPlan();
    expect(removal.hasDestructive).toBe(true);
    const change = removal.changes.find((entry) => entry.type === 'remove_footprint')!;
    expect(change.destructive).toBe(true);
    module.applySyncPlan(removal);
    expect(module.getPcbDocument().footprints).toHaveLength(footprints + 1);
    module.applySyncPlan(removal, { acceptedChangeIds: new Set([change.id]) });
    expect(module.getPcbDocument().footprints).toHaveLength(footprints);
    module.dispose();
  });
});

describe('library registration', () => {
  const part = definePart({
    id: 'acme_sensor',
    name: { tr: 'ACME Algılayıcı', en: 'ACME Sensor' },
    category: 'sensor',
    prefix: 'U',
    footprints: ['acme_sip3'],
    units: [boxUnit({ left: [['1', 'VCC', 'power_in'], ['2', 'OUT', 'output'], ['3', 'GND', 'power_in']], label: 'ACME' })],
  });

  it('registers symbols, component definitions and custom footprints for editors and engines', async () => {
    const workers = fakeWorkers();
    const module = standalone({ workerFactory: workers.factory });
    const footprint = module.createCustomFootprint({ template: 'header', id: 'acme_sip3', name: 'ACME SIP-3', pins: 3, pitch: 2.54 });
    expect(footprint.verification.status).toBe('unverified');
    expect(module.footprints.has('acme_sip3')).toBe(true);
    module.registerSymbol(part.symbol);
    module.registerComponentDefinition(part.component, ['acme-sensor-v2']);
    expect(module.symbols.getSymbol('acme_sensor')?.name.tr).toBe('ACME Algılayıcı');
    expect(module.symbols.getComponentDefinition('acme-sensor-v2')?.id).toBe('acme_sensor');

    const sheetId = module.getSchematicDocument().sheets[0]!.id;
    const placed = placeComponent(module.getProject(), module.schematicContext(), { sheetId, definitionId: 'acme-sensor-v2', x: 150, y: 100 });
    module.dispatch(placed.command);
    const component = module.getProject().components.find((entry) => entry.id === placed.componentIds[0])!;
    expect(component.reference).toBe('U1');
    expect(component.footprintId).toBe('acme_sip3');
    module.applySyncPlan(module.computeSyncPlan());
    expect(module.getPcbDocument().footprints.some((instance) => instance.footprintId === 'acme_sip3')).toBe(true);

    // The worker receives the runtime registrations and can resolve the custom footprint.
    const drc = await module.runDrc().promise;
    expect(drc.violations.filter((violation) => violation.ruleId === 'DRC_INVALID_FOOTPRINT')).toEqual([]);
    // Control: a worker that never received the registration cannot resolve the footprint and says so.
    const uninformed = engineClient(fakeWorkers().factory);
    const blind = await uninformed.run('drc', { project: module.getProject(), options: {} }).promise;
    expect(blind.violations.filter((violation) => violation.ruleId === 'DRC_INVALID_FOOTPRINT')).toHaveLength(1);
    uninformed.dispose();
    const request = workers.created[0]!.received.find((message) => message.type === 'run');
    expect(request?.type === 'run' ? request.libraries.footprints.map((entry) => entry.id) : []).toEqual(['acme_sip3']);
    expect(request?.type === 'run' ? request.libraries.aliases : []).toEqual([{ alias: 'acme-sensor-v2', definitionId: 'acme_sensor' }]);
    const exported = await module.exportManufacturing().promise;
    expect(exported.report.footprints.unverified).toContain('acme_sip3');
    expect(exported.report.status).toBe('blocked');
    module.dispose();
  });

  it('rejects invalid definitions and leaves the libraries unchanged', () => {
    const module = standalone();
    const symbols = module.symbols.listSymbols().length;
    const footprints = module.footprints.list().length;
    expect(() => module.registerSymbol({ ...part.symbol, units: [] })).toThrowError(/Invalid symbol/);
    expect(() => module.registerSymbol({ ...part.symbol, id: '' })).toThrowError(/Invalid symbol/);
    const dip = createDefaultFootprintLibrary().get('dip8')!;
    expect(() => module.registerFootprint({ ...dip, id: 'bad', pads: [{ ...dip.pads[0]!, width: -1 }] })).toThrowError(/Invalid footprint/);
    expect(() => module.registerFootprint({ ...dip, id: 'bad', model: { path: '../../secret.glb' } })).toThrowError(/Invalid footprint/);
    expect(() => module.registerFootprint({ ...dip, id: 'bad', model: { path: 'C:/models/x.glb' } })).toThrowError(/Invalid footprint/);
    expect(() => module.registerComponentDefinition({ id: '' } as never)).toThrowError();
    expect(module.symbols.listSymbols()).toHaveLength(symbols);
    expect(module.footprints.list()).toHaveLength(footprints);
    module.dispose();
  });
});

describe('engine client and workers', () => {
  it('runs tasks in a worker, reuses it and gives the same answer as the calling thread', async () => {
    const workers = fakeWorkers();
    const engine = engineClient(workers.factory);
    expect(engine.usesWorkers).toBe(true);
    const project = ledCircuit().project;
    const first = await engine.run('drc', { project, options: {} }).promise;
    expect(engine.workerCount).toBe(1);
    const second = await engine.run('drc', { project, options: {} }).promise;
    expect(workers.created).toHaveLength(1);
    expect(second).toEqual(first);
    const inThread = engineClient();
    expect(inThread.usesWorkers).toBe(false);
    expect(await inThread.run('drc', { project, options: {} }).promise).toEqual(first);
    // Two jobs at the same time use two workers.
    const parallel = await Promise.all([engine.run('drc', { project, options: {} }).promise, engine.run('erc', { project, options: {} }).promise]);
    expect(parallel[0]).toEqual(first);
    expect(parallel[1].errorCount).toBe(0);
    expect(workers.created).toHaveLength(2);
    expect(engine.workerCount).toBe(2);
    engine.dispose();
    expect(engine.workerCount).toBe(0);
    expect(workers.created.every((worker) => worker.terminated)).toBe(true);
  });

  it('forwards progress and ignores messages of other jobs', async () => {
    const workers = fakeWorkers();
    const engine = engineClient(workers.factory);
    const project = ledCircuit().project;
    const progress: EngineProgress[] = [];
    const job = engine.run('drc', { project, options: {} }, (event) => progress.push(event));
    // A stale message with a foreign id must not settle the job.
    workers.created[0]!.onmessage?.({ data: { type: 'result', id: 9999, result: { bogus: true } as never } });
    const result = await job.promise;
    expect(result.checkedObjects).toBeGreaterThan(0);
    expect(progress.length).toBeGreaterThan(0);
    for (const event of progress) {
      expect(event.done).toBeLessThanOrEqual(event.total);
      expect(typeof event.phase).toBe('string');
    }
    engine.dispose();
  });

  it('cancels cooperatively and keeps the worker for the next job', async () => {
    const workers = fakeWorkers();
    const engine = engineClient(workers.factory, 2000);
    const project = ledCircuit().project;
    let job: ReturnType<typeof engine.run<'drc'>> | null = null;
    let progressEvents = 0;
    job = engine.run('drc', { project, options: {} }, () => {
      progressEvents += 1;
      // Cancel in the middle of the run, from inside a progress callback.
      job?.cancel();
    });
    const started = Date.now();
    expect(await rejection(job.promise)).toBeInstanceOf(CancelledError);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(progressEvents).toBeGreaterThan(0);
    expect(workers.created[0]!.received.map((message) => message.type)).toEqual(expect.arrayContaining(['run', 'cancel']));
    expect(workers.created[0]!.terminated).toBe(false);
    expect(engine.workerCount).toBe(1);
    const again = await engine.run('drc', { project, options: {} }).promise;
    expect(again.checkedObjects).toBeGreaterThan(0);
    expect(workers.created).toHaveLength(1);
    // Cancelling a finished job is harmless.
    job.cancel();
    engine.dispose();
  });

  it('terminates a worker that does not react to a cancel request', async () => {
    const silent: SilentWorker[] = [];
    const engine = engineClient(() => {
      const worker = new SilentWorker();
      silent.push(worker);
      return worker;
    }, 30);
    const job = engine.run('autoroute', { project: ledCircuit().project, options: {} });
    expect(engine.workerCount).toBe(1);
    const started = Date.now();
    job.cancel();
    expect(silent[0]!.terminated).toBe(false);
    const error = await rejection(job.promise);
    const elapsed = Date.now() - started;
    expect(error).toBeInstanceOf(CancelledError);
    expect(elapsed).toBeGreaterThanOrEqual(25);
    expect(elapsed).toBeLessThan(500);
    expect(silent[0]!.terminated).toBe(true);
    expect(silent[0]!.received.map((message) => message.type)).toEqual(['run', 'cancel']);
    expect(engine.workerCount).toBe(0);
    // The next job gets a fresh worker.
    void engine.run('autoroute', { project: ledCircuit().project, options: {} }).promise.catch(() => undefined);
    expect(silent).toHaveLength(2);
    engine.dispose();
    expect(silent[1]!.terminated).toBe(true);
  });

  it('reports worker failures and does not reuse a crashed worker', async () => {
    const crashed: CrashingWorker[] = [];
    const engine = engineClient(() => {
      const worker = new CrashingWorker();
      crashed.push(worker);
      return worker;
    });
    const error = await rejection(engine.run('drc', { project: ledCircuit().project, options: {} }).promise);
    expect(error).toBeInstanceOf(ModuleError);
    expect((error as ModuleError).code).toBe('WORKER_FAILED');
    expect((error as ModuleError).message).toMatch(/script error/);
    expect(crashed[0]!.terminated).toBe(true);
    expect(engine.workerCount).toBe(0);

    // An engine error inside a healthy worker is reported the same way, and the worker survives.
    const workers = fakeWorkers();
    const healthy = engineClient(workers.factory);
    const failure = await rejection(healthy.run('export', { project: { broken: true } as never, settings: {} }).promise);
    expect(failure).toBeInstanceOf(ModuleError);
    expect((failure as ModuleError).code).toBe('WORKER_FAILED');
    expect(workers.created[0]!.terminated).toBe(false);
    expect(healthy.workerCount).toBe(1);
    healthy.dispose();
    engine.dispose();
  });

  it('falls back to the calling thread when no worker can be created', async () => {
    let attempts = 0;
    const engine = engineClient(() => {
      attempts += 1;
      throw new Error('Workers are blocked by the content security policy');
    });
    expect(engine.usesWorkers).toBe(true);
    const result = await engine.run('drc', { project: ledCircuit().project, options: {} }).promise;
    expect(result.checkedObjects).toBeGreaterThan(0);
    expect(engine.workersUnavailable).toBe(true);
    expect(engine.usesWorkers).toBe(false);
    await engine.run('erc', { project: ledCircuit().project, options: {} }).promise;
    expect(attempts).toBe(1);
    expect(engine.workerCount).toBe(0);
    engine.dispose();
  });

  it('rejects pending and later jobs after dispose', async () => {
    const silent: SilentWorker[] = [];
    const engine = engineClient(() => {
      const worker = new SilentWorker();
      silent.push(worker);
      return worker;
    });
    const pending = engine.run('drc', { project: ledCircuit().project, options: {} });
    engine.dispose();
    const error = await rejection(pending.promise);
    expect((error as ModuleError).code).toBe('DISPOSED');
    expect(silent[0]!.terminated).toBe(true);
    expect(engine.workerCount).toBe(0);
    const later = await rejection(engine.run('drc', { project: ledCircuit().project, options: {} }).promise);
    expect((later as ModuleError).code).toBe('DISPOSED');
    expect(silent).toHaveLength(1);
  });
});
