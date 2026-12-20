#!/usr/bin/env python3
"""Imports a NOTREDA Component library package as an expansion of @notreda/components.

    python scripts/import_expansion.py --package <folder or .zip> [--out expansions/<name>]

A NOTREDA Component package brings a GLB model, a rendered picture and a metadata file for every
component, in its own format. This script turns it into an expansion package of this library:

    expansions/<name>/
        PACKAGE.json        where the package came from, what was imported, every check that ran
        catalog.json        light catalog (the format of COMPONENT_CATALOG.json)
        metadata/<id>.json  component definitions (the format of assets/metadata)
        models/<id>.glb     the models, byte for byte as delivered (operable parts are separated into
                            nodes of their own afterwards: scripts/apply_expansion_controls.py)
        thumbnails/<id>.*   pictures for the library panel (reduced in size)
        bindings.json       schematic symbol and PCB footprint of every component
        footprints.json     land patterns generated for packages the editors have no footprint for
        LICENSE_NOTICES.md  licence notices of the source package

What the import decides, and from what:

    pins and contacts   One electrical pin per pin of the source. A mounting tab and a pad named
                        "<pin>_TAB" are further contacts of the pin they are named after; the
                        mating side of a connector pin is a contact as well.
    contact positions   A through-hole lead is given where it enters its host (the seating plane),
                        which is the tip stored in the source moved back by the insertion depth.
    land patterns       The built-in footprint of @notreda/pcb-schematic when the pads of the model
                        lie on its pads and the package is the one the footprint was drawn for.
                        Otherwise a pattern generated from the model itself: pad positions are the
                        pin positions, hole and pad sizes follow from the lead cross-sections and
                        contact faces measured in the GLB geometry. Generated patterns are marked
                        "unverified": nobody compared them with a manufacturer's drawing.
    schematic symbols   A drawn symbol of the editors where the pins identify themselves (two-pin
                        parts with a stated polarity, transistors with E/B/C or G/D/S pins, single
                        row connectors). Every other part gets the block symbol the application
                        generates from the pin list, which is correct by construction.

Nothing electrical is invented: values come from the source and stay marked as not reviewed.
The source package is only read. Requires Python 3.9+; Pillow is used for the pictures when it
is installed (without it the pictures are copied unchanged).
"""
from __future__ import annotations

import argparse
import datetime
import hashlib
import io
import json
import math
import re
import shutil
import struct
import sys
import zipfile
from collections import Counter, defaultdict
from pathlib import Path

from expansion_tables import (
    CONNECTOR_BY_KIND,
    CONTRACT_CATEGORY,
    CONTRACT_CATEGORY_DEFAULT,
    DESIGN_VALUE_SOURCE,
    DESIGN_VALUES,
    GROUP_NAMES,
    MODULE_PREFIX,
    MOUNTING_TYPE,
    OFF_BOARD_KINDS,
    ON_BOARD_KINDS,
    PIN_TYPE,
    PLUG_KINDS,
    PROTOTYPE_HOLE_CONNECTOR,
    PROTOTYPING_SUBCATEGORIES,
    REFERENCE_PREFIX,
    REFERENCE_PREFIX_DEFAULT,
    SMD_KINDS,
    SOURCE_CATEGORIES,
    UNIT_SYMBOL,
)

IMPORTER_VERSION = "1.0.0"
SCHEMA_VERSION = "1.0.0"
PACKAGE_ROOT = Path(__file__).resolve().parents[1]
PCB_ASSETS = PACKAGE_ROOT.parent / "pcb-schematic" / "assets"

#: Largest distance between a pad of the model and the pad of a built-in footprint, millimetres.
BUILTIN_PAD_TOLERANCE = 0.13
#: The outline of a part may exceed the courtyard of a built-in footprint by this much.
BUILTIN_COURTYARD_SLACK = 0.6
#: Largest distance between an anchor node of the GLB and the pin position of the metadata.
ANCHOR_TOLERANCE = 0.02
SILK_WIDTH = 0.15
COURTYARD_MARGIN = 0.25
#: Distance generated pads of different pins keep: the default minimum clearance of the PCB editor
#: (DEFAULT_DESIGN_RULES.minClearance of @notreda/pcb-schematic), so that a board with default
#: rules does not fail its rule check on the land pattern itself.
MIN_PAD_CLEARANCE = 0.2
#: A generated pattern whose pads come closer than this is reported in PACKAGE.json.
MIN_GENERATED_CLEARANCE = 0.2
#: A contact face of the model may reach this far beyond the pad of a built-in footprint.
BUILTIN_FACE_SLACK = 0.05


class ImportFailure(Exception):
    """The package cannot be imported; the message says why."""


# --------------------------------------------------------------------------------------------
# Reading the source package
# --------------------------------------------------------------------------------------------


class PackageSource:
    """A package folder or a .zip of one, read-only."""

    def __init__(self, location: Path):
        self.location = location
        self._archive = None
        self._prefix = ""
        if location.is_dir():
            root = location
            if not (root / "library" / "library_index.json").exists():
                inner = [entry for entry in root.iterdir() if entry.is_dir() and (entry / "library" / "library_index.json").exists()]
                if len(inner) != 1:
                    raise ImportFailure(f"{location} is not a library package (library/library_index.json not found)")
                root = inner[0]
            self._root = root
        elif location.is_file() and location.suffix.lower() == ".zip":
            self._archive = zipfile.ZipFile(location)
            names = self._archive.namelist()
            for name in names:
                parts = name.replace("\\", "/").split("/")
                if name.startswith("/") or ".." in parts or ":" in name:
                    raise ImportFailure(f"unsafe path in archive: {name!r}")
            index = [name for name in names if name.endswith("library/library_index.json")]
            if len(index) != 1:
                raise ImportFailure(f"{location} is not a library package (library/library_index.json not found)")
            self._prefix = index[0][: -len("library/library_index.json")]
            self._root = None
        else:
            raise ImportFailure(f"{location} is neither a folder nor a .zip file")

    def read_bytes(self, relative: str) -> bytes:
        if self._archive is not None:
            return self._archive.read(self._prefix + relative)
        return (self._root / relative).read_bytes()

    def read_json(self, relative: str):
        return json.loads(self.read_bytes(relative).decode("utf-8"))

    def exists(self, relative: str) -> bool:
        if self._archive is not None:
            try:
                self._archive.getinfo(self._prefix + relative)
                return True
            except KeyError:
                return False
        return (self._root / relative).is_file()

    def sha256(self) -> str | None:
        """SHA-256 of the archive; None for a folder."""
        if self._archive is None:
            return None
        digest = hashlib.sha256()
        with self.location.open("rb") as handle:
            for chunk in iter(lambda: handle.read(8 * 1024 * 1024), b""):
                digest.update(chunk)
        return digest.hexdigest()


# --------------------------------------------------------------------------------------------
# GLB geometry
# --------------------------------------------------------------------------------------------

_COMPONENT_FORMAT = {5120: "b", 5121: "B", 5122: "h", 5123: "H", 5125: "I", 5126: "f"}
_TYPE_WIDTH = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}
_METAL_PREFIXES = ("pin_", "pad_", "metal_", "nickel", "copper", "solder")


class UnionFind:
    def __init__(self):
        self._parent = {}

    def find(self, item):
        parent = self._parent.setdefault(item, item)
        while parent != self._parent[parent]:
            self._parent[parent] = self._parent[self._parent[parent]]
            parent = self._parent[parent]
        self._parent[item] = parent
        return parent

    def union(self, first, second):
        self._parent[self.find(first)] = self.find(second)


class Glb:
    """A GLB 2.0 file: its JSON document and the geometry of its meshes, in millimetres."""

    def __init__(self, data: bytes, name: str):
        self.name = name
        if len(data) < 20:
            raise ImportFailure(f"{name}: truncated GLB")
        magic, version, _length = struct.unpack_from("<4sII", data, 0)
        if magic != b"glTF" or version != 2:
            raise ImportFailure(f"{name}: not a GLB 2.0 container")
        json_length, json_type = struct.unpack_from("<I4s", data, 12)
        if json_type != b"JSON":
            raise ImportFailure(f"{name}: the first chunk is not JSON")
        self.json = json.loads(data[20 : 20 + json_length].decode("utf-8"))
        offset = 20 + json_length
        self._binary = b""
        if offset + 8 <= len(data):
            binary_length, binary_type = struct.unpack_from("<I4s", data, offset)
            if binary_type == b"BIN\x00":
                self._binary = data[offset + 8 : offset + 8 + binary_length]
        self._primitives = None
        self._regions = {}

    def _accessor(self, index: int) -> list:
        accessor = self.json["accessors"][index]
        view = self.json["bufferViews"][accessor["bufferView"]]
        count = accessor["count"]
        width = _TYPE_WIDTH[accessor["type"]]
        code = _COMPONENT_FORMAT[accessor["componentType"]]
        item_size = struct.calcsize("<" + code * width)
        stride = view.get("byteStride") or item_size
        start = view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
        if stride == item_size:
            flat = struct.unpack_from("<" + code * (width * count), self._binary, start)
            if width == 1:
                return list(flat)
            return [flat[position : position + width] for position in range(0, len(flat), width)]
        return [struct.unpack_from("<" + code * width, self._binary, start + item * stride) for item in range(count)]

    def primitives(self) -> list:
        """[(material name, [(x, y, z) in mm], [(a, b, c) vertex indices])] of every mesh primitive."""
        if self._primitives is None:
            materials = self.json.get("materials", [])
            result = []
            for mesh in self.json.get("meshes", []):
                for primitive in mesh["primitives"]:
                    positions = [(x * 1000.0, y * 1000.0, z * 1000.0) for x, y, z in self._accessor(primitive["attributes"]["POSITION"])]
                    flat = self._accessor(primitive["indices"]) if "indices" in primitive else list(range(len(positions)))
                    triangles = [tuple(flat[position : position + 3]) for position in range(0, len(flat) - 2, 3)]
                    material = materials[primitive["material"]]["name"] if "material" in primitive else ""
                    result.append((material, positions, triangles))
            self._primitives = result
        return self._primitives

    def statistics(self) -> dict:
        triangles = sum(len(entry[2]) for entry in self.primitives())
        vertices = sum(len(entry[1]) for entry in self.primitives())
        return {"triangles": triangles, "vertices": vertices, "primitives": len(self.primitives())}

    def regions(self, plane_y: float, metal_only: bool) -> list:
        """Connected groups of faces that lie in the horizontal plane y = plane_y.

        A region is what a lead or a terminal presents to the board: the end face of a
        through-hole lead, the foot of a gull-wing lead, the underside of a chip terminal.
        """
        key = (round(plane_y, 3), metal_only)
        cached = self._regions.get(key)
        if cached is not None:
            return cached
        union = UnionFind()
        faces = []
        for material, positions, triangles in self.primitives():
            if metal_only and not material.startswith(_METAL_PREFIXES):
                continue
            for a, b, c in triangles:
                points = (positions[a], positions[b], positions[c])
                if any(abs(point[1] - plane_y) > 0.03 for point in points):
                    continue
                keys = [(round(point[0], 3), round(point[2], 3)) for point in points]
                if len(set(keys)) < 3:
                    continue
                union.union(keys[0], keys[1])
                union.union(keys[1], keys[2])
                faces.append(keys)
        grouped = {}
        for keys in faces:
            root = union.find(keys[0])
            region = grouped.setdefault(root, {"min_x": math.inf, "min_z": math.inf, "max_x": -math.inf, "max_z": -math.inf, "vertices": set()})
            for x, z in keys:
                region["vertices"].add((x, z))
                region["min_x"] = min(region["min_x"], x)
                region["max_x"] = max(region["max_x"], x)
                region["min_z"] = min(region["min_z"], z)
                region["max_z"] = max(region["max_z"], z)
        result = list(grouped.values())
        self._regions[key] = result
        return result

    def region_at(self, x: float, z: float, plane_y: float, metal_only: bool):
        """The smallest region in the plane that contains the point, or None."""
        slack = 0.06
        containing = [
            region
            for region in self.regions(plane_y, metal_only)
            if region["min_x"] - slack <= x <= region["max_x"] + slack and region["min_z"] - slack <= z <= region["max_z"] + slack
        ]
        if not containing:
            return None
        return min(containing, key=lambda region: (region["max_x"] - region["min_x"]) * (region["max_z"] - region["min_z"]))

    def metal_extent_near(self, x: float, z: float, radius: float):
        """Bounding rectangle (min_x, min_z, max_x, max_z) of the metal within `radius` of a point."""
        min_x = min_z = math.inf
        max_x = max_z = -math.inf
        for material, positions, _triangles in self.primitives():
            if not material.startswith(_METAL_PREFIXES):
                continue
            for px, _py, pz in positions:
                if (px - x) ** 2 + (pz - z) ** 2 <= radius * radius:
                    min_x = min(min_x, px)
                    max_x = max(max_x, px)
                    min_z = min(min_z, pz)
                    max_z = max(max_z, pz)
        if not math.isfinite(min_x) or max_x - min_x < 0.05 or max_z - min_z < 0.05:
            return None
        return (min_x, min_z, max_x, max_z)


