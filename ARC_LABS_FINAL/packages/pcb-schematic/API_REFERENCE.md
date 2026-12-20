# API reference

Public surface of `@notreda/pcb-schematic` 0.3.0 (`MODULE_VERSION`). Types are generated into `dist/types` by `npm run build`.
Everything not listed here is internal.

| Entry point | File | Peer dependencies |
| --- | --- | --- |
| `@notreda/pcb-schematic` | `dist/index.js` | — |
| `@notreda/pcb-schematic/react` | `dist/react.js` | `react`, `react-dom`; `three` only when a 3D viewer is mounted (it is behind a dynamic `import()`, tested) |
| `@notreda/pcb-schematic/viewer3d` | `dist/viewer3d.js` | `three` |
| `@notreda/pcb-schematic/workers/engine.worker` | `dist/workers/engine.worker.js` | — |
| `@notreda/pcb-schematic/style.css` | `dist/style.css` | — |
| `@notreda/pcb-schematic/contracts/*` | `contracts/*.schema.json` | — |

## 1. Module instance

```ts
import { createPcbSchematicModule } from '@notreda/pcb-schematic';

const module = createPcbSchematicModule({
  mode: 'controlled',          // 'controlled' (host owns the project) | 'standalone' (default)
  locale: 'tr',                // default 'tr'
  project,                     // optional initial snapshot (not validated; use loadProject for untrusted data)
  idGenerator,                 // optional (prefix: string) => string
  workerFactory,               // optional () => WorkerLike, see section 7; without it engines run on the calling thread
});
```

### Properties

| Member | Description |
| --- | --- |
| `version`, `schemaVersion` | `"0.3.0"`, `"1.0.0"` |
| `mode` | `'controlled'` or `'standalone'` |
| `symbols: SymbolLibrary` | Symbols, component definitions and aliases (built-in + registered). `symbols.revision` changes with every registration and `symbols.subscribe(listener)` reports it, so a view that lists the library notices parts registered later (since 0.3.0) |
| `footprints: FootprintLibrary` | Footprints (built-in + registered) |
| `idGenerator` | Generator used for new objects |
| `locale` (writable) | Language of ERC / DRC / export messages produced through the module |

### Methods

