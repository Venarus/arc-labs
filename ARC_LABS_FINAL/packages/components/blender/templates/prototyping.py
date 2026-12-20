"""Solderless breadboards, jumper wires and breakaway pin headers.

Breadboard frame: X along the length (row numbers increase with +X), column ``a`` nearest the viewer
(-Y), column ``j`` farthest (+Y). The board rests on the bench at Z = 0; tie points open at Z = height.
Every tie point is one GPU instance of a single tile (26 triangles with a square hole), in exactly the
order of the connection points in the metadata (``instanceIndex``).

Power rails follow the BusBoard BB830 / BB400 drawings: each distribution strip carries a "+" row with a
red line and a "-" row with a black line. On the strip next to column ``a`` the "+" row is the outer one,
on the strip next to column ``j`` the "+" row is the inner one; the nearest rail row lies 6.68 mm from
the outer terminal column (BB400M measurement drawing: 3.30 mm + 3.38 mm). On the physical boards the
legend is printed the other way up (it reads upright with row 1 on the right and column A at the far
side); the model prints it upright for its own default view.
"""
from __future__ import annotations

from nlgen.geometry import rounded_rect
from nlgen.materials import M

from .common import DECAL, HEADER_MATE, HEADER_PIN, HEADER_PITCH, HEADER_PLASTIC

PITCH = 2.54
COLUMNS = "abcdefghij"
TERMINAL_GRID = {letter: 4 + index for index, letter in enumerate("abcde")}
TERMINAL_GRID.update({letter: 11 + index for index, letter in enumerate("fghij")})
RAIL_ORDER = ("tp", "tn", "bp", "bn")
RAIL_GAP = 6.68          # outer terminal column to the nearest rail row
TIE_POINT_OPENING = 1.1
TIE_POINT_DEPTH = 6.5


def grid_y(index):
    return (index - 9.5) * PITCH


def rail_y(rail):
    """Y of a rail row: t/b = strip next to column j / a, p/n = the row printed "+" / "-"."""
    inner = grid_y(TERMINAL_GRID["j"]) + RAIL_GAP
    outer = inner + PITCH
    if rail[0] == "t":                      # strip beyond column j: "+" inner, "-" outer
        return inner if rail[1] == "p" else outer
    return -outer if rail[1] == "p" else -inner   # strip beyond column a: "+" outer, "-" inner


def breadboard_layout(rows, rails, rail_groups, rail_first):
    """Pure layout data shared by the geometry and the metadata: list of tie points."""
    def row_x(row):
        return (row - (rows + 1) / 2.0) * PITCH

    points = []
    for row in range(1, rows + 1):
        for letter in COLUMNS:
            group = "ae" if letter in "abcde" else "fj"
            points.append({
                "pin": f"r{row:02d}_{group}", "cp": f"{letter}{row}",
                "x": row_x(row), "y": grid_y(TERMINAL_GRID[letter]),
                "row": row, "column": letter,
            })
    rail_x = []
    if rails:
        rail_x = [row_x(rail_first + 6 * group + index) for group in range(rail_groups) for index in range(5)]
        for rail in RAIL_ORDER:
            for number, x in enumerate(rail_x, start=1):
                points.append({"pin": f"rail_{rail}", "cp": f"{rail}{number}", "x": x,
                               "y": rail_y(rail), "row": None, "column": rail})
    return points, rail_x, row_x


