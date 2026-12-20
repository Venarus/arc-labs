# API reference of @notreda/engine3d

Four entry points (package version 0.4.0, `ENGINE_VERSION`):

| Import | Content | Depends on |
|---|---|---|
| `@notreda/engine3d` | Engine, commands, reference reducer and host, documents, connectivity, assets, localisation | `three` |
| `@notreda/engine3d/core` | The engine as a module of the NOTREDA Labs application (`@notreda/core`, contract 1.0.0): section 8 | `three` |
| `@notreda/engine3d/react` | `Engine3DViewport`, `NavigationToolbar`, `EditToolbar`, hooks | `react`, `react-dom` |
| `@notreda/engine3d/style.css` | Styles of the React toolbars | - |

`three`, `react` and `react-dom` are peer dependencies; nothing is bundled into `dist/`.
Type declarations are in `dist/types`. Everything listed here is exported from
`src/index.ts`, `src/integration/core/index.ts` or `src/integration/react/index.ts`; anything
else is internal. The core application needs only `@notreda/engine3d/core`, and of that only
`createEngine3DModule()`.

Conventions: lengths are millimetres, angles are degrees, the frame is right-handed with +Y
up. Methods that edit the project return `true` (or an ID) when the project **changed
synchronously**, i.e. when the host applied the emitted command batch and called
`setProject` before the `command` listener returned. With a host that applies batches later
they return `false` / `null` although the edit may still arrive; see `INTEGRATION_GUIDE.md`.

## 1. Lifecycle

```ts
import { createEngine, Engine3D } from '@notreda/engine3d';
const engine: Engine3D = createEngine(options);   // same as new Engine3D(options)
```

### Engine initialisation: `createEngine(options?: Engine3DOptions)`

| Option | Default | Meaning |
|---|---|---|
| `locale` | `'tr'` | Interface language. `'tr'` and `'en'` are built in |
| `quality` | `'medium'` | `'low'` (Düşük), `'medium'` (Orta), `'high'` (Yüksek) |
| `instancing` | `true` | Draw component parts with GPU instancing |
| `assetBaseUrl` | `''` | Base location for the relative `asset.uri` of definitions |
| `fetchAsset` | `fetch` | `(url, relativePath) => Promise<ArrayBuffer>`: custom loader (IPC, bundled resources, tests) |
| `assetValidation` | `'strict'` | `'lenient'` downgrades missing NOTREDA metadata to warnings |
| `idFactory` | `createId` | Source of new IDs (`cmp_…`, `wire_…`, `batch_…`, `sim_…`) |
| `history` | `null` | Undo / redo provider of the host (`HistoryPort`) |
| `powerPreference` | `'default'` | Passed to the WebGL context |
| `maxPixelRatio` | from the quality preset | Upper bound of the device pixel ratio, applied on top of the preset |
| `settings` | see below | Initial `InteractionSettings` |
| `validateSnapshots` | `false` | Validate every snapshot handed to `setProject` (integration aid) |

Constructing an engine needs no DOM and no GPU. Everything except drawing works without
`mount` (this is how the unit tests run).

### Viewport mounting

| Method | Description |
|---|---|
| `mount(container: HTMLElement): void` | Creates the canvas inside `container`, attaches input and starts rendering on demand. The canvas follows the size of the container. Throws `EngineError` `WEBGL_UNAVAILABLE` when no WebGL 2 context can be created |
| `unmount(): void` | Removes canvas, overlay and input, releases the WebGL context. Project, selection and camera are kept; `mount` can be called again |
| `focus(): void` | Moves the keyboard focus to the viewport so that shortcuts act on it |
| `isMounted`, `isDisposed` | State getters |

### Engine disposal

| Method | Description |
|---|---|
| `dispose(): void` | Releases geometries, materials, textures, cached assets, registered definitions, listeners and the WebGL context. Idempotent. Afterwards every call that needs a live engine throws `ENGINE_DISPOSED` |

### Component registration

