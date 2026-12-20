# Integration guide for PC 1

How `@notreda/core` (the application shell) uses `@notreda/pcb-schematic`.

> **Status.** The module was built and tested alone. None of the code below was run against `@notreda/core`,
> `@notreda/engine3d`, `@notreda/components` or `@notreda/simulation`, because those packages were not available.
> What *was* verified is the module's side of every step: the examples in `docs/integration/` are executed by the
> test suite, and `npm run test:consumer` builds a small host application from the public entry points only and
> runs it in Electron. The assumptions about the shared data are listed in `SHARED_CONTRACT.md` (A1 – A14).

Runnable examples (read them next to this guide):

| File | What it shows | Verified by |
| --- | --- | --- |
| `docs/integration/controlled-host.ts` | The complete host life cycle without a user interface, and breadboard connectivity | `tests/integration-examples.test.ts` |
| `docs/integration/react-host.tsx` | A React host component around the five workspaces | `tests/ui.test.tsx` |
| `tests/consumer/main.tsx` | A host that imports only the built package, bundled with Vite | `npm run test:consumer` |

## 1. Installing the package

The package is private and unpublished. After copying the folder:

```powershell
npm ci
npm run build        # dist/ (library, type declarations) and dist-preview/
```

Then one of:

- **npm workspace** — put the folder into the workspace of the application (`"workspaces": ["packages/*"]`) and
  depend on `"@notreda/pcb-schematic": "0.1.0"`;
- **tarball** — `npm pack` creates `notreda-pcb-schematic-0.1.0.tgz` (about 0.9 MB: `dist`, `contracts`, `assets`,
  `README.md`, `LICENSE_NOTICES.md`), install it with `npm install ./notreda-pcb-schematic-0.1.0.tgz`.

Peer dependencies, provided once by the application: `react` and `react-dom` 19 for the React entry, `three`
(0.170 or newer; developed with 0.187.0) for the 3D viewer. Bundled dependencies: `clipper-lib`, `fflate`.

| Import | Contains | Needs |
| --- | --- | --- |
| `@notreda/pcb-schematic` | Types, commands, engines, libraries, `createPcbSchematicModule` | nothing (runs in Node.js and in workers) |
| `@notreda/pcb-schematic/react` | Workspaces, editors, panels, `mount…` functions | `react`, `react-dom`; `three` only once a 3D viewer is mounted |
| `@notreda/pcb-schematic/viewer3d` | `buildPcbScene`, `Pcb3DView`, `attachModel` | `three` |
| `@notreda/pcb-schematic/workers/engine.worker` | Worker entry | — |
| `@notreda/pcb-schematic/style.css` | Stylesheet of the React components (class prefix `nl-`, CSS variables `--nl-*`) | — |
| `@notreda/pcb-schematic/contracts/*.schema.json` | JSON Schemas | — |

The module contains no application shell, no router, no global state and no telemetry, and it never touches the
network or the file system. `src/preview` (the standalone development application) is not part of the package.

## 2. Controlled mode: the host owns the project

```ts
import { applyCommand, createPcbSchematicModule } from '@notreda/pcb-schematic';

const module = createPcbSchematicModule({ mode: 'controlled', locale: 'tr', workerFactory });

// 1. Snapshots go in. They are validated; `notes` says what had to be completed.
const loaded = module.loadProject(core.getProject());
if (!loaded.ok) showProblems(loaded.issues);          // nothing was loaded, an `error` event was emitted
else if (loaded.notes.length > 0) core.replaceProject(module.getProject());   // adopt the completed snapshot

// 2. Edits come out as commands. The host applies them and hands the result straight back.
module.on('command', (command) => {
  const { project, inverse } = applyCommand(core.getProject(), command);   // or the reducer of @notreda/core
  core.commit(project, inverse);                                           // `inverse` is the exact undo step
  module.loadProject(project);
  module.setHistoryState({ canUndo: core.canUndo(), canRedo: core.canRedo() });
});

// 3. The history is the host's: Ctrl+Z and the undo buttons of the editors ask for it.
module.on('history', ({ action }) => {
  module.loadProject(action === 'undo' ? core.undo() : core.redo());
  module.setHistoryState({ canUndo: core.canUndo(), canRedo: core.canRedo() });
});

module.on('selection', (selection) => engine3d.highlight(selection.componentIds));
module.on('error', (error) => log(error.code, error.message, error.details));
```

