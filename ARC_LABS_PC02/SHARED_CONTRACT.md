# Shared contract: the model of @notreda/engine3d and contract 1.0.0 of @notreda/core

**Status (2026-12-02, package version 0.2.0): compared with the contract published by PC 1 and
connected to it through an adapter. Tested against the source code of the core and inside
the running application of the core - in a private copy of PC 1's folder; the folder itself
was not changed. Not tested against the modules of PC 3, PC 4 and PC 5, which were not
available.**

This document has two parts.

- **Sections 1 to 7: the engine's own model.** PC 2 wrote it before the contract of PC 1 was
  available. The engine still works with it internally: the standalone preview, the reference
  reducer and `contracts/*.schema.json` use these shapes.
- **Sections 8 to 11: the published contract.** Section 8 compares the engine's model with
  shared contract 1.0.0 of `@notreda/core` (`NOTREDA_LABS_PC01/contracts`, received on
  2026-12-02) and says how the adapter `@notreda/engine3d/core` resolves every difference.
  Section 9 specifies the data the engine stores in shared documents, section 10 lists
  observations for PC 1 and section 11 what is still open.

Where things are:

- Engine model: `src/shared/contract.ts` (entities), `src/integration/commands.ts` (commands),
  JSON Schemas and generated examples in `contracts/`
- Published contract, vendored unchanged: `src/integration/core/contract/types.ts` and
  `version.ts`, `contracts/core-1.0.0/notreda-contract.bundle.schema.json`
- Adapter between the two: `src/integration/core/` (public entry `@notreda/engine3d/core`)
- Isolation layer for hosts that use the engine model directly:
  `src/integration/contractAdapter.ts`

## 1. What was given and what was assumed

| Given by the shared technology contract | Implemented as |
|---|---|
| `schemaVersion` "1.0.0" | `SCHEMA_VERSION = '1.0.0'`; documents `1.0.x` are accepted, others are refused with `SCHEMA_VERSION_UNSUPPORTED` |
| Project contains `schemaVersion`, `id`, `name`, `components`, `nets`, `wires`, `schematic`, `pcb`, `settings` | Exactly these fields; unknown extra fields are preserved |
| Stable unique IDs for project, component instances, wires, nets | Generated once (`<prefix>_<uuid v4>`), never changed by any operation; pattern `^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,127}$` (since 0.2.0 a leading `_` is accepted, as in the published contract) |
| Every electrical connection references a component instance ID and a pin ID | `PinReference { componentId, pinId }` is the only way connections are expressed |
| Never derive connectivity from coordinates alone | Nets come from explicit records only (section 4) |
| Right-handed, +Y up, X/Z working surface, millimetres, degrees, SI units | As specified (section 2) |
| glTF assets in metres, converted consistently | Factor 1000 applied once when an asset is prepared |
| Stable pin IDs across 3D assets, schematics and simulation | Pin IDs live in `ComponentDefinition.pins[].id`; assets, nets and simulation requests refer to them |
| Relative, portable asset paths | Enforced by `src/assets/pathSafety.ts` |

Everything else in sections 2 to 7 was decided by PC 2. Where the published contract decides
differently, section 8 says so.

## 2. Coordinates and units

- Right-handed coordinate system, **+Y up**. The working surface (bench) is the plane Y = 0;
  X runs to the right and Z towards the viewer in the default view.
- Project lengths are **millimetres**, serialized rotations are **degrees**.
- `Transform3D.rotation` is an Euler triple with order **YXZ** (three.js notation,
  `R = Ry * Rx * Rz`, constant `ROTATION_ORDER`). The Y angle is therefore always the heading
  about the vertical axis. Only `composeTransform` / `decomposeTransform` in
  `src/shared/math.ts` know the order. The published contract uses the order X, Y, Z; the
  adapter converts (section 8, row 1).
- `ComponentInstance.transform` is always a **world-space** transform, also for parts seated
  in a breadboard. There is no parent / child transform hierarchy in the project.
- `Transform3D.scale` is optional and defaults to 1. The interactive tools never produce a
  scale.
- A component's local frame: +Y up, origin on the mounting plane (for through-hole parts the
  plane that rests on the board surface), as described in `ASSET_FORMAT.md`.
- Electrical quantities in `properties`, `defaultProperties` and simulation measurements are
  SI units. The 3D engine treats them as opaque values.