| Method | Description |
|---|---|
| `registerComponentDefinition(definition): void` | Validates and registers one definition; throws `EngineError` when it is invalid. Instances that use it are rebuilt |
| `registerComponentDefinitions(definitions): { registered, rejected }` | Registers many; invalid ones are returned in `rejected` with their issues instead of throwing |
| `unregisterComponentDefinition(id): boolean` | Removes a definition |
| `getComponentDefinitions(): ComponentDefinition[]` | Registered definitions |
| `preloadAssets(ids?): Promise<AssetPreloadResult[]>` | Loads assets ahead of use; each result has `ok`, `loadTimeMs`, `warnings`, `error` |
| `engine.registry` | The `ComponentRegistry` (`get`, `require`, `lookup`, `has`, ...) |
| `engine.assets` | The `AssetManager` (`load`, `get`, `release`, `getStats`, ...) |

`loadComponentLibrary({ baseUrl, manifestPath, fetchText? })` reads a manifest and returns
`{ manifest, definitions, rejected }` (local library format, see `contracts/`).

### Project loading and scene updates

| Method | Description |
|---|---|
| `loadProject(project): Promise<void>` | Opens a project: clears selection and simulation display, renders the snapshot, waits for the required assets, applies `settings.engine3d` (camera, grid) or fits the view. Emits `projectLoad` |
| `setProject(project): SyncStats` | Renders a new authoritative snapshot. Only entities whose objects differ from the previous snapshot are touched. Emits `projectChange` with the returned statistics |
| `getProject(): Project` | The last snapshot the engine was given |
| `getProjectIndex(): ProjectIndex` | Lookup tables of that snapshot: components, wires and nets by ID, pin usage, net of a pin |
| `commitViewSettings(): boolean` | Emits a non-undoable `settings.update` batch with camera and grid settings (call before saving) |

The engine never modifies a project object. Hand it immutable snapshots that share unchanged
parts (as `applyBatch` produces them) to get selective updates.

### Command and event subscriptions

```ts
const off = engine.on('command', (batch) => { ... });   // returns an unsubscribe function
engine.off('command', listener);
```

| Event | Payload | When |
|---|---|---|
| `command` | `CommandBatch` | The user (or an API call) edited something. The owner of the project must validate and apply it |
| `projectChange` | `{ project, stats: SyncStats }` | A snapshot was rendered (scene update) |
| `projectLoad` | `Project` | `loadProject` finished |
| `selectionChange` | `SelectionState` `{ components: string[], wires: string[] }` | Selection changed |
| `hoverChange` | `HoverTarget` | Component, wire or connection point under the pointer changed; for pins it carries `compatible` and `reason` |
| `toolChange` | `ToolId` | Active tool changed |
| `operationChange` | `OperationKind \| null` | A drag, placement or wire construction started or ended |
| `wireDraftChange` | `WireDraftState \| null` | The wire under construction changed (start pin, number of routing points, colour) |
| `cameraChange` | `CameraState` | Camera moved |
| `message` | `EngineMessage` `{ level, code, key, text, timestamp }` | Information, warning or error for the user, localized |
| `historyRequest` | `'undo' \| 'redo'` | The user asked for undo / redo and no history port is attached |
| `historyChange` | `HistoryState` | Undo / redo availability may have changed |
| `qualityChange` | `QualityLevel` | Graphics quality changed |
| `simulationChange` | `SimulationStatus` | Simulation display started, changed or ended |
| `localeChange` | `string` | Interface language changed |
| `settingsChange` | `InteractionSettings` | Interaction settings changed |
| `mount`, `unmount`, `dispose` | element / `null` | Lifecycle |

`reportError(error)` publishes a host-side error (for example the reason a batch was
rejected) as a `message` event, with component IDs replaced by names.

### Undo and redo

| Method | Description |
|---|---|
| `setHistoryPort(port \| null)` | `HistoryPort { getHistoryState(), undo(), redo() }` supplied by the host |
| `undo(): boolean`, `redo(): boolean` | Delegates to the port; without a port emits `historyRequest` and returns `false` |
| `getHistoryState(): HistoryState` | `{ canUndo, canRedo, undoLabel, redoLabel }` |

The engine has no history of its own. One undoable `CommandBatch` is one undo step.

## 2. Editing

