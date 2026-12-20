# Completion report — NOTREDA Labs PC 5/5, `@notreda/pcb-schematic` 0.1.0

Date: 2026-12-02. This report states what exists, what was measured and what is missing. Where something was not
done or not verified, it says so.

## 1. Result in one page

- The package builds and runs on its own: schematic editor, PCB editor, 3D viewer, design checking and
  manufacturing export, with a Turkish interface, a public TypeScript API and a standalone development
  application (109 source files, about 30,520 lines; 19 test and harness files, about 6,636 lines).
- **285 of 285** unit and integration tests pass, **31 of 31** end-to-end scenarios pass in Electron with real input, and
  **16 of 16** checks of a host application built from the public entry points pass (`TEST_REPORT.md`).
- 11 example projects are generated reproducibly; all pass ERC and DRC, are completely routed, and their
  manufacturing files are accepted by an independent Gerber parser and renderer.
- **Not done:** integration with the other four modules (they were not available), validation of the exported
  files by a manufacturer or a CAM tool, verification of 27 symbols and 11 footprints against documents, and the
  features listed in section 3.
- **Experimental**, usable but with documented limits: the automatic router, copper zones, four-layer boards.

A clean check result or a successful export is not evidence that a circuit works, is safe, or can be manufactured.
The software says so itself in every check result and export report.

## 2. Implemented

| Area | What works | Evidence |
| --- | --- | --- |
| Shared data | Local model of the contract for `schemaVersion "1.0.0"` (Project, ComponentDefinition, ComponentInstance, PinDefinition, PinReference, Net, Wire, Transform3D, SimulationRequest / Result, SchematicDocument, PcbDocument); 20 edit command types (19 leaf commands and `batch`) with exact inverses; hand-written validators and JSON Schemas for project, schematic, PCB, symbol, footprint, routing data and export settings | `SHARED_CONTRACT.md`, `contracts/`, `tests/validation.test.ts` |
| Schematic editor | Canvas editor with pan, zoom, configurable grid, snap; place, select, box-select, move, rotate, mirror, copy / cut / paste, duplicate, delete; wires with corners, reshaping and deletion; explicit junctions; local and global net labels; ground and supply symbols; "not connected" markers; text; reference and value editing; several sheets; undo / redo; Turkish tooltips and shortcuts | `tests/schematic.test.ts`, `tests/ui.test.tsx`, end-to-end 3 – 8 |
| Connectivity | Every connection is a reference to a component id and pin id. Crossing wires do not connect; a junction is an object in the document; moving, rotating, mirroring and deleting keep the references. Positions are never used to decide connectivity (a position that only looks connected is reported as `ERC_VISUAL_OVERLAP`) | `tests/schematic.test.ts` |
| Symbol library | 111 symbols with Turkish and English names, pins (id, name, number, position, orientation, electrical type), reference prefix and parameters; 12 multi-unit parts (gates, operational amplifiers); 96 aliases; search | `SYMBOL_CATALOG.json`, `tests/libraries.test.ts` |
| Netlist | Structured netlist for simulation, PCB and the complete project; parameters in SI units; ground net, unconnected pins, excluded items; simulation request envelope | `tests/netlist-erc.test.ts` |
| Electrical rule check | 23 rules with error / warning severity, Turkish and English messages, affected objects and positions for navigation | `ELECTRICAL_RULES.md`, `tests/netlist-erc.test.ts` |
| PCB editor | Rectangular and polygonal outline, cutouts, thickness; placement, movement, rotation, top / bottom side, alignment and distribution; duplication of copper and mechanical objects (a footprint is never duplicated, because it stands for a component); grid and snap; layer visibility and active layer; measuring tool; mounting holes; silkscreen text; reference labels; ratsnest of unrouted connections | `tests/pcb.test.ts`, end-to-end 11 – 21 |
| Footprint library | 46 footprints (37 through-hole, 9 surface-mount) with pads, drills, layers, mask and paste, silkscreen, courtyard, origin, orientation, body for the 3D placeholder; assignment in the properties panel and in the PCB update | `FOOTPRINT_CATALOG.json`, `tests/libraries.test.ts` |
| Layers | 1, 2 and 4 copper layers; mask, silkscreen, paste, outline and mechanical layers; Turkish names, colours, visibility | `src/layers`, `tests/pcb.test.ts` |
| Manual routing | From a pad or existing copper of a net; live preview; corners; 45°, 90° and free angle; width; layer change with a via; step back; finish and cancel; edit width and end points; delete. A segment that would violate clearance or touch another net is refused, with the conflict shown | `tests/pcb.test.ts`, end-to-end 13 – 15 |
| Automatic routing | Grid A* with vias and layer changes, single net or all nets, obstacle and board-edge awareness, cost function, progress, cancellation. Every route is re-checked with the exact clearance code before it is returned; failures are reported per connection; nothing is applied until the caller accepts | `ROUTING_ALGORITHMS.md`, `tests/routing-zones-sync.test.ts`, end-to-end 16 |
| Copper zones | Polygon zones with a net; clearance to other nets; clipping to the board and cutouts; thermal reliefs; removal and reporting of isolated islands; stale-fill detection | `tests/routing-zones-sync.test.ts` |
| Design rule check | 20 rules on integer-nanometre geometry: shorts, clearance, board edge, outside board, track width, drill, annular ring, via size, hole spacing, unrouted, layer, component overlap, outline, footprint, unknown net, stackup, zones (stale, unfilled, island), dangling tracks; measured and required values, positions, Turkish messages | `DESIGN_RULES.md`, `tests/pcb.test.ts` |
| 3D viewer | Three.js scene built from the PCB document: board with thickness, mask, pads, tracks, plated holes, vias, silkscreen, mounting holes, cutouts, both sides; orbit, zoom, pan; top, bottom, isometric; perspective and orthographic; follows every change of the document; GLB models through `resolveModelUrl`, otherwise clearly marked placeholder bodies | `tests/viewer3d.test.ts`, end-to-end 22 – 26 |
| Manufacturing export | Gerber X2 for copper (incl. inner layers), mask, silkscreen, paste, outline; XNC drill files, plated and non-plated separately; BOM and placement CSV; JSON and text report; ZIP; byte-identical output for the same input | `MANUFACTURING_EXPORT_GUIDE.md`, `tests/export.test.ts` |
| Schematic → PCB update | Change list by component and net identity; additions applied directly; removals and replacements only after explicit acceptance; decisions for parts without a package; breadboards and jumper wires never become footprints | `tests/routing-zones-sync.test.ts`, end-to-end 20 |
| Public API | `createPcbSchematicModule` (controlled and standalone mode), mount functions and React components for the five workspaces, events, capability detection, registration of symbols, definitions and footprints, disposal | `API_REFERENCE.md`, `INTEGRATION_GUIDE.md`, `tests/module.test.ts` |
| Localisation | 534 message keys, complete in Turkish (default) and English; further languages through `registerLocale` | `tests/ui.test.tsx` |
| Performance work | Workers with cancellation, spatial index, caches, pan cache, lazy Three.js | `PERFORMANCE_REPORT.md` |
| Standalone application | Turkish preview with the five workspaces, example projects, open / save, autosave, language switch; Electron shell with a sandboxed renderer | `src/preview`, end-to-end tests |

