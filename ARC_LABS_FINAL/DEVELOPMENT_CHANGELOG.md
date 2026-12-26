# DEVELOPMENT_CHANGELOG — Engineering development programme

Development after Arc Labs 0.12.0. Increments 1 to 4 are released together as version **0.13.0**, increment 5 as **0.14.0** (24 December 2026),
increment 6 as **0.15.0** (26 December 2026).
Audit and plan: [DEVELOPMENT_AUDIT.md](DEVELOPMENT_AUDIT.md).
Component status: [inventory/INVENTORY_SUMMARY.md](inventory/INVENTORY_SUMMARY.md).

## Increment 6 — tools, live bench, real boards, sharing (version 0.15.0, 26 December 2026)

### Tools framework (`apps/desktop/src/renderer/tools`)
- `registry.tsx` is the one table of all tools; the tools button, the menu and the command palette list it. A tool is a card beside the bench
  (`BenchCard.tsx`) or a function. `anytime` works on the start page, `desktopOnly` is left out of the browser version. Texts stand next to
  their translation (`say.ts`, `useTexts`).
- What a tool computes lies in `apps/desktop/src/integration/*` without interface code, so node tests can import it.

### Schematic and PCB
- The simple view of both editors is a surface of its own over the same document (`packages/pcb-schematic/src/ui`): sheet, picker and parts list
  after Proteus, probes stored in the project, the running circuit on the sheet (`integration/eda/liveSchematic.ts`), four steps for the board.
- `export/kicad`: schematic, board, symbol library and footprints as a KiCad 7+ project; checked with KiCad itself (`npm run verify:kicad`).

### Running circuit
- `benchEffects`, `strain`, `damage`, `recorder` (current arrows, temperature estimate, burnt parts, time line), `debugging` + `DebugPanel`
  (breakpoints in the sketch VM), `serialPlot`, `ProtocolPanel`, `MemoryGauge`, `advisor` (findings with an edit that was tried on a copy),
  `tolerance`, `batteryLife`, `faults` (runs in a worker of their own: `headless.ts`).
- Live PWM several times faster; real PWM frequencies of the AVR boards.

### Programs
- MicroPython interpreter with `machine`, `network` and the usual drivers; blocks (`integration/blocks`); virtual network
  (`integration/network`, scheme `arcweb`, answered by the simulation); all Arduino circuits of the library carry source.

### Real boards (`integration/board`, `main/services/{arduinoTools,serialPorts}.ts`)
- `arduino-cli` of an installed Arduino IDE compiles; STK500 for HEX files, raw REPL for MicroPython; the digital twin wraps the program of the
  user and reports its pins. Protocols are written against `link.ts` and tested with an imitated board. **Not tried on a physical board.**

### Assistant (`integration/assistant`, `main/services/assistant.ts`)
- Rules turn a sentence into parts, nets and a program. A language model is optional, off by default, and never edits the project: its answer is
  a small JSON form that is checked against the library and the compiler.

### Own parts (`integration/ownParts`)
- A form becomes a definition, a GLB body, a land pattern and a binding to the model `own-part`.

### Sharing (`core/project/shareCode.ts`, `integration/{gallery,collab}`, `src/web`)
- The whole project is in the link after `#`. The browser version is the same renderer over `src/web/bridge.ts` (`npm run build:web`, published by
  `.github/workflows/pages.yml`). The gallery reads issues with the label `galeri`. Working together sends value-level changes over an
  encrypted TCP line; `ProjectSession.merge` keeps undo to one's own steps.

### Data sheets (`tests/accuracy/datasheet.test.ts`, `docs/PARCA_DOGRULAMA.md`)
- 56 measurements of library parts in the circuits of their data sheets. Corrected: NE555 supply current and output, CD4511, ULN2003A, LM393,
  LM358, LM324, LM741, 74HC14, delays of the CD4000 and 74HC parts, IRF9540N, BT136.

### English circuit library (`education/translations/en.json`)
- Titles, texts, labels, formulas and values of all 226 circuits; `tests/integration/circuit-translations.test.ts` fails when a text is missing, has
  other numbers or still has Turkish in it.

### Installer (`scripts/verify-installer.mjs`, `.github/workflows/kurulum.yml`)
- Installs, starts, updates and removes the published setup program on clean Windows Server 2025 and 2022 machines. The signing chain was run with
  a throw-away certificate; the released files are unsigned (`docs/IMZALAMA.md`).

### Tests
- End-to-end tests 30 to 43; unit and integration tests next to every part above.

### Limits of this increment
- `KNOWN_LIMITATIONS.md` §9.

## Increment 5 — a simple view of the interface (version 0.14.0, 24 December 2026)

