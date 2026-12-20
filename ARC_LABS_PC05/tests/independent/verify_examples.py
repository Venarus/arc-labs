"""
Independent verification of the example boards with Shapely.

This script does NOT use any code of @notreda/pcb-schematic for its geometry.
It rebuilds the copper of every example from the plain data files

    examples/<id>/project.json      project (components, nets, PCB document)
    assets/footprints/*.json        exported footprint definitions
    SYMBOL_CATALOG.json             pin id / pin number of every component definition

with Shapely (GEOS) and checks, per example:

  1. clearance   every pair of copper shapes of different nets on a common layer
                 is at least rules.minClearance apart (and never overlaps);
  2. routing     all pads of a net are joined by touching copper (0 unrouted);
  3. board edge  all copper lies inside the outline, rules.minCopperToEdge away
                 from the outline and from cutouts;
  4. holes       drilled holes keep rules.minHoleToHole.

It then compares its numbers with the built-in DRC on deliberately damaged
boards: a track stub is driven from one pad towards the nearest pad of another
net, and the smallest clearance measured here must equal the value the DRC
reports (within 1 micrometre). That part needs Node.js (npx tsx).

Usage:  python tests/independent/verify_examples.py [--no-drc] [--out <file>]
Requires Python 3.9+, numpy and Shapely 2.x.  Exit code 0 = everything agrees.
"""
from __future__ import annotations

import copy
import json
import math
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
import shapely
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import transform
from shapely.strtree import STRtree

ROOT = Path(__file__).resolve().parents[2]
QUAD_SEGS = 64          # segments per quarter circle: polygon error < 1e-4 of the radius
TOLERANCE = 1e-6        # millimetres
COPPER_LAYERS = ["top_copper", "inner1_copper", "inner2_copper", "bottom_copper"]
SEARCH_RADIUS = 5.0     # millimetres around every shape that are searched for foreign copper


def load_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def load_libraries():
    footprints = {}
    for entry in load_json(ROOT / "assets" / "footprints" / "index.json"):
        footprints[entry["id"]] = load_json(ROOT / "assets" / "footprints" / entry["file"])
    catalog = load_json(ROOT / "SYMBOL_CATALOG.json")
    pins = {}
    for symbol in catalog["symbols"]:
        by_number = {}
        for pin in symbol["pins"]:
            by_number.setdefault(pin["number"], pin["id"])
        pins[symbol["componentDefinitionId"]] = by_number
        for alias in symbol.get("aliases", []):
            pins[alias] = by_number
    return footprints, pins


def rotate_ccw_screen(x, y, degrees):
    """Counter-clockwise on screen in a frame whose +Y axis points down."""
    angle = math.radians(degrees)
    cos, sin = math.cos(angle), math.sin(angle)
    return x * cos + y * sin, -x * sin + y * cos


def placer(instance):
    """Footprint-local millimetres -> board millimetres (bottom side mirrors local X first)."""
    bottom = instance["side"] == "bottom"

    def apply(x, y, z=None):
        x = np.asarray(x, dtype=float)
        y = np.asarray(y, dtype=float)
        if bottom:
            x = -x
        rx, ry = rotate_ccw_screen(x, y, instance["rotation"])
        return rx + instance["x"], ry + instance["y"]

    return apply


