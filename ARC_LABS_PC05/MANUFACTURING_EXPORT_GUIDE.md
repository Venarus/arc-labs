# Manufacturing export guide

Implementation: `src/export` (`exportManufacturing`). Tests: `tests/export.test.ts` (25 tests),
`tests/examples.test.ts`, `scripts/build-examples.ts`. Example output: `examples/*/manufacturing/`.

> The exported files are generated from the PCB document and are checked structurally and by independent parsers.
> They were **not** sent to, viewed in the CAM system of, or validated by a PCB manufacturer. The export never
> labels a package as production-ready: the report status is `not_reviewed`, `blocked` or `reviewed_by_user`, and
> even `reviewed_by_user` only records that the user confirmed a review. Inspect the files in an independent
> Gerber viewer and compare them with your manufacturer's requirements before ordering.

## 1. What is exported

```ts
const job = module.exportManufacturing({ naming: 'protel', zip: true });   // worker when available
const pack = await job.promise;                                            // ManufacturingPackage
// or headless: exportManufacturing(project, footprints, symbols, settings)
```

| File (Protel naming) | Content | Format |
| --- | --- | --- |
| `<name>.GTL`, `.GBL` | Top / bottom copper | Gerber X2 |
| `<name>.G2`, `.G3` | Inner copper layers 1 and 2 (four-layer boards, experimental) | Gerber X2 |
| `<name>.GTS`, `.GBS` | Top / bottom solder mask openings | Gerber X2 |
| `<name>.GTO`, `.GBO` | Top / bottom silkscreen (legend) | Gerber X2 |
| `<name>.GTP`, `.GBP` | Top / bottom solder paste — only for sides that carry SMD pads | Gerber X2 |
| `<name>.GKO` | Board outline and cutouts (profile) | Gerber X2 |
| `<name>-PTH.DRL` | Plated holes (through-hole pads, vias, plated mounting holes) | XNC / Excellon |
| `<name>-NPTH.DRL` | Non-plated holes — only when there are any | XNC / Excellon |
| `<name>-BOM.csv` | Bill of materials ("Malzeme Listesi") | CSV, UTF-8 with BOM |
| `<name>-PickPlace.csv` | Component placement | CSV, UTF-8 with BOM |
| `<name>-report.json` | Machine-readable export report | JSON |
| `<name>-rapor.txt` | Human-readable export report (Turkish or English) | text |
| `<name>-uretim.zip` | All of the above | ZIP (deflate) |

`<name>` is the project name reduced to safe ASCII characters (`sanitizeFileStem`: "NE555 Osilatör" →
`NE555_Osilator`). With `naming: 'descriptive'` the Gerber files are called `<name>-top_copper.gbr` and so on.

Settings (`ManufacturingExportSettings`, JSON Schema `contracts/export-settings.schema.json`):

| Setting | Default | Meaning |
| --- | --- | --- |
| `naming` | `'protel'` | `'protel'` or `'descriptive'` file names |
| `origin` | `'board_bottom_left'` | Coordinate origin of all files; `'document'` keeps the document origin |
| `tentVias` | `true` | Vias get no solder mask opening |
| `netAttributes` | `true` | Write `%TO.N` / `.C` / `.P` object attributes (net, component, pin) |
| `includePaste`, `includeBom`, `includePickPlace` | `true` | |
| `pickPlaceSmdOnly` | `false` | Only surface-mount parts in the placement file |
| `bottomRotation` | `'top_view'` | Rotation convention of bottom-side parts (`'bottom_mirrored'` = 360° − angle) |
| `locale` | `'tr'` | Language of the CSV headers and the text report |
| `creationDate` | now | ISO 8601 date written into the files; fix it for byte-identical output |
| `zip` | `true` | Build the ZIP archive |
| `userReviewConfirmed` | `false` | Set only after the user reviewed the report and the files |

The same project and the same `creationDate` give byte-identical files and a byte-identical ZIP (tested).

## 2. Geometry and coordinates

- All files share one coordinate system: millimetres, +X right, **+Y up**, origin at the bottom-left corner of the
  board outline by default (`pcbToFabNm`, see `docs/COORDINATE_SYSTEMS.md`). Gerber files carry
  `%TF.SameCoordinates%`.
- Everything is written from the flattened board in integer nanometres — the same geometry DRC checked. Pad
  sizes, hole diameters, board dimensions and layer assignments are preserved exactly; nothing is taken from the
  screen.
- Zone fills that are stale are regenerated in a working copy before the export, so exported copper equals
  checked copper (`report.zones.regenerated`).

## 3. Gerber files

Written by `src/export/gerber/gerberWriter.ts` against the Ucamco *Gerber Layer Format Specification*
(revision 2026.05 was consulted on 2026-12-02; the exact URL is in `ASSET_PROVENANCE.json`).

