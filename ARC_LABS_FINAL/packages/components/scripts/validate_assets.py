"""Automated validation of every generated asset against its metadata.

Usage (any Python 3.10+; numpy enables the anchor-to-geometry proximity check):

    python scripts/validate_assets.py                 # validate everything, update metadata
    python scripts/validate_assets.py --only led-5mm  # one component
    python scripts/validate_assets.py --no-update     # read-only run

Exit code 0 means every validated component passed and the catalog is complete.
"""
from __future__ import annotations

import argparse
import datetime
import json
import math
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.dont_write_bytecode = True  # keep the transferable folder free of __pycache__ folders
for search_path in (HERE, os.path.join(ROOT, "blender", "scripts"), os.path.join(ROOT, "blender")):
    if search_path not in sys.path:
        sys.path.insert(0, search_path)

from nl_glb import Glb, GlbError, np, point_triangles_distance  # noqa: E402
from nlgen.catalog import TARGET_COMPONENT_COUNT  # noqa: E402
from nlgen.connectors import female_like, is_known  # noqa: E402
from nlgen.materials import BY_NAME  # noqa: E402
from nlgen.spec import CATEGORIES, PIN_TYPES, SCHEMA_VERSION, UNIT_SYMBOLS  # noqa: E402

VALIDATOR_VERSION = "1.0.0"
POSITION_TOLERANCE_MM = 0.01
BOUNDS_TOLERANCE_MM = 0.06
REQUIRED_FIELDS = (
    "schemaVersion", "id", "typeNumber", "category", "names", "description", "referenceDesignatorPrefix",
    "variant", "mounting", "physical", "pins", "electrical", "schematic", "pcb", "assets", "materials",
    "modelStats", "capabilities", "validation", "references", "provenance",
)


def is_safe_relative(path):
    """Portable relative path: forward slashes, no drive, no scheme, no parent traversal."""
    if not isinstance(path, str) or not path:
        return False
    if path.startswith(("/", "\\")) or "\\" in path or ":" in path:
        return False
    return all(part not in ("", ".", "..") for part in path.split("/"))


def png_size(path):
    with open(path, "rb") as handle:
        header = handle.read(24)
    if len(header) < 24 or header[:8] != b"\x89PNG\r\n\x1a\n":
        return None
    return struct.unpack(">II", header[16:24])


def png_text_chunks(path):
    """Names of the text / time chunks of a PNG file (render stamps, dates, source paths)."""
    with open(path, "rb") as handle:
        data = handle.read()
    found = []
    offset = 8
    while offset + 12 <= len(data):
        length = struct.unpack(">I", data[offset:offset + 4])[0]
        kind = data[offset + 4:offset + 8]
        if kind in (b"tEXt", b"zTXt", b"iTXt", b"tIME"):
            found.append(kind.decode("ascii"))
        offset += 12 + length
    return found


def is_blend(path):
    with open(path, "rb") as handle:
        magic = handle.read(8)
    return magic.startswith(b"BLENDER") or magic[:4] == b"\x28\xb5\x2f\xfd" or magic[:2] == b"\x1f\x8b"


def _close(a, b, tolerance):
    return all(abs(x - y) <= tolerance for x, y in zip(a, b))