## 3. Entities

### Project

```ts
interface Project {
  schemaVersion: '1.0.0';
  id: string;
  name: string;
  components: ComponentInstance[];
  nets: Net[];
  wires: Wire[];
  schematic: SchematicDocument;   // opaque, owned by @notreda/pcb-schematic
  pcb: PcbDocument;               // opaque, owned by @notreda/pcb-schematic
  settings: ProjectSettings;      // lengthUnit 'mm', angleUnit 'deg', locale, engine3d?
}
```

- `schematic` and `pcb` are passed through untouched. The reference reducer copies the
  references; nothing in the engine reads them.
- `settings.engine3d` (assumption) holds what belongs to the 3D view only: camera, grid
  snapping, grid size. It is written with a non-undoable `settings.update` command.

### ComponentInstance

```ts
interface ComponentInstance {
  id: string;
  definitionId: string;
  name: string;                       // reference designator, e.g. "R1"
  transform: Transform3D;             // world space
  properties?: Record<string, unknown>;
  contacts?: PinContact[];            // assumption, see section 4
  links?: Record<string, boolean>;    // assumption, see section 5
  locked?: boolean;
}
interface PinContact { pinId: string; target: PinReference }
```

### ComponentDefinition and PinDefinition

The component library is owned by PC 3. The engine needs the following per definition
(full type in `src/shared/contract.ts`, schema in `contracts/component-definition.schema.json`):

| Field | Why the 3D engine needs it |
|---|---|
| `id`, `version`, `name`, `names`, `category`, `designatorPrefix` | Identification, display, automatic designators |
| `asset { uri, format, units, lodDistances? }` | Which GLB / glTF file to load and when to switch detail |
| `dimensions`, `bounds`, `collision[]` | Size check of the asset, selection brackets, collision |
| `pins[]` | Stable pin ID, name, contact kind, mating position, direction, wire anchor, capacity, optional anchor node in the asset |
| `connectionGroups[]`, `configurableLinks[]` | Internal conductors (section 5) |
| `placement` | Mounting kind, rotation step, `requiresHost`, `allowTilt`, rest height, insertion pins, support surfaces |
| `visualBindings[]` | How simulation state channels drive named nodes of the asset |
| `defaultProperties`, `simulationModel`, `schematicSymbol` | Passed through to other modules, never interpreted |

`PinDefinition.contact` is one of `lead`, `male-pin`, `female-socket`, `breadboard-hole`,
`pad`, `screw-terminal`. It expresses only what can physically plug into what.

### Wire

```ts
interface Wire {
  id: string;
  name?: string;
  start: WireEndpoint;                // { pin: PinReference | null; position?: Vec3 }
  end: WireEndpoint;
  netId: string | null;               // derived, null unless both ends are attached
  color: string;                      // "#rrggbb"
  route: { points: Vec3[]; curvature: number };   // world-space routing points, 0..1
  diameter?: number;                  // millimetres
}
```

A wire end is either attached to a pin (then its position follows that pin) or loose at a
world position. A wire with a loose end is a visual object without electrical effect.

### Net

```ts
interface Net { id: string; name: string; pins: PinReference[] }
```

`pins` is sorted by component ID, then pin ID. Nets contain the pins that are explicitly
referenced by wires or contacts; unused breadboard holes are not listed.

### SimulationRequest, SimulationResult

See section 7.

## 4. The connectivity model

There is one electrical model. It consists of explicit records in the project:

1. **Wires** whose two ends are attached to pins.
2. **Pin contacts**: `ComponentInstance.contacts` says that pin P of this instance is seated
   in pin Q of another instance (a resistor lead in a breadboard hole, a male pin in a female
   header).
3. **Connection groups** of the definitions: pins that are permanently joined inside a
   component.
4. **Configurable links** that are enabled for an instance.

`project.nets` is the transitive closure of these records and nothing else. It is recomputed
by the owner of the project whenever a command changes one of them (`normalizeConnectivity`).
Net IDs and names stay stable across edits (the net that keeps most of its pins keeps its
identity).

**Compared with the published contract:** the technology brief lists `Net` and `Wire` but says
nothing about how a component that is plugged into a breadboard is recorded. PC 2 added
`ComponentInstance.contacts` for this. Without such a record a seated part could only be
connected by geometry, which the contract forbids. Contract 1.0.0 records a seat as a `Wire`
of kind `contact`; the adapter maps between the two forms (section 8, row 3).