def pad_shape(pad):
    """Copper of a pad in footprint-local coordinates."""
    width, height = pad["width"], pad["height"]
    kind = pad["shape"]
    if kind == "circle" or (kind == "oval" and abs(width - height) < 1e-12):
        shape = Point(0, 0).buffer(min(width, height) / 2, quad_segs=QUAD_SEGS)
    elif kind == "oval":
        half = abs(width - height) / 2
        core = LineString([(-half, 0), (half, 0)]) if width > height else LineString([(0, -half), (0, half)])
        shape = core.buffer(min(width, height) / 2, quad_segs=QUAD_SEGS)
    elif kind == "roundrect":
        radius = min(width, height) * pad.get("cornerRatio", 0.25)
        shape = box(-width / 2 + radius, -height / 2 + radius, width / 2 - radius, height / 2 - radius).buffer(radius, quad_segs=QUAD_SEGS)
    else:
        shape = box(-width / 2, -height / 2, width / 2, height / 2)
    rotation = pad.get("rotation", 0)

    def to_footprint(x, y, z=None):
        rx, ry = rotate_ccw_screen(np.asarray(x, dtype=float), np.asarray(y, dtype=float), rotation)
        return rx + pad["x"], ry + pad["y"]

    return transform(to_footprint, shape)


def collect(project, footprints, pins_of):
    """Copper items, drilled holes and the board polygon of a project."""
    pcb = project["pcb"]
    stack = [layer for layer in COPPER_LAYERS if layer in pcb["stackup"]["copperLayers"]]
    components = {component["id"]: component for component in project["components"]}
    net_of_pin = {}
    for net in project["nets"]:
        for pin in net["pins"]:
            net_of_pin[(pin["componentId"], pin["pinId"])] = net["id"]
    items, holes = [], []
    lonely = 0
    for instance in pcb["footprints"]:
        definition = footprints[instance["footprintId"]]
        to_board = placer(instance)
        component = components.get(instance["componentId"])
        by_number = pins_of.get(component["definitionId"], {}) if component else {}
        pad_map = (component or {}).get("padMap") or {}
        for index, pad in enumerate(definition["pads"]):
            centre_x, centre_y = (float(value) for value in to_board(pad["x"], pad["y"]))
            drill = pad.get("drill")
            if drill:
                holes.append({"x": centre_x, "y": centre_y, "d": drill["diameter"], "what": f"pad {instance['id']}#{index}"})
            if pad["type"] == "npth":
                continue
            pin_id = pad_map.get(pad["number"], by_number.get(pad["number"]))
            net = net_of_pin.get((instance["componentId"], pin_id)) if pin_id else None
            if net is None:
                lonely += 1
                net = f"(no net {lonely})"
            if pad["type"] == "smd":
                layers = {"bottom_copper" if instance["side"] == "bottom" else "top_copper"} & set(stack)
            else:
                layers = set(stack)
            items.append({
                "kind": "pad",
                "id": f"{instance['id']}:{pad['number']}",
                "net": net,
                "layers": layers,
                "geom": transform(to_board, pad_shape(pad)),
                "group": (instance["id"], pad["number"]) if definition.get("internallyConnectedPads") and pad["number"] else None,
                "x": centre_x,
                "y": centre_y,
            })
    for track in pcb["tracks"]:
        line = LineString([(track["x1"], track["y1"]), (track["x2"], track["y2"])])
        geom = line.buffer(track["width"] / 2, quad_segs=QUAD_SEGS) if line.length > 0 else Point(track["x1"], track["y1"]).buffer(track["width"] / 2, quad_segs=QUAD_SEGS)
        items.append({"kind": "track", "id": track["id"], "net": track["netId"], "layers": {track["layer"]} & set(stack), "geom": geom, "group": None})
    for via in pcb["vias"]:
        items.append({"kind": "via", "id": via["id"], "net": via["netId"], "layers": set(stack), "geom": Point(via["x"], via["y"]).buffer(via["diameter"] / 2, quad_segs=QUAD_SEGS), "group": None})
        holes.append({"x": via["x"], "y": via["y"], "d": via["drill"], "what": f"via {via['id']}"})
    for zone in pcb["zones"]:
        for index, polygon in enumerate((zone.get("fill") or {}).get("polygons", [])):
            geom = Polygon([(p["x"], p["y"]) for p in polygon["outer"]], [[(p["x"], p["y"]) for p in hole] for hole in polygon["holes"]])
            items.append({"kind": "zone", "id": f"{zone['id']}#{index}", "net": zone["netId"], "layers": {zone["layer"]} & set(stack), "geom": geom, "group": None})
    for hole in pcb["holes"]:
        holes.append({"x": hole["x"], "y": hole["y"], "d": hole["diameter"], "what": f"hole {hole['id']}"})
        if hole["plated"] and hole["padDiameter"] > 0:
            lonely += 1
            items.append({"kind": "hole", "id": hole["id"], "net": f"(no net {lonely})", "layers": set(stack), "geom": Point(hole["x"], hole["y"]).buffer(hole["padDiameter"] / 2, quad_segs=QUAD_SEGS), "group": None})
    board = Polygon(
        [(p["x"], p["y"]) for p in pcb["board"]["outline"]],
        [[(p["x"], p["y"]) for p in cutout["points"]] for cutout in pcb["board"]["cutouts"]],
    )
    return items, holes, board