def validate_component(root, definition):
    """Return (status, checks, measured) for one ComponentDefinition."""
    checks = {}

    def record(name, ok, detail=None):
        checks[name] = {"ok": bool(ok)}
        if detail:
            checks[name]["detail"] = detail

    component_id = definition.get("id", "?")
    missing = [field for field in REQUIRED_FIELDS if field not in definition]
    record("requiredFields", not missing, f"missing: {missing}" if missing else None)
    record("schemaVersion", definition.get("schemaVersion") == SCHEMA_VERSION)
    if missing:
        return "failed", checks, {}

    assets = definition["assets"]
    unsafe = [key for key in ("model", "metadata", "blendSource") if not is_safe_relative(assets.get(key))]
    if assets.get("thumbnail") is not None and not is_safe_relative(assets["thumbnail"]):
        unsafe.append("thumbnail")
    record("assetPathsPortable", not unsafe, f"unsafe: {unsafe}" if unsafe else None)
    absent = [key for key in ("model", "metadata", "blendSource")
              if key not in unsafe and not os.path.isfile(os.path.join(root, assets[key]))]
    record("assetFilesExist", not absent, f"missing files: {absent}" if absent else None)

    thumbnail = assets.get("thumbnail")
    if thumbnail and "thumbnail" not in unsafe and os.path.isfile(os.path.join(root, thumbnail)):
        size = png_size(os.path.join(root, thumbnail))
        record("thumbnail", size is not None and size[0] >= 64 and size[1] >= 64,
               None if size else "not a PNG file")
        if size is not None:
            text_chunks = png_text_chunks(os.path.join(root, thumbnail))
            record("thumbnailMetadataFree", not text_chunks,
                   f"text/time chunks present: {sorted(set(text_chunks))}" if text_chunks else None)
    else:
        record("thumbnail", False, "thumbnail not available")
    blend = os.path.join(root, assets["blendSource"]) if "blendSource" not in unsafe else None
    record("blendSource", bool(blend) and os.path.isfile(blend) and is_blend(blend))

    # ---- metadata consistency ------------------------------------------------------------
    pins = definition["pins"]
    pin_ids = [pin.get("id") for pin in pins]
    problems = []
    if len(set(pin_ids)) != len(pin_ids):
        problems.append("duplicate pin ids")
    points = []
    for pin in pins:
        if pin.get("electricalType") not in PIN_TYPES:
            problems.append(f"pin {pin.get('id')}: invalid electricalType")
        connection_points = pin.get("connectionPoints") or []
        if not connection_points:
            problems.append(f"pin {pin.get('id')}: no connection point")
        local_ids = [point.get("id") for point in connection_points]
        if len(set(local_ids)) != len(local_ids):
            problems.append(f"pin {pin.get('id')}: duplicate connection point ids")
        for point in connection_points:
            if not is_known(point.get("connector", "")):
                problems.append(f"pin {pin['id']}/{point.get('id')}: unknown connector {point.get('connector')}")
            direction = point.get("direction", [0, 0, 0])
            if abs(math.sqrt(sum(value * value for value in direction)) - 1.0) > 1e-4:
                problems.append(f"pin {pin['id']}/{point.get('id')}: direction is not a unit vector")
            points.append((pin["id"], point))
    record("pinDefinitions", not problems, "; ".join(problems[:6]) if problems else None)

    bad_internal = [group for group in definition.get("internalConnections", [])
                    if any(member not in pin_ids for member in group)]
    record("internalConnections", not bad_internal, f"unknown pins in {bad_internal}" if bad_internal else None)

    parameter_problems = []
    parameter_ids = [parameter["id"] for parameter in definition["electrical"]["parameters"]]
    if len(set(parameter_ids)) != len(parameter_ids):
        parameter_problems.append("duplicate parameter ids")
    for parameter in definition["electrical"]["parameters"]:
        if parameter.get("unit") is not None and parameter["unit"] not in UNIT_SYMBOLS:
            parameter_problems.append(f"{parameter['id']}: unknown unit")
        if parameter.get("valueType") == "number":
            value = parameter.get("default")
            low, high = parameter.get("min"), parameter.get("max")
            if not isinstance(value, (int, float)):
                parameter_problems.append(f"{parameter['id']}: non-numeric default")
            elif (low is not None and value < low) or (high is not None and value > high):
                parameter_problems.append(f"{parameter['id']}: default outside range")
    record("electricalParameters", not parameter_problems, "; ".join(parameter_problems[:4]) or None)

    unknown_materials = [name for name in definition["materials"] if name not in BY_NAME]
    record("materialsKnown", not unknown_materials, f"unknown: {unknown_materials}" if unknown_materials else None)

    measured = {}
    if absent or "model" in unsafe:
        return "failed", checks, measured

    # ---- GLB container -------------------------------------------------------------------
    try:
        glb = Glb(os.path.join(root, assets["model"]))
    except (GlbError, OSError, ValueError, KeyError) as error:
        record("glbContainer", False, str(error))
        return "failed", checks, measured
    record("glbContainer", glb.json.get("asset", {}).get("version") == "2.0")
    scene_roots = glb.json["scenes"][glb.json.get("scene", 0)].get("nodes", [])
    root_names = [glb.nodes[index].get("name") for index in scene_roots]
    record("rootNode", root_names == [f"NL_ROOT__{component_id}"], f"scene roots: {root_names}")
    stats = glb.statistics()
    measured.update(stats)
    measured["glbBytes"] = glb.size
    record("noTextures", stats["textures"] == 0 and stats["images"] == 0)
    glb_materials = sorted(material.get("name", "") for material in glb.json.get("materials", []))
    record("materialsMatch", glb_materials == sorted(definition["materials"]),
           None if glb_materials == sorted(definition["materials"]) else f"glb: {glb_materials}")
    declared = definition["modelStats"].get("triangles", 0)
    record("triangleCount", stats["triangles"] > 0 and stats["triangles"] == declared,
           f"glb {stats['triangles']} vs metadata {declared}" if stats["triangles"] != declared else None)

    # ---- units and bounding box ----------------------------------------------------------
    low, high = glb.bounds()
    low_mm = [value * 1000.0 for value in low]
    high_mm = [value * 1000.0 for value in high]
    largest = max(h - l for l, h in zip(low_mm, high_mm))
    record("unitScaleMetres", 0.3 <= largest <= 400.0, f"largest dimension {largest:.3f} mm")
    box = definition["physical"]["boundingBox"]
    bounds_ok = _close(low_mm, box["min"], BOUNDS_TOLERANCE_MM) and _close(high_mm, box["max"], BOUNDS_TOLERANCE_MM)
    record("boundingBox", bounds_ok,
           None if bounds_ok else f"glb {[round(v, 3) for v in low_mm]}..{[round(v, 3) for v in high_mm]}")
    measured["boundingBoxMm"] = {"min": [round(v, 4) for v in low_mm], "max": [round(v, 4) for v in high_mm]}

    # ---- anchors -------------------------------------------------------------------------
    anchor_problems = []
    instance_cache = {}
    expected_nodes = set()
    for pin_id, point in points:
        position = point.get("position", [0, 0, 0])
        if point.get("node"):
            expected_nodes.add(point["node"])
            world = glb.world_position(point["node"])
            if world is None:
                anchor_problems.append(f"{point['node']}: node missing")
                continue
            if not _close([value * 1000.0 for value in world], position, POSITION_TOLERANCE_MM):
                anchor_problems.append(f"{point['node']}: position mismatch")
            extras = glb.nodes[glb.node_index(point["node"])].get("extras", {})
            if extras.get("nl_pin") != pin_id or extras.get("nl_cp") != point["id"]:
                anchor_problems.append(f"{point['node']}: extras mismatch")
        elif "instanceIndex" in point:
            holder_name = definition.get("extensions", {}).get("breadboard", {}).get("instancedNode")
            if holder_name not in instance_cache:
                index = glb.node_index(holder_name) if holder_name else None
                translations = glb.instance_translations(glb.nodes[index]) if index is not None else None
                matrix = glb.world_matrices().get(index) if index is not None else None
                instance_cache[holder_name] = (translations, matrix)
            translations, matrix = instance_cache[holder_name]
            if translations is None:
                anchor_problems.append("instanced node or its translations are missing")
                break
            if point["instanceIndex"] >= len(translations):
                anchor_problems.append(f"{point['id']}: instance index out of range")
                continue
            offset = translations[point["instanceIndex"]]
            world = (matrix[0][3] + offset[0], matrix[1][3] + offset[1], matrix[2][3] + offset[2])
            if not _close([value * 1000.0 for value in world], position, POSITION_TOLERANCE_MM):
                anchor_problems.append(f"{point['id']}: instance translation mismatch")
        else:
            anchor_problems.append(f"{pin_id}/{point.get('id')}: neither node nor instance index")
    stray = [name for name in glb.node_names() if name.startswith("CP__") and name not in expected_nodes]
    if stray:
        anchor_problems.append(f"GLB anchors without metadata: {stray[:4]}")
    record("anchorPositions", not anchor_problems, "; ".join(anchor_problems[:5]) or None)
    measured["connectionPoints"] = len(points)

    node_names = set(glb.node_names())
    missing_nodes = [part["node"] for part in definition.get("interactiveParts", []) if part["node"] not in node_names]
    for attach in definition.get("attachPoints", []):
        world = glb.world_position(attach["node"])
        if world is None or not _close([value * 1000.0 for value in world], attach["position"], POSITION_TOLERANCE_MM):
            missing_nodes.append(attach["node"])
    record("interactiveAndAttachNodes", not missing_nodes, f"problems: {missing_nodes}" if missing_nodes else None)

    # ---- anchors against real geometry ---------------------------------------------------
    if np is None:
        record("anchorGeometry", False, "not run: numpy unavailable")
    else:
        geometry_problems = []
        worst = 0.0
        plain = glb.triangles(node_filter=lambda _index, node: "EXT_mesh_gpu_instancing" not in node.get("extensions", {}))
        tile = None
        for pin_id, point in points:
            sizes = point.get("contact", {}).get("sizeMm") or [0.5]
            tolerance = 0.25 + max(sizes) / 2.0 + (0.5 if female_like(point["connector"]) else 0.0)
            if "instanceIndex" in point and not point.get("node"):
                if tile is None:
                    # One tile serves every instance: measure it once, at the origin of the instanced node.
                    tile = glb.triangles(node_filter=lambda _i, node: "EXT_mesh_gpu_instancing" in node.get("extensions", {}))
                    holder_matrix = next(iter(instance_cache.values()))[1]
                    holder_origin = (holder_matrix[0][3], holder_matrix[1][3], holder_matrix[2][3])
                    tile_distance = point_triangles_distance(holder_origin, tile) * 1000.0
                distance = tile_distance
            else:
                distance = point_triangles_distance([value / 1000.0 for value in point["position"]], plain) * 1000.0
            worst = max(worst, distance)
            if distance > tolerance:
                geometry_problems.append(f"{pin_id}/{point['id']}: {distance:.2f} mm from geometry (limit {tolerance:.2f})")
        record("anchorGeometry", not geometry_problems, "; ".join(geometry_problems[:5]) or None)
        measured["worstAnchorDistanceMm"] = round(worst, 4)

    # ---- breadboard specific -------------------------------------------------------------
    board = definition.get("extensions", {}).get("breadboard")
    if board:
        board_problems = []
        if len(points) != board["tiePointCount"]:
            board_problems.append("tie point count mismatch")
        all_ids = [point["id"] for _pin, point in points]
        if len(set(all_ids)) != len(all_ids):
            board_problems.append("duplicate tie point ids")
        strips = [pin for pin in pins if not pin["id"].startswith("rail_")]
        if len(strips) != board["terminalStripCount"]:
            board_problems.append("terminal strip count mismatch")
        for pin in strips:
            strip_points = pin["connectionPoints"]
            if len(strip_points) != 5:
                board_problems.append(f"{pin['id']}: {len(strip_points)} tie points instead of 5")
                continue
            xs = {round(point["position"][0], 3) for point in strip_points}
            zs = sorted(point["position"][2] for point in strip_points)
            steps = {round(b - a, 3) for a, b in zip(zs, zs[1:])}
            if len(xs) != 1 or steps != {board["pitchMm"]}:
                board_problems.append(f"{pin['id']}: tie points are not a straight 2.54 mm strip")
        for rail in board["powerRails"]:
            rail_pin = next((pin for pin in pins if pin["id"] == rail["pin"]), None)
            if rail_pin is None or len(rail_pin["connectionPoints"]) != rail["tiePoints"]:
                board_problems.append(f"{rail['pin']}: rail tie point count mismatch")
        seen = {}
        for _pin, point in points:
            key = (round(point["position"][0], 2), round(point["position"][2], 2))
            if key in seen:
                board_problems.append(f"{point['id']} overlaps {seen[key]}")
            seen[key] = point["id"]
        record("breadboardGroups", not board_problems, "; ".join(board_problems[:5]) or None)

    failed = [name for name, result in checks.items() if not result["ok"] and name != "thumbnail"]
    return ("validated" if not failed else "failed"), checks, measured