| Method | Description |
|---|---|
| `getTool()`, `setTool(tool)` | `'select'`, `'move'`, `'rotate'`, `'wire'`, and the navigation tools `'pan'` and `'orbit'`, with which the primary mouse button moves the camera and nothing can be picked (`isNavigationTool(tool)`, `NAVIGATION_TOOL_IDS`) |
| `getSelection()`, `setSelection({ components, wires })` | Selection by ID |
| `beginPlacement(definitionId): boolean` | Starts placing with the pointer; a click places, Escape or a secondary click cancels |
| `beginExternalDrag(definitionId)`, `endExternalDrag()` | For palettes that use HTML drag and drop: call on `dragstart` / `dragend`; dropping on the viewport places the component |
| `placeComponent(definitionId, position, rotationY?): string \| null` | Places without the pointer; the same snapping, resting and collision rules apply. `rotationY` is the heading in degrees (default 0) or `'auto'`: the heading of the model, or a quarter turn of it where only that seats the component without joining its pins through the host (since 0.4.0) |
| `transformComponent(id, transform): boolean` | Exact pose (numeric input). Seats are kept only when the new pose is itself a valid seat |
| `rotateSelection(degrees)`, `duplicateSelection()`, `deleteSelection()` | Actions on the selection |
| `connectPins(start, end): string \| null` | Creates a wire between two connection points after validating both; returns the wire ID |
| `setWireColor(color): boolean` | Colour for new wires; **also recolours the selected wires** |
| `setWireCurvature(wireId, curvature)`, `disconnectWireEnd(wireId, 'start' \| 'end')` | Wire edits |
| `setComponentLink(componentId, linkId, enabled)` | Switches a configurable link (split power rail) |
| `cancelOperation(): boolean` | Cancels the operation in progress ("Bağlantıyı İptal Et" for wires). Never changes the project |
| `highlightNet(netId \| null)` | Marks all pins of a net |
| `getSettings()`, `updateSettings(patch)` | `InteractionSettings`: `gridSnap` (true), `gridSize` (2.54), `pinSnap` (true), `rotationDragStep` (15), `wireColor`, `wireCurvature`, `wireDiameter`, `routingHeight` (18), `toolShortcuts` (true; `false` leaves the keys S / T / D / K to a host that shows the active tool itself) |
| `notify(level, key, params?)` | Shows a localized message of the engine's catalogue to the user (`message` event). For hosts and adapters |

**Automatic quarter turn (since 0.4.0).** While the user has not turned the preview of a component
that is being placed (R), the placement tool also tries the two quarter turns of its heading when
the heading has no seat, or only a seat that joins pins of the component through one conductor of
the host: an IC is put across the centre channel of a breadboard instead of along a terminal
strip. The requested heading wins every tie, so a component that seats cleanly is never turned;
pins the component joins itself (the two legs on one side of a push button) do not count. Once
the user presses R the heading is theirs. `PlacementRequest.quarterTurns` asks the resolver for
this, `PlacementResult.quarterTurns` (0, 1 or 3) reports what was added, and
`PlacementResolver.joinedPins(contacts, members)` counts the joined pins of a seat.

More detailed control is available on `engine.interaction` (`InteractionController`):
`nudgeSelection(dx, dz)`, `insertRoutePoint(wireId, spanIndex, position)`,
`removeRoutePoint(wireId, index)`, `beginWire(pin)`, `completeWire(pin)`, `selectAll()`,
`getHover()`, `getOperationKind()`, `getActiveRoutePoint()`, and the pointer / key entry
points `pointerDown / Move / Up`, `doubleClick`, `contextClick`, `keyDown`, which take
DOM-independent `PointerInfo` / `KeyInfo` objects (`engine.pointerAt(x, y, modifiers)` builds
one).

## 3. Camera

| Method | Description |
|---|---|
| `setView(preset, options?)` | `'top'`, `'front'`, `'right'` (also `'side'`), `'back'`, `'left'`, `'isometric'`, `'perspective'` |
| `zoomBy(factor)` | Multiplies the camera distance: below 1 zooms in, above 1 zooms out |
| `setProjection('perspective' \| 'orthographic')` | Keeps the apparent size at the focus point |
| `focusSelection(options?)`, `focusComponents(ids, options?)`, `fitAll(options?)`, `resetCamera(options?)` | Framing; `options` is `{ animate?, duration? }` |
| `getCameraState()`, `setCameraState(state, options?)` | `CameraState { projection, target, distance, azimuth, polar }` |
| `setCameraSensitivity({ orbit?, pan?, zoom? })` | 0.2 .. 3 |
| `engine.camera` | The `CameraController`: `orbitByPixels`, `orbitByAngles`, `panByPixels`, `zoomByFactor`, `zoomByWheel`, `fitBox`, `subscribe`, ... |