- **Setting `ui.mode`** (`simple` | `full`, default `simple`) and `ui.hints` in `packages/core/src/shared/settings.ts`. Files of earlier versions
  start in the simple view. `useSimpleView()` (`app/hooks.ts`) and `isSimpleView()` (`app/stores.ts`) read it, `setViewMode()` changes it.
- **Shell**: `ViewModeSwitch` and the problem indicator in the status bar, `StartGuide.tsx` (start card, next step), picture list of the most used
  parts (`app/quickParts.ts`), properties as a floating card (`PropertiesPanel floating`), message panel only while it is open.
- **Rules without interface code**: `app/nextStep.ts` (what a new circuit needs next), `app/placement.ts` (placing parts and starters, one undo step).
- **Workbench**: one menu for the five instruments, analysis settings on request, no second run button, the code tab only with a board or a memory.
- **Problems are counted for the circuit as it is**: `projectMark` / `runMark` in the diagnostics store leave out earlier projects and earlier runs.
- Type sizes and secondary text colours in `tokens.css` are larger and lighter in both views; cards of the Screens tab keep their own height.
- **Tests**: `tests/e2e/product/29-simple-view.test.mjs` (8), `apps/desktop/tests/unit/simple-view.test.ts` (5). The other end-to-end tests start in the
  detailed view (`launchApp`, option `view`), so every control of it stays covered.

## Increment 4 — every part simulated, programs in the application, live screens (version 0.13.0, 24 December 2026)

### Simulation engine (`packages/simulation`)
- **All 1,690 parts of the expansion package are bound** (1,577 to a model, 113 conductors; 433 distinct models), the core library has
  95 models and 8 conductors. The catalogue grew to 503 models. `PLACEHOLDER_MODELS` is gone: nothing is registered without behaviour.
- **Chip models** are written with a small DSL (`models/library/part.ts`): pins with their kind, supply, environment, parameters, limits and
  a program over `ChipIo`. Bus protocols are shared (`digital/protocols`: I²C, SPI, 1-Wire, UART, CAN, addressable LEDs). When both ends
  of a bus are registered and powered, bytes are handed over directly; the waveform is drawn while it is observed or within a budget.
- **Sketches** (`src/sketch`): lexer, preprocessor, parser, compiler and a virtual machine for Arduino C++; board profiles
  (`profiles.ts`), the Arduino core (`core.ts`, `arduino.ts`) and libraries (`libraries/`). Errors carry line and column and are Turkish.
  Uno and Nano still run HEX files on the emulated ATmega328P.
- Displays report their picture (`ScreenImage`), digits their segments; `RunSnapshot.visuals` carries them to the application.
- **Loose pins**: a node without a path to ground gets a weak tie after a singular solve and is reported as `CONN_LOOSE_NODE` with the
  pin; about 280 parts with an open supply pin used to stop the whole run (`NUMERICAL_METHODS.md`).

### Bugs found and fixed in the engine
- HD44780 with four rows; gain network of the LM386; Nano without a wire on 5V; reversed address pins (DS1621, LM75A, PCF8591, ADC0809);
  BMP280 P1 calibration; I²C repeated start; false start/stop conditions of the TM1637; charge termination of LTC4054 / MCP73831 / TP4056.
- A released output pulled its line low before driving 1; a chip pin did not read back its own output; solver cycling on current-limited
  sources; trapezoidal ringing on current-driven inductors and capacitors; gate drivers undefined in mid-transition.
- Pin aliases and misspelt model pins silently opened a floating node (`netlist/builder.ts`).
- Sketches: names like `any`, `handle`, `word` as variables, `word(h, l)`, base-class overloads hidden by a derived `write`, compound
  operator overloads, 2-D arrays as `char*`, `analogRead(Ax)` on ATtiny / PIC / MSP430, static members and enum constants inside static
  functions, **default arguments resolved in the scope of the caller instead of the class**, `__DATE__` / `__TIME__`.
- **Frequency of a signal that starts after silence**: the crossing level of `SignalWindow` stayed in the noise of the quiet window and
  counted noise as cycles (a 1 kHz tone read 3 kHz in its first window). The level is taken again when the signal outgrows it.
- An unknown library named ~100 headers in its error; it now names the library that does the same job, or the nearest name.

### 3D engine (`packages/engine3d`)
- `surface: 'lamps'` and `assets/pictureProjection.ts`: segments, LED rings, matrices and strips of models without texture coordinates light up
  lamp by lamp; glass of OLED, TFT and LCD modules shows the picture of the controller.
- `wires/wireAutoColor.ts`: the wire colour `auto` follows what a wire carries (typed pins, polarity marks, the net it joins).