def apply_result(definition, status, checks, measured):
    """Write the validation outcome back into a ComponentDefinition (in memory)."""
    definition["validation"]["status"] = status
    definition["validation"]["checks"] = checks
    definition["validation"]["validatorVersion"] = VALIDATOR_VERSION
    definition["validation"]["validatedAt"] = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    capabilities = definition["capabilities"]
    capabilities["physicalMetadata"] = "validated" if status == "validated" else "failed"
    source = definition["validation"].get("pinMappingSource")
    pins_ok = all(checks.get(name, {}).get("ok") for name in ("pinDefinitions", "anchorPositions", "internalConnections"))
    if not pins_ok:
        capabilities["electricalPins"] = "failed"
    elif source in ("datasheet-read", "web-crosscheck", "by-construction"):
        capabilities["electricalPins"] = "validated"
    elif source == "requires-validation":
        capabilities["electricalPins"] = "requires-validation"
    else:
        capabilities["electricalPins"] = "structure-validated"
    stats = definition["modelStats"]
    for key in ("vertices", "drawCalls", "glbBytes"):
        if key in measured:
            stats["glb" + key[0].upper() + key[1:] if key != "glbBytes" else "glbBytes"] = measured[key]
    if "worstAnchorDistanceMm" in measured:
        stats["worstAnchorDistanceMm"] = measured["worstAnchorDistanceMm"]
    return definition


