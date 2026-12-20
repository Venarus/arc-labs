"""Generate breadboard alignment fixtures from the real component metadata.

    python scripts/generate_fixtures.py

For every fixture the script takes an explicit pin -> tie-point assignment, solves the placement
(rotation in 90 degree steps about +Y plus a translation) and stores the transform together with the
residual. tests/breadboard.test.ts recomputes the same world positions with the TypeScript math, and
blender/scripts/render_fixture.py builds the scene from the exported GLB files.
"""
from __future__ import annotations

import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUTPUT = os.path.join(ROOT, "tests", "fixtures", "breadboard_alignment.json")
MAX_RESIDUAL_MM = 0.06


def load(component_id):
    with open(os.path.join(ROOT, "assets", "metadata", f"{component_id}.json"), "r", encoding="utf-8") as handle:
        return json.load(handle)


def tie_points(board):
    return {point["id"]: (point["position"], pin["id"]) for pin in board["pins"] for point in pin["connectionPoints"]}


def connection_point(definition, pin_id, point_id=None):
    pin = next(pin for pin in definition["pins"] if pin["id"] == pin_id)
    if point_id is None:
        return pin["connectionPoints"][0]
    return next(point for point in pin["connectionPoints"] if point["id"] == point_id)


def rotate_y(position, degrees):
    cosine, sine = math.cos(math.radians(degrees)), math.sin(math.radians(degrees))
    x, y, z = position
    return (x * cosine + z * sine, y, -x * sine + z * cosine)


def solve(definition, board, assignment):
    """assignment: list of (pin, connection point or None, tie point). Returns (transform, residual, rows)."""
    targets = tie_points(board)
    best = None
    for degrees in (0, 90, 180, 270):
        first_pin, first_point, first_tie = assignment[0]
        local = rotate_y(connection_point(definition, first_pin, first_point)["position"], degrees)
        target = targets[first_tie][0]
        offset = tuple(target[axis] - local[axis] for axis in range(3))
        residual = 0.0
        for pin, point, tie in assignment:
            rotated = rotate_y(connection_point(definition, pin, point)["position"], degrees)
            world = tuple(rotated[axis] + offset[axis] for axis in range(3))
            residual = max(residual, math.dist(world, targets[tie][0]))
        if best is None or residual < best[1]:
            best = (degrees, residual, offset)
    degrees, residual, offset = best
    transform = {"position": {"x": round(offset[0], 4), "y": round(offset[1], 4), "z": round(offset[2], 4)},
                 "rotation": {"x": 0, "y": degrees, "z": 0}}
    rows = [{"pin": pin, "connectionPoint": connection_point(definition, pin, point)["id"], "tiePoint": tie,
             "breadboardPin": targets[tie][1]} for pin, point, tie in assignment]
    return transform, residual, rows


def fixture(name, description, board_id, component_id, assignment, instance_id):
    board = load(board_id)
    definition = load(component_id)
    transform, residual, rows = solve(definition, board, assignment)
    if residual > MAX_RESIDUAL_MM:
        raise SystemExit(f"fixture {name}: residual {residual:.3f} mm exceeds {MAX_RESIDUAL_MM} mm")
    return {"name": name, "descriptionTr": description, "breadboard": board_id, "component": component_id,
            "instanceId": instance_id, "transform": transform, "connections": rows,
            "maxResidualMm": round(residual, 5)}


def jumper_fixture(name, description, board_id, component_id, end_a_tie, end_b_tie, instance_id):
    board = load(board_id)
    definition = load(component_id)
    targets = tie_points(board)
    part_transforms = {}
    rows = []
    for pin, tie in (("a", end_a_tie), ("b", end_b_tie)):
        point = connection_point(definition, pin)
        position = targets[tie][0]
        part_transforms[point["parentNode"]] = {
            "position": {"x": position[0], "y": position[1], "z": position[2]}, "rotation": {"x": 0, "y": 0, "z": 0}}
        rows.append({"pin": pin, "connectionPoint": point["id"], "tiePoint": tie, "breadboardPin": targets[tie][1]})
    return {"name": name, "descriptionTr": description, "breadboard": board_id, "component": component_id,
            "instanceId": instance_id,
            "transform": {"position": {"x": 0, "y": 0, "z": 0}, "rotation": {"x": 0, "y": 0, "z": 0}},
            "partTransforms": part_transforms, "connections": rows, "maxResidualMm": 0.0}


