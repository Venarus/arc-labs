# Blender generation guide

## Requirements

* Blender 5.x (developed and executed with **Blender 5.3.0**, bundled Python 3.13). No add-ons.
* Any Python 3.10+ for the orchestrator and validators; numpy is optional (it ships with Blender's
  Python and enables the anchor-to-geometry proximity check).
* No GPU. No internet connection.

## Commands

```bash
python scripts/generate_library.py                      # everything that is missing or out of date
python scripts/generate_library.py --only led-5mm,resistor-axial --force
python scripts/generate_library.py --category sensor
python scripts/generate_library.py --no-thumbnails      # skip the CPU renders
python scripts/generate_library.py --no-instancing      # breadboards as plain merged meshes
python scripts/generate_library.py --batch-size 5 --mem-limit-mb 1500
```

Direct worker call (one Blender process, no manifest handling):

```bash
blender --background --factory-startup --python blender/scripts/worker.py -- \
        --ids led-5mm --results build/results.jsonl
```

The orchestrator and the helper scripts switch Python's bytecode cache off, so running the pipeline
leaves no `__pycache__` folders in the project (a direct worker call as above does; delete them or add
`--python-expr "import sys; sys.dont_write_bytecode = True"` before `--python`).

Other Blender scripts: `blender/scripts/verify_glb_import.py` (import round trip),
`render_fixture.py` (breadboard alignment scene), `make_contact_sheet.py`. Each is started the same way:
`blender --background --factory-startup --python blender/scripts/<script>.py`.

Full refresh after a change (the order matters; every step reads the output of the previous one):

```bash
python scripts/generate_library.py            # also validates and rebuilds the catalog
python scripts/generate_fixtures.py
blender --background --factory-startup --python blender/scripts/render_fixture.py
blender --background --factory-startup --python blender/scripts/make_contact_sheet.py
blender --background --factory-startup --python blender/scripts/verify_glb_import.py
python scripts/test_interrupted_generation.py
npm run typecheck && npm run build && npm run test:report && npm run viewer:build
python scripts/check_viewer.py
python scripts/test_portability.py --with-node
python scripts/check_board_files.py --source-dir <folder with the official Arduino board files>   # optional
python scripts/build_reports.py
```

`scripts/check_board_files.py` compares the five Arduino boards with the EAGLE board files that Arduino
publishes on the product pages (header pads and their nets, outline, mounting holes, connector openings)
and writes `tests/reports/board_file_check.json`. The board files are not part of this repository;
download them and pass their folder. Without them the step is skipped and the report keeps its last result.

Generation is deterministic: regenerating a component in another folder gives a byte-identical GLB and
thumbnail (checked by `scripts/test_portability.py`).

## What happens per component

1. `read_factory_settings(use_empty=True)` — empty scene, previous datablocks released.
2. The template builds the geometry in millimetres through `nlgen.geometry.Asm` and registers anchors.
3. `nlgen.scene.realize` creates the meshes (metres), one object per part, and the anchor empties.
4. GLB export (`export_yup=True`, extras on, no cameras/lights/animations, instancing when used).
5. Thumbnail studio (orthographic camera, sun, shadow catcher) is added and the `.blend` is saved.
   Before saving, every folder of the generating computer is removed from the file (file-browser
   directories, render output path).
6. Cycles CPU render: 320 px, 32 samples, adaptive sampling, OpenImageDenoise, transparent film. All
   render stamp metadata is switched off and the remaining text chunks are stripped, so a thumbnail
   contains pixels only (no source path, date or render time).
7. Metadata JSON is written; a result line is appended to the batch result file and flushed.

## Manifest and recovery

`GENERATION_PROGRESS.json` holds one record per component: `status` (`pending`, `exported`,
`validated`, `failed`), `specHash`, timings, statistics, memory and a failure reason. It is rewritten
atomically after every component. `summary` counts the components by their current status and
`summary.cumulative` says how many have passed each stage (generated, exported, validated);
`summary.failures` lists the failure reasons. A component is skipped when its status is `exported`/`validated`, its
hash is unchanged and its files exist. The hash covers the spec and the sources that shape an asset
(`blender/scripts/nlgen`, `blender/templates`, `blender/scripts/worker.py`), so editing a template
regenerates everything it could affect, while editing a helper script (fixture render, contact sheet,
import round trip) does not. If a worker dies, the components it had not reported
stay `pending` and are retried (at most twice) by the next batch.

## Adding a component

1. Pick or write a template function in `blender/templates/`: `def my_part(asm, **params)`. Add geometry
   with `part = asm.part()`, `part.box(...)`, `part.prism(...)`, `part.revolve(...)`, `part.tube(...)`,
   `part.text(...)`; register every contact with `asm.pin(pin_id, position, direction, connector=...)`.
   Movable pieces go into `asm.part("name", pivot=...)` plus `asm.movable(...)`.
2. Add a spec with `component(...)` to the matching `nlgen/catalog/cat_*.py` module: identifier, names,
   Turkish description, pins (`P`), parameters (`EP`), references (`REF`) and the verification labels.
3. Run `python scripts/generate_library.py --only <id>`. Generation fails with a clear reason if a pin
   has no anchor or an anchor names an unknown pin.
4. Run `npm test`.

Conventions for templates: millimetres; X right, Y back, Z up; seating plane Z = 0; faces counter-
clockwise seen from outside; markings `DECAL` (0.02 mm) above their surface; no `bpy` calls.

## Memory behaviour

Batch size and the worker memory limit follow the free physical memory (see `ARCHITECTURE.md`). Measured
values are in `PERFORMANCE_REPORT.md`.
