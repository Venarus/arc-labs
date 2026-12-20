# System dependency map (increments 2 and 3)

This map was written before any increment-2 code. It records which of the ten requested systems
share infrastructure, which parts of that infrastructure already exist in Arc Labs 0.12.0 +
increment 1, and the order in which the work is done. Every statement about existing code was
checked in the repository (paths are given); "missing" means a search of the sources found no
implementation.

Ground rules that every system keeps (from `ARCHITECTURE.md`):

- the core (`@notreda/core`, `ProjectSession`) is the only owner of the circuit and of undo;
  every change is a validated command;
- module packages never import each other; the application connects them through adapters
  (`apps/desktop/src/adapters`, `apps/desktop/src/integration`);
- the application works offline, sends no telemetry and its interface is Turkish first
  (English second).

## 1. The ten systems

| ID | System | What exists today | What is missing |
| --- | --- | --- | --- |
| S01 | 3D laboratory and visual assets | Three.js bench, GLB models of the 103 core parts, pin snapping, 3D wires (`packages/engine3d`) | Blender sources of the 1,690 expansion models (not in the repository; LFS objects absent), a 3D measurement probe |
| S02 | Component models and fidelity | 223 simulation models with `capability`, `fidelity`, `validation` (`packages/simulation/src/models`); datasheet-based driver and negative-regulator models and inventory statuses from increment 1 (`inventory/`) | Datasheet models for most expansion parts (1,093 bound / 485 unbound after increment 1) |
| S03 | Documentation output (schematic and board drawings) | Manufacturing package: Gerber X2, drill, BOM, pick-and-place (`packages/pcb-schematic/src/export/manufacturing.ts`); exporter registry (`context.exchange.registerExporter`) | Vector drawing (SVG) and PDF export of schematic and board |
| S04 | PCB routing | Autorouter and interactive routing session (`packages/pcb-schematic/src/autorouting/autorouter.ts`, `routing/routeSession.ts`), DRC, zones | Rip-up and reroute |
| S05 | Virtual instruments | Multimeter (DC/AC V/A, Ω, continuity, diode, frequency), oscilloscope with trigger and measurements, function generator with duty cycle, supply, logic analyzer (`apps/desktop/src/integration/simulation/workbench/instruments.tsx`) | Export of waveforms and plotted data |
| S06 | Microcontrollers and firmware | ATmega328P emulation with USART0 at byte level (`packages/simulation/src/microcontrollers`), `serialOutput` / `serialInput` component state, example firmware (`examples/firmware`) | Any serial-monitor user interface; the device keeps only the first 4,096 transmitted bytes; contract results drop strings over 240 characters (`resultTranslator.ts`); ESP32 / STM32 / RP2040 back-ends; C/Arduino compilation |
| S07 | Education and learning | Circuit library of 226 verified circuits (`education/`) | Exercises with automatic checking, learning progress |
| S08 | Workflow and UX | Toolbar, menus, keyboard shortcuts (`apps/desktop/src/renderer/app/actions.ts`) | Command palette, a catalogue of commands with labels and availability |
| S09 | Offline engineering assistant | — | Everything; it must never change the project without the user approving a preview of the change |
| S10 | Project lifecycle | Atomic save, backups, autosave and recovery snapshots, recent projects (`apps/desktop/src/main`) | Comparing two versions of a project, revision history, project reports |

## 2. Shared foundations

A foundation is infrastructure that more than one system needs. Building it once, in the layer
that owns the data, avoids parallel implementations that would disagree.

```
F4 simulation result surfaces ──► S05 waveform export
           (service layer)    └─► S06 serial monitor
F2 project comparison (core) ──► S10 compare / revisions
                              ├─► S09 change preview before approval
                              └─► S07 checking an exercise against its reference circuit
F1 command catalogue ─────────► S08 command palette
                              └─► S09 assistant actions (the same commands, the same checks)
F3 drawing export (SVG → PDF) ► S03, S10 reports, S07 worksheets
F5 model-fidelity metadata ───► S02, S09 (the assistant states the fidelity), S10 reports
F6 3D asset pipeline ─────────► S01            (blocked: source models missing)
F7 rip-up and reroute ────────► S04            (independent, inside pcb-schematic)
F8 MCU back-end interface ────► S06            (AVR exists; RP2040 feasible; ESP32/STM32 not)
F9 firmware toolchain ────────► S06, S07       (investigation only)
```

| ID | Foundation | Owner layer | Status before increment 2 | Consumers |
| --- | --- | --- | --- | --- |
| F1 | Command catalogue: every user command with id, label (tr/en), shortcut, availability check and run function | application shell (`renderer/app`) | Commands exist as plain functions in `actions.ts`; no metadata | S08, S09, menus |
| F2 | Semantic comparison of two projects (components, parameters, connections, nets, settings) | core (`packages/core`) | Missing; the core has commands, undo and validation | S10, S09, S07 |
| F3 | Drawing export: schematic/board as SVG, PDF through Electron `printToPDF` in the main process | pcb-schematic (drawing) + main process (PDF) | Missing; the main process already writes exports atomically (`projectExport` IPC) | S03, S10, S07 |
| F4 | Simulation result surfaces: per-run streams that are not electrical values (serial bytes) and access to the numeric data behind plots and instruments | simulation service (`integration/simulation/service.ts`) + engine state | Partial: `RunSnapshot.native` holds waveforms; serial bytes only reach the 3D/contract result as a string limited to 240 characters | S05, S06 |
| F5 | Model-fidelity metadata | simulation models + inventory | Partial (fields exist per model; inventory statuses from increment 1) | S02, S09, S10 |
| F6 | 3D asset pipeline | assets | Blocked by missing sources | S01 |
| F7 | Rip-up and reroute | pcb-schematic autorouter | Missing | S04 |
| F8 | MCU back-end interface | simulation (digital kernel device) | One back-end (avr8js) | S06 |
| F9 | Firmware toolchain | — | Assembler only (`avrAssembler.ts`) | S06, S07 |

