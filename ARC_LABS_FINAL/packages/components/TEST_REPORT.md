# Test report

Generated 2026-12-02 13:33 UTC from the result files of the test runs in this checkout.

## Summary

* Automated unit / integration tests (Vitest): **45 passed, 0 failed, 45 total in 19 suites**
* Asset validator: **100/100 components validated**,
  2/2 connector parts
* Catalog checks: uniqueIdentifiers: PASS, hundredComponentTypes: PASS, categoryCounts: PASS

## Required test areas

| Area | What was checked | Result | Evidence |
| --- | --- | --- | --- |
| Blender script execution | generator ran in background mode for all components | PASS | GENERATION_PROGRESS.json |
| CPU-based asset generation | 100/100 GLB, 100/100 .blend, 100/100 thumbnails | PASS | assets/, blender/source/ |
| Batch generation | 14 worker batches, one process at a time | PASS | GENERATION_PROGRESS.json runs[] |
| Interrupted generation recovery | worker killed after 2 of 5; resume generated only the missing 3 | PASS | tests/reports/interrupted_generation.json |
| GLB export | 100 files, container and JSON chunk parsed | PASS | tests/reports/asset_validation.json |
| GLB loading (Three.js GLTFLoader) | all 100 models parsed in Node.js | PASS | tests/assets.test.ts |
| GLB loading (Blender importer round trip) | 100/100 within 0.05 mm | PASS | tests/reports/blender_import_roundtrip.json |
| Physical dimensions | bounding box of every GLB equals metadata within 0.06 mm | PASS | check boundingBox |
| Coordinate conversion | anchors at metadata position in Three.js (+Y up) and after Blender re-import | PASS | tests/assets.test.ts |
| Component orientation / unit scale | largest dimension between 0.3 mm and 400 mm in metres-based GLB; +Y up | PASS | check unitScaleMetres |
| Pin mappings (structure) | 1087 pins, 2484 connection points, ids unique, every pin has a contact | PASS | check pinDefinitions |
| Connection-point alignment | every anchor touches real geometry (point-to-triangle distance) | PASS | check anchorGeometry |
| Breadboard electrical groups | strips of exactly 5 collinear tie points, rails, no overlaps, 830/400/170 points | PASS | check breadboardGroups, tests/breadboard.test.ts |
| Breadboard alignment fixtures | 11 fixtures (resistor, LED, DIP-8/16, button, jumpers, transistor, capacitor, Pico, Nano), worst residual 0.040 mm | PASS | tests/fixtures/breadboard_alignment.json |
| Development boards against the official board files | 244 header pads of 5 Arduino boards: each coincides with a model contact of the pin that carries its net (within 0.03 mm); outline size, mounting holes and connector openings equal | PASS | scripts/check_board_files.py, tests/reports/board_file_check.json, tests/boards.test.ts |
| Connector compatibility | mating table symmetric, every used connector type defined, mate/no-mate cases | PASS | tests/helpers.test.ts |
| Metadata validation | JSON Schema (Ajv 2020-12) + runtime validator on all definitions; negative cases | PASS | tests/schema.test.ts |
| Duplicate identifier detection | catalog validator, registerPackage clash, validator uniqueIdentifiers | PASS | tests/catalog.test.ts |
| Relative asset path resolution / traversal | nine unsafe path forms rejected; loader cannot leave its root | PASS | tests/catalog.test.ts |
| Missing asset handling | LOAD_FAILED, MISSING_ASSET, null thumbnail | PASS | tests/catalog.test.ts |
| Catalog searching / category filtering | Turkish folding, ranking, AND semantics, filters | PASS | tests/catalog.test.ts |
| Memory consumption | peak worker working set 432.5 MB | PASS | PERFORMANCE_REPORT.md |
| Independent viewer startup | served index, catalog, GLB and metadata; headless browser screenshots captured | PASS | tests/reports/viewer_startup.json |
| Portability and reproducibility | copy in a temporary folder: 9/9 checks (assets validate there, 3 components regenerate with byte-identical GLB and PNG, no folder of the computer inside the outputs, npm ci + npm run check) | PASS | tests/reports/portability_check.json |

## Vitest suites

| File | Tests | Passed | Status |
| --- | --- | --- | --- |
| tests/assets.test.ts | 3 | 3 | passed |
| tests/boards.test.ts | 5 | 5 | passed |
| tests/breadboard.test.ts | 5 | 5 | passed |
| tests/catalog.test.ts | 15 | 15 | passed |
| tests/helpers.test.ts | 13 | 13 | passed |
| tests/schema.test.ts | 4 | 4 | passed |

## Asset validator checks (per component)

| Check | Components checked | Passed |
| --- | --- | --- |
| anchorGeometry | 102 | 102 |
| anchorPositions | 102 | 102 |
| assetFilesExist | 102 | 102 |
| assetPathsPortable | 102 | 102 |
| blendSource | 102 | 102 |
| boundingBox | 102 | 102 |
| breadboardGroups | 3 | 3 |
| electricalParameters | 102 | 102 |
| glbContainer | 102 | 102 |
| interactiveAndAttachNodes | 102 | 102 |
| internalConnections | 102 | 102 |
| materialsKnown | 102 | 102 |
| materialsMatch | 102 | 102 |
| noTextures | 102 | 102 |
| pinDefinitions | 102 | 102 |
| requiredFields | 102 | 102 |
| rootNode | 102 | 102 |
| schemaVersion | 102 | 102 |
| thumbnail | 102 | 102 |
| thumbnailMetadataFree | 102 | 102 |
| triangleCount | 102 | 102 |
| unitScaleMetres | 102 | 102 |

`thumbnail` is informative only. `anchorGeometry` needs numpy (available: True).

## Images produced by the tests

* `docs/images/contact_sheet.png` - all thumbnails
* `docs/images/fixture_breadboard_alignment.png` - fixture scene built from the exported GLB files
* `docs/images/viewer_3d_arduino_uno.png`, `docs/images/viewer_metadata_fallback.png` - headless browser captures

## Tests that could not be executed, with the reason

| Test | Reason |
| --- | --- |
| Integration with `@notreda/core`, `engine3d`, `simulation`, `pcb-schematic` | The other four modules were not available on this computer. |
| Viewer inside Electron | Electron is part of the final application (PC 1); the viewer was verified as a Vite web application in headless Chrome only. |
| Interactive use of the viewer (orbit, zoom by hand) and frame-rate profiling | Automated checks cover startup, data loading and one rendered frame per screenshot; no human-driven or GPU profiling session was run. |
| Khronos glTF-Validator | Not installed (no extra dependency was added). Files are checked by three independent readers instead: the Python parser, Three.js and Blender's importer. |
| Comparison with physical parts (calipers) | No physical components available; dimensions come from cited documents and are labelled accordingly. |
| First-hand reading of every cited document | Done for the items labelled `datasheet-read` (the document was opened and the pin table or drawing was read). Items labelled `web-crosscheck` rely on web research that cited the document; those documents were not opened first-hand. |
| Other operating systems | Only Windows 10 x64 was available. |
