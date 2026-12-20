# PCB document format

`PcbDocument` is the `pcb` member of the project (`schemaVersion "1.0.0"`).
Types: `src/shared/types.ts`. JSON Schema: `contracts/pcb.schema.json`. Footprint definitions:
`src/footprints/types.ts`, `contracts/footprint.schema.json`. Examples: `examples/*/project.json`.

## 1. Document

```ts
interface PcbDocument {
  schemaVersion: '1.0.0';
  id: Id;
  board: { outline: Vec2[]; cutouts: Array<{ id: Id; points: Vec2[] }>; thickness: number };
  stackup: { copperLayers: CopperLayerId[]; copperThickness: number };   // ordered top → bottom
  rules: DesignRules;
  footprints: PcbFootprintInstance[];
  tracks: PcbTrack[];
  vias: PcbVia[];
  zones: PcbZone[];
  holes: PcbHole[];
  texts: PcbText[];
  graphics: PcbGraphicLine[];
  sync?: { connectivityHash: string; projectRevision?: number };
}
```

Coordinates are millimetres, +X right, **+Y down when looking at the top copper side**, quantised to 1 nm. All
engines convert to integer nanometres (`flattenPcb`). A new board is a 50 × 40 mm rectangle with its top-left
corner at the origin, 1.6 mm thick, two copper layers.

| Object | Fields | Notes |
| --- | --- | --- |
| Board outline | `outline` | Closed simple polygon (the last point connects to the first), at least 3 corners; rectangles and arbitrary polygons |
| Cutout | `id`, `points` | Closed simple polygon inside the outline |
| `PcbFootprintInstance` | `id`, `componentId`, `footprintId`, `x`, `y`, `rotation`, `side`, `locked?`, `refText?` | `rotation` in degrees counter-clockwise seen from the top; `side` `top` or `bottom`; `componentId` is `null` for purely mechanical footprints |
| `PcbTrack` | `id`, `netId`, `layer`, `width`, `x1`, `y1`, `x2`, `y2` | One straight copper segment with round ends. A route is a chain of segments (any angle; the editor draws 45°, 90° or free) |
| `PcbVia` | `id`, `netId`, `x`, `y`, `diameter`, `drill` | Plated through hole across **all** copper layers |
| `PcbZone` | `id`, `name`, `netId`, `layer`, `outline`, `clearance`, `minWidth`, `thermalRelief`, `priority`, `fill?` | Copper zone; see section 4 |
| `PcbHole` | `id`, `x`, `y`, `diameter`, `plated`, `padDiameter` | Mounting hole; `padDiameter > 0` with `plated` adds a copper land without a net |
| `PcbText` | `id`, `layer`, `text`, `x`, `y`, `size`, `rotation` | Silkscreen text, drawn with the stroke font (the same strokes are exported) |
| `PcbGraphicLine` | `id`, `layer`, `x1`, `y1`, `x2`, `y2`, `width` | Line on a silkscreen or mechanical layer |

Electrical identity: a track, via or zone names its net by `netId`; a pad gets its net from
`component → pin → project.nets`, where the pin is found through the pad number (`PinDefinition.number`) or the
component's `padMap`. Nothing electrical is inferred from positions; copper **connectivity** (what touches what)
is computed from the exact shapes and compared with the nets (ratsnest, `DRC_SHORT`, `DRC_UNROUTED`).

## 2. Layers

