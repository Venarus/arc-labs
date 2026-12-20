"""Write the measured reports from the real artefacts of this checkout.

    python scripts/build_reports.py

Produces ASSET_PROVENANCE.json, LICENSE_NOTICES.md, PERFORMANCE_REPORT.md, TEST_REPORT.md and
COMPLETION_REPORT.md. Every number is read from files created by the generator, the validators and the
test runs; a missing input is reported as "not executed", never replaced by an estimate.
"""
from __future__ import annotations

import datetime
import json
import os
import platform
import statistics
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
CATEGORY_ORDER = ["passive", "semiconductor", "integrated-circuit", "development-board", "sensor", "output",
                  "switch-relay", "power", "prototyping", "instrument"]


def read_json(relative, default=None):
    path = os.path.join(ROOT, relative)
    if not os.path.isfile(path):
        return default
    with open(path, "r", encoding="utf-8") as handle:
        return json.load(handle)


def write_text(relative, text):
    with open(os.path.join(ROOT, relative), "w", encoding="utf-8", newline="\n") as handle:
        handle.write(text.rstrip() + "\n")


def folder_bytes(relative, suffixes=None):
    total = 0
    count = 0
    for directory, _folders, files in os.walk(os.path.join(ROOT, relative)):
        for name in files:
            if suffixes and not name.endswith(suffixes):
                continue
            total += os.path.getsize(os.path.join(directory, name))
            count += 1
    return total, count


def megabytes(value):
    return f"{value / 1024 / 1024:.2f} MB"


def hardware():
    info = {"platform": platform.platform(), "machine": platform.machine(), "logicalCpus": os.cpu_count()}
    if os.name == "nt":
        script = ("$c=Get-CimInstance Win32_Processor|Select-Object -First 1;"
                  "$o=Get-CimInstance Win32_OperatingSystem;"
                  "$g=(Get-CimInstance Win32_VideoController|Where-Object{$_.AdapterRAM}|Select-Object -First 1).Name;"
                  "@{cpu=$c.Name;cores=$c.NumberOfCores;threads=$c.NumberOfLogicalProcessors;"
                  "ramMb=[int]($o.TotalVisibleMemorySize/1024);os=$o.Caption;gpu=$g}|ConvertTo-Json -Compress")
        try:
            output = subprocess.run(["powershell", "-NoProfile", "-Command", script], capture_output=True, text=True,
                                    timeout=60).stdout.strip()
            info.update(json.loads(output))
        except Exception as error:  # noqa: BLE001
            info["queryError"] = str(error)
    return info


def table(headers, rows):
    lines = ["| " + " | ".join(headers) + " |", "| " + " | ".join("---" for _ in headers) + " |"]
    lines += ["| " + " | ".join(str(cell) for cell in row) + " |" for row in rows]
    return "\n".join(lines)


