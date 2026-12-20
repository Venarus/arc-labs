# Expansion packages — `@notreda/components`

An expansion package adds components to the library without touching the core library. The core
library (100 components) keeps its own catalog, metadata and hand-written binding table; an
expansion is a folder next to it with its own catalog, definitions, models, pictures, bindings
and land patterns. The application lists both together.

> **Türkçe özet.** Genişleme paketi, çekirdek kütüphaneye dokunmadan yeni bileşen ekler. Bir
> “NOTREDA Component” paketi (`.zip` ya da klasör) `python scripts/import_expansion.py --package <yol>`
> komutuyla `expansions/<ad>/` klasörüne dönüştürülür; ardından proje kökünde `npm run build`
> çalıştırılır. İçe aktarma hiçbir elektriksel değer uydurmaz: kaynak paketin “doğrulanmadı”
> işaretleri korunur ve uygulamada gösterilir.

Installed at present: `expansions/notreda-component-0.1.0` — 1690 components of the package
“NOTREDA Component 0.1.0” (`notreda-labs-yeni-bilesenler-0.1.0-20261203`). The numbers of this
package are in the last section.

## Importing a package

```bash
# from packages/components; Python 3.9+, Pillow optional (used to reduce the pictures)
python scripts/import_expansion.py --package <folder or .zip>
python scripts/import_expansion.py --package <zip> --name my-package --picture-size 256

# then, from the project root
npm run build            # build:packages -> matrix -> expansions -> firmware -> assets:sync -> build:app
npm run test             # includes tests/integration/expansion-*.test.ts
```

| Option | Meaning |
| --- | --- |
| `--package` | The source package: a folder or a `.zip` of one (`library/library_index.json` inside). Only read. |
| `--out` | Output folder. Default: `expansions/<name>` of this package. |
| `--name` | Folder name of the expansion. Default: `notreda-component-<version>`. |
| `--picture-size` | Edge of the library pictures in pixels (default 256, WebP). |
| `--skip-pictures` | Copy the pictures unchanged (also what happens without Pillow). |

The import of the 1690-component package takes about 40 s. It verifies the manifest of the source
package (every file and its SHA-256), refuses archives with unsafe paths, and stops with exit code 2
when the package cannot be imported. Running it again replaces the folder; the result is the same
byte for byte apart from the `importedAt` time stamp in `PACKAGE.json` (checked by importing the
0.1.0 package twice).

Component identifiers must be unique across all packages. `ComponentLibrary.registerPackage`
rejects a duplicate with `DUPLICATE_ID`, and the application build stops on it.

## Layout of an expansion

```
expansions/<name>/
  PACKAGE.json         origin of the package, what was imported, every check that ran
  catalog.json         light catalog (the format of COMPONENT_CATALOG.json, with its own packageId)
  metadata/<id>.json   component definitions (the format of assets/metadata)
  models/<id>.glb      the models as delivered; operable parts separated into nodes (see below)
  thumbnails/<id>.webp pictures for the library panel
  bindings.json        schematic symbol and PCB footprint of every component
  footprints.json      land patterns generated for packages the editors have no footprint for
  LICENSE_NOTICES.md   licence notices of the source package (and LEGAL_COMPLIANCE.md when delivered)
```

`bindings.json` is the counterpart of `src/bindings/componentBindings.ts` of the core library:

```jsonc
{
  "schemaVersion": "1.0.0",
  "packageId": "notreda.component-0.1.0",
  "numbering": "part",                       // pin numbers of the part itself, see below
  "bindings": {
    "ntc.ana.acs712.soic-8": { "role": "part", "pcb": { "footprintId": "soic8", "match": "exact" } },
    "ntc.sen.yl-38": {
      "role": "part",
      "pcb": { "footprintId": "pinheader_1x06", "match": "compatible", "mounting": "off-board", "note": { "tr": "…", "en": "…" } }
    }
  }
}
```

A binding without `schematic` gets the block symbol the application generates from the pin list.
A binding without `pcb` has no footprint. `role` is `part` or `prototyping`: the prototyping aids
and accessories of the source (perfboards, jumper shunts, lever connectors, heat sinks, a soldering
station) are `prototyping`, which means no symbol and no footprint; those that conduct connect
their pins in the simulation (`connectivity`). No other part has a `simulation` entry in the file:
an expansion brings no simulation models of its own. The application derives them from the family
of the part when the package is read (see “Family models” below); an entry the package does write
is never replaced.

