# Schematic document format

`SchematicDocument` is the `schematic` member of the project (`schemaVersion "1.0.0"`).
Types: `src/shared/types.ts`. JSON Schema: `contracts/schematic.schema.json`. Symbol definitions:
`src/symbols/types.ts`, `contracts/symbol.schema.json`. Examples: `examples/*/project.json`.

## 1. Document

```ts
interface SchematicDocument {
  schemaVersion: '1.0.0';
  id: Id;
  sheets: SchematicSheet[];           // at least one; flat multi-sheet (no hierarchy)
  settings: { gridSize: number; snapToGrid: boolean; showGrid: boolean };   // grid in mm, default 2.5
}

interface SchematicSheet {
  id: Id;
  name: string;
  width: number; height: number;      // sheet size in mm (default 297 × 210)
  symbols: SchematicSymbolInstance[];
  wires: SchematicWire[];
  junctions: SchematicJunction[];
  labels: SchematicNetLabel[];
  powerPorts: SchematicPowerPort[];
  texts: SchematicText[];
  noConnects: SchematicNoConnect[];
}
```

Coordinates are millimetres on the sheet: origin top-left, +X right, **+Y down**, quantised to 1 nm. Every object
has a stable `id` that is never derived from its position.

## 2. Objects

| Object | Fields | Meaning |
| --- | --- | --- |
| `SchematicSymbolInstance` | `id`, `componentId`, `symbolId`, `unit`, `x`, `y`, `rotation`, `mirror` | One unit of a component's symbol. A multi-unit part (for example a 74HC00) has one instance per unit, all with the same `componentId` |
| `SchematicWire` | `id`, `start`, `end`, `points` | A connection between two **references**; `points` are intermediate bend points only |
| `SchematicJunction` | `id`, `x`, `y` | Explicit electrical junction; wires connect to it by reference |
| `SchematicNetLabel` | `id`, `name`, `scope`, `x`, `y`, `rotation` | Names a net. `local` = same sheet, `global` = all sheets |
| `SchematicPowerPort` | `id`, `netName`, `style`, `x`, `y`, `rotation` | Ground (`style: 'ground'`) or supply (`'supply'`) symbol; always global |
| `SchematicText` | `id`, `text`, `x`, `y`, `size`, `rotation` | Annotation without electrical meaning |
| `SchematicNoConnect` | `id`, `componentId`, `pinId` | Marks a pin as intentionally unconnected |

`rotation` is 0, 90, 180 or 270 degrees, counter-clockwise on screen. A symbol is mirrored about its local Y axis
(`x → −x`) **before** it is rotated. See `docs/COORDINATE_SYSTEMS.md` for the formulas.

## 3. Wire ends: connectivity is explicit

```ts
type SchematicWireEnd =
  | { kind: 'pin'; componentId: Id; pinId: string }
  | { kind: 'junction'; junctionId: Id }
  | { kind: 'port'; portId: Id }
  | { kind: 'label'; labelId: Id }
  | { kind: 'free'; x: number; y: number };
```

- A wire end attached to a pin, junction, power port or label stores a **reference**, not a coordinate. Its
  position follows the referenced object, so moving, rotating or mirroring a symbol keeps the connection.
- Two wires are connected only when they share a reference. **Wires that merely cross are not connected**; the
  editor creates a `SchematicJunction` when the user ends a wire on another wire (the existing wire is split at
  that point and both halves reference the junction).
- A `free` end is an open wire end. It is drawn, never connected, and reported by `ERC_DANGLING_WIRE`.
- Things that look connected but are not (a pin lying on a foreign wire, two pins at the same position, a free end
  touching another wire) are reported by `ERC_VISUAL_OVERLAP`.
- Deleting a component turns the ends that referenced its pins into `free` ends at the last position (the wires
  stay, visibly open) and removes its pins from the nets in the same command.

## 4. From drawing to nets

1. `analyzeSchematic` (`src/connectivity/schematicConnectivity.ts`) builds connected groups with a union-find over
   the references. Additionally: all power ports and global labels with the same name form one group across
   sheets; local labels with the same name join only within one sheet.
