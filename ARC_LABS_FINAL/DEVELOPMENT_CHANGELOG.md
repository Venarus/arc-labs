# DEVELOPMENT_CHANGELOG — Engineering development programme

Unreleased development after Arc Labs 0.12.0. Nothing here has been packaged, installed or distributed;
the version number stays 0.12.0 until a release is approved. Audit and plan: [DEVELOPMENT_AUDIT.md](DEVELOPMENT_AUDIT.md).
Component status: [inventory/INVENTORY_SUMMARY.md](inventory/INVENTORY_SUMMARY.md).

## Increment 2 — dependency map, serial port, CSV export, project comparison (20 December 2026)

Local Git: `increment-1` → `8cd08b2` (serial port, ADC timing, CSV export) → `a70a9d0` (project comparison) → this
increment. Plan and order of work: [docs/development/SYSTEM_DEPENDENCY_MAP.md](docs/development/SYSTEM_DEPENDENCY_MAP.md)
(ten systems S01–S10, foundations F1–F9; this increment delivers F4 → S06 + S05 and F2 → S10).

### Simulation engine (`packages/simulation`)
- **USART0 for a serial monitor** (`microcontrollers/atmega328p.ts`, `boards.ts`): the transmitted bytes are kept in a
  ring buffer (`ByteHistory`, last 4,096 bytes; before: the first 4,096, then nothing) and every byte is counted
  (`serialBytes` is now the total, equal to the old value below 4,096). `serialConfig()` reads UBRR0, U2X0, UCSR0B and
  UCSR0C (datasheet formulas, 12-bit UBRR); the board reports `serialBaud`, `serialFormat` ("8N1"), `serialMode`,
  `serialReceiver`, `serialPending`, and bounds the receive queue at 4,096 bytes (`serialInputDropped`).
- **ADC sample-and-hold timing** (`atmega328p.ts`, `sampleAtHold`): avr8js sampled the input at the instant ADSC was
  written; the ATmega328P samples 13.5 ADC clocks after the start of the first conversion and 1.5 after the start of
  later ones. Found because the first reading of `serial-adc` was 0: a conversion started in the first instructions
  after reset read the not yet settled start of the run. Model catalogue regenerated (board limitation text).

### Application (`apps/desktop`)
- **Serial log per run** (`integration/simulation/serialLog.ts`, `service.ts`): the service takes over only the bytes
  that are new since the previous report (lost bytes are counted, never invented), decodes UTF-8 across reports,
  marks restarts of a live run, keeps at most 64 KB / 4,096 entries per board; `sendSerial` / `clearSerial`.
- **Serial Port tab** (`workbench/serial.tsx`): output in text or hexadecimal, timestamps, auto-scroll, line ending,
  history, save log; firmware rate and frame format with a bit-rate check against the ATmega328P datasheet limits for
  8-bit frames (±2.0 % recommended, +4.58 % / −4.54 % maximum). Monitor rate and line ending are stored in the project
  (`instruments.serialMonitor`).
- **CSV export** (`integration/simulation/waveformExport.ts`): oscilloscope capture and plotted series, RFC 4180,
  shortest round-trip numbers, ASCII headers.
- **Project comparison** (`packages/core/src/core/project/compare.ts`, `renderer/dialogs/CompareDialog.tsx`,
  `renderer/app/compareReport.ts`): File › Compare with Saved Version / Compare with Project File…; the file is read
  through a new read-only IPC call (`project.readForCompare`, project files only) and never opened.
- **Examples**: `serial-hello`, `serial-echo`, `serial-adc` (original AVR assembly; 11 → 14 programs). The 226 library
  circuits were regenerated: each gains the default `serialMonitor` setting; all 993 checked values still verify.

### Tests
- New: `packages/simulation/tests/mcu/serial.test.ts` (8), `adc-timing.test.ts` (2), `packages/core/tests/unit/compare.test.ts`
  (8), `tests/unit/serial-log.test.ts` (16), `tests/unit/waveform-export.test.ts` (6),
  `tests/integration/serial-monitor.test.ts` (2), `tests/integration/project-compare.test.ts` (4),
  `tests/accuracy/serial-mcu.test.ts` (2), e2e `22-serial-and-export` (2), `23-project-compare` (2).
- Refactor: the loopback transport of the service tests moved to `tests/support/serviceHarness.ts` (shared, unchanged).
- Results on this computer: typecheck clean; unit + integration 2,329 / 2,329 (was 2,281); end-to-end 130 / 130 (was 126; 508.7 s); TEST_REPORT.md 2,459 passed in 179 files;
  ACCURACY_REPORT.md 419 / 419 (two new comparisons: the firmware bit rate and the first ADC code of `serial-adc`);
  circuits:check, inventory:check, firmware:check, assets:check, expansions:check up to date.

### Not done in this increment
- F1 command catalogue + S08 command palette, F3 SVG/PDF drawing export + S03: planned for increment 3.
- ESP32 / STM32 emulation, C/Arduino compilation, 3D sources of the expansion models: blocked (map §5).

## Increment 1 — audit, inventory, motor drivers, negative regulators (20 December 2026)

Local Git: `baseline-0.12.0` (code as received) → `f09fc16` (baseline test run) → `b0c9e41` (inventory) → this increment.

### Audit and inventory
- Baseline reproduced on this computer: 2,376 / 2,376 tests (DEVELOPMENT_AUDIT.md §1).
- `scripts/generate-inventory.mjs` (`npm run inventory`, `npm run inventory:check`): one evidence-based record per
  component (1,793) with pins, positions, verification levels, covering suites, status and gaps; review ledger
  `inventory/component-reviews.json`; rules in `inventory/README.md`.

