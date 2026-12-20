"""Start the built standalone viewer and verify that it serves the application and the library.

    npm run viewer:build
    python scripts/check_viewer.py

Requires `node` on PATH (or NODE_EXE). When Chrome or Edge is installed, a headless screenshot of the
3D view and of the metadata-only fallback is captured into docs/images/. The result is written to
tests/reports/viewer_startup.json. A missing browser is reported, never faked.
"""
from __future__ import annotations

import datetime
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
PORT = 4173
BASE = f"http://127.0.0.1:{PORT}/"
BROWSERS = [
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    "/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
]


def fetch(path):
    try:
        with urllib.request.urlopen(BASE + path, timeout=20) as response:
            return response.status, response.read(), response.headers.get("Content-Type", "")
    except urllib.error.HTTPError as error:
        return error.code, b"", ""


def main():
    node = os.environ.get("NODE_EXE") or shutil.which("node")
    report = {"test": "standalone viewer startup", "checks": {}, "screenshots": [],
              "executedAt": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}
    report_path = os.path.join(ROOT, "tests", "reports", "viewer_startup.json")
    os.makedirs(os.path.dirname(report_path), exist_ok=True)
    if node is None or not os.path.isdir(os.path.join(ROOT, "dist-viewer")):
        report["notExecuted"] = "node executable or dist-viewer/ missing (run npm run viewer:build first)"
        report["passed"] = False
    else:
        server = subprocess.Popen(
            [node, os.path.join("node_modules", "vite", "bin", "vite.js"), "preview", "--config", "vite.config.ts",
             "--port", str(PORT), "--strictPort"], cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            status = 0
            for _attempt in range(40):
                time.sleep(0.5)
                try:
                    status = fetch("")[0]
                    break
                except Exception:  # noqa: BLE001 - server still starting
                    continue
            index_status, index_body, _type = fetch("")
            checks = report["checks"]
            checks["indexServed"] = index_status == 200 and b'lang="tr"' in index_body
            catalog_status, catalog_body, _type = fetch("library/COMPONENT_CATALOG.json")
            catalog = json.loads(catalog_body) if catalog_status == 200 else {}
            checks["catalogServed"] = catalog.get("componentCount") == 100
            model_status, model_body, model_type = fetch("library/assets/models/board-arduino-uno-r3.glb")
            checks["modelServed"] = model_status == 200 and model_body[:4] == b"glTF" and "gltf-binary" in model_type
            metadata_status, _body, _type = fetch("library/assets/metadata/led-5mm.json")
            checks["metadataServed"] = metadata_status == 200
            checks["filesOutsideLibraryBlocked"] = fetch("library/package.json")[0] == 404
            browser = next((candidate for candidate in BROWSERS if os.path.isfile(candidate)), None)
            report["browser"] = os.path.basename(browser) if browser else None
            report["rendering"] = "headless browser; software WebGL (SwiftShader) allowed"
            if browser:
                profile = tempfile.mkdtemp(prefix="notreda-viewer-")
                shots = (("viewer_3d_arduino_uno.png", "?id=board-arduino-uno-r3"),
                         ("viewer_metadata_fallback.png", "?id=sensor-dht11&nogl=1"))
                for name, query in shots:
                    target = os.path.join(ROOT, "docs", "images", name)
                    os.makedirs(os.path.dirname(target), exist_ok=True)
                    if os.path.isfile(target):
                        os.remove(target)
                    try:
                        subprocess.run([browser, "--headless=new", "--no-first-run", "--disable-extensions",
                                        "--hide-scrollbars", f"--user-data-dir={profile}", "--window-size=1600,900",
                                        "--virtual-time-budget=9000", "--enable-unsafe-swiftshader",
                                        f"--screenshot={target}", BASE + query],
                                       timeout=90, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                    except subprocess.TimeoutExpired:
                        pass
                    size = os.path.getsize(target) if os.path.isfile(target) else 0
                    report["screenshots"].append({"file": f"docs/images/{name}", "url": query, "bytes": size})
                    checks[f"screenshot:{name}"] = size > 20000
                shutil.rmtree(profile, ignore_errors=True)
            else:
                report["screenshotNote"] = "no Chrome/Edge executable found; screenshots not captured"
            report["passed"] = all(checks.values())
        finally:
            server.terminate()
            try:
                server.wait(timeout=10)
            except subprocess.TimeoutExpired:
                server.kill()
    with open(report_path, "w", encoding="utf-8", newline="\n") as handle:
        json.dump(report, handle, ensure_ascii=False, indent=1)
        handle.write("\n")
    print(json.dumps({"passed": report.get("passed"), "checks": report["checks"]}, indent=1))
    return 0 if report.get("passed") else 1


if __name__ == "__main__":
    sys.exit(main())