def breadboard(asm, rows=63, rails=True, rail_groups=10, rail_first=3.0, length=165.1, width=54.6,
               height=8.5, design="BB830", hole_style="square"):
    part = asm.part()
    top = height
    points, rail_x, row_x = breadboard_layout(rows, rails, rail_groups, rail_first)

    tile = asm.part("tie_points")
    tile.hole_cell(M.BB_BODY, M.BB_HOLE, (0.0, 0.0, 0.0), (PITCH, PITCH), TIE_POINT_OPENING, 3.2, chamfer=0.28,
                   shape=hole_style)
    tile.instances = [(point["x"], point["y"], top) for point in points]
    for index, point in enumerate(points):
        asm.pin(point["pin"], (point["x"], point["y"], top), direction=(0.0, 0.0, 1.0), cp=point["cp"],
                connector="breadboard-tie-point", shape="square", size=(TIE_POINT_OPENING,),
                length=TIE_POINT_DEPTH, export_node=False, instance=index)

    inset = 1.2
    x0, x1 = -length / 2.0 + inset, length / 2.0 - inset
    y0, y1 = -width / 2.0 + inset, width / 2.0 - inset
    part.prism(M.BB_BODY, rounded_rect(length, width, 1.5), 0.0, top,
               holes=[[(x0, y0), (x1, y0), (x1, y1), (x0, y1)]])
    part.quad(M.BB_BODY, (x0, y0, 0.0), (x0, y1, 0.0), (x1, y1, 0.0), (x1, y0, 0.0))

    def top_rect(xa, xb, ya, yb):
        if xb - xa > 1e-6 and yb - ya > 1e-6:
            part.quad(M.BB_BODY, (xa, ya, top), (xb, ya, top), (xb, yb, top), (xa, yb, top))

    def band(ya, yb):
        if yb - ya <= 1e-6:
            return
        if ya < 0.0 < yb and abs((yb - ya) - 2.0 * PITCH) < 1e-3:  # centre channel between e and f
            part.hole_cell(M.BB_BODY, M.BB_BODY, (0.0, (ya + yb) / 2.0, top), (x1 - x0, yb - ya),
                           (x1 - x0 - 4.0, 3.0), 2.6, chamfer=0.3)
        else:
            top_rect(x0, x1, ya, yb)

    tile_rows: dict = {}
    for point in points:
        tile_rows.setdefault(round(point["y"], 4), []).append(point["x"])
    cursor = y0
    for centre in sorted(tile_rows):
        low, high = centre - PITCH / 2.0, centre + PITCH / 2.0
        band(cursor, low)
        edge = x0
        for x in sorted(tile_rows[centre]):
            top_rect(edge, x - PITCH / 2.0, low, high)
            edge = x + PITCH / 2.0
        top_rect(edge, x1, low, high)
        cursor = high
    band(cursor, y1)

    # printed legend: row numbers, column letters, rail polarity lines
    surface = top + DECAL
    numbered = [1] + [row for row in range(5, rows + 1, 5)]
    for row in numbered:
        part.text(M.INK_BLACK, str(row), 1.2, at=(row_x(row), grid_y(4) - PITCH / 2.0 - 1.15, surface))
        part.text(M.INK_BLACK, str(row), 1.2, at=(row_x(row), grid_y(15) + PITCH / 2.0 + 1.15, surface))
    for letter in COLUMNS:   # column letters at the row-1 end only, as printed on the BusBoard boards
        y = grid_y(TERMINAL_GRID[letter])
        part.text(M.INK_BLACK, letter.upper(), 1.1, at=(row_x(1) - PITCH / 2.0 - 1.15, y, surface))
    if rails:
        line_length = rail_x[-1] - rail_x[0] + 3.0
        centre_x = (rail_x[-1] + rail_x[0]) / 2.0
        clearance = PITCH / 2.0 + 0.55
        for rail in RAIL_ORDER:
            positive = rail[1] == "p"
            y = rail_y(rail)
            # in both strips the order along +Y (from the edge beside column a to the edge beside
            # column j) is: red line, "+" row, "-" row, black line
            line_y = y - clearance if positive else y + clearance
            material = M.INK_RED if positive else M.INK_BLACK
            part.box(material, (centre_x, line_y, top + 0.012), (line_length, 0.5, 0.02))
            for side in (-1.0, 1.0):
                part.text(material, "+" if positive else "-", 1.5,
                          at=(centre_x + side * (line_length / 2.0 + 1.5), y, surface))

    asm.info["breadboard"] = {
        "design": design,
        "rows": rows,
        "columns": list(COLUMNS),
        "pitchMm": PITCH,
        "tiePointCount": len(points),
        "terminalStripCount": rows * 2,
        "terminalStripSize": 5,
        "centreChannelMm": 3.0 * PITCH,
        "powerRails": (
            [{"pin": f"rail_{rail}", "polarityLabel": "+" if rail.endswith("p") else "-",
              "strip": "top" if rail.startswith("t") else "bottom",
              "besideColumn": "j" if rail.startswith("t") else "a",
              "rowInStrip": "inner" if rail in ("tp", "bn") else "outer",
              "lineColour": "red" if rail.endswith("p") else "black", "tiePoints": len(rail_x),
              "segments": 1, "split": False} for rail in RAIL_ORDER] if rails else []
        ),
        "splitPowerRails": False,
        "railHoleOffsetRows": (rail_first - int(rail_first)) if rails else None,
        "railRowGapMm": RAIL_GAP if rails else None,
        "holeStyle": hole_style,
        "legend": {"rowNumbers": "1, 5, 10 ... on both sides of the terminal area",
                   "columnLetters": "A-J at the row-1 end",
                   "orientationNote": "printed upright for the default view; on the physical BusBoard boards the "
                                      "legend reads upright from the opposite side (row 1 on the right, column A far)"},
        "topSurfaceHeightMm": top,
        "tiePointOpeningMm": TIE_POINT_OPENING,
        "tiePointDepthMm": TIE_POINT_DEPTH,
        "instancedNode": "INST__tie_points",
        "instanceOrder": "connectionPoints[].instanceIndex",
        "acceptedLeadDiameterMm": [0.4, 0.7],
        "acceptedWireGaugeAwg": [21, 26],
    }


