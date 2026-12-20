# Completion report - @notreda/engine3d (NOTREDA Labs, PC 2/5)

Date: 2026-12-02. Author: the PC 2 developer (3D graphics engine and interactive electronics workspace).

This report states what exists in `NOTREDA_LABS_PC02`, what was verified and how, and what is missing or uncertain. Every number comes from the result files in this folder; the files are named next to the numbers.

| | |
|---|---|
| Package | `@notreda/engine3d` 0.1.0, ES modules with TypeScript declarations |
| Builds | yes: `npm run build` (library in `dist/`, standalone preview in `dist-preview/`) |
| Type check | `npm run typecheck`, TypeScript 7.0.2 strict: no errors |
| Unit / integration tests | **231 of 231 passed** in 20 files (`tests/unit-results.json`) |
| End-to-end tests | **28 of 28 passed** in Electron with real WebGL (`tests/e2e/results.json`) |
| Benchmarks | about 50, 100 and 500 components, three quality presets, measured on this machine while it was in use (`PERFORMANCE_REPORT.md`) |
| Integration with PC 1, 3, 4, 5 | **not done and not verified** - the other modules were not available |

## Türkçe özet

`@notreda/engine3d`, NOTREDA Labs'in etkileşimli 3B elektronik çalışma alanı motorudur ve bu klasörde tek başına derlenip test edilebilir durumdadır.

- **Yapılanlar:** three.js tabanlı laboratuvar sahnesi, kamera denetimleri (döndürme, kaydırma, yakınlaştırma, üst / ön / yan / izometrik görünümler), bileşen yerleştirme, taşıma, döndürme, çoğaltma ve silme, breadboard deliklerine bacak oturtma, çakışma denetimi, etkileşimli kablo çizme ve düzenleme, kimliklere dayalı elektriksel bağlantı modeli, GLB / glTF varlık yükleme hattı, sahne kaydetme ve geri yükleme, geri al / yinele sınırı, simülasyon sonuçlarını gösterme arayüzü, Türkçe arayüz, üç grafik kalitesi (Düşük / Orta / Yüksek) ve bağımsız önizleme uygulaması.
- **Doğrulama:** 231 birim / bütünleşme testi ve 28 uçtan uca test geçti. 50, 100 ve 500 bileşenli sahneler bu bilgisayarda (tümleşik Intel UHD 730) ölçüldü; raporlanan ölçümlerde üç kalitede de ekranın 75 Hz yenileme hızına ulaşıldı veya çok yaklaşıldı (en düşük değer 73 FPS). Ölçümler bilgisayar kullanılırken alındı; yöntem ve belirsizlikler `PERFORMANCE_REPORT.md` dosyasındadır.
- **Yapılmayanlar:** Diğer dört modülle (çekirdek, bileşen kütüphanesi, simülasyon, şematik / PCB) bütünleştirme yapılmadı ve doğrulanmadı. Veri sözleşmesi PC 2'nin yerel varsayımıdır (`SHARED_CONTRACT.md`). Test varlıkları geçici, kodla üretilmiş modellerdir; Blender bu bilgisayarda yoktu ve kullanılmadı. Motor elektriksel hesap yapmaz; simülasyon yokken arayüz "Simülasyon: bağlı değil" yazar.
- **Çalıştırma:** `npm ci`, `npm run build`, `npm start`.

## 1. Implemented features

Each row names where the feature is tested; the number of tests is given in brackets. "E2E nn" is an end-to-end test of `scripts/e2e-main.mjs` (list in `TEST_REPORT.md`).

