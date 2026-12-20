"""Sequential, resumable and memory-aware generation of the NOTREDA component library.

    python scripts/generate_library.py                      # generate what is missing or out of date
    python scripts/generate_library.py --only led-5mm,resistor-axial --force
    python scripts/generate_library.py --category sensor
    python scripts/generate_library.py --no-thumbnails      # geometry, GLB, .blend and metadata only

Works with any Python 3.10+ (Blender's bundled interpreter is fine). Blender itself is located through
--blender, the BLENDER_EXE environment variable, PATH or the default installation folders.

Design for an 8 GB machine without a dedicated GPU:
* exactly one Blender worker runs at a time, in background mode, rendering thumbnails on the CPU;
* components are generated in small batches whose size follows the free physical memory;
* the worker is recycled after every batch (and earlier when its working set passes the limit);
* GENERATION_PROGRESS.json is rewritten atomically after every finished component, so an interrupted
  run continues where it stopped and never regenerates assets that are still up to date.
"""
from __future__ import annotations

import argparse
import datetime
import glob
import hashlib
import json
import os
import shutil
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.dont_write_bytecode = True  # keep the transferable folder free of __pycache__ folders
for search_path in (HERE, os.path.join(ROOT, "blender", "scripts"), os.path.join(ROOT, "blender")):
    if search_path not in sys.path:
        sys.path.insert(0, search_path)

from nlgen.catalog import TARGET_COMPONENT_COUNT, load_specs  # noqa: E402
from nlgen.metadata import asset_paths  # noqa: E402
from nlgen.spec import GENERATOR_VERSION, SCHEMA_VERSION  # noqa: E402
from nlgen.sysmem import process_memory_mb, system_memory_mb  # noqa: E402

MANIFEST_NAME = "GENERATION_PROGRESS.json"
MEMORY_TARGET_MB = 3072.0
MAX_ATTEMPTS = 2
STATES = ("pending", "generated", "exported", "validated", "failed")


def now():
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def find_blender(explicit=None):
    candidates = [explicit, os.environ.get("BLENDER_EXE"), shutil.which("blender")]
    candidates += sorted(glob.glob(r"C:\Program Files\Blender Foundation\Blender *\blender.exe"), reverse=True)
    candidates += ["/usr/bin/blender", "/usr/local/bin/blender", "/Applications/Blender.app/Contents/MacOS/Blender"]
    for candidate in candidates:
        if candidate and os.path.isfile(candidate):
            return candidate
    return None


def blender_version(executable):
    try:
        output = subprocess.run([executable, "--version"], capture_output=True, text=True, timeout=60).stdout
        return output.strip().splitlines()[0]
    except Exception as error:  # noqa: BLE001
        return f"unknown ({error})"


def source_fingerprint():
    """Hash of the sources that shape a generated asset; any change invalidates the assets.

    Covered: the generator package (blender/scripts/nlgen without the catalog data, which is hashed per
    component through its spec), the package templates and the worker. Helper scripts that only read
    finished assets (fixture render, contact sheet, import round trip) are deliberately left out.
    """
    digest = hashlib.sha1()
    sources = [os.path.join(ROOT, "blender", "scripts", "worker.py")]
    for folder in ("blender/scripts/nlgen", "blender/templates"):
        for directory, _folders, files in sorted(os.walk(os.path.join(ROOT, folder))):
            if "catalog" in os.path.relpath(directory, ROOT).replace("\\", "/").split("/"):
                continue
            sources.extend(os.path.join(directory, name) for name in sorted(files) if name.endswith(".py"))
    for path in sources:
        with open(path, "rb") as handle:
            digest.update(handle.read())
    return digest.hexdigest()[:16]


def spec_hash(spec, fingerprint):
    payload = json.dumps(spec, sort_keys=True, ensure_ascii=False, default=str)
    return hashlib.sha1((payload + fingerprint + GENERATOR_VERSION).encode("utf-8")).hexdigest()[:16]


def write_json(path, document):
    temporary = path + ".tmp"
    with open(temporary, "w", encoding="utf-8", newline="\n") as handle:
        json.dump(document, handle, ensure_ascii=False, indent=1)
        handle.write("\n")
    os.replace(temporary, path)


def load_manifest(path):
    if os.path.isfile(path):
        with open(path, "r", encoding="utf-8") as handle:
            return json.load(handle)
    return {"schemaVersion": SCHEMA_VERSION, "generator": f"nlgen {GENERATOR_VERSION}",
            "targetComponentCount": TARGET_COMPONENT_COUNT,
            "components": {}, "connectorParts": {}, "runs": []}


