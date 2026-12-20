#!/usr/bin/env python3
"""Puts models with separated controls into an expansion package.

    python scripts/apply_expansion_controls.py --package expansions/<name> --controls <folder>

`<folder>` is what `blender/scripts/split_expansion_controls.py` wrote: for every part with an
operable control a GLB whose knob, lever, slider or plunger is a node of its own (PART__...), and
`controls.json` with the description of these parts (interactiveParts).

A model is only accepted when it is the delivered model and nothing else:

    - the same materials with the same values,
    - per material the same triangles: every corner position to 0.1 micrometre, every normal to 1e-3,
    - every node of the delivered model (the root and the pin anchors) with its name, position and
      identification unchanged,
    - as new nodes exactly the parts `controls.json` describes, each a child of the root with its
      origin at the pivot.

For every accepted model the script replaces `models/<id>.glb`, writes `interactiveParts` and the
model statistics into `metadata/<id>.json`, the file size into `catalog.json` and a record of the
change (checksums before and after) into `PACKAGE.json`. Running it again changes nothing.

After a new import of the source package (`import_expansion.py` copies the models as delivered)
both steps are run again. Python 3.9+, standard library only.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import struct
import sys
from pathlib import Path

TOOL = "apply_expansion_controls 1.0.0"
POSITION_DECIMALS = 7  # metres: 0.1 micrometre
NORMAL_TOLERANCE = 1e-3
COMPONENT_FORMATS = {5120: "b", 5121: "B", 5122: "h", 5123: "H", 5125: "I", 5126: "f"}
TYPE_SIZES = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


def fail(message: str) -> None:
    print(f"[controls] {message}", file=sys.stderr)
    sys.exit(1)


def read_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path: Path, value, compact: bool = False) -> None:
    """The formatting of import_expansion.py."""
    text = json.dumps(value, ensure_ascii=False, separators=(",", ":")) if compact else json.dumps(value, ensure_ascii=False, indent=1)
    path.write_text(text + "\n", encoding="utf-8", newline="\n")


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


# ---------------------------------------------------------------------------- GLB


def read_glb(data: bytes):
    magic, _version, length = struct.unpack_from("<4sII", data, 0)
    if magic != b"glTF":
        raise ValueError("not a GLB file")
    document, binary, offset = None, b"", 12
    while offset < length:
        chunk_length, chunk_type = struct.unpack_from("<I4s", data, offset)
        chunk = data[offset + 8: offset + 8 + chunk_length]
        if chunk_type == b"JSON":
            document = json.loads(chunk.decode("utf-8"))
        elif chunk_type == b"BIN\x00":
            binary = chunk
        offset += 8 + chunk_length
    if document is None:
        raise ValueError("the GLB has no JSON chunk")
    return document, binary


def accessor_rows(document, binary: bytes, index: int):
    accessor = document["accessors"][index]
    view = document["bufferViews"][accessor["bufferView"]]
    code = COMPONENT_FORMATS[accessor["componentType"]]
    size = TYPE_SIZES[accessor["type"]]
    item = struct.calcsize(code) * size
    stride = view.get("byteStride") or item
    start = view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
    return [struct.unpack_from(f"<{size}{code}", binary, start + row * stride) for row in range(accessor["count"])]


class Model:
    """Geometry of a GLB per material in model coordinates, and its nodes."""

    def __init__(self, data: bytes):
        self.document, binary = read_glb(data)
        nodes = self.document["nodes"]
        parents = {child: index for index, node in enumerate(nodes) for child in node.get("children", [])}
        self.nodes = {}
        self.triangles = {}
        self.primitives = 0
        self.vertices = 0
        self.meshes = 0
        for index, node in enumerate(nodes):
            offset = [0.0, 0.0, 0.0]
            cursor = index
            while cursor is not None:
                current = nodes[cursor]
                rotation = current.get("rotation", [0, 0, 0, 1])
                scale = current.get("scale", [1, 1, 1])
                if any(abs(a - b) > 1e-6 for a, b in zip(rotation, [0, 0, 0, 1])) or any(abs(value - 1) > 1e-6 for value in scale):
                    raise ValueError(f'node "{current.get("name")}" is rotated or scaled')
                offset = [a + b for a, b in zip(offset, current.get("translation", [0, 0, 0]))]
                cursor = parents.get(cursor)
            name = node.get("name", f"#{index}")
            if name in self.nodes:
                raise ValueError(f'two nodes are called "{name}"')
            self.nodes[name] = {
                "position": offset,
                "extras": node.get("extras"),
                "parent": nodes[parents[index]].get("name") if index in parents else None,
                "mesh": "mesh" in node,
            }
            if "mesh" not in node:
                continue
            self.meshes += 1
            for primitive in self.document["meshes"][node["mesh"]]["primitives"]:
                self.primitives += 1
                material = self.document["materials"][primitive["material"]]["name"]
                positions = accessor_rows(self.document, binary, primitive["attributes"]["POSITION"])
                normals = accessor_rows(self.document, binary, primitive["attributes"]["NORMAL"])
                indices = [row[0] for row in accessor_rows(self.document, binary, primitive["indices"])]
                self.vertices += len(positions)
                table = self.triangles.setdefault(material, {})
                for start in range(0, len(indices), 3):
                    corners = []
                    for vertex in indices[start: start + 3]:
                        position = tuple(round(positions[vertex][axis] + offset[axis], POSITION_DECIMALS) + 0.0 for axis in range(3))
                        corners.append((position, normals[vertex]))
                    corners.sort()
                    table.setdefault(tuple(position for position, _ in corners), []).append([normal for _, normal in corners])
        self.materials = {material["name"]: material for material in self.document["materials"]}

    @property
    def triangle_count(self) -> int:
        return sum(len(normals) for table in self.triangles.values() for normals in table.values())


def material_differences(first: dict, second: dict) -> list[str]:
    problems = []
    a, b = first.get("pbrMetallicRoughness", {}), second.get("pbrMetallicRoughness", {})
    for field, default in (("baseColorFactor", [1, 1, 1, 1]), ("metallicFactor", 1), ("roughnessFactor", 1)):
        left, right = a.get(field, default), b.get(field, default)
        left = left if isinstance(left, list) else [left]
        right = right if isinstance(right, list) else [right]
        if len(left) != len(right) or any(abs(x - y) > 2e-6 for x, y in zip(left, right)):
            problems.append(f"{field} {left} -> {right}")
    for key in ("doubleSided", "emissiveFactor", "alphaMode", "alphaCutoff", "extensions", "normalTexture", "occlusionTexture", "emissiveTexture"):
        if json.dumps(first.get(key), sort_keys=True) != json.dumps(second.get(key), sort_keys=True):
            problems.append(f"{key} {first.get(key)} -> {second.get(key)}")
    return problems


def differences(delivered: Model, split: Model, parts: list[dict]) -> list[str]:
    """What a model with separated controls changes besides the separation; empty when nothing."""
    problems = []
    if sorted(delivered.materials) != sorted(split.materials):
        problems.append(f"materials {sorted(delivered.materials)} -> {sorted(split.materials)}")
    for name, material in delivered.materials.items():
        if name in split.materials:
            problems += [f"material {name}: {problem}" for problem in material_differences(material, split.materials[name])]
    for name, table in delivered.triangles.items():
        other = split.triangles.get(name, {})
        if sorted(table) != sorted(other):
            problems.append(f"{name}: the triangles differ ({len(table)} -> {len(other)} positions)")
            continue
        for key, normal_sets in table.items():
            candidates = other[key]
            if len(candidates) != len(normal_sets):
                problems.append(f"{name}: a triangle appears {len(normal_sets)} -> {len(candidates)} times")
                break
            for normals in normal_sets:
                best = min(max(abs(a - b) for first, second in zip(normals, candidate) for a, b in zip(first, second)) for candidate in candidates)
                if best > NORMAL_TOLERANCE:
                    problems.append(f"{name}: a normal differs by {best:.1e}")
                    break
    if sorted(split.triangles) != sorted(delivered.triangles):
        problems.append("geometry of a material that the delivered model does not have")
    for name, node in delivered.nodes.items():
        other = split.nodes.get(name)
        if other is None:
            problems.append(f'node "{name}" is missing')
            continue
        if any(abs(a - b) > 1e-7 for a, b in zip(node["position"], other["position"])):
            problems.append(f'node "{name}" moved')
        if json.dumps(node["extras"], sort_keys=True) != json.dumps(other["extras"], sort_keys=True):
            problems.append(f'node "{name}": identification changed')
        if node["parent"] != other["parent"]:
            problems.append(f'node "{name}": parent changed')
    roots = [name for name, node in delivered.nodes.items() if node["parent"] is None]
    added = sorted(set(split.nodes) - set(delivered.nodes))
    wanted = sorted(part["node"] for part in parts)
    if added != wanted:
        problems.append(f"new nodes {added}, described {wanted}")
    for part in parts:
        node = split.nodes.get(part["node"])
        if node is None:
            continue
        if not node["mesh"] or node["parent"] not in roots:
            problems.append(f'{part["node"]} is not a mesh below the root')
        if any(abs(position * 1000.0 - pivot) > 2e-3 for position, pivot in zip(node["position"], part["pivot"])):
            problems.append(f'{part["node"]}: origin {node["position"]} is not the pivot {part["pivot"]}')
    return problems


# ---------------------------------------------------------------------------- package


def check_part(component_id: str, part: dict, parameters: set[str]) -> list[str]:
    problems = []
    if not isinstance(part.get("node"), str) or not part["node"].startswith("PART__"):
        problems.append("node name")
    if part.get("kind") not in ("rotary", "rotary-continuous", "linear", "push"):
        problems.append(f'kind {part.get("kind")}')
    for field, length in (("axis", 3), ("pivot", 3), ("limits", 2)):
        value = part.get(field)
        if not isinstance(value, list) or len(value) != length or not all(isinstance(item, (int, float)) and math.isfinite(item) for item in value):
            problems.append(field)
    if isinstance(part.get("axis"), list) and len(part["axis"]) == 3 and abs(math.sqrt(sum(value * value for value in part["axis"])) - 1) > 1e-6:
        problems.append("axis is not a unit vector")
    if part.get("parameter") not in parameters:
        problems.append(f'parameter {part.get("parameter")} (the family of the part adds {sorted(parameters)})')
    return [f"{component_id} {part.get('node')}: {problem}" for problem in problems]


# The parameters the family rules add to these parts (src/expansions/families.ts), by group.
def family_parameters(definition: dict) -> set[str]:
    group = (definition.get("classification") or {}).get("group", {}).get("id")
    if group in ("potentiometers", "trimmer-potentiometers"):
        return {"position"}
    if group == "tactile-switches":
        return {"pressed"}
    if group in ("toggle-switches", "rocker-switches"):
        return {"position", "closed"}
    if group == "dip-switches":
        return {f"switch{index}" for index in range(1, len(definition.get("pins", [])) // 2 + 1)}
    return set()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--package", required=True, help="folder of the expansion package")
    parser.add_argument("--controls", required=True, help="folder written by split_expansion_controls.py")
    parser.add_argument("--check", action="store_true", help="change nothing; fail when the package is not up to date")
    arguments = parser.parse_args()
    package = Path(arguments.package).resolve()
    source = Path(arguments.controls).resolve()
    controls = read_json(source / "controls.json")
    components = controls.get("components")
    if not isinstance(components, dict) or not components:
        fail("controls.json names no component")

    summary = read_json(package / "PACKAGE.json")
    catalog = read_json(package / "catalog.json")
    catalog_entries = {entry["id"]: entry for entry in catalog["components"]}
    recorded = {entry["id"]: entry for entry in (summary.get("controls") or {}).get("models", [])}

    problems: list[str] = []
    accepted = []
    for component_id in sorted(components):
        parts = components[component_id]
        metadata_path = package / "metadata" / f"{component_id}.json"
        model_path = package / "models" / f"{component_id}.glb"
        split_path = source / f"{component_id}.glb"
        if not metadata_path.is_file() or not model_path.is_file() or component_id not in catalog_entries:
            problems.append(f"{component_id}: not a component of the package")
            continue
        if not split_path.is_file():
            problems.append(f"{component_id}: {split_path.name} is missing")
            continue
        definition = read_json(metadata_path)
        part_problems = [problem for part in parts for problem in check_part(component_id, part, family_parameters(definition))]
        if len({part["node"] for part in parts}) != len(parts):
            part_problems.append(f"{component_id}: a node is described twice")
        if part_problems:
            problems += part_problems
            continue
        current, split = model_path.read_bytes(), split_path.read_bytes()
        try:
            split_model = Model(split)
            if sha256(current) == sha256(split):
                # Already in the package: the delivered model is the one of the record.
                delivered_sha = recorded.get(component_id, {}).get("deliveredSha256")
                if delivered_sha is None:
                    problems.append(f"{component_id}: the package holds the separated model but no record of the delivered one")
                    continue
            else:
                found = differences(Model(current), split_model, parts)
                if found:
                    problems += [f"{component_id}: {problem}" for problem in found[:6]]
                    continue
                delivered_sha = sha256(current)
        except (ValueError, KeyError, struct.error) as error:
            problems.append(f"{component_id}: {error}")
            continue
        accepted.append((component_id, parts, definition, split, split_model, delivered_sha))

    if problems:
        for problem in problems[:40]:
            print(f"[controls] {problem}", file=sys.stderr)
        fail(f"{len(problems)} problem(s); nothing was written.")

    changed = 0
    models = []
    for component_id, parts, definition, split, split_model, delivered_sha in accepted:
        metadata_path = package / "metadata" / f"{component_id}.json"
        model_path = package / "models" / f"{component_id}.glb"
        updated = json.loads(json.dumps(definition))
        updated["interactiveParts"] = parts
        stats = updated.get("modelStats") or {}
        stats.update({
            "triangles": split_model.triangle_count,
            "vertices": split_model.vertices,
            "meshes": split_model.meshes,
            "nodes": len(split_model.nodes),
            "materials": len(split_model.materials),
            "glbBytes": len(split),
            "glbDrawCalls": split_model.primitives,
        })
        updated["modelStats"] = stats
        entry = catalog_entries[component_id]
        entry_stats = dict(entry.get("stats") or {})
        entry_stats.update({"triangles": split_model.triangle_count, "materials": len(split_model.materials), "glbBytes": len(split)})
        if updated != definition or entry.get("stats") != entry_stats or model_path.read_bytes() != split:
            changed += 1
            if not arguments.check:
                write_json(metadata_path, updated)
                model_path.write_bytes(split)
                entry["stats"] = entry_stats
        models.append({"id": component_id, "nodes": [part["node"] for part in parts], "deliveredSha256": delivered_sha, "sha256": sha256(split)})

    record = {
        "appliedBy": TOOL,
        "separatedBy": controls.get("generatedBy", ""),
        "blender": controls.get("blender", ""),
        "note": "Operable parts were separated into nodes of their own (PART__...). Geometry, materials and pin anchors are those of the delivered models, checked triangle by triangle.",
        "components": len(models),
        "nodes": sum(len(model["nodes"]) for model in models),
        "models": models,
    }
    if summary.get("controls") != record:
        changed += 1
        if not arguments.check:
            summary["controls"] = record
            write_json(package / "PACKAGE.json", summary)
    if arguments.check:
        if changed:
            fail(f"{changed} file group(s) are out of date. Run the script without --check.")
        print(f"[controls] up to date: {record['components']} models, {record['nodes']} operable parts")
        return
    if changed:
        write_json(package / "catalog.json", catalog, compact=True)
    print(f"[controls] {record['components']} models, {record['nodes']} operable parts ({changed} change(s) written)")


if __name__ == "__main__":
    main()
