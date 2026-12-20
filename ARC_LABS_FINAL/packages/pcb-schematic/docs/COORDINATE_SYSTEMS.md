# Coordinate systems, units and transformations

All conversions live in `src/geometry/transform.ts` and `src/shared/units.ts`. They are pure functions with unit
tests (`tests/geometry.test.ts`, `tests/viewer3d.test.ts`). This document is the normative description.

## 1. Units and numeric precision

| Quantity | Unit in documents | Notes |
| --- | --- | --- |
| Schematic and PCB geometry | millimetre | Stored quantised to 1 nm (`quantizeMm`, 6 decimals) |
| Serialized rotations | degree | Schematic: 0 / 90 / 180 / 270 only. PCB: any angle, normalised to `[0, 360)` |
| GLB / glTF assets | metre | Scaled by `MM_PER_METER = 1000` when placed in the viewer |
| Electrical values | SI base units | `parseEngineering("4k7") = 4700`, `formatEngineering(4700, "Ω") = "4.7kΩ"` |
| Geometry engines (DRC, routing, zones, export) | **integer nanometre** | `mmToNm(mm) = Math.round(mm * 1e6)` |
| Polygon clipping (zones) | 10 nm integer units | Clipper adapter, `src/geometry/clipper.ts` |

Deterministic precision:

- Every stored length is `n / 1e6` for an integer `n`; `mmToNm` recovers exactly that integer, so repeated edits do
  not accumulate floating-point error.
- Rotations by multiples of 90° use exact sine / cosine (`sinCosDeg`), so right-angle rotations of integer
  coordinates stay integer.
- Manufacturing files are written from integer nanometres with integer arithmetic (`formatNmAsMm`); Gerber
  coordinates use `%FSLAX46Y46*%`, i.e. the integer written to the file **is** the nanometre value.
- Conversions: `MM_PER_INCH = 25.4`, `MM_PER_MIL = 0.0254`, `inchToMm`, `milToMm`, `mmToMeters`, `metersToMm`.

## 2. The coordinate systems

| System | Origin | +X | +Y | Unit | Used by |
| --- | --- | --- | --- | --- | --- |
| **Symbol-local** | Centre of the symbol | right | **down** | mm | Symbol definitions; pin connection points lie on a 2.5 mm module |
| **Schematic sheet** | Top-left corner of the sheet | right | **down** | mm | `SchematicDocument` |
| **Footprint-local** | Centre of the footprint | right | **down**, looking at the top side | mm | Footprint definitions (defined for top mounting; pin 1 at the left / top-left) |
| **PCB / board** | Document origin (top-left of a new board) | right | **down**, looking at the top copper | mm | `PcbDocument` |
| **Screen** | Top-left of the canvas | right | down | CSS pixel | Both 2D editors |
| **World (3D viewer)** | Same origin as the board, on the **bottom** surface of the board | = board X | **up** (height) | mm | Three.js scene, right-handed, Z = board Y |
| **Fabrication** | Bottom-left corner of the board outline (default) or the document origin | right | **up** | mm | Gerber, drill, pick-and-place |
| **Asset (GLB)** | Footprint origin on the board surface | footprint +X | up | m | Component models; Z = footprint +Y |

## 3. Transformations

### 3.1 Symbol → sheet (`symbolToSheet`, `sheetToSymbol`)

Mirror first, then rotate, then translate. Rotation is **counter-clockwise on screen** in 90° steps:

\[
(x, y) \xrightarrow{\text{mirror}} (\pm x, y) \xrightarrow{R_{90k}} \begin{cases} (x, y) & 0^\circ \\ (y, -x) & 90^\circ \\ (-x, -y) & 180^\circ \\ (-y, x) & 270^\circ \end{cases} \xrightarrow{} (x + x_0,\; y + y_0)
\]

Pin directions follow the same transformation (`transformPinSide`). Connectivity never depends on these
positions: a wire end stores a reference to a pin, junction, power port or label.

### 3.2 Footprint → board (`footprintToBoard`, `boardToFootprint`, `padRotationOnBoard`)

For a footprint instance at \((x_0, y_0)\) with rotation \(\theta\) (degrees, counter-clockwise seen from the
**top** side) on side `top` or `bottom`:

\[
x' = \begin{cases} x & \text{top} \\ -x & \text{bottom} \end{cases}, \qquad
\begin{pmatrix} X \\ Y \end{pmatrix} = \begin{pmatrix} x_0 \\ y_0 \end{pmatrix} +
\begin{pmatrix} \cos\theta & \sin\theta \\ -\sin\theta & \cos\theta \end{pmatrix} \begin{pmatrix} x' \\ y \end{pmatrix}
\]

A pad that is rotated by \(\rho\) inside its footprint has the board rotation \(\theta + \rho\) on the top side and
\(\theta - \rho\) on the bottom side. Bottom-side parts are therefore mirrored about the footprint's local Y axis,
which is what turning a board over does.

### 3.3 Document ↔ screen (`documentToScreen`, `screenToDocument`, `zoomAt`, `fitView`)

