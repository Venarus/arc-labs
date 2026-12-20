"""Portability and reproducibility test of the whole deliverable.

    python scripts/test_portability.py              # asset pipeline only
    python scripts/test_portability.py --with-node  # additionally: npm ci + npm run check in the copy

1. Copies the deliverable (without node_modules, dist, dist-viewer, build and __pycache__) into a
   temporary folder outside the project; the folder name contains a space.
2. Validates every asset in the copy - nothing may depend on the original location.
3. Regenerates a few components in the copy with Blender and compares them with the delivered files:
   GLB and thumbnail must be byte-identical, the metadata identical apart from time stamps and timings.
4. Checks that neither the regenerated files nor any saved .blend source (all of them, including the
   fixture scene) contain the path of the temporary folder or of the original project.
5. With --with-node: installs the locked dependencies and runs the complete Node check in the copy.

The result is written to tests/reports/portability_check.json (project-relative information only) and
the temporary folder is removed. A step that cannot run is recorded with its reason, never faked.
"""
from __future__ import annotations

import argparse
import datetime
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SKIPPED_FOLDERS = {"node_modules", "dist", "dist-viewer", "build", "__pycache__"}
COMPONENTS = ["resistor-axial", "led-5mm", "board-arduino-uno-r3"]
VOLATILE_STATS = ("generationSeconds", "exportSeconds", "thumbnailSeconds")


def digest(path):
    with open(path, "rb") as handle:
        return hashlib.sha256(handle.read()).hexdigest()


def stable_metadata(path):
    """Metadata without the fields that legitimately change between two runs."""
    with open(path, "r", encoding="utf-8") as handle:
        document = json.load(handle)
    document.get("provenance", {}).pop("generatedAt", None)
    document.get("validation", {}).pop("validatedAt", None)
    for key in VOLATILE_STATS:
        document.get("modelStats", {}).pop(key, None)
    return document


def run(command, cwd):
    started = time.perf_counter()
    completed = subprocess.run(command, cwd=cwd, capture_output=True)
    return completed.returncode, round(time.perf_counter() - started, 2)


def blend_bytes(path):
    """Raw content of a (zstd-compressed) .blend file, or None when it cannot be decompressed here."""
    with open(path, "rb") as handle:
        data = handle.read()
    if data[:4] != b"\x28\xb5\x2f\xfd":
        return data
    try:
        import zstandard  # ships with Blender's Python
    except ImportError:
        return None
    return zstandard.ZstdDecompressor().stream_reader(data).read()


def location_markers(*folders):
    markers = set()
    for folder in folders:
        for variant in (folder, folder.replace("\\", "/"), folder.replace("\\", "\\\\")):
            markers.add(variant.encode("utf-8"))
            markers.add(variant.lower().encode("utf-8"))
    return markers