Limits: polar angle 0 .. 90 degrees (never below the bench, never flipped), distance
12 .. 6000 mm, target within 3000 mm of the origin and 0 .. 800 mm high. Non-finite input is
ignored.

## 4. Rendering

| Method | Description |
|---|---|
| `getQuality()`, `setQuality(level)` | Never affects project data, picking or snapping. Switching anti-aliasing recreates the WebGL context transparently |
| `setResolutionScale(scale)` | Additional render resolution factor, 0.25 .. 2 |
| `invalidate()` | Requests a frame (the engine renders on demand) |
| `renderNow()` | Renders one frame synchronously |
| `setContinuousRendering(enabled)` | Renders every display frame; for benchmarks |
| `setRenderingSuspended(suspended)`, `isRenderingSuspended()` | Stops drawing while the viewport is hidden. The project is still followed; the next frame after resuming shows the current state |
| `setGridVisible(visible)`, `isGridVisible()` | Grid lines of the bench. A view option: snapping to the grid is not affected |
| `captureImage(type?, quality?): string \| null` | Viewport as PNG / JPEG data URL |
| `getStats(): EngineStats` | `render` (frames drawn during the last second, mean time between those frames, mean CPU time, draw calls and triangles of the latest frame, geometries, textures, programs, canvas size, pixel ratio), `scene` (instances, pools, wires, triangles), `assets` (cached assets, geometries, materials, textures, bytes, load time). Rendering is on demand: `render.fps` is 0 while nothing changes and says how much was drawn, not how fast the renderer could draw; `1000 / render.frameTimeMs` is the pace of the frames that were drawn |
| `worldToViewport(position)`, `getPinWorldPosition(pin)` | Projection helpers |
| `setLocale(locale): boolean`, `engine.i18n` | `I18n`: `t(key, params)`, `registerLocale(locale, messages)`, `availableLocales`, `errorMessage(error)` |

## 5. Simulation state application

| Method | Description |
|---|---|
| `buildSimulationRequest(analysis?): SimulationRequest` | Components (ID, definition, simulation model, merged properties) and nets by ID. No results |
| `applySimulationState(frame: SimulationVisualFrame): void` | Displays externally computed states through the visual bindings of the definitions; shows warnings and measurements as labels. Throws `SIMULATION_STATE_INVALID` for malformed frames |
| `applySimulationResult(result: SimulationResult, source: string): void` | Same, for the shared entity |
| `clearSimulationState(): void` | Back to the neutral look; status becomes unavailable |
| `getSimulationStatus(): SimulationStatus` | `{ available, source, time, componentCount, warningCount, measurementCount }` |

The engine contains no solver. Until a frame is applied `available` is `false`.

## 6. Other exports of the main entry point