### Application (`apps/desktop`)
- Code panel (`workbench/code.tsx`, `CodeEditor.tsx`, `completions.ts`), examples per board (`sketches.ts`), code from the circuit
  (`starter.ts`, `circuitSketch.ts`), control cards (`controls.tsx`, `sliderScale.ts`), live screens (`screens/`, `workbench/screens.tsx`),
  side layout of the workbench, grouped tabs, compact serial monitor.
- Welcome screen with pictures of the examples and first steps. `scripts/build-examples.mjs` writes the pictures and types the sketches of
  `examples/sketches`; new examples `park-sensoru` and `akilli-istasyon`. `led-buton` uses 470 Ω (was 330 Ω: 21 mA through a 20 mA LED).
- The command palette showed only the first 60 commands without a search and left out “Simülasyonu başlat”; the message of a loaded HEX file was lost
  when the panel changed its layout.

### Tests
- New: `sketch/*` (language, core, buses, libraries), model tests of every new family, `engine/loose-nodes`, `instruments/signal-window`,
  `assets/pictureProjection`, `unit/starter-sketch` (every rule on every board in both languages), `unit/screens`, `unit/slider-scale`,
  automatic wire colours with real parts, e2e/28 (write, correct and run a program; change distance and temperature while the circuit runs).
- The examples of `packages/pcb-schematic` were reproduced byte for byte only in the time zone of Turkey (a zip archive stores local
  times): their generator now fixes the time zone. Found by building a fresh clone on another computer (`.github/workflows/dogrula.yml`).
- Changed on purpose: e2e 06, 08, 09, 12, 17, 23 and 27 (every part is simulated, new tab order, 470 Ω in the example, six examples).

### Limits of this increment (also in KNOWN_LIMITATIONS.md)
- Sketches are interpreted: instruction times are averages of the processor family, memory limits are not checked, no HEX comes out. No templates,
  `std::`, `ISR(...)`, WiFi, Bluetooth, FreeRTOS, file systems.
- Modules are functional models; the values of the expansion parts are those of the package and were not compared with data sheets.
- Boards other than the Uno were not tried end to end in the running application; the pixel libraries for SPI displays do not draw SCK / MOSI.

### Not done in this increment
- Stepping through a sketch and watching variables; HEX output through a real compiler; RP2040 emulation; the 14 Arduino circuits of the circuit
  library still run machine code. Suggested order: `docs/DEVIR_NOTLARI.md` §6.

## Increment 3 — command system, engineering workspace, drawing export, simulation history (20 December 2026)

Local Git: `increment-2` → `45d7721` (command palette, context menus, layouts) → `61d15fa` (schematic and board drawings) →
`9f7032e` (simulation history) → `d8acba2` (workspace navigation) → `4957ed7` (drawings of old projects) →
`446679e` (security and shell tests follow the new surface) → `e64e6bd` (black-and-white print of the copper,
automatic page, scale measured in the PDF) → this increment.
In the map ([docs/development/SYSTEM_DEPENDENCY_MAP.md](docs/development/SYSTEM_DEPENDENCY_MAP.md)) this is F1 → S08 and
F3 → S03, plus a first part of the revision history of S10. The project file format is unchanged (`packages/shared`
was not touched): what this increment stores goes to the settings and to the user profile, never into the project.

### Command system (`apps/desktop/src/renderer/app`)
- **Command catalogue** (`commandCatalogue.ts`, pure: no services, no DOM): commands are produced by providers each time
  the catalogue is read, in the interface language and for the state at that moment; a command that cannot run now is
  not offered. The search ignores case and Turkish diacritics ("sematik" finds "Şematik"), looks in title, keywords,
  category and description, accepts the initials of the title words ("fk" → "Farklı Kaydet") and forgives typing errors
  inside one word of the title ("kydt" → "Kaydet"). Recently used commands come first when nothing is typed.
- **Commands** (`commands.ts`): file (new, open, circuit library, save, save as, import, every registered export
  format, compare, close, settings, exit), drawings of the schematic and of the board, edit (undo, redo, delete,
  duplicate, rotate, select all, rename project, validate project), view (panels, full screen, search, grid, zoom,
  camera orientations, selection back / forward), the five workspaces, layouts, parts of the project (found by
  reference and selected), parts of the library (placed on the bench; offered for a search only), simulation (run,
  pause, resume, stop, analysis type, history), help. **Every command calls an action the application already had**
  (`actions.ts`, the project controller, validated session commands, module functions through the adapters); none
  edits the project itself. A change made from the palette is one command of the session and one undo step.
