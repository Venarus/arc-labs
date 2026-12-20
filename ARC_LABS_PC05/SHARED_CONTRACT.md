# Shared contract — local assumptions of PC 5

PC 1 (`@notreda/core`) owns the final shared interfaces. They were not available while this module was built, so
`src/shared/types.ts` is this module's **local assumption** of the contract for `schemaVersion "1.0.0"`.

> Nothing in this document has been verified against `@notreda/core`, `@notreda/engine3d`, `@notreda/components` or
> `@notreda/simulation`. Every point where a difference can appear is listed in section 6 together with the single
> place in the code that has to change.

Machine-readable form: `contracts/project.schema.json`, `contracts/schematic.schema.json`,
`contracts/pcb.schema.json` (JSON Schema draft 2020-12). The hand-written validator `validateProject`
(`src/shared/validate.ts`) is what the module actually runs; tests check that both agree on valid and invalid
documents.

## 1. Project

```ts
interface Project {
  schemaVersion: '1.0.0';
  id: Id;                       // stable, unique
  name: string;
  components: ComponentInstance[];
  nets: Net[];                  // THE electrical connectivity (authoritative, owned by the host)
  wires: Wire[];                // 3D-workspace jumper wires – read-only for this module
  schematic: SchematicDocument; // see SCHEMATIC_FORMAT.md
  pcb: PcbDocument;             // see PCB_FORMAT.md
  settings: { language: 'tr' | 'en'; units: 'mm'; [key: string]: unknown };
  revision?: number;            // optional monotonic counter maintained by the host
}
```

- `Id` is a string matching `^[A-Za-z0-9_.:+\-$#@/]{1,128}$`. Identifiers are never derived from positions and are
  never used as file names. This module creates ids as `<prefix>_<12 base36 characters>` (`randomIdGenerator`); a
  host can pass its own `idGenerator`.
- Unknown extra properties are **preserved**: `validateProject` checks the fields it knows and returns the same
  object, and `applyCommand` copies untouched branches by reference. A host can therefore carry its own data (for
  example `ComponentInstance.transform` or extra `settings` keys) through this module.
- `wires` is only checked to be an array; its elements are not interpreted except by
  `mergeWorkspaceConnectivity`.

## 2. Components, pins, nets

```ts
interface ComponentDefinition {
  id: string;                       // e.g. "resistor", "ne555"
  name: { tr: string; en: string };
  category: string;
  role: 'part' | 'prototyping' | 'virtual';
  referencePrefix: string;          // "R", "U", …
  pins: PinDefinition[];
  parameters?: ParameterDefinition[];
  defaultValue?: string;
  symbolId?: string;                // defaults to id
  footprintIds?: string[];          // pin-compatible footprints, first = default
  defaultFootprintId?: string;
  modelPath?: string;               // relative GLB path owned by @notreda/components
  description?: { tr: string; en: string };
  internalConnections?: string[][]; // pin groups joined inside the part (breadboard rows, rails)
}

interface PinDefinition {
  id: string;        // stable electrical pin id, unique inside the definition ("TRIG")
  name: string;      // display name
  number: string;    // physical pin / pad number of the default package ("2")
  electricalType: 'input' | 'output' | 'bidirectional' | 'tri_state' | 'passive' | 'power_in' | 'power_out'
                | 'open_collector' | 'open_emitter' | 'no_connect' | 'unspecified';
  required?: boolean; // false = may stay unconnected
  description?: string;
}

interface ComponentInstance {
  id: Id;
  definitionId: string;
  reference: string;                 // "R1"
  value: string;                     // "330", "NE555"
  parameters?: Record<string, string | number | boolean>;  // SI units
  transform?: Transform3D;           // 3D workspace placement, owned by @notreda/engine3d, never touched here
  footprintId?: string | null;       // PCB footprint assignment
  padMap?: Record<string, string>;   // pad number -> pin id override for the assigned footprint
  pcbPolicy?: 'include' | 'exclude'; // explicit user decision for parts without a PCB mounting option
}

interface PinReference { componentId: Id; pinId: string }

interface Net {
  id: Id;
  name: string;
  pins: PinReference[];
  kind?: 'signal' | 'power' | 'ground';
  nameSource?: 'auto' | 'label' | 'power' | 'user';
}

interface Wire { id: Id; netId?: Id; from: PinReference; to: PinReference; path?: Vec3[]; color?: string }

interface Transform3D { position: Vec3; rotation: Vec3 /* degrees, XYZ */; scale?: Vec3 }
```