| Specification | Implemented | Evidence |
|---|---|---|
| 4. Professional 3D workspace | Matte charcoal bench with a subtle technical grid, neutral image-based lighting with a key light and a soft fill light, optional soft shadows, physically based materials, restrained selection and hover highlights, no post-processing | Screenshots in `docs/screenshots/`; E2E 02 (dark, contrasty picture) |
| 5. Camera and navigation | Orbit, pan, zoom to the pointer; perspective and orthographic; top, front, side, isometric views; focus on selection; fit all; reset; adjustable sensitivity; mouse and keyboard; limits against flipping, going below the bench and leaving the distance range; animated view changes; compact toolbar with Turkish labels and tooltips | `tests/camera` (14); E2E 03 - 08 |
| 6. Component placement | Palette (click or drag and drop), placement preview with valid / invalid feedback and a Turkish reason, move, rotate (90 degree steps and a rotate tool with angle snapping), duplicate, delete, multi-selection (Ctrl, rectangle), numeric position and rotation, snapping of pins into compatible sockets, grid snapping, support surfaces, placement restrictions from the definition, oriented-box collision that exempts intended contact between mating connectors, undo / redo through a host port | `tests/interaction` (20), `tests/engine/interaction.test.ts` (25); E2E 09 - 15 |
| 7. Asset integration | GLB / glTF 2.0 loading with relative, portable paths; metres converted to millimetres; PBR materials, several meshes, named nodes, origins; pin anchors bound to electrical pin IDs by explicit metadata; bounds checked against the definition; materials interned by value and reference counted; one cached asset per definition with explicit release; GPU resource disposal; optional levels of detail; twelve distinct asset validation errors; nine original procedural test assets and a GLB writer to produce them | `tests/assets` (20), `tests/components` (12), `tests/contracts` (12); E2E 02, 24, 26 |
| 8. Breadboard system | Every hole is an identified connection point with a physical seat position; terminal strips and power rails are explicit connection groups; rails can be split per board instance through configurable links; occupancy and compatibility rules; three board models with different wiring; any number of boards; connectivity independent of the pose of a board | `tests/breadboard` (8), `tests/connectivity` (16), `tests/engine/engine.test.ts`; E2E 18, 19 |
| 9. Interactive wires | Start on a pin or hole, live preview, routing points, curvature, ten colours, selection, rerouting by handles, inserting and deleting routing points, disconnecting and reconnecting ends, deletion, cancellation; smooth tube geometry updated in place; ends follow moving and rotating parts; wires that cross never connect; every connection validated against component and pin IDs | `tests/wires` (13), `tests/engine/interaction.test.ts`; E2E 16, 17 |
| 10. Connectivity integration | Eleven typed commands in undoable batches (`component.add / remove / transform / update`, `pin.connect / disconnect`, `wire.add / remove / update`, `net.rename`, `settings.update`); events for selection, hover, tool, camera, project and history; rendering of authoritative snapshots with selective scene updates; no project state of its own beyond the last snapshot; reference reducer and host; cross-probing interface for the schematic editor; contract adapter | `tests/integration` (27), `tests/engine/engine.test.ts` (19), `tests/contracts`; E2E 13 - 20 |
| 11. Visual simulation interface | `applySimulationState` / `applySimulationResult` drive the visual bindings of a definition: emissive (brightness, colour), translation (switches, buttons), rotation about a pivot (shafts) and visibility (relay states); warnings and measurements as labels in the viewport; `buildSimulationRequest`; the status "Simülasyon: bağlı değil" while no simulation is attached; no electrical calculation anywhere in the package | `tests/engine/simulation.test.ts` (10); E2E 23 |
| 12. Turkish interface | Turkish is the reference language of every label, tooltip and message, including one message per error code; English as a second catalogue; further languages can be registered at run time | `tests/locales` (7); E2E 01, 10, 16, 22 |
| 13. Performance | GPU instancing, shared geometry and materials, asset cache, frustum culling, picking on metadata instead of triangles, selective scene updates, rendering on demand, shadow map redrawn only when geometry moved, texture size limit, optional shadows, resolution scale, three quality presets that never change project behaviour | `PERFORMANCE_REPORT.md`; `tests/rendering` (9), `tests/performance` (7); E2E 21, 27 |
| 14. Standalone preview | Electron application with palette, toolbars, inspector, status bar, save / open, demo circuit; uses only the public API plus a reference host; not exported by the package | `npm start`; all 28 end-to-end tests run in it |
| 15. Security and legal | Validation of projects, definitions and assets; rejection of unsafe paths; no evaluation of content; sandboxed, context-isolated preview with a strict Content-Security-Policy and all network requests cancelled; no telemetry; licence inventory | `tests/assets/pathSafety.test.ts`, `tests/integration/projectDocument.test.ts`; E2E 20, 28; `LICENSE_NOTICES.md` |
| 16. Structure and documents | All required folders and files exist (section 13) | this folder |
| 17. Testing | Every item of the required list has automated tests | `TEST_REPORT.md`, section 4 |

## 2. Incomplete features