| Aspect | Implementation |
| --- | --- |
| Format statement | `%FSLAX46Y46*%` and `%MOMM*%`: absolute coordinates, millimetres, 6 decimals — the integer in the file is the nanometre value |
| Polarity | `%LPD*%`; holes inside regions with `%LPC*%` |
| Apertures | Standard circle `C`, rectangle `R`, obround `O`; aperture macros with primitives 1 (circle) and 21 (centre line) for rounded-rectangle and rotated pads |
| Tracks | `D01` draws with a circular aperture of the track width |
| Pads, vias | `D03` flashes |
| Zones | Regions `G36` / `G37`, holes cut with clear polarity |
| Silkscreen | Stroked with the original NOTREDA stroke font and the footprint graphics (the same strokes the editor and the 3D viewer draw) |
| Outline | Closed contour on the profile layer, cutouts included |
| File attributes | `%TF.GenerationSoftware`, `%TF.CreationDate`, `%TF.ProjectId`, `%TF.SameCoordinates`, `%TF.FileFunction` (`Copper,L1,Top`, `Copper,L2,Inr`, `Soldermask,Top`, `Legend,Top`, `Paste,Top`, `Profile,NP`, …), `%TF.FilePolarity`, `%TF.Part,Single` |
| Aperture attributes | `%TA.AperFunction`: `Conductor` (tracks), `ComponentPad` (through-hole pads), `SMDPad,CuDef` (surface-mount pads), `ViaPad`, `WasherPad` (copper ring of a mounting hole), `Profile` (outline); each followed by `%TD.AperFunction*%` |
| Object attributes | `%TO.N` (net), `%TO.C` (reference), `%TO.P` (reference, pin) when `netAttributes` is on |
| Deprecated commands | None (no G54, G70 / G71, G90 / G91, M00 / M01, IP, LN, …) |
| End of file | `M02*` |

Non-ASCII characters in attribute values are written as `\uXXXX` escapes as the specification requires
(the project name "NE555 Osilatör" becomes `NE555 Osilat\u00F6r`).

## 4. Drill files

Written by `src/export/excellon/excellon.ts` in the XNC subset of Excellon (Ucamco *XNC Format Specification*,
revision 2021.11):

```
M48
; DRILL file {NOTREDA Labs pcb-schematic 0.1.0}
; FORMAT={-:-/ absolute / metric / decimal}
; #@! TF.CreationDate,2026-12-02T00:00:00Z
; #@! TF.GenerationSoftware,NOTREDA Labs,pcb-schematic,0.1.0
; #@! TF.FileFunction,Plated,1,2,PTH
METRIC
T01C0.400
T02C0.800
%
G05
T01
X23.1140Y11.4260
T02
X8.8900Y5.3300
…
M30
```

(Shortened from `examples/ne555-oscillator/manufacturing/NE555_Osilator-PTH.DRL`; the real file defines five
tools.)

- Metric, absolute, explicit decimal points (no zero-suppression ambiguity).
- One tool per hole diameter, hits grouped by tool.
- Plated and non-plated holes are in **separate files**, announced with `TF.FileFunction` comments
  (`Plated,1,<n>,PTH` / `NonPlated,1,<n>,NPTH`).
- Oblong pad holes are written as routed slots (`G00` … `M15` … `G01` … `M16`) and listed under "unsupported /
  attention" in the report, because slot handling differs between manufacturers.

## 5. Bill of materials and placement

BOM (`buildBom`, `bomToCsv`): one line per group of identical parts (same definition, value and footprint) that
are placed on the board. Columns: references, quantity, value, description, package, footprint id, mounting.

Placement (`buildPlacement`, `placementToCsv`): one line per placed component. Columns: reference, value, package,
X, Y (millimetres, fabrication coordinates of the footprint origin, 4 decimals), rotation (degrees), side,
mounting.

Both are RFC 4180 CSV with a UTF-8 byte order mark so that spreadsheet programs keep Turkish characters. Cells
that a spreadsheet would execute as a formula (`=`, `@`, leading tab …) are neutralised with a leading apostrophe.

## 6. Export report and status

`report` (`ExportReport`) lists the exported layers with flash / draw / region counts, the board dimensions,
hole counts per tool, component counts, unrouted connections, DRC errors and warnings with a per-rule summary,
unverified footprints, unsupported features, the per-file validation result, the status, the blockers and a
disclaimer.

| Status | When |
| --- | --- |
| `blocked` | At least one blocker: DRC errors, unrouted connections, a generated file failed the structural check, or an **unverified footprint** is used |
| `not_reviewed` | No blocker, and the user has not confirmed a review (default) |
| `reviewed_by_user` | No blocker and `userReviewConfirmed: true` |

