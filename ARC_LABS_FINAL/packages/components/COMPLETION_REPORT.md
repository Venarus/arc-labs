# Completion report — NOTREDA Labs PC 3/5 (`@notreda/components`)

Generated 2026-12-02 13:33 UTC by `scripts/build_reports.py` from the artefacts in this folder.

> **Türkçe özet.** Hedeflenen 100 bileşen tipinin 100 tanesi Blender'da üretildi ve GLB olarak dışa
> aktarıldı; 100 tanesinin geometrisi metadata ile otomatik olarak doğrulandı. Pin
> eşlemelerinin 100 tanesi "doğrulandı" (52 tanesi üretici belgesi doğrudan
> okunarak, 12 tanesi kaynakla çapraz doğrulanarak, 36 tanesi tasarım gereği),
> 0 tanesi "yapısal olarak doğrulandı" ve 0 tanesi "doğrulama gerekli" olarak
> işaretlendi. Benzetim modeli, şematik sembol ve PCB ayak izi yalnızca referans adlarıdır; bunlar PC 4 ve
> PC 5'in işidir.

## Result against the target

| Item | Value |
| --- | --- |
| Total target | 100 component types |
| Component types specified | 100 |
| Generated (editable `.blend` source saved) | 100 |
| Successfully exported GLB models | 100 |
| Thumbnails rendered (CPU) | 100 |
| Physically validated (GLB geometry = metadata, automated) | 100 |
| Electrical pin mappings **validated** | 100 (52 read directly in the manufacturer document, 12 cross-checked through web research, 36 by construction) |
| Electrical pin mappings structure-validated only | 0 |
| Electrical pin mappings requiring validation | 0 |
| Incomplete components (not generated / failed validation) | 0 |
| Extra parts outside the 100 | 2 stand-alone jumper connector ends (`assets/connectors/`) |
| Electrical pins / physical connection points | 1087 / 2484 |

"Physically validated" means: the exported GLB loads, is in metres with +Y up, its bounding box equals
the metadata within 0.06 mm, every anchor node sits at its metadata position within
0.01 mm and touches real geometry. It does **not** mean that every nominal dimension was
compared with a manufacturer drawing; that is recorded separately:

| Dimension basis | Components |
| --- | --- |
| Read directly in the cited manufacturer document | 34 |
| Cross-checked through web research that cited the document | 35 |
| From the cited document by engineering knowledge (not re-read) | 19 |
| Generic nominal dimensions (no single manufacturer) | 12 |

### Pin maps read directly in the manufacturer document (52)

The document was opened in this session and the pin table or the package drawing was read and compared
with the model.

`board-arduino-leonardo`, `board-arduino-mega-2560`, `board-arduino-micro`, `board-arduino-nano`, `board-arduino-uno-r3`, `board-esp32-devkitc`, `board-esp8266-nodemcu`, `board-raspberry-pi-pico`, `board-raspberry-pi-pico-w`, `board-stm32-nucleo-f401re`, `breadboard-full-830`, `breadboard-half-400`, `bridge-rectifier-db107`, `button-tactile-6mm`, `capacitor-tantalum-radial`, `display-7segment-056`, `display-lcd-1602`, `encoder-rotary-ec11`, `ic-74hc00-dip14`, `ic-74hc04-dip14`, `ic-74hc08-dip14`, `ic-74hc32-dip14`, `ic-74hc595-dip16`, `ic-74hc74-dip14`, `ic-74hc86-dip14`, `ic-cd4017-dip16`, `ic-lm324-dip14`, `ic-lm358-dip8`, `ic-lm386-dip8`, `ic-lm393-dip8`, `ic-lm741-dip8`, `ic-ne555-dip8`, `ic-uln2003a-dip16`, `jfet-n-2n5457`, `led-rgb-5mm`, `motor-stepper-28byj48`, `optocoupler-pc817`, `photodiode-bpw34`, `potentiometer-rotary-9mm`, `relay-spdt-5v`, `resistor-network-sip9`, `sensor-dht11`, `sensor-dht22`, `sensor-ds18b20`, `sensor-hall-a3144`, `sensor-hc-sr04`, `sensor-ir-receiver-tsop38238`, `sensor-lm35`, `sensor-tmp36`, `transistor-npn-2n3904`, `transistor-pnp-2n3906`, `trimmer-pot-3362p`

### Pin maps cross-checked through web research (12)

A web research query returned the mapping together with a citation of the manufacturer document; the
document itself was not opened first-hand.