| Item | State |
|---|---|
| Integration with `@notreda/core`, `@notreda/components`, `@notreda/simulation`, `@notreda/pcb-schematic` | Not attempted (the modules were not available, and the task excludes it). The boundaries exist and are tested against local stand-ins only: a reference host, hand-written simulation frames, a loop-back cross-probe transport |
| Assets made with Blender | None. Blender was not installed on this machine and was not used. The loader was exercised with GLB files written by this package only; the expected export conventions are in `ASSET_FORMAT.md` and have never met a real Blender export |
| Display components | A `displayText` state is accepted and stored but nothing draws it; no display exists among the test assets |
| Motor, relay and RGB LED models | The bindings that such components need are implemented and unit tested (rotation and visibility on a stand-in node of the push button, emissive colour on the LED), but no motor, relay or RGB LED model exists among the test assets, so they were never seen on screen |
| Tilting components | Rotation about the vertical axis has tools. Other orientations are possible through the API when a definition allows them; there is no tool for it |
| Touch input | Not implemented (mouse and keyboard only) |
| Wire physics | Wires are smooth curves through routing points with a curvature parameter. They do not sag under gravity, avoid obstacles or route themselves |
| Collision of wires | Wires are not part of collision detection |
| Renaming nets in the preview | The command exists (`net.rename`), the preview has no control for it |
| Batching of wires, per-instance culling of instanced parts, incrementally updated lookup tables | Not implemented; see `PERFORMANCE_REPORT.md`, section 7 |
| Hosts that apply command batches asynchronously | Untested; the interactive tools expect the new snapshot during the `command` event (`INTEGRATION_GUIDE.md`, section 3) |

## 3. Actual test results

Executed on 2026-12-02 on the code of this delivery (`TEST_REPORT.md` has the details).

| Check | Result |
|---|---|
| `npm run typecheck` | no errors |
| `npm test` | 231 passed, 0 failed, 0 skipped, 20 files, about 2 s |
| `npm run test:e2e` | 28 passed, 0 failed, 30 s; 32 key presses injected natively; 0 console errors or warnings of the page |
| `npm run build` | succeeds; `dist/index.js` 370 kB, `dist/react.js` 16 kB, no third-party code inside |
| `npm audit` | 0 known vulnerabilities |

Not tested, with reasons (complete list in `TEST_REPORT.md`, section 7): the other four modules; Blender exports; textured assets and `.gltf` files with external buffers; the drag loop of the operating system and native file dialogs; asynchronous hosts; other hardware, Windows 11 and high-DPI displays; touch input; scenes beyond 500 components.

Defects found by these tests and fixed before handover are listed in `TEST_REPORT.md`, section 6. The last one was found on the day of handover while reviewing the screenshots: the status bar kept showing a frame rate while the viewport was idle.

## 4. Actual performance measurements

Machine: 12th Gen Intel(R) Core(TM) i5-12400, integrated Intel UHD Graphics 730, 7.33 GB RAM, Windows 10, 1920 x 1080 at 75 Hz. GPU instancing on (the default):

| Scene | Düşük (low) | Orta (medium) | Yüksek (high) |
|---|---|---|---|
| 50 components, 59 wires | 75 FPS, 2.4 - 2.6 ms | 75 FPS, 5.5 - 5.6 ms | 75 FPS, 6.1 - 6.5 ms |
| 100 components, 118 wires | 75 FPS, 3.2 - 3.9 ms | 75 FPS, 5.7 - 7 ms | 74.2 - 75 FPS, 7.8 - 8.5 ms |
| 500 components, 572 wires | 73 - 75 FPS, 5.9 - 7.7 ms | 75 FPS, 8.8 - 12.8 ms | 75 FPS, 9.9 - 14.1 ms |

FPS is capped by the display at 75 Hz; the second number is the median cost of a complete frame including GPU execution (lowest and highest of two camera views).

- Edit latency (move a breadboard with 30 seated parts and 40 wires, command to finished frame): median 10.6 ms / 21.1 ms / 25.1 ms at low / medium / high with 500 components.
- Draw calls with 500 components and 572 wires: 590 with instancing, 1803 without; up to 466,410 triangles on screen.
- Idle: 0 frames rendered in 72 idle measurements (rendering on demand).
- Memory: JavaScript heap 11.2 - 22.5 MB after garbage collection; renderer process 109 - 188 MB; GPU process 239 - 416 MB working set.
- Loading: window start to interactive 231 - 260 ms; all nine test assets 17.1 - 20.4 ms; a 500 component scene 21.5 - 63 ms.
- Engine logic without rendering (Node.js, `benchmarks/results/logic-scaling.json`): one edit 0.98 ms at 50 and 3.37 ms at 500 components (medians); a pick under the pointer 0.016 ms.