## What the import decides, and from what

**Categories and groups.** The source category and sub-category map to one of the 14 categories of
the shared contract (`expansion_tables.py`); the sub-category becomes a *group*
(`classification.group`, identifier = slug of its English name) that the library panel shows as a
sub-list. Keywords include the Turkish group name, part numbers, aliases and the package.

**Pins and contacts.** One electrical pin per pin of the source. A mounting tab or a pad named
`<pin>_TAB` is a further contact of the pin it is named after, and so is the mating side of a
connector pin. A through-hole lead is positioned where it enters its host (the seating plane): the
tip stored in the source moved back by the insertion depth. Every pin anchor of the GLB must lie
within 0.02 mm of the metadata position, otherwise the import reports it (`checks.anchorProblems`).

**Pin numbering.** Symbols and footprints address the pins by the part's own pin numbers
(`"numbering": "part"`): pin 7 of the part is pad 7 of the footprint and pin 7 of the block symbol.
The core library uses its hand-written `pinMap`/`padMap` tables instead.

**Part number.** The manufacturer part number of the source when there is one; for a generic part
the type designation its name begins with (`CD4011B`, `74HC00`).

**Schematic symbol.** A drawn symbol of `@notreda/pcb-schematic` only where the pins identify
themselves: two-pin parts with a stated polarity (anode/cathode, positive/negative), transistors
with `B`/`C`/`E` or `G`/`D`/`S` pins, potentiometers (`CCW`/`WIPER`/`CW`), bridge rectifiers and
single-row connectors numbered 1…N. The symbol must have exactly the pins of the part. Every other
part gets the generated block symbol, which is correct by construction because it is drawn from the
pin list.

**Land pattern.** Each contact is classified as soldered to the carrier board (`on`), reached by a
wire (`off`) or neither; the part is then `board`, `off-board` or `mixed`.

- *Built-in footprint* — chosen when the footprint was drawn for the package of the part (DIP,
  SOIC, SOT-23, SOT-223, TO-220, axial, chip 0603/0805/1206, radial capacitors, HC-49, pin headers,
  LEDs, 7-segment), has the same pad numbers, and every pad of the model lies within 0.13 mm of its
  pad in one of the four quarter turns. Through-hole leads must fit the drilled hole, surface
  contact faces must lie on the land, and the body must stay inside the courtyard (0.6 mm slack).
  Match `exact`.
- *Generated land pattern* — otherwise. Pad positions are the pin positions of the model; hole and
  pad sizes follow from the lead cross-sections and contact faces measured in the GLB geometry.
  Pads of different pins keep at least 0.2 mm (the default clearance of the PCB editor); a pattern
  whose pad extensions had to be reduced for that, or that cannot keep the distance, is listed in
  `checks.footprintWarnings`. Identical patterns are shared
  between parts. Every generated pattern is `verification.status = "unverified"`: nobody compared
  it with a manufacturer's land pattern drawing.
- *Off-board part* (a battery, a motor, a panel meter, a module on a cable) — a row of wire pads,
  one per pin: the built-in pin header footprint of that pin count, or a generated row where the
  editors have no header with that many pins (`mounting: "off-board"`, match `compatible`). The
  3D model is not put on the board.
- *Mixed part* (soldered pins plus a cable side) — its generated pattern carries both; the wire
  pads are listed in `pcb.wirePads`.

Slotted holes are not generated: a lead with a flat cross-section gets a round hole that takes its
diagonal.

**Breadboard.** `mounting.breadboardCompatible` is decided with the strip model of a breadboard and
not from the pitch alone: all leads that point down must find a hole at once (0.3 mm tolerance) and
no two of them may share a terminal strip unless the part joins them itself. Both headings are
tried. A 2×N header is on the 2.54 mm grid and still fails, because it would short its rows; a
TO-92 with 1.27 mm lead spacing fails as delivered.

**Pictures.** Reduced to `--picture-size` and written as WebP (260 MB of PNG → 14.7 MB for the
0.1.0 package). The import copies the models byte for byte.

## Operable parts: knobs, levers, sliders and plungers

