"""Round-trip check: import every exported GLB back into Blender and compare with the metadata.

    blender --background --factory-startup --python blender/scripts/verify_glb_import.py

For each component the GLB is imported with Blender's own glTF importer (an independent consumer of
the files), then the script compares the world bounding box (converted back to the runtime frame) and
every anchor position with the metadata. Results go to tests/reports/blender_import_roundtrip.json.
"""
from __future__ import annotations

import datetime
import json
import os
import sys
import time

import bpy
from mathutils import Vector

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
TOLERANCE_MM = 0.05


def runtime(vector):
    """Blender (Z up, metres) -> runtime frame (Y up, millimetres)."""
    return (vector.x * 1000.0, vector.z * 1000.0, -vector.y * 1000.0)


def main():
    metadata_dir = os.path.join(ROOT, "assets", "metadata")
    results = {}
    started = time.perf_counter()
    for name in sorted(os.listdir(metadata_dir)):
        if not name.endswith(".json"):
            continue
        with open(os.path.join(metadata_dir, name), "r", encoding="utf-8") as handle:
            definition = json.load(handle)
        bpy.ops.wm.read_factory_settings(use_empty=True)
        mark = time.perf_counter()
        bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT, definition["assets"]["model"]))
        import_seconds = time.perf_counter() - mark
        bpy.context.view_layer.update()
        low = [float("inf")] * 3
        high = [float("-inf")] * 3
        mesh_objects = 0
        for scene_object in bpy.context.scene.objects:
            if scene_object.type != "MESH":
                continue
            mesh_objects += 1
            for corner in scene_object.bound_box:
                point = runtime(scene_object.matrix_world @ Vector(corner))
                for axis in range(3):
                    low[axis] = min(low[axis], point[axis])
                    high[axis] = max(high[axis], point[axis])
        box = definition["physical"]["boundingBox"]
        bounds_error = max(max(abs(low[axis] - box["min"][axis]), abs(high[axis] - box["max"][axis])) for axis in range(3))
        anchor_error = 0.0
        missing = []
        for pin in definition["pins"]:
            for point in pin["connectionPoints"]:
                if not point.get("node"):
                    continue
                anchor = bpy.context.scene.objects.get(point["node"])
                if anchor is None:
                    missing.append(point["node"])
                    continue
                position = runtime(anchor.matrix_world.translation)
                anchor_error = max(anchor_error, max(abs(position[axis] - point["position"][axis]) for axis in range(3)))
        results[definition["id"]] = {
            "ok": bounds_error <= TOLERANCE_MM and anchor_error <= TOLERANCE_MM and not missing,
            "boundsErrorMm": round(bounds_error, 5), "anchorErrorMm": round(anchor_error, 5),
            "missingAnchors": missing, "meshObjects": mesh_objects, "importSeconds": round(import_seconds, 4),
        }
    report = {
        "test": "Blender glTF importer round trip",
        "blender": bpy.app.version_string,
        "executedAt": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "toleranceMm": TOLERANCE_MM,
        "components": len(results),
        "passed": sum(1 for result in results.values() if result["ok"]),
        "failed": sorted(identifier for identifier, result in results.items() if not result["ok"]),
        "totalSeconds": round(time.perf_counter() - started, 2),
        "results": results,
    }
    path = os.path.join(ROOT, "tests", "reports", "blender_import_roundtrip.json")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as handle:
        json.dump(report, handle, ensure_ascii=False, indent=1)
        handle.write("\n")
    print(f"[roundtrip] {report['passed']}/{report['components']} components passed; failed: {report['failed']}")


if __name__ == "__main__":
    main()
