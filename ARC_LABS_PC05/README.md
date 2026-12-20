# @notreda/pcb-schematic — NOTREDA Labs PC 5/5

Schematic capture, PCB layout, design checking, 3D PCB visualisation and manufacturing export for
NOTREDA Labs. This folder is the complete, independently buildable and testable deliverable of PC 5.

| | |
| --- | --- |
| Package | `@notreda/pcb-schematic` 0.1.0 (private, `"license": "UNLICENSED"` — no licence has been chosen for NOTREDA Labs) |
| Shared contract | `schemaVersion` **1.0.0**, local assumption — see `SHARED_CONTRACT.md` |
| Stack | TypeScript 7 (strict), React 19, Three.js 0.187, Vite 8, Electron 45 (preview shell and end-to-end tests only) |
| User interface | Turkish by default, English complete, more languages through `registerLocale` |
| Status | Works stand-alone. **Not** integrated with, and not verified against, the other four modules. |

Start with `COMPLETION_REPORT.md` for an honest summary of what works, what does not and what was measured.

## Quick start

Requirements: Windows 10/11 x64, Node.js 22.12 or newer (developed and tested with Node.js 24.23.0 and npm 11.21.3).
No global tools, no system changes, no internet access after `npm ci`.

```powershell
npm ci                 # install the exact versions of package-lock.json
npm run dev            # standalone development application (Vite) on http://127.0.0.1:5173
npm test               # 285 unit / integration tests (vitest)
npm run build          # type check + library build + type declarations + preview build
npm run electron       # the preview inside Electron (needs "npm run build:preview" first)
npm run test:e2e       # 31 end-to-end scenarios in Electron with real mouse and keyboard input
npm run test:consumer  # a host application built from the public entry points only (needs the build)
```

Other scripts:

| Script | Purpose |
| --- | --- |
| `npm run typecheck` | `tsc --noEmit` over sources, tests, scripts and benchmarks |
| `npm run examples` | Rebuilds `/examples` from `scripts/examples/definitions.ts` and re-validates every example |
| `npm run catalogs` | Exports the libraries to `/assets`, writes `SYMBOL_CATALOG.json`, `FOOTPRINT_CATALOG.json` and the test GLB |
| `npm run bench` | Engine benchmarks (25 / 100 / 250 / 500 components) → `benchmarks/results/engine-benchmarks.json` |
| `npm run bench:render` | Rendering benchmarks in Electron → `benchmarks/results/render-benchmarks.json` (run `npm run bench` first) |
| `npm run screenshots` | Captures `docs/screenshots/*.png` from the running application |
| `npm run verify` | typecheck + tests + build |
| `npm run clean` | Removes build output and temporary files (`-- --all` also removes `node_modules`) |
| `python tests/independent/verify_examples.py` | Optional: independent Shapely check of the example boards (needs Python 3.9+, numpy, Shapely 2) |

## What is in the box

