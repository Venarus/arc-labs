# Asset format

## Files per component

| File | Purpose |
| --- | --- |
| `assets/models/<id>.glb` | Runtime model, glTF 2.0 binary |
| `assets/thumbnails/<id>.png` | 320 x 320 px RGBA thumbnail (transparent background, no text or date chunks) |
| `assets/metadata/<id>.json` | `ComponentDefinition` (authoritative for pins and connection points) |
| `blender/source/<id>.blend` | Editable source: the generated objects plus the thumbnail studio (no folder of the generating computer is stored inside) |

## Units and axes

* GLB: metres, right-handed, **+Y up** (Blender's Z-up scene is converted by the exporter).
* Metadata: millimetres in the same frame, so `metadata_mm = gltf_translation * 1000`. This is the
  only conversion; validators and tests check it on every component.
* Component origin: on the seating plane (`Y = 0`). Through-hole and breadboard parts use the centre of
  their pin pattern; free-standing boards and devices the centre of their footprint on the bench.
  Leads and header pins extend below `Y = 0`.
* Authoring frame inside Blender: X right, Y back, Z up; `runtime = (x, z, -y)`.

## Node naming

| Node | Meaning |
| --- | --- |
| `NL_ROOT__<id>` | Single scene root (empty). `extras`: `nl_component_id`, `nl_schema_version`, `nl_length_unit`. |
| `BODY` | Static geometry, one primitive per material. |
| `PART__<name>` | Independently movable or switchable part; its origin is the pivot. Listed in `interactiveParts`. |
| `INST__<name>` | GPU-instanced geometry (`EXT_mesh_gpu_instancing`), used for breadboard tie points. |
| `CP__<pinId>__<connectionPointId>` | Connection anchor (empty). `extras`: `nl_pin`, `nl_cp`, `nl_connector`, `nl_direction` (runtime frame). Local +Z of the anchor also points along the mating direction. |
| `ATTACH__<id>` | Non-electrical attachment point (wire exits, USB/DC ports, shaft tips, battery slots). |

Anchors of a movable connector end are children of that `PART__` node and follow it.

## Breadboards

`INST__tie_points` holds one mesh and `N` instance translations. Instance `i` is the tie point whose
`connectionPoints[].instanceIndex === i`; the same order is repeated in
`assets/breadboards/<id>.connections.json`. Tie points have no `CP__` nodes (`node: null`).
Three.js `GLTFLoader` turns the node into an `InstancedMesh`. Engines without support for the extension
can regenerate with `python scripts/generate_library.py --no-instancing` (plain merged geometry).

## Materials

* Names come from `assets/materials/material_library.json` and are identical in every GLB, so one
  material instance per name can be shared across the whole scene.
* `NL_dyn_*` materials are meant to be cloned and changed per instance (LED lens, resistor bands, wire
  insulation, display surfaces, indicator LEDs). `dynamicMaterials` in the metadata names their role.
* `NL_ink_*` / `NL_silk_*` are flat markings 0.02 mm above a surface; enabling `polygonOffset` on them
  removes any z-fighting at long camera distances.
* Transparent materials (`NL_glass_*`, `NL_lens_*`, `NL_dyn_led_lens*`) use `alphaMode: BLEND`; no
  transmission extension is required.
* There are **no textures**. `NL_dyn_screen` / `NL_dyn_lcd_backlight` quads carry UVs (0..1) so the engine
  can assign a dynamic texture.

## Metadata structure (short)

`id`, `typeNumber`, `category`, `names`, `description`, `variant`, `mounting` (+ `placement` rules),
`physical` (bounding box, size, nominal body, dimension source and verification), `pins[]` (each with
`connectionPoints[]`), `internalConnections`, `electrical.parameters[]`, `electrical.simulation`,
`schematic`, `pcb`, `assets`, `materials`, `dynamicMaterials`, `interactiveParts`, `attachPoints`,
`extensions` (breadboard, wire, display, board data), `modelStats`, `capabilities`, `validation`, `notes`,
`references`, `provenance`. Formal definition: `contracts/component-definition.schema.json`.

## Polygon budgets (actual values in `PERFORMANCE_REPORT.md`)

Simple leaded parts: a few hundred triangles. ICs: under 1 000. Sensor and display modules: up to about
1 400. Development boards: about 1 500 to 7 100. Breadboards: about 5 100 to 23 100 triangles on screen,
of which all tie points are GPU instances of one 26-triangle tile drawn in a single call.