Invariants enforced by the reference reducer:

- a pin reference must name an existing instance and an existing pin of its definition;
- a contact is only accepted when the two pins are compatible, the socket has free capacity
  and the pin really sits in the socket (distance at most 0.6 mm, directions aligned) -
  otherwise `CONNECTION_MISALIGNED`;
- moving or rotating a host moves the parts seated in it in the same command batch, so
  contacts stay valid; moving a part out of its seat removes the contact in the same batch;
- removing a component removes its contacts, the contacts that reference it and the wires
  attached to it;
- two wires between the same two pins, and a wire from a pin to itself, are refused.

## 5. Breadboards and other internal conductors

```ts
interface ConnectionGroup { id: string; name?: string; pinIds: string[] }
interface ConfigurableLink { id: string; name: string; groupIds: string[]; defaultEnabled: boolean }
```

- A breadboard definition lists every hole as a pin and every strip or rail as a connection
  group. Nothing is inferred from adjacency.
- A split power rail is two groups plus a configurable link. Its state is stored per
  instance in `ComponentInstance.links[linkId]`; absent means `defaultEnabled`.
- The same mechanism describes the internally joined legs of a push button or the three
  ground pins of a controller board.

**Compared with the published contract:** contract 1.0.0 has `internalConnections` (groups of
pin IDs) for permanent connections and nothing for switchable ones. The adapter translates
the groups, carries the configurable links in the definition extension and stores the state
of a link as `contact` wires inside the component (section 8, rows 4 and 5).

## 6. Commands

The engine never changes the project. A user edit is one `CommandBatch`:

```ts
interface CommandBatch {
  id: string;
  origin: '@notreda/engine3d';
  action: CommandAction;          // addComponent, moveComponents, addWire, ...
  label: string;                  // localized, for undo menus
  commands: EngineCommand[];      // applied in order, all or nothing
  undoable: boolean;              // false for view settings
  timestamp: number;
}
```

| Command | Meaning |
|---|---|
| `component.add` | Add an instance (with its contacts) |
| `component.remove` | Remove an instance, its contacts and attached wires |
| `component.transform` | Set the world transform |
| `component.update` | Change name, properties, links or lock |
| `pin.connect` / `pin.disconnect` | Seat a pin in a socket / remove the seat |
| `wire.add` / `wire.remove` | Add / remove a wire |
| `wire.update` | Change ends, colour, route, diameter or name |
| `net.rename` | Give a net a user-defined name |
| `settings.update` | Store 3D view settings |

`src/integration/projectReducer.ts` (`applyBatch`) is the executable reference for the
semantics, including validation and net recomputation. The core application may use it
directly, port it, or map the commands to its own.

## 7. Simulation boundary

Outbound, `Engine3D.buildSimulationRequest(analysis?)`:

```ts
interface SimulationRequest {
  schemaVersion: '1.0.0';
  id: string;
  projectId: string;
  components: Array<{ id; definitionId; simulationModel?; properties }>;
  nets: Net[];
  analysis?: Record<string, unknown>;   // passed through
}
```

Inbound, `Engine3D.applySimulationState(frame)` or `applySimulationResult(result, source)`:

```ts
interface SimulationVisualFrame {
  source: string;                                        // who computed the states
  time?: number;                                         // seconds
  componentStates: Record<string, ComponentVisualState>; // by component instance ID
  warnings?: SimulationWarning[];
  measurements?: SimulationMeasurement[];
}
interface ComponentVisualState {
  brightness?: number;      // 0..1
  color?: string;           // "#rrggbb", RGB LEDs
  angleDeg?: number;        // motor shaft
  energized?: boolean;      // relay
  closed?: boolean;         // switch
  displayText?: string[];   // character display (accepted, not rendered yet)
  channels?: Record<string, number>;
}
```

The engine displays these values through the visual bindings of the definitions. It contains
no solver and never produces electrical values. The `SimulationResult` above is the engine's
own, simplified shape. The `SimulationResult` of contract 1.0.0 is converted into a
`SimulationVisualFrame` by `frameFromCoreSimulationResult` (section 8, rows 12 and 13).

## 8. Comparison with shared contract 1.0.0 of @notreda/core