**How reliable these numbers are.** The machine was in use during the final measurements (37 of 72 scene measurements were taken within 30 seconds of a keyboard or mouse input, and other programs were using the processors and the same GPU). The benchmark was therefore run 4 times and the least disturbed repetition of every measurement is reported; single disturbed measurements were as low as 36.3 FPS for scenes that otherwise reach the refresh rate. All runs are in `benchmarks/results/`, and `PERFORMANCE_REPORT.md` (sections 3, 4.9 and 7) describes the method and what remains uncertain. One machine, one GPU, nine small untextured test models: the numbers do not predict the performance of the final component library.

## 5. Known limitations

**Contract and integration**

- The data contract (`src/shared/contract.ts`) is a local assumption of PC 2. Cross-module compatibility has not been verified (section 11).
- The interactive tools assume a host that applies a command batch and hands back the new snapshot synchronously, during the `command` event. Edit methods return `true` only when the project changed during that event.
- Undo and redo belong to the host. The reference host keeps bounded snapshots of the whole project, which is simple but not memory efficient for large projects.

**Assets**

- The test assets are procedural stand-ins, clearly labelled as temporary; they are not the component library and carry no textures.
- Draco, meshopt and KTX2 compressed files are rejected with a clear error instead of being decoded. The texture down-scaling path and `.gltf` files with external buffers exist but were not exercised.
- Collision uses the oriented boxes of the component definition, not the mesh.

**Interaction**

- Placing and moving is not possible in the exact front and side views, where the pointer ray is parallel to the bench; the interface says so.
- Duplicates are placed next to the original and are not seated; numeric positioning keeps seats only when the new pose still matches the sockets exactly.
- `setWireColor` changes the colour for new wires and recolours the selected wires in the same call.
- No touch gestures, no gamepad or 3D mouse support.

**Rendering and performance**

- One draw call per wire; instanced parts are not culled per instance; levels of detail switch by distance only; dragging in large scenes with shadows redraws the shadow map every frame.
- The cost of an edit grows with the size of the project because lookup tables are rebuilt for every snapshot (0.98 ms at 50 components, 3.37 ms at 500 in the logic test). Scenes beyond 500 components were not benchmarked.
- After a WebGL context loss the scene is rebuilt and drawn identically (E2E 25); three.js may log harmless warnings when resources from before the loss are released.
- Measured on one machine only (integrated GPU, Windows 10, display scale 1), and that machine was in use.

**Preview**

- The "Görsel durum testi" panel of the preview sets visual states by hand to show what a simulation module could drive. It is labelled as not being a simulation and computes nothing.
- Native file dialogs and the drag loop of the operating system are not covered by automated tests; the code behind them is.

## 6. Dependency versions

Exact versions are pinned in `package.json` and resolved in `package-lock.json` (`npm ci` reproduces them). 73 packages are installed on this machine, direct and transitive.

| Package | Version | Role | Shipped |
|---|---|---|---|
| three | 0.187.0 | 3D rendering | peer dependency of the library; bundled in the preview |
| react, react-dom | 19.3.1 | optional bindings (`@notreda/engine3d/react`), preview interface | optional peer dependency; bundled in the preview |
| scheduler | 0.28.0 | dependency of react-dom | bundled in the preview |
| electron | 45.6.0 | runtime of the preview, the end-to-end tests and the benchmark | not bundled |
| typescript | 7.0.2 | compiler (strict mode) | no |
| vite | 8.4.1 | bundler and dev server | no |
| @vitejs/plugin-react | 6.3.0 | JSX transform | no |
| vitest | 5.1.2 | test runner | no |
| ajv | 8.20.0 | JSON Schema validation in tests | no |
| @types/node, @types/react, @types/react-dom, @types/three | 26.6.11, 19.3.3, 19.3.0, 0.187.0 | type declarations | no |

Developed and tested with Node.js 26.7.0 and npm 11.19.0 on Windows 10 Pro (build 19045), x64; `package.json` requires Node.js >=20.19.0. The end-to-end tests and the benchmark ran in Electron 45.6.0 (Chromium 156.0.8078.114).

The library build (`dist/`) contains no third-party code and declares `three` (~0.187.0) as a peer dependency, `react` and `react-dom` as optional peer dependencies.

## 7. Licence compliance

