# Geçici mühendislik test varlıkları / Temporary engineering test assets

**These are not the NOTREDA Labs component library.** The final library is developed by PC 3
(`@notreda/components`) in Blender. The nine models in this folder exist only so that
`@notreda/engine3d` can be built, demonstrated and tested on its own.

| Property | Value |
|---|---|
| Origin | Original work of PC 2, generated procedurally by code in this repository |
| Generator | `src/assets/procedural/` (geometry), `src/assets/glb/GlbWriter.ts` (glTF 2.0 binary writer) |
| Command | `npm run assets:generate` (deterministic: the same files are produced every time) |
| Third-party content | None. No downloaded models, textures, fonts or logos. The lettering on the boards is drawn with a small pixel font defined in `MeshBuilder.ts` |
| Trademarks | None. The microcontroller board is a generic board in the common "UNO" form factor and is labelled "NOTREDA TEST KARTI" |
| Marking | `temporaryTestAsset: true` in every definition and in the `extras.notreda` metadata of every GLB file; the names shown in the interface end in "(test)" |

## Contents

| Definition ID | Model | LOD 0 / LOD 1 triangles | Connection points |
|---|---|---:|---:|
| `notreda.test.breadboard-830` | `models/breadboard-830.glb` | 4206 / 1682 | 830 (126 strips, 8 rail halves, 4 configurable rail bridges) |
| `notreda.test.breadboard-400` | `models/breadboard-400.glb` | 2190 / 822 | 400 (continuous power rails) |
| `notreda.test.breadboard-170` | `models/breadboard-170.glb` | 1086 / 354 | 170 (no power rails) |
| `notreda.test.arduino-compatible-uno` | `models/arduino-compatible-uno.glb` | 2664 / 684 | 32 header sockets |
| `notreda.test.resistor-axial` | `models/resistor-axial.glb` | 624 / 300 | 2 |
| `notreda.test.led-5mm-red` | `models/led-5mm-red.glb` | 568 / 544 | 2 |
| `notreda.test.led-5mm-green` | `models/led-5mm-green.glb` | 568 / 544 | 2 |
| `notreda.test.capacitor-electrolytic` | `models/capacitor-electrolytic.glb` | 364 / 166 | 2 |
| `notreda.test.push-button-6mm` | `models/push-button-6mm.glb` | 200 / 200 | 4 |

The exact numbers of the current files are in `asset-summary.json` (generated).

- `manifest.json` lists the definition files (format: `contracts/asset-manifest.schema.json`).
- `definitions/*.json` are component definitions (format: `contracts/component-definition.schema.json`).
- `models/*.glb` follow `ASSET_FORMAT.md`: metres, +Y up, explicit pin anchor nodes, LOD tags.

The dimensions follow common real-world sizes (2.54 mm pitch, 5 mm LED, 6 x 6 mm push
button, 68.6 x 53.3 mm board outline) so that snapping, collision and proportions can be
tested realistically. They are engineering stand-ins, not dimensionally certified models.

There is no separate jumper wire model: jumper wires are drawn by the wire system of the
engine (`src/wires/`), including their connector housings.

## Replacing them

Delete this folder and register the definitions of the real library instead
(`engine.registerComponentDefinitions(...)`). Nothing in the engine refers to these IDs;
only the standalone preview, the tests and the benchmarks do.