A package delivers every model as one mesh, and `interactiveParts` of an imported definition is
empty. A potentiometer whose shaft is part of that mesh can be simulated - its family adds the
parameter `position` - but not turned in the 3D view. For the parts a hand operates, a second step
after the import separates the operable piece into a node of its own and describes it:

```bash
# 1. In Blender 5.3 (a scratch file: the scene is emptied), from packages/components
blender --background --python blender/scripts/split_expansion_controls.py -- \
        --models expansions/<name>/models --out <folder>
# 2. Check the result against the delivered models and put it into the package
python scripts/apply_expansion_controls.py --package expansions/<name> --controls <folder>
python scripts/apply_expansion_controls.py --package expansions/<name> --controls <folder> --check
```

Step 1 opens the delivered GLB, moves the faces of the operable piece into an object named
`PART__…` (a child of the root, its origin at the pivot) and exports with the settings of the
library generator. It writes `controls.json`: for every part its `interactiveParts` - node, kind,
axis, pivot, travel and the parameter it moves with.

Step 2 accepts a model only when it is the delivered model and nothing else: the same materials,
per material the same triangles (corner positions to 0.1 µm, normals to 1e-3), every delivered node
(root and pin anchors) unchanged, and as new nodes exactly the described parts. It then replaces
`models/<id>.glb`, writes `interactiveParts` and the model statistics into the metadata, and records
the change with the SHA-256 of the delivered and of the separated model in `PACKAGE.json`
(`controls`). After a new import both steps are run again.

| Family | Parts | Operable piece | Motion | Parameter |
| --- | --- | --- | --- | --- |
| Panel potentiometers | RV16, RV24, 3590S | `PART__shaft` | turns about the shaft: 300° (RV16, RV24), 10 turns (3590S) | `position` |
| Trimmers | 3266W, 3296W/X/Y, 3386P, RM-065 | `PART__screw`, `PART__rotor` | 12 turns, 25 turns, 310°, 270° | `position` |
| Toggle switches | MTS-103, MTS-202, MTS-203 | `PART__lever` | tilts 18° to either side along the pin row | `position` |
| Rocker switch | KCD4-201 | `PART__rocker` | tilts 10° to either side | `closed` |
| DIP switches | 2, 6, 8 and 10 positions | `PART__slider1` … `PART__sliderN` | slides 1.58 mm across its slot | `switch1` … `switchN` |
| Tactile switches | B3F-4055, B3S-1000 | `PART__plunger` | goes down 0.3 mm / 0.25 mm while pressed | `pressed` |

19 parts, 41 operable pieces. The travel is the manufacturer's where the package or the data sheet
states it (300°, the number of turns, 310° of the Bourns 3386, 0.3 mm pretravel of the Omron B3F);
the throw of the toggle levers is the angle the package itself models (the lever of the MTS-202 is
delivered leaning 18° to one side); 270° of the RM-065 (makers state 210° to 270°), 10° of the
rocker and 0.25 mm of the B3S are typical values and are named as such in the note of the part.
The position of a lever follows the contact: in position `a` (common joined to A) it leans to the
side of B, as a real toggle switch does.

## Family models: simulation of expansion parts

A package states what a part *is* (its group, its part number, its pins by name, its characteristic
values); it does not say how to simulate it. `src/expansions/families.ts` derives the simulation
binding from that, when the package is read (`loadExpansionPackages(root, { models })`):