| Group | Exports |
|---|---|
| Contract types | `Project`, `ComponentDefinition`, `ComponentInstance`, `PinDefinition`, `PinReference`, `PinContact`, `Net`, `Wire`, `WireEndpoint`, `WireRoute`, `Transform3D`, `Vec3`, `SimulationRequest`, `SimulationResult`, `ComponentVisualState`, `SchematicDocument`, `PcbDocument`, `CameraState`, `Engine3DSettings`, ...; constants `SCHEMA_VERSION`, `ROTATION_ORDER` |
| Commands | `CommandBatch`, `EngineCommand` and the eleven command types, `CommandAction`, `ENGINE_COMMAND_TYPES`, `ENGINE3D_MODULE_ID`, `affectsConnectivity(command)` |
| Reference reducer | `applyBatch(project, commands, context)`, `applyCommand`, `tryApplyBatch` (returns `{ ok, project \| error }`), `normalizeConnectivity(project, context)`, `findMisalignedContact`, `MAX_ROUTE_POINTS` |
| Reference host | `LocalProjectHost` (`project`, `load`, `apply`, `dispatch`, `undo`, `redo`, `getHistoryState`, `subscribe`, `onRejected`), `connectLocalHost(engine, host)` |
| Documents | `createEmptyProject`, `validateProjectDocument`, `importProjectDocument`, `parseProjectJson`, `serializeProject`, `isSupportedSchemaVersion`, `nextDesignator` |
| Adapters | `ContractAdapter`, `createLocalContractAdapter`, `attachCrossProbe`, `CrossProbeMessage`, `CrossProbeTransport` |
| Simulation helpers | `buildSimulationRequest`, `validateSimulationFrame`, `frameFromSimulationResult`, `formatMeasurement`, `SIMULATION_UNAVAILABLE` |
| Connectivity | `buildNets`, `computePinPartition`, `arePinsConnected`, `ProjectIndex`, `usageCount`, `checkWireConnection`, `checkWireEndpoint`, `checkContact`, `resolvePinReference`, `canSeat`, `isPlugContact`, `isSocketContact`, `pinCapacity`, `wireEndStyleFor` |
| Components and assets | `ComponentRegistry`, `validateComponentDefinition`, `isComponentDefinition`, `loadComponentLibrary`, `AssetManager`, `describeUnsafePath`, `isSafeRelativePath`, `resolveAssetUrl`, `PIN_ANCHOR_TOLERANCE_MM` |
| Breadboards | `generateBreadboardDefinition(spec)`, `generateBreadboardLayout(spec)` |
| Errors | `EngineError` (`code`, `params`, `issues`), `isEngineError`, `ENGINE_ERROR_CODES`, `ValidationIssue`, `hasErrors` |
| Utilities | `createId`, `createSequentialIdFactory`, `isValidId`, `composeTransform`, `decomposeTransform`, `transformsEqual`, `metersToMillimeters`, `millimetersToMeters`, `STANDARD_PITCH_MM` |
| Constants | `QUALITY_LEVELS`, `QUALITY_PRESETS`, `DEFAULT_CAMERA_STATE`, `TOOL_IDS`, `WIRE_COLOR_PALETTE`, `DEFAULT_WIRE_COLOR`, `DEFAULT_WIRE_CURVATURE`, `DEFAULT_WIRE_DIAMETER`, `DEFAULT_LOCALE` |

### Error codes

Every refusal has a stable code (`EngineErrorCode`), parameters and a localized message
(`engine.i18n.errorMessage(error)`). Groups: project (`PROJECT_INVALID`,
`SCHEMA_VERSION_UNSUPPORTED`, `ID_INVALID`, `ID_DUPLICATE`), references (`COMPONENT_NOT_FOUND`,
`DEFINITION_NOT_FOUND`, `DEFINITION_INVALID`, `PIN_NOT_FOUND`, `WIRE_NOT_FOUND`,
`NET_NOT_FOUND`, `CONTACT_NOT_FOUND`), connections (`CONNECTION_SAME_PIN`,
`CONNECTION_SAME_COMPONENT`, `CONNECTION_INCOMPATIBLE`, `CONNECTION_OCCUPIED`,
`CONNECTION_DUPLICATE`, `CONNECTION_MISALIGNED`), wires (`WIRE_ENDPOINT_INVALID`,
`WIRE_ROUTE_INVALID`, `WIRE_COLOR_INVALID`), edits (`TRANSFORM_INVALID`, `COMMAND_INVALID`,
`COMPONENT_LOCKED`, `PLACEMENT_COLLISION`, `PLACEMENT_REQUIRES_HOST`,
`PLACEMENT_TILT_NOT_ALLOWED`), assets (`ASSET_PATH_UNSAFE`, `ASSET_LOAD_FAILED`,
`ASSET_FORMAT_UNSUPPORTED`, `ASSET_UNITS_UNSUPPORTED`, `ASSET_EMPTY`, `ASSET_SCALE_MISMATCH`,
`ASSET_METADATA_MISSING`, `ASSET_DEFINITION_MISMATCH`, `ASSET_PIN_ANCHOR_MISSING`,
`ASSET_PIN_ANCHOR_MISMATCH`, `ASSET_PIN_ANCHOR_UNKNOWN`, `ASSET_BINDING_NODE_MISSING`), engine
(`ENGINE_DISPOSED`, `ENGINE_NOT_MOUNTED`, `WEBGL_UNAVAILABLE`), simulation
(`SIMULATION_UNAVAILABLE`, `SIMULATION_STATE_INVALID`) and history (`HISTORY_UNAVAILABLE`).