def check(project, footprints, pins_of, focus_id=None):
    """Runs the four checks. With focus_id, also returns the smallest clearance of that item to foreign copper."""
    rules = project["pcb"]["rules"]
    items, holes, board = collect(project, footprints, pins_of)
    geoms = [item["geom"] for item in items]
    tree = STRtree(geoms)
    clearance = rules["minClearance"]
    smallest = math.inf
    smallest_pair = None
    violations = 0
    focus_smallest = math.inf
    parent = list(range(len(items)))

    def find(index):
        while parent[index] != index:
            parent[index] = parent[parent[index]]
            index = parent[index]
        return index

    for i, item in enumerate(items):
        for j in tree.query(item["geom"].buffer(max(clearance + 0.01, SEARCH_RADIUS))):
            j = int(j)
            if j <= i:
                continue
            other = items[j]
            if not (item["layers"] & other["layers"]):
                continue
            if item["net"] == other["net"]:
                if item["geom"].intersects(other["geom"]):
                    parent[find(i)] = find(j)
                continue
            distance = item["geom"].distance(other["geom"])
            if distance < smallest:
                smallest, smallest_pair = distance, (item["id"], other["id"])
            if distance < clearance - TOLERANCE:
                violations += 1
            if focus_id in (item["id"], other["id"]):
                focus_smallest = min(focus_smallest, distance)
    # Pads that are joined inside the part (same pad number, flagged by the footprint).
    groups = {}
    for index, item in enumerate(items):
        if item["group"] is not None:
            first = groups.setdefault(item["group"], index)
            parent[find(index)] = find(first)
    unrouted = 0
    pads_by_net = {}
    for index, item in enumerate(items):
        if item["kind"] == "pad" and not str(item["net"]).startswith("(no net"):
            pads_by_net.setdefault(item["net"], set()).add(find(index))
    for roots in pads_by_net.values():
        unrouted += len(roots) - 1
    # Board edge.
    edge = rules["minCopperToEdge"]
    smallest_edge = math.inf
    edge_violations = 0
    outside = 0
    boundary = board.boundary
    for item in items:
        if not item["layers"]:
            continue
        if not board.contains(item["geom"]):
            outside += 1
            continue
        distance = item["geom"].distance(boundary)
        smallest_edge = min(smallest_edge, distance)
        if distance < edge - TOLERANCE:
            edge_violations += 1
    # Hole to hole.
    hole_gap = rules["minHoleToHole"]
    smallest_hole_gap = math.inf
    hole_violations = 0
    for i, first in enumerate(holes):
        for second in holes[i + 1:]:
            gap = math.hypot(first["x"] - second["x"], first["y"] - second["y"]) - first["d"] / 2 - second["d"] / 2
            smallest_hole_gap = min(smallest_hole_gap, gap)
            if gap < hole_gap - TOLERANCE:
                hole_violations += 1
    return {
        "copperShapes": len(items),
        "drilledHoles": len(holes),
        "requiredClearanceMm": clearance,
        "smallestForeignClearanceMm": None if math.isinf(smallest) else round(smallest, 6),
        "smallestForeignClearancePair": smallest_pair,
        "clearanceViolations": violations,
        "unroutedConnections": unrouted,
        "requiredEdgeClearanceMm": edge,
        "smallestEdgeClearanceMm": None if math.isinf(smallest_edge) else round(smallest_edge, 6),
        "edgeViolations": edge_violations,
        "copperOutsideBoard": outside,
        "requiredHoleGapMm": hole_gap,
        "smallestHoleGapMm": None if math.isinf(smallest_hole_gap) else round(smallest_hole_gap, 6),
        "holeGapViolations": hole_violations,
        "focusSmallestMm": None if math.isinf(focus_smallest) else focus_smallest,
        "_items": items,
    }


