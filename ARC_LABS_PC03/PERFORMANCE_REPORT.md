# Performance report

Generated 2026-12-02 13:33 UTC. All values are measurements from this machine and this checkout
(`GENERATION_PROGRESS.json`, `benchmarks/generation_log.jsonl`, `benchmarks/asset_loading.json`,
`benchmarks/hardware.json`).

## Hardware (queried at report time)

| Item | Value |
| --- | --- |
| CPU | 12th Gen Intel(R) Core(TM) i5-12400 |
| Cores / threads | 6 / 12 |
| RAM | 7506 MB |
| Graphics | Intel(R) UHD Graphics 730 |
| OS | Microsoft Windows 10 Pro |
| Dedicated GPU / CUDA / OptiX | none / not used |

## Library totals

| Measure | Value |
| --- | --- |
| Component types | 100 |
| Triangles, all components | 127,223 |
| Triangles per component (min / median / max) | 36 / 395 / 22778 |
| Textures | 0 |
| Distinct materials in the palette | 83 |
| GLB models | 3.94 MB |
| Thumbnails | 6.83 MB |
| Metadata JSON | 1.50 MB |
| Connector, breadboard and material tables | 0.30 MB |
| **Runtime library size** (catalog + assets above) | **12.70 MB** |
| Editable `.blend` sources (development only) | 11.05 MB |
| Electrical pins / physical connection points | 1087 / 2484 |

## Generation run (full library, forced)

| Measure | Value |
| --- | --- |
| Blender | Blender 5.3.0 |
| Started / finished | 2026-12-02T13:10:01Z / 2026-12-02T13:19:36Z |
| Components requested (incl. 2 connector parts) | 102 |
| Free RAM at start | 1677 MB of 7506 MB |
| Worker batches | 14 (sizes 8, 8, 8, 8, 5, 5, 8, 8, 8, 8, 8, 8, 8, 4) |
| Wall time, generation + export + .blend + thumbnails | 496.88 s |
| Wall time, validation + catalog | 71.38 s |
| **Peak Blender worker working set** | **432.5 MB** (target limit 3072 MB) |
| Worker memory limit applied | 1023, 1200, 600, 636, 717, 725, 845, 850, 878, 893, 899, 913 MB |
| Thumbnails | Cycles on CPU, 320 px, 32 samples, OpenImageDenoise |

Per component (from the worker's own timers, 100 records):

| Stage | Mean | Median | Max | Sum |
| --- | --- | --- | --- | --- |
| Geometry generation | 0.213 s | 0.160 s | 1.936 s | 21.3 s |
| GLB export | 0.421 s | 0.049 s | 11.488 s | 42.1 s |
| Thumbnail render (CPU) | 2.753 s | 2.524 s | 9.092 s | 275.3 s |
| Whole component | 3.484 s | 2.839 s | 22.271 s | 348.4 s |

Slowest components: jumper-wire-mf (22.27 s), breadboard-mini-170 (11.61 s), breadboard-half-400 (9.04 s), mosfet-n-irlz44n (7.77 s), ic-74hc08-dip14 (7.23 s), jumper-wire-ff (7.10 s), ic-lm324-dip14 (6.26 s), ic-lm358-dip8 (5.96 s).

Worker working set reported after each component: min 343 MB, max 432 MB.

### Recorded full runs

Every forced run of the whole library that `GENERATION_PROGRESS.json` still records. The computer was in
ordinary interactive use during the runs (browsers, other applications), so wall times vary with that
load; the table above describes the last run.

| Started (UTC) | Free RAM at start | Generation | Validation + catalog | Peak worker memory |
| --- | --- | --- | --- | --- |
| 2026-12-02T12:16:06Z | 1314 MB | 288.63 s | 2.94 s | 453.2 MB |
| 2026-12-02T13:10:01Z | 1677 MB | 496.88 s | 71.38 s | 432.5 MB |

## Geometry by category

| Category | Types | Min tris | Median tris | Max tris | GLB total | Max materials |
| --- | --- | --- | --- | --- | --- | --- |
| passive | 15 | 36 | 261 | 628 | 208 kB | 8 |
| semiconductor | 15 | 180 | 276 | 340 | 196 kB | 5 |
| integrated-circuit | 15 | 481 | 819 | 939 | 587 kB | 4 |
| development-board | 10 | 1651 | 3112 | 8248 | 1913 kB | 21 |
| sensor | 15 | 145 | 254 | 1259 | 324 kB | 12 |
| output | 10 | 182 | 412 | 1321 | 241 kB | 10 |
| switch-relay | 8 | 84 | 278 | 554 | 120 kB | 5 |
| power | 5 | 446 | 603 | 1314 | 139 kB | 11 |
| prototyping | 7 | 308 | 1600 | 22778 | 302 kB | 4 |

Ten heaviest models:

| Component | Triangles | Draw calls (primitives) | GLB |
| --- | --- | --- | --- |
| breadboard-full-830 | 22,778 | 5 | 81 kB |
| breadboard-mini-170 | 14,328 | 4 | 28 kB |
| breadboard-half-400 | 11,150 | 5 | 49 kB |
| board-arduino-mega-2560 | 8,248 | 27 | 392 kB |
| board-arduino-uno-r3 | 5,593 | 27 | 264 kB |
| board-arduino-leonardo | 4,888 | 26 | 234 kB |
| board-stm32-nucleo-f401re | 4,351 | 21 | 259 kB |
| board-arduino-micro | 3,220 | 25 | 170 kB |
| board-esp8266-nodemcu | 3,004 | 17 | 138 kB |
| board-arduino-nano | 2,854 | 24 | 142 kB |

The breadboards use GPU instancing: the full-size board is 22,778
triangles on screen but only one 26-triangle tile plus the body in the file.

## Asset loading time

| Measure | Value |
| --- | --- |
| Environment | Node.js v24.23.0, three.js GLTFLoader.parseAsync (CPU parse, no GPU upload) |
| Components parsed | 100 |
| Total parse time | 218.52 ms |
| Mean / median parse time | 2.19 ms / 1.34 ms |
| Slowest | resistor-axial - 33.1 ms |

This is CPU-side parsing in Node.js (the automated test loads every GLB). GPU upload and frame times in
the Electron application were not measured here - see "deferred" in `COMPLETION_REPORT.md`.

## Not measured

* Frame rate and GPU memory inside the final application (needs the engine from PC 2).
* Loading time from a packaged Electron build (needs PC 1 integration).