Rules this module relies on:

1. **Electrical connections reference component instance ids and pin ids.** Positions are never used to decide
   connectivity.
2. **`project.nets` is authoritative.** The schematic editor proposes nets (`nets.replace` inside the same batch as
   the drawing change); it never keeps a second connectivity model. A pin belongs to at most one net.
3. **Component roles.** `prototyping` items (breadboards, jumper wires, power rails) never get a schematic symbol or
   a footprint; only the connectivity they provide survives. `virtual` items (ideal sources, ideal gates) have no
   physical package: the PCB update lists them as a decision for the user instead of inventing a footprint.
4. **Pin ids are stable across modules.** For the built-in library the pin ids are listed in
   `SYMBOL_CATALOG.json` (`pins[].id`, `pins[].number`).

## 3. Simulation exchange (owned by `@notreda/simulation`)

Minimal local assumption, used only by `createSimulationRequest`:

```ts
interface SimulationRequest { schemaVersion: '1.0.0'; projectId: Id; netlist: unknown; analysis: { type: string; [key: string]: unknown } }
interface SimulationResult  { schemaVersion: '1.0.0'; projectId: Id; status: 'ok' | 'error'; nodeVoltages?: Record<Id, number>; messages?: string[] }
```

`netlist` is this module's structured netlist with `purpose: 'simulation'` (see `API_REFERENCE.md`): components
with resolved SI parameters, nets with nodes, the ground net id, unconnected pins and the list of excluded items.
This module does not simulate anything and never reads a `SimulationResult`.

## 4. Edit commands

Edits leave the module as `EditCommand` values (`src/shared/commands.ts`). One user action = one `batch`.

| Command | Payload | Effect |
| --- | --- | --- |
| `project.rename` | `name` | Renames the project |
| `component.add` | `component`, `index?` | Adds a component instance |
| `component.remove` | `componentId` | Removes a component instance |
| `component.update` | `componentId`, `changes`, `unset?` | Changes reference, value, parameters, footprint, pad map, PCB policy |
| `nets.replace` | `nets` | Replaces the net list (connectivity change) |
| `schematic.sheet.add` / `.remove` / `.update` | sheet / `sheetId` / `changes` | Sheets |
| `schematic.settings.set` | `settings` | Grid and snap |
| `schematic.item.add` / `.remove` / `.update` | `sheetId`, `kind`, item / `id` / `changes` | `kind` ∈ symbol, wire, junction, label, port, text, noConnect |
| `pcb.board.set` | `board` | Outline, cutouts, thickness |
| `pcb.rules.set` | `rules` | Design rules |
| `pcb.stackup.set` | `stackup` | Copper layers |
| `pcb.sync.set` | `sync` | Marks the PCB as synchronised with a connectivity fingerprint |
| `pcb.item.add` / `.remove` / `.update` | `kind`, item / `id` / `changes` | `kind` ∈ footprint, track, via, zone, hole, pcbText, graphic, cutout |
| `batch` | `label` (Turkish, for undo menus), `commands` | Atomic group, may be nested |

`applyCommand(project, command)` returns `{ project, inverse }`. Applying `inverse` to the result restores the
previous project exactly (tested for every command type). `commandScope(command)` tells a host whether a command
touches the schematic, the PCB or the shared connectivity, for example to decide which other workspaces to notify.

Whether PC 1 adopts these commands, wraps them or maps them to its own actions is an open decision; the reducer is
small (about 400 lines) and has no dependencies outside `src/shared`.

## 5. What the module reads and writes