def damaged_copy(project, footprints, pins_of):
    """
    Adds a track stub from a pad towards the nearest pad of another net.

    The stub is made as long as possible while it still keeps a gap of a few
    hundredths of a millimetre to foreign copper (a clearance violation with a
    non-zero distance that both checkers have to measure). When no such length
    exists the stub is left at 75 % of the way, which is a plain short circuit.
    """
    items, _holes, _board = collect(project, footprints, pins_of)
    pads = [item for item in items if item["kind"] == "pad" and not str(item["net"]).startswith("(no net")]
    best = None
    for i, first in enumerate(pads):
        for second in pads[i + 1:]:
            common = first["layers"] & second["layers"]
            if first["net"] == second["net"] or not common:
                continue
            distance = math.hypot(first["x"] - second["x"], first["y"] - second["y"])
            if best is None or distance < best[0] - 1e-9:
                best = (distance, first, second, sorted(common, key=COPPER_LAYERS.index)[0])
    if best is None:
        return None
    _distance, first, second, layer = best
    rules = project["pcb"]["rules"]

    def with_stub(fraction):
        mutated = copy.deepcopy(project)
        stub = {
            "id": "independent_check_stub",
            "netId": first["net"],
            "layer": layer,
            "width": rules["defaultTrackWidth"],
            "x1": round(first["x"], 6),
            "y1": round(first["y"], 6),
            "x2": round(first["x"] + fraction * (second["x"] - first["x"]), 6),
            "y2": round(first["y"] + fraction * (second["y"] - first["y"]), 6),
        }
        mutated["pcb"]["tracks"].append(stub)
        return mutated, stub

    for fraction in np.linspace(0.74, 0.02, 145):
        mutated, stub = with_stub(float(fraction))
        gap = check(mutated, footprints, pins_of, focus_id=stub["id"])["focusSmallestMm"]
        if gap is not None and 0.02 < gap < rules["minClearance"] - 0.02:
            return mutated, stub
    return with_stub(0.75)


def run_builtin_drc(files):
    npx = shutil.which("npx") or shutil.which("npx.cmd")
    if not npx:
        return None
    completed = subprocess.run([npx, "tsx", "tests/independent/drc-cli.ts", *[str(file) for file in files]], cwd=ROOT, capture_output=True, text=True, encoding="utf-8")
    if completed.returncode != 0:
        raise RuntimeError(f"built-in DRC failed: {completed.stderr[-800:]}")
    return json.loads(completed.stdout.strip().splitlines()[-1])


