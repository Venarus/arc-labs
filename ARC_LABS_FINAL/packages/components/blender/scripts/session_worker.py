"""Generate components inside a RUNNING Blender session.

The orchestrator (scripts/generate_library.py) starts Blender itself, in the background. Where Blender is
already open - its Scripting workspace, or a tool that drives the running application through the Python
interface - the same components are generated in that session:

    import sys
    sys.path.insert(0, r"<library>/blender/scripts")
    import session_worker
    session_worker.run(["instrument-multimeter"])

and the bookkeeping (manifest, validation, catalog) is done afterwards, outside Blender:

    python scripts/generate_library.py --only instrument-multimeter --from-results build/session_results.jsonl

What differs from the background worker (worker.py), and why:

* The scene is emptied by removing its datablocks. The background worker loads the factory file, which a
  running session must never do to the file it has open.
* The .blend source is written as a copy, so the session keeps its own file name and state.
* User preferences are left alone (the background worker switches the .blend1 backups off for its own
  process); a backup this script would create is removed again.

Geometry, materials, GLB export, the thumbnail studio and the render settings are exactly those of
worker.py: ``worker.generate`` is called unchanged.
"""
from __future__ import annotations

import json
import os
import sys
import time
import traceback
import types

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
BLENDER_DIR = os.path.dirname(SCRIPT_DIR)
PROJECT_ROOT = os.path.dirname(BLENDER_DIR)
for search_path in (SCRIPT_DIR, BLENDER_DIR):
    if search_path not in sys.path:
        sys.path.insert(0, search_path)

import bpy  # noqa: E402

GENERATOR_MODULES = ("nlgen", "templates", "worker")
DEFAULT_RESULTS = os.path.join(PROJECT_ROOT, "build", "session_results.jsonl")


def _fresh_generator():
    """Import the generator anew, so that templates and specs edited since the last call are used."""
    for name in [name for name in sys.modules if name.split(".")[0] in GENERATOR_MODULES]:
        del sys.modules[name]
    sys.dont_write_bytecode = True
    import worker  # noqa: PLC0415 - imported late on purpose

    return worker


def clear_session():
    """Empty the scene of the session: what the factory file gives the background worker."""
    if bpy.context.object is not None and bpy.context.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    scene = bpy.context.scene
    for child in list(scene.collection.children):
        scene.collection.children.unlink(child)
    scene.camera = None
    scene.world = None
    for group in (bpy.data.objects, bpy.data.collections, bpy.data.meshes, bpy.data.curves, bpy.data.cameras,
                  bpy.data.lights, bpy.data.materials, bpy.data.textures, bpy.data.node_groups, bpy.data.worlds):
        blocks = [block for block in group]
        if blocks:
            bpy.data.batch_remove(blocks)
    for image in [image for image in bpy.data.images if image.users == 0 and image.type == "IMAGE"]:
        bpy.data.images.remove(image)
    units = scene.unit_settings
    units.system = "METRIC"
    units.scale_length = 1.0
    units.length_unit = "MILLIMETERS"
    return scene


def _save_copy(nl_scene):
    def save_blend(path):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        backup = path + "1"
        had_backup = os.path.exists(backup)
        nl_scene.neutralise_machine_paths()
        bpy.ops.wm.save_as_mainfile(filepath=path, compress=True, check_existing=False, copy=True)
        if not had_backup and os.path.exists(backup):
            os.remove(backup)
        return os.path.exists(path)

    return save_blend


def run(identifiers, results=DEFAULT_RESULTS, output_root=PROJECT_ROOT, thumbnails=True, blend=True,
        thumb_size=320, samples=32):
    """Generate the named components in this session. Returns the result records."""
    worker = _fresh_generator()
    nl_scene = worker.nl_scene
    nl_scene.reset_scene = clear_session
    nl_scene.save_blend = _save_copy(nl_scene)
    components, connector_parts = worker.load_specs(strict=False)
    specs = {spec["id"]: spec for spec in components + connector_parts}
    options = types.SimpleNamespace(output_root=os.path.abspath(output_root), no_thumbnails=not thumbnails,
                                    no_blend=not blend, no_instancing=False, thumb_size=thumb_size, samples=samples)
    os.makedirs(os.path.dirname(os.path.abspath(results)), exist_ok=True)
    records = []
    with open(results, "a", encoding="utf-8", newline="\n") as handle:
        for identifier in identifiers:
            started = time.perf_counter()
            try:
                if identifier not in specs:
                    raise KeyError(f"unknown component id {identifier!r}")
                record = worker.generate(specs[identifier], options)
            except Exception as error:  # noqa: BLE001 - one failed component must not stop the batch
                trace = traceback.format_exc().strip().splitlines()
                record = {"id": identifier, "status": "failed", "reason": f"{type(error).__name__}: {error}",
                          "trace": trace[-8:]}
            working_set, peak = worker.process_memory_mb()
            record["memory"] = {"rssMb": round(working_set, 1), "peakMb": round(peak, 1)}
            record["pid"] = os.getpid()
            record["session"] = {"blender": bpy.app.version_string, "seconds": round(time.perf_counter() - started, 3)}
            handle.write(json.dumps(record, ensure_ascii=False) + "\n")
            handle.flush()
            records.append(record)
    return records