PC 1 published the contract as TypeScript types (`contracts/typescript/types.ts`), constants
(`contracts/typescript/version.ts`) and JSON Schemas (`contracts/schemas/`). The engine keeps
its own model; `@notreda/engine3d/core` translates in both directions. Nothing of the core had
to change for this.

| # | Topic | Engine model (sections 2 to 7) | Contract 1.0.0 of the core | How the adapter resolves it |
|---:|---|---|---|---|
| 1 | Rotation order | Euler angles, order Y, X, Z | Intrinsic Euler angles, order X, Y, Z | `transforms.ts` converts through a quaternion in both directions. A rotation about the vertical axis only has the same numbers in both orders and is passed through unchanged |
| 2 | Component instance | `name`, `properties`, `contacts`, `links`, `locked` | `reference`, `label`, `parameters`, `definitionVersion`, `locked` | `name` <-> `reference`; `properties` <-> `parameters`. A name that the contract would refuse (pattern `^[A-Za-z][A-Za-z0-9_]{0,23}$`) or that is taken becomes the next free `<prefix><n>`. Properties that are not parameters of the definition are left out. `label` is not used by the engine |
| 3 | A part seated in a breadboard or header | `ComponentInstance.contacts` | A `Wire` of kind `contact` between the two pins | Read: every contact wire between two components becomes a seat of the plugged pin. Which end is the plug is taken from the definitions; without them `from` is the plug. Written: `pin.connect` -> `connectivity/connect` with kind `contact`, `pin.disconnect` -> `connectivity/remove-wire` |
| 4 | Permanent connections inside a component | `connectionGroups` (disjoint, with ID and name) | `internalConnections` (lists of pin IDs, may overlap) | Overlapping lists are merged. IDs and names of the groups travel in the definition extension (section 9); without it the groups are called `group-1`, `group-2`, ... |
| 5 | Switchable connections (split power rails) | `configurableLinks` of the definition, state in `ComponentInstance.links` | No counterpart | The links are declared in the definition extension. The state is stored as `contact` wires *inside* the component, between the first pins of the linked groups: bridge present = link closed. The core therefore computes the nets of a split rail itself. A closed bridge is one more wire in the project and puts its two pins into a net |
| 6 | Wire | Two endpoints (a pin, or a free position), `route.points`, `curvature`, `diameter`, `name`, `color` | `from`, `to` (always pins), `kind`, `color`, `path`, `netId` | Kind `jumper` <-> a wire that is drawn; `path` <-> `route.points`; `color` <-> `color`. Slack and thickness have no field and go to the project extension (section 9). Wire names cannot be stored and are left out |
| 7 | A wire with a free end | Allowed: a visual object without electrical effect | Not expressible: a wire joins two pins | Kept in the project extension as `looseWires`. It becomes a contract wire when both ends sit on pins, and returns to the extension when an end is pulled off |
| 8 | Moving a wire end to another pin | `wire.update` with a new endpoint | No command | The wire is removed and connected again under the same ID in one atomic `batch`. A temporary `logical` connection between the new pins keeps the ID, name and class of the net of the end that stays; it is removed in the same batch |
| 9 | Connections without a 3D realisation | `externalLinks` given to the reducer | `Wire` of kind `logical` | Not drawn. Their pins are in the nets of the core, which the engine shows as they are |
| 10 | Nets | Recomputed by the project owner from explicit records | Owned and maintained by the core, with a `class` | Passed through by identity. The adapter computes no net and never corrects one |
| 11 | Commands | Eleven engine commands in a `CommandBatch` | `ProjectCommand` of the core | `commandTranslator.ts`: one engine batch becomes one core command (a `batch` when several are needed), applied as a whole and recorded as one undo step. Table of the mapping: `INTEGRATION_GUIDE.md`, section A4 |
| 12 | Simulation result | `SimulationVisualFrame` (section 7) | `SimulationResult` with `netVoltages`, `pinCurrents`, `componentStates[].quantities`, `diagnostics` | `frameFromCoreSimulationResult`. Only a result with status `completed` is shown. The names of the quantities are not fixed by the contract (section 11) |
| 13 | Channel for simulation results | `Engine3D.applySimulationState` | The module context has no channel from the simulation module to the 3D view | The viewport object has an additional method `applySimulationResult(result, options)`. The host has to call it (section 11) |
| 14 | Component definition | Section 3: contact kinds, wire anchors, bounds, collision, placement rules, visual bindings | Identity, pins with positions, `internalConnections`, parameters, `dimensions`, asset paths | The engine-specific part travels in `extensions['@notreda/engine3d']` of the definition (section 9). A definition without it gets documented defaults |
| 15 | Model of a definition | `asset` required | `assets.model` optional | A definition without a model is drawn as a box of its bounds (engine option since 0.2.0) |
| 16 | Pin electrical types | 7 types | 12 types | Mapped in both directions (`definitions.ts`); where the mapping back would not be exact, the engine type is kept in the pin extension |
| 17 | 3D view settings | `settings.engine3d` with camera, grid size, grid snapping | `settings.grid { size, visible, snap }`; no place for the camera | Grid size and snapping <-> `settings.grid`; visibility is switched by the host. The camera is not written to the project: it is remembered per project while the application runs |
| 18 | Selection | Any number of components and wires | One object or nothing | One selected object is shared in both directions. Several selected objects in 3D give the shared selection `null`; the 3D view keeps its own |
| 19 | Views | Top, front, right, back, left, isometric | The same and `bottom` | The bench is opaque from below; a request for `bottom` shows a message in the interface language and leaves the view as it is |
| 20 | IDs | `^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,127}$` | `^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$` | IDs created by the engine (`<prefix>_<uuid>`) satisfy both. The engine accepts every ID of the contract |
| 21 | Undo and redo | `HistoryPort` supplied by the host | `project.undo()` / `project.redo()` in the module context; the context does not say whether there is something to undo | Ctrl+Z / Ctrl+Y in the 3D view call the core. The engine cannot know in advance whether a step exists; `undo()` and `redo()` return what the core answered |
| 22 | Component categories | Free text | 14 fixed categories | Mapped where a counterpart exists, `basic` otherwise; the engine's own category is kept in the definition extension |