- A **rule** recognises a part by its group and pins and returns the model of the simulation engine,
  the pin map (model pin → pin of the part, by the names of the part's pins) and the values: taken
  from the part (`vf` → `forwardVoltage`), fixed by the rule, or added as a parameter the user sets
  (the position of a potentiometer, the state of a switch). Rules exist for passives, diodes and
  LEDs, transistors and thyristors, amplifiers and comparators, regulators and references, logic
  ICs (74xx / CD4000, by function code and logic family) and electromechanical parts.
- Every derived binding is **checked against the model** when the library is built: every model pin
  is mapped or declared unconnected, every parameter exists, every value (and every limit the user
  can reach) is inside the range the model accepts. A rule that gets this wrong throws
  `FamilyRuleError`; it does not ship.
- A part no rule recognises **stays without a model** and is reported as unsupported. Nothing turns
  an unknown part into a wire or an open circuit silently.
- The binding carries a note that says it is a family model and that the values are the package's
  unverified figures; the support matrix marks it `origin: "family"`, `partData: "unverified"`, and
  the simulation badge of the library is “partial”.
- **Light.** For a part of the LED families the material of the model that gives the light
  (`led_red`, `led_phosphor`, `led_clear` …, exactly one per model) is declared as a light emitter
  (`dynamicMaterials`, with the colour of the light): the body shines with the brightness the
  simulation reports. The files of the package are not changed for this.

**Corrections.** `src/expansions/corrections.ts` corrects what a package states wrongly, where it is
read. One kind exists: `internalConnections` lists pins that are one node inside the body; a package
that uses the field for the two ends of an *element* (the resistors of an isolated array, the
windings of a choke) would short every element. For the groups `resistor-arrays`,
`resistor-networks` and `common-mode-chokes` such pairs are removed and listed in
`assets/expansions/index.json` (`corrections`) and in the output of the build.

Every part with a family model is then solved in the reference circuit of its family, with its own
definition, pin map and parameters, and compared with an independent expectation
(`tests/support/family-circuits/`, `tests/integration/expansion-simulation-*.test.ts`); the worst
part of every family is in `ACCURACY_REPORT.md`.

## What stays marked as not verified

Nothing electrical is invented and nothing is promoted. The import carries the status of the source
into every definition, and the application shows it:

| Field of the definition | Value for an imported part | Shown as |
| --- | --- | --- |
| `validation.pinMappingSource`, `capabilities.electricalPins` | `requires-validation` while the source says `pending_review` | Notice on the detail card (pin functions, dimensions and technical values not verified); schematic and PCB badges “partial” with a note |
| `physical.dimensionVerification`, `validation.status` | `nominal-generic`; `validated` (geometry and pin anchors match the metadata) | 3D badge “full” with the note “model consistent with its metadata …; dimensions not verified against the manufacturer document” |
| `electrical.simulation.status` | `not-available` in the file; the binding is derived from the family where a rule recognises the part | Simulation badge “partial” with the note “simulated with unverified data” for a family model; “none” otherwise, and the simulation leaves the part out with a diagnostic |
| `schematic.status` | `available` (drawn symbol) or `generated-block` | Capability note |
| `pcb.footprintVerified` | `true` only for a built-in footprint that is itself verified | Capability note; the manufacturing report blocks “ready” for unverified patterns |
| `extensions.source.technicalVerification` | the status of the source (`pending_review`) | Recorded |

`PACKAGE.json` keeps the counts and every warning of the import, so that a later reader can see
what was decided without running it again.

## How the application uses a package

1. `npm run matrix` adds the components to `COMPONENT_SUPPORT_MATRIX.json`.
2. `npm run expansions` (`scripts/build-expansions.mjs`) converts every definition with
   `toContractDefinition`, validates it against the shared contract, checks that the footprint has
   a pad for every pin number, and writes `assets/expansions/index.json` and
   `assets/expansions/<name>/definitions/NNN.json` (120 definitions per file). One failure stops
   the build. `npm run expansions:check` fails when the files are out of date.
3. `npm run assets:sync` copies models, pictures and `footprints.json` to `assets/expansions/<name>/`.
4. At run time the core library is offered first; the expansion chunks follow in the background and
   the library panel is updated once. Land patterns are registered with the PCB editor when a part
   that uses them is placed, and the routing worker receives only what the project uses.

## API

```ts
import { EXPANSION_FILES, EXPANSIONS_FOLDER, expansionAssetRoot, expansionFootprintsAsset,
  readExpansionBindings, readExpansionFootprints } from '@notreda/components';
import { loadExpansionPackages } from '@notreda/components/node';

const library = new ComponentLibrary({ loader: createNodeFsLoader(packageRoot) });
await library.load();
for (const expansion of await loadExpansionPackages(packageRoot)) {
  await library.registerPackage(EXPANSION_FILES.catalog, expansion.loader);   // DUPLICATE_ID on a clash
  const binding = expansion.bindings.get('ntc.ana.acs712.soic-8');             // ComponentBinding
  const footprint = expansion.footprints.get('ntc.fp.0201.4c834bf7');          // generated land pattern
}
```

| Export | Description |
| --- | --- |
| `loadExpansionPackages(packageRoot, { models? })` *(from `/node`)* | The packages below `<packageRoot>/expansions` in folder order: `folder`, `directory`, `loader`, `summary`, `bindings`, `footprints`, `corrections`. With `models` (a lookup of the simulation models) the family bindings are derived and `families` names the family of every part. |
| `deriveExpansionSimulation(definition, models)`, `withFamilyParameters(definition, derivation)` | The family binding of one part (or null), and the definition with what the family adds: parameters, editable values, light emitters. |
| `correctExpansionDefinition(definition)` | The definition as the application must read it, and what was corrected. |
| `readExpansionBindings(raw)` | `bindings.json` → `Map<componentId, ComponentBinding>`; applies the document's `numbering`. Throws `INVALID_CATALOG`. |
| `readExpansionFootprints(raw)` | `footprints.json` → `Map<footprintId, ExpansionFootprint>`. Throws `INVALID_CATALOG` / `DUPLICATE_ID`. |
| `EXPANSION_FILES`, `EXPANSIONS_FOLDER` | File and folder names of a package. |
| `expansionAssetRoot(folder)`, `expansionFootprintsAsset(folder)` | Asset paths inside the application's asset root. |
| `readLibraryExtension(definition)` | `group`, `mounting.package`, `partValues`, `validation`, `role`, `support` of a contract definition. |
| `toContractDefinition(source, { binding, support, assetRoot, footprintAsset })` | Contract definition of an expansion component. |

## Removing or replacing a package

Delete `expansions/<name>/` and run `npm run build`; `assets/expansions/<name>/` is removed by
`assets:sync`. Projects that use a removed component keep the definition they were saved with (the
project file embeds it) but lose its model and footprint files.

## The installed package in numbers

Measured by the import and by `tests/integration/expansion-*.test.ts`; nothing here is an estimate.

| | Count |
| --- | --- |
| Components | 1690 (1678 parts, 8 prototyping aids, 4 accessories) |
| GLB models that load in the 3D engine without a warning | 1690 (801 190 triangles in total, no textures) |
| Parts with a schematic symbol | 1678 — 536 on a drawn symbol (29 different symbols), 1142 on a generated block symbol |
| Parts with a land pattern | 1678 — 909 on built-in footprints, 769 on 389 generated patterns |
| … of the 909: soldered parts on a verified built-in footprint (`exact`) | 739 (732 until the round LED and seven-segment patterns were verified on 5 December 2026) |
| … of the 909: soldered parts on a built-in footprint that is itself unverified (`exact`) | 64 |
| … of the 909: off-board parts on wire-pad rows of built-in pin headers (`compatible`) | 106 |
| … of the 769: soldered parts / off-board parts on generated wire-pad rows | 752 / 17 |
| Off-board parts in total / mixed parts | 123 / 11 |
| Breadboard-compatible parts | 767 (all 767 seat in the 3D engine; 448 of them through an automatic quarter turn) |
| Components without symbol and footprint (3D only) | 12: 3 heat sinks, 1 soldering station, 4 perfboards, 1 jumper shunt, 3 lever connectors |
| Simulation models the package brings | 0 |
| Parts simulated with a family model | 1088 in 58 families (132 validated-full, 956 validated-simplified models); every one solved in the reference circuit of its family: 2122 comparisons |
| Parts that only conduct / parts without a model | 112 (104 connectors, 8 prototyping aids) / 490 |
| Definitions corrected while reading | 4: three isolated resistor arrays and the common-mode choke (element ends listed as joined pins) |
| Parts operated in the 3D view / parts that light up with the simulation | 19 (41 operable pieces) / 14 (13 LEDs and the RGB LED) |
| Technical data status of the source | `pending_review` for all 1690 |
| Generated patterns that violate the default design rules of the PCB editor | 2: `ntc.fp.led-5mm-4.f513d365` (four leads 1.27 mm apart: annular ring, hole to hole) and `ntc.fp.silindir-d2x6.d7b64638` (2×6 mm crystal, leads 0.7 mm apart: annular ring, clearance, hole to hole) |
| Import warnings | 5 (USB-C receptacle, SOD-523, 2× QFN-48: pad extensions reduced; 2×6 mm crystal: pads closer than 0.2 mm) |
| Size (1 MB = 10⁶ bytes) | package folder: models 44.1 MB, pictures 14.7 MB, metadata 21.5 MB. Application asset folder: 69.4 MB for the package (models, pictures, land patterns, definition chunks), 85.9 MB together with the core library |