# --------------------------------------------------------------------------- jumper wires
HOUSING = 2.5
HOUSING_LENGTH = 14.0
WIRE_DIAMETER = 1.4
WIRE_EXIT = HOUSING_LENGTH + 1.2


def _jumper_end(asm, name, x, pin_id, gender):
    """One 'Dupont' crimp housing standing on its mating face (Z = 0), wire leaving upwards."""
    part = asm.part(name, pivot=(x, 0.0, 0.0))
    with asm.at((x, 0.0, 0.0)):
        if gender == "male":
            part.box2(M.GOLD, (-HEADER_PIN / 2.0, -HEADER_PIN / 2.0, -6.0),
                      (HEADER_PIN / 2.0, HEADER_PIN / 2.0, 1.0))
            part.prism(M.BLACK, rounded_rect(HOUSING, HOUSING, 0.3), 0.0, HOUSING_LENGTH)
            asm.pin(pin_id, (0.0, 0.0, 0.0), direction=(0.0, 0.0, -1.0), connector="dupont-male",
                    shape="square", size=(HEADER_PIN,), length=6.0, parent=name)
        else:
            with asm.at((0.0, 0.0, HOUSING_LENGTH), rot=(180.0, 0.0, 0.0)):
                part.socket_block(M.BLACK, M.RUBBER, (0.0, 0.0), 1, 1, HOUSING, 0.0, HOUSING_LENGTH,
                                  hole=0.9, depth=7.0, margin=HOUSING / 2.0)
            asm.pin(pin_id, (0.0, 0.0, 0.0), direction=(0.0, 0.0, -1.0), connector="dupont-female",
                    shape="square", size=(0.9,), length=6.5, parent=name)
        part.box(M.RUBBER, (0.0, -HOUSING / 2.0 - 0.005, 4.4), (1.5, 0.02, 2.4))
        part.cyl(M.WIRE, (0.0, 0.0, HOUSING_LENGTH), (0.0, 0.0, WIRE_EXIT), WIRE_DIAMETER / 2.0,
                 segments=8, caps=(False, True))
        asm.attach(f"wire_{pin_id}", (0.0, 0.0, WIRE_EXIT), (0.0, 0.0, 1.0), "wire-exit", parent=name)


