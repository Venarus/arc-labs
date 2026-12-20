"""Compile COMPONENT_CATALOG.json and the shared asset tables from the per-component metadata.

    python scripts/build_catalog.py

The catalog is a light index (no pin lists) so that an application can show and search thousands of
components and load the full ComponentDefinition of only the selected one.
"""
from __future__ import annotations

import datetime
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.dont_write_bytecode = True  # keep the transferable folder free of __pycache__ folders
for search_path in (HERE, os.path.join(ROOT, "blender", "scripts"), os.path.join(ROOT, "blender")):
    if search_path not in sys.path:
        sys.path.insert(0, search_path)

from nlgen.connectors import connector_types  # noqa: E402
from nlgen.materials import library_json  # noqa: E402
from nlgen.catalog import TARGET_COMPONENT_COUNT  # noqa: E402
from nlgen.spec import CATEGORIES, GENERATOR_VERSION, SCHEMA_VERSION  # noqa: E402

CATALOG_VERSION = "1.0.0"


def write_json(path, document, indent=1):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    temporary = path + ".tmp"
    with open(temporary, "w", encoding="utf-8", newline="\n") as handle:
        json.dump(document, handle, ensure_ascii=False, indent=indent)
        handle.write("\n")
    os.replace(temporary, path)


def load_definitions(root, folder):
    directory = os.path.join(root, folder)
    definitions = []
    if not os.path.isdir(directory):
        return definitions
    for name in sorted(os.listdir(directory)):
        if not name.endswith(".json") or name in ("connector_types.json", "connector_parts.json"):
            continue
        with open(os.path.join(directory, name), "r", encoding="utf-8") as handle:
            definitions.append(json.load(handle))
    return definitions


def entry(definition):
    stats = definition["modelStats"]
    points = sum(len(pin["connectionPoints"]) for pin in definition["pins"])
    return {
        "id": definition["id"],
        "typeNumber": definition["typeNumber"],
        "category": definition["category"],
        "names": definition["names"],
        "summary": {"tr": definition["description"]["tr"]},
        "keywords": definition["keywords"],
        "referenceDesignatorPrefix": definition["referenceDesignatorPrefix"],
        "variant": {key: definition["variant"].get(key) for key in ("manufacturer", "partNumber", "package")},
        "mountingType": definition["mounting"]["type"],
        "breadboardCompatible": definition["mounting"]["breadboardCompatible"],
        "pinCount": len(definition["pins"]),
        "connectionPointCount": points,
        "sizeMm": definition["physical"]["size"],
        "assets": {key: definition["assets"].get(key) for key in ("model", "thumbnail", "metadata")},
        "capabilities": definition["capabilities"],
        "validationStatus": definition["validation"]["status"],
        "stats": {"triangles": stats["triangles"], "materials": stats["materials"],
                  "glbBytes": stats.get("glbBytes"), "textures": stats.get("textures", 0)},
    }


def build(root=ROOT):
    components = sorted(load_definitions(root, "assets/metadata"), key=lambda item: item["typeNumber"])
    connector_parts = load_definitions(root, "assets/connectors")
    categories = []
    for identifier, (order, tr, en, expected) in sorted(CATEGORIES.items(), key=lambda item: item[1][0]):
        categories.append({
            "id": identifier, "order": order, "names": {"tr": tr, "en": en}, "expectedCount": expected,
            "count": sum(1 for definition in components if definition["category"] == identifier),
        })
    now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    catalog = {
        "schemaVersion": SCHEMA_VERSION,
        "catalogVersion": CATALOG_VERSION,
        "package": "@notreda/components",
        "packageId": "notreda.core-library",
        "generator": f"nlgen {GENERATOR_VERSION}",
        "generatedAt": now,
        "defaultLocale": "tr",
        "locales": ["tr", "en"],
        "units": {"length": "mm", "assetLength": "m", "rotation": "deg", "electrical": "SI"},
        "coordinateSystem": "right-handed, +Y up, X/Z working surface",
        "targetComponentCount": TARGET_COMPONENT_COUNT,
        "componentCount": len(components),
        "categories": categories,
        "components": [entry(definition) for definition in components],
        "connectorParts": [{
            "id": definition["id"], "names": definition["names"],
            "assets": {key: definition["assets"].get(key) for key in ("model", "thumbnail", "metadata")},
            "validationStatus": definition["validation"]["status"],
        } for definition in connector_parts],
        "sharedAssets": {
            "materialLibrary": "assets/materials/material_library.json",
            "connectorTypes": "assets/connectors/connector_types.json",
        },
    }
    write_json(os.path.join(root, "COMPONENT_CATALOG.json"), catalog)
    write_json(os.path.join(root, "assets", "materials", "material_library.json"), library_json())
    write_json(os.path.join(root, "assets", "connectors", "connector_types.json"), connector_types())

    # Breadboard connection tables: a focused extract for engines that only need the tie-point groups.
    for definition in components:
        board = definition.get("extensions", {}).get("breadboard")
        if not board:
            continue
        groups = [{
            "pin": pin["id"], "displayName": pin["displayName"],
            "tiePoints": [point["id"] for point in pin["connectionPoints"]],
        } for pin in definition["pins"]]
        tie_points = [{
            "id": point["id"], "pin": pin["id"], "position": point["position"],
            "instanceIndex": point.get("instanceIndex"),
        } for pin in definition["pins"] for point in pin["connectionPoints"]]
        tie_points.sort(key=lambda item: item["instanceIndex"])
        write_json(os.path.join(root, "assets", "breadboards", f"{definition['id']}.connections.json"), {
            "schemaVersion": SCHEMA_VERSION, "componentId": definition["id"], "layout": board,
            "units": "mm", "frame": "component local, +Y up",
            "electricalGroups": groups, "tiePoints": tie_points,
        }, indent=None)
    return catalog


if __name__ == "__main__":
    result = build()
    print(f"catalog: {result['componentCount']} components, {len(result['connectorParts'])} connector parts")