Details and obligations: `LICENSE_NOTICES.md`; inventory of all installed packages with their licence texts: `docs/licenses/`.

- This package is original work for NOTREDA Labs and is marked `"private": true`, `"license": "UNLICENSED"`; licensing is for the project to decide.
- Installed packages by licence: MIT 60, Apache-2.0 6, BSD-3-Clause 2, MPL-2.0 2, ISC 2, BlueOak-1.0.0 1. Nothing with a licence that restricts commercial use or requires disclosure of this package's source.
- Shipped third-party code: none in the library; three, react, react-dom and scheduler (all MIT) in the preview bundle; Electron (MIT, with the notices of Chromium and others inside its distribution) as the preview runtime. Their licence texts must accompany any distribution.
- `lightningcss` (MPL-2.0) is an unmodified build tool and is not part of any output.
- All models, icons and the lettering on the models are original and generated by code. No model, texture, font or icon from an external source. The test board is a generic "Arduino-compatible" board without logos; the component library should make its own trademark review.
- No telemetry, no network access at run time, no personal data, no credentials.
- No system-level software was installed and no operating system setting was changed; no paid service or cloud GPU was used.

## 8. Public API documentation

`API_REFERENCE.md` documents the exports of the two entry points (`@notreda/engine3d` and `@notreda/engine3d/react`). The lifecycle in short:

| Step | API |
|---|---|
| Engine initialisation | `createEngine(options)` / `new Engine3D(options)` - asset base URL or fetch function, locale, quality, ID factory, snapshot validation |
| Viewport mounting | `engine.mount(element)`, `engine.unmount()`; without a viewport the engine works headless (`setHeadlessViewport`) |
| Component registration | `registerComponentDefinition(s)`, `unregisterComponentDefinition`, `preloadAssets` |
| Project loading | `await engine.loadProject(project)` |
| Scene updates | `engine.setProject(snapshot)` - only what differs from the previous snapshot is touched |
| Commands and events | `engine.on('command', batch => ...)` and eighteen further events (`projectChange`, `selectionChange`, `hoverChange`, `message`, ...); `reportError` for rejected batches; `setHistoryPort` for undo / redo |
| Simulation state | `applySimulationState(frame)`, `applySimulationResult(result)`, `clearSimulationState()`, `buildSimulationRequest()` |
| Engine disposal | `engine.dispose()` - releases GPU resources, the WebGL context, listeners and caches (E2E 24, 26) |

JSON Schemas of the documents that cross the boundary, with generated examples, are in `contracts/`.

## 9. Build and execution

Requirements: Windows 10 or 11 x64, Node.js >=20.19.0 (developed with 26.7.0), npm. No other software.

```
npm ci                 exact dependency versions from package-lock.json (downloads the Electron binary)
npm run build          test assets, library (dist/), preview (dist-preview/)
npm start              standalone preview

npm run typecheck
npm test               231 unit and integration tests, no GPU needed
npm run test:e2e       28 end-to-end tests; needs a desktop session
npm run benchmark      rendering benchmark, 4 to 6 minutes; npm run benchmark:merge combines several runs
npm run verify         typecheck + tests + build + end-to-end tests
```

Behind a TLS-inspecting proxy the download of the Electron binary can fail with a certificate error; `node --use-system-ca node_modules/electron/install.js` completes it. Nothing needs network access at run time.

## 10. Integration requirements

For PC 1 (`INTEGRATION_GUIDE.md` has the walk-through):

1. One copy of `three` 0.187.0 in the application; React 19 only when the bundled toolbars or the viewport component are used.
2. A WebGL 2 context (Electron / Chromium).
3. The application owns the project. It applies or rejects every `CommandBatch` and hands the resulting snapshot to `engine.setProject` - synchronously, during the `command` event, for the interactive tools to behave as tested.
4. Snapshots share unchanged objects with their predecessor (structural sharing); the engine compares by identity to find what changed.
5. Nets are derived from the explicit records by the owner of the project (`normalizeConnectivity` of this package, or an equivalent implementation).
6. Component definitions with explicit pins, connection groups and collision boxes, and GLB assets in metres with the metadata of `ASSET_FORMAT.md`, served from a base URL or through a fetch function.
7. A history port (`getHistoryState`, `undo`, `redo`) when undo and redo are wanted.
8. An adapter (`ContractAdapter`) wherever the final shared contract differs from the local one.
9. For simulation display: frames or results from PC 4, converted to `SimulationVisualFrame` when their shape differs.

