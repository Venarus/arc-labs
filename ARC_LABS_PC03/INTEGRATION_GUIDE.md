# Integration guide

For PC 1 (integration), PC 2 (`@notreda/engine3d`), PC 4 (`@notreda/simulation`) and PC 5
(`@notreda/pcb-schematic`). Read `SHARED_CONTRACT.md` first: it lists what this module assumed.

## Bringing the module into the application (PC 1)

1. Copy the folder; run `npm ci && npm run check`.
2. Ship `COMPONENT_CATALOG.json` and `assets/{models,thumbnails,metadata,materials,connectors,breadboards}`
   with the application. `blender/`, `scripts/`, `tests/`, `benchmarks/`, `docs/` are development-only.
3. Create one `ComponentLibrary` with a loader that points at the shipped folder: `createNodeFsLoader`
   in the Electron main process, or `createFetchLoader` with a file-backed / custom-protocol base URL in
   the renderer. No network access is needed.
4. Replace the assumed shared types by the authoritative ones in `src/shared/types.ts` and adapt
   `src/integration/adapters.ts`.

## 3D engine (PC 2)

* Load **one GLB per component type** on demand (`library.resolveAssetLocation(id, 'model')`), cache it
  and clone it for instances. GLB units are metres; multiply project millimetres by 0.001.
* World-space pins: either read the anchor nodes (`CP__<pin>__<cp>`, also under `PART__` nodes) with
  `getWorldPosition`, or use `resolveConnectionPoint(definition, pinId, cpId, transform)`; both give
  the same result (tested for all 100 components).
* **Dynamic wires.** A jumper wire GLB has two independent connector ends (`PART__end_a`,
  `PART__end_b`, pivot at the mating point) and a fixed preview body (`PART__wire_preview`). Hide the
  preview, move each end to its target contact and build your own curve between the attach nodes
  `ATTACH__wire_a` and `ATTACH__wire_b` (wire exits, direction away from the housing, in the metadata
  as `attachPoints`). Wire diameter, nominal length and bend radius are in `extensions.wire`. For wires
  that are generated entirely at runtime, use `assets/connectors/dupont-male-end.glb` and
  `dupont-female-end.glb`. The same pattern is used by the servo and stepper plugs and by the battery
  holder leads.
* **Breadboards.** Tie points are GPU instances; `instanceId` from a raycast equals
  `connectionPoints[].instanceIndex`. Use `suggestBreadboardConnections` to turn a dropped component
  into explicit pin-to-tie-point references.
* **Interactive parts** (`interactiveParts`): `rotary`, `rotary-continuous`, `linear`, `push`,
  `free-end`, each with axis, pivot, limits and the parameter it drives. `limits[0]` is the pose for
  parameter value 0 and `limits[1]` the pose for value 1, so the first value may be the larger one (the
  3362P trimmer runs from +120° at position 0, wiper at terminal 1, to -120° at position 1, wiper at
  terminal 3; seen from above, clockwise is a negative angle about +Y).
* **Dynamic materials**: clone `NL_dyn_*` materials per instance. `resistorColorBands(ohms, tolerance)`
  returns the colours for `NL_dyn_band_1..3` and `NL_dyn_band_tolerance`; LED lenses take the `color`
  parameter and an emissive intensity; seven-segment segments are separate nodes (`PART__seg_a`...);
  LCD/OLED/PSU screens are UV-mapped quads (`extensions.display`; the character LCD maps UV across its
  visible window `visibleWindowMm` and also gives `activeAreaMm`, `characterSizeMm`, `characterPitchMm`).
* Indicator LEDs on boards are separate nodes listed in `extensions.indicators`. `pin` is the net whose
  level lights the LED and `activeLow: true` means it is lit while that pin is LOW (the NodeMCU's LED on
  D0). `pin` is `null` when no header net drives the LED: `driver: "usb-bridge"` marks the TX / RX LEDs
  that the USB-to-serial chip of the Uno, Mega and Nano flashes while it forwards data (`activityOf` names
  the serial pin whose traffic they report, `d1` for TX and `d0` for RX; an idle HIGH line does not light
  them), `driver: "mcu"` the TX / RX LEDs that the firmware of the Leonardo and Micro flashes on USB
  traffic. A power LED has `role: "power"` and follows its supply pin.
* **ICSP headers** of the five AVR boards are male pins pointing up (`icsp_1`..`icsp_6`, connector
  `header-pin-0.64`): female jumper ends mate with them. They are additional connection points of
  existing nets (for example `d12`, `5v`, `d13`, `d11`, `reset`, `gnd` on the Uno); on the Leonardo they
  are the only contacts of `miso`, `sck` and `mosi`.
* Placement rules: `mounting.placement` (`hosts`, `snap`, `rotationStepDeg`, `straddlesCentreChannel`).

## Simulation (PC 4)

* `electrical.simulation.modelRef` is a stable *name* (`notreda.sim.resistor`, `notreda.sim.ic.ne555`,
  `notreda.sim.mcu.atmega328p`...) with `status: "reference-only"`: no model is implemented here.
  `deviceHint` carries the part number for model selection.
* Parameters: `kind: "configurable"` are user-editable or environment inputs with defaults and ranges
  in SI units; `rating` and `characteristic` are informative, each with a `source`
  (`manufacturer-spec` or `generic-default`).
* Use pin ids as terminal names. `internalConnections` lists terminals that are permanently shorted.
  Breadboards and jumper wires reduce to net merges (`buildNets`).

## Schematic and PCB (PC 5)

* `schematic.symbolRef` and `pcb.footprintRef` are proposed stable names; `pcb.kicadEquivalent` names
  the closest KiCad library footprint. `pcb.footprintVerified` is `false` for every component: no land
  pattern was checked against a manufacturer drawing.
* `referenceDesignatorPrefix`, `variant.package`, `mounting.type`, `mounting.pinPitchMm`,
  `mounting.rowSpacingMm` and `physical.nominalBody` provide the package data.
* Some models are drawn "as inserted in a breadboard" (TO-92 leads formed to 2.54 mm, tactile switch
  legs at 7.62 x 5.08 mm). The datasheet PCB pattern is given in `physical.nominalBody` / notes; do not
  derive land patterns from the 3D anchors of those parts.

## Capability flags

Every catalog entry and definition carries `capabilities`:
`visualModel`, `physicalMetadata`, `electricalPins`, `simulationModel`, `schematicSymbol`, `pcbFootprint`.
Filter with `library.filterByCapabilities({ electricalPins: 'validated' })`.

## Tasks deferred to PC 1

See the list at the end of `COMPLETION_REPORT.md`.