`core`, `engine3d`, `showProblems` and `log` stand for the application; everything on `module` is real API.

Rules that keep this loop correct and fast:

1. **Apply the command synchronously inside the `command` listener** and call `loadProject` before returning.
   An editor may build its next command immediately; it must see the new snapshot. Do not wait for a render cycle
   of the application (`docs/integration/react-host.tsx` shows the pattern for React state).
2. **Treat snapshots as immutable and keep unchanged branches by reference**, as `applyCommand` does. A snapshot
   that needs no repair is held as the very object that was passed (`module.getProject() === snapshot`), and the
   caches of the engines are keyed by these objects (`project.schematic`, `project.pcb`, `project.nets`,
   `project.components`). A deep copy per edit works but recomputes everything.
3. **One user action is one `batch` command** with a Turkish `label` for an undo menu. `commandScope(command)`
   tells whether it touches `schematic`, `pcb` or `connectivity` (components and nets) — for example to decide
   which other workspaces to notify.
4. `loadProject` validates the whole document on every call (about 13 ms for a 500-component project including
   JSON parsing in the benchmark; see `PERFORMANCE_REPORT.md`). It is the only way a snapshot enters the module.
5. Extra properties the module does not know (`ComponentInstance.transform`, additional `settings` keys, …) are
   carried through untouched.

`mode: 'standalone'` is the same module with its own store and a history of 200 steps: `dispatch` applies the
command, `project` events announce every change, `undo()` / `redo()` work directly. It is what the preview
application uses and it is convenient for tools and tests, but then there are two owners of the project — do not
use it inside the application unless PC 1 decides to let this module own the schematic and PCB documents.

### Events

| Event | Payload | Meaning |
| --- | --- | --- |
| `command` | `EditCommand` | The user (or an API call such as `applyAutoroute`) made an edit. Controlled mode: apply it |
| `project` | `Project` | The module holds a new snapshot (`loadProject`; standalone: command, undo, redo) |
| `selection` | `{ componentIds, netIds, items }` | The shared selection changed (`module.setSelection` sets it from outside) |
| `history` | `{ action: 'undo' \| 'redo' }` | Controlled mode: the user asked for undo / redo |
| `historyState` | `{ canUndo, canRedo }` | Controlled mode: echo of `setHistoryState` (used by the editors) |
| `error` | `ModuleError` | A snapshot or a command was refused (`INVALID_DOCUMENT`, `INVALID_COMMAND`) |
| `disposed` | — | `dispose()` was called |

`module.on(event, listener)` returns the function that removes the listener.

## 3. Showing the workspaces

React host (complete component: `docs/integration/react-host.tsx`):

```tsx
import '@notreda/pcb-schematic/style.css';
import { SchematicWorkspace, PcbWorkspace, Viewer3DWorkspace, DesignCheckWorkspace, ManufacturingWorkspace } from '@notreda/pcb-schematic/react';

<SchematicWorkspace module={module} focus={focus.schematic} onSave={saveFile} />       // "Şematik Tasarım"
<PcbWorkspace module={module} focus={focus.pcb} />                                      // "PCB Tasarımı"
<Viewer3DWorkspace module={module} resolveModelUrl={resolveModelUrl} />                 // "3D PCB Görünümü"
<DesignCheckWorkspace module={module} autoRun onNavigate={openFinding} />               // "Tasarım Kontrolü"
<ManufacturingWorkspace module={module} onSave={saveFile} />                            // "Üretim Dosyaları"
```