\[
x_s = s \cdot (\pm x) + o_x, \qquad y_s = s \cdot y + o_y
\]

with the scale \(s\) in pixels per millimetre and the offset \((o_x, o_y)\) in pixels. The minus sign applies to the
PCB editor's bottom view (`flipped`), which mirrors X so the board is seen from below. Zooming keeps the document
point under the cursor fixed.

### 3.4 Board → world (`pcbToWorld`, `worldToPcb`)

\[
(X, Y, h) \mapsto (x_w, y_w, z_w) = (X,\; h,\; Y)
\]

where \(h\) is the height above the bottom surface of the board: the bottom surface is \(y_w = 0\), the top surface is
\(y_w = t\) (board thickness). The system is right-handed with +Y up: \(\hat{x} \times \hat{y} = \hat{z}\), and
\(\hat{z}\) is the board's +Y direction. Looking straight down with the camera's up vector on \(-\hat{z}\) reproduces
the 2D editor (board −Y at the top of the screen).

The viewer's "bottom" preset looks up from below with the board's +Y at the top of the screen and +X to the right
(the board is turned over top-to-bottom); the 2D editor's bottom view mirrors X instead. Both are consistent views of
the same geometry.

### 3.5 Component model placement (`modelPlacement`, `modelPointToWorld`, `attachModel`)

A model is in metres, +Y up, +X = footprint +X, +Z = footprint +Y, with its origin on the footprint origin at the
seating plane. For a footprint instance:

| | Top side | Bottom side |
| --- | --- | --- |
| Position | \((x_0,\; t,\; y_0)\) | \((x_0,\; 0,\; y_0)\) |
| Rotation (Euler order `YXZ`) | \(R_y(\theta)\) | \(R_y(\theta)\, R_z(180^\circ)\) |
| Scale | 1000 × `model.scale` (default 1) | same |

\(R_z(180^\circ)\) maps \((x, y, z) \mapsto (-x, -y, z)\): the part points downwards and its local X is mirrored — a
proper rotation, so the model is never reflected. A model-local point \((x, h, z)\) in millimetres lands at

\[
\begin{pmatrix} x_w \\ y_w \\ z_w \end{pmatrix} =
\begin{pmatrix} x_0 + x' \cos\theta + z \sin\theta \\ y_{\text{surface}} \pm h \\ y_0 - x' \sin\theta + z \cos\theta \end{pmatrix},
\qquad x' = \pm x
\]

which equals `footprintToBoard(x, z)` in the board plane. `FootprintDefinition.model` may add an offset
(millimetres: x, height, y), an XYZ rotation in degrees and a scale factor for assets that do not follow the
convention.

**Blender**: model the part with Blender X = footprint +X, Blender **−Y** = footprint +Y, Blender Z = up, origin on
the footprint origin at the board surface, in metres, and export glTF with "+Y Up". That produces exactly the asset
frame above.

This mapping is tested with the procedural asset `assets/test-models/test-dip8.glb` (pin-1 marker next to pad 1 for
rotations 0 / 90 / 180 / 270 / 33° on both sides) and in the running application (end-to-end scenario
"GLB test asset is loaded, scaled to millimetres and aligned with its footprint").

### 3.6 Board → fabrication (`pcbToFabNm`)

\[
x_f = X - X_{\text{origin}}, \qquad y_f = Y_{\text{origin}} - Y
\]

With the default origin `board_bottom_left`, \(X_{\text{origin}}\) is the smallest X of the outline and
\(Y_{\text{origin}}\) the **largest** Y (the bottom edge on screen), so all fabrication coordinates are non-negative
and Y points up. With `origin: 'document'` both origins are 0 (Y is only negated). The same transformation is used
for every Gerber layer, both drill files and the pick-and-place file; the Gerber files carry
`%TF.SameCoordinates%`.

Rotations in the pick-and-place file are counter-clockwise seen from the top for both sides (`top_view`, default)
or mirrored for bottom-side parts (`bottom_mirrored`, \(360^\circ - \theta\)).

## 4. Where each system is converted

| From → to | Function | File |
| --- | --- | --- |
| symbol → sheet | `symbolToSheet`, `transformPinSide` | `src/geometry/transform.ts` |
| footprint → board | `footprintToBoard`, `padRotationOnBoard` | `src/geometry/transform.ts` |
| board mm → integer nm | `mmToNm` (inside `flattenPcb`) | `src/pcb/flatten.ts` |
| document ↔ screen | `documentToScreen`, `screenToDocument` | `src/geometry/transform.ts` |
| board → world | `pcbToWorld`, `buildPcbScene` | `src/viewer3d/buildPcbScene.ts` |
| asset → world | `modelPlacement`, `attachModel` | `src/viewer3d/buildPcbScene.ts` |
| board → fabrication | `pcbToFabNm` | `src/export/manufacturing.ts` |
| nm → file text | `formatNmAsMm`, Gerber integer coordinates | `src/shared/units.ts`, `src/export/gerber/gerberWriter.ts` |