How this was checked:

- `tests/core/transforms.test.ts`, `definitions.test.ts`, `extension.test.ts`,
  `projectMapper.test.ts`, `commandTranslator.test.ts`, `simulationAdapter.test.ts`: every
  document and command the adapter produces is validated against the JSON Schema bundle of the
  core (`contracts/core-1.0.0/`).
- `tests/core/coreIntegration.test.ts` and `coreEditing.test.ts` (45 tests): the engine edits
  projects that are owned by the real `ProjectSession` of the core, loaded from the source
  files of PC 1; after the edits the core's own validator reports no schema or integrity issue.
- `tests/core/vendoredContract.test.ts`: the vendored files are identical to the ones PC 1
  publishes, and every command type the adapter sends exists in the core.
- `npm run typecheck:core`: the module object is assignable to the core's
  `NotredaModule<'@notreda/engine3d'>`, the core's `ModuleContext` is accepted by the bridge
  and the viewport satisfies the core's `Engine3DViewport`.
- `npm run test:e2e:core` (23 checks): a trial page with the core's session, reducer,
  validators and module registry and the engine in real WebGL, served with the
  Content-Security-Policy of the core.
- `npm run core:trial` (15 checks): the application of the core itself - its Electron
  process, its interface, its library panel, toolbars, undo history, save and open - with
  the engine installed from the packed tarball, in a temporary copy of the core folder.

The 51 tests that need the sources of PC 1 are skipped when the folder `NOTREDA_LABS_PC01`
is not next to this package. They are counted in `TEST_REPORT.md`.

## 9. Data of the engine inside shared documents

The contract reserves `extensions['@notreda/engine3d']` for this module, and the core keeps it
untouched through load, save, undo and redo. Everything stored there is visual or describes
the mechanics of a part. Nothing in it is electrical.

### Project: `Project.extensions['@notreda/engine3d']`

```json
{
  "formatVersion": "1.0.0",
  "wires": { "wire_3f0c": { "curvature": 0.6, "diameter": 1.2 } },
  "looseWires": [
    {
      "id": "wire_91ab",
      "start": { "pin": { "componentId": "cmp_u1", "pinId": "D13" } },
      "end": { "pin": null, "position": { "x": 12, "y": 4, "z": 30 } },
      "netId": null,
      "color": "#d43c2f",
      "route": { "points": [], "curvature": 0.35 }
    }
  ]
}
```

- `wires`: by wire ID, only for wires that differ from the defaults. `curvature` 0 (taut) to
  1 (very slack), `diameter` in millimetres.