Without React in the host, the same workspaces are mounted into DOM elements:

```ts
import { mountSchematicEditor, mountPcbEditor, mountPcb3DViewer, mountDesignCheck, mountManufacturingExport } from '@notreda/pcb-schematic/react';

const view = mountSchematicEditor(module, element, { locale: 'tr', onSave: saveFile });
view.update({ focus: { token: Date.now(), x: 120, y: 80 } });   // bring a position into view
view.unmount();                                                  // DOM, canvases, WebGL context, listeners
```

- Every workspace fills its container (`width: 100%; height: 100%`, flex column). Give the container a size.
- Create **one** module instance and pass it to every workspace; they share project, selection and libraries.
  In React create it in an effect and dispose it in the cleanup (StrictMode mounts effects twice; see the example).
- `onNavigate({ workspace, focus, violation })` is called when the user clicks an ERC / DRC finding: switch to
  `workspace` and pass `focus` to that workspace.
- The interface language is the `locale` prop (default: `module.locale`, default `'tr'`). `module.locale` is the
  language of ERC / DRC / export messages produced through the module. `registerLocale('de', messages)` adds a
  language; missing keys fall back to Turkish.
- The theme is a set of CSS variables (`--nl-bg`, `--nl-surface`, `--nl-border`, `--nl-text`,
  `--nl-text-muted`, `--nl-accent`, `--nl-error`, `--nl-warn`, `--nl-ok`, `--nl-font`, …) declared with zero
  specificity on the module's own root classes (`src/ui/notreda-eda.css`); the application can override them to
  match its palette. Every selector of the stylesheet starts with `nl-`.

## 4. Workers

Design rule check, automatic routing, zone filling and the manufacturing export are meant to run off the UI
thread. Pass a factory:

```ts
import EngineWorker from '@notreda/pcb-schematic/workers/engine.worker?worker';   // Vite
import type { WorkerLike } from '@notreda/pcb-schematic';

const workerFactory = () => new EngineWorker() as unknown as WorkerLike;
```

This is exactly what `tests/consumer/main.tsx` does; the consumer test confirms that Vite emits the worker as its
own file and that DRC and export results come back from it inside Electron under
`script-src 'self'; worker-src 'self' blob:` (no `unsafe-eval`, no inline scripts). Use `worker: { format: 'es' }`
in the Vite configuration of the application.

Without a factory (or when creating the worker fails) the same code runs on the calling thread in slices of about
12 ms; it stays cancellable, but large boards make the interface less responsive. `module.getCapabilities().workers`
reports which path is active.

Long-running calls return a job:

```ts
const job = module.autoRoute({ gridMm: 0.254 }, ({ done, total }) => showProgress(done, total));
cancelButton.onclick = () => job.cancel();          // or module.cancelAutoRoute()
const result = await job.promise;                   // status: complete | partial | failed | cancelled | nothing_to_route
if (userAccepts(result)) module.applyAutoroute(result);   // emits ONE command with the routed copper
```

A cancelled automatic routing run **resolves** with what it finished and `status: 'cancelled'`. A cancelled
`runDrc`, `refillZones` or `exportManufacturing` **rejects** with `CancelledError` (`isCancelledError(error)`).
`refillZones()` emits the command that stores the fills, unless the project changed while it was computing.

## 5. Components, symbols and footprints from PC 3

The built-in library has 111 symbols and 46 footprints (`SYMBOL_CATALOG.json`, `FOOTPRINT_CATALOG.json`). The
component definitions of `@notreda/components` are connected in one of three ways:

```ts
// a) Same part, different id: an alias (96 aliases such as "resistor_axial" -> "resistor" are built in).
module.symbols.registerAlias('pc3_resistor_quarter_watt', 'resistor');

// b) A definition of PC 3 replaces or extends a built-in one (pins must keep their ids).
module.registerComponentDefinition(definitionFromPc3, ['old_id']);

// c) A part this library does not know: definition + symbol (+ footprint).
module.registerComponentDefinition(definition);
module.registerSymbol(symbol);          // contracts/symbol.schema.json, validated, throws on a malformed definition
module.registerFootprint(footprint);    // contracts/footprint.schema.json, validated
```

- **Pin ids must match.** Nets reference `componentId` + `pinId`. The pin ids of this library are in
  `SYMBOL_CATALOG.json` (`pins[].id`). A snapshot that uses pin *numbers* or pin *names* is mapped on load by
  `resolvePinId` (id, then unique number, then unique name) and `loadProject` reports it in `notes`.
- A component whose definition is unknown is kept and reported by ERC (`ERC_UNSUPPORTED_COMPONENT`); it is never
  dropped silently.
- `ComponentDefinition.role` separates real parts (`'part'`) from breadboards, jumper wires and power rails
  (`'prototyping'`) and from ideal elements without a package (`'virtual'`). Built-in prototyping ids:
  `breadboard`, `breadboard_full`, `breadboard_half`, `breadboard_mini`, `jumper_wire`, `power_rail`.
- Registered definitions are sent to the worker with every task; nothing else has to be done for workers.
  Only the registrations the project of the task refers to are sent (since 0.3.0), so the size of the
  registered catalogue does not matter for a task.
- `module.symbols.revision` and `module.symbols.subscribe(listener)` tell a view when parts were registered
  after it was mounted (since 0.3.0); `SymbolLibraryPanel` uses them and shows at most 200 rows at once.
- `module.createCustomFootprint({ template: 'dip' | 'soic' | 'header' | 'chip' | 'two_pin_tht', … })` creates a
  footprint from a template. It is always `unverified`, and so is every footprint registered at run time unless
  its definition says otherwise.

### GLB models in the 3D viewer

```ts
const resolveModelUrl = (slot: ModelSlot): string | null => {
  const component = module.getProject().components.find((entry) => entry.id === slot.instance.componentId);
  const definition = component ? module.symbols.getComponentDefinition(component.definitionId) : undefined;
  const path = slot.definition.model?.path ?? definition?.modelPath;          // relative, portable path
  return path && isPortableAssetPath(path) ? new URL(path, componentsAssetBaseUrl).href : null;
};
```

`null` keeps the procedural placeholder body (clearly marked in the viewer: "… yer tutucu gövde"). A model is
expected in **metres, +Y up, +X = footprint +X, +Z = footprint +Y, origin on the footprint origin at the board
surface** (assumption A10). Where an asset differs, `FootprintDefinition.model` carries `offset` (mm), `rotation`
(degrees) and `scale`; `docs/COORDINATE_SYSTEMS.md` has the exact matrices. Models are loaded lazily, cached per
URL and placed for both board sides. Only the procedural test asset `assets/test-models/test-dip8.glb` was
available to test this path (unit test with `GLTFLoader`, end-to-end test in Electron: size, height and position
within 0.01 mm).

## 6. Connectivity from the 3D workspace (PC 2)

The shared `project.nets` is the electrical truth. A circuit built on a breadboard arrives as components, nets
that end in breadboard holes, and jumper `wires`. Fold that into plain nets before the schematic or the PCB is
derived from it:

```ts
import { mergeWorkspaceConnectivity } from '@notreda/pcb-schematic';

const nets = mergeWorkspaceConnectivity(project, module.symbols);
// jumper wires join the nets of their two ends; each `internalConnections` group of a breadboard joins its pins
const merged = { ...project, nets };
```

