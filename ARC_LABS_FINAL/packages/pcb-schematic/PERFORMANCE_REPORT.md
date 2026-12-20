# Performance report

All numbers in this document were measured on the development machine on 2026-12-02 with the scripts in this
folder. Nothing was estimated. The raw results are in `benchmarks/results/`.

> The machine was in normal desktop use during every run (a browser with a game, an IDE and other programs were
> open; about 1 GB of the 7.8 GB RAM was free when the engine benchmark started). The numbers therefore
> include interference and vary from run to run; section 3 shows two runs of the rendering benchmark side by
> side. They describe this machine only.

## 1. Hardware and software

| | |
| --- | --- |
| CPU | 11th Gen Intel(R) Core(TM) i5-11400 @ 2.60GHz (6 cores, 12 threads) |
| Memory | 7.8 GB |
| Graphics | Intel UHD Graphics 730 (integrated, PCI 8086:4C8B); no dedicated graphics card |
| WebGL and canvas in the benchmark | `ANGLE (Intel, Intel(R) UHD Graphics 730 (0x00004C8B) Direct3D11 vs_5_0 ps_5_0, D3D11)`; 2D canvas, rasterisation and compositing GPU-accelerated (reported by Chromium at the end of the run) |
| Display | 75 Hz, so one frame is 13.3 ms |
| Operating system | Windows 10 Pro, build 19045, x64 |
| Engine benchmark | Node.js v24.23.0, one thread, no worker |
| Rendering benchmark | Electron 45.6.0 (Chromium 156.0.8078.114), 1440x900 content area, shown outside the visible desktop, occlusion throttling disabled |

## 2. Engines (`npm run bench`)

Test designs: a grid of five-component LED driver stages (resistors, LED, transistor, connector), alternating
surface-mount and through-hole parts, on a two-layer board (`benchmarks/generate.ts`). The schematic is built
through the same operations the editor uses, then the board is placed, routed by the automatic router, given a
ground plane, checked and exported.

