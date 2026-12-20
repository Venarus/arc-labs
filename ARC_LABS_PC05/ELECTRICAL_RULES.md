# Electrical rule check (ERC)

Implementation: `src/erc/erc.ts` (`runErc`). Tests: `tests/netlist-erc.test.ts` (17 ERC tests with correct and
deliberately incorrect circuits), `tests/examples.test.ts` (all examples are clean).

> A clean ERC result means that none of the rules below was violated. It does **not** mean that the circuit is
> correct, that it works or that it is safe to build. The result object always carries this disclaimer
> (`ErcResult.disclaimer`: "Elektriksel kural kontrolünden hatasız geçmek, devrenin doğru veya güvenli çalışacağını
> garanti etmez.") and the user interface always shows it.

## 1. What is checked

The ERC works on the shared connectivity model — `project.nets` plus the electrical pin types of the component
definitions — and uses the schematic to locate findings and to detect drawing-level mistakes. Prototyping
infrastructure (breadboards, jumper wires) is ignored as load or driver; only its connectivity counts.

```ts
const result = runErc(project, symbols, { locale: 'tr', footprints, disabledRules: [], maxViolations: 5000 });
// or: module.runErc()
```

Every finding has a stable `id` (the same finding has the same id in the next run), `ruleId`, `severity`,
a localised `message`, the `messageKey` and `params` for re-translation, the affected `objects`
(`{ kind: 'pin' | 'component' | 'symbol' | 'wire' | 'label' | 'port' | 'net', id, pinId?, sheetId? }`) and, where it
exists, a `location` on a sheet. The workspaces navigate to the location and select the affected symbol or wire
when the user clicks a finding.

## 2. Rules

23 rules. "Severity" is the default; some rules raise or lower it for specific cases as described.

| Rule | Severity | Turkish message | Condition |
| --- | --- | --- | --- |
| `ERC_UNSUPPORTED_COMPONENT` | error | Desteklenmeyen bileşen tanımı: {reference} ({definition}). | A component instance refers to a component definition that the library does not know (not built in, not registered, no alias). Its pins cannot be checked. |
| `ERC_MISSING_SYMBOL` | warning | Şematik sembolü yerleştirilmemiş: {reference}. | A real component has no symbol on any sheet (warning), or a placed symbol refers to a symbol id / unit that does not exist (error, `erc.unknownSymbol`). Prototyping items are exempt. |
| `ERC_MISSING_UNIT` | warning | {reference} bileşeninin {unit} birimi şemaya yerleştirilmemiş. | A unit of a multi-unit symbol is not placed. **Error** when the missing unit carries required supply pins (`erc.missingPowerUnit`), otherwise a warning. |
| `ERC_DUPLICATE_REFERENCE` | error | Aynı referans numarası kullanılıyor: {reference} ({count} bileşen). | Two or more components share a reference designator (case-insensitive). |
| `ERC_UNANNOTATED_REFERENCE` | warning | Referans numarası verilmemiş: {reference}. | The reference is empty or ends with `?` (for example `R?`). |
| `ERC_INVALID_REFERENCE` | error | Geçersiz bağlantı noktası: {detail} | A wire end, symbol or net refers to something that does not exist: a symbol without its component, a wire attached to a missing pin / junction / power symbol / label, a net that names a missing component or a pin the definition does not have. |
| `ERC_UNCONNECTED_PIN` | error | Bağlantısız pin bulundu: {pin}. | A drawn, required pin is in no net and carries no "not connected" marker. **Error** for `input` and `passive` pins, warning for other types. Pins with `required: false` and `no_connect` pins are exempt. |
| `ERC_MISSING_POWER` | error | Güç bağlantısı eksik: {pin} pini bağlı değil. | An unconnected `power_in` pin that is not a ground pin. |
| `ERC_MISSING_GROUND` | error | Toprak bağlantısı eksik: {pin} pini bağlı değil. | An unconnected `power_in` pin whose id or name is a ground name (`GND`, `AGND`, `DGND`, `PGND`, `VSS`, `VEE`). |
| `ERC_SINGLE_PIN_NET` | warning | {net} ağında yalnızca bir pin var: {pin}. | A net contains only one real pin (prototyping pins do not count), so the pin is effectively unconnected. |
| `ERC_NO_CONNECT_CONNECTED` | warning | "Bağlantısız" olarak işaretlenen {pin} pini {net} ağına bağlı. | A pin that is marked "not connected" (marker or `no_connect` type) is in a net with other pins. |
| `ERC_OUTPUT_CONFLICT` | error | Çakışan çıkış pinleri: {net} ağında birden fazla çıkış var ({pins}). | A net contains two or more `output` / `power_out` pins (error). One push-pull output together with open-collector / open-emitter outputs is a warning (`erc.outputOpenCollector`). |
| `ERC_POWER_NOT_DRIVEN` | warning | Güç bağlantısı eksik: {net} ağını besleyen bir kaynak yok ({pins}). | A net has `power_in` pins but no `power_out` pin and no component of a supplying category (`source`, `connector`, `mcu_board`, `regulator`). Also reported when the supply pin is the only pin of the net. |
| `ERC_NO_GROUND_NET` | warning | Toprak bağlantısı eksik: devrede toprak (GND) ağı tanımlı değil. | The design has supply pins or sources but no net of kind `ground`. |
| `ERC_FLOATING_INPUT` | warning | Boşta giriş: {net} ağındaki girişleri süren bir çıkış yok ({pins}). | A net has `input` pins and nothing that can drive them (no output, power output, tri-state, bidirectional, passive, open-collector, open-emitter or unspecified pin). |
| `ERC_INVALID_LABEL` | error | Geçersiz ağ etiketi: "{name}". | A net label or power symbol has an invalid name (empty, longer than 64 characters, or containing whitespace, quotes, braces or a backslash) — error. A label or power symbol that is attached to no wire is a warning (`erc.detachedLabel`, `erc.detachedPort`). |
| `ERC_NET_NAME_CONFLICT` | warning | Aynı ağda birden fazla ad var ({names}); "{chosen}" kullanıldı. | One connected group carries several different names (labels / power symbols); the first by priority is used and the conflict is listed. |
| `ERC_DANGLING_WIRE` | warning | Bağlantının bir ucu boşta. | A wire end is free (attached to nothing). |
| `ERC_INCONSISTENT_CONNECTIVITY` | error | Tutarsız bağlantı: şema ile proje bağlantıları farklı ({net} ağı, {pin}). | The nets implied by the schematic differ from `project.nets` (for example after a foreign edit of the nets). One finding per affected net. |
| `ERC_MISSING_FOOTPRINT` | warning | PCB ayak izi bulunamadı: {reference} için ayak izi atanmamış. | A real component that is not excluded from the PCB has no footprint assigned. When the definition has no compatible footprint at all (or is a virtual part) the message asks for a decision (`erc.noFootprintOption`). |
| `ERC_UNKNOWN_FOOTPRINT` | error | PCB ayak izi bulunamadı: {reference} → "{footprint}" kütüphanede yok. | The assigned footprint id is not in the footprint library. |
| `ERC_FOOTPRINT_PIN_MISMATCH` | error | {reference}: "{footprint}" ayak izinde şu pinlerin karşılığı yok: {pins}. | The assigned footprint has no pad for one or more connected pins (matched by pin number, or through `padMap`). |
| `ERC_VISUAL_OVERLAP` | warning | Görsel temas var, elektriksel bağlantı yok: {detail} | Something looks connected but is not: two pins at the same position in different groups, a pin lying on a wire it is not attached to, or a free wire end touching another wire without a junction. |

Requirement coverage:

| Required check | Rule(s) |
| --- | --- |
| Unconnected required pins | `ERC_UNCONNECTED_PIN`, `ERC_MISSING_POWER`, `ERC_MISSING_GROUND`, `ERC_SINGLE_PIN_NET` |
| Invalid pin references | `ERC_INVALID_REFERENCE` |
| Duplicate reference designators | `ERC_DUPLICATE_REFERENCE`, `ERC_UNANNOTATED_REFERENCE` |
| Conflicting output pins | `ERC_OUTPUT_CONFLICT` |
| Missing power connections | `ERC_MISSING_POWER`, `ERC_POWER_NOT_DRIVEN`, `ERC_MISSING_UNIT` (power unit) |
| Missing ground connections | `ERC_MISSING_GROUND`, `ERC_NO_GROUND_NET` |
| Invalid net labels | `ERC_INVALID_LABEL`, `ERC_NET_NAME_CONFLICT` |
| Inconsistent electrical connectivity | `ERC_INCONSISTENT_CONNECTIVITY`, `ERC_VISUAL_OVERLAP`, `ERC_DANGLING_WIRE` |
| Unsupported component definitions | `ERC_UNSUPPORTED_COMPONENT` |
| Missing schematic symbols | `ERC_MISSING_SYMBOL`, `ERC_MISSING_UNIT` |
| Missing PCB footprint assignments | `ERC_MISSING_FOOTPRINT`, `ERC_UNKNOWN_FOOTPRINT`, `ERC_FOOTPRINT_PIN_MISMATCH` |
| Floating inputs | `ERC_FLOATING_INPUT` |

## 3. Pin types

`input`, `output`, `bidirectional`, `tri_state`, `passive`, `power_in`, `power_out`, `open_collector`,
`open_emitter`, `no_connect`, `unspecified`. The check is deliberately conservative about what it calls an error:

- Two strong drivers (`output`, `power_out`) on one net are an error.
- A `passive` pin (resistor, capacitor, connector contact) counts as a possible driver, so an input behind a
  pull-up is not reported as floating.
- A supply net is considered driven when it contains a `power_out` pin or any pin of a component from a supplying
  category (source, connector, development board, regulator). The check cannot know whether the voltage is right.

## 4. Options

| Option | Default | Meaning |
| --- | --- | --- |
| `locale` | `'tr'` | Language of the messages (`'en'` is complete; other languages through `registerLocale`) |
| `footprints` | — | Footprint source for the three footprint rules; `module.runErc` always passes the module's library |
| `disabledRules` | `[]` | Rule ids to skip |
| `maxViolations` | 5000 | Upper bound of reported findings |

## 5. What the ERC does not do

No simulation and no numerical checks: no voltage or current levels, no logic-family compatibility, no power
budget, no fan-out, no decoupling or pull-up requirements, no timing. No hierarchical-sheet checks (hierarchical
sheets are not supported). The pin types of the 27 unverified symbols were not checked against datasheets, so
findings that depend on them can be wrong in either direction.
