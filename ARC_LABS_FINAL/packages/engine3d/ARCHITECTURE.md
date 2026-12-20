# Architecture of @notreda/engine3d

This document explains how the 3D engine is built and why. For the public API see
`API_REFERENCE.md`; for the data contract see `SHARED_CONTRACT.md`.

## 1. Guiding decisions

| Decision | Consequence |
|---|---|
| **The core application owns the project.** | The engine renders the project snapshot it is given and keeps no project state of its own. Every user edit leaves the engine as a typed command batch (`command` event); the scene only changes when the owner hands back a new snapshot (`setProject`). |
| **Connectivity is identifier based, never geometric.** | Nets are derived from four kinds of explicit records only: wires with two attached ends, pin contacts (`ComponentInstance.contacts`), connection groups and enabled configurable links of component definitions. Two wires that cross, or two parts that touch, are not connected unless such a record exists. |
| **Metadata, not meshes, defines behaviour.** | Picking, snapping, collision and pin positions use the component definitions (pins, collision boxes, placement rules). Geometry is only drawn. The same logic therefore runs without a GPU (all unit tests) and is independent of the graphics quality. |
| **Render on demand.** | A frame is drawn only when something changed. An idle workspace uses no GPU and no CPU time. |
| **No hidden globals.** | Everything hangs off one `Engine3D` instance. Several engines can exist side by side; `dispose()` releases everything. |
| **React is optional.** | The engine core depends on three.js only. `@notreda/engine3d/react` adds thin, replaceable components. The standalone preview is a separate application that is not exported. |

## 2. Layers

```
                          +------------------------------------------+
   host (core app) -----> |  Engine3D  (src/engine/Engine3D.ts)      | -----> events: command,
   setProject / loadProject|  public facade, lifecycle, events        |        selectionChange, ...
                          +----+-----------+-----------+-------------+
                               |           |           |
          +--------------------+   +-------+------+   ++---------------------+
          | SceneController    |   | Interaction  |   | CameraController     |
          | snapshot -> scene  |   | Controller   |   | orbit / pan / zoom   |
          | (selective sync)   |   | tools + ops  |   | views, limits        |
          +--+------+------+---+   +--+-----+-----+   +----------------------+
             |      |      |          |     |
   +---------+  +---+---+  +------+   |  +--+----------------+   +--------------------+
   | Instance|  | Wire  |  | Lab  |   |  | Picker            |   | RenderSystem       |
   | PoseStore| | Scene |  | Env. |   |  | CollisionWorld    |   | WebGL renderer,    |
   | Component| | Mgr   |  |      |   |  | PlacementResolver |   | on-demand loop,    |
   | Visual  |  |       |  |      |   |  +-------------------+   | quality presets    |
   | Instancing| |      |  |      |   |                          +--------------------+
   +----+----+  +---+---+  +------+   |
        |           |                 v
   +----+-----------+----+    +----------------------------------------------+
   | AssetManager         |   | integration: commands, projectReducer,       |
   | GLB / glTF pipeline  |   | projectDocument, LocalProjectHost,           |
   | MaterialLibrary      |   | simulation, crossProbe, contractAdapter      |
   +----------------------+   +----------------------------------------------+
        |                              |
   +----+------------------------------+----------------------------------------+
   | connectivity: unionFind, netBuilder, ProjectIndex, compatibility,          |
   | connectionValidation      components: ComponentRegistry, definitions       |
   +----------------------------------------------------------------------------+
   | shared: contract types, math, units, ids, errors        locales: tr, en    |
   +----------------------------------------------------------------------------+
```

Dependencies only point downwards. `shared`, `connectivity`, `components`, `breadboard` and
most of `integration` contain no three.js rendering code and no DOM access.

## 3. Folder map