## 3. Incomplete or missing

| Item | State |
| --- | --- |
| Integration with PC 1 – PC 4 | **Not done and not verifiable here.** The other packages were not available. Section 12 lists the open assumptions |
| Automatic schematic from a 3D circuit | Not implemented. Connectivity from the 3D workspace is merged into nets and is complete without drawings, but symbols are not placed or wired automatically |
| Manufacturer validation | No exported file was checked by a manufacturer or a CAM program |
| Symbol and footprint verification | 27 of 111 symbols and 11 of 46 footprints are not verified (section 4) |
| Footprint editor | No graphical editor and no user interface for custom footprints. Five parametric templates exist in the API only |
| Automatic router | No rip-up and retry, no push-and-shove; cannot be expected to finish dense boards; one track width per run |
| Copper zones | Fills are not refreshed automatically after routing (DRC reports a stale fill, export refills a working copy); solid fill only; no keep-out areas; thermal relief has unit tests only |
| Four-layer boards | Geometry, checks and export work and are tested on one example; inner layers are ordinary signal layers (no plane or split-plane handling); no blind or buried vias. Treat as experimental |
| Silkscreen | Not clipped at pads or the board edge, and DRC has no silkscreen rule |
| Not supported at all | Arc tracks, differential pairs, length tuning, net classes (one rule set per board), teardrops, hierarchical sheets, buses, back-annotation from PCB to schematic, more than four copper layers, panelisation, IPC-2581 / ODB++ / IPC-D-356 netlist export, PDF or SVG plotting, import of other EDA formats |
| ERC | No electrical values: no voltage, current, power or timing checks |
| Editing of the pad-to-pin map | API only (`padMap`); no user interface |
| Accessibility | Keyboard shortcuts and tooltips exist; no screen-reader work and no audit |

## 4. Libraries in numbers

