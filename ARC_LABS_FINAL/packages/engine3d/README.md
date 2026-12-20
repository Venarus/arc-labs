# @notreda/engine3d

**NOTREDA Labs - PC 2/5 - interactive 3D electronics engine**

A three.js based engineering workspace in which electronic circuits are built the way they
are built on a real bench: components are placed on breadboards, pins seat in holes, wires
are run from connection point to connection point. The engine renders the project it is
given, turns every user edit into a typed command for the application that owns the project,
and derives electrical connectivity only from explicit, identifier based records.

![Standalone preview with the demo circuit](docs/screenshots/01-calisma-alani-ornek-devre.png)

| | |
|---|---|
| Package | `@notreda/engine3d` 0.1.0 (ES modules, TypeScript declarations) |
| Entry points | `@notreda/engine3d` (engine, no React), `@notreda/engine3d/react` (optional bindings), `@notreda/engine3d/style.css` |
| Stack | TypeScript 7.0.2 (strict), three.js 0.187.0, React 19.3.1 (optional), Vite 8.4.1, Electron 45.6.0 (preview only), Vitest 5.1.2 |
| Platform | Windows 10 / 11 x64; needs WebGL 2 |
| Interface language | Turkish by default, English included, extensible |
| Status | Builds, 231 unit / integration tests and 28 end-to-end tests pass, benchmarked. **Integration with the other four modules has not been done or verified** (they were not available) |

## Türkçe özet

Bu paket NOTREDA Labs'in 3B çalışma alanı motorudur. Bileşen yerleştirme, breadboard
deliklerine oturtma, bacak yakalama, etkileşimli kablo çizme ve düzenleme, kamera
denetimleri, çakışma denetimi, GLB / glTF varlık yükleme, sahne kaydetme ve geri yükleme ile
Türkçe araç çubuklarını içerir. Elektriksel bağlantılar yalnızca kimliklere dayalı açık
kayıtlardan türetilir; motor simülasyon hesabı yapmaz. Bağımsız önizleme uygulaması
`npm start` ile çalışır. Ayrıntılar için `COMPLETION_REPORT.md` dosyasına bakın.

## Quick start

Requirements: Node.js 20.19 or newer (developed with 26.7.0) and npm.

```
npm ci                 install the exact dependency versions of package-lock.json
npm run build          generate test assets, build the library (dist/) and the preview (dist-preview/)
npm start              run the standalone preview in Electron
```

```
npm run typecheck      TypeScript, strict mode
npm test               231 unit and integration tests (Node.js, no GPU needed)
npm run test:e2e       28 end-to-end tests in Electron with real WebGL and injected input
npm run benchmark      rendering benchmark with about 50 / 100 / 500 components
npm run benchmark:merge   combine several benchmark runs (least disturbed measurement of each)
npm run screenshots    regenerate docs/screenshots from the running preview
npm run licenses       regenerate the third-party licence inventory
npm run verify         typecheck + tests + build + end-to-end tests
npm run dev            Vite dev server of the preview (browser, http://127.0.0.1:5173)
```

`npm ci` downloads the Electron binary. Behind a TLS-inspecting proxy that download may fail
with a certificate error; `node --use-system-ca node_modules/electron/install.js` completes it
using the certificate store of the operating system.

No part of the package needs network access at run time.

## Using the engine

```ts
import { createEngine } from '@notreda/engine3d';

const engine = createEngine({ assetBaseUrl: './assets/', locale: 'tr', quality: 'medium' });
engine.registerComponentDefinitions(definitions);      // from the component library
engine.mount(document.getElementById('viewport')!);

// The application owns the project. The engine asks for changes ...
engine.on('command', (batch) => {
  const result = core.apply(batch);                    // validate + apply, or reject
  if (!result.ok) engine.reportError(result.error);
});
// ... and renders whatever snapshot it is given.
core.onChange((project) => engine.setProject(project));
await engine.loadProject(core.project);

engine.dispose();
```

`INTEGRATION_GUIDE.md` walks through the integration; `API_REFERENCE.md` lists the API.
`src/integration/LocalProjectHost.ts` is a complete reference host in 200 lines.

## What is in the box

