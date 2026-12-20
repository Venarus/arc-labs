# NOTREDA Labs — PC 3/5 · `@notreda/components`

Professional 3D electronic component library for the NOTREDA Labs desktop application: 100 component
types as original, procedurally generated Blender models with optimised GLB exports, thumbnails,
electrical pin and physical connection-point metadata, a TypeScript catalog API and a standalone viewer.

> **Türkçe özet.** Bu klasör NOTREDA Labs'in 3B elektronik bileşen kütüphanesidir (PC 3/5). 100 bileşen
> tipinin tamamı Blender'da arka planda, yalnızca işlemci kullanılarak üretilmiş; her biri için düzenlenebilir
> `.blend` kaynağı, GLB modeli, küçük resim ve Türkçe/İngilizce metadata vardır. Kütüphane `npm ci`,
> `npm run build`, `npm test` ile tek başına derlenip sınanır; görüntüleyici `npm run viewer:dev` ile açılır.
> Gerçek ölçüm ve sınama sonuçları için `COMPLETION_REPORT.md`, `TEST_REPORT.md` ve
> `PERFORMANCE_REPORT.md` dosyalarına bakın.

## Expansion packages

Further components live next to the core library as expansion packages (`expansions/<name>/`), each
with its own catalog, definitions, models, pictures, bindings and land patterns. Installed at present:
`expansions/notreda-component-0.1.0` with 1690 components, which brings the library to 1790. A package
is imported with `python scripts/import_expansion.py --package <folder or .zip>`; the rules of the
import, the layout and what stays marked as not verified are in `EXPANSION_PACKAGES.md`.

Everything below describes the core library of 100 components unless it says otherwise.

## What is in this folder

| Path | Content |
| --- | --- |
| `assets/models/*.glb` | 100 GLB models (glTF 2.0, metres, +Y up, no textures) |
| `assets/thumbnails/*.png` | 320 px CPU-rendered thumbnails with transparent background |
| `assets/metadata/*.json` | One `ComponentDefinition` per component (schema 1.0.0) |
| `assets/connectors/` | Connector type table, stand-alone jumper connector ends |
| `assets/breadboards/` | Tie-point and electrical-group tables of the three breadboards |
| `assets/materials/` | Shared PBR material palette (`material_library.json`) |
| `assets/textures/` | Intentionally empty: the library uses no textures (see `ASSET_FORMAT.md`) |
| `expansions/<name>/` | Expansion packages: `PACKAGE.json`, `catalog.json`, `metadata/`, `models/`, `thumbnails/`, `bindings.json`, `footprints.json` |
| `blender/source/*.blend` | Editable Blender source of every component of the core library |
| `blender/scripts/`, `blender/templates/` | Generator (`nlgen`), worker and reusable package templates |
| `scripts/` | Orchestrator, validators, catalog builder, fixture and report generators; `import_expansion.py` with `expansion_tables.py` |
| `src/` | TypeScript library (`catalog`, `components`, `validation`, `integration`, `shared`, `locales`) and `viewer` |
| `contracts/` | JSON Schemas for definitions, the catalog and connection points |
| `tests/`, `benchmarks/`, `docs/` | Automated tests, measurements, images |
| `COMPONENT_CATALOG.json` | Light catalog index used by the API |
| `GENERATION_PROGRESS.json` | Generation manifest (pending / exported / validated / failed) |

## Quick start

Requirements: Node.js 22.12 or newer with npm (developed with Node 24.23.0 / npm 11.21.3). Blender 5.x is
only needed to regenerate assets, never at runtime.

```bash
npm ci                 # exact versions from package-lock.json
npm run typecheck      # strict TypeScript
npm run build          # library -> dist/
npm test               # automated tests (catalog, schemas, GLB loading, breadboard fixtures...)
npm run test:report    # same tests + tests/reports/vitest_results.json (input of build_reports.py)
npm run viewer:dev     # standalone viewer on http://127.0.0.1:5173
npm run viewer:build   # static viewer -> dist-viewer/ (serve with: npm run viewer:preview)
```

Asset pipeline (any Python 3.10+; Blender's bundled interpreter works):

```bash
python scripts/generate_library.py                 # generate what is missing or out of date
python scripts/generate_library.py --only led-5mm --force
python scripts/validate_assets.py                  # validate every asset against its metadata
python scripts/build_catalog.py                    # rebuild COMPONENT_CATALOG.json
python scripts/generate_fixtures.py                # breadboard alignment fixtures
python scripts/test_interrupted_generation.py      # interruption / resume test
python scripts/check_viewer.py                     # start the built viewer, fetch the library, take screenshots
python scripts/test_portability.py --with-node     # moved-copy test: validate, regenerate, compare, npm check
python scripts/check_board_files.py --source-dir <folder>   # optional: compare the Arduino boards with the
                                                   # official board files you downloaded (not shipped here)
python scripts/build_reports.py                    # regenerate the measured reports
python scripts/import_expansion.py --package <folder or .zip>   # import a component package as an expansion
```

Blender is found through `--blender`, the `BLENDER_EXE` environment variable, `PATH` or the default
installation folder.

## Using the library

```ts
import { ComponentLibrary, createFetchLoader, resolveConnectionPoint } from '@notreda/components';

const library = new ComponentLibrary({ loader: createFetchLoader('/library/') });
await library.load();                                   // light catalog only
const [hit] = library.search('direnç');                 // Turkish-aware search
const definition = await library.getDefinition(hit.entry.id);   // lazy, cached
const modelPath = library.resolveModelPath(hit.entry.id);       // 'assets/models/resistor-axial.glb'
const pin = resolveConnectionPoint(definition, '1', undefined, instance.transform);  // world space, mm
```

Node / Electron main process: `import { createNodeFsLoader } from '@notreda/components/node'`.

## Documentation map

`ARCHITECTURE.md` · `SHARED_CONTRACT.md` · `ASSET_FORMAT.md` · `PIN_MAPPING_GUIDE.md` · `EXPANSION_PACKAGES.md` ·
`BLENDER_GENERATION_GUIDE.md` · `API_REFERENCE.md` · `INTEGRATION_GUIDE.md` · `LICENSE_NOTICES.md` ·
`ASSET_PROVENANCE.json` · `PERFORMANCE_REPORT.md` · `TEST_REPORT.md` · `COMPLETION_REPORT.md`

## Honest status in one paragraph

All 100 component types are generated, exported, loaded and geometrically validated. Pin maps are
labelled per component with how they were checked: `datasheet-read` (the manufacturer document was
opened and read while the library was built), `web-crosscheck` (web research that cited the document)
or `by-construction` (defined by this library); anything weaker would be reported as
*structure-validated* or *requires-validation*. The counts are in `COMPLETION_REPORT.md`.
Simulation models, schematic symbols and PCB footprints are **references only** — they belong to PC 4 and
PC 5 and nothing here claims compatibility with modules that were not available.

The 1690 components of the expansion package are a different case: their models load and their pin
anchors are checked, but their pin functions and technical values are `requires-validation` (the
source package marks all of them `pending_review`), they have no simulation models, and 769 of them
sit on land patterns generated from the model geometry that nobody compared with a manufacturer's
drawing. See `EXPANSION_PACKAGES.md`.