`runBreadboardExample` in `docs/integration/controlled-host.ts` is the tested version. The breadboard needs a
definition with `role: 'prototyping'` and its row map in `internalConnections` — that definition belongs to PC 3;
the built-in `breadboard` entry only reserves the id. Prototyping items stay in the nets but are skipped by the
netlist (`excluded[].reason: 'prototyping'`) and by the PCB update: **a breadboard or a jumper wire never becomes a
footprint.**

What this module does **not** do: it does not draw a schematic automatically from a 3D circuit. Components that
exist only in `project.components` have no symbol on a sheet until the user (or the application, through
`placeComponent`) places them. Their connectivity is nevertheless complete, because nets do not depend on drawings:
ERC reports such a part as `ERC_MISSING_SYMBOL` (warning, "Şematik sembolü yerleştirilmemiş: R1."), the nets of
pins that are not drawn survive every schematic edit, and the PCB update already offers the footprint.

## 7. Netlist for the simulation engine (PC 4)

```ts
const netlist = module.generateNetlist('simulation');   // also 'pcb' and 'full'
const request = module.createSimulationRequest({ type: 'transient', stopTime: 0.01 });
// { schemaVersion: '1.0.0', projectId, netlist, analysis }
```

The netlist lists components with their parameters in SI units (`parseEngineering('4k7') === 4700`), every pin
with its net, the nets with their nodes, `groundNetId`, unconnected pins and the items that were left out
(`excluded`). It is a description of the circuit only: this module does not simulate and never reads a
`SimulationResult`. The shape of `SimulationRequest` is assumption A12. `toSpiceText(netlist)` gives a readable
SPICE-like listing for debugging; it is experimental and not meant as simulator input.

## 8. Schematic → PCB update

```ts
const plan = module.computeSyncPlan();
// plan.changes: add_footprint | remove_footprint | replace_footprint | remove_copper | detach_zone | decision_required
module.applySyncPlan(plan);                                        // applies only the non-destructive changes
const accepted = new Set(reviewedByUser.map((change) => change.id));
module.applySyncPlan(module.computeSyncPlan(), { acceptedChangeIds: accepted });   // after the user reviewed them
```

- Changes with `destructive: true` (removing or replacing a footprint, removing copper, detaching a zone) are
  never applied unless their id is listed. `attachedTracks` says how many tracks would be left without their pad.
  Removing a footprint does not remove its tracks; copper is only removed by an accepted `remove_copper`.
- `decision_required` means a component cannot be placed without a user decision (no footprint assigned, no
  physical package, unknown footprint). `suggestions` lists pin-compatible footprints. The decision is an ordinary
  edit: `updateComponent(project, context, { componentId, changes: { footprintId, padMap } })` or
  `changes: { pcbPolicy: 'exclude' }`.
- The board is marked as synchronised (`pcb.sync`, `pcbNeedsSync(project)`) only when an update left no change
  out. New footprints are parked below the board outline in rows as wide as the board (at least 300 mm); the
  user places them. Since 0.3.0 the rows wrap: one endless row carried a transfer of several hundred
  footprints out of the coordinate range of the document (`tests/syncParking.test.ts`).
- The PCB workspace contains this review as a panel ("Şemadan Güncelle"); the calls above are for a host that
  wants its own dialog.

## 9. Saving exported files

The export produces files in memory (`ManufacturingPackage.files[]` with relative `name`, `mimeType`, `content`,
and `zip` as `Uint8Array`). The workspaces hand each file to `onSave`; without it they use a browser download.
In Electron the renderer must not write files itself. The preview shows the complete, sandbox-safe path
(`src/preview/electron/preload.cjs`, `main.cjs`, `paths.cjs`):

```ts
// renderer
const saveFile = (target: SaveTarget) => window.desktop.saveFile({ name: target.name, bytes: toBytes(target.content) });

// main process: validate the NAME again, let the user choose the FOLDER, resolve inside it
import { resolveInsideDirectory } from '@notreda/pcb-schematic';
const path = resolveInsideDirectory(chosenDirectory, request.name, '\\');   // throws ModuleError('UNSAFE_PATH')
await fs.promises.writeFile(path, request.bytes);
```