| Folder | Responsibility | Main files |
|---|---|---|
| `src/shared` | Local copy of the shared contract, math helpers (mm / degrees, Euler order YXZ), unit conversion, IDs, error codes | `contract.ts`, `math.ts`, `units.ts`, `ids.ts`, `errors.ts` |
| `src/connectivity` | Net derivation and connection rules | `netBuilder.ts`, `unionFind.ts`, `ProjectIndex.ts`, `compatibility.ts`, `connectionValidation.ts` |
| `src/components` | Definition validation and resolution, registry, instance poses, per-instance visuals | `definitionValidation.ts`, `resolvedDefinition.ts`, `ComponentRegistry.ts`, `InstancePoseStore.ts`, `ComponentVisual.ts`, `libraryLoader.ts` |
| `src/breadboard` | Breadboard definitions from explicit layouts | `breadboardGenerator.ts`, `breadboardModels.ts` |
| `src/assets` | GLB / glTF loading, validation, caching, disposal; GLB writer and procedural test assets | `AssetManager.ts`, `MaterialLibrary.ts`, `pathSafety.ts`, `glb/GlbWriter.ts`, `procedural/*` |
| `src/camera` | Camera model and navigation | `CameraController.ts` |
| `src/rendering` | Renderer, frame statistics, environment, instancing, overlays, quality presets | `RenderSystem.ts`, `FrameStatistics.ts`, `LabEnvironment.ts`, `InstancedPartPool.ts`, `SelectionOverlay.ts`, `MarkerLayer.ts`, `GhostVisual.ts`, `OverlayLayer.ts`, `quality.ts` |
| `src/wires` | Wire paths, tube geometry, wire scene objects | `wirePath.ts`, `WireTubeGeometry.ts`, `WireSceneManager.ts`, `wireStyle.ts` |
| `src/interaction` | Input, picking, collision, placement, tools and operations | `InputManager.ts`, `InteractionController.ts`, `Picker.ts`, `collision.ts`, `placementResolver.ts`, `operations/*` |
| `src/engine` | Facade and scene synchronisation | `Engine3D.ts`, `SceneController.ts`, `TypedEmitter.ts` |
| `src/integration` | Everything another module touches: commands, reference reducer, project documents, reference host, simulation and cross-probe boundaries, React bindings | `commands.ts`, `projectReducer.ts`, `projectDocument.ts`, `LocalProjectHost.ts`, `connectLocalHost.ts`, `simulation.ts`, `crossProbe.ts`, `contractAdapter.ts`, `react/*` |
| `src/integration/core` | The engine as a module of `@notreda/core`, contract 1.0.0 (section 14) | `createCoreModule.ts`, `CoreBridge.ts`, `projectMapper.ts`, `commandTranslator.ts`, `definitions.ts`, `extension.ts`, `transforms.ts`, `simulationAdapter.ts`, `hostTypes.ts`, `contract/*` |
| `src/locales` | Turkish (reference) and English catalogues | `tr.ts`, `en.ts`, `I18n.ts` |
| `src/preview` | Standalone engineering preview (not exported) | `App.tsx`, `previewWorkspace.ts`, `demoProject.ts`, `automation.ts`, `electron/*` |

## 4. The edit loop

```
 pointer / key                                             host (core application)
      |                                                              |
      v                                                              |
 InputManager -> InteractionController -> Operation (preview only)   |
                                             |                       |
                                             | emitBatch()           |
                                             v                       |
                                   Engine3D "command" event  ------> validate + apply
                                                                     (reference: applyBatch)
                                                                     |
 Engine3D.setProject(snapshot) <------------------------------------ new snapshot
      |
      v
 SceneController.sync()  ->  only changed instances / wires are touched  ->  one frame
```

1. **Preview.** While the user drags, an operation shows the result through *overrides*
   (`InstancePoseStore.setOverride`, `WireSceneManager.setRouteOverride / setEndOverride`).
   The project is untouched; cancelling just drops the overrides.
2. **Command.** On release the operation emits one `CommandBatch`. The batch is what the user
   did, expressed with stable IDs: for example `pin.disconnect`, `component.transform`,
   `pin.connect` for a resistor that was moved to other holes.
3. **Apply.** The host applies the batch atomically or rejects it. `applyBatch` in
   `src/integration/projectReducer.ts` is the executable specification of the semantics; the
   standalone preview and all tests use it through `LocalProjectHost`.
4. **Snapshot.** The host hands the new project to `setProject`. The engine never assumes that
   its batch was applied: what is rendered is always what the host says.

Undo and redo follow the same path: the engine asks the host through a `HistoryPort`
(`undo()`, `redo()`, `getHistoryState()`), the host answers with a snapshot. The engine keeps
no history. Without a history port the engine emits `historyRequest`.

### Selective scene updates

Snapshots are immutable and share unchanged objects. `SceneController.sync` therefore compares
by identity:

- an instance whose object is the same as before is skipped entirely;
- a changed transform updates one pose and one instance matrix per part;
- wires are rebuilt when a shape or endpoint changes; unrelated moving bodies trigger a rebuild
  only if the wire depended on them or their updated oriented bounds meet the drawn tube / loose plug.
  `WireObstacles` caches pose-local body boxes and expands the segment test by the cable radius in
  world mm. For an obstructed user span a bounded visibility search chooses clear top / side guides;
  even the rounded bends are chord-tested. Dense obstacles have a verified overpass fallback. The
  drawn polyline maps back to original span indices; connectors, picking, previews and handles use
  the same routed path. Automatic guides are never stored in the electrical project;
- a colour or net change of a wire swaps a shared material and rebuilds nothing.

`tests/engine/engine.test.ts` ("touches only the entities that changed", "rebuilds only the
wires attached to a moved component"), `tests/wires/obstacles.test.ts` and `tests/performance/scaling.test.ts` assert this.

## 5. Electrical connectivity

`buildNets` (`src/connectivity/netBuilder.ts`) runs a union-find over the pins that are
explicitly referenced:

1. wires whose two ends are attached to pins;
2. pin contacts: pin P of instance A is seated in pin Q of instance B;
3. connection groups of the definitions (a breadboard strip, the two legs on one side of a
   push button), joined through one virtual node per (instance, group);
4. enabled configurable links (the bridge between two halves of a power rail), per instance;
5. optional external links supplied by another editor.

Net identities are stable: a new partition inherits the ID and name of the previous net with
which it shares the most pins, so moving parts, undo and redo keep `net.id` and `net.name`.

Because geometry is never consulted, **a breadboard that is moved or rotated keeps exactly the
same nets**, and a visual crossing never creates a junction. What geometry is used for is the
opposite direction: the reducer refuses a contact whose pin does not actually sit in its socket
(`CONNECTION_MISALIGNED`, 0.6 mm tolerance), so the electrical model cannot claim a seat that
the 3D scene does not show.

Connection rules (`compatibility.ts`, `connectionValidation.ts`): contact kinds decide what
plugs into what (a lead or male pin into a breadboard hole or female socket), each connection
point has a capacity (one by default), a wire needs two different pins, and a pin cannot be
seated in its own component.

## 6. Breadboards

A breadboard is an ordinary component definition produced by
`generateBreadboardDefinition(spec)`:

- every hole is a pin with its own ID (`A1` ... `J63`, `TP1`, `BN50`, ...), position and
  contact kind `breadboard-hole`;
- terminal strips and power rails are connection groups listed explicitly;
- split power rails are two groups plus a configurable link whose state is stored per
  instance (`ComponentInstance.links`), so two boards of the same model can be bridged
  differently;
- models differ only in their spec: the three test models are an 830-point board with
  configurable split rails, a 400-point board with continuous rails and a 170-point board
  without rails.

Nothing in the engine knows what a breadboard is beyond this metadata.

## 7. Placement, snapping and collision

`PlacementResolver.resolve(request)` turns "the user wants this rigid group of parts about
here" into a result: final matrices, the contacts that would be made, validity and a reason.

1. **Rigid group.** Parts seated in a moved host move with it (`collectRigidGroup`).
2. **Seat search.** For the plug-like insertion pins of the moved part, compatible free
   sockets near the pins are searched; a candidate is accepted only if *all* insertion pins
   find a socket under the same rigid motion. The host's orientation is adopted, so a part
   aligns with a rotated breadboard. With `quarterTurns` (a component that is being placed and
   whose heading the user has not chosen) the two quarter turns of the heading are tried as
   well when the requested heading has no seat or joins pins of the part through one conductor
   of the host (`separatedSeat`, `joinedPins`); the requested heading wins every tie.
3. **Otherwise** grid snapping applies and the group settles on the bench or on a support
   surface declared by a definition.
4. **Collision.** Oriented boxes from the definitions are tested with the separating axis
   theorem after an AABB broad phase. Volumes with role `pin` are allowed to enter the host
   they mate with; everything else deeper than 0.12 mm blocks (`PLACEMENT_COLLISION`). This is
   the distinction between intended contact and a blocking collision.
5. **Rules.** `requiresHost`, `allowTilt` and `rotationStep` of the definition are honoured.

Pointer tracking keeps the grabbed spot under the pointer even when the part changes height
(bench to breadboard): the drag plane follows the resolved height (`MoveOperation`,
`PlacementOperation`).

## 8. Wires

- **Path.** `wirePath.ts` samples a cubic Hermite curve from connector tip to connector tip
  through the routing points. `curvature` (0..1) sets slack and arc height. The wire leaves a
  connector straight, in the direction the pin dictates.
- **Geometry.** `WireTubeGeometry` builds a closed tube from rings whose frames are carried
  along the curve, and updates its buffers in place; buffers are reallocated only when a wire
  needs more segments than they hold. Segment count and radial segments come from the quality
  preset.
- **Scene.** `WireSceneManager` owns one mesh per wire (cheap partial updates and frustum
  culling), shares one material per colour and draws all connector housings and bare tips as
  two instanced meshes.
- **Following parts.** Ends are stored as pin references. The world position is looked up from
  the pose store whenever the geometry is rebuilt, including while a part is being dragged.
- **Editing.** The handles of a selected wire are its two ends, its routing points and one
  insert handle per span.

## 9. Assets

`AssetManager.load(definition)`:

1. validates the relative path (`pathSafety.ts`), fetches the file, limits its size;
2. reads the glTF JSON first and refuses unsupported files before any parsing work (required
   extensions such as Draco, meshopt or KTX2 are rejected because no decoder is bundled);
3. parses with three.js `GLTFLoader`, without following external URIs outside the asset folder;
4. converts metres to millimetres by baking a scale of 1000 into the part matrices;
5. checks `extras.notreda` metadata, pin anchor nodes (`extras.notreda_pin_id`), binding nodes
   and overall size against the definition (`strict` by default, `lenient` on request);
6. groups meshes into levels of detail (`extras.notreda_lod`) and dynamic nodes;
7. deduplicates materials through `MaterialLibrary` and caches the result per definition.

Prepared assets are cached per definition and their geometry is shared by all instances.
Materials are reference counted by `MaterialLibrary`. `release(definitionId)` and `dispose()`
free geometries, materials and textures. See `ASSET_FORMAT.md`.

## 10. Rendering

- **Instancing.** The parts of all instances of a definition and level of detail are drawn
  as one `InstancedMesh` per part (`InstancedPartPool`). Nodes driven by visual bindings stay
  instanced as well; only when a binding needs a per-instance material (the emissive lens of a
  lit LED) is that one node of that one instance drawn as its own mesh with a cloned material.
  Instancing can be switched off (`instancing: false`), which draws one mesh per part.
- **Level of detail.** Chosen per instance from the camera distance with hysteresis; distances
  come from the definition and are scaled by the quality preset.
- **Shadows.** One directional shadow map, re-rendered only when something moved
  (`shadowMap.autoUpdate = false`). Orbiting the camera costs no shadow pass.
- **Environment.** `LabEnvironment`: matte charcoal bench and mat, grid drawn in the floor
  shader (anti-aliased, fades with distance), a key light that casts soft shadows, a weak fill
  and sky light, and image-based lighting made at run time from `StudioEnvironment`: a small
  hand-built photo studio (grey room, three soft boxes) that fills the shadows and is what
  metal, glass and glossy plastic mirror. No post-processing.
- **Materials of library models.** The models carry plain glTF materials (a colour, a
  roughness, metal or not). `materialRefinement` reads the material names both libraries use
  consistently ("NL_metal_tin", "pin_gold", "epoxy_black", "led_red"...) and gives each the
  look of what it stands for: metals mirror the studio, black plastic is lifted off pure black
  so that a part keeps its shape, lenses, glass and screens get a clear coat, clear glass lets
  light through. Unknown names are judged by their values. `AssetManager` applies it to every
  loaded part (`refineMaterial` option; `null` draws the file as it is).
- **Shading of round surfaces.** Where a round surface of a model was built from pieces (the
  dome of an LED on its cylinder, the two halves of a toroid) or shaded face by face (a collar
  as a ring of flat faces, a rounded corner as flat steps) the light breaks along a line the
  real part does not have. `shadingRefinement.weldShadingSeams` joins the normals across such
  seams while a model loads: faces that meet at up to 32 degrees and both belong to a round
  surface (smoothly shaded already, or a flat face with at least two shallow flat neighbours).
  A flat face with a single shallow neighbour is a deliberate crease (the parting line of a
  moulded IC body) and stays crisp; where faces of very different size meet, the large one
  decides. Only normals change, in place: no vertex moves, so bounds, picking and pin anchors
  are those of the file. `AssetManager` applies it to every loaded geometry (`refineGeometry`
  option; `null` keeps the normals of the file); materials named `lens_fresnel` are skipped,
  their facets are the lens.
- **Wires at a component.** A wire that is clipped to a contact leaves the way that leads out
  of the body soonest (`wireExit.chooseClipExit`); the pin direction of a definition is how the
  contact is mounted, not which way is free. Where the sampled path would still cut through
  the body of the component at either end, a guide point leads it around the edge
  (`edgeGuidePoint`); a slack wire comes to rest on the bench. Guide points shape the first and
  the last span of the route, they are not routing points. The anchor nodes of the library
  models name the kind of contact (`nl_connector`, `notreda_kind`); a stud of a 9 V battery
  gets its snap connector (two caps on a strap, the lead out of its end), a binding post or
  4 mm socket a banana plug in the colour of the wire. All of this is drawing only.
- **Quality presets.** `low`, `medium`, `high` change anti-aliasing, pixel ratio, resolution
  scale, shadows, wire tessellation, LOD distances and texture limits. They never change
  project data, picking tolerances or snapping.
- **Overlays.** Selection brackets and markers are drawn in the scene; text (connection point
  names, measurements, warnings) is a DOM layer that is filled through the CSSOM, so it works
  under a strict Content-Security-Policy and treats external text as text.

## 11. Simulation and schematic boundaries

- **Simulation.** `buildSimulationRequest` describes components and nets by ID.
  `applySimulationState(frame)` displays what a simulation module computed, through the
  visual bindings of the definitions (`emissive`, `translate`, `rotate`, `visibility`) and DOM
  labels for warnings and measurements. There is no solver in this module; without frames the
  status is "simulation unavailable".
- **Schematic.** Both editors edit the same project through the core application, so
  connectivity needs no synchronisation protocol. `attachCrossProbe` carries view state only
  (selection, highlighted net, focus) in both directions.
- **Contract isolation.** For the contract of the core the translation is
  `src/integration/core` (section 14). `ContractAdapter` remains the hook for hosts with
  another document format.

## 12. Security

- Project documents, definitions, assets and simulation frames are untrusted input: they are
  size limited and structurally validated, identifiers must match a strict pattern, project
  documents with `__proto__` / `prototype` / `constructor` keys are refused, and nothing is
  ever evaluated.
- Asset paths must be relative and portable; absolute paths, schemes, backslashes, `..`,
  percent-encoding and reserved names are rejected.
- The preview shell is sandboxed and context isolated, serves files from a private scheme with
  path containment, cancels all network requests, denies navigation, new windows and
  permissions, and runs under `default-src 'self'` without inline scripts or styles.
- No telemetry, no network access, no credentials.

## 13. Testing strategy

| Level | Tool | What |
|---|---|---|
| Unit and integration, no GPU | Vitest, Node.js | Math, connectivity, breadboards, reducer, documents, assets (real GLB files parsed), placement, collision, wires, camera, the engine facade driven through its API and through pointer / key descriptions, contracts against JSON Schemas, scaling |
| End to end, real GPU | Electron + injected input (`scripts/e2e-main.mjs`) | The running preview: camera, selection, placement, wires, breadboards, save / restore, quality, language, simulation display, GPU resource release, WebGL context loss, status of on-demand rendering, console cleanliness |
| Performance | Electron (`benchmarks/benchmark-main.mjs`, `benchmarks/merge-runs.mjs`) | Frame rate, frame cost, draw calls, triangles, memory, load and edit times at about 50, 100 and 500 components; several runs can be combined when the machine is in use |
| Cross-module, no GPU | Vitest with the sources of `@notreda/core` (`tests/core`) | The adapter against the core's own project session, command reducer, validators and module registry; documents and commands against the core's JSON Schema bundle; skipped when the core folder is absent |
| Cross-module, compile time | `tsc` (`npm run typecheck:core`) | Module object, host context, commands and viewport against the core's type declarations |
| Cross-module, real GPU | Electron (`scripts/e2e-core-main.mjs`) | A trial page with the core's logic and the engine, under the core's Content-Security-Policy |
| In the application of the core | The core's own Playwright harness (`scripts/core-trial.mjs`, `scripts/e2e-core-app.mjs`) | The engine installed from the packed tarball in a temporary copy of the core: its type check, unit tests and builds, then the running application driven through its interface |

See `TEST_REPORT.md` and `PERFORMANCE_REPORT.md` for the results.

## 14. The engine as a module of @notreda/core

Version 0.2.0 adds a second way to host the engine: as a module of the NOTREDA Labs
application (PC 1, shared contract 1.0.0). Nothing of sections 1 to 13 changed for it. The
engine keeps its own model, and one more layer sits on top of the facade:

```
   @notreda/core                           src/integration/core                         engine
  +-------------------+     +------------------------------------------------+     +-----------+
  | adapter file      | --> | createEngine3DModule()  manifest, activate()   |     |           |
  | (3 lines)         |     |   HostedViewport        createViewport(...)     | --> | Engine3D  |
  +-------------------+     |     view / zoom / tool / grid / placement / stats     | (one per  |
  | ModuleContext     |     +------------------------------------------------+     | viewport) |
  |  project          | --> | CoreBridge                                      |     |           |
  |   getDocument     |     |   document  --ProjectMapper-->  setProject()    | --> |           |
  |   subscribe       |     |   command   <--translateBatch--  'command'      | <-- |           |
  |   dispatch        | <-- |   selection <--------------->  selection        | <-> |           |
  |   undo / redo     | <-- |   undo / redo  <--  HistoryPort                 | <-- |           |
  |  definitions      | --> |   DefinitionSync --toEngineDefinition--> registry     |           |
  |  selection        |     |   language, grid settings, diagnostics          |     |           |
  |  locale, assets   |     +------------------------------------------------+     +-----------+
  +-------------------+
```

| File (`src/integration/core/`) | Role |
|---|---|
| `createCoreModule.ts` | The module object and the viewport the core is given. Chooses the options of the engine from what the core passes (`powerPreference`, `maxPixelRatio`, grid, tool, view), remembers the camera of every project while the application runs |
| `CoreBridge.ts` | Keeps one engine in step with the host services: project, selection, history, definitions, language, grid |
| `projectMapper.ts` | Contract project -> engine project. Reads `contact` wires as seats or as states of rail bridges, `jumper` wires as drawn wires, passes the nets through. Converted entities are cached by the identity of their source, so an edit touches only what changed (section 4) |
| `commandTranslator.ts` | One engine batch -> one command of the core, translated against the current document |
| `definitions.ts`, `definitionSync.ts` | Component definitions in both directions; the engine-specific part travels in the definition extension |
| `extension.ts` | Wire slack and thickness and loose wires in the project extension |
| `transforms.ts` | Euler order of the contract (X, Y, Z) <-> order of the engine (Y, X, Z) |
| `simulationAdapter.ts` | `SimulationResult` of the contract -> the frame the engine displays |
| `hostTypes.ts` | Structural copies of the host interfaces the engine relies on, so that the package builds without the core |
| `contract/types.ts`, `contract/version.ts` | The contract as published by PC 1, vendored unchanged |
| `testLibraryModule.ts` | Temporary stand-in for the component library, for trials only |

Design decisions:

- **No second project state.** The bridge holds the last mapped document for comparison and
  nothing else. Every edit goes to the core as a command and comes back as a document; a
  rejected command changes nothing.
- **The engine model stays.** Converting at the boundary kept the tested engine untouched
  (rotation order, seats as `contacts`, loose wire ends, wire slack) and keeps the standalone
  preview working. The price is the translation layer, which is covered by its own tests.
- **Nothing electrical is decided in the adapter.** Nets are the core's and are shown as they
  are; a seat or a rail bridge becomes an explicit `contact` wire, which the core validates.
- **The package does not depend on the core.** `hostTypes.ts` and the vendored contract make
  the build self-contained; `npm run typecheck:core` and `tests/core/vendoredContract.test.ts`
  compare them with the sources of the core when its folder is next to this one.
- **The core does not depend on engine internals.** It imports one function from
  `@notreda/engine3d/core`. The engine adds nothing to the page outside the container it is
  given, uses the CSSOM for styles (the core's Content-Security-Policy forbids inline styles)
  and stops key events it has handled, so that the core's global shortcuts do not act twice.

`integration-kit/` holds what belongs to this connection but not to the library: the adapter
files, a trial page that runs the core's logic with the engine, and the compile-time check.
`SHARED_CONTRACT.md`, sections 8 to 11, is the reference for the data mapping.