### Simulation engine
- **New element** `HalfBridgeOutput` (`packages/simulation/src/models/elements/driver.ts`): one push-pull driver
  channel - datasheet function table with a discrete state (`dcStateUpdate` / `checkEvent` / `commit`, the 555's
  proven pattern), unidirectional source and sink stages (V0 + R·I, 5 mV knee smoothing), state-weighted quiescent
  currents, transition ramp.
- **New models** (`packages/simulation/src/models/library/drivers.ts`):
  - `l293d` - TI SLRS008D: V_OH/V_OL at 0.6 A, internal clamp diodes fitted to V_OKH/V_OKL, I_CC1/I_CC2 per state,
    t_TLH/t_THL, four internally joined ground pins, ratings 600 mA / 36 V / 7 V inputs, VCC1 range warning.
  - `l298` (aliases `l298n`, `l298hn`, `l298p`) - ST DS0218 Rev 5: saturation lines through the 1 A and 2 A typical
    values, load current through SENSE A/B, I_S/I_SS per state, 2 A / 46 V / 7 V ratings, sense-voltage warning,
    no clamp diodes (as the real part).
- **Negative regulators** (`packages/simulation/src/models/library/families.ts`): `negative-linear-regulator`
  (ST L79 / L79L values) and `negative-adjustable-regulator` (TI LM337 values), built on the existing
  `RailLimitedSource` with a new `polarity: -1` option (mirror: residual currents change sign, Jacobian unchanged;
  the default path is unchanged for every existing model).
- Placeholder `l298n` (aliases `l293d`, `motor-driver`) removed. Model catalog: 220 → 223 models (183 validated-simplified,
  16 placeholders); regenerated with `npm run catalog -w @notreda/simulation`.

### Component library
- Part-specific rules in `packages/components/src/expansions/families.ts`: L293D and L298N (by part number AND the
  complete set of pin names), L79xx / L79Lxx / LM337. A derivation now states where its values come from
  (`partData: 'package' | 'datasheet'`); datasheet-based bindings carry a note naming the document and saying
  whether the pin table was compared. SN754410, DRV8833, L9110S, TB6612FNG and the L298N module stay unbound.
- `loadExpansionPackages` exposes `partData`; the support matrix writes `simulation.partData = "datasheet"` and
  `support.simulationData = "datasheet"` for these parts.
- Library panel (`apps/desktop/src/integration/components/capabilities.ts`, core locales): such a part shows
  "parçaya özgü doğrulanmış model; değerler üretici veri sayfasından" instead of the family note that would now be false.
- Simulated components 1,168 → **1,173**; not simulated 505 → **500**.

### Reviews recorded (inventory/component-reviews.json)
| Component | Pin mapping | Electrical data | Status (reached) |
| --- | --- | --- | --- |
| ntc.pwr.l293d.dip-16 | verified (TI SLRS008D §5) | verified | IN_PROGRESS (DATASHEET_VERIFIED) |
| ntc.pwr.l298n.multiwatt-15 | verified (ST DS0218 Table 3) | verified | IN_PROGRESS (DATASHEET_VERIFIED) |
| ntc.pwr.lm337.to-220 | verified (TI SLVS047L) | verified | IN_PROGRESS (DATASHEET_VERIFIED) |
| ntc.pwr.l79xx.to-220 | not verified (pin figure is an image) | verified | IN_PROGRESS (INTEGRATION_TESTED) |
| ntc.pwr.l79lxx.to-92 | not verified (pin figure is an image) | verified | IN_PROGRESS (INTEGRATION_TESTED) |

### Tests
New: `packages/simulation/tests/models/drivers.test.ts` (18), `negative-regulators.test.ts` (6),
`packages/components/tests/families.test.ts` (+3), four family reference circuits in
`tests/support/family-circuits/analog.ts` (L293D, L298, both negative regulators; every bound part).
Expected values come from the datasheets or closed-form solutions, never from the model code.

Deliberately changed expectations (the number changed because the behaviour changed, each with its reason in the test):
`packages/components/tests/families.test.ts` (1,088/490 → 1,093/485; LM337 now bound to its negative model; derived-note
check now requires the datasheet note for datasheet bindings), `tests/integration/expansion-simulation.test.ts`
(1,088/490/138 models → 1,093/485/142), `tests/integration/expansion-library.test.ts` (capability tally),
`tests/integration/expansion-simulation-analog.test.ts` (part counts of the four new models),
`tests/e2e/product/06-product-shell.test.mjs` (SİM filter 1,288 → 1,293). No test was deleted or skipped.

| Run (this computer) | Result |
| --- | --- |
| `npm run typecheck` | passes |
| `npm run test` | **2,281 / 2,281** (core 123, engine3d 500, components 77, simulation 810, pcb-schematic 324, desktop 45, cross-module 402) |
| `npm run test:e2e` | **126 / 126** (420 s) |
| `npm run circuits:check` | 226 circuits, 993 values, up to date |
| Total | **2,407 / 2,407** |

Visual evidence produced by the engine: `docs/development/driver-evidence.png` (script `docs/development/driver-evidence.mjs`).

### Not done in this increment (see DEVELOPMENT_AUDIT.md §6)
3D model work (no Blender source exists for expansion parts), binding the existing datasheet-verified `l293d` symbol,
SN754410 / DRV8833 / TB6612FNG / stepper drivers / dual-transistor packages / 4-digit displays, router rip-up and
reroute, new educational circuits.