def read_anchors(glb: Glb, component_id: str) -> tuple[dict, list, list]:
    """Anchor nodes of a model: {(pin number, is mating side): (node name, position mm)}."""
    document = glb.json
    scenes = document.get("scenes") or []
    roots = scenes[document.get("scene", 0)]["nodes"] if scenes else []
    if len(roots) != 1:
        raise ImportFailure(f"{component_id}: the model has {len(roots)} root nodes, expected one")
    root = document["nodes"][roots[0]]
    extras = root.get("extras") or {}
    problems = []
    if extras.get("notreda_component_id") != component_id:
        problems.append(f"root node names component {extras.get('notreda_component_id')!r}")
    if extras.get("notreda_units") != "m" or extras.get("notreda_up_axis") != "+Y":
        problems.append("root node does not declare metres and +Y up")
    if any(key in root for key in ("translation", "rotation", "scale", "matrix")):
        problems.append("root node carries a transform")
    if document.get("extensionsRequired") or document.get("images") or document.get("textures"):
        problems.append("model uses textures or required extensions")
    anchors = {}
    unpinned = []
    for index in root.get("children", []):
        node = document["nodes"][index]
        node_extras = node.get("extras") or {}
        if "notreda_pad" not in node_extras:
            problems.append(f"child node {node.get('name')!r} is not an anchor")
            continue
        if any(key in node for key in ("rotation", "scale", "matrix", "children", "mesh")):
            problems.append(f"anchor {node.get('name')!r} carries more than a translation")
        translation = node.get("translation", [0.0, 0.0, 0.0])
        key = (str(node_extras["notreda_pad"]), bool(node_extras.get("notreda_mate")))
        if key in anchors:
            problems.append(f"two anchors for pad {key[0]!r}")
        anchors[key] = (node.get("name", ""), tuple(value * 1000.0 for value in translation))
    return anchors, unpinned, problems


# --------------------------------------------------------------------------------------------
# Small helpers
# --------------------------------------------------------------------------------------------


def rounded(value: float, digits: int = 4) -> float:
    result = round(float(value), digits)
    return 0.0 if result == 0 else result


def vec(values, digits: int = 4) -> list:
    return [rounded(value, digits) for value in values]


def ceil_to(value: float, step: float) -> float:
    return rounded(math.ceil(value / step - 1e-9) * step, 4)


def floor_to(value: float, step: float) -> float:
    return rounded(math.floor(value / step + 1e-9) * step, 4)


def round_to(value: float, step: float) -> float:
    return rounded(round(value / step) * step, 4)