| Layer id | Turkish name | English name | Kind | Side |
| --- | --- | --- | --- | --- |
| `top_copper` | Üst Bakır | Top Copper | copper | top |
| `inner1_copper` | İç Bakır 1 | Inner Copper 1 | copper | inner |
| `inner2_copper` | İç Bakır 2 | Inner Copper 2 | copper | inner |
| `bottom_copper` | Alt Bakır | Bottom Copper | copper | bottom |
| `top_mask` | Üst Lehim Maskesi | Top Solder Mask | mask | top |
| `bottom_mask` | Alt Lehim Maskesi | Bottom Solder Mask | mask | bottom |
| `top_silk` | Üst Serigrafi | Top Silkscreen | silk | top |
| `bottom_silk` | Alt Serigrafi | Bottom Silkscreen | silk | bottom |
| `top_paste` | Üst Lehim Pastası | Top Solder Paste | paste | top |
| `bottom_paste` | Alt Lehim Pastası | Bottom Solder Paste | paste | bottom |
| `outline` | Kart Sınırı | Board Outline | outline | both |
| `mechanical` | Mekanik | Mechanical | mechanical | both |
| `top_courtyard` | Üst Yerleşim Alanı | Top Courtyard | courtyard | top |
| `bottom_courtyard` | Alt Yerleşim Alanı | Bottom Courtyard | courtyard | bottom |

Supported copper stackups (`SUPPORTED_STACKUPS`):

| Layers | `copperLayers` | Status |
| --- | --- | --- |
| 1 | `[top_copper]` or `[bottom_copper]` | Supported |
| 2 | `[top_copper, bottom_copper]` | Supported (default) |
| 4 | `[top_copper, inner1_copper, inner2_copper, bottom_copper]` | **Experimental**: geometry, DRC and export handle the inner layers and the exported inner-layer Gerber files are re-read by independent parsers, but the stackup was not validated with a manufacturer |

Any other stackup is rejected by the editor and reported by `DRC_UNSUPPORTED_STACKUP`. Through-hole pads and vias
always exist on every copper layer; blind and buried vias are not supported. Mask, paste, silkscreen and courtyard
layers are derived from the footprints and are not stored per object.

## 3. Design rules

```ts
interface DesignRules {
  minTrackWidth; minClearance; minViaDiameter; minViaDrill; minAnnularRing; minHoleDiameter;
  minCopperToEdge; minHoleToHole; defaultTrackWidth; defaultViaDiameter; defaultViaDrill;   // all in mm
}
```

Defaults (`DEFAULT_DESIGN_RULES`, conservative starting values — not a statement about any fabricator):

| Rule | Default (mm) | Used by |
| --- | --- | --- |
| `minTrackWidth` | 0.2 | DRC, routers |
| `minClearance` | 0.2 | DRC, manual routing, autorouter, zone fill |
| `minViaDiameter` / `minViaDrill` | 0.6 / 0.3 | DRC, via tool |
| `minAnnularRing` | 0.13 | DRC (pads and vias) |
| `minHoleDiameter` | 0.3 | DRC |
| `minCopperToEdge` | 0.3 | DRC, routers, zone fill |
| `minHoleToHole` | 0.5 | DRC, autorouter |
| `defaultTrackWidth` | 0.4 | New tracks |
| `defaultViaDiameter` / `defaultViaDrill` | 0.8 / 0.4 | New vias |

Every value must be a positive number (`setDesignRules`). See `DESIGN_RULES.md` for what is checked.

## 4. Copper zones

```ts
interface PcbZone {
  id: Id; name: string;
  netId: Id | null;                    // zones without a net are not filled
  layer: CopperLayerId;
  outline: Vec2[];
  clearance: number;                   // the larger of this and rules.minClearance is used
  minWidth: number;                    // narrower slivers are removed
  thermalRelief: { enabled: boolean; gap: number; spokeWidth: number };
  priority: number;                    // higher priority zones are filled first and keep their copper
  fill?: { polygons: Array<{ outer: Vec2[]; holes: Vec2[][] }>; inputHash: string; removedIslands: number };
}
```

`fill` is the generated copper. It is part of the document so that exactly the checked copper is displayed and
exported, and it carries a hash of everything it was generated from (outline, rules, every foreign copper object
on the layer). A fill whose hash no longer matches is **stale**: DRC reports `DRC_ZONE_STALE`, the editor shows
"Bölgeleri Yeniden Doldur", and the exporter regenerates fills in its working copy before writing files.

## 5. Footprint definitions

