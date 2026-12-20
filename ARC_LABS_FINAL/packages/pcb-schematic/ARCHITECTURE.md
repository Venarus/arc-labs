# Architecture

`@notreda/pcb-schematic` is one of five NOTREDA Labs modules. It owns the 2D schematic editor, the PCB editor,
the checking engines, the 3D PCB viewer and the manufacturing exporters. It does **not** own the application
shell, the authoritative project state, the 3D breadboard workspace, the component model library or the circuit
simulator. Size: 110 source files, about 30 400 lines of TypeScript / TSX / CSS under `src`.

## 1. Layers

Dependencies point downwards only.

```
 preview        src/preview                       standalone Turkish app + Electron shell (NOT part of the module)
 ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
 react entry    src/react.ts  src/ui  src/integration/mount.tsx       workspaces, editors, panels, mount functions
 viewer entry   src/viewer3d                                          Three.js scene builder and view
 worker entry   src/workers/engine.worker.ts                          DRC, autorouter, zone fill, export
 ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
 integration    src/integration (module, adapters, store, projectBuilder)   public API, contract adapters
 engines        erc  drc  routing  autorouting  copper-zones  export  netlist
 domain         schematic  pcb  connectivity  symbols  footprints  layers
 foundation     shared (types, commands, applyCommand, validate, units, ids, limits, errors)  geometry  locales
```

| Entry point | Import | Contains | Peer dependencies |
| --- | --- | --- | --- |
| Headless | `@notreda/pcb-schematic` | Types, commands, engines, libraries, `createPcbSchematicModule` | none |
| React | `@notreda/pcb-schematic/react` | Workspaces, editors, panels, mount functions | `react`, `react-dom`; `three` only when a 3D viewer is rendered |
| Viewer | `@notreda/pcb-schematic/viewer3d` | `buildPcbScene`, `Pcb3DView`, `attachModel` | `three` |
| Worker | `@notreda/pcb-schematic/workers/engine.worker` | Worker script | none |
| Styles | `@notreda/pcb-schematic/style.css` | Stylesheet of the React components | — |

The headless entry imports neither React nor Three.js, so the engines run in Node.js, in workers and in tests
(`dist/index.js` was loaded in plain Node.js to run ERC, DRC and export on an example — see `TEST_REPORT.md`).

## 2. State and data flow

```
 host (@notreda/core)                         @notreda/pcb-schematic
 ┌──────────────────────┐   snapshot          ┌──────────────────────────────────────────┐
 │ authoritative Project│ ───────────────────▶│ module.loadProject(snapshot)             │
 │                      │                     │   adaptProjectSnapshot → validateProject │
 │ apply EditCommand    │◀─────────────────── │ module.on('command', …)   (user edits)   │
 └──────────────────────┘   EditCommand       └──────────────────────────────────────────┘
```

- **The project is immutable.** Editors render the snapshot they are given and never mutate it.
- **Every edit is an `EditCommand`** (`src/shared/commands.ts`): a small tagged union of leaf commands plus `batch`.
  One user action is one batch, hence one undo step.
- **`applyCommand(project, command)`** (`src/shared/applyCommand.ts`) is the reference reducer: pure, structural
  sharing, validates the command and returns the new project **and the inverse command**. The host can use it or
  implement the same commands in its own store.
- **Two modes** of `createPcbSchematicModule`:
  - `controlled` — the host owns the project. `dispatch` only emits `command`; nothing changes until the host
    calls `loadProject` with the new snapshot. Undo / redo belong to the host: the undo buttons and shortcuts of
    the editors emit a `history` request, and the host reports with `setHistoryState` whether it can undo / redo.
    A snapshot that needs no repair is held as the very object the host passed, so structural sharing between two
    snapshots survives and the caches that are keyed by document objects stay warm.
  - `standalone` — the module applies commands itself through `createProjectStore` (history of 200 steps) and
    emits `project`. Used by the preview application and by tests.
