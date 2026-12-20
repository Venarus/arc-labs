"""Blender worker process: generates a batch of components one after another.

Run through the orchestrator (scripts/generate_library.py) or directly:

    blender --background --factory-startup --python blender/scripts/worker.py -- \
        --ids resistor-axial,led-5mm --results build/results.jsonl

For every component the worker resets Blender to an empty factory scene (which releases all
datablocks of the previous component), builds the geometry, exports the GLB, saves the editable
.blend source, renders a CPU thumbnail and writes the metadata JSON. One JSON line per component
is appended to the results file and flushed, so an interrupted batch keeps what it finished.
"""
from __future__ import annotations

import argparse
import importlib
import json
import os
import sys
import time
import traceback

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
BLENDER_DIR = os.path.dirname(SCRIPT_DIR)
PROJECT_ROOT = os.path.dirname(BLENDER_DIR)
for search_path in (SCRIPT_DIR, BLENDER_DIR):
    if search_path not in sys.path:
        sys.path.insert(0, search_path)

import bpy  # noqa: E402

from nlgen import scene as nl_scene  # noqa: E402
from nlgen.catalog import load_specs  # noqa: E402
from nlgen.geometry import Asm  # noqa: E402
from nlgen.metadata import asset_paths, build_definition  # noqa: E402
from nlgen.sysmem import process_memory_mb  # noqa: E402

EXIT_RECYCLE = 75


def parse_arguments():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(description="NOTREDA component generation worker")
    parser.add_argument("--ids", required=True, help="comma separated component identifiers")
    parser.add_argument("--results", required=True, help="JSON-lines result file (appended)")
    parser.add_argument("--output-root", default=PROJECT_ROOT)
    parser.add_argument("--no-thumbnails", action="store_true")
    parser.add_argument("--no-blend", action="store_true")
    parser.add_argument("--no-instancing", action="store_true")
    parser.add_argument("--thumb-size", type=int, default=320)
    parser.add_argument("--samples", type=int, default=32)
    parser.add_argument("--mem-limit-mb", type=float, default=3072.0)
    parser.add_argument("--crash-after", type=int, default=0, help="test hook: abort after N components")
    return parser.parse_args(argv)


def resolve_builder(name):
    module_name, function_name = name.rsplit(".", 1)
    module = importlib.import_module(f"templates.{module_name}")
    return getattr(module, function_name)


def write_json(path, document, compact=False):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    temporary = path + ".tmp"
    with open(temporary, "w", encoding="utf-8", newline="\n") as handle:
        if compact:
            json.dump(document, handle, ensure_ascii=False, separators=(",", ":"))
        else:
            json.dump(document, handle, ensure_ascii=False, indent=1)
        handle.write("\n")
    os.replace(temporary, path)


def generate(spec, options):
    """Generate one component. Returns the result record."""
    component_id = spec["id"]
    paths = asset_paths(spec)
    root = options.output_root
    timings = {}
    started = time.perf_counter()

    nl_scene.reset_scene()
    assembly = Asm(component_id)
    template_name, parameters = spec["build"]
    resolve_builder(template_name)(assembly, **parameters)
    instancing = any(part.instances for part in assembly.parts.values())
    if instancing and options.no_instancing:
        nl_scene.flatten_instances(assembly)
        instancing = False
    _root_object, objects, stats = nl_scene.realize(assembly)
    stats["usesGpuInstancing"] = instancing
    timings["generation"] = time.perf_counter() - started

    mark = time.perf_counter()
    model_path = os.path.join(root, paths["model"])
    nl_scene.export_glb(model_path, objects, instancing)
    stats["glbBytes"] = os.path.getsize(model_path)
    timings["export"] = time.perf_counter() - mark

    mark = time.perf_counter()
    nl_scene.setup_studio(assembly.bounds(), size=options.thumb_size, samples=options.samples)
    if not options.no_blend:
        nl_scene.save_blend(os.path.join(root, paths["blendSource"]))
    timings["blend"] = time.perf_counter() - mark

    thumbnail_written = False
    mark = time.perf_counter()
    if not options.no_thumbnails:
        thumbnail_written = nl_scene.render_thumbnail(os.path.join(root, paths["thumbnail"]))
    timings["thumbnail"] = time.perf_counter() - mark

    definition = build_definition(spec, assembly, stats, timings, bpy.app.version_string, thumbnail_written)
    definition["modelStats"]["usesGpuInstancing"] = instancing
    point_count = sum(len(pin["connectionPoints"]) for pin in definition["pins"])
    write_json(os.path.join(root, paths["metadata"]), definition, compact=point_count > 150)
    timings["total"] = time.perf_counter() - started

    return {
        "id": component_id,
        "status": "exported",
        "group": spec.get("group", "component"),
        "timings": {key: round(value, 4) for key, value in timings.items()},
        "stats": {key: stats[key] for key in ("triangles", "vertices", "materials", "nodes", "glbBytes")},
        "thumbnail": thumbnail_written,
        "files": paths,
    }


def main():
    options = parse_arguments()
    components, connector_parts = load_specs(strict=False)
    specs = {spec["id"]: spec for spec in components + connector_parts}
    identifiers = [identifier for identifier in options.ids.split(",") if identifier]
    os.makedirs(os.path.dirname(os.path.abspath(options.results)), exist_ok=True)

    with open(options.results, "a", encoding="utf-8", newline="\n") as results:
        def emit(record):
            working_set, peak = process_memory_mb()
            record["memory"] = {"rssMb": round(working_set, 1), "peakMb": round(peak, 1)}
            record["pid"] = os.getpid()
            results.write(json.dumps(record, ensure_ascii=False) + "\n")
            results.flush()
            os.fsync(results.fileno())
            return working_set

        for position, identifier in enumerate(identifiers, start=1):
            try:
                if identifier not in specs:
                    raise KeyError(f"unknown component id {identifier!r}")
                record = generate(specs[identifier], options)
            except Exception as error:  # noqa: BLE001 - one failed component must not stop the batch
                trace = traceback.format_exc().strip().splitlines()
                record = {"id": identifier, "status": "failed",
                          "reason": f"{type(error).__name__}: {error}", "trace": trace[-6:]}
            working_set = emit(record)
            print(f"[nlgen] {position}/{len(identifiers)} {identifier}: {record['status']}", flush=True)
            if options.crash_after and position >= options.crash_after:
                os._exit(1)  # simulated power loss for the recovery test
            if working_set > options.mem_limit_mb and position < len(identifiers):
                emit({"event": "recycle", "reason": f"working set {working_set:.0f} MB above limit",
                      "remaining": identifiers[position:]})
                sys.exit(EXIT_RECYCLE)


if __name__ == "__main__":
    main()