The manufacturing workspace only enables the confirmation ("Raporu ve dosyaları inceledim (üretilebilirlik
garantisi değildir).") when nothing blocks and the report is not stale. A blocked package is still exported — the
files are useful for inspection — but its status says why it must not be ordered.

## 7. Validation that was actually performed

| Check | Tool | Scope | Result |
| --- | --- | --- | --- |
| Structural re-read of every generated Gerber and drill file | Built-in `verifyGerber` / `verifyExcellon` (separate tokenisers, no code shared with the writers): format statement, units, apertures defined before use, balanced regions, no deprecated commands, end-of-file marker | Every export (`report.validation`) | All files of all examples pass |
| Independent parse | `gerber-parser` 4.2.7 (tracespace, MIT) | Every Gerber and drill file of the 11 examples and of the export tests | All accepted; the only warnings are that this parser (which predates Gerber X2) skips attribute commands |
| Independent layer identification | `whats-that-gerber` (dependency of pcb-stackup) | File names of the export tests and examples | Every file identified with the intended layer type and side, inner layers included |
| Independent render | `pcb-stackup` 4.2.8 (tracespace, MIT) | The fabrication set of every example | Board size equals the document: see the table below |
| Coordinates | Unit tests compare pad, via and hole positions and tool diameters in the files with the flattened board | `tests/export.test.ts` | Pass |
| Determinism | Two exports with the same input compared byte by byte, ZIP included | `tests/export.test.ts`, `tests/examples.test.ts` | Pass |

| Example | Copper layers | Files | gerber-parser accepted | pcb-stackup board size | Report status | Unverified footprints |
| --- | --- | --- | --- | --- | --- | --- |
| `led-resistor` | 2 | 13 | 9/9 | 36 x 22 mm | `blocked` | led_5mm |
| `voltage-divider` | 2 | 12 | 8/8 | 34 x 20 mm | `not_reviewed` | — |
| `rc-low-pass` | 2 | 12 | 8/8 | 34 x 18 mm | `not_reviewed` | — |
| `push-button-led` | 2 | 12 | 8/8 | 44 x 22 mm | `blocked` | led_5mm |
| `transistor-switch` | 2 | 12 | 8/8 | 40 x 26 mm | `blocked` | led_5mm |
| `ne555-oscillator` | 2 | 12 | 8/8 | 50 x 32 mm | `blocked` | led_5mm |
| `op-amp-amplifier` | 2 | 12 | 8/8 | 46 x 30 mm | `not_reviewed` | — |
| `digital-logic-latch` | 2 | 12 | 8/8 | 52 x 36 mm | `blocked` | led_5mm |
| `arduino-nano-board` | 2 | 13 | 9/9 | 48 x 58 mm | `blocked` | arduino_nano_socket, led_5mm |
| `two-layer-regulator` | 2 | 13 | 9/9 | 52 x 30 mm | `blocked` | led_5mm |
| `four-layer-oscillator` | 4 | 14 | 10/10 | 50 x 32 mm | `blocked` | led_5mm |

Not done: no file was opened in a manufacturer's CAM software or an external desktop viewer (none is installed on
the development machine), no order was placed, and no board was built.

## 8. Saving files safely

`exportManufacturing` works in memory and returns relative file names only (`ExportFile.name` never contains a
directory; `isSafeRelativeName` is asserted for every generated name). Whoever writes the files to disk must
resolve the names against the chosen folder:

```ts
import { resolveInsideDirectory } from '@notreda/pcb-schematic';
const target = resolveInsideDirectory(chosenFolder, file.name);   // null for traversal, absolute paths, drive letters, device names
```

The preview's Electron shell does exactly this in the main process (`src/preview/electron/main.cjs`): the page can
only ask to save a named file through a native dialog, and names are validated again on the privileged side.

## 9. Known limits of the export

- Silkscreen is not clipped at pads or at the board edge.
- No blind, buried or micro vias; every via and through-hole pad spans all copper layers.
- Four-layer output is experimental: the inner layers are exported as full copper images (planes as regions) and
  were re-read by independent parsers, but no layer-stack document (dielectric thicknesses, materials) is
  produced and no manufacturer validated the stackup.
- No Gerber job file (`.gbrjob`), no IPC-2581, no ODB++, no IPC-D-356 netlist, no panelisation, no fabrication
  drawing, no drill map, no assembly drawing.
- Thermal reliefs and zone fills are exported exactly as stored; their suitability for a given process was not
  validated.
- Component rotation conventions of assembly houses differ; check the placement file against the assembler's
  expectations (the rotation is the footprint rotation of this library, zero = pin 1 at the left / top-left).