```ts
interface FootprintDefinition {
  id: string;                          // stable footprint id, e.g. "dip8"
  name: { tr: string; en: string };
  packageName: string;                 // e.g. "DIP-8"
  mounting: 'through_hole' | 'smd' | 'mixed';
  compatibleComponents: string[];      // component definition ids
  pads: FootprintPad[];
  graphics: FootprintGraphic[];        // silkscreen, fabrication and courtyard graphics
  courtyard: { minX; minY; maxX; maxY };   // placement keep-out rectangle
  origin: 'centre';
  orientation: string;                 // description of the zero-rotation orientation
  body: { shape: 'box' | 'cylinder_vertical' | 'cylinder_axial' | 'led' | 'header' | 'none'; width; length; height; offsetX?; offsetY?; standoff? };
  model?: { path: string; offset?: Vec3; rotation?: Vec3; scale?: number };   // relative, portable GLB path
  internallyConnectedPads?: boolean;   // pads with the same number are joined inside the part
  verification: { status: 'verified' | 'unverified'; sources: Array<{ title: string; url?: string }>; note?: string };
  keywords: string[];
}

interface FootprintPad {
  number: string;                      // matched against PinDefinition.number; "" for mechanical pads
  type: 'through_hole' | 'smd' | 'npth';
  shape: 'circle' | 'rect' | 'oval' | 'roundrect';
  x; y; width; height;                 // mm, footprint-local
  rotation?: number;                   // degrees counter-clockwise inside the footprint
  cornerRatio?: number;                // roundrect: corner radius / min(width, height), default 0.25
  drill?: { diameter: number; slotLength?: number };
  maskMargin?: number;                 // solder mask opening = pad + margin on each side, default 0.05
  pasteMargin?: number;                // paste aperture = pad − margin on each side (SMD only), default 0
}
```

Footprints are defined for **top** mounting in a local frame: origin at the footprint centre, +X right, +Y down,
pin 1 at the left / top-left at zero rotation. `through_hole` pads are plated and have copper on every layer;
`smd` pads have copper, mask and paste on the mounting side only; `npth` pads are bare mechanical holes.

Verification status (`FOOTPRINT_CATALOG.json` lists status, sources and notes for every footprint):

| Status | Count | Meaning |
| --- | --- | --- |
| `verified` | 35 | Pad positions, pad sizes and hole diameters were checked against the cited package / manufacturer documents (check date 2026-12-02). Package names are not unique across manufacturers: the cited source is what was checked |
| `unverified` | 11 | Entered from engineering knowledge. A board that uses one is reported as `blocked` by the export report until the user replaces or accepts the footprint |

Custom footprints: `createCustomFootprint` builds a footprint from a parametric template (`dip`, `soic`, `header`,
`chip`, `two_pin_tht`); `registerFootprint` accepts any definition that passes `validateFootprintDefinition`.
Custom footprints are always `unverified`. A graphical footprint editor is not part of this delivery.

## 6. Schematic ↔ PCB state

`pcb.sync.connectivityHash` stores the fingerprint of the components and nets the PCB was last updated from
completely: it is written only when an update left no change out, so after a partial update (destructive changes
not accepted yet) the board stays flagged.
`pcbNeedsSync(project)` compares it with the current fingerprint; `computeSyncPlan` lists the differences as
individual changes (`add_footprint`, `remove_footprint`, `replace_footprint`, `remove_copper`, `detach_zone`,
`decision_required`). Changes that would delete footprints or copper are flagged `destructive` and are applied only
when the caller lists them explicitly — see `INTEGRATION_GUIDE.md`.

## 7. Limits and unsupported features

Limits (`src/shared/limits.ts`): 500 000 PCB objects, 20 000 outline points, 5 000 zone outline points, 2 000 pads
and 5 000 graphics per footprint, coordinates within ±2 000 mm.

Not supported: arc tracks, blind / buried / micro vias, differential pairs, length tuning, teardrops, keep-out
zones, hatched zone fills, per-pad zone connection overrides, net classes (one rule set per board), slots other
than oblong pad holes, panelisation, edge plating, castellated holes, more than four copper layers.