def metadata_files(root):
    found = []
    for folder in ("assets/metadata", "assets/connectors"):
        directory = os.path.join(root, folder)
        if not os.path.isdir(directory):
            continue
        for name in sorted(os.listdir(directory)):
            if name.endswith(".json") and name not in ("connector_types.json", "connector_parts.json"):
                found.append(os.path.join(directory, name))
    return found


def write_definition(path, definition):
    point_count = sum(len(pin["connectionPoints"]) for pin in definition["pins"])
    temporary = path + ".tmp"
    with open(temporary, "w", encoding="utf-8", newline="\n") as handle:
        if point_count > 150:
            json.dump(definition, handle, ensure_ascii=False, separators=(",", ":"))
        else:
            json.dump(definition, handle, ensure_ascii=False, indent=1)
        handle.write("\n")
    os.replace(temporary, path)


def validate_library(root, only=None, update=True):
    """Validate all metadata files. Returns the report dictionary."""
    if update and np is None:
        # Without numpy the anchor-to-geometry check cannot run and counts as failed: an updating run
        # would then write "failed" into every metadata file of the library.
        raise RuntimeError("numpy is not available in this Python: the anchor check cannot run. Use a Python "
                           "with numpy, or pass --no-update for a read-only run. No file was changed.")
    results = {}
    identifiers = {}
    for path in metadata_files(root):
        with open(path, "r", encoding="utf-8") as handle:
            definition = json.load(handle)
        component_id = definition.get("id", os.path.basename(path))
        identifiers.setdefault(component_id, []).append(os.path.relpath(path, root).replace("\\", "/"))
        if only and component_id not in only:
            continue
        status, checks, measured = validate_component(root, definition)
        expected_name = os.path.splitext(os.path.basename(path))[0]
        if expected_name != component_id:
            checks["fileNameMatchesId"] = {"ok": False, "detail": f"file {expected_name} holds id {component_id}"}
            status = "failed"
        results[component_id] = {
            "status": status, "group": "connector" if "/connectors/" in path.replace("\\", "/") else "component",
            "failedChecks": sorted(name for name, result in checks.items() if not result["ok"]),
            "checks": checks, "measured": measured, "category": definition.get("category"),
            "typeNumber": definition.get("typeNumber"),
            "electricalPins": None, "pinMappingSource": definition.get("validation", {}).get("pinMappingSource"),
        }
        if update:
            apply_result(definition, status, checks, measured)
            write_definition(path, definition)
            results[component_id]["electricalPins"] = definition["capabilities"]["electricalPins"]

    components = {key: value for key, value in results.items() if value["group"] == "component"}
    catalog_checks = {}
    duplicates = {key: paths for key, paths in identifiers.items() if len(paths) > 1}
    catalog_checks["uniqueIdentifiers"] = {"ok": not duplicates, "detail": str(duplicates) if duplicates else None}
    if not only:
        numbers = sorted(value["typeNumber"] for value in components.values())
        # The key keeps its historical name; the expected count is the one of the catalog.
        catalog_checks["hundredComponentTypes"] = {
            "ok": numbers == list(range(1, TARGET_COMPONENT_COUNT + 1)),
            "detail": f"{len(numbers)} component definitions found, {TARGET_COMPONENT_COUNT} expected"}
        counts = {}
        for value in components.values():
            counts[value["category"]] = counts.get(value["category"], 0) + 1
        wrong = {category: counts.get(category, 0) for category, spec in CATEGORIES.items()
                 if counts.get(category, 0) != spec[3]}
        catalog_checks["categoryCounts"] = {"ok": not wrong, "detail": str(wrong) if wrong else None}
    summary = {
        "components": len(components),
        "validated": sum(1 for value in components.values() if value["status"] == "validated"),
        "failed": sorted(key for key, value in components.items() if value["status"] != "validated"),
        "connectorParts": len(results) - len(components),
        "connectorPartsValidated": sum(1 for value in results.values()
                                       if value["group"] == "connector" and value["status"] == "validated"),
        "thumbnails": sum(1 for value in components.values() if value["checks"].get("thumbnail", {}).get("ok")),
        "numpyAvailable": np is not None,
    }
    return {
        "schemaVersion": SCHEMA_VERSION, "validatorVersion": VALIDATOR_VERSION,
        "generatedAt": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "tolerancesMm": {"anchorPosition": POSITION_TOLERANCE_MM, "boundingBox": BOUNDS_TOLERANCE_MM},
        "summary": summary, "catalogChecks": catalog_checks, "results": results,
    }