## 11. Unresolved contract assumptions

PC 1 defines the final shared interfaces; these are the assumptions made here in their absence. All of them are isolated behind `src/shared/contract.ts` and the adapter interface, and are listed with their remedies in `SHARED_CONTRACT.md`, section 8.

| # | Assumption |
|---|---|
| 1 | Euler order YXZ and degrees for `Transform3D.rotation`; right-handed, +Y up, millimetres |
| 2 | Instance transforms are in world space |
| 3 | Mechanical seats are stored as `ComponentInstance.contacts` (pin in socket, by IDs) |
| 4 | Internal connectivity of a component is described by `connectionGroups`, `configurableLinks` and per-instance `links` |
| 5 | Shape of `Wire`: endpoints with a pin reference or a free position, routing points, curvature, colour, diameter |
| 6 | `Net.pins` lists explicitly referenced pins only, in a stable order |
| 7 | Nets are recomputed by the owner of the project from explicit records; net IDs stay stable across edits |
| 8 | 3D view settings are stored under `settings.engine3d` |
| 9 | The vocabulary and shape of the eleven commands and of `CommandBatch` |
| 10 | Shapes of `SimulationRequest`, `SimulationResult` and the visual state of a component |
| 11 | Fields of `ComponentDefinition` and `PinDefinition` (pins with seat and wire anchors, contact kinds, collision boxes, placement rules, visual bindings) |
| 12 | `schematic` and `pcb` are opaque JSON objects that the engine preserves untouched |
| 13 | Pattern and prefixes of identifiers |
| 14 | Kinds of pin contacts and their compatibility table |

## 12. Readiness for transfer to PC 1

**Ready**

- The folder is self-contained: `npm ci`, `npm run build`, `npm test`, `npm run test:e2e` and `npm start` work without the other four modules.
- The library is separate from the preview; importing `@notreda/engine3d` brings no application shell and no third-party code.
- The integration boundary is small and documented: commands out, snapshots in, definitions and assets in, simulation frames in, cross-probe messages both ways.
- Local assumptions are written down and isolated behind an adapter.

**To be done by PC 1 before relying on it**

1. Compare `SHARED_CONTRACT.md`, section 8, with the final contract and write the adapter where they differ.
2. Validate real project files, definitions and command batches against `contracts/*.schema.json`.
3. Load real assets from PC 3 and read the validation messages; the pipeline has not seen a Blender export.
4. Connect the real simulation module and check the mapping of its results to visual states.
5. Decide how undo and redo are stored, and whether batches are applied synchronously.
6. Re-run the benchmark with the real component library, on an undisturbed machine and on the weakest hardware that is to be supported.

**Not claimed**

- Compatibility with the other modules, production readiness, standards compliance, or performance on other hardware.

## 13. Deliverable inventory

| Path | Content |
|---|---|
| `package.json`, `package-lock.json`, `.npmrc` | Package definition, exact dependency versions |
| `src/engine`, `src/rendering`, `src/camera`, `src/interaction`, `src/components`, `src/breadboard`, `src/wires`, `src/connectivity`, `src/assets`, `src/integration`, `src/shared`, `src/locales` | The engine: 76 source files, about 18,400 lines |
| `src/preview` | Standalone preview application: 15 files, about 3,000 lines |
| `assets/test` | Nine temporary test assets (GLB), their definitions and a manifest; generated by `npm run assets:generate` |
| `contracts` | 9 JSON Schemas and 4 generated example documents |
| `tests` | 20 test files, helpers, result files of the unit and end-to-end runs |
| `benchmarks` | Scene generator, benchmark runner, run merger, raw results of all 4 runs and the selection made from them |
| `scripts` | Asset and example generators, end-to-end runner, screenshot script, licence inventory |
| `docs` | 9 screenshots of the running preview, controls reference, licence inventory and texts |
| `dist`, `dist-preview` | Built library and preview (reproducible with `npm run build`) |
| `README.md`, `ARCHITECTURE.md`, `SHARED_CONTRACT.md`, `API_REFERENCE.md`, `ASSET_FORMAT.md`, `INTEGRATION_GUIDE.md`, `LICENSE_NOTICES.md`, `PERFORMANCE_REPORT.md`, `TEST_REPORT.md`, `COMPLETION_REPORT.md` | Documentation |

![Standalone preview with the demo circuit](docs/screenshots/01-calisma-alani-ornek-devre.png)