| Method | Returns | Notes |
| --- | --- | --- |
| `getCapabilities()` | `ModuleCapabilities` | See section 1.1 |
| `loadProject(snapshot: unknown)` | `{ ok, issues, notes }` | Adapts and validates; on failure nothing changes and `error` is emitted |
| `getProject()`, `getSchematicDocument()`, `getPcbDocument()` | current snapshot / documents | Never mutate them |
| `registerSymbol(definition)` | — | Throws `Error("Invalid symbol …")` for a malformed definition |
| `registerComponentDefinition(definition, aliases?)` | — | Aliases make other definition ids resolve to this one |
| `registerFootprint(definition)` | — | Throws `Error("Invalid footprint …")` |
| `createCustomFootprint(params)` | `FootprintDefinition` | Templates `dip`, `soic`, `header`, `chip`, `two_pin_tht`; always `unverified` |
| `getSelection()`, `setSelection(selection)` | `Selection` | Shared selection; emits `selection` |
| `dispatch(command)` | — | Emits `command`; applies it in standalone mode; throws `ModuleError('INVALID_COMMAND')` for an invalid command |
| `undo()`, `redo()`, `canUndo()`, `canRedo()` | `boolean` | Standalone mode: the module's own history. Controlled mode: `undo()` / `redo()` emit a `history` request for the host (only while the host reported that it can) |
| `setHistoryState({ canUndo, canRedo })` | — | Controlled mode: the host reports its undo / redo availability; enables the toolbar buttons and shortcuts of the editors. Ignored in standalone mode |
| `on(event, listener)` | unsubscribe function | Events: section 1.2 |
| `generateNetlist(purpose?)` | `Netlist` | `'simulation'`, `'pcb'` or `'full'` (default) |
| `createSimulationRequest(analysis?)` | `SimulationRequest` | Netlist with purpose `simulation` |
| `runErc(options?)` | `ErcResult` | Synchronous; `disabledRules`, `locale`, `maxViolations` |
| `runDrc(options?, onProgress?)` | `EngineJob<DrcResult>` | Worker when available |
| `getRatsnest()` | `RatsnestLine[]` | Unrouted connections |
| `computeSyncPlan()` | `SyncPlan` | Differences between schematic and PCB |
| `applySyncPlan(plan, options?)` | — | Dispatches the accepted part; destructive changes only when listed in `acceptedChangeIds`. Nothing is dispatched when nothing was accepted. The board is marked as synchronised (`pcb.sync`, `pcbNeedsSync`) only when no change was left out |
| `autoPlace(options?)` | `AutoPlaceResult` | Places the footprints that wait next to the board (or `options.ids`) near what they connect to; a rectangular board grows when they do not fit (`growBoard`, default true; `spacing`, default 2.54 mm). One undoable command. `placed`, `unplaced`, `skipped` (locked or with tracks attached), `board` (the new size when it grew) |
| `fitBoard(options?)` | `FitBoardResult` | Sets a rectangular board to the smallest whole-millimetre rectangle that holds its footprints (courtyards + `margin`, default 1.27 mm), copper (edge rule), holes, cutouts and silkscreen. Moves nothing; one undoable command; dispatches nothing when `reason` is `unchanged`, `empty` or `not_rectangle`. `board`, `previous`, `waiting` (footprints next to the board, not counted). Zone fills go stale |
| `autoRoute(options?, onProgress?)` | `EngineJob<AutorouteResult>` | The result is **not** applied |
| `cancelAutoRoute()` | — | The job resolves with `status: 'cancelled'` |
| `applyAutoroute(result)` | — | Dispatches one undoable command with the routed copper |
| `refillZones(onProgress?)` | `EngineJob<ZoneFillOutcome>` | Stores the fills unless the project changed meanwhile |
| `zonesAreStale()` | `boolean` | |
| `exportManufacturing(settings?)` | `EngineJob<ManufacturingPackage>` | See `MANUFACTURING_EXPORT_GUIDE.md` |
| `schematicContext()`, `pcbContext()` | contexts for the operation builders | Section 3 |
| `dispose()` | — | Cancels jobs, terminates workers, clears listeners, emits `disposed`; later calls throw `ModuleError('DISPOSED')` |

`EngineJob<T>` is `{ promise: Promise<T>; cancel(): void }`. A cancelled DRC, zone fill or export rejects with
`CancelledError`; a cancelled automatic routing run **resolves** with the connections it finished and
`status: 'cancelled'`.

### 1.1 Capabilities

```json
{
  "schemaVersion": "1.0.0",
  "moduleVersion": "0.1.0",
  "schematicEditor": true,
  "pcbEditor": true,
  "viewer3d": null,
  "workers": false,
  "copperLayers": [1, 2, 4],
  "manualRouting": true,
  "autoRouting": true,
  "copperZones": true,
  "multiSheet": true,
  "exports": ["gerber-x2", "excellon-xnc", "bom-csv", "pick-place-csv", "zip", "netlist-json"],
  "experimental": ["autorouter", "copper-zones", "four-layer-boards", "spice-text-netlist", "custom-footprint-templates"],
  "unsupported": ["blind-buried-vias", "differential-pairs", "length-tuning", "hierarchical-sheets", "push-and-shove-routing", "arc-tracks"]
}
```

`viewer3d` is `null` until a 3D viewer was mounted, then `true` or `false` (WebGL probe). `workers` is `true` when a
`workerFactory` was given and could create a worker.

### 1.2 Events