- `looseWires`: engine wires of which at least one end is free.
- Written with the core command `extensions/set`, in the same batch as the edit it belongs to.
  The key is removed again when nothing is left to store.
- Reading is defensive: unknown or malformed entries are ignored, entries for wires that no
  longer exist are dropped the next time the extension is written.
- A wire may also carry its style in `Wire.extensions['@notreda/engine3d']`; the adapter reads
  it there too (for documents written by other tools) and writes the project extension.

### Component definition: `ComponentDefinition.extensions['@notreda/engine3d']`

The extension of the red test LED, as `toCoreDefinition` writes it (collision boxes of the two
leads left out):

```json
{
  "formatVersion": "1.0.0",
  "category": "optoelectronic",
  "bounds": { "min": { "x": -2.9, "y": -6, "z": -2.9 }, "max": { "x": 2.9, "y": 9.2, "z": 2.9 } },
  "collision": [
    { "id": "body", "role": "body", "min": { "x": -2.9, "y": 0.6, "z": -2.9 }, "max": { "x": 2.9, "y": 9.2, "z": 2.9 } }
  ],
  "placement": { "mounting": "through-hole", "rotationStep": 90, "restHeight": 6 },
  "lodDistances": [350],
  "pinDefaults": { "contact": "lead", "wireAnchor": { "x": -1.27, "y": 0.3, "z": 0 }, "anchorNode": "pin_A" },
  "pins": { "K": { "contact": "lead", "wireAnchor": { "x": 1.27, "y": 0.3, "z": 0 }, "anchorNode": "pin_K" } },
  "visualBindings": [
    { "id": "glow", "kind": "emissive", "node": "lens", "channel": "brightness", "color": "#ff3b2f", "maxIntensity": 2.4 }
  ],
  "schematicSymbol": "led",
  "temporaryTestAsset": true
}
```

A breadboard additionally names its strips and declares the rail bridges:

```json
{
  "pinDefaults": { "contact": "breadboard-hole", "electricalType": "unspecified" },
  "connectionGroups": [{ "id": "strip-AE-1", "name": "AE 1" }, { "id": "strip-FJ-1", "name": "FJ 1" }],
  "configurableLinks": [
    { "id": "bridge-TP", "name": "+ TP", "groupIds": ["rail-TP-L", "rail-TP-R"], "defaultEnabled": true }
  ]
}
```

`connectionGroups[i]` names the group `internalConnections[i]` of the contract definition.
`pinDefaults` applies to every pin without an entry of its own in `pins`; an entry in `pins`
replaces the defaults as a whole.

All fields except `formatVersion` are optional. The full list is the interface
`EngineDefinitionExtension` in `src/integration/core/definitions.ts`; the meaning of the
fields is that of the engine definition (section 3 and `ASSET_FORMAT.md`).

Defaults for a definition **without** the extension:

- pins are breadboard holes when the category is `breadboards`, leads otherwise;
- the bounds are the `dimensions` box, centred in X and Z and standing on the plane y = 0;
  it collides as one body;
- placement is free on the bench, in 90 degree steps about the vertical axis;
- there are no switchable links and no visual bindings: a simulation result has no visible
  effect on such a part;
- without `assets.model` the part is drawn as a box of its bounds.

Such a part can be placed and wired, but it cannot be *plugged into* a breadboard correctly
unless its pin positions and contact kinds describe real leads. The component library of PC 3
should therefore supply the extension. `toCoreDefinition(engineDefinition)` produces a
contract definition with the extension from an engine definition, and
`toEngineDefinition(contractDefinition)` reads it back.

## 10. Observations about the core (PC 1)

These were seen while testing against the source code of PC 1. Nothing in PC 1's folder was
changed, and the adapter does not work around them: whatever the core lists is what the 3D
view shows.

1. **Net members after a part or wire is removed.** When a lead or a jumper leaves a
   breadboard hole, the core keeps that hole in the net of its strip as long as the strip
   still has another member. Measured with the 830-point test breadboard: after the resistor
   was dragged from hole A10 to A20, the net of the LED anode was still
   `BB1.A10, BB1.D10, D1.A`; after the LED was deleted as well, a net `BB1.A10, BB1.D10`
   remained, with no part and no wire on it. This is electrically true (both holes are one
   strip through `internalConnections`), and the core's validator accepts the document
   without errors or warnings. The effect is that the net list of a project depends on its
   editing history, and that nets of unused holes show up in net lists and counters. If PC 1
   wants to change it, the place is where the core re-derives a net after a wire is removed
   (`repartitionNet` in `src/core/project/connectivity.ts`): members that are no longer an
   end of any wire of the net could be dropped there. This is a suggestion, not a request.