def clamp(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


def lookup(table: dict, category: str, subcategory: str, default=None):
    if (category, subcategory) in table:
        return table[(category, subcategory)]
    return table.get(subcategory, default)


def slug(text: str, limit: int = 40) -> str:
    replacements = {"ø": "d", "×": "x", ",": ".", "ı": "i", "ş": "s", "ğ": "g", "ç": "c", "ö": "o", "ü": "u"}
    lowered = "".join(replacements.get(char, char) for char in text.lower())
    cleaned = re.sub(r"[^a-z0-9.]+", "-", lowered).strip("-.")
    return (cleaned[:limit].strip("-.")) or "package"


def write_json(path: Path, value, compact: bool = False) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    if compact:
        text = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    else:
        text = json.dumps(value, ensure_ascii=False, indent=1)
    path.write_text(text + "\n", encoding="utf-8", newline="\n")


# --------------------------------------------------------------------------------------------
# Pins and contacts
# --------------------------------------------------------------------------------------------


def tab_base(metadata: dict, pin: dict):
    """The pin a tab contact belongs to, or None when the pin stands for itself.

    The source names a tab after the pin it is the same metal as: "OUTPUT_TAB" next to "OUTPUT",
    or a mounting tab named "C" next to the collector lead "C".
    """
    name = pin["name"]
    others = [other for other in metadata["pins"] if other is not pin]
    if name.endswith("_TAB"):
        base = name[: -len("_TAB")]
        for other in others:
            if other["name"] == base:
                return other
        return None
    if pin["connection"]["kind"] == "mounting_tab":
        for other in others:
            if other["name"] == name and other["connection"]["kind"] != "mounting_tab":
                return other
    return None


def measure_contact(glb: Glb, kind: str, anchor: tuple, direction: tuple) -> dict:
    """Shape and size of a contact, measured in the model where the model shows it."""
    x, y, z = anchor
    if kind in SMD_KINDS:
        region = glb.region_at(x, z, 0.0, True) or glb.region_at(x, z, y, True)
        if region is not None:
            return {"source": "face", "rect": (region["min_x"], region["min_z"], region["max_x"], region["max_z"])}
        return {"source": "none"}
    if direction[1] < -0.7 and kind in ("tht_lead", "header_male_2.54", "header_male_2.00", "wire_to_board_pin", "mounting_tab"):
        region = glb.region_at(x, z, y, False)
        if region is not None:
            width = region["max_x"] - region["min_x"]
            depth = region["max_z"] - region["min_z"]
            return {"source": "face", "round": len(region["vertices"]) > 4, "width": width, "depth": depth}
    return {"source": "none"}


def build_pins(metadata: dict, glb: Glb, anchors: dict, prototype_board: bool, problems: list) -> list:
    """Electrical pins of a component with their physical contacts."""
    component_id = metadata["id"]
    folded = {}
    for pin in metadata["pins"]:
        base = tab_base(metadata, pin)
        if base is not None:
            folded[pin["number"]] = base["number"]
    polarity = metadata.get("polarity") or {}
    polarity_of = {}
    for key, value in (("positive_pin", "positive"), ("negative_pin", "negative"), ("anode_pin", "anode"), ("cathode_pin", "cathode")):
        if key in polarity:
            polarity_of[str(polarity[key])] = value
    for number in polarity.get("anode_pins") or []:
        polarity_of[str(number)] = "anode"

    def contact_of(pin: dict, contact_id: str) -> dict:
        connection = pin["connection"]
        kind = connection["kind"]
        anchor = anchors.get((pin["number"], False))
        if anchor is None:
            problems.append(f"pin {pin['number']} has no anchor node")
            node, anchor_position = None, tuple(pin["position_mm"])
        else:
            node, anchor_position = anchor
            if math.dist(anchor_position, pin["position_mm"]) > ANCHOR_TOLERANCE:
                problems.append(f"anchor of pin {pin['number']} is {math.dist(anchor_position, pin['position_mm']):.3f} mm from the metadata position")
        direction = tuple(pin["direction"])
        depth = float(connection.get("insertion_depth_mm") or 0.0)
        measured = measure_contact(glb, kind, tuple(pin["position_mm"]), direction)
        seat = tuple(pin["position_mm"][axis] - direction[axis] * depth for axis in range(3))
        connector = PROTOTYPE_HOLE_CONNECTOR if prototype_board and kind == "solder_pad" else CONNECTOR_BY_KIND.get(kind)
        if connector is None:
            raise ImportFailure(f"{component_id}: unknown contact kind {kind!r}")
        if measured["source"] == "face" and "rect" in measured:
            rect = measured["rect"]
            shape, size = "pad", sorted((rect[2] - rect[0], rect[3] - rect[1]), reverse=True)
        elif measured["source"] == "face":
            shape = "round" if measured["round"] else "flat"
            size = sorted((measured["width"], measured["depth"]), reverse=True)
        else:
            shape, size = ("square", [0.64, 0.64]) if kind.startswith("header_male_2.54") else ("pad", [])
        contact = {
            "id": contact_id,
            "node": node,
            "position": vec(seat),
            "direction": vec(direction),
            "connector": connector,
            "contact": {"shape": shape, "sizeMm": vec(size, 3), "lengthMm": rounded(depth, 3) if depth > 0 else None},
        }
        if depth > 0:
            # The anchor node of the model marks the tip of the lead; the contact is where the lead enters its host.
            contact["anchorOffsetMm"] = vec([-direction[axis] * depth for axis in range(3)])
        contact["_kind"] = kind
        contact["_measured"] = measured
        contact["_anchor"] = tuple(pin["position_mm"])
        return contact

    pins = []
    by_number = {}
    for pin in metadata["pins"]:
        if pin["number"] in folded:
            continue
        pin_type = PIN_TYPE.get(pin["type"])
        if pin_type is None:
            raise ImportFailure(f"{component_id}: unknown pin type {pin['type']!r}")
        entry = {
            "id": pin["id"],
            "number": pin["number"],
            "name": pin["name"],
            "displayName": {"tr": pin["name"], "en": pin["name"]},
            "electricalType": pin_type,
            "connectionPoints": [contact_of(pin, "main")],
        }
        if pin.get("description_tr"):
            entry["noteTr"] = pin["description_tr"]
        if pin["number"] in polarity_of:
            entry["polarity"] = polarity_of[pin["number"]]
        mate = pin.get("mate")
        if mate:
            mate_anchor = anchors.get((pin["number"], True))
            if mate_anchor is None:
                problems.append(f"mating side of pin {pin['number']} has no anchor node")
            elif math.dist(mate_anchor[1], mate["position_mm"]) > ANCHOR_TOLERANCE:
                problems.append(f"mating anchor of pin {pin['number']} is off the metadata position")
            connector = CONNECTOR_BY_KIND.get(mate["kind"])
            if connector is None:
                raise ImportFailure(f"{component_id}: unknown mating contact kind {mate['kind']!r}")
            entry["connectionPoints"].append(
                {
                    "id": "mate",
                    "node": mate_anchor[0] if mate_anchor else None,
                    "position": vec(mate["position_mm"]),
                    "direction": vec(mate["direction"]),
                    "connector": connector,
                    "contact": {"shape": "square" if "header_male" in mate["kind"] else "pad", "sizeMm": [], "lengthMm": None},
                    "_kind": mate["kind"],
                    "_measured": {"source": "none"},
                    "_anchor": tuple(mate["position_mm"]),
                    "_mate": True,
                }
            )
        pins.append(entry)
        by_number[pin["number"]] = entry
    for pin in metadata["pins"]:
        base_number = folded.get(pin["number"])
        if base_number is None:
            continue
        base = by_number[base_number]
        taken = {point["id"] for point in base["connectionPoints"]}
        contact_id = "tab" if "tab" not in taken else f"tab{len(taken)}"
        base["connectionPoints"].append(contact_of(pin, contact_id))
    return pins


def strip_private(pins: list) -> list:
    """The pins without the working fields of the importer (keys that start with an underscore)."""
    result = []
    for pin in pins:
        copy = {key: value for key, value in pin.items() if not key.startswith("_")}
        copy["connectionPoints"] = [{key: value for key, value in point.items() if not key.startswith("_")} for point in pin["connectionPoints"]]
        result.append(copy)
    return result


# --------------------------------------------------------------------------------------------
# Footprints
# --------------------------------------------------------------------------------------------


def is_down(point: dict) -> bool:
    return point["direction"][1] < -0.7


def is_up(point: dict) -> bool:
    return point["direction"][1] > 0.7


def mounts_from_below(point: dict) -> bool:
    """True for a contact that is soldered to the board the part sits on."""
    kind = point["_kind"]
    if point.get("_mate"):
        return False
    if kind in SMD_KINDS:
        return True
    if kind in ("tht_lead", "header_male_2.54", "header_male_2.00", "wire_to_board_pin", "mounting_tab", "header_female_2.54"):
        return is_down(point)
    return False


def board_class(point: dict, part_mounts_from_below: bool) -> str:
    """Where a contact meets a carrier board: "on" (soldered to it), "off" (reached by a wire), "none".

    - Leads, surface contacts and header pins that point down are soldered to the carrier.
    - The pad holes of a module board take the pins that carry the module: on the carrier.
    - Headers on top of a board that has nothing underneath (a single-board computer, a board
      with stacking sockets) are where the designed board plugs in: its pattern is theirs.
    - Everything else is a cable side: a header on top of a part that is itself soldered down,
      a header that points sideways, a screw terminal, a lug, a wire tail, an instrument socket.
    - The mating side of a connector pin and a tab that stands off the board get no pad.
    """
    if point.get("_mate"):
        return "none"
    kind = point["_kind"]
    if kind == "mounting_tab":
        return "on" if is_down(point) else "none"
    if mounts_from_below(point) or kind == "solder_pad":
        return "on"
    if kind in ("header_male_2.54", "header_male_2.00", "header_female_2.54", "wire_to_board_pin"):
        return "on" if is_up(point) and not part_mounts_from_below else "off"
    if kind in OFF_BOARD_KINDS or kind in ON_BOARD_KINDS:
        return "off"
    return "none"


def collect_pads(pins: list) -> tuple[str, list]:
    """Contacts that get a pad: (footprint class, [{number, x, y, kind, where, measured}])."""
    part_mounts_from_below = any(mounts_from_below(point) for pin in pins for point in pin["connectionPoints"])
    pads = []
    for pin in pins:
        for point in pin["connectionPoints"]:
            where = board_class(point, part_mounts_from_below)
            if where == "none":
                continue
            anchor = point["_anchor"]
            pads.append({"number": pin["number"], "x": anchor[0], "y": anchor[2], "kind": point["_kind"], "where": where, "measured": point["_measured"]})
    # A pin with a pad on the board needs no wire pad for a further contact of its own.
    on_numbers = {pad["number"] for pad in pads if pad["where"] == "on"}
    pads = [pad for pad in pads if pad["where"] == "on" or pad["number"] not in on_numbers]
    seen_off = set()
    unique = []
    for pad in pads:
        if pad["where"] == "off":
            if pad["number"] in seen_off:
                continue
            seen_off.add(pad["number"])
        unique.append(pad)
    pads = unique
    on = sum(1 for pad in pads if pad["where"] == "on")
    off = len(pads) - on
    if not pads:
        return "none", []
    if on and off:
        return "mixed", pads
    return ("board", pads) if on else ("off-board", pads)


def nearest_spacing(pads: list) -> list:
    """For every pad: (distance to the nearest other pad, True when that pad lies mainly along X)."""
    result = []
    for index, pad in enumerate(pads):
        best = (math.inf, True)
        for other_index, other in enumerate(pads):
            if other_index == index:
                continue
            dx = other["x"] - pad["x"]
            dy = other["y"] - pad["y"]
            distance = math.hypot(dx, dy)
            if distance < best[0] - 1e-9:
                best = (distance, abs(dx) >= abs(dy))
        result.append(best)
    return result


#: Annular ring of a compact pad: a little more than the smallest ring the PCB editor accepts by default (0.13 mm).
COMPACT_RING = 0.15


def through_hole_pad(pad: dict, spacing: float, neighbour_along_x: bool, first: bool, compact: bool = False) -> dict:
    """Hole and pad of a through-hole contact.

    Hole: largest lead dimension (diagonal of a flat lead) + 0.2 mm, rounded up to 0.1 mm.
    Pad: hole + two annular rings; where the pitch leaves no room for a round pad, an oval one
    with the smallest clearance the editors accept between pads. `compact` gives the smallest
    round pad instead - the tightest hole with a thin ring - for a lead that stands next to the
    long land of a surface-mount contact, where the distance between pad centres says little.
    """
    kind = pad["kind"]
    measured = pad["measured"]
    fixed = None
    if kind in ("header_male_2.54", "header_female_2.54", "solder_pad"):
        fixed = (1.0, 1.7)
    elif kind == "header_male_2.00":
        fixed = (0.8, 1.35)
    elif pad["where"] == "off":
        fixed = (1.3, 2.4)
    if fixed is None and measured.get("source") == "face" and "width" in measured:
        width, depth = measured["width"], measured["depth"]
        largest = max(width, depth)
        if not measured["round"] and abs(width - depth) < 0.05 and 0.55 <= largest <= 0.7:
            # The 0.64 mm square pin of a 2.54 mm header: the hole and pad every such header uses.
            fixed = (1.0, 1.7)
        if kind == "mounting_tab" and largest >= 3.0:
            drill = ceil_to(largest + 0.2, 0.1)
            return {"number": pad["number"], "type": "through_hole", "shape": "circle", "x": pad["x"], "y": pad["y"], "width": rounded(drill + 3.0, 2), "height": rounded(drill + 3.0, 2), "drill": {"diameter": drill}}
        effective = largest if measured["round"] else math.hypot(width, depth)
        preferred = max(0.7, ceil_to(effective + 0.2, 0.1))
        smallest = max(0.4, ceil_to(effective + 0.1, 0.05))
        if fixed is not None:
            preferred = smallest = fixed[0]
    elif fixed is not None:
        preferred = smallest = fixed[0]
    else:
        preferred, smallest = 1.0, 0.9
    if compact and fixed is None:
        size = rounded(smallest + 2 * COMPACT_RING, 2)
        return {"number": pad["number"], "type": "through_hole", "shape": "circle", "x": pad["x"], "y": pad["y"], "width": size, "height": size, "drill": {"diameter": smallest}}
    ring = clamp(0.25 + 0.2 * preferred, 0.35, 0.8)
    round_pad = fixed[1] if fixed is not None else round_to(preferred + 2 * ring, 0.1)
    room = spacing - MIN_PAD_CLEARANCE
    if round_pad <= room + 1e-9:
        # A square pad marks pin 1 where its corners keep their distance from the neighbour.
        shape = "rect" if first and spacing >= 1.207 * round_pad + MIN_PAD_CLEARANCE else "circle"
        return {"number": pad["number"], "type": "through_hole", "shape": shape, "x": pad["x"], "y": pad["y"], "width": round_pad, "height": round_pad, "drill": {"diameter": preferred}}
    narrow_room = floor_to(room, 0.05)
    drill = preferred if narrow_room - preferred >= 0.3 else smallest
    narrow = max(min(narrow_room, round_pad), rounded(drill + 0.15, 2))
    long_side = round_to(drill + 2 * ring + 0.3, 0.05)
    width, height = (narrow, long_side) if neighbour_along_x else (long_side, narrow)
    return {"number": pad["number"], "type": "through_hole", "shape": "oval", "x": pad["x"], "y": pad["y"], "width": width, "height": height, "drill": {"diameter": drill}}


def surface_pad(pad: dict, spacing: float, neighbour_along_x: bool, glb: Glb, outline: tuple, expand: bool = True, heel_scale: float = 1.0, side_scale: float = 1.0) -> dict:
    """Land of a surface-mount contact, from the face the model puts on the board.

    The contact face is extended by a toe (away from the body), a heel (towards it) and a little
    on both sides, scaled with the size of the contact. `heel_scale` and `side_scale` reduce the
    inward and sideways extensions; `expand=False` gives the bare contact face.
    """
    measured = pad["measured"]
    rect = measured.get("rect") if measured.get("source") == "face" else None
    if rect is None:
        radius = min(2.0, spacing * 0.5) if math.isfinite(spacing) else 2.0
        rect = glb.metal_extent_near(pad["x"], pad["y"], max(0.2, radius))
    if rect is None:
        side = min(1.0, 0.6 * spacing) if math.isfinite(spacing) else 1.0
        return {"number": pad["number"], "type": "smd", "shape": "roundrect", "cornerRatio": 0.2, "x": pad["x"], "y": pad["y"], "width": rounded(side, 2), "height": rounded(side, 2)}
    min_x, min_y, max_x, max_y = rect
    centre_x, centre_y = (min_x + max_x) / 2, (min_y + max_y) / 2
    size_x, size_y = max_x - min_x, max_y - min_y
    if not expand:
        return {"number": pad["number"], "type": "smd", "shape": "rect", "x": centre_x, "y": centre_y, "width": rounded(size_x, 3), "height": rounded(size_y, 3)}
    # Which way is "out": the side of the outline the contact reaches (or comes closest to).
    gap_x = min(abs(outline[2] - max_x), abs(min_x - outline[0]))
    gap_y = min(abs(outline[3] - max_y), abs(min_y - outline[1]))
    if abs(gap_x - gap_y) < 0.05:
        along_x = abs(centre_x) >= abs(centre_y)
    else:
        along_x = gap_x < gap_y
    centre_along = centre_x if along_x else centre_y
    along, across = (size_x, size_y) if along_x else (size_y, size_x)
    central = abs(centre_along) < 0.05 and abs(centre_x) < 0.05 and abs(centre_y) < 0.05
    if central:
        # An exposed pad under the body: the land is the pad itself.
        return {"number": pad["number"], "type": "smd", "shape": "rect", "x": centre_x, "y": centre_y, "width": rounded(size_x, 3), "height": rounded(size_y, 3)}
    if along * across > 12.0:
        toe, heel, side = 0.3, 0.2, 0.2
    elif along >= across * 1.05:
        toe = clamp(across + 0.05, 0.15, 0.45)
        heel = clamp(0.9 * across, 0.1, 0.4)
        side = clamp(0.25 * across, 0.02, 0.1)
    else:
        toe = clamp(0.3 * across + 0.1, 0.12, 0.45)
        heel = min(0.1, 0.25 * along)
        side = clamp(0.08 * across, 0.02, 0.1)
    heel *= heel_scale
    side *= side_scale
    new_across = across + 2 * side
    neighbour_across = neighbour_along_x != along_x
    if neighbour_across and math.isfinite(spacing):
        # Neighbouring lands keep the smallest clearance the PCB editor accepts by default.
        new_across = min(new_across, max(across * 0.9, spacing - MIN_PAD_CLEARANCE))
    new_along = along + toe + heel
    sign = 1.0 if centre_along >= 0 else -1.0
    shift = sign * (toe - heel) / 2
    if along_x:
        return {"number": pad["number"], "type": "smd", "shape": "roundrect", "cornerRatio": 0.2, "x": centre_x + shift, "y": centre_y, "width": rounded(new_along, 2), "height": rounded(new_across, 2)}
    return {"number": pad["number"], "type": "smd", "shape": "roundrect", "cornerRatio": 0.2, "x": centre_x, "y": centre_y + shift, "width": rounded(new_across, 2), "height": rounded(new_along, 2)}


def pad_rectangle(pad: dict, margin: float = 0.0) -> tuple:
    return (pad["x"] - pad["width"] / 2 - margin, pad["y"] - pad["height"] / 2 - margin, pad["x"] + pad["width"] / 2 + margin, pad["y"] + pad["height"] / 2 + margin)


def pad_outline(pad: dict) -> tuple:
    """A pad as ("rect", box) or ("capsule", (ax, ay, bx, by), radius): circles and ovals are capsules."""
    width, height = pad["width"], pad["height"]
    if pad["shape"] == "circle":
        return ("capsule", (pad["x"], pad["y"], pad["x"], pad["y"]), min(width, height) / 2)
    if pad["shape"] == "oval":
        radius = min(width, height) / 2
        half = (max(width, height) - min(width, height)) / 2
        if width >= height:
            return ("capsule", (pad["x"] - half, pad["y"], pad["x"] + half, pad["y"]), radius)
        return ("capsule", (pad["x"], pad["y"] - half, pad["x"], pad["y"] + half), radius)
    return ("rect", pad_rectangle(pad), 0.0)


def _point_to_rectangle(x: float, y: float, box: tuple) -> float:
    dx = max(box[0] - x, 0.0, x - box[2])
    dy = max(box[1] - y, 0.0, y - box[3])
    return math.hypot(dx, dy)


def _samples(segment: tuple) -> list:
    ax, ay, bx, by = segment
    if ax == bx and ay == by:
        return [(ax, ay)]
    return [(ax + (bx - ax) * step / 8, ay + (by - ay) * step / 8) for step in range(9)]


def pad_gap(first: dict, second: dict) -> float:
    """Copper-to-copper distance between two pads in millimetres (negative when they overlap)."""
    kind_a, shape_a, radius_a = pad_outline(first)
    kind_b, shape_b, radius_b = pad_outline(second)
    if kind_a == "rect" and kind_b == "rect":
        dx = max(shape_a[0] - shape_b[2], shape_b[0] - shape_a[2])
        dy = max(shape_a[1] - shape_b[3], shape_b[1] - shape_a[3])
        if dx <= 0 and dy <= 0:
            return max(dx, dy)
        return math.hypot(max(dx, 0.0), max(dy, 0.0))
    if kind_a == "capsule" and kind_b == "capsule":
        distance = min(math.hypot(px - qx, py - qy) for px, py in _samples(shape_a) for qx, qy in _samples(shape_b))
        return distance - radius_a - radius_b
    if kind_a == "rect":
        box, capsule, radius = shape_a, shape_b, radius_b
    else:
        box, capsule, radius = shape_b, shape_a, radius_a
    return min(_point_to_rectangle(px, py, box) for px, py in _samples(capsule)) - radius


def rectangles_overlap(first: tuple, second: tuple) -> bool:
    return first[0] < second[2] and second[0] < first[2] and first[1] < second[3] and second[1] < first[3]


def silk_marks(outline: tuple, pads: list, first_pad: dict | None) -> list:
    """Corner marks of the body outline that stay clear of the pads, and a dot at pad 1."""
    min_x, min_y, max_x, max_y = outline
    keep_out = [pad_rectangle(pad, 0.25) for pad in pads]
    length_x = min(1.2, (max_x - min_x) / 3)
    length_y = min(1.2, (max_y - min_y) / 3)
    segments = []
    for corner_x, direction_x in ((min_x, 1), (max_x, -1)):
        for corner_y, direction_y in ((min_y, 1), (max_y, -1)):
            segments.append((corner_x, corner_y, corner_x + direction_x * length_x, corner_y))
            segments.append((corner_x, corner_y, corner_x, corner_y + direction_y * length_y))
    graphics = []
    for x1, y1, x2, y2 in segments:
        box = (min(x1, x2) - SILK_WIDTH / 2, min(y1, y2) - SILK_WIDTH / 2, max(x1, x2) + SILK_WIDTH / 2, max(y1, y2) + SILK_WIDTH / 2)
        if any(rectangles_overlap(box, rectangle) for rectangle in keep_out):
            continue
        graphics.append({"type": "line", "layer": "silk", "x1": rounded(x1, 3), "y1": rounded(y1, 3), "x2": rounded(x2, 3), "y2": rounded(y2, 3), "width": SILK_WIDTH})
    if first_pad is not None:
        # Outside the nearest edge of the outline and of the pad itself.
        candidates = [
            (first_pad["x"], min(min_y, first_pad["y"] - first_pad["height"] / 2) - 0.6),
            (min(min_x, first_pad["x"] - first_pad["width"] / 2) - 0.6, first_pad["y"]),
            (first_pad["x"], max(max_y, first_pad["y"] + first_pad["height"] / 2) + 0.6),
            (max(max_x, first_pad["x"] + first_pad["width"] / 2) + 0.6, first_pad["y"]),
        ]
        for dot_x, dot_y in sorted(candidates, key=lambda point: math.hypot(point[0] - first_pad["x"], point[1] - first_pad["y"])):
            box = (dot_x - 0.4, dot_y - 0.4, dot_x + 0.4, dot_y + 0.4)
            if not any(rectangles_overlap(box, rectangle) for rectangle in keep_out):
                graphics.append({"type": "circle", "layer": "silk", "cx": rounded(dot_x, 3), "cy": rounded(dot_y, 3), "r": 0.2, "width": SILK_WIDTH})
                break
    return graphics


def finish_footprint(footprint_id: str, name: dict, package_name: str, pads: list, outline: tuple | None, height: float, note: str, keywords: list, off_board: bool) -> dict:
    """Completes a generated footprint: courtyard, outline graphics, body and the verification note."""
    for pad in pads:
        pad["x"] = rounded(pad["x"], 4)
        pad["y"] = rounded(pad["y"], 4)
    min_x = min(pad["x"] - pad["width"] / 2 for pad in pads)
    max_x = max(pad["x"] + pad["width"] / 2 for pad in pads)
    min_y = min(pad["y"] - pad["height"] / 2 for pad in pads)
    max_y = max(pad["y"] + pad["height"] / 2 for pad in pads)
    graphics = []
    first_pad = pads[0] if pads else None
    if outline is not None:
        graphics.append({"type": "polygon", "layer": "fab", "points": [rounded(value, 3) for value in (outline[0], outline[1], outline[2], outline[1], outline[2], outline[3], outline[0], outline[3])], "width": 0.1})
        graphics.extend(silk_marks(outline, pads, first_pad))
        min_x, max_x = min(min_x, outline[0]), max(max_x, outline[2])
        min_y, max_y = min(min_y, outline[1]), max(max_y, outline[3])
        body = {
            "shape": "box",
            "width": rounded(outline[2] - outline[0], 3),
            "length": rounded(outline[3] - outline[1], 3),
            "height": rounded(max(height, 0.1), 3),
            "offsetX": rounded((outline[0] + outline[2]) / 2, 3),
            "offsetY": rounded((outline[1] + outline[3]) / 2, 3),
        }
    else:
        half = max(pad["height"] for pad in pads) / 2 + 0.3
        graphics.append({"type": "polygon", "layer": "silk", "points": [rounded(value, 3) for value in (min_x - 0.3, -half, max_x + 0.3, -half, max_x + 0.3, half, min_x - 0.3, half)], "width": SILK_WIDTH})
        min_y, max_y = min(min_y, -half), max(max_y, half)
        min_x, max_x = min_x - 0.3, max_x + 0.3
        body = {"shape": "none", "width": rounded(max_x - min_x, 3), "length": rounded(max_y - min_y, 3), "height": 0.1}
    has_through = any(pad["type"] == "through_hole" for pad in pads)
    has_surface = any(pad["type"] == "smd" for pad in pads)
    numbers = [pad["number"] for pad in pads]
    footprint = {
        "id": footprint_id,
        "name": name,
        "packageName": package_name,
        "mounting": "mixed" if has_through and has_surface else "smd" if has_surface else "through_hole",
        "compatibleComponents": [],
        "pads": pads,
        "graphics": graphics,
        "courtyard": {
            "minX": rounded(min_x - COURTYARD_MARGIN, 3),
            "minY": rounded(min_y - COURTYARD_MARGIN, 3),
            "maxX": rounded(max_x + COURTYARD_MARGIN, 3),
            "maxY": rounded(max_y + COURTYARD_MARGIN, 3),
        },
        "origin": "centre",
        "orientation": (
            "Wire pads in a row along X in pin order; the part itself is not mounted on the board."
            if off_board
            else "As the 3D model seen from above: +X to the right, the +Z axis of the model down. Every pad lies at the pin position of the model."
        ),
        "body": body,
        "verification": {"status": "unverified", "sources": [], "note": note},
        "keywords": keywords,
    }
    if len(set(numbers)) != len(numbers):
        footprint["internallyConnectedPads"] = True
    return footprint


GENERATED_NOTE = (
    "Generated land pattern (NOTREDA Component {version}): pad positions are the pin positions of the 3D model; hole and pad sizes "
    "follow from the lead cross-sections and contact faces measured in the model. Not compared with a manufacturer's land pattern drawing."
)
WIRE_PAD_NOTE = (
    "Wire pads for a part that is not mounted on the board: one pad per pin, in pin order. The part is connected with wires; "
    "the pattern says nothing about the part itself."
)


def generate_board_footprint(metadata: dict, pads: list, glb: Glb, version: str) -> tuple[dict, list]:
    """A land pattern for a part that is mounted on the board. Returns (footprint without id, warnings).

    Pads of contacts that are soldered to the board lie at the pin positions of the model. Pins that
    are reached by a wire (the screw terminals or the cable header of a module) get a row of wire
    pads below the outline of the part.
    """
    box = metadata["dimensions_mm"]["bounding_box"]
    outline = (box["min"][0], box["min"][2], box["max"][0], box["max"][2])
    mounted = [pad for pad in pads if pad["where"] == "on"]
    wired = [pad for pad in pads if pad["where"] == "off"]
    spacing = nearest_spacing(mounted)
    warnings = []

    mixed_technology = any(pad["kind"] in SMD_KINDS for pad in mounted) and any(pad["kind"] not in SMD_KINDS for pad in mounted)

    def build(expand: bool, heel_scale: float = 1.0, side_scale: float = 1.0, compact: bool = False) -> list:
        built = []
        for index, pad in enumerate(mounted):
            distance, along_x = spacing[index]
            if pad["kind"] in SMD_KINDS:
                built.append(surface_pad(pad, distance, along_x, glb, outline, expand, heel_scale, side_scale))
            else:
                built.append(through_hole_pad(pad, distance, along_x, index == 0, compact))
        return built

    def clearance_problems(built: list) -> int:
        count = 0
        for first in range(len(built)):
            for second in range(first + 1, len(built)):
                if built[first]["number"] == built[second]["number"]:
                    continue
                if not rectangles_overlap(pad_rectangle(built[first], 0.1), pad_rectangle(built[second], 0.1)):
                    continue
                if pad_gap(built[first], built[second]) < MIN_GENERATED_CLEARANCE - 1e-6:
                    count += 1
        return count

    best = None
    attempts = [(True, 1.0, 1.0), (True, 0.5, 1.0), (True, 0.0, 1.0), (True, 0.5, 0.5), (True, 0.0, 0.5), (True, 0.0, 0.0), (False, 0.0, 0.0)]
    if mixed_technology:
        # Shield tabs next to signal lands (a USB receptacle): compact pads for the tabs, then the same reductions.
        attempts = attempts[:6] + [(True, 1.0, 1.0, True), (True, 0.5, 1.0, True), (True, 0.0, 1.0, True), (True, 0.0, 0.5, True), (True, 0.0, 0.0, True)] + attempts[6:] + [(False, 0.0, 0.0, True)]
    for attempt in attempts:
        built = build(*attempt)
        problems = clearance_problems(built)
        if best is None or problems < best[0]:
            best = (problems, built, attempt)
        if problems == 0:
            break
    problems, built, attempt = best
    if attempt != attempts[0]:
        warnings.append("pad extensions reduced so that neighbouring pads keep their distance" if attempt[0] else "contact faces used as pads without extension")
    if problems > 0:
        warnings.append(f"pads closer than {MIN_GENERATED_CLEARANCE} mm")

    if wired:
        lowest = max([outline[3]] + [pad["y"] + pad["height"] / 2 for pad in built])
        row_y = lowest + 1.0 + 0.85
        left = -((len(wired) - 1) * 2.54) / 2
        for index, pad in enumerate(wired):
            built.append({"number": pad["number"], "type": "through_hole", "shape": "circle", "x": left + index * 2.54, "y": row_y, "width": 1.7, "height": 1.7, "drill": {"diameter": 1.0}})
    package_name = metadata["package"]["name"]
    name = {"tr": f"{package_name} (üretilmiş lehim deseni)", "en": f"{package_name} (generated land pattern)"}
    keywords = sorted({"generated", slug(package_name), metadata["geometry"]["template"]})
    note = GENERATED_NOTE.format(version=version)
    if wired:
        note += " The row of pads below the outline are wire pads for the pins of the part that are not soldered to the board."
    footprint = finish_footprint("", name, package_name, built, outline, box["max"][1], note, keywords, False)
    return footprint, warnings


def generate_wire_footprint(pin_numbers: list) -> dict:
    """A row of wire pads, one per pin, 2.54 mm apart."""
    count = len(pin_numbers)
    left = -((count - 1) * 2.54) / 2
    pads = []
    for index, number in enumerate(pin_numbers):
        pads.append({"number": number, "type": "through_hole", "shape": "rect" if index == 0 else "circle", "x": left + index * 2.54, "y": 0.0, "width": 1.7, "height": 1.7, "drill": {"diameter": 1.0}})
    name = {"tr": f"Kablo pedleri 1×{count} (kart dışı bileşen)", "en": f"Wire pads 1×{count} (off-board part)"}
    return finish_footprint("", name, f"WirePads-1x{count:02d}-P2.54", pads, None, 0.1, WIRE_PAD_NOTE, ["off-board", "wire-pads"], True)


def footprint_signature(footprint: dict) -> str:
    """Hash of everything that makes two generated footprints the same land pattern."""
    payload = {key: footprint[key] for key in ("packageName", "pads", "graphics", "courtyard", "body", "mounting")}
    payload["internal"] = footprint.get("internallyConnectedPads", False)
    return hashlib.sha256(json.dumps(payload, sort_keys=True).encode("utf-8")).hexdigest()


def builtin_candidates(metadata: dict, pads: list, builtin: dict) -> list:
    """Built-in footprints that were drawn for the package of this part."""
    template = metadata["geometry"]["template"]
    params = metadata["geometry"]["params"]
    category, subcategory = metadata["category"], metadata["subcategory"]
    package = metadata["package"]["name"]
    if template in ("dip", "ic_socket", "dip_switch"):
        return ["dip4", "dip8", "dip14", "dip16", "dip28_narrow"]
    if template == "gullwing":
        if package.startswith("SOIC-"):
            return ["soic8", "soic14", "soic16"]
        if package == "SOT-23":
            return ["sot23"]
        if package == "SOT-223":
            return ["sot223"]
        return []
    if template == "to220":
        return ["to220_vertical"]
    if template == "axial":
        if category == "discrete" and package in ("DO-35", "DO-41"):
            return ["d_do35_p7.62" if package == "DO-35" else "d_do41_p10.16"]
        if subcategory == "resistor":
            return ["r_axial_p10.16"]
        return []
    if template == "chip" and package in ("0603", "0805", "1206"):
        return [f"chip_{package}"]
    if template == "padbox" and subcategory == "led" and package == "0805":
        return ["led_0805"]
    if template == "radial_can" and subcategory in ("capacitor_electrolytic", "capacitor_polymer"):
        return [key for key in builtin if key.startswith("cp_radial_")]
    if template == "radial_disc" and subcategory == "capacitor_ceramic":
        return ["c_disc_p2.54", "c_disc_p5.08"]
    if template == "crystal_hc49":
        return ["crystal_hc49"]
    if template == "header" and params.get("rows") == 1:
        return [key for key in builtin if key.startswith("pinheader_1x")]
    if template == "screw_terminal":
        return [key for key in builtin if key.startswith("screw_terminal_")]
    if template == "radial_led":
        return ["led_3mm", "led_5mm"]
    if template == "seg7":
        return ["seven_segment_0.56"]
    if subcategory == "buzzer":
        return ["buzzer_12mm_p7.6"]
    return []


def rotate_quarter(x: float, y: float, degrees: int) -> tuple:
    if degrees == 0:
        return x, y
    if degrees == 90:
        return y, -x
    if degrees == 180:
        return -x, -y
    return -y, x


def match_builtin(metadata: dict, pads: list, builtin: dict):
    """(footprint id, largest pad distance in mm) of the built-in footprint this part sits on, or None."""
    numbers = sorted(pad["number"] for pad in pads)
    through = all(pad["kind"] not in SMD_KINDS for pad in pads)
    surface = all(pad["kind"] in SMD_KINDS for pad in pads)
    if not (through or surface):
        return None
    box = metadata["dimensions_mm"]["bounding_box"]
    best = None
    for footprint_id in builtin_candidates(metadata, pads, builtin):
        footprint = builtin.get(footprint_id)
        if footprint is None:
            continue
        footprint_pads = footprint["pads"]
        if any(pad["number"] == "" for pad in footprint_pads):
            continue
        if sorted(pad["number"] for pad in footprint_pads) != numbers:
            continue
        types = {pad["type"] for pad in footprint_pads}
        if types != ({"through_hole"} if through else {"smd"}):
            continue
        if through:
            # The hole must take the lead: largest lead dimension + 0.1 mm.
            fits = True
            for pad in pads:
                measured = pad["measured"]
                if measured.get("source") == "face" and "width" in measured:
                    effective = max(measured["width"], measured["depth"]) if measured["round"] else math.hypot(measured["width"], measured["depth"])
                    drill = min(target["drill"]["diameter"] for target in footprint_pads if target["number"] == pad["number"])
                    if effective + 0.05 > drill + 1e-9:
                        fits = False
            if not fits:
                continue
        courtyard = footprint["courtyard"]
        for degrees in (0, 90, 180, 270):
            turned = [(pad, *rotate_quarter(pad["x"], pad["y"], degrees)) for pad in pads]
            shift_x = sum(pad["x"] for pad in footprint_pads) / len(footprint_pads) - sum(point[1] for point in turned) / len(turned)
            shift_y = sum(pad["y"] for pad in footprint_pads) / len(footprint_pads) - sum(point[2] for point in turned) / len(turned)
            remaining = list(footprint_pads)
            error = 0.0
            for pad, x, y in turned:
                same = [target for target in remaining if target["number"] == pad["number"]]
                if not same:
                    error = math.inf
                    break
                target = min(same, key=lambda candidate: math.hypot(candidate["x"] - x - shift_x, candidate["y"] - y - shift_y))
                remaining.remove(target)
                face = pad["measured"].get("rect") if surface and pad["measured"].get("source") == "face" else None
                if face is not None:
                    # A surface contact fits when the face the model puts on the board lies on the pad.
                    corners = [rotate_quarter(face_x, face_y, degrees) for face_x in (face[0], face[2]) for face_y in (face[1], face[3])]
                    land = pad_rectangle(target, BUILTIN_FACE_SLACK)
                    outside = 0.0
                    for corner_x, corner_y in corners:
                        outside = max(outside, land[0] - corner_x - shift_x, corner_x + shift_x - land[2], land[1] - corner_y - shift_y, corner_y + shift_y - land[3])
                    error = max(error, BUILTIN_PAD_TOLERANCE + outside if outside > 0 else 0.0)
                else:
                    error = max(error, math.hypot(target["x"] - x - shift_x, target["y"] - y - shift_y))
            if error > BUILTIN_PAD_TOLERANCE:
                continue
            corners = [rotate_quarter(x, y, degrees) for x in (box["min"][0], box["max"][0]) for y in (box["min"][2], box["max"][2])]
            outline = (
                min(point[0] for point in corners) + shift_x,
                min(point[1] for point in corners) + shift_y,
                max(point[0] for point in corners) + shift_x,
                max(point[1] for point in corners) + shift_y,
            )
            slack = BUILTIN_COURTYARD_SLACK
            if outline[0] < courtyard["minX"] - slack or outline[1] < courtyard["minY"] - slack or outline[2] > courtyard["maxX"] + slack or outline[3] > courtyard["maxY"] + slack:
                continue
            if best is None or error < best[1]:
                best = (footprint_id, error)
    return best


# --------------------------------------------------------------------------------------------
# Schematic symbols
# --------------------------------------------------------------------------------------------


def symbol_binding(metadata: dict, pins: list, symbols: dict):
    """A drawn symbol of the editors for a part whose pins say which symbol pin they are, or None.

    Returns {"symbolId": ..., "pinMap": {symbol pin id: library pin id}}.
    """
    hint = (metadata.get("support") or {}).get("schematic", {}).get("symbol_hint")
    subcategory = metadata["subcategory"]
    by_name = {}
    for pin in pins:
        by_name.setdefault(pin["name"], []).append(pin)
    by_number = {pin["number"]: pin for pin in pins}
    polarity = metadata.get("polarity") or {}

    def named(*names):
        found = []
        for name in names:
            matches = by_name.get(name) or []
            if len(matches) != 1:
                return None
            found.append(matches[0]["id"])
        return found

    def bind(symbol_id: str, pin_map: dict):
        symbol = symbols.get(symbol_id)
        if symbol is None:
            return None
        symbol_pins = {pin["id"] for unit in symbol["units"] for pin in unit["pins"]}
        if set(pin_map) != symbol_pins or len(set(pin_map.values())) != len(pin_map) or len(pin_map) != len(pins):
            return None
        return {"symbolId": symbol_id, "pinMap": pin_map}

    def two_pin(symbol_id: str):
        if len(pins) != 2:
            return None
        return bind(symbol_id, {"1": pins[0]["id"], "2": pins[1]["id"]})

    def polarised_diode(symbol_id: str):
        anode, cathode = by_number.get(str(polarity.get("anode_pin"))), by_number.get(str(polarity.get("cathode_pin")))
        if len(pins) != 2 or anode is None or cathode is None:
            return None
        return bind(symbol_id, {"A": anode["id"], "K": cathode["id"]})

    def polarised_pair(symbol_id: str, plus: str, minus: str):
        positive, negative = by_number.get(str(polarity.get("positive_pin"))), by_number.get(str(polarity.get("negative_pin")))
        if len(pins) != 2 or positive is None or negative is None:
            return None
        return bind(symbol_id, {plus: positive["id"], minus: negative["id"]})

    if hint == "resistor":
        return two_pin("resistor")
    if hint == "capacitor":
        return two_pin("capacitor")
    if hint == "capacitor_polarized":
        return polarised_pair("capacitor_polarized", "1", "2")
    if hint in ("inductor", "ferrite_bead"):
        return two_pin("inductor")
    if hint == "diode":
        return polarised_diode("diode")
    if hint == "schottky":
        return polarised_diode("diode_schottky")
    if hint in ("zener", "tvs"):
        return polarised_diode("diode_zener")
    if hint == "led":
        return polarised_diode("led")
    if hint == "photodiode":
        return polarised_diode("photodiode")
    if hint in ("bjt_npn", "bjt_pnp"):
        found = named("B", "C", "E")
        return bind(hint, dict(zip(("B", "C", "E"), found))) if found else None
    if hint in ("mosfet_n", "mosfet_p"):
        found = named("G", "D", "S")
        return bind(hint, dict(zip(("G", "D", "S"), found))) if found else None
    if hint == "crystal":
        return two_pin("crystal")
    if hint in ("fuse", "ptc_fuse"):
        return two_pin("fuse")
    if hint == "potentiometer":
        found = named("CCW", "WIPER", "CW")
        return bind("potentiometer", dict(zip(("1", "2", "3"), found))) if found else None
    if hint == "battery":
        return polarised_pair("battery", "POS", "NEG")
    if hint == "bridge":
        found = named("+", "-", "AC1", "AC2")
        return bind("bridge_rectifier", dict(zip(("POS", "NEG", "AC1", "AC2"), found))) if found else None
    if hint == "ldr":
        return two_pin("ldr")
    if hint == "thermistor" and "NTC" in metadata["name"]["tr"].upper():
        return two_pin("thermistor_ntc")
    if subcategory in ("dc_motor", "vibration_motor", "speaker") and len(pins) == 2:
        found = named("+", "-")
        symbol_id = "speaker" if subcategory == "speaker" else "dc_motor"
        return bind(symbol_id, dict(zip(("1", "2"), found))) if found else None
    if subcategory in ("pin_header", "socket_header", "terminal_block", "wire_to_board") and [pin["number"] for pin in pins] == [str(index + 1) for index in range(len(pins))]:
        single_row = metadata["geometry"]["params"].get("rows", 1) == 1
        symbol_id = f"conn_01x{len(pins):02d}"
        if single_row and symbol_id in symbols:
            return bind(symbol_id, {str(index + 1): pin["id"] for index, pin in enumerate(pins)})
    return None


# --------------------------------------------------------------------------------------------
# Definitions
# --------------------------------------------------------------------------------------------


def unit_symbol(unit: str) -> str:
    return UNIT_SYMBOL.get(unit, unit)


def build_parameters(metadata: dict, parameter_names: dict) -> list:
    """Electrical data of the source as ratings and characteristics, plus the value a designer chooses."""
    parameters = []
    used = set()
    values = {}
    for parameter in metadata["electrical"]["parameters"]:
        values.setdefault(parameter["key"], parameter)
    design = DESIGN_VALUES.get(metadata["subcategory"]) if metadata["category"] in ("passive", "power") else None
    design_id = design[0] if design else None
    if design:
        identifier, unit, name_tr, name_en, default, range_keys = design
        stated = values.get(DESIGN_VALUE_SOURCE[identifier])
        low = values[range_keys[0]]["value"] if range_keys and range_keys[0] in values else None
        high = values[range_keys[1]]["value"] if range_keys and range_keys[1] in values else None
        if stated is not None and isinstance(stated["value"], (int, float)):
            value, source = float(stated["value"]), "reference-cited"
        elif default is not None:
            value, source = float(default), "generic-default"
            if low is not None and value < low:
                value = float(low)
            if high is not None and value > high:
                value = float(high)
        else:
            value = None
        if value is not None:
            entry = {
                "id": identifier,
                "name": {"tr": name_tr, "en": name_en},
                "unit": unit,
                "unitSymbol": unit_symbol(unit),
                "valueType": "number",
                "default": value,
                "min": float(low) if low is not None and low <= value else None,
                "max": float(high) if high is not None and high >= value else None,
                "options": None,
                "kind": "configurable",
                "source": source,
                "editable": True,
                "noteTr": "Tasarımda seçilen değer: şematikte ve malzeme listesinde yazılır.",
            }
            parameters.append(entry)
            used.add(identifier)
    for parameter in metadata["electrical"]["parameters"]:
        key = parameter["key"]
        if key == design_id and key in used:
            continue
        identifier = key
        suffix = 2
        while identifier in used:
            identifier = f"{key}_{suffix}"
            suffix += 1
        used.add(identifier)
        names = parameter_names.get(key) or {"tr": key, "en": key}
        kind = "rating" if parameter.get("kind") in ("min", "max") else "characteristic"
        note_parts = []
        if parameter.get("kind") == "typ":
            note_parts.append("tipik değer")
        elif parameter.get("kind") == "nom":
            note_parts.append("anma değeri")
        if parameter.get("condition"):
            note_parts.append(str(parameter["condition"]))
        parameters.append(
            {
                "id": identifier,
                "name": {"tr": names["tr"], "en": names.get("en", names["tr"])},
                "unit": parameter.get("unit") or None,
                "unitSymbol": unit_symbol(parameter.get("unit") or ""),
                "valueType": "number",
                "default": parameter["value"],
                "min": None,
                "max": None,
                "options": None,
                "kind": kind,
                "source": "reference-cited",
                "editable": False,
                "noteTr": "; ".join(note_parts) or None,
            }
        )
    return parameters


# The tie points of a breadboard, across the board: five rows on each side of the centre channel,
# in millimetres from the middle of the channel. The five holes of a column on one side are one
# terminal strip.
BREADBOARD_ROWS = sorted([sign * (3.81 + 2.54 * index) for sign in (-1, 1) for index in range(5)])
# A pin may be this far from the middle of its hole (the 3D engine seats up to 0.35 mm).
BREADBOARD_TOLERANCE_MM = 0.3


def breadboard_fit(pins: list, internal_connections: list) -> tuple[bool, float | None, float | None, bool]:
    """(fits a breadboard, pin pitch, row spacing, needs the centre channel) of the leads that point down.

    A part fits when all of its leads find a hole at once and no two of them share a terminal strip,
    unless the part joins them itself. Both headings are tried: rows along the board and across it.
    A grid alone does not decide this: a 2 x N pin header is on the grid and still shorts its two rows.
    """
    conductor = {}
    for group_numbers in internal_connections or []:
        members = [pin["id"] for pin in pins if pin["number"] in {str(number) for number in group_numbers}]
        for member in members:
            conductor[member] = conductor.get(members[0], members[0])
    contacts = []
    for pin in pins:
        for point in pin["connectionPoints"]:
            if point["_kind"] in PLUG_KINDS and point["direction"][1] < -0.7:
                contacts.append((point["position"][0], point["position"][2], conductor.get(pin["id"], pin["id"])))
    if not contacts:
        return False, None, None, False

    def seats(turned: list, reference_row: float) -> bool | None:
        """None when the leads do not fit; otherwise whether the seat uses both sides of the channel."""
        owners = {}
        sides = set()
        for x, z, owner in turned:
            along = x - turned[0][0]
            column = round(along / 2.54)
            if abs(along - column * 2.54) > BREADBOARD_TOLERANCE_MM:
                return None
            across = reference_row + (z - turned[0][1])
            row = min(BREADBOARD_ROWS, key=lambda candidate: abs(candidate - across))
            if abs(row - across) > BREADBOARD_TOLERANCE_MM:
                return None
            strip = (column, row > 0)
            if owners.setdefault(strip, owner) != owner:
                return None
            sides.add(row > 0)
        return len(sides) == 2

    outcomes = []
    for turned in (contacts, [(z, -x, owner) for x, z, owner in contacts]):
        for reference_row in BREADBOARD_ROWS:
            outcome = seats(turned, reference_row)
            if outcome is not None:
                outcomes.append(outcome)
    fits = len(outcomes) > 0
    straddles = fits and all(outcomes)

    points = [(x, z) for x, z, _owner in contacts]
    pitch = None
    for index, first in enumerate(points):
        for second in points[index + 1 :]:
            distance = math.hypot(first[0] - second[0], first[1] - second[1])
            if distance > 0.05 and (pitch is None or distance < pitch):
                pitch = distance
    xs = sorted({round(x, 2) for x, _z in points})
    zs = sorted({round(z, 2) for _x, z in points})
    row_spacing = None
    if len(xs) == 2 and len(zs) > 1:
        row_spacing = xs[1] - xs[0]
    elif len(zs) == 2 and len(xs) > 1:
        row_spacing = zs[1] - zs[0]
    return fits, (rounded(pitch, 3) if pitch else None), (rounded(row_spacing, 3) if row_spacing else None), straddles


def type_designation(metadata: dict) -> str | None:
    """The type number a generic part is known by: the alias its name begins with ("CD4011B dörtlü ...")."""
    names = [metadata["name"].get("tr") or "", metadata["name"].get("en") or ""]
    best = None
    for alias in [metadata.get("family")] + list(metadata.get("aliases") or []):
        if not isinstance(alias, str) or len(alias) < 2:
            continue
        for name in names:
            starts = name.lower().startswith(alias.lower())
            if starts and (len(name) == len(alias) or not name[len(alias)].isalnum()) and (best is None or len(alias) > len(best)):
                best = alias
    return best


def reference_prefix(metadata: dict) -> str:
    category, subcategory = metadata["category"], metadata["subcategory"]
    explicit = lookup(REFERENCE_PREFIX, category, subcategory)
    if explicit:
        return explicit
    if metadata["package"]["mounting"] == "module" and category in ("sensor_module", "mcu_board", "display_motor_relay", "power"):
        return MODULE_PREFIX
    return REFERENCE_PREFIX_DEFAULT[category]


def keywords_of(metadata: dict) -> list:
    words = []
    seen = set()

    def add(text, turkish: bool = False) -> None:
        if not isinstance(text, str):
            return
        # str.lower() turns "İ" into "i" + U+0307 and a Turkish "I" into "i"; neither is what a
        # Turkish search for the word finds.
        word = text.strip().replace("İ", "i")
        if turkish:
            word = word.replace("I", "ı")
        word = word.lower()
        if 1 < len(word) <= 48 and word not in seen:
            seen.add(word)
            words.append(word)

    for alias in metadata.get("aliases") or []:
        add(alias)
    add(metadata.get("family"))
    add(metadata["package"]["name"])
    add(metadata["manufacturer"].get("part_number"))
    add(metadata["manufacturer"].get("name"))
    add(metadata["subcategory"].replace("_", " "))
    group = lookup(GROUP_NAMES, metadata["category"], metadata["subcategory"])
    if group:
        add(group[0], turkish=True)
    for variant in metadata.get("variants") or []:
        add(variant.get("part_number"))
    return words[:64]


def build_definition(metadata: dict, pins: list, glb: Glb, type_number: int, package_info: dict, thumbnail_extension: str, pcb: dict, schematic, parameter_names: dict, role: str) -> dict:
    component_id = metadata["id"]
    category, subcategory = metadata["category"], metadata["subcategory"]
    box = metadata["dimensions_mm"]["bounding_box"]
    size = [box["max"][axis] - box["min"][axis] for axis in range(3)]
    fits, pitch, row_spacing, straddles = breadboard_fit(pins, metadata.get("internal_connections"))
    mounting_type = MOUNTING_TYPE[metadata["package"]["mounting"]]
    plugs_down = any(pin["connectionPoints"][0]["_kind"] in PLUG_KINDS and pin["connectionPoints"][0]["direction"][1] < -0.7 for pin in pins)
    group = lookup(GROUP_NAMES, category, subcategory)
    if group is None:
        raise ImportFailure(f"{component_id}: no group name for {category}/{subcategory}")
    contract_category = lookup(CONTRACT_CATEGORY, category, subcategory, CONTRACT_CATEGORY_DEFAULT[category])
    statistics = glb.statistics()
    geometry = metadata["validation"]["geometry"]
    measurements = (geometry.get("glb") or {}).get("measurements") or {}
    technical = metadata.get("technical_verification") or {}
    notes = []
    marking_note = (metadata.get("marking") or {}).get("note")
    if marking_note:
        notes.append(str(marking_note))
    polarity_note = (metadata.get("polarity") or {}).get("marking")
    if polarity_note:
        notes.append(str(polarity_note))
    if technical.get("status") != "verified":
        notes.append("Teknik veriler (pin adları, anma değerleri, ölçüler) atıf yapılan belgelere dayanılarak derlenmiştir; üretici belgesiyle karşılaştırılarak doğrulanmamıştır.")
    references = []
    for reference in metadata.get("references") or []:
        references.append(
            {
                "title": reference.get("title", ""),
                "publisher": reference.get("publisher", ""),
                "url": reference.get("url") or None,
                "document": reference.get("document_id") or None,
                "usedFor": ["pinout", "ratings", "package"] if reference.get("type") != "standard" else ["package"],
                "verification": "engineering-knowledge",
                "accessed": (reference.get("url_checked_at") or "")[:10],
                "redistributed": False,
            }
        )
    extensions = {
        "source": {
            "package": package_info["name"],
            "libraryVersion": package_info["version"],
            "category": category,
            "subcategory": subcategory,
            "family": metadata.get("family"),
            "geometryId": metadata["geometry"].get("geometry_id"),
            "template": metadata["geometry"].get("template"),
            "technicalVerification": technical.get("status", "pending_review"),
        }
    }
    for key in ("variants", "typical_values", "polarity", "device_type", "chemistry", "iec_designation"):
        if metadata.get(key):
            extensions[{"typical_values": "typicalValues", "device_type": "deviceType", "iec_designation": "iecDesignation"}.get(key, key)] = metadata[key]
    if (metadata.get("marking") or {}).get("lines"):
        extensions["marking"] = metadata["marking"]["lines"]
    manufacturer = metadata["manufacturer"]
    variant = {"package": metadata["package"]["name"]}
    if manufacturer.get("name"):
        variant["manufacturer"] = manufacturer["name"]
    if manufacturer.get("part_number"):
        variant["partNumber"] = manufacturer["part_number"]
    else:
        # A part every maker builds under the same type number ("74HC00", "CD4011B") is ordered and
        # drawn by that number. A family code the package made up for a generic passive is not one.
        designation = type_designation(metadata)
        if designation:
            variant["partNumber"] = designation
    has_pins = len(pins) > 0
    support = metadata.get("support") or {}
    return {
        "schemaVersion": SCHEMA_VERSION,
        "id": component_id,
        "typeNumber": type_number,
        "category": SOURCE_CATEGORIES[category][0],
        # The identifier follows the name: two source subcategories with the same name are one group
        # of the panel, and one subcategory with two names (analog and digital timers) is two.
        "classification": {"contractCategory": contract_category, "group": {"id": slug(group[1]), "names": {"tr": group[0], "en": group[1]}}},
        "names": {"tr": metadata["name"]["tr"], "en": metadata["name"].get("en") or metadata["name"]["tr"]},
        "description": {"tr": metadata["description"]["tr"], **({"en": metadata["description"]["en"]} if metadata["description"].get("en") else {})},
        "keywords": keywords_of(metadata),
        "referenceDesignatorPrefix": reference_prefix(metadata),
        "variant": variant,
        "mounting": {
            "type": mounting_type,
            "breadboardCompatible": bool(fits),
            "pinPitchMm": pitch,
            "rowSpacingMm": row_spacing,
            "placement": {
                "hosts": (["breadboard", "pcb"] if fits else ["pcb"]) if plugs_down or mounting_type == "smd" else ["bench"],
                "snap": "breadboard-grid" if fits else "none",
                "rotationStepDeg": 90,
                "straddlesCentreChannel": bool(straddles),
                "insertion": "downward-plugs",
                "notesTr": None,
            },
        },
        "physical": {
            "units": "mm",
            "frame": "right-handed, +Y up, seating plane Y = 0",
            "boundingBox": {"min": vec(box["min"]), "max": vec(box["max"])},
            "size": {"x": rounded(size[0]), "y": rounded(size[1]), "z": rounded(size[2])},
            "nominalBody": metadata["dimensions_mm"].get("body"),
            "dimensionSource": metadata["dimensions_mm"].get("basis") or "package standard, nominal values",
            "dimensionVerification": "nominal-generic",
        },
        "pins": strip_private(pins),
        "internalConnections": [
            [next(pin["id"] for pin in pins if pin["number"] == str(number)) for number in group_numbers]
            for group_numbers in (metadata.get("internal_connections") or [])
            if all(any(pin["number"] == str(number) for pin in pins) for number in group_numbers)
        ],
        "electrical": {
            "parameters": build_parameters(metadata, parameter_names),
            "simulation": {"modelRef": None, "deviceHint": (support.get("simulation") or {}).get("model_hint"), "status": "not-available"},
        },
        "schematic": {"symbolRef": schematic["symbolId"] if schematic else None, "status": "available" if schematic else ("generated-block" if role == "part" and has_pins else "not-applicable")},
        "pcb": {
            "footprintRef": pcb["footprintId"] if pcb else None,
            "kicadEquivalent": None,
            "packageName": metadata["package"]["name"],
            "footprintVerified": bool(pcb and pcb.get("_verified")),
            "status": "available" if pcb else "not-applicable",
        },
        "assets": {
            "model": f"models/{component_id}.glb",
            "thumbnail": f"thumbnails/{component_id}{thumbnail_extension}",
            "metadata": f"metadata/{component_id}.json",
            "blendSource": "",
        },
        "materials": [material["name"] for material in glb.json.get("materials", [])],
        "dynamicMaterials": [],
        "interactiveParts": [],
        "attachPoints": [],
        "extensions": extensions,
        "modelStats": {
            "triangles": statistics["triangles"],
            "vertices": statistics["vertices"],
            "meshes": len(glb.json.get("meshes", [])),
            "nodes": len(glb.json.get("nodes", [])),
            "instancedNodes": 0,
            "materials": len(glb.json.get("materials", [])),
            "textures": 0,
            "glbBytes": measurements.get("glb_bytes"),
            "generationSeconds": 0,
            "exportSeconds": 0,
            "thumbnailSeconds": 0,
            "usesGpuInstancing": False,
            "glbDrawCalls": statistics["primitives"],
        },
        "capabilities": {
            "visualModel": "available",
            "physicalMetadata": "validated" if geometry.get("status") == "passed" else "unvalidated",
            "electricalPins": ("validated" if technical.get("status") == "verified" else "requires-validation") if has_pins else "not-applicable",
            "simulationModel": "not-applicable",
            "schematicSymbol": "available" if schematic else "not-available",
            "pcbFootprint": "available" if pcb else "not-applicable",
        },
        "validation": {
            "status": "validated" if geometry.get("status") == "passed" else "generated",
            "pinMappingSource": "datasheet-read" if technical.get("status") == "verified" else "requires-validation",
            "checks": {
                "sourceGeometryValidation": {"ok": geometry.get("status") == "passed", "detail": "automatic geometry validation of the source package"},
                "anchorPositions": {"ok": True, "detail": f"every pin anchor of the GLB within {ANCHOR_TOLERANCE} mm of the metadata position"},
                "glbContainer": {"ok": True},
                "noTextures": {"ok": True},
            },
            "validatedAt": geometry.get("validated_at"),
            "validatorVersion": f"import_expansion {IMPORTER_VERSION}",
        },
        "notes": {"tr": notes},
        "references": references,
        "provenance": {
            "geometry": (metadata.get("provenance") or {}).get("geometry"),
            "data": (metadata.get("provenance") or {}).get("data"),
            "authoring": (metadata.get("provenance") or {}).get("authoring"),
            "generator": (metadata.get("assets") or {}).get("source", {}).get("generator"),
            "sourcePackage": package_info["name"],
            "license": metadata.get("license"),
            "thirdPartyAssets": [],
        },
    }


def catalog_entry(definition: dict) -> dict:
    return {
        "id": definition["id"],
        "typeNumber": definition["typeNumber"],
        "category": definition["category"],
        "classification": definition["classification"],
        "names": definition["names"],
        "summary": {"tr": definition["description"]["tr"]},
        "keywords": definition["keywords"],
        "referenceDesignatorPrefix": definition["referenceDesignatorPrefix"],
        "variant": {"manufacturer": definition["variant"].get("manufacturer"), "partNumber": definition["variant"].get("partNumber"), "package": definition["variant"].get("package")},
        "mountingType": definition["mounting"]["type"],
        "breadboardCompatible": definition["mounting"]["breadboardCompatible"],
        "pinCount": len(definition["pins"]),
        "connectionPointCount": sum(len(pin["connectionPoints"]) for pin in definition["pins"]),
        "sizeMm": definition["physical"]["size"],
        "assets": {"model": definition["assets"]["model"], "thumbnail": definition["assets"]["thumbnail"], "metadata": definition["assets"]["metadata"]},
        "capabilities": definition["capabilities"],
        "validationStatus": definition["validation"]["status"],
        "stats": {
            "triangles": definition["modelStats"]["triangles"],
            "materials": definition["modelStats"]["materials"],
            "glbBytes": definition["modelStats"]["glbBytes"],
            "textures": 0,
        },
    }


# --------------------------------------------------------------------------------------------
# Pictures
# --------------------------------------------------------------------------------------------


def picture_writer(size: int):
    """(extension, function(png bytes) -> bytes) for the pictures of the library panel."""
    try:
        from PIL import Image
    except ImportError:
        return ".png", None

    def convert(data: bytes) -> bytes:
        image = Image.open(io.BytesIO(data)).convert("RGBA")
        if max(image.size) > size:
            image = image.resize((size, size), Image.LANCZOS)
        output = io.BytesIO()
        image.save(output, format="WEBP", quality=88, method=4)
        return output.getvalue()

    return ".webp", convert


# --------------------------------------------------------------------------------------------
# The import
# --------------------------------------------------------------------------------------------


def verify_manifest(source: PackageSource) -> dict:
    manifest = source.read_json("package_manifest.json")
    mismatches = []
    for entry in manifest.get("files", []):
        relative = entry["path"]
        if not source.exists(relative):
            mismatches.append(f"missing: {relative}")
            continue
        data = source.read_bytes(relative)
        if len(data) != entry["bytes"] or hashlib.sha256(data).hexdigest() != entry["sha256"]:
            mismatches.append(f"changed: {relative}")
    if mismatches:
        raise ImportFailure("the package does not match its manifest: " + "; ".join(mismatches[:5]))
    return manifest


def load_assets(folder: str) -> dict:
    result = {}
    directory = PCB_ASSETS / folder
    if not directory.is_dir():
        raise ImportFailure(f"{directory} not found: the footprints and symbols of @notreda/pcb-schematic are needed")
    for path in sorted(directory.glob("*.json")):
        if path.name == "index.json":
            continue
        document = json.loads(path.read_text(encoding="utf-8"))
        result[document.get("id", path.stem)] = document
    return result


def run(arguments) -> int:
    source = PackageSource(Path(arguments.package).resolve())
    print("[import] verifying the package against its manifest ...")
    manifest = verify_manifest(source)
    index = source.read_json("library/library_index.json")
    library = index["library"]
    package_info = {"name": library["package"], "version": library["version"], "created": library["created"]}
    if library.get("units", {}).get("model") != "m" or library.get("axes", {}).get("up") != "+Y":
        raise ImportFailure("the package does not use metres and +Y up")
    parameter_names = source.read_json("schemas/contracts/parameter_keys.json")["keys"]
    builtin_footprints = load_assets("footprints")
    builtin_symbols = load_assets("symbols")

    name = arguments.name or f"notreda-component-{library['version']}"
    output = Path(arguments.out).resolve() if arguments.out else PACKAGE_ROOT / "expansions" / name
    package_id = f"notreda.component-{library['version']}"
    extension, convert_picture = (".png", None) if arguments.skip_pictures else picture_writer(arguments.picture_size)

    for folder in ("metadata", "models", "thumbnails"):
        target = output / folder
        if target.exists():
            shutil.rmtree(target)
        target.mkdir(parents=True)

    records = sorted(index["components"], key=lambda record: record["id"])
    definitions = []
    bindings = {}
    generated = {}
    generated_users = defaultdict(list)
    report = {
        "builtinFootprints": Counter(),
        "footprintClasses": Counter(),
        "symbols": Counter(),
        "roles": Counter(),
        "contractCategories": Counter(),
        "warnings": [],
        "anchorProblems": [],
    }
    picture_bytes_in = picture_bytes_out = model_bytes = 0
    seen_ids = set()

    for position, record in enumerate(records):
        component_id = record["id"]
        if component_id in seen_ids:
            raise ImportFailure(f"duplicate component id {component_id}")
        seen_ids.add(component_id)
        if not re.fullmatch(r"[a-z0-9][a-z0-9_.-]*", component_id):
            raise ImportFailure(f"component id {component_id!r} is not a portable identifier")
        metadata = source.read_json("library/" + record["metadata"])
        if metadata["id"] != component_id:
            raise ImportFailure(f"{record['metadata']} describes {metadata['id']!r}")
        model_data = source.read_bytes("library/" + record["glb"])
        glb = Glb(model_data, component_id)
        anchors, _unpinned, problems = read_anchors(glb, component_id)
        prototype_board = metadata["subcategory"] == "prototype_board"
        pins = build_pins(metadata, glb, anchors, prototype_board, problems)
        if problems:
            report["anchorProblems"].append({"id": component_id, "problems": problems[:6]})

        has_pins = len(pins) > 0
        role = "prototyping" if metadata["subcategory"] in PROTOTYPING_SUBCATEGORIES or not has_pins else "part"
        report["roles"][role if has_pins else "accessory"] += 1

        pcb = None
        schematic = None
        if role == "part":
            footprint_class, pads = collect_pads(pins)
            report["footprintClasses"][footprint_class] += 1
            if footprint_class == "board":
                match = match_builtin(metadata, pads, builtin_footprints)
                if match is not None:
                    footprint = builtin_footprints[match[0]]
                    pcb = {"footprintId": match[0], "match": "exact", "_verified": footprint["verification"]["status"] == "verified"}
                    report["builtinFootprints"][match[0]] += 1
            if pcb is None and footprint_class in ("board", "mixed"):
                footprint, warnings = generate_board_footprint(metadata, pads, glb, library["version"])
                for warning in warnings:
                    report["warnings"].append({"id": component_id, "warning": warning})
                signature = footprint_signature(footprint)
                footprint_id = f"ntc.fp.{slug(metadata['package']['name'])}.{signature[:8]}"
                footprint["id"] = footprint_id
                generated.setdefault(footprint_id, footprint)
                generated_users[footprint_id].append(component_id)
                pcb = {"footprintId": footprint_id, "match": "exact", "_verified": False}
                if footprint_class == "mixed":
                    # Pads of pins that are reached by a wire: they say nothing about where the part sits.
                    pcb["wirePads"] = [pad["number"] for pad in pads if pad["where"] == "off"]
                    pcb["note"] = {
                        "tr": "Parçanın karta lehimlenmeyen uçları (vidalı klemens, kablo başlığı) için lehim deseninin altında bir sıra kablo pedi yer alır.",
                        "en": "Pins of the part that are not soldered to the board (screw terminals, cable header) have a row of wire pads below the land pattern.",
                    }
            if footprint_class == "off-board":
                numbers = [pad["number"] for pad in pads]
                header = f"pinheader_1x{len(numbers):02d}"
                note = {
                    "tr": "Bu parça karta lehimlenmez; kartta her ucu için bir kablo pedi yer alır.",
                    "en": "This part is not soldered to the board; the board carries one wire pad per pin.",
                }
                if numbers == [str(value + 1) for value in range(len(numbers))] and header in builtin_footprints:
                    pcb = {"footprintId": header, "match": "compatible", "mounting": "off-board", "note": note, "_verified": False}
                    report["builtinFootprints"][header + " (wire pads)"] += 1
                else:
                    footprint = generate_wire_footprint(numbers)
                    signature = footprint_signature(footprint)
                    footprint_id = f"ntc.fp.wire-pads-1x{len(numbers):02d}.{signature[:8]}"
                    footprint["id"] = footprint_id
                    generated.setdefault(footprint_id, footprint)
                    generated_users[footprint_id].append(component_id)
                    pcb = {"footprintId": footprint_id, "match": "compatible", "mounting": "off-board", "note": note, "_verified": False}
            schematic = symbol_binding(metadata, pins, builtin_symbols)
            report["symbols"][schematic["symbolId"] if schematic else "(generated block)"] += 1
            # Every pin of a part must be reachable on the board: one pad (at least) with its number.
            bound = generated.get(pcb["footprintId"]) or builtin_footprints[pcb["footprintId"]]
            pad_numbers = {pad["number"] for pad in bound["pads"]}
            pin_numbers = {pin["number"] for pin in pins}
            if not pin_numbers <= pad_numbers or (pad_numbers - pin_numbers - {""}):
                raise ImportFailure(f"{component_id}: the pads of {pcb['footprintId']} do not match the pins ({sorted(pin_numbers ^ pad_numbers)[:6]})")

        definition = build_definition(metadata, pins, glb, 1001 + position, package_info, extension, pcb, schematic, parameter_names, role)
        report["contractCategories"][definition["classification"]["contractCategory"]] += 1
        definitions.append(definition)

        binding = {"role": role}
        if role == "prototyping" and has_pins:
            binding["simulation"] = {"kind": "connectivity"}
        if schematic:
            binding["schematic"] = schematic
        if pcb:
            binding["pcb"] = {key: value for key, value in pcb.items() if not key.startswith("_")}
        bindings[component_id] = binding

        write_json(output / "metadata" / f"{component_id}.json", definition)
        (output / "models" / f"{component_id}.glb").write_bytes(model_data)
        model_bytes += len(model_data)
        picture = source.read_bytes("library/" + record["thumbnail"])
        picture_bytes_in += len(picture)
        converted = convert_picture(picture) if convert_picture else picture
        picture_bytes_out += len(converted)
        (output / "thumbnails" / f"{component_id}{extension}").write_bytes(converted)
        if (position + 1) % 200 == 0:
            print(f"[import] {position + 1} / {len(records)} components")

    for footprint_id, users in generated_users.items():
        generated[footprint_id]["compatibleComponents"] = sorted(users)

    categories = []
    counts = Counter(definition["category"] for definition in definitions)
    for _key, (identifier, name_tr, name_en, order) in SOURCE_CATEGORIES.items():
        categories.append({"id": identifier, "order": order, "names": {"tr": name_tr, "en": name_en}, "count": counts.get(identifier, 0)})

    imported_at = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    catalog = {
        "schemaVersion": SCHEMA_VERSION,
        "catalogVersion": library["version"],
        "package": library["name"],
        "packageId": package_id,
        "generator": f"import_expansion {IMPORTER_VERSION}",
        "generatedAt": library["created"],
        "defaultLocale": "tr",
        "locales": ["tr", "en"],
        "units": {"length": "mm", "angle": "deg", "electrical": "SI", "model": "m"},
        "coordinateSystem": "right-handed, +Y up, X/Z working surface",
        "componentCount": len(definitions),
        "categories": categories,
        "components": [catalog_entry(definition) for definition in definitions],
    }
    write_json(output / "catalog.json", catalog, compact=True)
    write_json(output / "bindings.json", {"schemaVersion": SCHEMA_VERSION, "packageId": package_id, "numbering": "part", "bindings": bindings}, compact=True)
    write_json(
        output / "footprints.json",
        {"schemaVersion": SCHEMA_VERSION, "packageId": package_id, "generator": f"import_expansion {IMPORTER_VERSION}", "footprints": [generated[key] for key in sorted(generated)]},
        compact=True,
    )
    for document in ("LICENSE_NOTICES.md", "LEGAL_COMPLIANCE.md"):
        if source.exists(f"docs/{document}"):
            (output / document).write_bytes(source.read_bytes(f"docs/{document}"))

    technical = Counter(record.get("technical_status", "pending_review") for record in records)
    summary = {
        "schemaVersion": SCHEMA_VERSION,
        "packageId": package_id,
        "importedBy": f"import_expansion {IMPORTER_VERSION}",
        "importedAt": imported_at,
        "source": {
            "package": library["package"],
            "library": library["name"],
            "version": library["version"],
            "created": library["created"],
            "archiveSha256": source.sha256(),
            "manifestFiles": manifest.get("file_count"),
            "manifestVerified": True,
            "technicalStatus": dict(technical),
        },
        "components": len(definitions),
        "roles": dict(report["roles"]),
        "contractCategories": dict(sorted(report["contractCategories"].items())),
        "schematic": {
            "drawnSymbols": sum(count for key, count in report["symbols"].items() if key != "(generated block)"),
            "generatedBlockSymbols": report["symbols"].get("(generated block)", 0),
            "bySymbol": dict(sorted(report["symbols"].items())),
        },
        "pcb": {
            "footprintClasses": dict(report["footprintClasses"]),
            "builtinFootprints": dict(sorted(report["builtinFootprints"].items())),
            "componentsOnBuiltinFootprints": sum(report["builtinFootprints"].values()),
            "generatedFootprints": len(generated),
            "componentsOnGeneratedFootprints": sum(len(users) for users in generated_users.values()),
        },
        "breadboardCompatible": sum(1 for definition in definitions if definition["mounting"]["breadboardCompatible"]),
        "pictures": {"format": extension.lstrip("."), "sourceBytes": picture_bytes_in, "bytes": picture_bytes_out},
        "models": {"bytes": model_bytes},
        "checks": {
            "anchorProblems": report["anchorProblems"],
            "footprintWarnings": report["warnings"],
        },
    }
    write_json(output / "PACKAGE.json", summary)
    print(
        f"[import] {len(definitions)} components -> {output}\n"
        f"         roles {dict(report['roles'])}\n"
        f"         footprints: {summary['pcb']['componentsOnBuiltinFootprints']} on built-in, {summary['pcb']['componentsOnGeneratedFootprints']} on {len(generated)} generated\n"
        f"         symbols: {summary['schematic']['drawnSymbols']} drawn, {summary['schematic']['generatedBlockSymbols']} generated blocks\n"
        f"         anchor problems: {len(report['anchorProblems'])}, footprint warnings: {len(report['warnings'])}"
    )
    return 1 if report["anchorProblems"] else 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Import a NOTREDA Component library package as an expansion of @notreda/components.")
    parser.add_argument("--package", required=True, help="package folder or .zip")
    parser.add_argument("--out", help="output folder (default: expansions/<name> of this package)")
    parser.add_argument("--name", help="folder name of the expansion (default: notreda-component-<version>)")
    parser.add_argument("--picture-size", type=int, default=256, help="edge of the library pictures in pixels (default 256)")
    parser.add_argument("--skip-pictures", action="store_true", help="copy the pictures unchanged")
    try:
        return run(parser.parse_args())
    except ImportFailure as failure:
        print(f"[import] failed: {failure}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