| | Available | Validated | Not validated |
| --- | --- | --- | --- |
| Schematic symbols | **111** | **34** compared pin by pin with a manufacturer datasheet (plus 50 generic symbols such as resistor, diode, source or gate, which have no manufacturer-specific pin mapping to verify) | **27** |
| PCB footprints | **46** | **35** compared with package standards or manufacturer drawings | **11** |

"Validated" means compared with the cited document on 2026-12-02 (`ASSET_PROVENANCE.json`). It does not cover
other manufacturers' variants of a package and says nothing about a production process.

- Symbols not verified: `2n3904`, `2n7000`, `2n7002`, `ams1117_3v3`, `arduino_uno`, `barrel_jack`, `bc557`, `bc847`, `bs170`, `dht11`, `ds1307`, `ds18b20`, `hc_sr04`, `irf540n`, `irf9540n`, `irlz44n`, `lcd1602`, `led_rgb`, `mcp3008`, `mpu6050_gy521`, `oled_ssd1306_i2c`, `pir_hc_sr501`, `relay_spdt`, `servo`, `seven_segment_cc`, `stepper_28byj48`, `stm32_bluepill`.
- Footprints not verified: `arduino_nano_socket`, `arduino_uno_shield`, `bluepill_socket`, `buzzer_12mm_p7.6`, `esp32_devkitc_socket`, `led_0805`, `led_3mm`, `led_5mm`, `radial_p5.08`, `seven_segment_0.56`, `soic16`.
  Among the packages the specification names, **SOIC-16 and the LED footprints are present but not verified**.
- 29 symbols have no footprint assigned by default (sources, ideal elements, modules without a known package);
  the PCB update asks the user for a decision instead of inventing one.
- No footprint references a GLB model yet (`withGlbModelReference: 0`); the models belong to PC 3.
- Whether the 111 symbols match the 100 component types of PC 3 is unknown: that list was not available.

## 5. Copper layers, routing, export formats

| | Supported |
| --- | --- |
| Copper layer configurations | 1 layer (top or bottom), 2 layers, 4 layers (experimental). Other stackups are rejected by DRC (`DRC_UNSUPPORTED_STACKUP`) |
| Vias | Through vias only |
| Manual routing | 45°, 90°, free angle; width per segment; layer change with via; live clearance check |
| Automatic routing | Single net or all nets; 1 to 4 layers; partial results; cancel within milliseconds; experimental |
| Export formats | Gerber X2 (RS-274X with attributes), XNC / Excellon drill (PTH and NPTH), BOM CSV, pick-and-place CSV, JSON and text report, ZIP, netlist JSON, experimental SPICE-like text |

## 6. Manufacturing validation results

| Check | Result |
| --- | --- |
| Built-in structural verifier on every exported file | passed for all files of all 11 examples |
| `gerber-parser` 4.2.7 (independent) | every Gerber and drill file of the 11 examples parsed without warnings |
| `pcb-stackup` 4.2.8 (independent) | layer type and side recognised for every file; rendered board size equals the outline for all 11 examples |
| Shapely (independent geometry) | clearance, routing completeness, edge distance and hole spacing confirmed on all 11 boards; identical clearance values on 11 damaged boards |
| Review by a manufacturer, CAM software or desktop Gerber viewer | **not done** |
| Export status of the examples | 3 `not_reviewed` (voltage divider, RC low-pass, operational amplifier), 8 `blocked` because they use the unverified `led_5mm` or `arduino_nano_socket` footprint |

The exporter never produces the status "ready". `reviewed_by_user` is only set when the caller states that the
user reviewed the report, and it still carries the disclaimer.

## 7. Test results

| Suite | Result |
| --- | --- |
| `npm run typecheck` | no errors |
| `npm test` | 285 / 285 passed, 14 files |
| `npm run test:e2e` | 31 / 31 passed, 0 console errors |
| `npm run test:consumer` | 16 / 16 passed |
| `npm run examples` + `tests/examples.test.ts` | 11 / 11 examples reproduced byte for byte |
| `python tests/independent/verify_examples.py` | 11 / 11 boards clean, 11 / 11 damaged boards in agreement |
| `npm run build` | passed |

Details, the list of problems that testing found, and everything that was not tested: `TEST_REPORT.md`.

## 8. Performance measurements

Intel Core i5-11400, 7.8 GB RAM, integrated Intel UHD Graphics 730, 75 Hz display, machine in normal use during
the runs. Medians; full tables, ranges and a second run in `PERFORMANCE_REPORT.md`.

