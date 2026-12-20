# Integration guide

This guide has two parts.

- **Part A** connects the engine to the NOTREDA Labs application of PC 1 (`@notreda/core`,
  shared contract 1.0.0). This is the intended use of the package.
- **Part B** describes the engine's own programming interface, for hosts that do not use the
  module system of the core (the standalone preview is one).

**Türkçe özet.** Motoru çekirdek uygulamaya bağlamak için çekirdeğe **tek dosya** eklenir
(`src/integration/adapters/engine3d.adapter.ts`) ve paket çekirdeğe kurulur; çekirdeğin başka
hiçbir dosyası değişmez. Bunu `npm run core:install -- --apply` yapar. Önce denemek için
`npm run core:trial` çekirdeğin bir **kopyasında** her şeyi kurar, derler ve motoru çalışan
uygulamanın içinde otomatik olarak dener; çekirdeğin kendi klasörüne dokunmaz.

---

# Part A - Connecting to @notreda/core (PC 1)

## A1. State on 2026-12-02

| | |
|---|---|
| Core | `@notreda/core` 0.1.0, shared contract 1.0.0, folder `NOTREDA_LABS_PC01` |
| Engine | `@notreda/engine3d` 0.2.0, entry point `@notreda/engine3d/core` |
| Changes needed in the core | One new file (the adapter) and one dependency in `package.json` / `package-lock.json` |
| Tried | In a private copy of the core folder: the core's type check, unit tests and builds with the adapter in place, and the engine in the **running application of the core** (15 checks, `scripts/e2e-core-app.mjs`) |
| Not done | Nothing was installed in the folder `NOTREDA_LABS_PC01` itself. That is a decision of its owner (section A2) |
| Not available | The modules of PC 3, PC 4 and PC 5. Components come from the temporary test library of this package during trials |

The numbers of every run are in `TEST_REPORT.md`; the raw results are
`tests/e2e/core-trial.json`, `tests/e2e/core-app-results.json` and `tests/e2e/core-results.json`.

## A2. Installing

Try it first, without touching the core:

```
cd NOTREDA_LABS_PC02
npm ci
npm run build:lib
npm run core:trial                   copies ../NOTREDA_LABS_PC01 to a temporary folder and tries everything there
npm run core:trial -- --keep         the same, and keeps the copy so that the application can be started by hand
```

Then, for real:

```
cd NOTREDA_LABS_PC02
npm run core:install                 shows what would be done, writes nothing
npm run core:install -- --apply      copies ONE file into the core:
                                     NOTREDA_LABS_PC01/src/integration/adapters/engine3d.adapter.ts
cd ../NOTREDA_LABS_PC01
npm install                          once, if node_modules is missing
npm install ../NOTREDA_LABS_PC02     adds the dependency "@notreda/engine3d"
npm run dev                          Araçlar > Modül Yöneticisi shows "3D Motoru - Etkin"
```

The adapter file is three lines:

```ts
import { createEngine3DModule } from '@notreda/engine3d/core';
import type { NotredaModule } from '../moduleTypes';

const adapter: NotredaModule<'@notreda/engine3d'> = createEngine3DModule();
export default adapter;
```

Details:

- **Folder or tarball.** `npm install ../NOTREDA_LABS_PC02` links the folder, which is handy
  while both are being developed (rebuild with `npm run build:lib` after a change). For a
  core that must build without the folder next to it, run `npm pack` in this package and
  install the file: `npm install <path>/notreda-engine3d-0.2.0.tgz`. The trial uses the
  tarball, because that is the stricter case: the installed copy has no `node_modules` and no
  sources.
- **`three`.** The engine uses the copy of the core (`three` 0.187.0, a peer dependency). The
  core's Vite configuration already deduplicates `three`, `react` and `react-dom`.
- **Removing.** `npm run core:install -- --apply --remove` deletes the files the script
  copied (only if they are unchanged), then `npm uninstall @notreda/engine3d` in the core.
- **The script** refuses to overwrite a file that is not its own, never edits an existing file
  of the core and never runs npm. `--core <folder>` names another core folder. It is also
  shipped inside the package (`node_modules/@notreda/engine3d/scripts/install-into-core.mjs`).

### What the core's own checks say afterwards

Measured in the trial copy, with the engine installed from the tarball:

| Check of the core | Result | Meaning |
|---|---|---|
| `npm run typecheck` | no errors | The module object is a `NotredaModule<'@notreda/engine3d'>` for the core's compiler |
| `npm test` (150 unit tests) | 149 pass, **1 fails** | `public-api.test.ts` expects every dependency in `package.json` to be an exact version number. A module installed from a folder or a tarball (`file:...`), which is what the core's own guide describes, cannot satisfy that. The test has to allow `@notreda/*` modules; this is a decision of PC 1 |
| `node scripts/build.mjs` | succeeds | The engine becomes a lazily loaded chunk of about 840 kB (minified, with three.js); the core's own code is not touched |
| `npm run test:e2e` (44 tests), engine adapter only | 32 pass, **12 fail** | All twelve expect a core without modules: "Modüller 0/4", viewport state `unavailable`, the fallback grid, and the test doubles of file `04`, which cannot be registered for a module ID that is taken. The project and autosave tests (files `02` and `03`, 15 tests) all pass with the engine mounted |
| the same, with the temporary test library as well | 18 pass, 26 fail | Additionally the tests that expect an empty component library and the project outline as the first panel on the left |

The core's guide already says that its end-to-end expectations have to be updated when
modules are connected. Which tests, and why, is listed per file in
`tests/e2e/core-trial.json` (`coreChecks`).

## A3. What the user gets

Everything below was exercised in the running application of the core
(`scripts/e2e-core-app.mjs`), unless marked otherwise.