| Field | Read | Written (through commands) |
| --- | --- | --- |
| `components[].id`, `definitionId` | yes | new components placed in the schematic editor |
| `components[].reference`, `value`, `parameters` | yes | schematic properties panel |
| `components[].footprintId`, `padMap`, `pcbPolicy` | yes | footprint assignment, PCB update decisions |
| `components[].transform` | no | never |
| `nets` | yes | `nets.replace` after schematic edits; never from the PCB editor |
| `wires` | only `mergeWorkspaceConnectivity` | never |
| `schematic` | yes | schematic editor |
| `pcb` | yes | PCB editor, autorouter result, zone fills, PCB update |
| `settings`, `revision` | `settings.language` is not used for the UI language (the module has its own `locale`) | never |

## 6. Assumptions to confirm with PC 1

Each assumption is isolated in one place. "Adapter" refers to `src/integration/adapters.ts`.

| # | Assumption | If it is wrong, change |
| --- | --- | --- |
| A1 | The project has exactly the top-level fields of section 1 with these names | `adaptProjectSnapshot` (it already creates missing `schematic`, `pcb`, `wires`, `settings`) |
| A2 | `schemaVersion` is the literal `"1.0.0"`; a snapshot without it is assumed to be 1.0.0, any other value is rejected | `adaptProjectSnapshot`, `SCHEMA_VERSION` |
| A3 | Component definition ids of PC 3 equal the ids of this library, or can be mapped with aliases (`SymbolLibrary.registerAlias`, `registerComponentDefinition(definition, aliases)`) | alias table; unknown definitions are reported by ERC (`ERC_UNSUPPORTED_COMPONENT`) and never dropped |
| A4 | Pin ids are the ids of `SYMBOL_CATALOG.json`. Snapshots that use pin **numbers** or pin **names** are mapped by `resolvePinId` (id, then unique number, then unique name) | `resolvePinId` |
| A5 | A net lists every connected pin; `kind` and `nameSource` are optional extensions of this module | `deriveNets`, `classifyNetName` |
| A6 | Jumper wires are `Wire { from, to }` between two pins, and breadboard-internal connections are given by `ComponentDefinition.internalConnections` | `mergeWorkspaceConnectivity` |
| A7 | `ComponentDefinition.role` distinguishes real parts from prototyping and virtual items. Built-in prototyping ids: `breadboard`, `breadboard_full`, `breadboard_half`, `breadboard_mini`, `jumper_wire`, `power_rail` | `PROTOTYPING_DEFINITIONS` in `src/symbols/registry.ts`, or register the real definitions |
| A8 | `footprintId`, `padMap` and `pcbPolicy` may be stored on the component instance | `component.update` command and `src/pcb/sync.ts` |
| A9 | Transform3D: right-handed, +Y up, millimetres, degrees, XYZ Euler order. Never read here; documented for the GLB mapping | `docs/COORDINATE_SYSTEMS.md` |
| A10 | GLB assets: metres, +Y up, +X = footprint +X, +Z = footprint +Y, origin on the footprint origin at the board surface | `FootprintDefinition.model` (offset / rotation / scale per footprint) or `resolveModelUrl` |
| A11 | The host applies `EditCommand`s (or lets the module run in `standalone` mode) and sends the new snapshot back with `loadProject`. The history is the host's: undo / redo requests reach it as `history` events and it reports availability with `setHistoryState` | `createPcbSchematicModule` |
| A12 | `SimulationRequest` / `SimulationResult` as in section 3 | `createSimulationRequest` |
| A13 | The shared selection is `{ componentIds, netIds, items }` | `src/ui/selection.ts` |
| A14 | `Project.revision` is optional and maintained by the host; the standalone store increments it on every change | `createProjectStore` |

## 7. Not part of the shared contract

Private to this module (documented, versioned with it, but not expected in other modules): symbol and footprint
definitions (`contracts/symbol.schema.json`, `contracts/footprint.schema.json`), autorouter options and results
(`contracts/routing.schema.json`), manufacturing export settings (`contracts/export-settings.schema.json`), ERC /
DRC results, the worker protocol.