def jumper(asm, ends=("male", "male"), span=25.4):
    """Jumper wire: two independent connector ends plus a replaceable preview wire body."""
    half = span / 2.0
    _jumper_end(asm, "end_a", -half, "a", ends[0])
    _jumper_end(asm, "end_b", half, "b", ends[1])
    rise = max(9.0, span * 0.4)
    control = [(-half, WIRE_EXIT), (-half, WIRE_EXIT + rise * 1.33), (half, WIRE_EXIT + rise * 1.33), (half, WIRE_EXIT)]
    path = []
    for step in range(15):
        t = step / 14.0
        weights = ((1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3)
        path.append((sum(w * p[0] for w, p in zip(weights, control)), 0.0,
                     sum(w * p[1] for w, p in zip(weights, control))))
    wire = asm.part("wire_preview")
    wire.tube(M.WIRE, path, WIRE_DIAMETER / 2.0, segments=6, caps=(False, False))
    asm.dynamic(M.WIRE, "wire-colour", "color")
    asm.movable("end_a", "free-end", (0.0, 0.0, 1.0), (0.0, 0.0), parameter=None,
                note_tr="A ucu bağımsız konumlandırılır; kablo gövdesi 3B motor tarafından üretilir.")
    asm.movable("end_b", "free-end", (0.0, 0.0, 1.0), (0.0, 0.0), parameter=None,
                note_tr="B ucu bağımsız konumlandırılır; kablo gövdesi 3B motor tarafından üretilir.")
    asm.info["wire"] = {
        "ends": [
            {"node": "PART__end_a", "pin": "a", "gender": ends[0], "attachPoint": "wire_a"},
            {"node": "PART__end_b", "pin": "b", "gender": ends[1], "attachPoint": "wire_b"},
        ],
        "previewNode": "PART__wire_preview",
        "previewSpanMm": span,
        "insulationDiameterMm": WIRE_DIAMETER,
        "conductor": "26 AWG stranded copper (typical)",
        "nominalLengthMm": 200.0,
        "minBendRadiusMm": 4.0,
        "housingMm": [HOUSING, HOUSING, HOUSING_LENGTH],
        "dynamicBody": True,
    }


def jumper_end(asm, gender="male"):
    """Stand-alone connector end for engines that build wires dynamically."""
    _jumper_end(asm, "body", 0.0, "contact", gender)
    asm.info["connectorEnd"] = {
        "gender": gender, "housingMm": [HOUSING, HOUSING, HOUSING_LENGTH],
        "wireExitHeightMm": WIRE_EXIT, "insulationDiameterMm": WIRE_DIAMETER,
    }


# --------------------------------------------------------------------------- pin header
def pin_header(asm, count=40, tail=3.0):
    """Breakaway 1xN male header, 2.54 mm pitch. Each pin exposes a tail and a mating end."""
    part = asm.part()
    half = (HEADER_PITCH - 0.1) / 2.0
    bevel = 0.45
    for index in range(count):
        x = (index - (count - 1) / 2.0) * HEADER_PITCH
        outline = [(x - half + bevel, -half), (x + half - bevel, -half), (x + half, -half + bevel),
                   (x + half, half - bevel), (x + half - bevel, half), (x - half + bevel, half),
                   (x - half, half - bevel), (x - half, -half + bevel)]
        part.prism(M.BLACK, outline, 0.0, HEADER_PLASTIC, crease=0.0)
        part.box2(M.GOLD, (x - HEADER_PIN / 2.0, -HEADER_PIN / 2.0, -tail),
                  (x + HEADER_PIN / 2.0, HEADER_PIN / 2.0, HEADER_PLASTIC + HEADER_MATE))
        pin = f"p{index + 1}"
        asm.pin(pin, (x, 0.0, 0.0), direction=(0.0, 0.0, -1.0), cp="tail", connector="header-pin-0.64",
                shape="square", size=(HEADER_PIN,), length=tail)
        asm.pin(pin, (x, 0.0, HEADER_PLASTIC), direction=(0.0, 0.0, 1.0), cp="top",
                connector="header-pin-0.64", shape="square", size=(HEADER_PIN,), length=HEADER_MATE)