def main():
    parser = argparse.ArgumentParser(description="Portability and reproducibility test")
    parser.add_argument("--with-node", action="store_true", help="also run npm ci and npm run check in the copy")
    options = parser.parse_args()

    checks = {}
    not_executed = {}
    timings = {}
    leaking = []
    scratch = tempfile.mkdtemp(prefix="notreda portability ")
    copy_root = os.path.join(scratch, "NOTREDA_LABS_PC03")
    try:
        shutil.copytree(ROOT, copy_root, ignore=lambda _folder, names: [name for name in names if name in SKIPPED_FOLDERS])

        code, timings["validateSeconds"] = run(
            [sys.executable, os.path.join("scripts", "validate_assets.py"), "--no-update",
             "--report", os.path.join(copy_root, "portability_validation.json")], copy_root)
        checks["assetsValidateInCopy"] = code == 0

        code, timings["regenerateSeconds"] = run(
            [sys.executable, os.path.join("scripts", "generate_library.py"), "--only", ",".join(COMPONENTS), "--force"],
            copy_root)
        checks["regenerationSucceededInCopy"] = code == 0

        identical_models, identical_thumbnails, identical_metadata = [], [], []
        for identifier in COMPONENTS:
            relative = {"model": os.path.join("assets", "models", identifier + ".glb"),
                        "thumbnail": os.path.join("assets", "thumbnails", identifier + ".png"),
                        "metadata": os.path.join("assets", "metadata", identifier + ".json")}
            pairs = {key: (os.path.join(ROOT, value), os.path.join(copy_root, value)) for key, value in relative.items()}
            if not all(os.path.isfile(path) for pair in pairs.values() for path in pair):
                continue
            if digest(pairs["model"][0]) == digest(pairs["model"][1]):
                identical_models.append(identifier)
            if digest(pairs["thumbnail"][0]) == digest(pairs["thumbnail"][1]):
                identical_thumbnails.append(identifier)
            if stable_metadata(pairs["metadata"][0]) == stable_metadata(pairs["metadata"][1]):
                identical_metadata.append(identifier)
        checks["glbByteIdentical"] = identical_models == COMPONENTS
        checks["thumbnailByteIdentical"] = identical_thumbnails == COMPONENTS
        checks["metadataIdenticalExceptTimestamps"] = identical_metadata == COMPONENTS

        markers = location_markers(scratch, ROOT)
        inspected = ["GENERATION_PROGRESS.json", "COMPONENT_CATALOG.json",
                     os.path.join("benchmarks", "generation_log.jsonl"),
                     os.path.join("tests", "reports", "asset_validation.json")]
        for identifier in COMPONENTS:
            inspected += [os.path.join("assets", "models", identifier + ".glb"),
                          os.path.join("assets", "thumbnails", identifier + ".png"),
                          os.path.join("assets", "metadata", identifier + ".json")]
        for relative in inspected:
            path = os.path.join(copy_root, relative)
            if os.path.isfile(path):
                with open(path, "rb") as handle:
                    content = handle.read()
                if any(marker in content for marker in markers):
                    leaking.append(relative.replace("\\", "/"))
        checks["noLocationInRegeneratedFiles"] = not leaking

        blend_leaks, blend_checked = [], 0
        for directory, _folders, files in os.walk(os.path.join(copy_root, "blender", "source")):
            for name in sorted(files):
                if not name.endswith(".blend"):
                    continue
                raw = blend_bytes(os.path.join(directory, name))
                if raw is None:
                    continue
                blend_checked += 1
                if any(marker in raw for marker in markers) or b"Users" in raw:
                    blend_leaks.append(os.path.relpath(os.path.join(directory, name), copy_root).replace("\\", "/"))
        if blend_checked:
            checks["noLocationInBlendSources"] = not blend_leaks
            leaking.extend(blend_leaks)
        else:
            not_executed["noLocationInBlendSources"] = "zstandard module unavailable (run with Blender's Python)"

        if options.with_node:
            npm = shutil.which("npm")
            if npm is None:
                not_executed["nodeCheck"] = "npm not found on PATH"
            else:
                code, timings["npmCiSeconds"] = run([npm, "ci", "--prefer-offline", "--no-audit", "--no-fund"], copy_root)
                checks["npmCiInCopy"] = code == 0
                code, timings["npmCheckSeconds"] = run([npm, "run", "check"], copy_root)
                checks["npmCheckInCopy"] = code == 0
        else:
            not_executed["nodeCheck"] = "not requested (run with --with-node)"
    finally:
        shutil.rmtree(scratch, ignore_errors=True)

    report = {
        "test": "portability and reproducibility",
        "executedAt": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "copyLocation": "temporary folder outside the project, folder name contains a space; removed after the test",
        "regeneratedComponents": COMPONENTS,
        "checks": checks,
        "notExecuted": not_executed,
        "seconds": timings,
        "blendSourcesInspected": blend_checked if "blend_checked" in locals() else 0,
        "leakingFiles": leaking,
        "passed": bool(checks) and all(checks.values()),
    }
    report_path = os.path.join(ROOT, "tests", "reports", "portability_check.json")
    os.makedirs(os.path.dirname(report_path), exist_ok=True)
    with open(report_path, "w", encoding="utf-8", newline="\n") as handle:
        json.dump(report, handle, ensure_ascii=False, indent=1)
        handle.write("\n")
    print(json.dumps({"passed": report["passed"], "checks": checks, "notExecuted": not_executed}, indent=1))
    return 0 if report["passed"] else 1


if __name__ == "__main__":
    sys.exit(main())