## 7. React bindings (`@notreda/engine3d/react`)

```tsx
import { EditToolbar, Engine3DViewport, NavigationToolbar } from '@notreda/engine3d/react';
import '@notreda/engine3d/style.css';

<Engine3DViewport engine={engine} onMountError={(error) => ...}>
  <EditToolbar engine={engine} />
  <NavigationToolbar engine={engine} />
</Engine3DViewport>
```

| Export | Description |
|---|---|
| `Engine3DViewport` | Mounts the engine when it appears and unmounts it when it disappears. Props: `engine`, `className?`, `style?`, `onMountError?`, `children?` (overlays next to the canvas). The engine itself outlives the component |
| `NavigationToolbar` | Perspektif / Ortografik, Üst / Ön / Yan / İzo, Seçilene Odaklan, Tümünü Sığdır, Kamerayı Sıfırla, Hareket Hassasiyeti. Props: `engine`, `className?` |
| `EditToolbar` | Seç / Taşı / Döndür / Kablo Bağla, rotate left / right, Çoğalt, Sil, Geri Al / Yinele, and "Bağlantıyı İptal Et" while a wire is under construction. Props: `engine`, `className?`, `vertical?` |
| `useEngineValue(engine, events, read)` | Reads a value and re-reads it when one of the events fires |
| `useEngineEvent(engine, event, handler)` | Subscribes for the lifetime of the component |
| `useEngineText(engine)` | Translation function that re-renders on language change |
| `useViewportFocusKeeper(engine)` | Props for a toolbar container: mouse clicks on its buttons leave the keyboard focus on the viewport |
| `Icon` | The inline SVG icons of the toolbars |

All labels and tooltips come from the engine's catalogue, Turkish by default. The components
are thin views over the public API; a host may replace them entirely.

## 8. The core module (`@notreda/engine3d/core`)

Everything that knows the shared contract of `@notreda/core` (contract 1.0.0) is behind this
entry point. How to install it: `INTEGRATION_GUIDE.md`, part A. What it translates:
`SHARED_CONTRACT.md`, sections 8 and 9.

### The module

```ts
import { createEngine3DModule } from '@notreda/engine3d/core';
export default createEngine3DModule(options?);      // a NotredaModule<'@notreda/engine3d'> of the core
```