def summarise(manifest):
    """Refresh ``manifest["summary"]``.

    Every component has exactly one status - the furthest stage it has reached (pending -> exported ->
    validated, or failed) - so the plain counts add up to the number of components. ``cumulative``
    answers the other question: how many components have passed each stage.
    """
    counts = {state: 0 for state in STATES}
    for record in manifest["components"].values():
        counts[record["status"]] += 1
    exported_total = counts["exported"] + counts["validated"]
    manifest["summary"] = {
        "pending": counts["pending"], "generated": counts["generated"], "exported": counts["exported"],
        "validated": counts["validated"], "failed": counts["failed"],
        "cumulative": {"generated": counts["generated"] + exported_total, "exported": exported_total,
                       "validated": counts["validated"]},
        "failures": {identifier: record.get("failure") for identifier, record in manifest["components"].items()
                     if record["status"] == "failed"},
    }
    manifest["updatedAt"] = now()


def choose_batch_size(available_mb, requested):
    if requested > 0:
        return requested
    if available_mb >= 4000:
        return 20
    if available_mb >= 2000:
        return 12
    if available_mb >= 1000:
        return 8
    return 5


def choose_memory_limit(available_mb, requested):
    if requested > 0:
        return requested
    return max(600.0, min(MEMORY_TARGET_MB, available_mb * 0.6))


def run_batch(blender, identifiers, options, results_path, memory_limit, on_record, crash_after=0):
    """Run one worker process and stream its results. Returns (exit_code, peak_working_set_mb)."""
    command = [blender, "--background", "--factory-startup",
               "--python-expr", "import sys; sys.dont_write_bytecode = True",  # no __pycache__ in the project
               "--python", os.path.join(ROOT, "blender", "scripts", "worker.py"), "--",
               "--ids", ",".join(identifiers), "--results", results_path,
               "--output-root", options.output_root, "--thumb-size", str(options.thumb_size),
               "--samples", str(options.samples), "--mem-limit-mb", f"{memory_limit:.0f}"]
    if options.no_thumbnails:
        command.append("--no-thumbnails")
    if options.no_instancing:
        command.append("--no-instancing")
    if crash_after:
        command += ["--crash-after", str(crash_after)]
    log_path = results_path + ".log"
    peak = 0.0
    position = 0
    with open(log_path, "w", encoding="utf-8", errors="replace") as log:
        process = subprocess.Popen(command, stdout=log, stderr=subprocess.STDOUT)
        handle = getattr(process, "_handle", None)

        def drain():
            nonlocal position
            if not os.path.isfile(results_path):
                return
            with open(results_path, "r", encoding="utf-8") as stream:
                stream.seek(position)
                while True:
                    line = stream.readline()
                    if not line or not line.endswith("\n"):
                        break
                    position = stream.tell()
                    record = json.loads(line)
                    if "id" in record:
                        on_record(record)

        while process.poll() is None:
            if handle is not None:
                peak = max(peak, process_memory_mb(int(handle))[1])
            drain()
            time.sleep(0.4)
        drain()
    return process.returncode, peak