Method: one discarded warm-up run; 5 samples for the fast engines and 3 for the automatic router, zone fill and
export; each sample gets a document with a fresh object identity, so the per-document caches do not help ("new
document" = the state right after an edit). Median, with the smallest and largest sample in brackets.
Measured at 2026-12-02T11:37:35.541Z; the engine sources have not changed since, except `src/pcb/sync.ts`, which the
benchmark does not execute.

| Measurement (median, with min – max of the samples) | 25 components | 100 components | 250 components | 500 components |
| --- | --- | --- | --- | --- |
| Nets / pads / schematic wires | 17 / 55 / 40 | 62 / 220 / 160 | 152 / 550 / 400 | 302 / 1100 / 800 |
| Board size (mm) | 63.50 x 40.64 | 99.06 x 71.12 | 152.40 x 116.84 | 187.96 x 162.56 |
| Project JSON (MB) | 0.24 | 1.16 | 2.81 | 5.65 |
| Schematic connectivity analysis (ms) | 0.33 (0.2 – 0.4) | 2.12 (0.93 – 2.95) | 1.98 (1.32 – 4.91) | 2.31 (2.21 – 2.98) |
| Net derivation (ms) | 1.72 (1.07 – 2.13) | 1.69 (1.68 – 3.15) | 7.12 (4.58 – 8.2) | 6.3 (5.48 – 13.14) |
| Netlist generation (ms) | 0.33 (0.16 – 0.66) | 0.77 (0.48 – 2.81) | 2.2 (1.57 – 8.33) | 2.24 (2.12 – 3.64) |
| ERC, new document (ms) | 1.08 (0.88 – 1.3) | 9.27 (6.83 – 14.57) | 35.19 (30.85 – 46.69) | 49.42 (40.25 – 71.95) |
| ERC, unchanged document (ms) | 1.06 (0.72 – 2.2) | 7.34 (3.39 – 9.6) | 29.39 (27.9 – 31.07) | 40.13 (38.18 – 58.17) |
| One schematic edit at full size, mean (ms) | 1.82 | 6.67 | 16.11 | 17.05 |
| Flatten PCB to exact geometry (ms) | 0.16 (0.14 – 0.28) | 2.46 (0.77 – 3.85) | 5.52 (2.38 – 9.45) | 3.36 (2.68 – 5.06) |
| Ratsnest, new document (ms) | 0.32 (0.28 – 2.51) | 1.78 (1.35 – 2.66) | 16.1 (9.63 – 38.49) | 9.31 (4.08 – 12.29) |
| Ratsnest, unchanged document (ms) | 0.01 (0 – 0.49) | 0 (0 – 2.07) | 0 (0 – 1.94) | 0 (0 – 1.66) |
| Automatic routing (ms) | 42 (39 – 45) | 231 (226 – 258) | 1684 (1485 – 1817) | 1845 (1787 – 1877) |
| Connections routed / requested | 38 / 38 | 158 / 158 | 398 / 398 | 798 / 798 |
| Vias placed / track segments | 1 / 112 | 15 / 462 | 30 / 1214 | 58 / 2479 |
| Routing grid cells / search expansions | 40 824 / 58 483 | 110 544 / 465 576 | 278 124 / 4 195 304 | 476 364 / 6 999 972 |
| Cancel latency of the router (ms) | 0.15 | 1.13 | 2.02 | 0.7 |
| Zone fill, one ground plane (ms) | 66 (33 – 86) | 196 (189 – 211) | 250 (184 – 273) | 343 (328 – 390) |
| Holes cut into the plane | 26 | 128 | 325 | 650 |
| DRC, all rules (ms) | 11.4 (7.4 – 11.8) | 34.7 (33.2 – 45.2) | 67.5 (64.1 – 89.9) | 197.1 (186.1 – 219.2) |
| Objects checked by DRC | 169 | 698 | 1795 | 3638 |
| DRC errors / unrouted after routing | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| Manufacturing export incl. DRC and ZIP (ms) | 35 (23 – 39) | 121 (112 – 169) | 157 (131 – 165) | 336 (305 – 362) |
| Export size: files / ZIP (kB) | 88 / 25 | 383 / 81 | 968 / 182 | 2006 / 355 |
| Serialise project (ms) | 1 (0.72 – 1.34) | 5.88 (4.21 – 8.47) | 8.53 (8.24 – 9.16) | 16.49 (15.87 – 24.92) |
| Parse and validate project (ms) | 1.84 (0.96 – 2.99) | 6.7 (3.92 – 8.4) | 6.88 (6.58 – 10.25) | 13.24 (13.13 – 27.51) |
| JS heap after GC (MB) | 18.3 | 23.2 | 31 | 42.1 |
| Process RSS (MB) | 156 | 265 | 325 | 439 |

Reading the table:

- **Interactive paths stay below one frame up to 100 components** and below two frames at 500: one schematic edit
  including the derivation of all nets takes 17 ms at 500 components.
- **ERC** is linear in practice (49 ms at 500 components) and runs on the UI thread after every schematic change
  (debounced in the workspace). It is not cached as a whole, which is why the second row is not much faster.
- **The automatic router completed every connection of these regular designs.** That is a property of the designs,
  not a promise: the router is a grid A* search without rip-up, and it reports partial results for boards it
  cannot finish (`ROUTING_ALGORITHMS.md`). A cancel request is honoured within about 2 ms.
- **DRC** checks 3 638 copper objects in about 0.2 s. All boards were clean and completely routed.
- **Memory** grows by about 25 MB of JavaScript heap from an empty process to the 500-component project
  (5.65 MB of JSON). The resident set of 439 MB includes Node.js itself, the code and the temporary data of all
  measurements.

## 3. Rendering and interaction (`npm run bench:render`)

The built preview application runs in an Electron window with real mouse and wheel events from the main process.
Frame intervals are the time between two `requestAnimationFrame` callbacks while the interaction is running
(median / 95th percentile / maximum). "Script time" is the main-thread time of one full redraw of the document
layer (15 samples). "Including rasterisation" repeats the same redraw into a CPU-rasterised canvas and reads a
pixel back, which is an upper bound for a machine without accelerated 2D canvas. The canvas is 932 × 798 device
pixels for the schematic and 1168 × 767 for the PCB; the whole document is visible (worst case, no culling).

### Final build (measured 2026-12-02T13:08:05.770Z)

| Measurement | 25 components | 100 components | 250 components | 500 components |
| --- | --- | --- | --- | --- |
| Load project into the application (ms) | 2.0 | 3.2 | 8.5 | 11.1 |
| Schematic full redraw, script time: median / max (ms) | 0.5 / 2.0 | 1.6 / 3.3 | 3.6 / 16.5 | 9.7 / 27.8 |
| Schematic full redraw incl. rasterisation, median (ms) | 3.6 | 8.3 | 10.8 | 27.5 |
| Schematic pan, frame interval: median / p95 / max (ms) | 13.3 / 13.5 / 13.6 | 13.3 / 13.4 / 13.5 | 13.3 / 13.5 / 40.0 | 13.3 / 13.5 / 53.4 |
| Schematic zoom, frame interval: median / p95 / max (ms) | 13.3 / 13.5 / 13.7 | 13.3 / 13.4 / 26.8 | 13.3 / 26.8 / 40.0 | 13.4 / 53.3 / 53.4 |
| PCB full redraw, script time: median / max (ms) | 0.5 / 0.8 | 2.3 / 4.0 | 10.6 / 14.4 | 36.5 / 52.5 |
| PCB full redraw incl. rasterisation, median (ms) | 4.6 | 13.3 | 19.2 | 49.3 |
| PCB pan, frame interval: median / p95 / max (ms) | 13.3 / 13.5 / 13.6 | 13.3 / 13.4 / 13.5 | 13.3 / 13.4 / 13.7 | 13.3 / 13.4 / 40.0 |
| DRC in the worker, wall time (ms) | 155 | 162 | 218 | 444 |
| UI frame interval while the worker runs DRC: median / p95 / max (ms) | 13.3 / 13.6 / 13.6 | 13.3 / 13.4 / 13.4 | 13.3 / 13.4 / 13.4 | 13.4 / 13.5 / 26.6 |
| 3D scene build (ms) | 29 | 81 | 214 | 684 |
| 3D scene triangles | 7 807 | 39 134 | 97 345 | 196 888 |
| 3D orbit, frame interval: median / p95 / max (ms) | 13.3 / 13.4 / 13.5 | 13.3 / 13.5 / 13.6 | 13.3 / 13.5 / 13.6 | 13.3 / 13.4 / 13.6 |
| Renderer JS heap (MB) | 11 | 24 | 49 | 73 |
| Working set: browser / GPU / renderer process (MB) | 101 / 305 / 143 | 103 / 308 / 193 | 101 / 326 / 289 | 115 / 392 / 391 |

### Earlier run of the same code paths (2026-12-02T11:52:45.408Z)

Kept to show the run-to-run variation on this machine (`benchmarks/results/render-benchmarks.earlier-run.json`).
Between the two runs only the loading of the 3D viewer, the undo hand-over and the snapshot adapter changed;
the drawing, routing and checking code is identical.

| Measurement | 25 components | 100 components | 250 components | 500 components |
| --- | --- | --- | --- | --- |
| Load project into the application (ms) | 3.4 | 4.7 | 6.7 | 10.4 |
| Schematic full redraw, script time: median / max (ms) | 0.4 / 1.0 | 1.3 / 3.3 | 4.8 / 21.1 | 8.4 / 27.8 |
| Schematic full redraw incl. rasterisation, median (ms) | 2.6 | 4.7 | 10.9 | 21.0 |
| Schematic pan, frame interval: median / p95 / max (ms) | 13.3 / 13.4 / 13.6 | 13.3 / 13.5 / 13.6 | 13.3 / 13.4 / 13.5 | 13.3 / 13.5 / 66.7 |
| Schematic zoom, frame interval: median / p95 / max (ms) | 13.3 / 13.5 / 13.6 | 13.3 / 13.4 / 13.5 | 13.3 / 13.4 / 26.7 | 13.3 / 27.0 / 53.4 |
| PCB full redraw, script time: median / max (ms) | 0.4 / 1.2 | 2.1 / 3.7 | 9.6 / 11.9 | 29.8 / 39.0 |
| PCB full redraw incl. rasterisation, median (ms) | 4.2 | 11.0 | 16.6 | 44.0 |
| PCB pan, frame interval: median / p95 / max (ms) | 13.3 / 13.5 / 13.5 | 13.3 / 13.4 / 13.5 | 13.3 / 13.4 / 13.5 | 13.3 / 13.4 / 26.6 |
| DRC in the worker, wall time (ms) | 92 | 93 | 235 | 360 |
| UI frame interval while the worker runs DRC: median / p95 / max (ms) | 13.4 / 13.4 / 13.4 | 13.3 / 13.4 / 13.4 | 13.3 / 13.5 / 13.5 | 13.3 / 13.4 / 26.7 |
| 3D scene build (ms) | 31 | 90 | 191 | 447 |
| 3D scene triangles | 7 807 | 39 134 | 97 345 | 196 888 |
| 3D orbit, frame interval: median / p95 / max (ms) | 13.3 / 13.4 / 13.5 | 13.3 / 13.5 / 13.6 | 13.3 / 13.5 / 13.5 | 13.3 / 13.5 / 13.7 |
| Renderer JS heap (MB) | 11 | 18 | 56 | 73 |
| Working set: browser / GPU / renderer process (MB) | 101 / 305 / 144 | 104 / 300 / 186 | 102 / 348 / 302 | 116 / 392 / 396 |

Reading the tables:

- **Pan, zoom and orbit run at the display rate (13.3 ms median) at every size** in both runs. The slowest single
  frames (27 – 67 ms at 250 and 500 components) are full redraws: the frame in which the pan cache is rebuilt,
  and zoom steps, which always redraw (95th percentile of the zoom interaction at 500 components: 27 – 53 ms).
- **A full redraw of the PCB document layer approaches one frame at 250 components and exceeds it at 500**:
  10 – 11 ms script time at 250 and 30 – 37 ms at 500 components (17 – 19 ms and 44 – 49 ms including CPU
  rasterisation). It happens when the content or the zoom level changes, not while panning. This is the main
  remaining rendering cost.
- **DRC in the worker does not disturb the interface**: the median frame interval stays at 13.3 ms while it
  runs; at 500 components one frame was dropped in each run (26.6 ms).
- **The 3D scene is rebuilt completely after a change of the board** (debounced by 60 ms): about 0.03 s for a
  small board, 0.45 – 0.68 s for 500 components and 197 000 triangles. Orbiting that scene runs at the display
  rate on the integrated graphics.
- The final run is slower in several rows (for example the 3D scene build at 500 components: 684 ms against
  447 ms; the PCB redraw: 36.5 ms against 29.8 ms; DRC in the worker: 444 ms against 360 ms) although the code is
  the same; the machine was more heavily used at that moment. Treat single values as accurate to about ±30 %.

### Canvas or SVG

Measured rather than assumed, with the 500-component schematic (6410 SVG elements for the same picture):

| | Canvas 2D (this implementation) | SVG (measured alternative) |
| --- | --- | --- |
| Pan, frame interval: median / p95 (ms), final run | 13.3 / 13.4 | 27.4 / 41.5 |
| Pan, frame interval: median / p95 (ms), earlier run | 13.3 / 13.4 | 21.2 / 32.0 |
| Build and first paint (ms), final / earlier run | see "full redraw" above | 114 / 63 |

The editors therefore draw on Canvas 2D: one canvas for the document, one for the overlay (cursor, rubber band,
selection, routing preview). The SVG variant exists only inside the benchmark.

## 4. What was optimised, with the measured effect

"Before" values were measured during development with the same benchmark scripts; only the final values are
stored as result files.

| Change | Before | After |
| --- | --- | --- |
| DRC and clearance: exact polygon distances through a per-polygon edge grid instead of testing every edge pair (`src/geometry/shapes.ts`) | 10.5 s for the 500-component board | about 0.2 s |
| Zone fill: obstacles are dilated per contour and united once, instead of one clipping operation per obstacle (`src/copper-zones/zoneFill.ts`) | about 6 s at 500 components | 0.34 s |
| Panning a heavy document: the document layer is drawn once into an off-screen canvas with a margin of half a viewport and moved while panning (`src/ui/CanvasStage.tsx`); documents that redraw in under 4 ms are redrawn directly; the cache is limited to 12 million pixels | 26.6 ms median frame interval at 500 components | 13.3 ms |
| Snapshots in controlled mode: an unchanged snapshot is held as the very object the host passed, so identity-keyed caches survive `loadProject` (`src/integration/adapters.ts`) | every load invalidated the flattened board and the ratsnest | they are reused (tested, not benchmarked separately) |

Techniques in use:

| Technique | Where |
| --- | --- |
| Canvas rendering with separate document and overlay layers, redraw only of the layer that changed | `src/ui/CanvasStage.tsx` (`'document'`, `'view'`, `'overlay'` requests) |
| View culling per object; level of detail for text and grid (pin names, pad numbers and small labels are skipped when they would be unreadable) | `src/schematic/render.ts`, `src/pcb/render.ts` |
| Spatial index (uniform grid) for the flattened board; edge grid for polygon distance | `src/geometry/spatialIndex.ts`, `src/pcb/flatten.ts`, `src/drc/drc.ts`, `src/geometry/shapes.ts` |
| Caches keyed by immutable document objects (sheet index, connectivity, flattened board, ratsnest, silkscreen strokes, symbol bounds) | `WeakMap` caches in the respective modules; memory is released with the document |
| Integer nanometre geometry, no accumulated rounding | `src/shared/units.ts`, `src/pcb/flatten.ts` |
| Workers for DRC, automatic routing, zone fill and export, with progress and cancellation; in-thread fallback in 12 ms slices | `src/workers` |
| Bounded work: grid size, search expansions, obstacle count, document size | `src/shared/limits.ts` |
| Three.js loaded on demand; GLB models loaded lazily and cached per URL | `src/viewer3d/Pcb3DViewer.tsx`, `src/viewer3d/Pcb3DView.ts` |
| One merged geometry per material (seven shared materials per scene; 18 draw calls for the NE555 example board) | `src/viewer3d/buildPcbScene.ts` |
| Rendering quality setting (low / medium / high: curve segments, antialiasing) | `src/viewer3d` |
| Explicit disposal of geometries, materials, textures, WebGL context, workers, listeners (tested) | `dispose()` / `unmount()` |

Not done:

- **No GPU instancing.** The board itself is merged static geometry, where instancing does not apply; identical
  GLB component models would benefit from it, but only one test model was available.
- **No incremental update inside a document.** A change rebuilds the affected derived data of the whole document
  (flattened board, 3D scene, document layer) instead of patching it. The caches only avoid work for documents
  that did not change.
- **No geometric level of detail.** Text and grid are simplified when zoomed out, but every pad and track is
  drawn in full even when it covers only a few pixels; this is what makes the 500-component PCB redraw expensive.

## 5. Bundle sizes (final build)

Library (`dist/`, not minified, peer dependencies external):

| File | Size (kB) | gzip (kB) |
| --- | --- | --- |
| `dist/chunks/clearance-CqdaV4wU.js` | 287.1 | 75.8 |
| `dist/chunks/routeSession-ky2n9umz.js` | 81.0 | 19.7 |
| `dist/chunks/runTask-0xUBGBvS.js` | 320.7 | 73.8 |
| `dist/chunks/silk-rkXDzeIB.js` | 50.3 | 15.1 |
| `dist/index.js` | 54.7 | 16.2 |
| `dist/react.js` | 219.4 | 49.5 |
| `dist/style.css` | 13.6 | 2.9 |
| `dist/viewer3d.js` | 24.9 | 7.5 |
| `dist/workers/engine.worker.js` | 1.9 | 0.9 |

Preview application (`dist-preview/`, minified):

| File | Size (kB) | gzip (kB) | Loaded |
| --- | --- | --- | --- |
| `engine.worker-CSiAWeww.js` | 371.6 | 111.7 | when the first worker task starts |
| `index-Bbdog_mj.css` | 12.4 | 2.9 | at start-up |
| `index-DXpfkNkx.js` | 797.8 | 238.3 | at start-up (React, React DOM, editors, engines for the in-thread fallback) |
| `viewer3d-CpkOP0lZ.js` | 683.4 | 170.0 | when the 3D workspace is opened (Three.js and the viewer) |
| `Viewer3DWorkspace-BedjnUml.js` | 4.5 | 1.7 | when the 3D workspace is opened |

The 11 example projects are separate chunks (229 kB together) that are loaded when an example is opened.
`npm run test:consumer` confirms for a host application built from the public entry points that Three.js is
requested only when the 3D viewer is mounted.

## 6. Limits of these measurements

- One machine, one run per configuration (three to five samples inside a run for the engines), while the machine
  was being used. No measurement on a low-end laptop, on a machine with a dedicated graphics card, or on Windows 11.
- The benchmark designs are regular and loosely packed. Dense boards, long buses or large copper zones behave
  differently; in particular the automatic router will not complete every board.
- The benchmark window is shown outside the visible desktop with Chromium's occlusion throttling disabled.
  A window that is really hidden is limited by Chromium to about one frame per second; that is browser behaviour,
  not a property of the editors.
- 500 components was the largest size measured. Nothing is claimed beyond it.
- WebGL ran on the integrated graphics through ANGLE. Without WebGL the 3D workspace shows a notice and the 2D
  editors keep working (tested in `tests/ui.test.tsx`); that path has no frame-time measurement.