`battery-9v`, `battery-coin-cr2032`, `display-oled-ssd1306`, `mosfet-n-irlz44n`, `mosfet-p-irf9540n`, `motor-servo-sg90`, `scr-bt151`, `sensor-bmp280-breakout`, `sensor-mpu6050-breakout`, `sensor-pir-hc-sr501`, `sensor-soil-moisture-capacitive`, `triac-bt136`

### Pin maps defined by construction (36)

`battery-aa`, `battery-holder-2aa`, `breadboard-mini-170`, `buzzer-active`, `buzzer-piezo-passive`, `capacitor-ceramic-disc`, `capacitor-electrolytic-radial`, `capacitor-film-box`, `capacitor-mlcc-0805`, `capacitor-variable-trimmer`, `choke-common-mode`, `diode-rectifier-1n4007`, `diode-schottky-1n5819`, `diode-signal-1n4148`, `diode-tvs-p6ke6v8a`, `diode-zener-1n4733a`, `inductor-axial`, `inductor-radial`, `inductor-smd-power`, `jumper-wire-ff`, `jumper-wire-mf`, `jumper-wire-mm`, `led-5mm`, `motor-dc-130`, `photoresistor-gl5528`, `pin-header-1x40`, `power-supply-lab`, `resistor-axial`, `resistor-smd-0805`, `switch-dip-4`, `switch-reed`, `switch-rocker-spst`, `switch-slide-spdt`, `switch-toggle-spdt`, `thermistor-ntc-10k`, `thermistor-ptc`

### Structure-validated only — compiled from the cited datasheet, not independently re-read (0)

—

### Requires validation (0)

—

## Actual resource usage

| Measure | Value |
| --- | --- |
| Hardware | 12th Gen Intel(R) Core(TM) i5-12400, 6 cores / 12 threads, 7506 MB RAM, Intel(R) UHD Graphics 730, Microsoft Windows 10 Pro |
| Full generation run (102 parts incl. thumbnails) | 496.88 s wall time, 14 sequential worker batches |
| Validation + catalog build | 71.38 s |
| Peak Blender worker memory (working set) | 432.5 MB (limit target 3072 MB) |
| Free RAM when the run started | 1677 MB |
| Triangles (all models) | 127,223 (36 to 22778 per component) |
| Textures | 0 |
| **Total runtime library size** | **12.70 MB** (GLB 3.94 MB, thumbnails 6.83 MB, metadata 1.50 MB) |
| Editable Blender sources | 11.05 MB |
| Three.js parse time, all 100 GLB | 218.52 ms (mean 2.19 ms) |

Details: `PERFORMANCE_REPORT.md`.

## Hardware limitations and how they were handled

* No dedicated GPU: all thumbnails rendered with Cycles on the CPU; no CUDA/OptiX; one render at a time.
* 8 GB RAM, about 1677 MB free during the run (other applications were open): one background worker,
  small adaptive batches, a fresh process per batch, scene reset between components.
* Nothing had to be deferred because of the hardware. Only application-level GPU profiling is deferred.

## Dependency versions

| Package | Version | Licence |
| --- | --- | --- |
| @types/node | 26.6.11 | MIT |
| @types/react | 19.3.3 | MIT |
| @types/react-dom | 19.3.0 | MIT |
| @types/three | 0.187.0 | MIT |
| @vitejs/plugin-react | 6.3.1 | MIT |
| ajv | 8.20.0 | MIT |
| react | 19.3.1 | MIT |
| react-dom | 19.3.1 | MIT |
| three | 0.187.0 | MIT |
| typescript | 7.0.2 | Apache-2.0 |
| vite | 8.4.1 | MIT |
| vitest | 5.1.2 | MIT |

Tools: Blender 5.3.0 (bundled Python 3.13), Node.js 24.23.0 (portable, not installed
system-wide), npm 11.21.3. Exact versions of all packages are pinned in `package-lock.json`.

## Known issues and limitations

