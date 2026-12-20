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

## Generating inside a running Blender (0.11.0)

The three bench instruments (`instrument-multimeter`, `instrument-oscilloscope`,
`instrument-function-generator`; template `blender/templates/instruments.py`, catalogue
`blender/scripts/nlgen/catalog/cat_j_instruments.py`) were generated in an interactive Blender 5.3.1
session instead of a background process, because the session was driven through an integration that
does not start Blender itself. The same worker code runs there:

```python
# in Blender's Python console (or through a scripting bridge), from packages/components
import sys; sys.path.insert(0, "blender/scripts")
import session_worker
session_worker.run(["instrument-multimeter"])          # writes build/session_results.jsonl
```

and the bookkeeping of the orchestrator (manifest, metadata, validation, catalogue) is done afterwards
from the recorded results:

```bash
python scripts/generate_library.py --only instrument-multimeter --from-results build/session_results.jsonl
```

`session_worker` calls the generator of `worker.py` unchanged, so geometry, materials, GLB export and
the thumbnail are the same. What differs: it **empties the scene of the session** by removing its
datablocks (the background worker loads the factory file instead, which must never be done to a file
somebody has open), writes the source `.blend` as a copy so that the session keeps its own name, and
leaves user preferences alone. **Run it only in a new, untitled Blender session**: whatever the open
scene contains is removed, and the last generated component stays in it afterwards.

Things to know:

* **Validation needs numpy.** `validate_assets.py --update` rewrites the validation block of every
  metadata file; without numpy it now refuses to run instead of marking everything as failed. Use a
  Python that has numpy (Blender's own Python does) for the bookkeeping step.
* **Templates are fingerprinted.** Changing a template module that other components use makes a plain
  `generate_library.py` run regenerate all of them (a full run of the 103 components). Add new parts in
  a module of their own, as `instruments.py` does, or use `--only`.
* **Screens.** A model whose screen the application draws on keeps the screen as a node of its own
  (`PART__screen`) with UV coordinates 0..1 across the visible window (+U right, +V up) and declares it
  in `extensions.display` (`node`, `type`, `activeAreaMm`). The 3D engine puts the picture of the
  application on that node; the material of the model is what an unpowered screen looks like.
* **Operable parts.** A knob, a button cap or a switch slider is a node of its own with `asm.movable(...)`
  and names the parameter it stands for. The component library turns that into a control of the 3D
  view only when the parameter exists, is editable and the part is not moved by the circuit (see
  `partControls` in `src/integration/contract.ts`).
* **A parameter added without regenerating the model (0.11.0).** The reset buttons of
  `board-arduino-uno-r3` and `board-arduino-nano` were movable parts that named the parameter
  `resetPressed`, but the catalogue did not declare it, so they could not be operated. The parameter
  was added to the two specs (`_avr_params(reset_button=True)` in `cat_d_boards.py`). An electrical
  parameter does not shape the geometry: the GLB files, thumbnails and `.blend` sources were **not**
  regenerated, and `electrical.parameters` of the two metadata files was written from the specs (the
  metadata takes that list from the spec as it is, see `nlgen/metadata.py`). `specHash` of these two
  records in `GENERATION_PROGRESS.json` is therefore the hash of the earlier spec, like that of every
  component generated before `instruments.py` joined the fingerprinted templates: a plain
  `generate_library.py` run regenerates them, with the same result. The buttons of the other eight
  boards keep naming a parameter that is not declared; they have no processor emulation behind them.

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
