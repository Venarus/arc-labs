# DEVELOPMENT_CHANGELOG — Engineering development programme

Unreleased development after Arc Labs 0.12.0. Nothing here has been packaged, installed or distributed;
the version number stays 0.12.0 until a release is approved. Audit and plan: [DEVELOPMENT_AUDIT.md](DEVELOPMENT_AUDIT.md).
Component status: [inventory/INVENTORY_SUMMARY.md](inventory/INVENTORY_SUMMARY.md).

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
