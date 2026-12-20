/**
 * The registrations a worker task receives: what its project refers to, not the whole catalogue
 * a host registered.
 */
import { describe, expect, it } from 'vitest';
import { createEmptyProject, createPcbSchematicModule, placeComponent, SymbolLibrary, boxUnit, type SymbolDefinition } from '../src/index';
import { createSequentialIdGenerator } from '../src/shared/ids';
import type { EngineRequest, EngineResponse, LibraryPayload } from '../src/workers/protocol';
import { scopeLibraryPayload } from '../src/workers/protocol';
import type { WorkerLike } from '../src/workers/client';
import { librariesFromPayload, runEngineTask } from '../src/workers/runTask';
import { NULL_TASK_CONTEXT } from '../src/shared/errors';

function part(index: number): { symbol: SymbolDefinition; footprintId: string } {
  const id = `catalogue.part-${index}`;
  return {
    footprintId: `catalogue.fp-${index}`,
    symbol: {
      id: `sym.${id}`,
      componentDefinitionId: id,
      name: { tr: `Parça ${index}`, en: `Part ${index}` },
      category: 'ic',
      referencePrefix: 'U',
      units: [boxUnit({ left: [['1', 'a', 'passive']], right: [['2', 'b', 'passive']], label: `P${index}` })],
      parameters: [],
      defaultValue: '',
      keywords: [],
      verification: { status: 'generic', sources: [] },
    },
  };
}

/** A worker that runs the task with exactly the libraries it was sent, like the real one. */
function recordingWorker(received: LibraryPayload[]): WorkerLike {
  const worker: WorkerLike = {
    onmessage: null,
    onerror: null,
    terminate: () => undefined,
    postMessage(message: EngineRequest) {
      if (message.type !== 'run') return;
      received.push(message.libraries);
      void runEngineTask(message.kind, message.input, librariesFromPayload(message.libraries), NULL_TASK_CONTEXT).then(
        (result) => worker.onmessage?.({ data: { type: 'result', id: message.id, result } as EngineResponse }),
        (error: unknown) => worker.onmessage?.({ data: { type: 'error', id: message.id, code: 'FAILED', message: String(error) } }),
      );
    },
  };
  return worker;
}

describe('library payload of a worker task', () => {
  it('carries the parts of the project and leaves the rest of a large catalogue behind', async () => {
    const received: LibraryPayload[] = [];
    const module = createPcbSchematicModule({
      mode: 'standalone',
      symbols: new SymbolLibrary(),
      idGenerator: createSequentialIdGenerator('lp'),
      workerFactory: () => recordingWorker(received),
    });
    // A host registers its whole catalogue: 600 parts, each with a land pattern of its own.
    for (let index = 0; index < 600; index += 1) {
      const { symbol, footprintId } = part(index);
      module.createCustomFootprint({ template: 'header', id: footprintId, name: `FP ${index}`, pins: 2, pitch: 2.54 });
      module.registerSymbol(symbol);
      module.registerComponentDefinition(
        { id: symbol.componentDefinitionId, name: symbol.name, category: 'ic', role: 'part', referencePrefix: 'U', pins: symbol.units[0]!.pins.map((pin) => ({ id: pin.id, name: pin.name, number: pin.number, electricalType: pin.electricalType })), symbolId: symbol.id, footprintIds: [footprintId], defaultFootprintId: footprintId },
        index === 7 ? ['catalogue.alias-7'] : [],
      );
    }
    const sheetId = module.getSchematicDocument().sheets[0]!.id;
    for (const [index, x] of [
      [7, 100],
      [42, 140],
    ] as const) {
      module.dispatch(placeComponent(module.getProject(), module.schematicContext(), { sheetId, definitionId: `catalogue.part-${index}`, x, y: 100 }).command);
    }
    module.applySyncPlan(module.computeSyncPlan());
    expect(module.getPcbDocument().footprints).toHaveLength(2);

    const drc = await module.runDrc().promise;
    // The worker resolved both footprints: it was given what the board needs.
    expect(drc.violations.filter((violation) => violation.ruleId === 'DRC_INVALID_FOOTPRINT')).toEqual([]);
    expect(received).toHaveLength(1);
    expect(received[0]?.components.map((entry) => entry.id).sort()).toEqual(['catalogue.part-42', 'catalogue.part-7']);
    expect(received[0]?.symbols.map((entry) => entry.id).sort()).toEqual(['sym.catalogue.part-42', 'sym.catalogue.part-7']);
    expect(received[0]?.footprints.map((entry) => entry.id).sort()).toEqual(['catalogue.fp-42', 'catalogue.fp-7']);
    expect(received[0]?.aliases).toEqual([{ alias: 'catalogue.alias-7', definitionId: 'catalogue.part-7' }]);

    // The manufacturing export runs on the same narrowed libraries and still lists both parts.
    const exported = await module.exportManufacturing().promise;
    expect(exported.report.components.placed).toBe(2);
    expect(received[1]?.footprints).toHaveLength(2);
    module.dispose();
  });

  it('keeps a footprint the board uses although no component names it', () => {
    const project = createEmptyProject(createSequentialIdGenerator('lp'));
    const payload: LibraryPayload = {
      symbols: [part(1).symbol, part(2).symbol],
      components: [],
      aliases: [],
      footprints: [
        { id: 'used', name: { tr: 'a', en: 'a' } } as never,
        { id: 'unused', name: { tr: 'b', en: 'b' } } as never,
      ],
    };
    const board = { ...project, pcb: { ...project.pcb, footprints: [{ id: 'f1', footprintId: 'used' } as never] } };
    const scoped = scopeLibraryPayload(payload, board);
    expect(scoped.footprints.map((entry) => entry.id)).toEqual(['used']);
    expect(scoped.symbols).toEqual([]);
    // An empty project needs nothing.
    expect(scopeLibraryPayload(payload, project)).toEqual({ symbols: [], components: [], aliases: [], footprints: [] });
  });
});