| | 25 | 100 | 250 | 500 components |
| --- | --- | --- | --- | --- |
| ERC (ms) | 1.1 | 9.3 | 35.2 | 49.4 |
| One schematic edit including net derivation (ms) | 1.8 | 6.7 | 16.1 | 17.1 |
| Automatic routing (ms); connections routed | 42; 38/38 | 231; 158/158 | 1684; 398/398 | 1845; 798/798 |
| Zone fill (ms) | 66 | 196 | 250 | 343 |
| DRC (ms) | 11.4 | 34.7 | 67.5 | 197.1 |
| Manufacturing export (ms) | 35 | 121 | 157 | 336 |
| JS heap of the engines (MB) | 18.3 | 23.2 | 31 | 42.1 |
| Schematic full redraw, script time (ms) | 0.5 | 1.6 | 3.6 | 9.7 |
| PCB full redraw, script time (ms) | 0.5 | 2.3 | 10.6 | 36.5 |
| Pan / zoom / 3D orbit, median frame interval (ms) | 13.3 | 13.3 | 13.3 | 13.3 |
| 3D scene build (ms); triangles | 29; 7 807 | 81; 39 134 | 214; 97 345 | 684; 196 888 |
| Renderer JS heap in the application (MB) | 11 | 24 | 49 | 73 |

Weak points measured: a full PCB redraw takes 30 – 37 ms at 500 components (more than one frame), the 3D
scene is rebuilt completely after every change (0.45 – 0.68 s at 500 components), and the router's 1.8 s at
500 components is for a regular, loosely packed board. Run-to-run variation on this machine was about ±30 %.

## 9. Known limitations that affect correctness

1. **Unverified library entries** can have wrong pin numbers or pad geometry. The export blocks boards with
   unverified footprints; unverified *symbols* are marked in the library panel and in the catalog but do not block.
2. **The ERC only knows pin types.** It cannot find a wrong resistor value, a missing decoupling capacitor or an
   overloaded output.
3. **The DRC checks the rules it has.** It has no rules for silkscreen, solder mask slivers, paste, courtyards
   against the board edge, acid traps, minimum copper area or anything specific to a manufacturer.
4. **Zone fills are snapshots.** After routing or moving parts they are stale until refilled; DRC reports this as
   an error and the export always refills a working copy, so exported copper matches what was checked.
5. **The automatic router is neither complete nor optimal** and should be reviewed like a draft.
6. **Courtyards and 3D bodies are approximations** taken from typical package dimensions; mechanical fit of real
   parts is not checked.
7. **Rounding:** all geometry is in integer nanometres, and clearances are measured on the exact shapes (round
   shapes are not approximated). Zone fills approximate curves by polygons that circumscribe the exact shape
   with at most 5 µm deviation, so a fill can only keep more distance than required. Gerber files use 6 decimal
   places in millimetres, drill and placement files 4 (0.1 µm).
8. **Only this machine.** Nothing was run on Windows 11, on other hardware or at other display scales.

## 10. Dependencies and licences

`clipper-lib` 6.4.2 (bundled); `fflate` 0.8.3 (bundled); `react` 19.3.1 (peer); `react-dom` 19.3.1 (peer); `three` 0.187.0 (peer); `@testing-library/dom` 10.4.2 (development); `@testing-library/react` 16.3.3 (development); `@types/clipper-lib` 6.4.0 (development); `@types/node` 24.19.4 (development); `@types/react` 19.3.3 (development); `@types/react-dom` 19.3.0 (development); `@types/three` 0.187.0 (development); `@vitejs/plugin-react` 6.3.1 (development); `ajv` 8.20.0 (development); `electron` 45.6.0 (development); `gerber-parser` 4.2.7 (development); `gerber-plotter` 4.2.8 (development); `happy-dom` 21.0.4 (development); `pcb-stackup` 4.2.8 (development); `tsx` 4.23.15 (development); `typescript` 7.0.2 (development); `vite` 8.4.1 (development); `vitest` 5.1.2 (development).

Exact versions of all 201 installed packages are pinned in `package-lock.json` (`npm ci`).

- Bundled into the library: `clipper-lib` (Boost Software License 1.0, contains JSBN by Tom Wu) and `fflate` (MIT).
  Their notices must accompany every distribution: `LICENSE_NOTICES.md`.
- `react`, `react-dom` and `three` (MIT) are peer dependencies supplied by the application; an application bundle
  must carry their notices too. An Electron application must ship Electron's and Chromium's licence files.
- No GPL, LGPL or AGPL package is installed. Nothing restricts commercial use.
- **This package has no licence** (`"license": "UNLICENSED"`, private). The licence of NOTREDA Labs has to be
  chosen by the project owner.