2. **A closed rail bridge is a net.** Because the state of a split power rail is stored as a
   `contact` wire (section 8, row 5), an empty breadboard with four closed bridges has four
   wires and four nets of two pins each. That is the intended representation, not an error,
   but views that count nets or wires will show them.
3. **No "can undo" for modules.** `ModuleContext.project` offers `undo()` and `redo()` but not
   the state of the history, so a module cannot grey out an undo control of its own. Inside
   the core the engine shows no such control (the core's toolbar has it); Ctrl+Z in the 3D
   view calls the core, and nothing happens when the core has nothing to undo.
4. **No way to read the state of the host's view controls.** A viewport learns the tool, the
   view and the grid switch through `createViewport` options and later calls. That is
   sufficient; it is mentioned because the 3D keyboard shortcuts for tools are switched off
   inside the core for this reason (the toolbar of the core would not follow them).
5. **The core's own tests expect that no module is installed.** Measured in the trial copy
   with the engine adapter in place (`tests/e2e/core-trial.json`):
   - End-to-end tests: 32 of 44 pass. The twelve that fail check "Modüller 0/4", the viewport
     state `unavailable`, the fallback grid, or register test doubles for a module ID that
     is now taken (file `04`). The core's guide names files `01` and `05`; file `04` is
     affected as well. The 15 project and autosave tests pass with the engine mounted.
   - Unit tests: 149 of 150 pass. `public-api.test.ts` requires every dependency to be an
     exact version number, but the core's guide installs modules with
     `npm install ..\NOTREDA_LABS_PC02`, which writes a `file:` dependency. Guide and test
     contradict each other; the test has to exempt the `@notreda/*` modules.
   - With a component library installed as well, the left panel opens on the library
     instead of the project outline, which further tests of files `02` and `03` rely on
     (18 of 44 pass with the temporary test library).
   These are expectations to update, not defects of the core.

## 11. Still open

| Topic | Who | State |
|---|---|---|
| Installing the engine in PC 1's own folder | PC 1 | Not done, on purpose: it adds a file and a dependency to that folder and makes 12 of the core's end-to-end tests and one unit test fail until their expectations are updated (section 10). Everything was tried in a copy instead. `npm run core:install -- --apply` does the installation (`INTEGRATION_GUIDE.md`, part A) |
| Definition extension from the real component library | PC 3 | The format of section 9 is a proposal of PC 2. Without it parts get the defaults listed there |
| Models exported from Blender | PC 3 | Not available. `ASSET_FORMAT.md` describes what the loader checks; only generated models were loaded |
| Channel for simulation results | PC 1 + PC 4 | The module context has none. Until the contract defines one, the host passes results to `viewport.applySimulationResult()` |
| Names of the quantities in `SimulationResult.componentStates` | PC 4 | Not fixed by the contract. The engine understands `brightness`, `color`, `angleDeg`, `energized`, `closed`, `displayText` and passes every other number or boolean to the visual bindings as a channel of the same name |
| Net highlighting from the schematic editor | PC 1 + PC 5 | The shared selection can hold a net; the engine highlights it. Not tried with a real schematic editor |
| Camera in the project file | PC 1 | The contract has no field for view state. The engine could store it in its project extension, but then every camera movement would make the project "modified" - a decision for the owner of the project |
| `bottom` view | PC 1 | The core offers it; the engine has none. Either remove the button for the 3D workspace or accept the message |

## Appendix: the adapter interface for other hosts

A host that does not use the module system of the core can still isolate its document format
behind the engine model:

```ts
interface ContractAdapter<TDocument, TCommand> {
  readonly contractVersion: string;
  toEngineProject(document: TDocument): Project;      // must validate untrusted input
  fromEngineProject(project: Project): TDocument;
  toHostCommands(batch: CommandBatch): TCommand;
}
```

`createLocalContractAdapter()` is the identity adapter used by the standalone preview and its
tests. The adapter for the core does not go through this interface: it keeps caches between
documents (`ProjectMapper`) and translates commands against the current document
(`translateBatch`), which a stateless conversion cannot do.