def main():
    parser = argparse.ArgumentParser(description="Validate NOTREDA component assets")
    parser.add_argument("--root", default=ROOT)
    parser.add_argument("--only", default="")
    parser.add_argument("--no-update", action="store_true")
    parser.add_argument("--report", default=None)
    arguments = parser.parse_args()
    only = {identifier for identifier in arguments.only.split(",") if identifier} or None
    report = validate_library(arguments.root, only=only, update=not arguments.no_update)
    report_path = arguments.report or os.path.join(arguments.root, "tests", "reports", "asset_validation.json")
    os.makedirs(os.path.dirname(report_path), exist_ok=True)
    with open(report_path, "w", encoding="utf-8", newline="\n") as handle:
        json.dump(report, handle, ensure_ascii=False, indent=1)
    summary = report["summary"]
    print(f"validated {summary['validated']}/{summary['components']} components, "
          f"{summary['connectorPartsValidated']}/{summary['connectorParts']} connector parts")
    for identifier, result in report["results"].items():
        if result["status"] != "validated":
            details = "; ".join(f"{name}: {result['checks'][name].get('detail')}" for name in result["failedChecks"])
            print(f"  FAILED {identifier}: {details}")
    for name, result in report["catalogChecks"].items():
        if not result["ok"]:
            print(f"  CATALOG {name}: {result['detail']}")
    catalog_ok = all(result["ok"] for result in report["catalogChecks"].values())
    all_ok = all(result["status"] == "validated" for result in report["results"].values())
    return 0 if (catalog_ok and all_ok) else 1


if __name__ == "__main__":
    sys.exit(main())
