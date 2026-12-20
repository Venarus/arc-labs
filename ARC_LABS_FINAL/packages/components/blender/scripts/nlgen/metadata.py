"""Turn a spec plus the generated assembly into a ComponentDefinition document (schema 1.0.0).

Positions and directions are written in the exported runtime frame (right-handed, Y up) in
millimetres, i.e. glTF translation (metres) x 1000.
"""
from __future__ import annotations

import datetime

from .geometry import to_runtime
from .spec import GENERATOR_VERSION, SCHEMA_VERSION

ANCHOR_PREFIX = "CP__"
ATTACH_PREFIX = "ATTACH__"
PART_PREFIX = "PART__"


def _round(values, digits=4):
    return [round(float(value) + 0.0, digits) for value in values]


def runtime_bounds(low, high):
    corners = [to_runtime((x, y, z)) for x in (low[0], high[0]) for y in (low[1], high[1]) for z in (low[2], high[2])]
    minimum = [min(corner[axis] for corner in corners) for axis in range(3)]
    maximum = [max(corner[axis] for corner in corners) for axis in range(3)]
    return minimum, maximum


class SpecMismatch(Exception):
    """Raised when geometry anchors and electrical pins disagree."""


def asset_paths(spec):
    component_id = spec["id"]
    if spec.get("group") == "connector":
        return {
            "model": f"assets/connectors/{component_id}.glb",
            "thumbnail": f"assets/connectors/{component_id}.png",
            "metadata": f"assets/connectors/{component_id}.json",
            "blendSource": f"blender/source/connectors/{component_id}.blend",
        }
    return {
        "model": f"assets/models/{component_id}.glb",
        "thumbnail": f"assets/thumbnails/{component_id}.png",
        "metadata": f"assets/metadata/{component_id}.json",
        "blendSource": f"blender/source/{component_id}.blend",
    }