- No telemetry, no network access, no credentials, no personal data. Imported documents are validated and
  bounded; export paths are validated; nothing imported is executed.

## 11. Build and run

Requirements: Windows 10 or 11 x64 and Node.js 22.12 or newer (developed with 24.23.0, npm 11.21.3).

```powershell
npm ci                 # exact versions from package-lock.json
npm run dev            # standalone application at http://127.0.0.1:5173
npm test               # 285 tests
npm run build          # type check, library (dist/), type declarations, preview (dist-preview/)
npm run electron       # preview in Electron (after the build)
npm run test:e2e       # 31 end-to-end scenarios in Electron
npm run test:consumer  # host application built from the public entry points
npm run examples       # regenerate /examples
npm run catalogs       # regenerate /assets, the catalogs and ASSET_PROVENANCE.json
npm run bench          # engine benchmark
npm run bench:render   # rendering benchmark in Electron
npm run clean          # remove generated output (add "-- --all" to remove node_modules too)
```

Documentation: `README.md` (overview), `API_REFERENCE.md` (public API), `INTEGRATION_GUIDE.md` (for PC 1),
`ARCHITECTURE.md`, `docs/COORDINATE_SYSTEMS.md`, `SHARED_CONTRACT.md`, `SCHEMATIC_FORMAT.md`, `PCB_FORMAT.md`,
`ROUTING_ALGORITHMS.md`, `ELECTRICAL_RULES.md`, `DESIGN_RULES.md`, `MANUFACTURING_EXPORT_GUIDE.md`,
`PERFORMANCE_REPORT.md`, `TEST_REPORT.md`, `LICENSE_NOTICES.md`, `ASSET_PROVENANCE.json`, `SYMBOL_CATALOG.json`,
`FOOTPRINT_CATALOG.json`.

## 12. Integration requirements and open contract assumptions

What PC 1 has to provide: the project snapshot and a reducer for the edit commands (or use the reference reducer
`applyCommand`), an undo history, a worker factory, a way to save files, the URL of GLB models, and the
component definitions of PC 3 or a mapping to the built-in ids (`INTEGRATION_GUIDE.md`, check list in section 12).

None of the following was confirmed by another module. Each is isolated in one place named in
`SHARED_CONTRACT.md`:

| # | Assumption |
| --- | --- |
| A1 | Top-level fields of the project: `schemaVersion`, `id`, `name`, `components`, `nets`, `wires`, `schematic`, `pcb`, `settings` |
| A2 | `schemaVersion` is exactly `"1.0.0"`; other versions are rejected |
| A3 | Component definition ids of PC 3 equal the built-in ids or can be mapped with aliases |
| A4 | Pin ids are those of `SYMBOL_CATALOG.json`; pin numbers and names are mapped on load |
| A5 | A net lists every connected pin; `kind` and `nameSource` are extensions of this module |
| A6 | Jumper wires are `Wire { from, to }`; breadboard rows are `ComponentDefinition.internalConnections` |
| A7 | `ComponentDefinition.role` separates parts, prototyping items and virtual items |
| A8 | `footprintId`, `padMap` and `pcbPolicy` may be stored on the component instance |
| A9 | `Transform3D`: right-handed, +Y up, millimetres, degrees, XYZ order (never read by this module) |
| A10 | GLB assets: metres, +Y up, +X = footprint +X, +Z = footprint +Y, origin at the footprint origin on the board surface |
| A11 | The host applies edit commands, owns the history and loads the new snapshot |
| A12 | Shape of `SimulationRequest` and `SimulationResult` |
| A13 | The shared selection is `{ componentIds, netIds, items }` |
| A14 | `Project.revision` is optional and maintained by the host |

## 13. Readiness for transfer to PC 1

| Question | Answer |
| --- | --- |
| Can the folder be copied and built elsewhere? | Yes: relative paths only, lockfile included, no global tools. `npm run clean -- --all` removes everything that is generated. Verified on this machine only |
| Is it usable without the other modules? | Yes, as the standalone application and through the API |
| Is it integrated? | **No.** The API, the adapters and two tested host examples are ready; the first real test against `@notreda/core` is still to be done and will most likely require changes in `src/integration/adapters.ts` and in the id mapping |
| Is it ready for manufacturing real boards? | **No.** Use verified footprints only, review every export in an independent Gerber viewer and with the manufacturer's rules, and treat the automatic router, zones and four-layer boards as experimental |
| Decisions needed from the project owner | The licence; who owns the schematic and PCB documents (recommended: the core store); the final contract (A1 – A14) |