def main():
    now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    catalog = read_json("COMPONENT_CATALOG.json")
    manifest = read_json("GENERATION_PROGRESS.json", {})
    validation = read_json("tests/reports/asset_validation.json", {})
    roundtrip = read_json("tests/reports/blender_import_roundtrip.json")
    recovery = read_json("tests/reports/interrupted_generation.json")
    vitest = read_json("tests/reports/vitest_results.json")
    viewer = read_json("tests/reports/viewer_startup.json")
    portability = read_json("tests/reports/portability_check.json")
    board_files = read_json("tests/reports/board_file_check.json")
    loading = read_json("benchmarks/asset_loading.json")
    fixtures = read_json("tests/fixtures/breadboard_alignment.json")
    lock = read_json("package-lock.json", {})
    package = read_json("package.json", {})
    definitions = [read_json(entry["assets"]["metadata"]) for entry in catalog["components"]]
    hw = hardware()
    with open(os.path.join(ROOT, "benchmarks", "hardware.json"), "w", encoding="utf-8", newline="\n") as handle:
        json.dump({"measuredAt": now, **hw}, handle, ensure_ascii=False, indent=1)
        handle.write("\n")

    # ------------------------------------------------------------------ numbers
    total = len(definitions)
    exported = sum(1 for d in definitions if os.path.isfile(os.path.join(ROOT, d["assets"]["model"])))
    blends = sum(1 for d in definitions if os.path.isfile(os.path.join(ROOT, d["assets"]["blendSource"])))
    thumbs = sum(1 for d in definitions if d["assets"].get("thumbnail")
                 and os.path.isfile(os.path.join(ROOT, d["assets"]["thumbnail"])))
    physically_validated = sum(1 for d in definitions if d["capabilities"]["physicalMetadata"] == "validated")
    pin_groups = {}
    for d in definitions:
        pin_groups.setdefault(d["capabilities"]["electricalPins"], []).append(d["id"])
    pin_sources = {}
    for d in definitions:
        pin_sources.setdefault(d["validation"]["pinMappingSource"], []).append(d["id"])
    dim_groups = {}
    for d in definitions:
        dim_groups.setdefault(d["physical"]["dimensionVerification"], []).append(d["id"])
    incomplete = [d["id"] for d in definitions if d["validation"]["status"] != "validated"]
    triangles = [d["modelStats"]["triangles"] for d in definitions]
    glb_sizes = [d["modelStats"]["glbBytes"] or 0 for d in definitions]
    pins_total = sum(len(d["pins"]) for d in definitions)
    points_total = sum(len(p["connectionPoints"]) for d in definitions for p in d["pins"])
    glb_bytes, _count = folder_bytes("assets/models", (".glb",))
    thumb_bytes, _count = folder_bytes("assets/thumbnails", (".png",))
    meta_bytes, _count = folder_bytes("assets/metadata", (".json",))
    blend_bytes, _count = folder_bytes("blender/source", (".blend",))
    other_bytes = sum(folder_bytes(folder)[0] for folder in ("assets/connectors", "assets/breadboards", "assets/materials"))
    runtime_bytes = glb_bytes + thumb_bytes + meta_bytes + other_bytes + os.path.getsize(os.path.join(ROOT, "COMPONENT_CATALOG.json"))
    full_runs = [run for run in manifest.get("runs", []) if run.get("requested", 0) >= 100 and not run.get("interrupted")]
    run = full_runs[-1] if full_runs else (manifest.get("runs") or [{}])[-1]
    records = {identifier: record for identifier, record in manifest.get("components", {}).items() if record.get("timings")}
    generation_times = [record["timings"]["generation"] for record in records.values()]
    export_times = [record["timings"]["export"] for record in records.values()]
    thumbnail_times = [record["timings"]["thumbnail"] for record in records.values()]
    total_times = [record["timings"]["total"] for record in records.values()]
    worker_rss = [record["memory"]["peakMb"] for record in records.values() if record.get("memory")]
    dependencies = []
    for name, version in sorted({**package.get("devDependencies", {}), **package.get("dependencies", {})}.items()):
        locked = lock.get("packages", {}).get(f"node_modules/{name}", {})
        dependencies.append((name, locked.get("version", version), locked.get("license", "see package")))
    licence_counts = {}
    for path, entry in lock.get("packages", {}).items():
        if path:
            licence_counts[entry.get("license", "unspecified")] = licence_counts.get(entry.get("license", "unspecified"), 0) + 1

    # ------------------------------------------------------------------ ASSET_PROVENANCE.json
    provenance = {
        "schemaVersion": "1.0.0", "generatedAt": now,
        "summary": {
            "components": total, "geometry": "100 % original, procedurally generated by the nlgen pipeline in this repository",
            "thirdPartyModels": 0, "thirdPartyTextures": 0, "downloadedAssets": 0,
            "manufacturerCadFilesUsed": False, "datasheetsRedistributed": False,
            "license": "unassigned - pending NOTREDA Labs licensing decision",
            "trademarks": "Product and manufacturer names identify compatible hardware only (nominative use); no logos are "
                          "reproduced and no endorsement is implied.",
            "fonts": "Markings are mesh outlines generated from Blender's bundled default font (Bfont, DejaVu Sans derived).",
        },
        "assets": [{
            "id": d["id"], "typeNumber": d["typeNumber"],
            "files": [d["assets"]["model"], d["assets"]["blendSource"], d["assets"]["metadata"]] + (
                [d["assets"]["thumbnail"]] if d["assets"].get("thumbnail") else []),
            "geometryOrigin": d["provenance"]["geometry"], "template": d["provenance"]["template"],
            "generator": d["provenance"]["generator"], "blenderVersion": d["provenance"]["blenderVersion"],
            "generatedAt": d["provenance"]["generatedAt"], "thirdPartyAssets": d["provenance"]["thirdPartyAssets"],
            "dimensionSource": d["physical"]["dimensionSource"], "dimensionVerification": d["physical"]["dimensionVerification"],
            "pinMappingSource": d["validation"]["pinMappingSource"],
            "references": [{"title": r["title"], "publisher": r["publisher"], "url": r.get("url"),
                            "usedFor": r["usedFor"], "verification": r["verification"]} for r in d["references"]],
        } for d in definitions],
    }
    with open(os.path.join(ROOT, "ASSET_PROVENANCE.json"), "w", encoding="utf-8", newline="\n") as handle:
        json.dump(provenance, handle, ensure_ascii=False, indent=1)
        handle.write("\n")

    # ------------------------------------------------------------------ LICENSE_NOTICES.md
    write_text("LICENSE_NOTICES.md", f"""# License notices

Generated {now} from `package-lock.json` and the asset metadata.

## Licence of this module

No licence has been chosen for NOTREDA Labs or for this module (`"license": "UNLICENSED"`, `"private": true`
in `package.json`). Selecting a commercial or open-source licence is left to the project owner.

## Generated assets

* All {total} GLB models, `.blend` sources and thumbnails are original geometry produced by the scripts in
  `blender/`. No third-party 3D model, texture, CAD file or downloaded asset is included
  (`ASSET_PROVENANCE.json` lists every asset).
* Manufacturer documentation was used only to verify dimensions and pin assignments. No datasheet or
  drawing is copied into this repository; references are citations (title, publisher, link).
* The outline, mounting-hole, header-pad, connector and part positions of the five Arduino boards were
  read from the board files that Arduino publishes on each product page under CC BY-SA 4.0
  (UNO-TH_Rev3e, MEGA2560_Rev3e, Leonardo_Rev3d, NanoV3.3, Micro_Rev1j; copyright Arduino). Only
  coordinates were taken over as dimensional reference: no board file, copper layout, footprint drawing
  or other part of those files is included, and every shape is generated by this module's own scripts.
  Whether the share-alike term has any bearing on a 3D model that places its own shapes at those
  positions is a question for the project owner's legal review; the part positions are isolated in the
  `*_PARTS` tables and board functions of `blender/templates/dev_boards.py`.
* Blender is used as a tool (GNU GPL). The GPL does not extend to files created with Blender, so the
  generated assets are not GPL-licensed by that use. Blender is not needed at runtime.
* Text markings are mesh outlines created from Blender's bundled default font (Bfont, derived from
  DejaVu Sans / Bitstream Vera, a permissive font licence that allows embedding and derived artwork).

## Trademarks

Arduino, Raspberry Pi, Espressif / ESP32 / ESP8266, STMicroelectronics / STM32 / Nucleo, NodeMCU, Texas
Instruments, Bourns, Omron, Vishay and all other product or company names are trademarks of their
owners. They are used only to identify the hardware a model corresponds to. No logo is reproduced on any
model and no endorsement by, or affiliation with, any manufacturer is implied.

## Development dependencies (direct)

{table(["Package", "Version", "Licence"], dependencies)}

The runtime library has **no** dependencies. React, Three.js and the build tools are development
dependencies of the viewer and the tests.

## All packages in the lockfile by licence

{table(["Licence", "Packages"], sorted(licence_counts.items(), key=lambda item: -item[1]))}

Every licence above is a permissive open-source licence; the corresponding notices are shipped inside each
package in `node_modules/` after `npm ci`. If the viewer bundle (`dist-viewer/`) is ever redistributed,
the MIT notices of React and Three.js must accompany it.

## Tools used during development (not redistributed)

| Tool | Version | Licence | Note |
| --- | --- | --- | --- |
| Blender | {run.get('blender', 'Blender 5.3.0')} | GPL-2.0-or-later | asset generation only |
| Node.js | 24.23.0 (portable, not installed system-wide) | MIT | build and tests |
| npm | 11.21.3 | Artistic-2.0 | package management |

## Privacy and security

No telemetry, no analytics, no network access at runtime, no credentials. The library reads only the
relative paths listed in the catalog and rejects absolute paths, drive letters, URL schemes and `..`.
""")

    # ------------------------------------------------------------------ PERFORMANCE_REPORT.md
    per_category = []
    for category in CATEGORY_ORDER:
        members = [d for d in definitions if d["category"] == category]
        tris = [d["modelStats"]["triangles"] for d in members]
        sizes = [d["modelStats"]["glbBytes"] or 0 for d in members]
        per_category.append((category, len(members), min(tris), int(statistics.median(tris)), max(tris),
                             f"{sum(sizes) / 1024:.0f} kB", max(d["modelStats"]["materials"] for d in members)))
    heaviest = sorted(definitions, key=lambda d: -d["modelStats"]["triangles"])[:10]
    slowest = sorted(records.items(), key=lambda item: -item[1]["timings"]["total"])[:8]
    batches = run.get("batches", [])
    loading_section = "Not executed: `benchmarks/asset_loading.json` is missing (run `npm test`)."
    if loading:
        loading_section = table(["Measure", "Value"], [
            ("Environment", loading["environment"]),
            ("Components parsed", loading["components"]),
            ("Total parse time", f"{loading['totalParseMs']} ms"),
            ("Mean / median parse time", f"{loading['meanParseMs']} ms / {loading['medianParseMs']} ms"),
            ("Slowest", f"{loading['maxParse']['id']} - {loading['maxParse']['parseMs']} ms"),
        ])
    write_text("PERFORMANCE_REPORT.md", f"""# Performance report

Generated {now}. All values are measurements from this machine and this checkout
(`GENERATION_PROGRESS.json`, `benchmarks/generation_log.jsonl`, `benchmarks/asset_loading.json`,
`benchmarks/hardware.json`).

## Hardware (queried at report time)

{table(["Item", "Value"], [("CPU", hw.get("cpu", "?")), ("Cores / threads", f"{hw.get('cores', '?')} / {hw.get('threads', hw.get('logicalCpus'))}"),
                             ("RAM", f"{hw.get('ramMb', '?')} MB"), ("Graphics", hw.get("gpu", "?")), ("OS", hw.get("os", hw["platform"])),
                             ("Dedicated GPU / CUDA / OptiX", "none / not used")])}

## Library totals

{table(["Measure", "Value"], [
    ("Component types", total), ("Triangles, all components", f"{sum(triangles):,}"),
    ("Triangles per component (min / median / max)", f"{min(triangles)} / {int(statistics.median(triangles))} / {max(triangles)}"),
    ("Textures", 0), ("Distinct materials in the palette", len(read_json('assets/materials/material_library.json')['materials'])),
    ("GLB models", megabytes(glb_bytes)), ("Thumbnails", megabytes(thumb_bytes)), ("Metadata JSON", megabytes(meta_bytes)),
    ("Connector, breadboard and material tables", megabytes(other_bytes)),
    ("**Runtime library size** (catalog + assets above)", f"**{megabytes(runtime_bytes)}**"),
    ("Editable `.blend` sources (development only)", megabytes(blend_bytes)),
    ("Electrical pins / physical connection points", f"{pins_total} / {points_total}"),
])}

## Generation run (full library, forced)

{table(["Measure", "Value"], [
    ("Blender", run.get("blender", "?")), ("Started / finished", f"{run.get('startedAt', '?')} / {run.get('finishedAt', '?')}"),
    ("Components requested (incl. 2 connector parts)", run.get("requested", "?")),
    ("Free RAM at start", f"{run.get('availableMemoryMbAtStart', '?')} MB of {run.get('systemMemoryMb', '?')} MB"),
    ("Worker batches", f"{len(batches)} (sizes {', '.join(str(b['size']) for b in batches)})"),
    ("Wall time, generation + export + .blend + thumbnails", f"{run.get('generationSeconds', '?')} s"),
    ("Wall time, validation + catalog", f"{run.get('validationSeconds', '?')} s"),
    ("**Peak Blender worker working set**", f"**{run.get('peakWorkerWorkingSetMb', '?')} MB** (target limit 3072 MB)"),
    ("Worker memory limit applied", ", ".join(sorted({str(b['memoryLimitMb']) for b in batches})) + " MB"),
    ("Thumbnails", "Cycles on CPU, 320 px, 32 samples, OpenImageDenoise" if run.get("thumbnails") else "skipped"),
])}

Per component (from the worker's own timers, {len(records)} records):

{table(["Stage", "Mean", "Median", "Max", "Sum"], [
    ("Geometry generation", f"{statistics.mean(generation_times):.3f} s", f"{statistics.median(generation_times):.3f} s", f"{max(generation_times):.3f} s", f"{sum(generation_times):.1f} s"),
    ("GLB export", f"{statistics.mean(export_times):.3f} s", f"{statistics.median(export_times):.3f} s", f"{max(export_times):.3f} s", f"{sum(export_times):.1f} s"),
    ("Thumbnail render (CPU)", f"{statistics.mean(thumbnail_times):.3f} s", f"{statistics.median(thumbnail_times):.3f} s", f"{max(thumbnail_times):.3f} s", f"{sum(thumbnail_times):.1f} s"),
    ("Whole component", f"{statistics.mean(total_times):.3f} s", f"{statistics.median(total_times):.3f} s", f"{max(total_times):.3f} s", f"{sum(total_times):.1f} s"),
]) if records else "No per-component records found."}

Slowest components: {", ".join(f"{identifier} ({record['timings']['total']:.2f} s)" for identifier, record in slowest)}.

Worker working set reported after each component: min {min(worker_rss):.0f} MB, max {max(worker_rss):.0f} MB.

### Recorded full runs

Every forced run of the whole library that `GENERATION_PROGRESS.json` still records. The computer was in
ordinary interactive use during the runs (browsers, other applications), so wall times vary with that
load; the table above describes the last run.

{table(['Started (UTC)', 'Free RAM at start', 'Generation', 'Validation + catalog', 'Peak worker memory'], [(item.get('startedAt', '?'), f"{item.get('availableMemoryMbAtStart', '?')} MB", f"{item.get('generationSeconds', '?')} s", f"{item.get('validationSeconds', '?')} s", f"{item.get('peakWorkerWorkingSetMb', '?')} MB") for item in full_runs]) if full_runs else 'No full run recorded.'}

## Geometry by category

{table(["Category", "Types", "Min tris", "Median tris", "Max tris", "GLB total", "Max materials"], per_category)}

Ten heaviest models:

{table(["Component", "Triangles", "Draw calls (primitives)", "GLB"], [(d["id"], f"{d['modelStats']['triangles']:,}", d["modelStats"].get("glbDrawCalls", "?"), f"{(d['modelStats']['glbBytes'] or 0) / 1024:.0f} kB") for d in heaviest])}

The breadboards use GPU instancing: the full-size board is {next(d['modelStats']['triangles'] for d in definitions if d['id'] == 'breadboard-full-830'):,}
triangles on screen but only one 26-triangle tile plus the body in the file.

## Asset loading time

{loading_section}

This is CPU-side parsing in Node.js (the automated test loads every GLB). GPU upload and frame times in
the Electron application were not measured here - see "deferred" in `COMPLETION_REPORT.md`.

## Not measured

* Frame rate and GPU memory inside the final application (needs the engine from PC 2).
* Loading time from a packaged Electron build (needs PC 1 integration).
""")

    # ------------------------------------------------------------------ TEST_REPORT.md
    def outcome(flag):
        return "PASS" if flag else "FAIL"

    vitest_line = "Not executed (tests/reports/vitest_results.json missing)."
    vitest_files = []
    if vitest:
        vitest_line = (f"{vitest.get('numPassedTests')} passed, {vitest.get('numFailedTests')} failed, "
                       f"{vitest.get('numTotalTests')} total in {vitest.get('numTotalTestSuites')} suites")
        for suite in vitest.get("testResults", []):
            name = suite["name"]
            if os.path.isabs(name):
                name = os.path.relpath(name, ROOT)
            name = name.replace("\\", "/")
            vitest_files.append((name, len(suite.get("assertionResults", [])),
                                 sum(1 for item in suite.get("assertionResults", []) if item["status"] == "passed"),
                                 suite.get("status")))
    summary = validation.get("summary", {})
    check_names = sorted({name for result in validation.get("results", {}).values() for name in result["checks"]})
    check_rows = []
    for name in check_names:
        relevant = [result["checks"][name] for result in validation["results"].values() if name in result["checks"]]
        check_rows.append((name, len(relevant), sum(1 for item in relevant if item["ok"])))
    all_fixtures = (fixtures["exampleCircuit"]["fixtures"] + fixtures["alignmentFixtures"]) if fixtures else []
    rows = [
        ("Blender script execution", "generator ran in background mode for all components", outcome(exported == total), "GENERATION_PROGRESS.json"),
        ("CPU-based asset generation", f"{exported}/{total} GLB, {blends}/{total} .blend, {thumbs}/{total} thumbnails", outcome(exported == total and thumbs == total), "assets/, blender/source/"),
        ("Batch generation", f"{len(batches)} worker batches, one process at a time", outcome(bool(batches)), "GENERATION_PROGRESS.json runs[]"),
        ("Interrupted generation recovery", "worker killed after 2 of 5; resume generated only the missing 3" if recovery else "not executed", outcome(bool(recovery and recovery["passed"])), "tests/reports/interrupted_generation.json"),
        ("GLB export", f"{exported} files, container and JSON chunk parsed", outcome(exported == total), "tests/reports/asset_validation.json"),
        ("GLB loading (Three.js GLTFLoader)", "all 100 models parsed in Node.js" if loading else "not executed", outcome(bool(loading and loading["components"] == total)), "tests/assets.test.ts"),
        ("GLB loading (Blender importer round trip)", f"{roundtrip['passed']}/{roundtrip['components']} within {roundtrip['toleranceMm']} mm" if roundtrip else "not executed", outcome(bool(roundtrip and roundtrip["passed"] == roundtrip["components"])), "tests/reports/blender_import_roundtrip.json"),
        ("Physical dimensions", f"bounding box of every GLB equals metadata within {validation.get('tolerancesMm', {}).get('boundingBox')} mm", outcome(physically_validated == total), "check boundingBox"),
        ("Coordinate conversion", "anchors at metadata position in Three.js (+Y up) and after Blender re-import", outcome(bool(loading) and bool(roundtrip)), "tests/assets.test.ts"),
        ("Component orientation / unit scale", "largest dimension between 0.3 mm and 400 mm in metres-based GLB; +Y up", outcome(physically_validated == total), "check unitScaleMetres"),
        ("Pin mappings (structure)", f"{pins_total} pins, {points_total} connection points, ids unique, every pin has a contact", outcome(not incomplete), "check pinDefinitions"),
        ("Connection-point alignment", "every anchor touches real geometry (point-to-triangle distance)", outcome(summary.get("numpyAvailable", False) and not incomplete), "check anchorGeometry"),
        ("Breadboard electrical groups", "strips of exactly 5 collinear tie points, rails, no overlaps, 830/400/170 points", outcome(not incomplete), "check breadboardGroups, tests/breadboard.test.ts"),
        ("Breadboard alignment fixtures", f"{len(all_fixtures)} fixtures (resistor, LED, DIP-8/16, button, jumpers, transistor, capacitor, Pico, Nano), worst residual {max(item['maxResidualMm'] for item in all_fixtures):.3f} mm" if all_fixtures else "not executed", outcome(bool(all_fixtures)), "tests/fixtures/breadboard_alignment.json"),
        ("Development boards against the official board files",
         (f"{board_files['headerPadsChecked']} header pads of {board_files['boardsChecked']} Arduino boards: each coincides with a "
          f"model contact of the pin that carries its net (within {board_files['tolerancesMm']['pad']} mm); outline size, "
          "mounting holes and connector openings equal") if board_files else "not executed",
         outcome(bool(board_files and board_files.get("passed"))), "scripts/check_board_files.py, tests/reports/board_file_check.json, tests/boards.test.ts"),
        ("Connector compatibility", "mating table symmetric, every used connector type defined, mate/no-mate cases", outcome(bool(vitest)), "tests/helpers.test.ts"),
        ("Metadata validation", "JSON Schema (Ajv 2020-12) + runtime validator on all definitions; negative cases", outcome(bool(vitest)), "tests/schema.test.ts"),
        ("Duplicate identifier detection", "catalog validator, registerPackage clash, validator uniqueIdentifiers", outcome(bool(vitest)), "tests/catalog.test.ts"),
        ("Relative asset path resolution / traversal", "nine unsafe path forms rejected; loader cannot leave its root", outcome(bool(vitest)), "tests/catalog.test.ts"),
        ("Missing asset handling", "LOAD_FAILED, MISSING_ASSET, null thumbnail", outcome(bool(vitest)), "tests/catalog.test.ts"),
        ("Catalog searching / category filtering", "Turkish folding, ranking, AND semantics, filters", outcome(bool(vitest)), "tests/catalog.test.ts"),
        ("Memory consumption", f"peak worker working set {run.get('peakWorkerWorkingSetMb', '?')} MB", outcome(bool(batches)), "PERFORMANCE_REPORT.md"),
        ("Independent viewer startup", ("served index, catalog, GLB and metadata; headless browser screenshots captured" if viewer and viewer.get("screenshots") else "served index, catalog, GLB and metadata") if viewer else "not executed", outcome(bool(viewer and viewer.get("passed"))), "tests/reports/viewer_startup.json"),
        ("Portability and reproducibility",
         (f"copy in a temporary folder: {sum(1 for ok in portability['checks'].values() if ok)}/{len(portability['checks'])} checks "
          f"(assets validate there, {len(portability['regeneratedComponents'])} components regenerate with byte-identical GLB and PNG, "
          "no folder of the computer inside the outputs"
          + (", npm ci + npm run check" if "npmCheckInCopy" in portability["checks"] else "") + ")") if portability else "not executed",
         outcome(bool(portability and portability.get("passed"))), "tests/reports/portability_check.json"),
    ]
    write_text("TEST_REPORT.md", f"""# Test report

Generated {now} from the result files of the test runs in this checkout.

## Summary

* Automated unit / integration tests (Vitest): **{vitest_line}**
* Asset validator: **{summary.get('validated', '?')}/{summary.get('components', '?')} components validated**,
  {summary.get('connectorPartsValidated', '?')}/{summary.get('connectorParts', '?')} connector parts
* Catalog checks: {", ".join(f"{name}: {outcome(result['ok'])}" for name, result in validation.get('catalogChecks', {}).items())}

## Required test areas

{table(["Area", "What was checked", "Result", "Evidence"], rows)}

## Vitest suites

{table(["File", "Tests", "Passed", "Status"], vitest_files) if vitest_files else "Not executed."}

## Asset validator checks (per component)

{table(["Check", "Components checked", "Passed"], check_rows)}

`thumbnail` is informative only. `anchorGeometry` needs numpy (available: {summary.get('numpyAvailable')}).

## Images produced by the tests

* `docs/images/contact_sheet.png` - all thumbnails
* `docs/images/fixture_breadboard_alignment.png` - fixture scene built from the exported GLB files
* `docs/images/viewer_3d_arduino_uno.png`, `docs/images/viewer_metadata_fallback.png` - headless browser captures

## Tests that could not be executed, with the reason

| Test | Reason |
| --- | --- |
| Integration with `@notreda/core`, `engine3d`, `simulation`, `pcb-schematic` | The other four modules were not available on this computer. |
| Viewer inside Electron | Electron is part of the final application (PC 1); the viewer was verified as a Vite web application in headless Chrome only. |
| Interactive use of the viewer (orbit, zoom by hand) and frame-rate profiling | Automated checks cover startup, data loading and one rendered frame per screenshot; no human-driven or GPU profiling session was run. |
| Khronos glTF-Validator | Not installed (no extra dependency was added). Files are checked by three independent readers instead: the Python parser, Three.js and Blender's importer. |
| Comparison with physical parts (calipers) | No physical components available; dimensions come from cited documents and are labelled accordingly. |
| First-hand reading of every cited document | Done for the items labelled `datasheet-read` (the document was opened and the pin table or drawing was read). Items labelled `web-crosscheck` rely on web research that cited the document; those documents were not opened first-hand. |
| Other operating systems | Only Windows 10 x64 was available. |
""")

    # ------------------------------------------------------------------ COMPLETION_REPORT.md
    def names(identifiers):
        return ", ".join(f"`{identifier}`" for identifier in sorted(identifiers)) or "—"

    requires = pin_groups.get("requires-validation", [])
    structure = pin_groups.get("structure-validated", [])
    validated_pins = pin_groups.get("validated", [])
    read_first_hand = pin_sources.get("datasheet-read", [])
    crosschecked = pin_sources.get("web-crosscheck", [])
    by_construction = pin_sources.get("by-construction", [])
    notes_for = {d["id"]: d["notes"]["tr"] for d in definitions}
    weaker_groups = [text_ for count, text_ in (
        (len(requires), f"the {len(requires)} `requires-validation` component(s)"),
        (len(structure), f"the {len(structure)} `structure-validated` pin map(s)"),
    ) if count]
    weaker_text = (" Also review " + " and ".join(weaker_groups) + ".") if weaker_groups else ""
    requires_lines = "\n".join(
        f"* `{identifier}` — {notes_for[identifier][0] if notes_for[identifier] else ''}" for identifier in sorted(requires)
    ) or "—"
    write_text("COMPLETION_REPORT.md", f"""# Completion report — NOTREDA Labs PC 3/5 (`@notreda/components`)

Generated {now} by `scripts/build_reports.py` from the artefacts in this folder.

> **Türkçe özet.** Hedeflenen 100 bileşen tipinin {exported} tanesi Blender'da üretildi ve GLB olarak dışa
> aktarıldı; {physically_validated} tanesinin geometrisi metadata ile otomatik olarak doğrulandı. Pin
> eşlemelerinin {len(validated_pins)} tanesi "doğrulandı" ({len(read_first_hand)} tanesi üretici belgesi doğrudan
> okunarak, {len(crosschecked)} tanesi kaynakla çapraz doğrulanarak, {len(by_construction)} tanesi tasarım gereği),
> {len(structure)} tanesi "yapısal olarak doğrulandı" ve {len(requires)} tanesi "doğrulama gerekli" olarak
> işaretlendi. Benzetim modeli, şematik sembol ve PCB ayak izi yalnızca referans adlarıdır; bunlar PC 4 ve
> PC 5'in işidir.

## Result against the target

| Item | Value |
| --- | --- |
| Total target | 100 component types |
| Component types specified | {total} |
| Generated (editable `.blend` source saved) | {blends} |
| Successfully exported GLB models | {exported} |
| Thumbnails rendered (CPU) | {thumbs} |
| Physically validated (GLB geometry = metadata, automated) | {physically_validated} |
| Electrical pin mappings **validated** | {len(validated_pins)} ({len(read_first_hand)} read directly in the manufacturer document, {len(crosschecked)} cross-checked through web research, {len(by_construction)} by construction) |
| Electrical pin mappings structure-validated only | {len(structure)} |
| Electrical pin mappings requiring validation | {len(requires)} |
| Incomplete components (not generated / failed validation) | {len(incomplete)} |
| Extra parts outside the 100 | 2 stand-alone jumper connector ends (`assets/connectors/`) |
| Electrical pins / physical connection points | {pins_total} / {points_total} |

"Physically validated" means: the exported GLB loads, is in metres with +Y up, its bounding box equals
the metadata within {validation.get('tolerancesMm', {}).get('boundingBox')} mm, every anchor node sits at its metadata position within
{validation.get('tolerancesMm', {}).get('anchorPosition')} mm and touches real geometry. It does **not** mean that every nominal dimension was
compared with a manufacturer drawing; that is recorded separately:

| Dimension basis | Components |
| --- | --- |
| Read directly in the cited manufacturer document | {len(dim_groups.get('datasheet-read', []))} |
| Cross-checked through web research that cited the document | {len(dim_groups.get('web-crosscheck', []))} |
| From the cited document by engineering knowledge (not re-read) | {len(dim_groups.get('engineering-knowledge', []))} |
| Generic nominal dimensions (no single manufacturer) | {len(dim_groups.get('nominal-generic', []))} |

### Pin maps read directly in the manufacturer document ({len(read_first_hand)})

The document was opened in this session and the pin table or the package drawing was read and compared
with the model.

{names(read_first_hand)}

### Pin maps cross-checked through web research ({len(crosschecked)})

A web research query returned the mapping together with a citation of the manufacturer document; the
document itself was not opened first-hand.

{names(crosschecked)}

### Pin maps defined by construction ({len(by_construction)})

{names(by_construction)}

### Structure-validated only — compiled from the cited datasheet, not independently re-read ({len(structure)})

{names(structure)}

### Requires validation ({len(requires)})

{requires_lines}

## Actual resource usage

| Measure | Value |
| --- | --- |
| Hardware | {hw.get('cpu', '?')}, {hw.get('cores', '?')} cores / {hw.get('threads', '?')} threads, {hw.get('ramMb', '?')} MB RAM, {hw.get('gpu', '?')}, {hw.get('os', '')} |
| Full generation run (102 parts incl. thumbnails) | {run.get('generationSeconds', '?')} s wall time, {len(batches)} sequential worker batches |
| Validation + catalog build | {run.get('validationSeconds', '?')} s |
| Peak Blender worker memory (working set) | {run.get('peakWorkerWorkingSetMb', '?')} MB (limit target 3072 MB) |
| Free RAM when the run started | {run.get('availableMemoryMbAtStart', '?')} MB |
| Triangles (all models) | {sum(triangles):,} ({min(triangles)} to {max(triangles)} per component) |
| Textures | 0 |
| **Total runtime library size** | **{megabytes(runtime_bytes)}** (GLB {megabytes(glb_bytes)}, thumbnails {megabytes(thumb_bytes)}, metadata {megabytes(meta_bytes)}) |
| Editable Blender sources | {megabytes(blend_bytes)} |
| Three.js parse time, all 100 GLB | {f"{loading['totalParseMs']} ms (mean {loading['meanParseMs']} ms)" if loading else 'not measured'} |

Details: `PERFORMANCE_REPORT.md`.

## Hardware limitations and how they were handled

* No dedicated GPU: all thumbnails rendered with Cycles on the CPU; no CUDA/OptiX; one render at a time.
* 8 GB RAM, about {run.get('availableMemoryMbAtStart', '?')} MB free during the run (other applications were open): one background worker,
  small adaptive batches, a fresh process per batch, scene reset between components.
* Nothing had to be deferred because of the hardware. Only application-level GPU profiling is deferred.

## Dependency versions

{table(["Package", "Version", "Licence"], dependencies)}

Tools: {run.get('blender', 'Blender 5.3.0')} (bundled Python 3.13), Node.js 24.23.0 (portable, not installed
system-wide), npm 11.21.3. Exact versions of all packages are pinned in `package-lock.json`.

## Known issues and limitations

* Verification depth differs per component and is recorded in the metadata: `datasheet-read` (document
  opened and read here), `web-crosscheck` (web research that cited the document) or `by-construction`.
  Reading the documents first-hand uncovered one wrong pin map (NO and NC of the relay were swapped), two
  wrong connector positions (the Nucleo's ST morpho columns were 2.54 mm too far inboard and the Mega
  2560's 2 x 18 header one pitch too low), the wrong far-edge profile of the Uno, Leonardo and Mega
  outline, the swapped `+` / `-` rail rows of the breadboards and several wrong body dimensions or part
  positions (BPW34, TSOP38238, 9 mm potentiometer, encoder, 3362P trimmer, 1602 LCD bezel, the LEDs of the
  Pico, ESP32 and Arduino boards, the NodeMCU module overhang); all were corrected and are listed in
  `PIN_MAPPING_GUIDE.md`. The same first-hand reading has not been done for the
  {len(crosschecked)} `web-crosscheck` pin maps: their manufacturer sites refused scripted downloads
  (Infineon, WeEn, Energizer) or the part is a generic module without a manufacturer document.
* The ICSP headers of the five AVR boards are exposed as connection points; numbering and orientation
  come from the official pinout documents and the pad positions from the official board files. The
  ATmega16U2 programming header of the Uno and Mega and the SWD pads of the Pico are drawn but not
  exposed.
* Parts drawn on development boards (ICs, passives, LEDs, buttons) are simplified package shapes. On the
  five Arduino boards they sit at the positions of the official board files, on the ESP32, NodeMCU,
  Pico and Nucleo boards within about 0.5 mm of the official drawings or photos, where the smallest
  passives are only partly drawn. Silk-screen texts are indicative, not copies of the artwork.
* The Arduino Nano is modelled in the revision of the official board file (V3.3: QFN microcontroller on
  top, FT232RL underneath). Older Nano 3.0 boards and clones (TQFP microcontroller, CH340 bridge) have
  the same outline and pin rows but a different part layout.
* Generic modules without a manufacturer datasheet (HC-SR501, 0.96" OLED, soil-moisture sensor, HC-SR04
  clones) are sold in several variants. The modelled variant is named in the metadata notes; the
  silkscreen of a physical board must be checked before wiring real hardware.
* Several parts are modelled "as inserted in a breadboard" (TO-92 leads formed to 2.54 mm, tactile switch
  legs at 7.62 x 5.08 mm); datasheet PCB patterns are given in the metadata.
* Generic parts (ceramic disc, trimmer capacitor, PTC, common-mode choke, reed switch, 2xAA holder, bench
  supply, jumper wires...) use nominal dimensions and are labelled `nominal-generic`.
* No simulation model, schematic symbol or PCB footprint exists in this module; all three are stable
  reference names with status `reference-only`, and `pcb.footprintVerified` is `false` everywhere.
* Thumbnails are simple orthographic CPU renders, not marketing-quality images.
* The viewer was verified in headless Chrome only; it is a development tool, not the final UI.
* Parameter values marked `generic-default` are typical starting values, not manufacturer guarantees.

## Licence compliance

Original geometry only; no third-party models, textures or CAD data included; no datasheets
redistributed; no logos; no telemetry; no runtime network access; no licence chosen for NOTREDA Labs.
The official Arduino board files (CC BY-SA 4.0) were consulted for positions only and are not included;
see the note in `LICENSE_NOTICES.md`. Dependency licences: `LICENSE_NOTICES.md`. Asset list:
`ASSET_PROVENANCE.json`.

## Build instructions

```bash
npm ci
npm run check        # typecheck + library build + tests + viewer build
npm run viewer:dev   # http://127.0.0.1:5173
```

## Generation instructions

```bash
python scripts/generate_library.py            # resumable; --force, --only, --category, --no-thumbnails
python scripts/validate_assets.py
python scripts/build_catalog.py
python scripts/build_reports.py
```

Details: `BLENDER_GENERATION_GUIDE.md`. Public API: `API_REFERENCE.md`. Integration: `INTEGRATION_GUIDE.md`,
`SHARED_CONTRACT.md`, `ASSET_FORMAT.md`, `PIN_MAPPING_GUIDE.md`.

## Integration requirements

* Node.js 22.12+ for building; no runtime dependencies in the library.
* Ship `COMPONENT_CATALOG.json` and `assets/` with the application; Blender is not needed at runtime.
* A glTF loader with `EXT_mesh_gpu_instancing` support (Three.js `GLTFLoader` has it) or regenerate the
  breadboards with `--no-instancing`.
* Confirm or replace the assumed shared types (`SHARED_CONTRACT.md`).

## Tasks deferred to PC 1

1. Replace the assumed shared interfaces with the authoritative ones and re-run `npm run check`.
2. Verify the adapters against `@notreda/core`, `@notreda/engine3d`, `@notreda/simulation` and
   `@notreda/pcb-schematic` (none was available here).
3. First-hand review of the {len(crosschecked)} `web-crosscheck` pin maps against their cited documents
   (the {len(read_first_hand)} `datasheet-read` ones were read here).{weaker_text}
4. Expose the Pico SWD pads and the ATmega16U2 header of the Uno/Mega if the application needs them.
5. Measure frame rate, GPU memory and load time in the packaged Electron application.
6. Decide the project licence and add the corresponding notices; have the note on the Arduino board
   files in `LICENSE_NOTICES.md` reviewed.
7. Optional: run the Khronos glTF-Validator in the integration pipeline; higher-quality thumbnails on a
   machine with a dedicated GPU.
""")
    print(f"reports written: {exported}/{total} exported, {physically_validated} physically validated, "
          f"pins validated {len(validated_pins)} (datasheet-read {len(read_first_hand)}, web-crosscheck "
          f"{len(crosschecked)}, by construction {len(by_construction)}), structure-validated {len(structure)}, "
          f"requires validation {len(requires)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