* Verification depth differs per component and is recorded in the metadata: `datasheet-read` (document
  opened and read here), `web-crosscheck` (web research that cited the document) or `by-construction`.
  Reading the documents first-hand uncovered one wrong pin map (NO and NC of the relay were swapped), two
  wrong connector positions (the Nucleo's ST morpho columns were 2.54 mm too far inboard and the Mega
  2560's 2 x 18 header one pitch too low), the wrong far-edge profile of the Uno, Leonardo and Mega
  outline, the swapped `+` / `-` rail rows of the breadboards and several wrong body dimensions or part
  positions (BPW34, TSOP38238, 9 mm potentiometer, encoder, 3362P trimmer, 1602 LCD bezel, the LEDs of the
  Pico, ESP32 and Arduino boards, the NodeMCU module overhang); all were corrected and are listed in
  `PIN_MAPPING_GUIDE.md`. The same first-hand reading has not been done for the
  12 `web-crosscheck` pin maps: their manufacturer sites refused scripted downloads
  (Infineon, WeEn, Energizer) or the part is a generic module without a manufacturer document.
* The ICSP headers of the five AVR boards are exposed as connection points; numbering and orientation
  come from the official pinout documents and the pad positions from the official board files. The
  ATmega16U2 programming header of the Uno and Mega and the SWD pads of the Pico are drawn but not
  exposed.
* Parts drawn on development boards (ICs, passives, LEDs, buttons) are simplified package shapes. On the
  five Arduino boards they sit at the positions of the official board files, on the ESP32, NodeMCU,
  Pico and Nucleo boards within about 0.5 mm of the official drawings or photos, where the smallest
  passives are only partly drawn. Silk-screen texts are indicative, not copies of the artwork.
* The Arduino Nano is modelled in the revision of the official board file (V3.3: QFN microcontroller on
  top, FT232RL underneath). Older Nano 3.0 boards and clones (TQFP microcontroller, CH340 bridge) have
  the same outline and pin rows but a different part layout.
* Generic modules without a manufacturer datasheet (HC-SR501, 0.96" OLED, soil-moisture sensor, HC-SR04
  clones) are sold in several variants. The modelled variant is named in the metadata notes; the
  silkscreen of a physical board must be checked before wiring real hardware.
* Several parts are modelled "as inserted in a breadboard" (TO-92 leads formed to 2.54 mm, tactile switch
  legs at 7.62 x 5.08 mm); datasheet PCB patterns are given in the metadata.
* Generic parts (ceramic disc, trimmer capacitor, PTC, common-mode choke, reed switch, 2xAA holder, bench
  supply, jumper wires...) use nominal dimensions and are labelled `nominal-generic`.
* No simulation model, schematic symbol or PCB footprint exists in this module; all three are stable
  reference names with status `reference-only`, and `pcb.footprintVerified` is `false` everywhere.
* Thumbnails are simple orthographic CPU renders, not marketing-quality images.
* The viewer was verified in headless Chrome only; it is a development tool, not the final UI.
* Parameter values marked `generic-default` are typical starting values, not manufacturer guarantees.

## Licence compliance

Original geometry only; no third-party models, textures or CAD data included; no datasheets
redistributed; no logos; no telemetry; no runtime network access; no licence chosen for NOTREDA Labs.
The official Arduino board files (CC BY-SA 4.0) were consulted for positions only and are not included;
see the note in `LICENSE_NOTICES.md`. Dependency licences: `LICENSE_NOTICES.md`. Asset list:
`ASSET_PROVENANCE.json`.

## Build instructions

```bash
npm ci
npm run check        # typecheck + library build + tests + viewer build
npm run viewer:dev   # http://127.0.0.1:5173
```

## Generation instructions

```bash
python scripts/generate_library.py            # resumable; --force, --only, --category, --no-thumbnails
python scripts/validate_assets.py
python scripts/build_catalog.py
python scripts/build_reports.py
```

Details: `BLENDER_GENERATION_GUIDE.md`. Public API: `API_REFERENCE.md`. Integration: `INTEGRATION_GUIDE.md`,
`SHARED_CONTRACT.md`, `ASSET_FORMAT.md`, `PIN_MAPPING_GUIDE.md`.

## Integration requirements

* Node.js 22.12+ for building; no runtime dependencies in the library.
* Ship `COMPONENT_CATALOG.json` and `assets/` with the application; Blender is not needed at runtime.
* A glTF loader with `EXT_mesh_gpu_instancing` support (Three.js `GLTFLoader` has it) or regenerate the
  breadboards with `--no-instancing`.
* Confirm or replace the assumed shared types (`SHARED_CONTRACT.md`).

## Tasks deferred to PC 1

1. Replace the assumed shared interfaces with the authoritative ones and re-run `npm run check`.
2. Verify the adapters against `@notreda/core`, `@notreda/engine3d`, `@notreda/simulation` and
   `@notreda/pcb-schematic` (none was available here).
3. First-hand review of the 12 `web-crosscheck` pin maps against their cited documents
   (the 52 `datasheet-read` ones were read here).
4. Expose the Pico SWD pads and the ATmega16U2 header of the Uno/Mega if the application needs them.
5. Measure frame rate, GPU memory and load time in the packaged Electron application.
6. Decide the project licence and add the corresponding notices; have the note on the Arduino board
   files in `LICENSE_NOTICES.md` reviewed.
7. Optional: run the Khronos glTF-Validator in the integration pipeline; higher-quality thumbnails on a
   machine with a dedicated GPU.
