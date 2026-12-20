# Design rule check (DRC)

Implementation: `src/drc/drc.ts` (`runDrc`, `runDrcAsync`). Tests: `tests/pcb.test.ts` (15 DRC tests with an
intentionally correct fixture and intentionally incorrect fixtures for every rule),
`tests/routing-zones-sync.test.ts` (zone rules), `tests/examples.test.ts`, and the independent Shapely
cross-check in `tests/independent`.

> A clean DRC result means that none of the rules below was violated with the configured limits. It is **not** a
> guarantee that the board can be manufactured or that it is electrically safe. `DrcResult.disclaimer` always
> says so ("Tasarım kuralı kontrolünden hatasız geçmek, kartın üretilebileceğini veya elektriksel olarak güvenli
> olduğunu garanti etmez.").

## 1. How it measures

- The check never looks at rendered pixels. `flattenPcb` converts the document into exact shapes in **integer
  nanometres**: pads (circle, rectangle, oval, rounded rectangle, any rotation), tracks (capsules), vias,
  plated-hole lands and zone-fill polygons, each with a net and a copper-layer mask.
- The distance between two shapes is computed analytically (`shapeClosest`: distance between the convex cores
  minus both radii); zone polygons are measured edge by edge through a cached edge grid (`polyShapeClosest`).
- A uniform-grid spatial index limits the pairs that are examined, so the check stays fast on large boards
  (measured: 197 ms for 500 components / 3 638 copper objects, see `PERFORMANCE_REPORT.md`).
- Reported distances are the real distances in millimetres (rounded to 1 nm), with the location of the closest
  point, the layer and both objects.

```ts
const result = runDrc(project, footprints, symbols, { locale: 'tr', disabledRules: [], maxViolations: 5000 });
const job = module.runDrc({}, (progress) => { /* done, total, phase */ });   // worker when available, cancellable
```

```ts
interface DrcViolation {
  id: string;                 // stable between runs
  ruleId: DrcRuleId;
  severity: 'error' | 'warning';
  message: string;            // localised
  messageKey: string; params: Record<string, string | number>;
  objects: Array<{ kind: 'pad' | 'track' | 'via' | 'zone' | 'hole' | 'footprint' | 'net' | 'board' | 'cutout'; id: string; pinId?: string }>;
  layer?: PcbLayerId;
  location?: { x: number; y: number };   // board millimetres
  actual?: number; required?: number;    // millimetres
}
interface DrcResult { violations; errorCount; warningCount; unroutedCount; checkedObjects; disclaimer }
```

Findings are sorted by severity, rule and id. The PCB workspace and the design check workspace navigate to
`location` and select the affected objects.

## 2. Rules

20 rules.

| Rule | Severity | Turkish message | Condition |
| --- | --- | --- | --- |
| `DRC_SHORT` | error | Kısa devre: {a} ({netA}) ile {b} ({netB}) birbirine değiyor. | Two copper objects of different nets touch or overlap on a common copper layer (distance ≤ 0). |
| `DRC_CLEARANCE` | error | Yalıtım aralığı yetersiz: {a} – {b} arası {actual} mm (en az {required} mm). | Two copper objects of different nets on a common layer are closer than `minClearance`. Reports the measured distance and the closest point. |
| `DRC_EDGE_CLEARANCE` | error | Bakır kart kenarına çok yakın: {object}, {actual} mm (en az {required} mm). | Copper is closer than `minCopperToEdge` to the board outline or to a cutout (pads, tracks, vias, plated hole lands, zone fills). |
| `DRC_OUTSIDE_BOARD` | error | Kart sınırının dışında: {object}. | The centre of a pad, track, via or hole lies outside the outline or inside a cutout. |
| `DRC_TRACK_WIDTH` | error | Yol genişliği yetersiz: {actual} mm (en az {required} mm). | A track is narrower than `minTrackWidth`. |
| `DRC_DRILL_SIZE` | error | Delik çapı yetersiz: {object}, {actual} mm (en az {required} mm). | A drilled hole is smaller than the limit: `minViaDrill` for vias, `minHoleDiameter` for pad holes and mounting holes. |
| `DRC_ANNULAR_RING` | error | Halka genişliği yetersiz: {object}, {actual} mm (en az {required} mm). | The copper ring around a plated hole is narrower than `minAnnularRing`: `(diameter − drill) / 2` for vias, `(min(pad width, pad height) − drill) / 2` for pads. |
| `DRC_VIA_SIZE` | error | Geçiş deliği çapı yetersiz: {actual} mm (en az {required} mm). | A via is smaller than `minViaDiameter`, or its drill is not smaller than its copper diameter (`drc.viaDrillTooLarge`). |
| `DRC_HOLE_TO_HOLE` | error | Delikler birbirine çok yakın: {a} – {b}, {actual} mm (en az {required} mm). | The walls of two drilled holes (pads, vias, mounting holes) are closer than `minHoleToHole`. |
| `DRC_UNROUTED` | error | Bağlantısız hat: {net} ağında {a} ile {b} arası yönlendirilmemiş. | Pads of one net are not joined by copper. One finding per missing connection of the ratsnest (a minimum spanning tree over the copper islands of the net). |
| `DRC_INVALID_LAYER` | error | Geçersiz katman: nesne, kartta bulunmayan "{layer}" katmanında. | A track or zone is on a copper layer that is not in the stackup, or an SMD pad is on a side that has no copper layer (single-layer board). |
| `DRC_COMPONENT_OVERLAP` | warning | Bileşenler üst üste: {a} ile {b}. | The courtyard rectangles of two footprints overlap. SMD parts on opposite sides do not conflict; through-hole parts occupy both sides. |
| `DRC_INVALID_OUTLINE` | error | Geçersiz kart sınırı: {detail} | The board outline or a cutout has fewer than three corners, zero area or intersects itself; a cutout leaves the board; the board thickness is not positive. |
| `DRC_INVALID_FOOTPRINT` | error | Geçersiz ayak izi: {detail} | A footprint instance refers to an unknown footprint, component or component definition, or its footprint definition fails `validateFootprintDefinition`. |
| `DRC_UNKNOWN_NET` | error | Bilinmeyen ağ: {object} projede bulunmayan bir ağa ait. | A track, via or zone refers to a net id that is not in the project. |
| `DRC_UNSUPPORTED_STACKUP` | error | Desteklenmeyen katman yapısı: {layers}. | The copper layer list is not one of the supported 1 / 2 / 4 layer stackups. |
| `DRC_ZONE_STALE` | error | Bakır bölge güncel değil ({net}); bölgeleri yeniden doldurun. | The stored fill of a zone was generated from other inputs than the current board (outline, rules or copper changed since the last fill). |
| `DRC_ZONE_UNFILLED` | warning | Bakır bölge doldurulmamış ({net}). | A zone has no fill yet, has no net (`drc.zoneNoNet`), stays empty because it finds no copper of its net (`drc.zoneEmpty`), or has an invalid outline (error, `drc.zoneInvalidOutline`). |
| `DRC_ZONE_ISLAND` | warning | {net} bölgesinde {count} yalıtılmış bakır adası kaldırıldı. | The last fill removed isolated copper islands that had no connection to the zone's net. |
| `DRC_DANGLING_TRACK` | warning | Yolun bir ucu boşta ({net}). | A track end touches no other copper of its net (pad, via, track or zone fill). |

Requirement coverage:

| Required check | Rule(s) |
| --- | --- |
| Trace clearance, pad clearance, trace-to-pad clearance | `DRC_CLEARANCE` (any pair of copper objects: track–track, pad–pad, track–pad, via, zone) |
| Copper-to-board-edge | `DRC_EDGE_CLEARANCE`, `DRC_OUTSIDE_BOARD` |
| Trace width | `DRC_TRACK_WIDTH` |
| Drill size | `DRC_DRILL_SIZE`, `DRC_HOLE_TO_HOLE` |
| Annular ring | `DRC_ANNULAR_RING` |
| Invalid via dimensions | `DRC_VIA_SIZE` |
| Unrouted electrical connections | `DRC_UNROUTED`, `DRC_DANGLING_TRACK` |
| Unintended electrical shorts | `DRC_SHORT` |
| Invalid layer assignments | `DRC_INVALID_LAYER`, `DRC_UNSUPPORTED_STACKUP` |
| Overlapping components | `DRC_COMPONENT_OVERLAP` |
| Invalid board outlines | `DRC_INVALID_OUTLINE` |
| Invalid footprint definitions | `DRC_INVALID_FOOTPRINT` |
| Copper zone connectivity problems | `DRC_ZONE_STALE`, `DRC_ZONE_UNFILLED`, `DRC_ZONE_ISLAND`, `DRC_UNKNOWN_NET` |

## 3. Configurable limits

All limits come from `pcb.rules` (`DesignRules`, see `PCB_FORMAT.md`) and can be edited in the PCB workspace
("Tasarım Kuralları"): `minTrackWidth`, `minClearance`, `minViaDiameter`, `minViaDrill`, `minAnnularRing`,
`minHoleDiameter`, `minCopperToEdge`, `minHoleToHole`. There is one rule set per board (no net classes).

Options of `runDrc`: `locale`, `disabledRules`, `maxViolations` (default 5000).

## 4. Same rules everywhere

| Subsystem | How it uses the rules |
| --- | --- |
| Manual routing | `checkTrack` / `checkVia` refuse a segment or via that DRC would report |
| Automatic routing | Obstacles are grown conservatively and every route is validated with the same functions before it is accepted |
| Zone fill | Obstacles are circumscribed polygons grown by the clearance plus a safety margin; the stored fill is then checked by DRC against the exact shapes |
| Export | Runs DRC on the exported state and puts errors and unrouted connections into the report as blockers |

## 5. Independent verification

`tests/independent/verify_examples.py` rebuilds the copper of every example board from the plain data files with
**Shapely 2.1.2 (GEOS 3.13.1)** — no code of this module is used for the geometry — and checks clearance,
connectivity, board edge and hole spacing. Result of the run on 2026-12-02
(`tests/independent/shapely-report.json`):

| Example | Copper shapes | Smallest clearance between nets (mm) | Unrouted | Smallest edge clearance (mm) | Smallest hole gap (mm) | Clean |
| --- | --- | --- | --- | --- | --- | --- |
| `led-resistor` | 12 | 0.94 | 0 | 4.72 | 1.64 | yes |
| `voltage-divider` | 15 | 0.39397 | 0 | 3.94 | 1.54 | yes |
| `rc-low-pass` | 17 | 0.746051 | 0 | 3.94 | 1.54 | yes |
| `push-button-led` | 19 | 0.348155 | 0 | 4.28 | 1.64 | yes |
| `transistor-switch` | 28 | 0.214365 | 0 | 3.56 | 1.54 | yes |
| `ne555-oscillator` | 64 | 0.257236 | 0 | 4.28 | 0.845022 | yes |
| `op-amp-amplifier` | 51 | 0.257236 | 0 | 4.23 | 1.54 | yes |
| `digital-logic-latch` | 78 | 0.257236 | 0 | 2.37 | 1.54 | yes |
| `arduino-nano-board` | 71 | 0.27 | 0 | 2.35 | 1.54 | yes |
| `two-layer-regulator` | 38 | 0.302 | 0 | 0.6 | 1.2 | yes |
| `four-layer-oscillator` | 46 | 0.257236 | 0 | 0.6 | 1.2 | yes |

All eleven boards are clean in the independent check as well (required clearance 0.2 mm, edge 0.3 mm, hole gap
0.5 mm), which agrees with the built-in DRC (0 errors, 0 unrouted on every example).

The script also damages every board — it drives a track stub from one pad towards the nearest pad of another net
until a gap of a few hundredths of a millimetre is left — and compares the clearance it measures with the value the
built-in DRC reports for the same board:

| Damaged board | Shapely (mm) | Built-in DRC (mm) | Difference (mm) |
| --- | --- | --- | --- |
| `led-resistor` | 0.0287 | 0.0287 | 0.0 |
| `voltage-divider` | 0.0295 | 0.0295 | 0.0 |
| `rc-low-pass` | 0.0295 | 0.0295 | 0.0 |
| `push-button-led` | 0.0287 | 0.0287 | 0.0 |
| `transistor-switch` | 0.0295 | 0.0295 | 0.0 |
| `ne555-oscillator` | 0.02 | 0.02 | 0.0 |
| `op-amp-amplifier` | 0.0295 | 0.0295 | 0.0 |
| `digital-logic-latch` | 0.0287 | 0.0287 | 0.0 |
| `arduino-nano-board` | 0.0295 | 0.0295 | 0.0 |
| `two-layer-regulator` | 0.02 | 0.02 | 0.0 |
| `four-layer-oscillator` | 0.02 | 0.02 | 0.0 |

Both implementations report the violation on every board and agree on the measured clearance.

Further references: the shape kernel is tested against 60 shape-to-shape distances, 40 distances between a
polygon with holes and a shape, and the area and hole count of a reference zone fill, all computed with Shapely
(`tests/fixtures/geometry-reference.json`, see `TEST_REPORT.md`).

## 6. What the DRC does not check

Solder mask slivers and mask clearances, silkscreen over pads or over the board edge (silkscreen is not clipped),
paste apertures, acid traps, minimum copper area, copper balance, thermal relief quality, creepage / voltage
dependent clearances, current capacity of tracks, impedance, differential pairs, net classes, courtyard clearance
other than plain overlap of the rectangles, assembly rules, panel rules, and anything specific to one fabricator.
Component height and 3D collisions are not checked.