| Export | Description |
|---|---|
| `createEngine3DModule(options?: Engine3DModuleOptions): CoreEngine3DModule` | The module object: `manifest` (ID, `ENGINE_VERSION`, contract version, display name, capabilities `engine3d.viewport`, `engine3d.placement`, `engine3d.wiring`, `engine3d.breadboard`), `activate(context)` and `deactivate()`. May be activated again after `deactivate()` |
| `Engine3DModuleOptions` | `quality` (`'medium'`), `assetValidation` (`'lenient'`), `resolveAssetUrl(relativePath, context)` (default: the component library's `resolveAssetUrl`, else `context.assets.resolveUrl`), `onViewportCreated(engine, viewport)` |
| `createTestLibraryModule(options?): CoreComponentLibraryModule` | **Temporary.** The nine test components of this package as a `@notreda/components` module, for trials before PC 3's library exists. Needs `assets/test` copied to `module-assets/test` of the core |
| `ENGINE3D_MODULE_ID`, `CONTRACT_VERSION`, `CONVENTIONS` | `'@notreda/engine3d'`, `'1.0.0'`, the conventions of the contract (vendored) |

### The viewport handed to the core

`activate(context).createViewport(container, options)` returns the core's `Engine3DViewport`:

| Method | Description |
|---|---|
| `setView(orientation)` | `'isometric'`, `'top'`, `'front'`, `'right'`, `'back'`, `'left'`. `'bottom'` shows a message and changes nothing |
| `zoom('in' \| 'out')`, `zoomToFit()` | Camera distance in steps of 0.8; fit to the circuit |
| `setTool(tool)` | `'select'`, `'move'`, `'rotate'`, `'wire'`, `'pan'`, `'orbit'` |
| `setGridVisible(visible)` | Grid lines of the bench |
| `beginPlacement(definitionId)` | Starts placing with the pointer. Throws when the definition cannot be used or no project is open, so that the core can fall back to its own way of adding |
| `beginDragPlacement(definitionId): boolean`, `endDragPlacement()` | HTML drag and drop from the library of the host: the host calls the first in `dragstart` (and does not start the drag when it returns `false`) and the second in `dragend`. While the drag is over the view the preview follows it; a drop places the component |
| `setActive(active)` | `false` suspends drawing while the view is hidden |
| `getStats()` | `{ drawCalls, triangles }` of the last frame; `fps` and `frameTimeMs` only while the engine is redrawing; `null` before the first frame |
| `dispose()` | Frees the engine, the canvas and the WebGL context |
| `applySimulationResult(result \| null, options?)` | Not part of the core's interface: shows a `SimulationResult` of the contract (only `status: 'completed'`), `null` returns to the neutral look. Options: `source`, `netVoltages`, `pinCurrents`, `sampleIndex` |
| `engine` | The `Engine3D` behind the viewport, for diagnostics and tests |

`createViewport` options of the core that are honoured: `gridVisible`, `gridSize`, `tool`,
`orientation`, `powerPreference`, `maxPixelRatio`.

### The parts, for hosts that wire things differently

| Export | Description |
|---|---|
| `CoreBridge(engine, context, options?)` | Connects one engine to a `ModuleContext`: `connect()`, `dispose()`, `ensureDefinition(id)`, `beginPlacement(id)`. Keeps project, selection, undo / redo, definitions, grid settings and language in step. Options: `views` (`ViewMemory`: camera per project), `idFactory`, `reported` |
| `ProjectMapper({ lookup, getLocale?, getCamera? })` | `toEngineProject(document)`: contract project -> engine project. Unchanged parts keep their identity between calls. `invalidateDefinitions()`, `reset()`, `getClassification()` |
| `toEngineProject(document, lookup)` | One-off conversion without caches |
| `classifyWires(document, lookup)`, `linkStates`, `linkBridgePins`, `bridgeBelongsToLink` | How the wires of a document are read: jumpers, seats, bridges of configurable links |
| `translateBatch(batch, context): Translation` | Engine command batch -> one command of the core (`command`, `label`, `omitted`). Throws `EngineError` when the batch refers to something that does not exist |
| `toEngineDefinition(definition, { language? })`, `toCoreDefinition(definition)` | Component definitions in both directions |
| `readDefinitionExtension(definition)`, `defaultBounds(dimensions)`, `DEFINITION_EXTENSION_VERSION` | The engine data of a definition and the defaults without it |
| `DefinitionSync(registry, definitions, onProblem)` | Registers definitions of the host with the engine when they are needed |
| `readProjectExtension(document)`, `serializeProjectExtension(extension)`, `isEmptyProjectExtension`, `EMPTY_PROJECT_EXTENSION`, `PROJECT_EXTENSION_VERSION` | Wire styles and loose wires in `Project.extensions['@notreda/engine3d']` |
| `transformToEngine`, `transformToCore`, `rotationToEngine`, `rotationToCore` | Euler order X, Y, Z of the contract <-> Y, X, Z of the engine |
| `frameFromCoreSimulationResult(result, options?)`, `SIMULATION_MODULE_ID` | `SimulationResult` of the contract -> `SimulationVisualFrame`; `null` unless the simulation completed |
| `toCoreSelection(selection)` | The one object the shared selection can hold for a selection of the engine |
| Types `Core*` | Structural copies of the host interfaces the engine relies on (`CoreModuleContext`, `CoreProjectCommand`, `CoreEngine3DViewport`, ...) and of the contract entities (`CoreProject`, `CoreWire`, ...). The core's own types can be passed wherever they are expected; `npm run typecheck:core` checks that against the sources of the core |

Nothing in this entry point holds project state: the document of the core is the only one.

## 9. Not part of the API

`engine.debug` (scene, collision world, placement resolver, picker, render system),
`engine.pointerAt`, `engine.setHeadlessViewport`, everything under `src/preview` and everything
under `integration-kit/` except the two adapter files exist for tests, benchmarks, trials and
the standalone preview. They may change without notice.