| Area | Where | Notes |
| --- | --- | --- |
| Shared types, edit commands, validation | `src/shared` | The local mirror of the shared contract; `applyCommand` is the reference reducer |
| Schematic editor | `src/schematic`, `src/ui` | Canvas 2D editor: place, wire, junctions, labels, power symbols, text, copy/paste, multi-sheet |
| Symbol library | `src/symbols`, `assets/symbols` | 111 symbols: 50 generic, 34 checked against datasheets, 27 not verified |
| Connectivity and netlist | `src/connectivity`, `src/netlist` | Explicit references only; crossings never connect |
| Electrical rule check | `src/erc` | 23 rules, Turkish and English messages |
| PCB editor | `src/pcb`, `src/routing` | Outline, placement, manual 45° / 90° / free routing with live clearance check, vias, zones, holes, silkscreen |
| Footprint library | `src/footprints`, `assets/footprints` | 46 footprints: 35 checked against package documents, 11 not verified |
| Automatic router | `src/autorouting` | Grid A*, exact re-validation of every route, explicit partial results (experimental) |
| Copper zones | `src/copper-zones` | Ground / power planes with clearances, thermal reliefs, island removal (experimental) |
| Design rule check | `src/drc` | 20 rules on exact integer-nanometre geometry |
| 3D viewer | `src/viewer3d` | Three.js scene built from the PCB document, GLB model slots, procedural placeholders |
| Manufacturing export | `src/export` | Gerber X2, XNC / Excellon drill, BOM, pick-and-place, report, ZIP |
| Integration API | `src/integration`, `src/index.ts`, `src/react.ts` | `createPcbSchematicModule`, mount functions, React components |
| Workers | `src/workers` | DRC, autorouter, zone fill and export off the UI thread with cancellation |
| Preview application | `src/preview` | Turkish standalone app and Electron shell — **not** part of the module |
| Examples | `examples` | 11 reproducible projects with netlists, check results and manufacturing files |
| Contracts | `contracts` | JSON Schemas (draft 2020-12) for project, schematic, PCB, symbol, footprint, routing, export settings |
| Tests | `tests` | 285 automated tests, end-to-end results, consumer smoke test, independent verification script |
| Integration examples | `docs/integration` | A headless host and a React host for PC 1, both executed by the tests |

## Documentation

| Document | Content |
| --- | --- |
| `COMPLETION_REPORT.md` | Implemented / incomplete features, counts, measurements, limitations, readiness |
| `ARCHITECTURE.md` | Layers, data flow, rendering and worker architecture, security |
| `docs/COORDINATE_SYSTEMS.md` | Every coordinate system, origin, axis direction, transformation and unit conversion |
| `SHARED_CONTRACT.md` | The assumed shared data contract and every open assumption |
| `API_REFERENCE.md` | Public entry points, module API, events, errors, components |
| `INTEGRATION_GUIDE.md`, `docs/integration/` | How PC 1 integrates the module, with tested example hosts |
| `SCHEMATIC_FORMAT.md`, `PCB_FORMAT.md` | Document formats |
| `ROUTING_ALGORITHMS.md` | Manual routing, automatic routing, zone filling |
| `ELECTRICAL_RULES.md`, `DESIGN_RULES.md` | Every ERC / DRC rule |
| `MANUFACTURING_EXPORT_GUIDE.md` | Export formats, validation, limits |
| `PERFORMANCE_REPORT.md`, `TEST_REPORT.md` | Measured numbers and test results |
| `ASSET_PROVENANCE.json`, `LICENSE_NOTICES.md` | Sources of library data, third-party licences |
| `SYMBOL_CATALOG.json`, `FOOTPRINT_CATALOG.json` | Machine-readable library catalogs |

## Screenshots

Captured from the running application by `npm run screenshots` (Electron 45, this development machine).

| | |
| --- | --- |
| ![Schematic editor](docs/screenshots/01-schematic-ne555.png) | ![PCB editor](docs/screenshots/04-pcb-two-layer-regulator.png) |
| ![3D viewer](docs/screenshots/06-viewer3d-regulator.png) | ![Manufacturing export](docs/screenshots/11-manufacturing-export.png) |

## Important limits (read before relying on anything)

- A clean ERC / DRC result and a successful export are **not** a guarantee that a circuit works, is safe or can be
  manufactured. No exported file was sent to or checked by a PCB manufacturer.
- 27 symbols and 11 footprints are **not verified**; a board that uses an unverified footprint is reported as `blocked`.
- The automatic router, copper zones and four-layer boards are **experimental**.
- Compatibility with `@notreda/core`, `@notreda/engine3d`, `@notreda/components` and `@notreda/simulation` is
  **not verified**: those packages were not available. Every assumption is listed in `SHARED_CONTRACT.md`.

## Transfer to PC 1

Copy the whole folder. `node_modules`, `dist`, `dist-preview` and `benchmarks/.cache` are generated and need not be
transferred (`npm run clean -- --all` removes them); `npm ci && npm run build` recreates everything.
All paths inside the package are relative.
