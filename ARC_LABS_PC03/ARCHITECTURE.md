# Architecture

## Overview

```
 component specs (Python data)            package templates (Python)
 blender/scripts/nlgen/catalog/*.py  -->  blender/templates/*.py
              |                                   |
              v                                   v
        scripts/generate_library.py  ----spawns---->  blender --background  (one worker at a time)
        (orchestrator, any Python)                    blender/scripts/worker.py
              |                                         per component: reset scene -> build geometry
              |                                         -> GLB -> .blend -> CPU thumbnail -> metadata
              v
        scripts/validate_assets.py  -> updates metadata, tests/reports/asset_validation.json
        scripts/build_catalog.py    -> COMPONENT_CATALOG.json, material + connector tables
              |
              v
        src/ (TypeScript, zero runtime dependencies)      src/viewer (React + Three.js, dev only)
        ComponentLibrary, validators, adapters            loads exactly one GLB at a time
```

One specification drives everything: geometry, anchors, metadata, catalog and validators read the same
spec, so identifiers cannot drift apart.

## Generator (`blender/scripts/nlgen`)

| Module | Responsibility |
| --- | --- |
| `geometry.py` | Pure-Python mesh assembler in millimetres: boxes, prisms with holes, lathes, sweeps, perforated tiles, text outlines, transform stack, anchors. No `bpy` at import time. |
| `materials.py` | Shared texture-free PBR palette (`NL_*`), sRGB to linear conversion. |
| `scene.py` | The only place that touches Blender objects and the only millimetre to metre conversion: meshes, anchor empties, GLB export, `.blend` save, orthographic CPU thumbnail. |
| `spec.py` | Declarative helpers (`component`, `P`, `EP`, `REF`, `mount`). |
| `metadata.py` | Builds the `ComponentDefinition`; fails generation if pins and anchors disagree. |
| `connectors.py` | Connector vocabulary and mating table. |
| `sysmem.py` | Memory probes (ctypes on Windows) for adaptive batching. |
| `catalog/cat_[a-i]_*.py` | The 100 component specifications. |

Templates (`blender/templates`): `leaded` (axial, radial, TO-92, TO-220), `ic_packages` (DIP, SIP, chip),
`electromech` (potentiometers, switches, relay, motors), `modules` (sensor and display modules),
`pcb_parts` + `dev_boards` (boards and their connectors), `power`, `prototyping` (breadboards, jumpers,
headers), `common`.

## Memory and CPU strategy (8 GB RAM, integrated graphics)

* Exactly one Blender process, in background mode; thumbnails use Cycles on the CPU (32 samples, 320 px,
  OpenImageDenoise), never the GPU.
* Before every component the worker calls `read_factory_settings(use_empty=True)`, which frees all
  datablocks of the previous component.
* The orchestrator sizes each batch from the free physical memory (5 to 20 components), gives the worker
  a working-set limit of `min(3072 MB, 60 % of free RAM)` and starts a fresh process for every batch. A
  worker that exceeds the limit ends early and the remaining components move to the next batch.
* `GENERATION_PROGRESS.json` is rewritten atomically after each component; a spec/source hash decides
  what is up to date, so interrupted runs resume without redoing finished work.
* Geometry is built from Python lists, not operators: generation takes tens of milliseconds per part.

## Runtime library (`src`)

* `catalog/library.ts` — `ComponentLibrary`: catalog index in memory, full definitions loaded lazily
  through a `ResourceLoader` and held in a bounded LRU cache; GLB files are only *resolved*, never loaded.
* `catalog/search.ts` — Turkish-aware folded search index (flat array, linear scan, fine for 10^4 entries).
* `components/` — world-space connection points, connector mating, resistor colour code.
* `validation/` — runtime validators, safe-path guard, localised `ComponentLibraryError`.
* `integration/adapters.ts` — the only code that commits to shapes owned by other modules.
* `shared/` — assumed shared types and dependency-free transform math.
* `viewer/` — separate Vite application; not part of the library build (`tsconfig.build.json` excludes it).

## Design decisions worth knowing

* **Pins are nets, connection points are contacts.** A pin may own several physical contacts (all GND
  pins of a board, both ends of a header pin, the five tie points of a breadboard strip).
* **No textures.** Markings are flat meshes 0.02 mm above the surface; this keeps every GLB small and
  avoids texture memory. Dynamic surfaces (LCD, OLED) expose a UV-mapped quad for the engine.
* **Breadboard tie points are GPU instances** of one 26-triangle tile (`EXT_mesh_gpu_instancing`),
  in metadata order, so 830 holes cost one draw call and the instance id identifies the hole.
* **Movable things are separate nodes** (`PART__*`) with pivot at the node origin.
* **Outputs carry no trace of the computer that generated them.** Thumbnails have no text or time
  chunks, `.blend` sources store no local folder, test reports use project-relative paths and every
  asset path in the metadata is relative.
* **Every pin map says how it was checked** (`datasheet-read`, `web-crosscheck`, `by-construction`...),
  so the integrator can see which components still deserve a first-hand look at the datasheet.