| Event | Payload | When |
| --- | --- | --- |
| `command` | `EditCommand` | The user (or an API call) made an edit. In controlled mode the host must apply it |
| `project` | `Project` | The snapshot changed (`loadProject`, standalone command, undo, redo) |
| `selection` | `Selection` | `setSelection` |
| `history` | `{ action: 'undo' \| 'redo' }` | Controlled mode: the user asked for undo / redo inside an editor; the host performs it and loads the snapshot |
| `historyState` | `{ canUndo, canRedo }` | Controlled mode: the availability reported with `setHistoryState` changed |
| `error` | `ModuleError` | Rejected snapshot or command |
| `disposed` | `undefined` | `dispose()` |

### 1.3 Errors

`ModuleError` (`code`, `message`, `details?`). Codes: `INVALID_DOCUMENT`, `UNSUPPORTED_SCHEMA_VERSION`,
`UNKNOWN_SYMBOL`, `UNKNOWN_FOOTPRINT`, `UNKNOWN_COMPONENT`, `INVALID_COMMAND`, `LIMIT_EXCEEDED`, `CANCELLED`
(`CancelledError`, test with `isCancelledError`), `WORKER_FAILED`, `WEBGL_UNAVAILABLE`, `UNSAFE_PATH`,
`EXPORT_FAILED`, `DISPOSED`.

## 2. Mounting views

```ts
import '@notreda/pcb-schematic/style.css';
import { mountSchematicEditor, mountPcbEditor, mountPcb3DViewer, mountDesignCheck, mountManufacturingExport } from '@notreda/pcb-schematic/react';
```

| Function | Options | Mounts |
| --- | --- | --- |
| `mountSchematicEditor(module, element, options?)` | `locale`, `className`, `focus`, `onSave` | "Şematik Tasarım": toolbar, symbol library, canvas, properties, live ERC, netlist |
| `mountPcbEditor(module, element, options?)` | `locale`, `className`, `focus` | "PCB Tasarımı": layout editor, layers, routing, zones, schematic update, DRC |
| `mountPcb3DViewer(module, element, options?)` | `locale`, `className`, `resolveModelUrl`, `quality` | "3D PCB Görünümü" |
| `mountDesignCheck(module, element, options?)` | `locale`, `className`, `autoRun`, `onNavigate` | "Tasarım Kontrolü": ERC and DRC lists |
| `mountManufacturingExport(module, element, options?)` | `locale`, `className`, `onSave` | "Üretim Dosyaları" |

Each returns `{ update(options), unmount() }`. `unmount()` releases the DOM, canvases, the WebGL context, timers
and every module listener (tested).

- `focus: { token, x, y, sheetId? }` brings a document position into view; a new `token` repeats the request.
- `onNavigate({ workspace: 'schematic' | 'pcb', focus, violation })` is called when the user clicks a finding.
- `onSave({ name, mimeType, content })` stores a file; the default is a browser download (`downloadInBrowser`).
  A desktop host should pass its own implementation and validate the name with `resolveInsideDirectory`.
- `resolveModelUrl(slot)` returns the URL of a GLB for a footprint instance or `null` for the placeholder body
  (`slot: ModelSlot` = `{ footprintInstanceId, definition, instance, anchor, placeholder }`; the types `ModelSlot`
  and `ViewerQuality` are exported from the React entry as well).
- Runnable host examples: `docs/integration/controlled-host.ts` (headless) and `docs/integration/react-host.tsx`
  (React); both are executed by the test suite. See `INTEGRATION_GUIDE.md`.

### React components

For hosts that render React themselves the same workspaces are components:
`SchematicWorkspace`, `PcbWorkspace`, `Viewer3DWorkspace`, `DesignCheckWorkspace`, `ManufacturingWorkspace`
(props: `module`, `locale?`, `className?` plus the options above).