`resolveInsideDirectory` refuses directory separators, `..`, drive letters, control characters and reserved device
names. Project names are turned into file names by `sanitizeFileStem` ("NE555 Osilatör" → `NE555_Osilator`).
The export report must be shown to the user: the status is `not_reviewed`, `blocked` (with `blockers`) or
`reviewed_by_user`; the module never calls a package production-ready (`MANUFACTURING_EXPORT_GUIDE.md`).

## 10. Capabilities, errors, limits

```ts
module.getCapabilities();
// { schemaVersion, moduleVersion, schematicEditor, pcbEditor, viewer3d, workers, copperLayers: [1, 2, 4],
//   manualRouting, autoRouting, copperZones, multiSheet, exports, experimental, unsupported }
```

- `viewer3d` is `null` until a 3D viewer was mounted, then the result of the WebGL probe. Without WebGL (or when
  Three.js cannot be loaded) the viewer shows a Turkish notice; every other workspace keeps working.
- `experimental`: `autorouter`, `copper-zones`, `four-layer-boards`, `spice-text-netlist`,
  `custom-footprint-templates`. `unsupported`: `blind-buried-vias`, `differential-pairs`, `length-tuning`,
  `hierarchical-sheets`, `push-and-shove-routing`, `arc-tracks`. Label them accordingly in the application.
- Errors are `ModuleError` with a `code`: `INVALID_DOCUMENT`, `UNSUPPORTED_SCHEMA_VERSION`, `UNKNOWN_SYMBOL`,
  `UNKNOWN_FOOTPRINT`, `UNKNOWN_COMPONENT`, `INVALID_COMMAND`, `LIMIT_EXCEEDED`, `CANCELLED`, `WORKER_FAILED`,
  `WEBGL_UNAVAILABLE`, `UNSAFE_PATH`, `EXPORT_FAILED`, `DISPOSED`. `dispatch` throws for an invalid command (and
  emits `error`); `loadProject` never throws for bad data, it returns `{ ok: false, issues }`.
- Imported documents and expensive operations are bounded (`LIMITS`: 67 million characters of JSON, 20 000
  components, 50 000 nets, 500 000 PCB objects, ±2 000 mm coordinates, 6 000 000 router cells per layer,
  4 000 000 search steps per connection, …). Nothing imported is ever executed.

## 11. Disposal

```ts
view.unmount();      // each mounted view (React: unmount the components)
module.dispose();    // cancels running jobs, terminates workers, removes every listener, emits `disposed`
```

After `dispose()` calls that would change something throw `ModuleError('DISPOSED')`. The tests check that
unmounting leaves no DOM, no canvas, no WebGL context, no timer and no listener behind.

## 12. Check list for PC 1

1. Confirm or correct the assumptions A1 – A14 in `SHARED_CONTRACT.md`; each names the one place to change.
2. Decide who owns `schematic` and `pcb` (recommended: the core store, controlled mode as in section 2).
3. Map the component definition ids and pin ids of PC 3 (section 5) and run ERC on a few real projects:
   `ERC_UNSUPPORTED_COMPONENT` and `ERC_INVALID_REFERENCE` point at every mismatch.
4. Provide `workerFactory`, `onSave`, `resolveModelUrl` and the history hand-over.
5. Put the five workspaces into the application layout; forward the selection to and from the 3D workspace.
6. Run `npm test`, `npm run test:e2e` and `npm run test:consumer` of this package inside the integrated
   repository, then test the real cross-module flows — none of them has been exercised yet.

## 13. What the integration added (NOTREDA Labs 0.9.0)

The module is now used by the real application (`apps/desktop/src/adapters/pcb-schematic.adapter.ts`
and `apps/desktop/src/integration/eda/`). Two extensions of the public interface were needed; both
are optional and leave the stand-alone behaviour unchanged.