- **Command palette** (`dialogs/CommandPalette.tsx`): Ctrl+K (also Ctrl+Shift+P, View › Command Palette…); ↑/↓ with
  wrap-around, Enter, Escape; listbox with active descendant for screen readers; shortcut and category per command.
- **Context menus** (`ui/ContextMenu.tsx`): the rows of the project explorer (parts, nets, connections) and of the
  library (place, favourite) offer the commands of the palette for that object; opened with the right mouse button or
  the context-menu key / Shift+F10, operated with the keyboard.
- **Workspace layouts**: four presets (design, simulation, electronics, focus) and up to eight named layouts
  (workspace, which panels are open, their sizes) in the settings (`layouts`); the twelve most recently used commands
  are kept there too (`recentCommands`). A settings file written before this increment loads unchanged.

### Drawings: SVG and PDF (`packages/pcb-schematic/src/export/drawing`, `apps/desktop/src/main/services`)
- **Vector drawing in the module** (`drawing.ts`, `svgCanvas.ts`): the renderers of the editors draw into an
  `SvgCanvas` with a print theme, so the drawing shows what the editors show. Pages are in paper millimetres with a
  frame and a title block (project, drawing, scale, date, page). Paper: A4, A3, A2, Letter, Tabloid or the size of the
  drawing; landscape or portrait; margin; colour or black and white; scale "fit" or fixed (1:2 … 10:1). A fixed scale
  that does not fit the paper is reduced and the result says so.
- **Schematic**: one page per sheet (all sheets or one).
- **Board**: layers chosen by the user, each in its own SVG group; view from below (mirrored) for the bottom copper;
  pad numbers; scale bar; **drill table** made from the same flattened board as the Excellon export.