def main():
    half = "breadboard-half-400"
    full = "breadboard-full-830"
    pico_pins = load("board-raspberry-pi-pico")["pins"]
    pico_assignment = []
    for pin in pico_pins:
        for point in pin["connectionPoints"]:
            number = int(point["id"][3:])
            tie = f"c{number}" if number <= 20 else f"h{41 - number}"
            pico_assignment.append((pin["id"], point["id"], tie))
    pico_assignment.sort(key=lambda item: int(item[1][3:]))

    circuit = [
        fixture("resistor", "Eksenel direnç c5–c9 deliklerine (4 delik aralıkla) oturur.", half, "resistor-axial",
                [("1", None, "c5"), ("2", None, "c9")], "R1"),
        fixture("led", "5 mm LED: anot d9, katot d10.", half, "led-5mm",
                [("anode", None, "d9"), ("cathode", None, "d10")], "D1"),
        jumper_fixture("jumper-supply", "Erkek–erkek atlama kablosu: üst + hattı (tp1) ile a5 arasında.", half,
                       "jumper-wire-mm", "tp1", "a5", "W1"),
        jumper_fixture("jumper-return", "Erkek–erkek atlama kablosu: a10 ile alt − hattı (bn1) arasında.", half,
                       "jumper-wire-mm", "a10", "bn1", "W2"),
    ]
    extra = [
        fixture("ic-dip8", "NE555 (DIP-8) orta kanalı e15–e18 / f15–f18 deliklerinde ortalar.", half, "ic-ne555-dip8",
                [("p1", None, "e15"), ("p2", None, "e16"), ("p3", None, "e17"), ("p4", None, "e18"),
                 ("p5", None, "f18"), ("p6", None, "f17"), ("p7", None, "f16"), ("p8", None, "f15")], "U1"),
        fixture("ic-dip16", "74HC595 (DIP-16) e20–e27 / f20–f27 deliklerine oturur.", half, "ic-74hc595-dip16",
                [(f"p{k}", None, f"e{19 + k}") for k in range(1, 9)] + [(f"p{k}", None, f"f{36 - k}") for k in range(9, 17)],
                "U2"),
        fixture("push-button", "6 mm buton orta kanalı aşar: 1–2 uçları e12/f12, 3–4 uçları e14/f14 deliklerine oturur.",
                half, "button-tactile-6mm",
                [("p1", None, "e12"), ("p2", None, "f12"), ("p3", None, "e14"), ("p4", None, "f14")], "SW1"),
        fixture("electrolytic", "Radyal elektrolitik kondansatör (2,5 mm aralık) g2–g3 deliklerine 0,02 mm sapmayla oturur.",
                half, "capacitor-electrolytic-radial", [("pos", None, "g2"), ("neg", None, "g3")], "C1"),
        fixture("transistor", "2N3904 (TO-92) bacakları h5, h6, h7 deliklerine oturur.", half, "transistor-npn-2n3904",
                [("e", None, "h5"), ("b", None, "h6"), ("c", None, "h7")], "Q1"),
        fixture("pico", "Raspberry Pi Pico 40 pini tam boy breadboard'da c1–c20 / h20–h1 deliklerine oturur.", full,
                "board-raspberry-pi-pico", pico_assignment, "A1"),
        fixture("nano", "Arduino Nano d5–d19 / h5–h19 sütunlarına oturur (0,6 inç sıra aralığı).", full,
                "board-arduino-nano",
                [(pin, "row_a", f"d{5 + k}") for k, pin in enumerate(
                    ["d13", "3v3", "aref", "a0", "a1", "a2", "a3", "a4", "a5", "a6", "a7", "5v", "reset", "gnd", "vin"])]
                + [(pin, "row_b", f"h{5 + k}") for k, pin in enumerate(
                    ["d12", "d11", "d10", "d9", "d8", "d7", "d6", "d5", "d4", "d3", "d2", "gnd", "reset", "d0", "d1"])],
                "A2"),
    ]
    board = load(half)
    document = {
        "schemaVersion": "1.0.0",
        "generatedBy": "scripts/generate_fixtures.py",
        "units": {"length": "mm", "rotation": "deg"},
        "toleranceMm": MAX_RESIDUAL_MM,
        "breadboardInstance": {"id": "BB1", "transform": {"position": {"x": 0, "y": 0, "z": 0},
                                                           "rotation": {"x": 0, "y": 0, "z": 0}}},
        "exampleCircuit": {
            "descriptionTr": "Üst + hattından dirence, dirençten LED'e ve LED'den alt − hattına giden basit LED devresi.",
            "breadboard": half,
            "fixtures": circuit,
            "expectedNets": [
                sorted(["BB1:rail_tp", "BB1:r05_ae", "R1:1", "W1:a", "W1:b"]),
                sorted(["BB1:r09_ae", "R1:2", "D1:anode"]),
                sorted(["BB1:r10_ae", "BB1:rail_bn", "D1:cathode", "W2:a", "W2:b"]),
            ],
        },
        "alignmentFixtures": extra,
        "topSurfaceHeightMm": board["extensions"]["breadboard"]["topSurfaceHeightMm"],
    }
    os.makedirs(os.path.dirname(OUTPUT), exist_ok=True)
    with open(OUTPUT, "w", encoding="utf-8", newline="\n") as handle:
        json.dump(document, handle, ensure_ascii=False, indent=1)
        handle.write("\n")
    worst = max(item["maxResidualMm"] for item in circuit + extra)
    print(f"wrote {len(circuit) + len(extra)} fixtures, worst residual {worst:.4f} mm -> {os.path.relpath(OUTPUT, ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