Building blocks: `SchematicEditor`, `PcbEditor`, `Pcb3DViewer` (controlled components: project in, commands out),
`SymbolLibraryPanel` (lists at most 200 rows at once and counts the rest; search and category narrow the
list), `SchematicProperties`, `PcbProperties`, `LayerPanel`, `ViolationList`, `SyncPanel`,
`ExportPanel`, `NetlistPanel`, `CanvasStage`, the controllers `SchematicController` and `PcbController`, hooks
`useModuleProject`, `useModuleSelection`, `useModuleHistory`, `useStatusMessage`, selection helpers
`schematicItemsOf`, `pcbItemsOf`, `selectionFromSchematic`, `selectionFromPcb`, and the small UI kit
(`Icon`, `ToolButton`, `Panel`, `Field`, `SelectField`, `CheckField`, `Badge`, `useTranslator`).

Keyboard shortcuts of the editors (also shown in the Turkish tooltips): schematic `V` select, `W` wire,
`J` junction, `L` label, `G` ground, `P` supply, `T` text, `N` no-connect, `R` rotate, `X` mirror, `Ctrl+D`
duplicate, `Del` delete, `Ctrl+Z` / `Ctrl+Y` undo / redo, `Ctrl+C` / `Ctrl+X` / `Ctrl+V` copy / cut / paste,
`Ctrl+A` select all, `F` fit, `Enter` finish a wire, `Backspace` remove the last wire corner, `Esc` cancel.
Pan: middle button, right button drag or Space + drag; zoom: wheel.

## 3. Operations (headless)

Operation builders are pure: they take a project and return an `EditCommand` (and what they created). Dispatch the
command through the module or apply it with `applyCommand`.

Schematic (`context = module.schematicContext()`): `placeComponent`, `placePowerPort`, `placeLabel`, `placeText`,
`placeJunction`, `addWire`, `reshapeWire`, `toggleNoConnect`, `moveItems`, `transformItems` (rotate / mirror),
`deleteItems`, `copyItems`, `pasteClipboard`, `duplicateItems`, `updateComponent`, `updateLabel`,
`updatePowerPort`, `updateText`, `addSheet`, `removeSheet`, `withNetSync`, `findAttachment`, `nextReference`.

PCB (`context = module.pcbContext()`): `setBoardOutline`, `setBoardRectangle`, `setBoardThickness`, `addCutout`,
`setDesignRules`, `setStackup`, `placeFootprint`, `movePcbItems`, `rotateFootprints`, `flipFootprints`,
`setFootprintPlacement`, `alignFootprints`, `addCopper` (tracks and vias of a finished route), `addVia`,
`setTrackWidth`, `moveTrackEnd`, `addZone`, `updateZone`, `addHole`, `addPcbText`, `updatePcbText`,
`addGraphicLine`, `deletePcbItems`, `duplicatePcbItems`, `buildAutorouteCommand`, `buildZoneFillCommand`.

Manual routing without the UI: `findRouteStart`, `RouteSession` (`preview`, `addCorner`, `addVia` — which also
switches the layer —, `undoStep`, `setWidth`, `toggleCorner`, `result`), `routeCorner`, `checkTrack`, `checkVia`.

## 4. Engines (headless)