2. `deriveNets` (`src/connectivity/netDerivation.ts`) maps the groups to `project.nets`:
   - identifiers are kept by matching previous nets to new groups by pin overlap;
   - the name comes from a power port, else a global label, else a local label, else the previous user-given name,
     else an automatic name `N$<n>`; a group with several different names is reported
     (`ERC_NET_NAME_CONFLICT`);
   - `kind` is `ground` for ground ports and names such as `GND`, `AGND`, `VSS`; `power` for supply ports and
     names such as `+5V`, `3V3`, `VCC`, `VBAT`; otherwise `signal`;
   - pins of components that are not drawn on any sheet keep their previous net.
3. The editor puts the resulting `nets.replace` into the same batch as the drawing change.

The netlist (`generateNetlist`) and the PCB read only `project.nets`.

## 5. Symbol definitions

```ts
interface SymbolDefinition {
  id: string;                         // stable symbol id
  componentDefinitionId: string;      // component definition this symbol draws
  name: { tr: string; en: string };
  category: string;                   // passive, diode, transistor, source, switch, relay, transducer, motor, connector,
                                      // timer, opamp, regulator, mcu, ic, logic, mcu_board, display, sensor
  referencePrefix: string;            // 1–4 letters, e.g. "R", "U"
  units: SymbolUnit[];                // one or more units
  parameters: ParameterDefinition[];  // configurable component parameters
  defaultValue: string;
  keywords: string[];
  verification: { status: 'generic' | 'datasheet' | 'unverified'; sources: Array<{ title: string; url?: string }>; note?: string };
}

interface SymbolUnit { name: string; graphics: SymbolGraphic[]; pins: SymbolPin[] }   // name "A", "B", … or ""

interface SymbolPin {
  id: string;            // electrical pin id = PinDefinition.id
  name: string; number: string;
  x: number; y: number;  // connection point (outer end), on the 2.5 mm module
  side: 'left' | 'right' | 'up' | 'down';   // direction the pin points, away from the body
  length: number;
  electricalType: PinElectricalType;
  required?: boolean; decoration?: 'none' | 'invert' | 'clock'; hideName?: boolean; hideNumber?: boolean;
}

type SymbolGraphic =
  | { type: 'line'; x1; y1; x2; y2 }
  | { type: 'polyline'; points: number[]; closed?: boolean; fill?: 'none' | 'body' | 'solid' }
  | { type: 'rect'; x; y; width; height; fill? }
  | { type: 'circle'; cx; cy; r; fill? }
  | { type: 'arc'; cx; cy; r; startDeg; endDeg }
  | { type: 'text'; x; y; text; size; anchor?: 'start' | 'middle' | 'end' };
```

Symbol geometry is in a local millimetre frame: origin at the symbol centre, +X right, +Y down. All symbol
graphics are original vector drawings made for this module with common schematic conventions (IEC-style
rectangular resistor, ANSI-style logic gate outlines).

Verification status (`SYMBOL_CATALOG.json` lists it for every symbol):

| Status | Count | Meaning |
| --- | --- | --- |
| `generic` | 50 | No manufacturer-specific pin mapping (resistor, generic diode, ideal gate, connector, …) |
| `datasheet` | 34 | Pin names and numbers were checked against the cited manufacturer documentation (check date 2026-12-02) |
| `unverified` | 27 | Pin mapping entered from engineering knowledge and **not** re-checked; shown with an orange marker in the library and listed in `COMPLETION_REPORT.md` |

Twelve symbols are multi-unit (LM358, TL072, LM393, LM324, 74HC00 / 02 / 04 / 08 / 14 / 32 / 86 / 74): the
functional units plus a power unit that carries the supply pins. `ERC_MISSING_UNIT` reports units that are not
placed (as an error when the missing unit carries required supply pins).

Imported definitions are validated by `validateSymbolDefinition` (ids, names, prefix, every pin, every graphic
primitive, size limits) before they are accepted.

## 6. Limits

From `src/shared/limits.ts`: at most 200 sheets, 100 000 items per sheet, 2 000 bend points per wire, 2 000
characters per text, coordinates within ±2 000 mm, documents up to 64 MB of JSON. Documents outside the limits are
rejected with the path of the offending field.

## 7. Not supported

Hierarchical sheets (sheet symbols, sheet pins), buses, differential-pair annotations, graphic shapes other than
text, images, title blocks, per-sheet page numbering, back-annotation from the PCB. Multi-sheet designs are flat:
nets are joined across sheets by power ports and global labels only.