- **Selection** is shared (`componentIds`, `netIds`, `items`): selecting a symbol selects its component, so the PCB
  editor (and the host's 3D workspace) can highlight the same part.

## 3. Electrical connectivity

`project.nets` (pins referenced by component id + pin id) is the single connectivity model. The module does not
keep a second one.

- **Schematic connectivity is explicit.** A wire end is a reference to a pin, a junction, a power port, a net label
  or a free point (`SchematicWireEnd`). `analyzeSchematic` builds the connected groups with a union-find over those
  references; coordinates are never consulted. Crossing wires share no reference and are not connected; an
  explicit `SchematicJunction` is required.
- **`deriveNets`** turns the groups into nets while keeping net identifiers stable: previous nets and new groups are
  matched one-to-one by pin overlap (largest overlap first), so a net that is extended, shortened or split keeps its
  id on the part with the most common pins and only genuinely new groups get a new id. Names are stable as well:
  power-port names win over global labels, those over local labels, and automatic names (`N$1`, …) are kept until
  an explicit name exists.
  The schematic only governs pins it actually draws: pins of components that exist only in another workspace keep
  their previous net membership.
- Every schematic operation appends one `nets.replace` to its batch (`withNetSync`), so the drawing and the nets
  change in the same undoable command.
- The **ERC rule `ERC_INCONSISTENT_CONNECTIVITY`** reports any difference between `project.nets` and the nets the
  schematic implies, and `ERC_VISUAL_OVERLAP` reports things that look connected but are not.

## 4. PCB pipeline

```
 PcbDocument + libraries ──flattenPcb──▶ FlatPcb (integer nm shapes, spatial index, cached per document object)
        │                                   │
        │                                   ├─ analyzeCopper ─▶ copper islands, near pairs, ratsnest
        │                                   ├─ runDrc
        │                                   ├─ RouteSession / checkTrack / checkVia     (manual routing)
        │                                   ├─ autoroute
        │                                   ├─ fillZones
        │                                   ├─ exportManufacturing (Gerber, drill, BOM, pick-and-place)
        │                                   └─ buildPcbScene (3D)  and  renderPcb (2D)
```

Everything downstream of `flattenPcb` works on the same exact geometry, so the picture, the checks and the
exported files cannot drift apart.

- **Shape kernel** (`src/geometry/shapes.ts`): a copper shape is a rounded convex polygon — the Minkowski sum of a
  convex core (point, segment, convex polygon) and a disc. Clearance is `dist(coreA, coreB) − rA − rB`, computed
  analytically in integer nanometres. Validated against Shapely / GEOS reference values (`tests/fixtures`).
- **Copper connectivity** (`src/pcb/connectivity.ts`): two items are joined when their shapes touch on a common
  copper layer. The same pass lists different-net pairs closer than a clearance (for DRC) and produces the
  ratsnest as a minimum spanning forest over the islands of each net.
- **Zones** use integer polygon clipping (Clipper, 10 nm units); the result is stored in the document with a hash of
  its inputs, so a stale fill is detected (`DRC_ZONE_STALE`) instead of being trusted.

## 5. Rendering

### 2D editors: Canvas 2D

Both editors use immediate-mode Canvas 2D in document millimetres with two stacked canvases
(`src/ui/CanvasStage.tsx`):

| Technique | Implementation |
| --- | --- |
| Selective redraw | The **document** layer is redrawn only when content or view changes; tool previews, the cursor, rubber bands and the ratsnest preview live on a cheap **overlay** layer |
| Viewport culling | `renderSheet` / `renderPcb` skip objects outside the visible rectangle |
| Level of detail | Pin names / numbers, grid lines and pad numbers are omitted below a zoom threshold |
| Pan cache | While a heavy document is panned, a frame that is larger than the viewport (half a viewport on every side, at most 12 MP) is rendered once and then only moved; zooming and edits draw directly |
| Derived data caching | `indexSheet`, `analyzeSchematic`, `flattenPcb`, `copperConnectivity` are cached per document object (WeakMap) |
| Frame coalescing | At most one redraw per animation frame |

Canvas was chosen after measuring (see `PERFORMANCE_REPORT.md`): with the pan cache the 500-component benchmark
schematic pans at the display's frame interval (13.3 ms median, 75 Hz display), while an equivalent retained SVG
tree of 6 410 elements needed 21 – 27 ms per frame (median, two runs) and 63 – 114 ms to build. Canvas also keeps hit testing and
editing under the control of the controllers, which are plain classes without DOM dependencies
(`SchematicController`, `PcbController`) and are tested without a browser.

### 3D viewer: Three.js

- `buildPcbScene` creates the scene from the PCB document: an extruded board with real holes and cutouts, one merged
  geometry per material and side (copper, pads, silkscreen, barrels) — 18 draw calls for an example board.
- Rendering is **on demand** (no permanent animation loop): a frame is drawn when the camera or the content
  changes.
- Component bodies are procedural placeholders (`userData.placeholder = true`) until a GLB is supplied through
  `resolveModelUrl`; models are loaded lazily, cached per URL and attached with `attachModel`.
- `dispose()` releases geometries, materials, the environment texture, the WebGL context and the canvas.
- Without WebGL the viewer shows a notice and reports `capabilities.viewer3d = false`; the 2D editors are unaffected.
- Three.js is loaded on demand: `Pcb3DViewer` imports the viewer code with a dynamic `import()` the first time
  a viewer is mounted. `dist/react.js` therefore has no static import of `three` (checked by
  `tests/integration-examples.test.ts`), and in the preview the viewer is a separate chunk (683 kB minified,
  about 170 kB gzip) that the 2D editors never download. If that chunk cannot be loaded the viewer shows the same
  notice as for a missing WebGL context.

## 6. Workers and cancellation

`EngineClient` (`src/workers/client.ts`) runs `drc`, `erc`, `autoroute`, `zones` and `export` tasks.

- With a `workerFactory` the task runs in `engine.worker.ts`; workers are pooled and reused.
- Cancellation has two stages: a cooperative `cancel` message first; if the worker does not answer within
  `terminateGraceMs` (400 ms by default) it is terminated and the job rejects with `CancelledError`.
- Without workers (Node.js, tests, a host that forbids them, or a factory that throws) the same task runs on the
  calling thread, still asynchronous, yielding to the event loop every 12 ms and still cancellable.
- Runtime-registered symbols and footprints travel with every request (`LibraryPayload`), so a worker checks the
  same libraries as the UI thread.
- Long engines accept a `TaskContext` (`isCancelled`, `reportProgress`, `checkpoint`).

The live ERC of the schematic workspace and the interactive clearance check of manual routing run on the UI
thread; they are small and debounced (ERC: 250 ms).

## 7. Localisation

`src/locales`: flat dictionaries with `{placeholder}` interpolation. Turkish (`tr`) is the default and the fallback,
English (`en`) is complete (534 keys each, parity is tested). `registerLocale(code, messages)` adds a language at
runtime. Engines return both the localised message and `messageKey` + `params`, so a host can re-translate.
Source identifiers and developer documentation are English.

## 8. Validation and security

| Concern | Measure |
| --- | --- |
| Untrusted project files | `validateProject` type-checks every field, bounds sizes and coordinates (`src/shared/limits.ts`), rejects `__proto__`; nothing from a document is executed |
| Untrusted symbol / footprint definitions | `validateSymbolDefinition`, `validateFootprintDefinition` (every graphic primitive, pad, drill, model path) |
| Commands | `applyCommand` rejects unknown or inconsistent commands without changing the project |
| Expensive operations | Router grid cells, A* expansions, zone obstacles and export file counts are bounded; long tasks are cancellable |
| File names and paths | Exports are produced in memory with relative names; `isSafeRelativeName`, `resolveInsideDirectory`, `isPortableAssetPath` reject traversal, absolute paths, drive letters and device names |
| Spreadsheet formula injection | `csvField` neutralises cells that a spreadsheet would execute |
| Electron preview shell | Context isolation, sandbox, no Node.js in the page, custom `notreda://` scheme limited to `dist-preview`, navigation and new windows denied, all permission requests denied, two IPC calls with validated names |
| Content Security Policy | Production preview: `default-src 'self'`, no inline scripts, no `eval` |
| Privacy | No network requests, no telemetry, no personal data; projects are stored only where the user saves them (the preview autosaves to `localStorage`) |

## 9. Errors

Engines and the API throw or emit `ModuleError` with a `code`:
`INVALID_DOCUMENT`, `UNSUPPORTED_SCHEMA_VERSION`, `UNKNOWN_SYMBOL`, `UNKNOWN_FOOTPRINT`, `UNKNOWN_COMPONENT`,
`INVALID_COMMAND`, `LIMIT_EXCEEDED`, `CANCELLED`, `WORKER_FAILED`, `WEBGL_UNAVAILABLE`, `UNSAFE_PATH`,
`EXPORT_FAILED`, `DISPOSED`. `CancelledError` is the `CANCELLED` subclass.

## 10. Extending

| To add | Change |
| --- | --- |
| A symbol / component definition | `definePart` + `registerSymbol` / `registerComponentDefinition` (runtime) or a file under `src/symbols/library` (built in) |
| A footprint | `registerFootprint` or `createCustomFootprint` (runtime), `src/footprints/library.ts` (built in) |
| A language | `registerLocale` |
| More copper layers | Extend `CopperLayerId` / `COPPER_ORDER` in `src/layers/layers.ts`; engines iterate over `stackup.copperLayers` and use the bit masks from that file. Export naming and `isSupportedStackup` need the new layers too |
| An ERC / DRC rule | Add the id to `ERC_RULES` / `DRC_RULES`, the message key to both dictionaries, the check, and a correct + incorrect fixture test |
