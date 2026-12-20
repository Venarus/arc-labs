"""End-to-end test of interruption recovery.

    python scripts/test_interrupted_generation.py

1. Generates five components into a scratch output root and makes the worker die after two of them
   (simulated power loss via os._exit in the worker).
2. Checks that the progress manifest kept the two finished components and left three pending.
3. Runs the generator again and checks that only the three missing components are generated - the
   files of the first two must be byte-for-byte untouched (same modification time).

The result is written to tests/reports/interrupted_generation.json.
"""
from __future__ import annotations

import datetime
import json
import os
import shutil
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SCRATCH = os.path.join(ROOT, "build", "resume_test")
COMPONENTS = ["resistor-axial", "led-5mm", "button-tactile-6mm", "ic-ne555-dip8", "breadboard-mini-170"]


def run_generator(extra):
    command = [sys.executable, os.path.join(HERE, "generate_library.py"), "--output-root", SCRATCH,
               "--only", ",".join(COMPONENTS), "--batch-size", "5", "--thumb-size", "96", "--samples", "4"] + extra
    started = time.perf_counter()
    completed = subprocess.run(command, capture_output=True, text=True)
    return completed.returncode, round(time.perf_counter() - started, 2), completed.stdout[-1500:]


def manifest():
    with open(os.path.join(SCRATCH, "GENERATION_PROGRESS.json"), "r", encoding="utf-8") as handle:
        return json.load(handle)


def statuses(document):
    return {identifier: document["components"][identifier]["status"] for identifier in COMPONENTS}


def main():
    shutil.rmtree(SCRATCH, ignore_errors=True)
    os.makedirs(SCRATCH, exist_ok=True)
    checks = {}

    code_1, seconds_1, _output = run_generator(["--crash-after", "2"])
    after_crash = statuses(manifest())
    finished = [identifier for identifier in COMPONENTS if after_crash[identifier] == "exported"]
    pending = [identifier for identifier in COMPONENTS if after_crash[identifier] == "pending"]
    checks["workerInterruptedAfterTwo"] = len(finished) == 2 and len(pending) == 3
    checks["finishedOutputsPreserved"] = all(
        os.path.isfile(os.path.join(SCRATCH, "assets", "models", f"{identifier}.glb")) for identifier in finished)
    checks["pendingHaveNoModel"] = not any(
        os.path.isfile(os.path.join(SCRATCH, "assets", "models", f"{identifier}.glb")) for identifier in pending)
    stamps = {identifier: os.path.getmtime(os.path.join(SCRATCH, "assets", "models", f"{identifier}.glb"))
              for identifier in finished}

    time.sleep(1.2)
    code_2, seconds_2, output = run_generator([])
    resumed = manifest()
    after_resume = statuses(resumed)
    checks["allValidatedAfterResume"] = all(status == "validated" for status in after_resume.values())
    checks["finishedNotRegenerated"] = all(
        os.path.getmtime(os.path.join(SCRATCH, "assets", "models", f"{identifier}.glb")) == stamps[identifier]
        for identifier in finished)
    checks["onlyMissingRegenerated"] = resumed["runs"][-1]["requested"] == 3
    checks["resumeExitCodeZero"] = code_2 == 0

    code_3, seconds_3, _output = run_generator([])
    checks["thirdRunIsNoOp"] = manifest()["runs"][-1]["requested"] == 0 and code_3 == 0

    report = {
        "test": "interrupted generation recovery",
        "executedAt": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "components": COMPONENTS,
        "afterInterruption": after_crash,
        "afterResume": after_resume,
        "secondsInterruptedRun": seconds_1, "secondsResumeRun": seconds_2, "secondsNoOpRun": seconds_3,
        "exitCodes": [code_1, code_2, code_3],
        "checks": checks,
        "passed": all(checks.values()),
    }
    report_path = os.path.join(ROOT, "tests", "reports", "interrupted_generation.json")
    os.makedirs(os.path.dirname(report_path), exist_ok=True)
    with open(report_path, "w", encoding="utf-8", newline="\n") as handle:
        json.dump(report, handle, ensure_ascii=False, indent=1)
        handle.write("\n")
    shutil.rmtree(os.path.join(ROOT, "build"), ignore_errors=True)
    print(json.dumps({"passed": report["passed"], "checks": checks}, indent=1))
    if not report["passed"]:
        print(output)
    return 0 if report["passed"] else 1


if __name__ == "__main__":
    sys.exit(main())