| Function | Purpose |
| --- | --- |
| `analyzeSchematic(project, symbols)` | Connected groups of a schematic from explicit references |
| `deriveNets(project, symbols, idGenerator)` | Nets implied by the schematic with stable ids and names |
| `mergeWorkspaceConnectivity(project, symbols)` | Folds jumper wires and breadboard-internal connections into nets |
| `generateNetlist(project, symbols, purpose)` | Structured netlist; `toSpiceText(netlist)` gives an experimental SPICE-like listing |
| `runErc(project, symbols, options)` | Electrical rule check |
| `flattenPcb(project, footprints, symbols)` | Exact copper geometry in integer nanometres |
| `analyzeCopper(flat, clearanceNm)`, `copperConnectivity(flat)` | Copper islands, near pairs, ratsnest |
| `runDrc(...)`, `runDrcAsync(..., context)` | Design rule check |
| `autoroute(project, footprints, symbols, options, context)` | Automatic routing (result only). Connections are routed from short to long; connections of the same length in the order of their places on the board, so the same board is always routed the same way whatever identifiers its footprints carry. Among ways of the same cost the outer side with fewer surface-mount pads is taken first (the top side when there are none). `options`: `netIds`, `layers`, `trackWidth`, `viaDiameter`, `viaDrill`, `allowVias`, `viaCost` (grid steps, default 20), `gridMm` (default 0.254), `passes` (1–3, default 2), `maxExpansionsPerConnection` (default: twice the number of grid nodes on all layers, at least 600 000) |
| `autoPlaceFootprints(project, context, options)`, `footprintsOffBoard(project, context)` | Automatic placement (command and what it did); the footprints that wait next to the board |
| `fitBoardToContent(project, context, options)` | The command that fits a rectangular board to its content, and the sizes before and after (see `fitBoard`) |
| `fillZones(...)`, `fillZonesSync(...)`, `hasStaleZones(...)`, `zoneInputHash(...)` | Copper zones |
| `computeSyncPlan`, `applySyncPlan`, `pcbNeedsSync` | Schematic → PCB update |
| `exportManufacturing(project, footprints, symbols, settings)` | Manufacturing package; `reportToText(report, locale)` |
| `buildBom`, `bomToCsv`, `buildPlacement`, `placementToCsv`, `buildExcellon`, `collectDrills`, `GerberWriter` | Individual exporters |
| `exportSchematicDrawing(project, symbols, options)` | Vector drawing of the schematic: one SVG page per sheet (paper `A4`/`A3`/`A2`/`Letter`/`Tabloid`/`auto`, orientation, margin, scale `fit` or paper mm per sheet mm, colour or monochrome, frame and title block). Drawn by the editor's renderer into an `SvgCanvas` with a print theme. An `auto` page is as large as the drawing at its scale needs, at least 60 × 40 mm inside the margins. A monochrome page holds black and white only (no grey, nothing translucent) |
| `exportPcbDrawing(project, footprints, symbols, options)` | Vector drawing of the board: chosen layers (one SVG group each, the far side first), view from the bottom (`mirror`), scale (1:1 for a print of the true size; a scale that does not fit is reduced and reported in `warnings`), drill table (same holes as `collectDrills`), scale bar, pad numbers. Copper zones of the drawn layers are drawn from fills that are up to date: stale or missing fills are computed on a copy, as `exportManufacturing` does, and `warnings` says so; the project given is never changed. In monochrome the fill of a zone and the openings of mask and paste are solid (the polygons of the Gerber regions) and the outline of a zone is left out; in colour they are tints and the outline is dashed, as in the editor |
| `describeDrawing(project, footprints, symbols, locale)`, `drillTable(flat)`, `scaleLabel(scale, locale)` | What can be drawn (sheets, layers of the stackup, board size, holes); the rows of the drill table |
| `SvgCanvas`, `parseColor`, `parseFont`, `escapeXml`, `svgNumber` | A Canvas 2D context that writes SVG (paths in page units, text kept as text, transparent paint left out) |
| `verifyGerber(text)`, `verifyExcellon(text)` | Structural re-verification of generated files |
| `validateProject`, `parseProjectJson`, `serializeProject` | Document validation and canonical JSON |
| `validateSymbolDefinition`, `validateFootprintDefinition` | Library validation |
| `isSafeRelativeName`, `resolveInsideDirectory`, `isPortableAssetPath`, `sanitizeFileStem` | Path safety |