def build_definition(spec, asm, stats, timings, blender_version, thumbnail_written):
    component_id = spec["id"]
    spec_pin_ids = [pin["id"] for pin in spec["pins"]]
    if len(set(spec_pin_ids)) != len(spec_pin_ids):
        raise SpecMismatch(f"duplicate pin ids in spec {component_id}")
    by_pin: dict = {pin_id: [] for pin_id in spec_pin_ids}
    for anchor in asm.anchors:
        if anchor["pin"] not in by_pin:
            raise SpecMismatch(f"anchor for unknown pin {anchor['pin']!r} in {component_id}")
        point = {
            "id": anchor["cp"],
            "node": f"{ANCHOR_PREFIX}{anchor['pin']}__{anchor['cp']}" if anchor.get("exportNode", True) else None,
            "position": _round(to_runtime(anchor["position"])),
            "direction": _round(to_runtime(anchor["direction"]), 6),
            "connector": anchor["connector"],
            "contact": {"shape": anchor["shape"], "sizeMm": anchor["size"], "lengthMm": anchor["length"]},
        }
        if anchor.get("parent"):
            point["parentNode"] = PART_PREFIX + anchor["parent"]
        if anchor.get("instance") is not None:
            point["instanceIndex"] = anchor["instance"]
        if anchor.get("note"):
            point["noteTr"] = anchor["note"]
        by_pin[anchor["pin"]].append(point)
    missing = [pin_id for pin_id, points in by_pin.items() if not points]
    if missing:
        raise SpecMismatch(f"pins without a physical connection point in {component_id}: {missing[:8]}")
    for pin_id, points in by_pin.items():
        ids = [point["id"] for point in points]
        if len(set(ids)) != len(ids):
            raise SpecMismatch(f"duplicate connection point ids on pin {pin_id} of {component_id}")

    pins = []
    for pin in spec["pins"]:
        entry = {key: value for key, value in pin.items() if value not in (None, [])}
        entry["connectionPoints"] = by_pin[pin["id"]]
        pins.append(entry)

    low, high = asm.bounds()
    bb_min, bb_max = runtime_bounds(low, high)
    size = [bb_max[axis] - bb_min[axis] for axis in range(3)]
    paths = asset_paths(spec)

    interactive = []
    for moving in asm.moving:
        interactive.append({
            "node": PART_PREFIX + moving["part"], "kind": moving["kind"],
            "axis": _round(to_runtime(moving["axis"]), 6), "pivot": _round(to_runtime(moving["pivot"])),
            "limits": moving["limits"], "parameter": moving["parameter"], "noteTr": moving["note_tr"],
        })
    attach_points = []
    for point in asm.attach_points:
        entry = {
            "id": point["id"], "node": ATTACH_PREFIX + point["id"], "kind": point["kind"],
            "position": _round(to_runtime(point["position"])),
            "direction": _round(to_runtime(point["direction"]), 6),
        }
        if point.get("parent"):
            entry["parentNode"] = PART_PREFIX + point["parent"]
        attach_points.append(entry)

    materials = sorted({name for part in asm.parts.values() if part.faces for name in part.materials})
    footprint = spec.get("footprint")
    simulation_ref = spec.get("simulationRef")
    symbol_ref = spec.get("symbolRef")
    pin_verification = spec["pinVerification"]

    definition = {
        "schemaVersion": SCHEMA_VERSION,
        "id": component_id,
        "typeNumber": spec["typeNumber"],
        "category": spec["category"],
        "names": spec["names"],
        "description": {"tr": spec["descriptionTr"]},
        "keywords": spec["keywords"],
        "referenceDesignatorPrefix": spec["referencePrefix"],
        "variant": spec["variant"],
        "mounting": spec["mounting"],
        "physical": {
            "units": "mm",
            "frame": "right-handed, +Y up, seating plane Y = 0",
            "boundingBox": {"min": _round(bb_min), "max": _round(bb_max)},
            "size": {"x": round(size[0], 4), "y": round(size[1], 4), "z": round(size[2], 4)},
            "nominalBody": spec.get("nominalBodyMm"),
            "dimensionSource": spec["dimensionSource"],
            "dimensionVerification": spec["dimensionVerification"],
        },
        "pins": pins,
        "internalConnections": spec["internalConnections"],
        "electrical": {
            "parameters": spec["parameters"],
            "simulation": {
                "modelRef": f"notreda.sim.{simulation_ref}" if simulation_ref else None,
                "deviceHint": spec.get("simulationHint"),
                "status": "reference-only" if simulation_ref else "not-applicable",
            },
        },
        "schematic": {
            "symbolRef": f"notreda.sym.{symbol_ref}" if symbol_ref else None,
            "status": "reference-only" if symbol_ref else "not-available",
        },
        "pcb": {
            "footprintRef": f"notreda.fp.{footprint['name']}" if footprint else None,
            "kicadEquivalent": footprint.get("kicad") if footprint else None,
            "packageName": spec["variant"].get("package"),
            "footprintVerified": False,
            "status": "reference-only" if footprint else "not-applicable",
        },
        "assets": {
            "model": paths["model"],
            "thumbnail": paths["thumbnail"] if thumbnail_written else None,
            "metadata": paths["metadata"],
            "blendSource": paths["blendSource"],
        },
        "materials": materials,
        "dynamicMaterials": asm.dynamic_materials,
        "interactiveParts": interactive,
        "attachPoints": attach_points,
        "extensions": dict(asm.info),
        "modelStats": {
            "triangles": stats["triangles"],
            "vertices": stats["vertices"],
            "meshes": stats["meshes"],
            "nodes": stats["nodes"],
            "instancedNodes": stats["instancedNodes"],
            "materials": stats["materials"],
            "textures": 0,
            "glbBytes": stats.get("glbBytes"),
            "generationSeconds": round(timings.get("generation", 0.0), 4),
            "exportSeconds": round(timings.get("export", 0.0), 4),
            "thumbnailSeconds": round(timings.get("thumbnail", 0.0), 4),
        },
        "capabilities": {
            "visualModel": "available",
            "physicalMetadata": "unvalidated",
            "electricalPins": "requires-validation" if pin_verification == "requires-validation" else "unvalidated",
            "simulationModel": "reference-only" if simulation_ref else "not-applicable",
            "schematicSymbol": "reference-only" if symbol_ref else "not-available",
            "pcbFootprint": "reference-only" if footprint else "not-applicable",
        },
        "validation": {
            "status": "generated",
            "pinMappingSource": pin_verification,
            "checks": {},
            "validatedAt": None,
        },
        "notes": {"tr": spec["notesTr"]},
        "references": spec["references"],
        "provenance": {
            "geometry": "original-procedural",
            "generator": f"nlgen {GENERATOR_VERSION}",
            "template": spec["build"][0],
            "blenderVersion": blender_version,
            "generatedAt": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "thirdPartyAssets": [],
            "license": "unassigned - pending NOTREDA Labs licensing decision",
        },
    }
    return definition