## 3. Independent work

These items need no foundation and can be done in any order: S04 rip-up (inside
`pcb-schematic`), S02 datasheet models (inside `simulation` + `components`), the 3D measurement
probe of S01 (inside `engine3d`, reading values the simulation already reports).

## 4. Order of work

1. **Increment 2** — F4 and its two consumers, then F2 and its first consumer:
   - F4: the ATmega328P keeps the most recent bytes and counts every transmitted byte; the device
     reports the baud rate the firmware configured and the receive queue; the simulation service
     keeps a bounded serial log per board for the run (not limited to 240 characters) and offers
     `sendSerial`.
   - S06: serial-monitor tab in the simulation workspace (receive, send with line ending,
     text/HEX view, timestamps, clear, save, baud-rate check); example firmware that uses the
     serial port.
   - S05: CSV export of the oscilloscope capture and of the plotted analysis data.
   - F2: `compareProjects` in the core with unit tests.
   - S10: "Compare with a project file" in the application, using F2.
2. **Increment 3** — F1 (command catalogue) and S08 (command palette); F3 (SVG/PDF export) and S03.
3. **Later** — F7/S04 rip-up; S07 exercises on top of F2; S09 assistant on top of F1 + F2 (only
   with an offline model the user installs; no network); F8 RP2040 back-end (rp2040js, MIT) after
   a licence and size review; F6 when the 3D sources are available.

## 5. What cannot be done in this repository, and why

- **3D models of the expansion parts (S01/F6)**: the Blender sources and the original
  287 MB expansion package are not part of the received archive; the Git LFS objects were not
  included. Generating models without sources would be invention.
- **ESP32 / STM32 emulation (F8)**: no offline JavaScript emulator with a compatible licence
  exists; QEMU would be a native dependency outside the sandboxed renderer.
- **C/Arduino compilation (F9)**: avr-gcc is a native GPL toolchain of about 100 MB; bundling it
  is a packaging decision for the owner, not an implementation detail.
- **An assistant that "understands" circuits (S09)** needs a local language model the user
  chooses; the application must not download one or send data out.

## 6. Status after increment 2

| Item | Status | Where |
| --- | --- | --- |
| F4 simulation result surfaces | Done: ring buffer + transmitted-byte counter and port configuration in the ATmega328P; per-run serial log in the simulation service (not limited to 240 characters); ADC sample-and-hold timing corrected on the way | `packages/simulation/src/microcontrollers`, `apps/desktop/src/integration/simulation/serialLog.ts`, `service.ts` |
| S06 serial monitor | Done: Serial Port tab, three serial example programs | `workbench/serial.tsx`, `examples/firmware/serial-*.asm` |
| S05 waveform export | Done: CSV of the oscilloscope capture and of the plotted series | `waveformExport.ts`, `instruments.tsx`, `panels.tsx` |
| F2 project comparison | Done: `compareProjects`, `sameCircuit`, `ProjectSession.getSavedDocument` | `packages/core/src/core/project/compare.ts` |
| S10 compare | Done: File menu entries, comparison dialog, text report, read-only file IPC | `renderer/dialogs/CompareDialog.tsx`, `renderer/app/compareReport.ts`, `main/ipc.ts` |
| F1 command catalogue, S08 palette | Next (increment 3) | — |
| F3 SVG/PDF drawing export, S03 | Next (increment 3) | — |

## 7. Status after increment 3

| Item | Status | Where |
| --- | --- | --- |
| F1 command catalogue | Done: providers that produce the commands for the current state and language; search and ranking in a pure module | `apps/desktop/src/renderer/app/commandCatalogue.ts`, `commands.ts` |
| S08 command palette | Done: Ctrl+K palette, context menus of the project explorer and of the library, workspace layouts (four presets, eight saved), explorer filter, selection back / forward, Ctrl+F | `renderer/dialogs/CommandPalette.tsx`, `renderer/ui/ContextMenu.tsx`, `renderer/app/selectionTrail.ts`, `renderer/shell/LeftPanel.tsx` |
| F3 drawing export (SVG → PDF) | Done: `SvgCanvas` that the editors' renderers draw into; pages with frame, title block, scale; PDF printed by the main process in a hidden window without script | `packages/pcb-schematic/src/export/drawing/`, `apps/desktop/src/main/services/drawingPdf.ts`, `printDocument.ts` |
| S03 schematic and board drawings | Done: export dialog with preview, schematic sheets, board layers, mirrored view, drill table, black-and-white print with solid, fresh zone fills | `renderer/dialogs/DrawingExportDialog.tsx`, `integration/eda/service.ts` |
| S10 revision history | First part: summaries of the simulation runs per project, kept in the profile, compared and exported. Revisions of the project itself and project reports are not started | `packages/core/src/core/simulation/history.ts`, `main/services/simulationHistoryStore.ts`, `renderer/shell/SimulationHistory.tsx` |
| S09 assistant (consumer of F1 + F2) | Not started; the catalogue is the list of actions it would be allowed to run, each with the checks of the application | — |
| Commands of the editors (S08 follow-up) | Not started: the tools inside the schematic and board editors and the tabs of the simulation workbench are not in the catalogue; they need a command interface of `@notreda/pcb-schematic` in the module contract | — |

Next, in the order of §4: F7 / S04 rip-up and reroute; S07 exercises on F2 (worksheets on F3); project report (S10) on
F3 + F5; F8 after the licence review. Blocked items of §5 are unchanged.