Geometry and units: `mmToNm`, `nmToMm`, `quantizeMm`, `inchToMm`, `milToMm`, `mmToMeters`, `metersToMm`,
`normalizeDegrees`, `sinCosDeg`, `formatMm`, `formatNmAsMm`, `formatEngineering`, `parseEngineering`,
`symbolToSheet`, `sheetToSymbol`, `footprintToBoard`, `boardToFootprint`, `padRotationOnBoard`,
`documentToScreen`, `screenToDocument`, `zoomAt`, `fitView`, `pcbToWorld`, `worldToPcb`, `modelPlacement`,
`modelPointToWorld`, `pcbToFabNm`, shape constructors `circleShape`, `rectShape`, `ovalShape`, `capsuleShape`,
`shapeDistance`, `shapeClosest`, `shapeToPolygon`, `pointInPolygon`, `polygonSignedArea`, `polygonAreaMm2`,
`outlineProblems`, `rectangleOutline`, `strokeText`, `strokeTextWidth`.

Libraries: `createDefaultSymbolLibrary`, `SymbolLibrary`, `BUILTIN_PARTS`, `definePart`, `boxUnit`, `gateUnit`,
`opampUnit`, `powerUnit`, `pin`, `placedPins`, `createDefaultFootprintLibrary`, `FootprintLibrary`,
`BUILTIN_FOOTPRINTS`, `createCustomFootprint`, `pinIdForPad`.

Layers: `LAYERS`, `LAYER_ORDER`, `COPPER_ORDER`, `SUPPORTED_STACKUPS`, `layersForStackup`, `isSupportedStackup`,
`copperLayerBit`, `stackupMask`, `defaultLayerViewState`, `TWO_LAYER_STACKUP`, `FOUR_LAYER_STACKUP`,
`DEFAULT_DESIGN_RULES`.

Localisation: `translate(key, params?, locale?)`, `createTranslator(locale)`, `registerLocale(code, messages)`,
`availableLocales()`.

Other: `createProjectStore`, `createEmptyProject`, `createEmptyPcb`, `createEmptySchematic`, `createSheet`,
`applyCommand`, `applyCommands`, `batch`, `flattenCommand`, `commandScope`, `isEmptyCommand`, `EngineClient`,
`createTaskContext`, `NULL_TASK_CONTEXT`, `randomIdGenerator`, `createSequentialIdGenerator`, `stableStringify`,
`hashString`, `LIMITS`, `MODULE_VERSION`, `SCHEMA_VERSION`, `DARK_THEME`.

## 5. Result types (summary)

```ts
interface ErcViolation { id; ruleId; severity: 'error' | 'warning'; message; messageKey; params; objects: CheckObjectRef[]; location?: { sheetId, x, y } }
interface ErcResult    { violations; errorCount; warningCount; disclaimer }

interface DrcViolation { id; ruleId; severity; message; messageKey; params; objects; layer?; location?: { x, y } /* mm */; actual?; required? /* mm */ }
interface DrcResult    { violations; errorCount; warningCount; unroutedCount; checkedObjects; disclaimer }

interface AutorouteResult {
  status: 'complete' | 'partial' | 'failed' | 'cancelled' | 'nothing_to_route';
  routed: RoutedConnection[]; failed: FailedConnection[];        // failed[].reason: no_path | start_blocked | target_blocked |
  tracks: NewTrack[]; vias: NewVia[];                             //   expansion_limit | validation_failed | cancelled | no_routing_layer
  stats: { connections, routedCount, failedCount, totalLengthMm, viaCount, expansions, elapsedMs, gridMm, cells, passes };
}

interface Netlist {
  schemaVersion: '1.0.0'; format: 'notreda-netlist'; purpose: 'simulation' | 'pcb' | 'full';
  projectId; projectName;
  components: Array<{ id, reference, value, definitionId, category, role, footprintId, parameters, pins: Array<{ pinId, name, number, electricalType, netId }> }>;
  nets: Array<{ id, name, kind, nodes: Array<{ componentId, reference, pinId, pinNumber }> }>;
  unconnectedPins: PinReference[]; groundNetId: Id | null;
  excluded: Array<{ componentId, reference, reason: 'prototyping' | 'unknown_definition' | 'virtual' | 'excluded_by_user' | 'no_footprint' }>;
}

interface SyncPlan { changes: SyncChange[]; excluded; hasDestructive; upToDate; pendingDecisions; fingerprint }
// SyncChange.type: add_footprint | remove_footprint | replace_footprint | remove_copper | detach_zone | decision_required

interface ManufacturingPackage { files: ExportFile[]; report: ExportReport; zip?: Uint8Array; zipName: string; drc: DrcResult }
```