def main(argv):
    use_drc = "--no-drc" not in argv
    out = Path(argv[argv.index("--out") + 1]) if "--out" in argv else ROOT / "tests" / "independent" / "shapely-report.json"
    footprints, pins_of = load_libraries()
    examples = [entry["id"] for entry in load_json(ROOT / "examples" / "index.json")]
    report = {
        "tool": f"Shapely {shapely.__version__} (GEOS {shapely.geos_version_string}), Python {sys.version.split()[0]}",
        "method": "see the module docstring of tests/independent/verify_examples.py",
        "toleranceMm": TOLERANCE,
        "examples": [],
        "damagedBoards": [],
    }
    problems = []
    damaged = {}
    with tempfile.TemporaryDirectory() as temporary:
        for example in examples:
            project = load_json(ROOT / "examples" / example / "project.json")
            result = check(project, footprints, pins_of)
            result.pop("_items")
            result.pop("focusSmallestMm")
            committed = load_json(ROOT / "examples" / example / "drc.json")
            result = {"example": example, **result, "builtInDrc": {"errors": committed["errorCount"], "unrouted": committed["unroutedCount"]}}
            clean = result["clearanceViolations"] == 0 and result["unroutedConnections"] == 0 and result["edgeViolations"] == 0 and result["copperOutsideBoard"] == 0 and result["holeGapViolations"] == 0
            result["agreesWithBuiltInDrc"] = clean == (committed["errorCount"] == 0 and committed["unroutedCount"] == 0)
            result["clean"] = clean
            report["examples"].append(result)
            if not clean or not result["agreesWithBuiltInDrc"]:
                problems.append(f"{example}: independent check is not clean or disagrees with the built-in DRC")
            mutation = damaged_copy(project, footprints, pins_of)
            if mutation:
                mutated, stub = mutation
                path = Path(temporary) / f"{example}.json"
                path.write_text(json.dumps(mutated), encoding="utf-8")
                measured = check(mutated, footprints, pins_of, focus_id=stub["id"])
                damaged[str(path)] = {"example": example, "stub": stub, "shapelyMm": measured["focusSmallestMm"], "required": measured["requiredClearanceMm"]}
        builtin = run_builtin_drc(list(damaged)) if use_drc and damaged else None
        for path, entry in damaged.items():
            row = {"example": entry["example"], "stubLayer": entry["stub"]["layer"], "shapelySmallestClearanceMm": None if entry["shapelyMm"] is None else round(entry["shapelyMm"], 6)}
            shapely_violates = entry["shapelyMm"] is not None and entry["shapelyMm"] < entry["required"] - TOLERANCE
            row["shapelyReportsViolation"] = shapely_violates
            if builtin is not None:
                found = [
                    violation for violation in builtin[path]["violations"]
                    if violation["ruleId"] in ("DRC_CLEARANCE", "DRC_SHORT") and any(obj["id"] == entry["stub"]["id"] for obj in violation["objects"])
                ]
                values = [0.0 if violation["ruleId"] == "DRC_SHORT" else violation["actual"] for violation in found]
                row["builtInSmallestClearanceMm"] = min(values) if values else None
                row["builtInReportsViolation"] = bool(values)
                if shapely_violates != bool(values):
                    row["agrees"] = False
                elif not values:
                    row["agrees"] = True
                else:
                    row["differenceMm"] = round(abs(min(values) - entry["shapelyMm"]), 6)
                    row["agrees"] = row["differenceMm"] <= 0.001
                if not row["agrees"]:
                    problems.append(f"{entry['example']}: damaged board – built-in DRC and Shapely disagree: {row}")
            report["damagedBoards"].append(row)
    report["builtInDrcCompared"] = builtin is not None
    report["problems"] = problems
    report["ok"] = not problems
    out.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    for row in report["examples"]:
        print(f"{row['example']:24s} shapes {row['copperShapes']:4d}  min clearance {row['smallestForeignClearanceMm']}  unrouted {row['unroutedConnections']}  min edge {row['smallestEdgeClearanceMm']}  clean {row['clean']}")
    for row in report["damagedBoards"]:
        print(f"damaged {row['example']:24s} shapely {row['shapelySmallestClearanceMm']}  built-in {row.get('builtInSmallestClearanceMm', 'n/a')}  agrees {row.get('agrees', 'n/a')}")
    print("OK" if report["ok"] else "PROBLEMS:\n  " + "\n  ".join(problems))
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