| Control of the core | What the engine does |
|---|---|
| 3D Tasarım workspace | The engine draws the project in the container the core provides. The core's fallback grid disappears |
| Tools Seç / Taşı / Döndür / Kablo | The engine's tools of the same names |
| Tools Kaydır / Yörünge | The left mouse button pans / orbits. Nothing can be selected or edited with them |
| İzometrik / Üst / Ön / Sağ | Camera views, animated. (The core's interface type also has `back`, `left` and `bottom`; `bottom` is answered with a message, section A6) |
| Zoom in / out / fit, grid switch | Camera distance, fit to the circuit, grid lines of the bench |
| Library panel, "+" of a component | Starts the engine's placement: the part follows the pointer, snaps into compatible holes and is added on click. Nothing is added before the click |
| Geri Al / Yinele of the core | Undo the engine's edits like any other: every 3D edit is one command of the core |
| Ctrl+Z, Ctrl+Y, Delete, Escape in the 3D view | Handled by the engine and not passed on, so the core's global shortcuts do not act a second time. Ctrl+Z calls the core's undo |
| Selection | One selected object is shared in both directions: a part clicked in 3D shows in the properties panel, a part chosen in the project outline is highlighted in 3D. A selected net is highlighted at its pins |
| Status bar | Frame rate while the engine is drawing, nothing while the picture stands still (the engine draws on demand). Draw calls and triangles are available through `getStats()` |
| Language | The engine follows the interface language of the core |
| Leaving the workspace | The core disposes the viewport; the engine frees the WebGL context. On return the camera of the project is restored |
| Save / open | Nothing engine-specific: the project of the core is the only state. Wire slack and thickness and loose wires travel in the project extension (`SHARED_CONTRACT.md`, section 9) |

Keyboard shortcuts for *tools* (S, T, D, K) are switched off inside the core, because the
core's toolbar would not follow them. The other shortcuts of `docs/CONTROLS.md` work while
the 3D view has the focus.

## A4. How project data is translated

The engine works with its own model internally; `@notreda/engine3d/core` translates in both
directions and keeps no project state of its own. In short:

| Engine edit | Command sent to the core |
|---|---|
| Add a component | `component/add` with the definition snapshot, plus `connectivity/connect` (kind `contact`) for every seated pin and every closed rail bridge |
| Move / rotate | `component/set-transform` (rotation converted from the order Y, X, Z to X, Y, Z); seats that change are removed and connected in the same batch |
| Remove | `component/remove` |
| Rename, lock, properties | `component/update`, `component/set-parameter` |
| Open / close a rail bridge | `connectivity/connect` / `connectivity/remove-wire` of a `contact` wire inside the breadboard |
| Draw a wire | `connectivity/connect`, kind `jumper`, with the wire's ID, colour and path |
| Recolour or re-route a wire | `wire/update` |
| Move a wire end to another pin | remove and connect again under the same ID, in one batch |
| Change slack or thickness, pull an end off | `extensions/set` for the key `@notreda/engine3d` |
| Delete a wire | `connectivity/remove-wire` |
| Rename a net | `net/update` |
| Grid size, snapping | `project/update-settings` |

One user action is always one command (a `batch` when several are needed): the core applies
it as a whole or not at all, and it is one undo step. When the core rejects a command,
nothing changes and the user sees the reason in the 3D view.

The complete comparison of the two models, with the reason for every decision, is
`SHARED_CONTRACT.md`, section 8.

## A5. Component library (PC 3)

The engine takes component definitions from the core (`context.definitions`): snapshots
embedded in the project first, the library module second. A definition becomes usable in 3D
the moment it is needed.

- **Models.** `assets.model` is a path relative to `module-assets/` of the core (for example
  `components/resistor/axial.glb`). When the library module offers `resolveAssetUrl`, the
  engine asks it instead. Requirements for the files: `ASSET_FORMAT.md`.
- **Engine data of a definition.** What the contract does not describe - whether a pin is a
  lead or a hole, where a wire attaches, collision volumes, placement rules, which parts of
  the model a simulation state drives - is read from `extensions['@notreda/engine3d']` of the
  definition. Format and defaults: `SHARED_CONTRACT.md`, section 9. **Without the extension a
  part is shown and can be wired, but it cannot be plugged into a breadboard correctly**, and
  without a model it is drawn as a box of its dimensions (the sample projects of the core are
  shown like that).
- **Helpers.** `toCoreDefinition(engineDefinition)` writes a contract definition with the
  extension, `toEngineDefinition(contractDefinition)` reads one. Both are exported from
  `@notreda/engine3d/core`.

### The temporary test library

Until PC 3's library is connected the core has nothing to place. For trials only, this
package can stand in:

```
npm run core:install -- --apply --test-library
```

copies a second adapter file (`components.adapter.ts`) and the folder `assets/test` (to
`module-assets/test`). It offers the nine procedural test components of the engine; their
names end in "(test)". **Delete that adapter file when the real library arrives**: the core
accepts one module per module ID. `npm run core:install -- --apply --remove` takes it out.

## A6. What is different from what the core might expect

| Topic | Behaviour | Why |
|---|---|---|
| View from below (`bottom`) | Not available. A request shows "Alttan görünüm yok: kamera çalışma yüzeyinin altına inmez." (in the interface language) and leaves the camera alone | The bench is an opaque surface. The core's toolbar has no button for it today |
| Several objects selected in 3D | The shared selection of the core becomes empty; the 3D view keeps its own | The shared selection holds one object |
| Camera | Remembered per project while the application runs, not stored in the project file | The contract has no field for view state; storing it would mark the project as modified on every camera movement |
| Simulation results | Shown only when the host passes them to the viewport (below) | The module context has no channel between the simulation module and the 3D view |
| `logical` wires | Not drawn. Their pins belong to the nets, which the engine shows | They have no 3D realisation by definition |
| Wire names | Not kept | The contract wire has no name |
| Frame rate in the status bar | Only while the engine is redrawing | The engine draws on demand; a number for a standing picture would be invented |

### Showing simulation results

Contract 1.0.0 gives a module no way to receive the results of another module. The viewport
object therefore has one method more than the core's `Engine3DViewport` interface:

```ts
// In the core, where a SimulationResult of @notreda/simulation arrives and a 3D view is mounted:
const display = view as Engine3DViewport & {
  applySimulationResult?: (result: SimulationResult | null, options?: { netVoltages?: boolean; pinCurrents?: boolean; sampleIndex?: number }) => boolean;
};
display.applySimulationResult?.(result);        // shows a completed result, returns false for any other
display.applySimulationResult?.(null);          // simulation stopped: back to the neutral look
```

The engine displays what it is given and computes nothing. Which quantity drives which part
of a model is declared by the component definitions (`visualBindings`). The names of the
quantities are not fixed by the contract yet; the ones the engine understands are listed in
`SHARED_CONTRACT.md`, section 11. This path is covered by automated tests with a hand-written
result (`tests/core/simulationAdapter.test.ts`, check 16 of `npm run test:e2e:core`), not
with a real simulation module, and the core does not call it yet.

## A7. Options

```ts
createEngine3DModule({
  quality: 'medium',            // 'low' | 'medium' | 'high' - Düşük / Orta / Yüksek
  assetValidation: 'lenient',   // 'strict' refuses models without NOTREDA metadata
  resolveAssetUrl: (relativePath, context) => context.assets.resolveUrl(relativePath),
  onViewportCreated: (engine, viewport) => { /* diagnostics, automated tests */ },
});
```

The core passes `powerPreference`, `maxPixelRatio`, grid size, tool and view with every
`createViewport` call; the engine honours all of them. The quality preset is not a setting of
the core yet, so the adapter file is the place to choose it.

## A8. Verifying an installation

```
npm run typecheck:core         this package against the sources of the core next to it
npm run test                   51 tests need the core's sources next to this package; 45 of them drive the
                               engine against the core's own session, reducer and validators
npm run verify:core            trial page: the core's logic with the engine in real WebGL (23 checks)
npm run core:trial             the application of the core itself, in a copy (15 checks)
node scripts/e2e-core-app.mjs --core <folder>     the same 15 checks against a core that already has the adapter
```

The last command needs the core built with its test hook (`node scripts/build.mjs --e2e`)
and the temporary test library, and it changes nothing in that folder.

---

# Part B - Using the engine directly

The rest of this guide describes the engine without the core's module system: its own
project model (`SHARED_CONTRACT.md`, sections 2 to 7), its command batches and its lifecycle.
This is what the standalone preview and `@notreda/engine3d/core` itself are built on. A host
with another architecture can integrate at this level.

## 1. What you receive

```
NOTREDA_LABS_PC02/
  dist/            built library: index.js, react.js, core.js, engine3d.css, types/   (npm run build:lib)
  src/             TypeScript sources (strict)
  assets/test/     temporary test assets - replace with the library of PC 3
  contracts/       JSON Schemas and generated example documents
  src/preview/     standalone preview - do NOT import it; it is a separate application
  integration-kit/ adapter files for the core (part A), trial page, compile-time check
```

The package has no runtime dependency of its own. `three` (0.187.x) is a peer dependency;
`react` and `react-dom` (19.x) are optional peers that are only needed for
`@notreda/engine3d/react`.

### Adding the package

Either reference the folder from the application's `package.json`

```json
{ "dependencies": { "@notreda/engine3d": "file:../NOTREDA_LABS_PC02", "three": "0.187.0" } }
```

and run `npm run build:lib` inside the folder once (the `exports` map points to `dist/`), or
make it a workspace of a monorepo. Vite can also consume the sources directly through an
alias to `src/index.ts` and `src/integration/react/index.ts`; the code has no build-time
magic.

Keep exactly one copy of `three` in the application. Two copies break `instanceof` checks
inside three.js.

## 2. The smallest working integration

```ts
import { createEngine } from '@notreda/engine3d';
import type { CommandBatch, HistoryPort, Project } from '@notreda/engine3d';

const engine = createEngine({
  locale: 'tr',
  quality: 'medium',
  assetBaseUrl: new URL('assets/', document.baseURI).href,
});

// 1. Component definitions (from @notreda/components).
const { rejected } = engine.registerComponentDefinitions(definitions);
rejected.forEach((entry) => console.warn(entry.definitionId, entry.issues));

// 2. Viewport.
engine.mount(document.getElementById('viewport-3d')!);

// 3. The command loop: the core owns the project.
engine.on('command', (batch: CommandBatch) => {
  const result = core.applyEngineBatch(batch);     // validate and apply, or reject
  if (!result.ok) {
    engine.reportError(result.error);              // shows the reason to the user, in Turkish
  }
});
core.onProjectChanged((project: Project) => engine.setProject(project));

// 4. Undo / redo belong to the core.
const history: HistoryPort = {
  getHistoryState: () => core.historyState(),      // { canUndo, canRedo, undoLabel, redoLabel }
  undo: () => core.undo(),
  redo: () => core.redo(),
};
engine.setHistoryPort(history);

// 5. Open a project.
await engine.loadProject(core.project);

// Later.
engine.dispose();
```

With React:

```tsx
import { EditToolbar, Engine3DViewport, NavigationToolbar } from '@notreda/engine3d/react';
import '@notreda/engine3d/style.css';

<Engine3DViewport engine={engine} onMountError={showWebglError}>
  <EditToolbar engine={engine} />
  <NavigationToolbar engine={engine} />
</Engine3DViewport>
```

`src/preview/previewWorkspace.ts` (about 200 lines) is this integration, complete, against
the reference host.

## 3. The command loop in detail

```
user edit -> engine emits CommandBatch -> core validates and applies -> core hands the new
snapshot to engine.setProject() -> engine updates only what changed
```

Rules the engine relies on:

1. **The engine never edits the project.** If a batch is not applied, nothing changes on
   screen (previews are dropped). Reject freely.
2. **Apply a batch atomically.** All commands or none.
3. **Recompute `nets` when connectivity changes.** `affectsConnectivity(command)` tells
   which commands can change it. `normalizeConnectivity(project, { lookup })` is the
   reference implementation; it also keeps `wire.netId` in line.
4. **Hand back immutable snapshots that share unchanged objects.** The engine compares by
   identity: unchanged components and wires cost nothing. Copying the whole project on
   every edit still works but rebuilds everything.
5. **Apply synchronously if you can.** The interactive tools look at whether the project
   changed during the `command` event: a new component becomes the selection, the placement
   tool ends, a new wire is selected for editing. If the snapshot arrives later (for example
   after an IPC round trip) rendering is still correct, but those tools behave as if the edit
   had not been accepted yet. Keep the authoritative store, or a synchronous mirror of it, in
   the renderer process. *Only the synchronous path has been tested.*
6. `undoable: false` batches (`settings.update` for camera and grid) must not create an undo
   step.
7. `batch.label` is a localized description for undo menus; `batch.action` is the
   machine-readable one.

### Reusing the reference reducer

```ts
import { applyBatch, tryApplyBatch } from '@notreda/engine3d';

const result = tryApplyBatch(project, batch.commands, { lookup: engine.registry.lookup });
if (result.ok) store.replace(result.project); else engine.reportError(result.error);
```

`applyBatch` is pure, validates everything (IDs, definitions, pins, compatibility, capacity,
seat alignment, placement restrictions, locks, route and colour formats) and returns the same
object when nothing changed. It is covered by `tests/integration/reducer.test.ts`.

If the core has its own command system, translate in `ContractAdapter.toHostCommands`. The
eleven command types and their semantics are listed in `SHARED_CONTRACT.md` section 6 and in
`contracts/engine-commands.schema.json`; `contracts/examples/` contains real batches.

## 4. A host with another document format

For the contract of the core this is done: part A. For any other format, `src/shared/contract.ts`
is the model to convert to and from, and the differences are absorbed in one place:

```ts
import type { ContractAdapter } from '@notreda/engine3d';

const adapter: ContractAdapter<CoreProject, CoreCommand[]> = {
  contractVersion: '1.0.0',
  toEngineProject: (document) => /* validate + convert */,
  fromEngineProject: (project) => /* convert back */,
  toHostCommands: (batch) => /* convert */,
};
core.onProjectChanged((document) => engine.setProject(adapter.toEngineProject(document)));
engine.on('command', (batch) => core.apply(adapter.toHostCommands(batch)));
```

To keep selective updates, cache converted entities by identity of their source objects;
`src/integration/core/projectMapper.ts` shows how. `SHARED_CONTRACT.md`, section 8, lists what
had to be translated for the contract of the core.

## 5. Component library (PC 3)

- Register definitions with `registerComponentDefinitions`. They are validated; invalid ones
  are returned with issues that have Turkish messages (`engine.i18n.issueMessage(issue)`).
- `asset.uri` is relative to `assetBaseUrl`. In Electron either serve the library folder
  through a custom protocol (as the preview does, `src/preview/electron/appShell.mjs`) or pass
  `fetchAsset: (url, relativePath) => ipc.invoke('read-asset', relativePath)`. The engine
  never needs `file://` access.
- Asset requirements: `ASSET_FORMAT.md`. Start with `assetValidation: 'lenient'` if the first
  exports lack NOTREDA metadata; switch to `'strict'` for releases.
- `preloadAssets()` loads everything up front and reports per-asset results. Without it,
  assets load when first used and instances appear as grey placeholders until then.
- Re-registering a definition ID replaces it and rebuilds its instances (hot reload of the
  library works).
- The definitions under `assets/test` are temporary. Nothing in the engine refers to their IDs.

## 6. Simulation (PC 4)

```ts
const request = engine.buildSimulationRequest({ type: 'transient' });   // analysis is passed through
simulation.run(request);
simulation.onFrame((result) => engine.applySimulationResult(result, '@notreda/simulation'));
simulation.onStop(() => engine.clearSimulationState());
```

- The engine only displays: emissive output of LEDs (with `color` for RGB LEDs), translation
  and rotation of named nodes (switches, relays, motor shafts), visibility, plus warnings and
  measurements as labels anchored to a component, pin or net.
- States are keyed by component instance ID and survive scene updates.
- Malformed frames throw `SIMULATION_STATE_INVALID`; validate early with
  `validateSimulationFrame`.
- While no frame is applied, `getSimulationStatus().available` is `false`; show that to the
  user (the preview shows "Simülasyon: bağlı değil").
- Frames at simulation rate are fine: appearance-only changes do not redraw the shadow map.
- `displayText` is accepted but not rendered yet (no text rendering on component faces).
- A `SimulationResult` of the shared contract is converted with `frameFromCoreSimulationResult`
  (`@notreda/engine3d/core`); see part A, section A6.

## 7. Schematic and PCB (PC 5)

- `project.schematic` and `project.pcb` are opaque to the engine and preserved verbatim.
- Connectivity needs no synchronisation between the editors: both edit the same project
  through the core, and `nets` is derived from it.
- If the schematic owns connections that have no 3D wire yet, pass them as
  `externalLinks` (pairs of pin references) to `normalizeConnectivity` / the reducer context;
  they are merged into the nets.
- Cross-probing (selection, net highlight, focus) in both directions:

```ts
import { attachCrossProbe } from '@notreda/engine3d';
const detach = attachCrossProbe(engine, { send: bus.publish, subscribe: bus.subscribe });
```

  Messages carry stable IDs only: `{ type: 'select', origin, componentIds, wireIds }`,
  `{ type: 'highlightNet', origin, netId }`, `{ type: 'focusComponent', origin, componentId }`.

## 8. Electron and security

- The engine needs WebGL 2. `mount` throws `WEBGL_UNAVAILABLE` otherwise; show
  `engine.i18n.errorMessage(error)`.
- It works in a sandboxed, context-isolated renderer without Node.js integration.
- Content-Security-Policy used by the preview and verified by the end-to-end run (no
  violation is logged):

  ```
  default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:;
  connect-src 'self' blob:; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'
  ```

  No `unsafe-inline`, no `unsafe-eval`. The engine sets styles through the CSSOM only and
  creates no workers. `blob:` is there for images embedded in GLB files, which three.js
  decodes through blob URLs. That path has not been exercised: the test assets carry no
  textures.
- No network access, telemetry or persistent storage. (The preview stores its own autosave in
  `localStorage`; that is preview code.)
- Treat project files, definitions, assets and simulation frames as untrusted: use
  `parseProjectJson` / `importProjectDocument`, `registerComponentDefinitions` and
  `applySimulationState`, which validate.

## 9. Things the host decides

| Topic | How |
|---|---|
| Language | `createEngine({ locale })`, `engine.setLocale()`. Add languages with `engine.i18n.registerLocale('de', messages)`; missing keys fall back to Turkish |
| Graphics quality | `engine.setQuality('low' \| 'medium' \| 'high')`; persist the choice yourself |
| Saving the view | Call `engine.commitViewSettings()` before saving; it emits a non-undoable batch that stores camera and grid in `settings.engine3d` |
| Palette | `engine.beginPlacement(definitionId)` on click; for HTML drag and drop call `beginExternalDrag` / `endExternalDrag` |
| Messages | Subscribe to `message` and show `text` (already localized); `code` is stable for programmatic handling |
| Keyboard | Shortcuts act while the viewport has focus; `engine.focus()` moves the focus there. The bundled toolbars keep the focus on the viewport |
| Several viewports | One engine per viewport. Engines share nothing; each loads its own assets |
| IDs | Pass `idFactory` if the core wants to issue IDs |

## 10. Verification after integration

1. `SHARED_CONTRACT.md`, sections 8 to 11: what is translated, what was observed, what is open.
2. Validate real project files, definitions and command batches against `contracts/*.schema.json`.
3. Load a real exported component and read the asset validation messages.
4. Run `npm test` and `npm run test:e2e` in this package after any change to it.
5. Watch `projectChange` statistics (`SyncStats`): an edit should touch a handful of entities,
   not all of them.

## 11. Troubleshooting

| Symptom | Likely cause |
|---|---|
| Edits have no effect | The `command` batch was not applied, or `setProject` was not called with the new snapshot |
| Everything rebuilds on every edit | Snapshots are deep copies; share unchanged objects |
| Placement tool stays active after placing | The host applies batches asynchronously (section 3, rule 5) |
| Grey boxes instead of components | Asset failed to load or is still loading; see `message` events and `preloadAssets()` results |
| `ASSET_SCALE_MISMATCH` with ratio 1000 or 0.001 | Model exported in millimetres instead of metres, or the reverse |
| `CONNECTION_MISALIGNED` when applying a batch | A contact refers to a pin that is not in its socket: the transforms and contacts of the batch were changed inconsistently |
| Keyboard shortcuts do nothing | The viewport does not have the keyboard focus; call `engine.focus()` |
| `ENGINE_DISPOSED` | The engine was used after `dispose()`; create a new one |