A stable `id` identifies the same finding between two runs of a check, so a host can keep UI state per finding.

## 6. 3D viewer (without React)

```ts
import { buildPcbScene, Pcb3DView, attachModel, isWebglAvailable } from '@notreda/pcb-schematic/viewer3d';

if (isWebglAvailable()) {
  const view = new Pcb3DView(container, { quality: 'medium', resolveModelUrl: (slot) => urlFor(slot.definition.id) });
  const flat = flattenPcb(project, footprints, symbols);
  await view.setContent(buildPcbScene(project, flat, footprints, { quality: 'medium' }));  // resolves with the number of GLB models loaded
  view.setView('top');            // 'top' | 'bottom' | 'isometric' | 'front'
  view.setProjection('orthographic');
  // … later
  view.dispose();
}
```

`buildPcbScene` returns `{ group, slots, stats, bounds, dispose }`. `slots` lists one anchor per footprint instance
(positioned and rotated for the footprint); `attachModel(slot, gltfScene)` scales a model from metres, applies the
optional `FootprintDefinition.model` offset / rotation / scale and removes the placeholder.

## 7. Workers

```ts
// Vite (verified by `npm run test:consumer`): the worker entry of the package becomes its own chunk.
import EngineWorker from '@notreda/pcb-schematic/workers/engine.worker?worker';
import { createPcbSchematicModule, type WorkerLike } from '@notreda/pcb-schematic';

const module = createPcbSchematicModule({
  workerFactory: () => new EngineWorker() as unknown as WorkerLike,
});
```

- DRC, automatic routing, zone filling and the manufacturing export run in the worker; ERC and the netlist are
  fast enough to run synchronously.
- The worker is an ES module (`{ type: 'module' }`; in Vite set `worker: { format: 'es' }`). Without a bundler,
  serve `dist/workers/engine.worker.js` together with `dist/chunks/` and create it with
  `new Worker(url, { type: 'module' })`.
- A Content-Security-Policy needs `worker-src 'self'` (the preview and the consumer test run with
  `script-src 'self'; worker-src 'self' blob:` and no `unsafe-eval`).
- When the factory throws, or no factory is given, the same tasks run on the calling thread in slices of about
  12 ms and stay cancellable; `getCapabilities().workers` tells which path is active.
- Symbols, component definitions, aliases and footprints registered at run time are sent to the worker with
  every task, so both sides always use the same libraries. Since 0.3.0 a task carries only what its project
  refers to: the definitions of its components (and their aliases), the symbols its sheets draw and the
  footprints its components and its board name (`scopeLibraryPayload` in `src/workers/protocol.ts`,
  `tests/libraryPayload.test.ts`). A host may therefore register a catalogue of thousands of parts without
  paying for it at every rule check.
- The protocol (`EngineRequest`, `EngineResponse`, `LibraryPayload`) is plain structured-cloneable data. A custom
  transport only has to implement `WorkerLike` (`postMessage`, `terminate`, `onmessage`, `onerror`). A DOM
  `Worker` fits at run time; the cast in the example is only needed for the types.

## 8. Test hooks

The overlay canvas of an editor exposes `element.notredaStage = { controller, lastDocumentRenderMs(), renderStats() }`
and the 3D host element exposes `element.notredaView` plus `data-scene-builds`, `data-triangles`, `data-build-ms`,
`data-models-loaded`. They exist for automated tests and benchmarks and are not a stable API.