def main():
    parser = argparse.ArgumentParser(description="Generate the NOTREDA component library")
    parser.add_argument("--blender", default=None)
    parser.add_argument("--only", default="", help="comma separated component ids")
    parser.add_argument("--category", default="", help="generate one category only")
    parser.add_argument("--force", action="store_true", help="regenerate even when up to date")
    parser.add_argument("--batch-size", type=int, default=0, help="0 = adapt to free memory")
    parser.add_argument("--mem-limit-mb", type=float, default=0.0, help="0 = adapt to free memory (max 3072)")
    parser.add_argument("--no-thumbnails", action="store_true")
    parser.add_argument("--no-instancing", action="store_true")
    parser.add_argument("--thumb-size", type=int, default=320)
    parser.add_argument("--samples", type=int, default=32)
    parser.add_argument("--output-root", default=ROOT)
    parser.add_argument("--skip-validation", action="store_true")
    parser.add_argument("--crash-after", type=int, default=0, help="test hook: first worker aborts after N components")
    parser.add_argument("--max-components", type=int, default=0, help="stop after N components (0 = all)")
    parser.add_argument("--from-results", default="",
                        help="take the worker records from this JSON-lines file instead of starting Blender "
                             "(components generated in a running session with blender/scripts/session_worker.py)")
    options = parser.parse_args()
    options.output_root = os.path.abspath(options.output_root)

    blender = None if options.from_results else find_blender(options.blender)
    if blender is None and not options.from_results:
        print("Blender executable not found. Set BLENDER_EXE or pass --blender. No assets were generated.")
        return 2

    components, connector_parts = load_specs(strict=False)
    specs = {spec["id"]: spec for spec in components + connector_parts}
    selected = list(specs)
    if options.only:
        wanted = [identifier for identifier in options.only.split(",") if identifier]
        unknown = [identifier for identifier in wanted if identifier not in specs]
        if unknown:
            print(f"unknown component ids: {unknown}")
            return 2
        selected = wanted
    elif options.category:
        selected = [spec["id"] for spec in components if spec["category"] == options.category]

    manifest_path = os.path.join(options.output_root, MANIFEST_NAME)
    manifest = load_manifest(manifest_path)
    manifest["targetComponentCount"] = TARGET_COMPONENT_COUNT
    fingerprint = source_fingerprint()

    def bucket(identifier):
        return manifest["connectorParts" if specs[identifier].get("group") == "connector" else "components"]

    # Make sure every known component has a manifest entry, then decide what needs work.
    for identifier, spec in specs.items():
        bucket(identifier).setdefault(identifier, {"status": "pending", "attempts": 0, "typeNumber": spec["typeNumber"]})
    work = []
    for identifier in selected:
        spec = specs[identifier]
        record = bucket(identifier)[identifier]
        digest = spec_hash(spec, fingerprint)
        paths = asset_paths(spec)
        files_present = all(os.path.isfile(os.path.join(options.output_root, paths[key]))
                            for key in ("model", "metadata", "blendSource"))
        up_to_date = (record.get("status") in ("exported", "validated") and record.get("specHash") == digest
                      and files_present)
        if options.force or not up_to_date:
            record.update({"status": "pending", "attempts": 0, "specHash": digest, "failure": None})
            work.append(identifier)
    if options.max_components:
        work = work[:options.max_components]
    summarise(manifest)
    write_json(manifest_path, manifest)

    total_mb, available_mb = system_memory_mb()
    run = {"startedAt": now(), "blender": blender_version(blender) if blender else "running session (see the worker records)",
           "requested": len(work),
           "systemMemoryMb": round(total_mb), "availableMemoryMbAtStart": round(available_mb),
           "cpuCount": os.cpu_count(), "batches": [], "thumbnails": not options.no_thumbnails}
    print(f"[generate] {len(work)} component(s) to generate, {len(selected) - len(work)} up to date; "
          f"free memory {available_mb:.0f} MB of {total_mb:.0f} MB")

    build_dir = os.path.join(options.output_root, "build")
    os.makedirs(build_dir, exist_ok=True)
    log_path = os.path.join(options.output_root, "benchmarks", "generation_log.jsonl")
    os.makedirs(os.path.dirname(log_path), exist_ok=True)
    started = time.perf_counter()
    crash_after = options.crash_after
    batch_number = 0

    def on_record(record):
        identifier = record["id"]
        entry = bucket(identifier)[identifier]
        entry["attempts"] = entry.get("attempts", 0) + 1
        entry["updatedAt"] = now()
        if record["status"] == "exported":
            entry.update({"status": "exported", "failure": None, "timings": record["timings"],
                          "stats": record["stats"], "memory": record["memory"], "files": record["files"],
                          "thumbnail": record["thumbnail"]})
        else:
            entry.update({"status": "failed", "failure": record.get("reason"), "trace": record.get("trace")})
        summarise(manifest)
        write_json(manifest_path, manifest)
        with open(log_path, "a", encoding="utf-8", newline="\n") as log:
            log.write(json.dumps({"at": now(), **record}, ensure_ascii=False) + "\n")
        print(f"[generate] {identifier}: {record['status']}"
              + (f" ({record.get('reason')})" if record["status"] == "failed" else ""), flush=True)

    if options.from_results:
        # Components that were generated in a running Blender session: their records are taken over as
        # they are; a component without a record stays pending.
        with open(options.from_results, "r", encoding="utf-8") as handle:
            session_records = [json.loads(line) for line in handle if line.strip()]
        latest = {record["id"]: record for record in session_records if "id" in record}
        for identifier in work:
            if identifier in latest:
                record = dict(latest[identifier])
                record.setdefault("memory", {"rssMb": 0.0, "peakMb": 0.0})
                on_record(record)
        run["batches"].append({"size": len(work), "exitCode": 0, "source": "session",
                               "peakWorkingSetMb": max([record.get("memory", {}).get("peakMb", 0.0)
                                                        for record in latest.values()], default=0.0)})

    while not options.from_results:
        pending = [identifier for identifier in work
                   if bucket(identifier)[identifier]["status"] == "pending"
                   and bucket(identifier)[identifier].get("attempts", 0) < MAX_ATTEMPTS]
        if not pending:
            break
        _total, available_mb = system_memory_mb()
        size = choose_batch_size(available_mb, options.batch_size)
        limit = choose_memory_limit(available_mb, options.mem_limit_mb)
        batch = pending[:size]
        batch_number += 1
        results_path = os.path.join(build_dir, f"results_{int(time.time())}_{batch_number}.jsonl")
        batch_started = time.perf_counter()
        exit_code, peak = run_batch(blender, batch, options, results_path, limit, on_record, crash_after)
        crash_after = 0
        for identifier in batch:  # components the worker never reported on (crash, kill, power loss)
            entry = bucket(identifier)[identifier]
            if entry["status"] == "pending":
                entry["attempts"] = entry.get("attempts", 0) + 1
                if entry["attempts"] >= MAX_ATTEMPTS:
                    entry.update({"status": "failed",
                                  "failure": f"worker ended (exit code {exit_code}) before reporting this component"})
        run["batches"].append({"size": len(batch), "exitCode": exit_code, "peakWorkingSetMb": round(peak, 1),
                               "seconds": round(time.perf_counter() - batch_started, 2),
                               "availableMemoryMbBefore": round(available_mb), "memoryLimitMb": round(limit)})
        summarise(manifest)
        write_json(manifest_path, manifest)
        if options.crash_after:
            print("[generate] simulated interruption requested: stopping after the first batch")
            break

    run["generationSeconds"] = round(time.perf_counter() - started, 2)
    run["peakWorkerWorkingSetMb"] = max([batch["peakWorkingSetMb"] for batch in run["batches"]], default=0.0)

    interrupted = bool(options.crash_after)
    validation_skipped = False
    if not options.skip_validation and not interrupted:
        import validate_assets

        if validate_assets.np is None:
            # The anchor check needs numpy; without it every component would be written back as failed.
            validation_skipped = True
            print("[generate] numpy is not available in this Python: validation and the catalog were skipped and "
                  "no metadata was changed. Run this command again with a Python that has numpy.")
    if not options.skip_validation and not interrupted and not validation_skipped:
        import build_catalog

        validation_started = time.perf_counter()
        report = validate_assets.validate_library(options.output_root, update=True)
        for identifier, result in report["results"].items():
            if identifier not in specs:
                continue
            entry = bucket(identifier)[identifier]
            if entry["status"] in ("exported", "validated", "failed") and entry.get("files"):
                entry["status"] = "validated" if result["status"] == "validated" else "failed"
                entry["failure"] = None if result["status"] == "validated" else \
                    "validation failed: " + ", ".join(result["failedChecks"])
        report_path = os.path.join(options.output_root, "tests", "reports", "asset_validation.json")
        os.makedirs(os.path.dirname(report_path), exist_ok=True)
        write_json(report_path, report)
        build_catalog.build(options.output_root)
        run["validationSeconds"] = round(time.perf_counter() - validation_started, 2)
        run["validated"] = report["summary"]["validated"]
        print(f"[generate] validation: {report['summary']['validated']}/{report['summary']['components']} "
              f"components, {report['summary']['connectorPartsValidated']}/{report['summary']['connectorParts']} "
              f"connector parts")
        for identifier, result in report["results"].items():
            if result["status"] != "validated":
                details = "; ".join(f"{name}: {result['checks'][name].get('detail')}" for name in result["failedChecks"])
                print(f"[generate]   FAILED {identifier}: {details}")

    run["finishedAt"] = now()
    run["interrupted"] = interrupted
    manifest["runs"] = (manifest.get("runs") or [])[-19:] + [run]
    summarise(manifest)
    write_json(manifest_path, manifest)
    shutil.rmtree(build_dir, ignore_errors=True)
    summary = manifest["summary"]
    print(f"[generate] done in {run['generationSeconds']} s - pending {summary['pending']}, "
          f"exported {summary['exported']}, validated {summary['validated']}, failed {summary['failed']}; "
          f"peak worker memory {run['peakWorkerWorkingSetMb']} MB")
    if validation_skipped:
        return 3
    return 0 if summary["failed"] == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