| Addition | Where | Why |
| --- | --- | --- |
| `ModuleOptions.symbols` | `src/integration/module.ts` | A host with a component catalogue of its own passes an empty `SymbolLibrary` and registers its parts; the editors then offer exactly those parts (the application offers the 93 schematic-capable parts of `@notreda/components` and none of the built-in demo catalogue) |
| `resolveModelUrl` may return a `ModelPlacement` (`{ url, offset?, rotation?, scale? }`) instead of a URL | `src/viewer3d/buildPcbScene.ts`, `Pcb3DView.ts`, `Pcb3DViewer.tsx` | The GLB models of the component library are built for the 3D workspace and have their own origin and orientation. The host states how each asset sits on its footprint; the application computes this from the pin anchors of the model and the pads of the footprint (`integration/eda/modelPlacement.ts`) and returns `null` — the placeholder body — when the pins cannot be brought onto the pads |

How the application uses the module:

- **Controlled mode.** The core project is the only owner of the circuit. The editors receive a
  projection of it (`projection.ts`); every edit comes back as a command, is applied to a copy with
  the module's own reducer and is translated into commands of the core (`commands.ts`). An edit
  that would undo a connection which exists physically on the bench is refused.
- **Documents.** The schematic and the board are stored in the `schematic` and `pcb` fields of the
  project file, in the envelope of the shared contract with the module's document under
  `extensions['@notreda/pcb-schematic']`.
- **Assumptions A1 – A14** of `SHARED_CONTRACT.md`: where the real contract differs, the difference
  is resolved in the adapter layer of the application, not in this package (see
  `COMPATIBILITY_MATRIX.md` in the root of the workspace).
- The version of the package is 0.2.0 since these additions; the committed example outputs and
  catalogues were regenerated with it (they differ from 0.1.0 only by the version string).

## 14. What the expansion library added (NOTREDA Labs 0.10.0, package 0.3.0)

With the expansion package of `@notreda/components` the application offers 1771 parts to the editors
(93 of the core library and 1678 of the expansion) instead of 93. Nothing in the document format
changed; three things in this package did.

| Change | Where | Why |
| --- | --- | --- |
| The worker payload is narrowed to the project of the task | `src/workers/protocol.ts` (`scopeLibraryPayload`), `src/workers/client.ts`, `src/integration/module.ts` | The registrations of a host were copied to the worker with every task. With 1771 definitions, their symbols and the land patterns in use that is megabytes per rule check |
| `SymbolLibrary.revision`, `SymbolLibrary.subscribe`; `SymbolLibraryPanel` lists 200 rows at once | `src/symbols/registry.ts`, `src/ui/panels/SymbolLibraryPanel.tsx` | The application registers the parts of an expansion after the editors are mounted; the panel has to notice, and a list of 1771 rows helps nobody |
| Footprints added by a schematic → PCB update are parked in wrapped rows | `src/pcb/sync.ts` (`parkingPlaces`) | One row of several hundred footprints ended beyond the coordinate limit of the document, and the validators refused the board |

How the application uses the module for these parts (`apps/desktop/src/integration/eda/library.ts`):

- A part with a drawn symbol is registered with that symbol and the pin map of its binding; every other
  part gets a block symbol generated from its pin list. Pins are addressed by the part's own pin numbers.
- Land patterns the package generated are ordinary footprint definitions (`contracts/footprint.schema.json`)
  with `verification.status = "unverified"`. They are registered with `registerFootprint` when a part that
  uses them enters the project, not all at once; a pattern the validator refuses is reported and the part
  is left without a footprint.
- The export report keeps saying that a board with an unverified footprint is not ready for production;
  that rule is unchanged and now applies to 769 parts of the library.
- The version of the package is 0.3.0; the committed example outputs and catalogues were regenerated with
  it and differ from 0.2.0 only by the version string.