| Area | Summary |
|---|---|
| Workspace | Matte charcoal lab bench with a technical grid, neutral lighting, soft shadows, no post-processing |
| Camera | Orbit, pan, zoom to pointer, perspective / orthographic, top / front / side / isometric views, focus selection, fit all, reset, adjustable sensitivity, limits against invalid poses, mouse and keyboard |
| Components | Place from a palette (click or drag and drop), move, rotate, duplicate, delete, multi-select, numeric positioning; pin snapping into compatible sockets, grid snapping, support surfaces, collision with intended-contact exemption |
| Breadboards | Every hole is an identified connection point; strips and rails are explicit connection groups; configurable split rails per board; any number of boards |
| Wires | Start on a pin, live preview, routing points, curvature, ten colours, select, reroute by handles, disconnect and reconnect ends, delete; smooth tube geometry updated in place; ends follow moving parts |
| Connectivity | Nets derived from wires, pin contacts, connection groups and enabled links only; stable net IDs; crossings never connect |
| Assets | GLB / glTF 2.0 pipeline: relative safe paths, metres to millimetres, PBR materials, material sharing, caching, disposal, levels of detail, explicit pin anchors, clear validation errors |
| Integration | Typed command batches, snapshot rendering with selective updates, undo / redo through a host port, simulation request and visual state display, cross-probing with the schematic editor, contract adapter |
| Interface | Turkish toolbars and messages (`Seç`, `Taşı`, `Döndür`, `Kablo Bağla`, `Sil`, `Üst Görünüm`, ...), English as second language |
| Performance | GPU instancing, shared geometry and materials, on-demand rendering, shadow map redrawn only when geometry moves, three quality presets (`Düşük`, `Orta`, `Yüksek`) |
| Preview | Standalone Electron application that demonstrates all of the above without the other modules |

Not included by design: the desktop application shell, the component library, the electrical
simulation solver, the schematic and PCB editors.

## Folder structure

```
src/engine          Engine3D facade, scene synchronisation
src/rendering       renderer, lab environment, instancing, overlays, quality presets
src/camera          camera model and navigation
src/interaction     input, picking, collision, placement, tools and operations
src/components      component definitions, registry, instance poses and visuals
src/breadboard      breadboard definitions from explicit layouts
src/wires           wire paths, tube geometry, wire scene objects
src/connectivity    nets, connection rules, project index
src/assets          GLB / glTF pipeline, GLB writer, procedural test assets
src/integration     commands, reference reducer and host, project documents, simulation and
                    schematic boundaries, React bindings
src/shared          local copy of the shared contract, math, units, IDs, errors
src/locales         Turkish (reference) and English
src/preview         standalone preview application (not exported by the package)
assets/test         temporary engineering test assets (generated, see assets/test/README.md)
contracts           JSON Schemas and generated example documents
tests               unit, integration, contract and scaling tests; end-to-end results
benchmarks          scene generator, benchmark runner, run merger, measured results
scripts             asset generation, end-to-end tests, screenshots, licence inventory
docs                screenshots, controls, licence inventory
```

## Documents

| File | Content |
|---|---|
| `ARCHITECTURE.md` | Design decisions, layers, data flow |
| `SHARED_CONTRACT.md` | The data contract as assumed by PC 2 and what must be verified |
| `API_REFERENCE.md` | Public exports and lifecycle methods |
| `INTEGRATION_GUIDE.md` | How PC 1 integrates the engine |
| `ASSET_FORMAT.md` | What 3D assets and component definitions must look like |
| `TEST_REPORT.md` | What was tested, how, and the results |
| `PERFORMANCE_REPORT.md` | Measured frame rates, frame times, draw calls, memory; conditions of the measurement |
| `LICENSE_NOTICES.md` | Third-party licences and the origin of all assets |
| `COMPLETION_REPORT.md` | Implemented and missing features, limitations, readiness |
| `docs/CONTROLS.md` | Mouse and keyboard reference of the workspace |

## Honest limits

The temporary test assets are procedural stand-ins, not the component library. The data
contract in `src/shared/contract.ts` is a local assumption. No simulation exists in this
package; the preview says "Simülasyon: bağlı değil". Known limitations are listed in
`COMPLETION_REPORT.md`.