- **Copper zones and black and white**: zones of the drawn layers are drawn from fills that are up to date — a
  missing or stale fill is computed on a copy of the board, as the manufacturing export does, and the drawing says
  so; the project is not changed. A monochrome page holds black and white only: zone fills are solid (the polygons
  of the Gerber regions), mask and paste openings are solid, the outline of a zone is left out. In colour, areas are
  tints with the dashed zone outline, as in the editor (`renderPcb` option `areaStyle`, default: the editor's).
- **Automatic paper** ("the size of the drawing"): never smaller than a 60 × 40 mm frame with a 20 mm drawing area,
  so a small board without a title block, or a board at 1:2, gets a page too.
- **PDF in the main process** (`drawingPdf.ts`, `printDocument.ts`): the pages are checked again (page count, size,
  paper, no script / foreign content / external reference) and printed by Chromium (`printToPDF`) in a hidden window
  without JavaScript on an in-memory session that can load only this one document. The result is a vector PDF with
  embedded font subsets and real text; one PDF page per drawing page.
- **Contract and application**: `PcbSchematicApi.describeDrawing` / `exportDrawing` (capability `pcb.drawing-export`),
  `EdaService`, adapter; File menu, under "Export": Export Schematic Drawing (SVG / PDF)… and Export Board Drawing
  (SVG / PDF)… (`dialogs/DrawingExportDialog.tsx`, with a live preview); both are commands of the palette. An export
  only reads the project (no undo step, not "modified").

### Simulation history (`packages/core/src/core/simulation/history.ts`, `apps/desktop`)
- Every analysis that ends (completed, failed, or stopped after it had computed something) is summarised: analysis
  and sweep range, status, engine times, document revision, a fingerprint of the electrical circuit, and for every
  net voltage and pin current the first, last, minimum, maximum and mean value and the number of points. No
  waveforms are stored.
- The main process keeps the last 50 runs of each project in the user profile
  (`simulation-history/history-<project id>.json`; `main/services/simulationHistoryStore.ts`: validated project id,
  sanitised records, atomic queued writes). The history survives closing the application; the project file is not changed.
- **History tab** of the bottom panel (`shell/SimulationHistory.tsx`): list of the runs; two runs are compared
  quantity by quantity (before, after, difference, relative difference; "same circuit" / "circuit changed" from the
  fingerprints); CSV export (RFC 4180); clearing asks for confirmation.

### Workspace (`apps/desktop/src/renderer/shell`, `renderer/app`)
- Project explorer: filter over parts, nets and connections with a count, arrow-key navigation between rows.
- Selection history (`selectionTrail.ts`): Alt+← / Alt+→ go back and forward through the last 50 selected objects;
  objects that no longer exist are skipped.
- Ctrl+F puts the cursor into the search field of the left panel (library search or explorer filter, whichever tab
  is shown) and opens the panel when it is folded.
- Help › Shortcuts lists the new shortcuts.

### Security surface (reviewed; `SECURITY_REPORT.md` §2)
The bridge gained two name spaces, `drawing` (PDF export) and `history` (run history). Neither accepts a path from
the page: the PDF is written where the native save dialog says, the history file is addressed by a validated project
id. Both validate their payloads in the main process.

### Tests
- New: `tests/unit/command-catalogue.test.ts` (9), `packages/core/tests/unit/settings.workspace.test.ts` (4),
  `packages/pcb-schematic/tests/drawing.test.ts` (26), `tests/integration/drawing-export.test.ts` (7: three library
  circuits, four projects saved with 0.10.0), `tests/unit/print-document.test.ts` (4),
  `packages/core/tests/unit/simulation.history.test.ts` (9), `tests/integration/simulation-history.test.ts` (1),
  `tests/unit/selection-trail.test.ts` (5); e2e `24-command-palette` (7), `25-drawing-export` (6),
  `26-simulation-history` (2), `27-workspace-navigation` (4). `tests/e2e/pdf.mjs` reads the exported PDF files in the
  tests: pages, paper size, fonts, text, images, and the painted paths with their boxes on the page.
- How the exports are verified: the SVG files are read from disk, parsed as XML and drawn again by the browser; the
  PDF files are read from disk and their page count, paper size, embedded fonts and text (with Turkish letters) are
  checked, and that they contain no raster image. **Scale**: at 1:1 the board outline has the size of the board in
  millimetres in the SVG and, measured in the PDF file itself, within 0.02 mm (outline, frame, both halves of the
  scale bar). **Agreement with manufacturing**: the drill table lists exactly the holes of the Excellon files; the
  zone fill of a black-and-white print has one ring per region of the Gerber file of that layer, and its polygons
  are the fill polygons point by point.
- **Deliberately changed expectations** (the product surface changed; each with its reason in the test):
  `tests/e2e/product/05-security-layout.test.mjs` — the allow-list of the bridge gained `drawing` and `history`, and
  14 rejected requests for the two new name spaces were added; `tests/e2e/shell/01-startup-navigation.test.mjs` — the
  bottom panel has a fifth tab ("Geçmiş"), whose empty state is now checked. Both were found by the complete
  end-to-end run after the feature commits (the feature commits had run only their own end-to-end files).
  No test was deleted or skipped.
- **Defects found in the final review and fixed before the tag** (`e64e6bd`; each new test fails without its fix):
  the board drawing showed copper zones as the editor does (a 42 % tint with a dashed outline, from the stored and
  possibly stale fill) — wrong for the black-and-white 1:1 print the dialog offers; the secondary line of the title
  block was dark grey on a "black and white" page; paper "auto" refused small drawings ("paper too small").
- Results on this computer: build and typecheck clean; unit + integration **2,394 / 2,394** (was 2,329: core 144,
  engine3d 500, components 77, simulation 820, pcb-schematic 350, desktop 45, cross-module 458); end-to-end
  **149 / 149** (was 130; 508.7 s); TEST_REPORT.md 2,543 passed in 191 files; ACCURACY_REPORT.md 419 / 419 (unchanged);
  circuits:check (226 circuits, 993 values), inventory:check, firmware:check, assets:check, expansions:check up to date.

### Limits of this increment (also in KNOWN_LIMITATIONS.md)
- The palette holds the commands of the application shell. The tools inside the schematic and board editors (drawing
  a wire, routing, placing a symbol, autorouting) and the tabs of the simulation workbench are not commands yet.
- An SVG file holds one page; several schematic sheets in one file need PDF. Chromium rounds the paper of a PDF to
  whole points (up to 0.18 mm off the chosen size; the drawing is not scaled with it). No drawing was printed on a
  printer and measured. A black-and-white board drawing is a print, not a production film (all chosen layers in the
  same black, no negative, no registration marks); the Gerber package stays the manufacturing output.
- The history compares the summaries (not waveforms), keeps 50 runs per project and 96 quantities per run, and
  belongs to the project id: copies of a project file share one history.
- Context menus exist in the project explorer and in the library, not yet in the 3D view or in the editors.
- `npm run bench` was not run again: PERFORMANCE_REPORT.md still holds the measurements of 0.12.0 (only the
  live-simulation speed is from this run). The interface bundle grew from 4.41 MB (0.12.0) to 4.62 MB (increments
  1–3 together, measured as the benchmark measures it); start-up time and memory were not measured again.
- The user manual describes the additions in a new §16, marked as not part of the released 0.12.0.

### Not done in this increment
- F7 rip-up and reroute, S07 exercises, S09 assistant, F8 further microcontrollers, F6 3D sources (map §4, §5).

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
