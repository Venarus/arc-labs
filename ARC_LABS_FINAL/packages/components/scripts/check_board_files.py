"""Compare the Arduino board models with the official board files (EAGLE XML ``.brd``).

The board files are published by Arduino on each product page ("CAD files") under CC BY-SA 4.0. They
are **not** part of this repository: download the five archives yourself and point this script at the
folder that holds them (archives or unpacked ``.brd`` files, any file names):

    python scripts/check_board_files.py --source-dir path/to/arduino-cad

    Uno R3        https://docs.arduino.cc/hardware/uno-rev3/     UNO-TH_Rev3e.brd
    Mega 2560 R3  https://docs.arduino.cc/hardware/mega-2560/    MEGA2560_Rev3e.brd
    Leonardo      https://docs.arduino.cc/hardware/leonardo/     Leonardo_Rev3d.brd
    Nano          https://docs.arduino.cc/hardware/nano/         NanoV3.3.brd
    Micro         https://docs.arduino.cc/hardware/micro/        Micro_Rev1j.brd

For every board the script checks that

* every pad of every header in the board file coincides with a connection point of the model and that
  this connection point belongs to the pin that carries the pad's net,
* no connection point of the model is left without a pad,
* the outline size and the mounting holes equal the metadata,
* the opening of the USB connector and of the DC jack lies where the connector outline of the board file
  ends.

Only the Python standard library is used. Exit code 0 = every available board passed, 1 = a difference
was found, 2 = no board file was found.
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import math
import os
import sys
import time
import xml.etree.ElementTree as ElementTree
import zipfile

sys.dont_write_bytecode = True

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REPORT = os.path.join("tests", "reports", "board_file_check.json")
PAD_TOLERANCE_MM = 0.03
HOLE_TOLERANCE_MM = 0.03
CONNECTOR_TOLERANCE_MM = 0.05

COMMON = {"+5V": "5v", "+3V3": "3v3", "3V3": "3v3", "GND": "gnd", "COM": "gnd", "VIN": "vin", "RESET": "reset",
          "AREF": "aref", None: "nc"}
MEGA_PORTS = {
    "PE0": 0, "PE1": 1, "PE4": 2, "PE5": 3, "PG5": 4, "PE3": 5, "PH3": 6, "PH4": 7, "PH5": 8, "PH6": 9, "PB4": 10,
    "PB5": 11, "PB6": 12, "PB7": 13, "TXD3": 14, "RXD3": 15, "TXD2": 16, "RXD2": 17, "TXD1": 18, "RXD1": 19,
    "SDA": 20, "SCL": 21, "PD7": 38, "PG2": 39, "PG1": 40, "PG0": 41, "PB3": 50, "PB2": 51, "PB1": 52, "PB0": 53,
    **{f"PA{k}": 22 + k for k in range(8)}, **{f"PC{k}": 37 - k for k in range(8)},
    **{f"PL{k}": 49 - k for k in range(8)},
}
LEONARDO_NETS = {
    "D0/RX": "d0", "D1/TX": "d1", "D2/SDA": "d2", "D3/SCL": "d3", "D4": "d4", "D4*": "d4", "D5*": "d5", "D6*": "d6",
    "D7": "d7", "IO8": "d8", "IO9*": "d9", "IO10*": "d10", "IO11*": "d11", "IO12": "d12", "IO12*": "d12",
    "IO13*": "d13", "MISO": "miso", "SCK": "sck", "MOSI": "mosi", "RXLED/SS": "ss",
    **{f"A{k}": f"a{k}" for k in range(6)},
}

# ``frame`` maps a point of the board file to the board frame of the model (millimetres from the lower
# left PCB corner, USB connector on the left); ``origin`` is the component origin in that frame.
BOARDS = {
    "board-arduino-uno-r3": {
        "file": "UNO-TH_Rev3e.brd", "origin": (34.29, 26.67), "frame": lambda x, y: (x, y), "size": (68.58, 53.34),
        "headers": ["POWER", "AD", "IOH", "IOL", "ICSP"], "ioref": ("POWER", "2"),
        "nets": {**COMMON, **{f"IO{k}": f"d{k}" for k in range(10)}, "SS": "d10", "MOSI": "d11", "MISO": "d12",
                 "SCK": "d13", **{f"AD{k}": f"a{k}" for k in range(4)}, "AD4/SDA": "a4", "AD5/SCL": "a5"},
        "connectors": {"usb": ("X2", "x-min"), "dc_jack": ("X1", "x-min")},
    },
    "board-arduino-mega-2560": {
        "file": "MEGA2560_Rev3e.brd", "origin": (50.8, 26.67), "frame": lambda x, y: (x + 0.0256, y + 0.0128),
        "size": (101.6, 53.34),
        "headers": ["POWER", "ADCL", "ADCH", "JP6", "PWML", "COMMUNICATION", "XIO", "ICSP"], "ioref": ("POWER", "2"),
        "nets": {**COMMON, **{port: f"d{number}" for port, number in MEGA_PORTS.items()},
                 **{f"ADC{k}": f"a{k}" for k in range(16)}},
        "connectors": {"usb": ("X2", "x-min"), "dc_jack": ("X1", "x-min")},
    },
    "board-arduino-leonardo": {
        "file": "Leonardo_Rev3d.brd", "origin": (34.29, 26.67), "frame": lambda x, y: (x, y), "size": (68.58, 53.34),
        "headers": ["J3", "J4", "JP1", "J2", "ICSP"], "ioref": ("J3", "2"), "nets": {**COMMON, **LEONARDO_NETS},
        "connectors": {"usb": ("J1", "x-min"), "dc_jack": ("EXTPOWER", "x-min")},
    },
    "board-arduino-nano": {
        "file": "NanoV3.3.brd", "origin": (21.59, 8.89), "frame": lambda x, y: (x, y), "size": (43.18, 17.78),
        "headers": ["J2", "J1", "J4"],
        "nets": {**COMMON, "D0/RX": "d0", "D1/TX": "d1", **{f"D{k}": f"d{k}" for k in range(2, 11)},
                 "D11/MOSI": "d11", "D12/MISO": "d12", "D13/SCK": "d13", **{f"A{k}": f"a{k}" for k in range(8)}},
        "connectors": {"usb": ("J3", "x-min")},
    },
    "board-arduino-micro": {
        # drawn with the USB connector at the bottom: turned so that it points to -X
        "file": "Micro_Rev1j.brd", "origin": (24.13, 8.89), "frame": lambda x, y: (y, 17.78 - x), "size": (48.26, 17.78),
        "headers": ["J6", "J5", "J4"], "unconnected": ("nc1", "nc2"), "nets": {**COMMON, **LEONARDO_NETS},
        "connectors": {"usb": ("J3", "x-min")},
    },
}


def place(local, element):
    """Package-local point -> board file coordinates (EAGLE mirrors about Y before it rotates)."""
    x, y = local
    if element["mirrored"]:
        x = -x
    angle = math.radians(element["rot"])
    return (element["x"] + x * math.cos(angle) - y * math.sin(angle),
            element["y"] + x * math.sin(angle) + y * math.cos(angle))


class BoardFile:
    def __init__(self, data):
        board = ElementTree.fromstring(data).find("./drawing/board")
        self.packages = {(library.get("name"), package.get("name")): package
                         for library in board.findall("./libraries/library")
                         for package in library.findall("./packages/package")}
        self.elements = {}
        for item in board.findall("./elements/element"):
            rotation = item.get("rot") or "R0"
            self.elements[item.get("name")] = {
                "package": self.packages[(item.get("library"), item.get("package"))],
                "x": float(item.get("x")), "y": float(item.get("y")), "mirrored": "M" in rotation,
                "rot": float(rotation.replace("M", "").replace("S", "").replace("R", "") or 0.0),
            }
        self.nets = {(contact.get("element"), contact.get("pad")): signal.get("name")
                     for signal in board.findall("./signals/signal") for contact in signal.findall("contactref")}
        self.outline = [(float(wire.get(f"x{k}")), float(wire.get(f"y{k}")))
                        for wire in board.findall("./plain/wire") if wire.get("layer") == "20" for k in (1, 2)]
        self.holes = [(float(hole.get("x")), float(hole.get("y")), float(hole.get("drill")))
                      for hole in board.findall("./plain/hole")]

    def pads(self, name):
        element = self.elements[name]
        return [(pad.get("name"), place((float(pad.get("x")), float(pad.get("y"))), element),
                 self.nets.get((name, pad.get("name"))))
                for tag in ("pad", "smd") for pad in element["package"].findall(tag)]

    def drawing_box(self, name):
        """End points of the package drawing on the silk screen and documentation layers."""
        element = self.elements[name]
        return [place((float(wire.get(f"x{k}")), float(wire.get(f"y{k}"))), element)
                for wire in element["package"].findall("wire") if wire.get("layer") in ("21", "51") for k in (1, 2)]


def find_board_files(source_dir):
    """Map of lower-case file name -> bytes for every .brd found loose or inside an archive."""
    found = {}
    for folder, _folders, files in os.walk(source_dir):
        for name in files:
            path = os.path.join(folder, name)
            if name.lower().endswith(".brd"):
                with open(path, "rb") as handle:
                    found[name.lower()] = handle.read()
            elif name.lower().endswith(".zip"):
                try:
                    with zipfile.ZipFile(path) as archive:
                        for member in archive.namelist():
                            if member.lower().endswith(".brd") and "__macosx" not in member.lower():
                                found[os.path.basename(member).lower()] = archive.read(member)
                except zipfile.BadZipFile:
                    continue
    return found


def check_board(component_id, rule, data):
    with open(os.path.join(ROOT, "assets", "metadata", f"{component_id}.json"), encoding="utf-8") as handle:
        definition = json.load(handle)
    board = BoardFile(data)
    origin = rule["origin"]

    def to_board(position):                      # runtime (x, y up, z) -> board frame
        return (position[0] + origin[0], -position[2] + origin[1])

    points = [(pin["id"], point["id"], to_board(point["position"]))
              for pin in definition["pins"] for point in pin.get("connectionPoints", [])]
    differences = []
    used = set()
    worst_pad = 0.0
    pad_count = 0
    for header in rule["headers"]:
        for pad_name, position, net in board.pads(header):
            pad_count += 1
            target = rule["frame"](*position)
            pin_id, point_id, where = min(points, key=lambda item: math.dist(item[2], target))
            distance = math.dist(where, target)
            worst_pad = max(worst_pad, distance)
            expected = (rule["nets"].get(net),)
            if (header, pad_name) == rule.get("ioref"):
                expected = ("ioref",)
            elif net is None and "unconnected" in rule:
                expected = rule["unconnected"]
            if distance > PAD_TOLERANCE_MM or pin_id not in expected:
                differences.append(f"{header} pad {pad_name} (net {net}): nearest contact {pin_id}/{point_id} "
                                   f"at {distance:.3f} mm, expected pin {'/'.join(map(str, expected))}")
            used.add((pin_id, point_id))
    for pin_id, point_id, _where in points:
        if (pin_id, point_id) not in used:
            differences.append(f"contact {pin_id}/{point_id} has no pad in the board file")

    outline = [rule["frame"](x, y) for x, y in board.outline]
    size = (max(x for x, _y in outline) - min(x for x, _y in outline),
            max(y for _x, y in outline) - min(y for _x, y in outline))
    nominal = definition["physical"]["nominalBody"]
    for label, measured, expected in (("length", size[0], rule["size"][0]), ("width", size[1], rule["size"][1]),
                                      ("metadata length", nominal["pcb"][0], rule["size"][0]),
                                      ("metadata width", nominal["pcb"][1], rule["size"][1])):
        if abs(measured - expected) > HOLE_TOLERANCE_MM:
            differences.append(f"outline {label} {measured:.3f} mm, expected {expected:.3f} mm")

    file_holes = sorted((rule["frame"](x, y), drill) for x, y, drill in board.holes)
    model_holes = sorted(tuple(hole) for hole in nominal.get("mountingHoles", []))
    worst_hole = 0.0
    if len(file_holes) != len(model_holes):
        differences.append(f"{len(file_holes)} mounting holes in the board file, {len(model_holes)} in the metadata")
    else:
        for (position, drill), model in zip(file_holes, model_holes):
            worst_hole = max(worst_hole, math.dist(position, model))
            if math.dist(position, model) > HOLE_TOLERANCE_MM:
                differences.append(f"mounting hole at {position}, metadata {model}")
            if abs(drill - nominal["mountingHoleDiameter"]) > 0.06:
                differences.append(f"mounting hole diameter {drill} mm, metadata {nominal['mountingHoleDiameter']} mm")

    connectors = {}
    attach = {item["id"]: to_board(item["position"]) for item in definition.get("attachPoints", [])}
    for attach_id, (element_name, _side) in rule["connectors"].items():
        drawing = [rule["frame"](x, y) for x, y in board.drawing_box(element_name)]
        front = min(x for x, _y in drawing)
        body = [y for x, y in drawing if x > front + 1.0]            # the body without the plug-side lip
        centre = (min(body) + max(body)) / 2.0 if body else None
        model = attach.get(attach_id)
        connectors[attach_id] = {"boardFileFrontMm": round(front, 3), "boardFileCentreMm": None if centre is None else round(centre, 3),
                                 "model": None if model is None else [round(model[0], 3), round(model[1], 3)]}
        if model is None:
            differences.append(f"attach point {attach_id} missing")
            continue
        if abs(model[0] - front) > CONNECTOR_TOLERANCE_MM:
            differences.append(f"{attach_id} opening at x = {model[0]:.3f} mm, board file {front:.3f} mm")
        if centre is not None and abs(model[1] - centre) > CONNECTOR_TOLERANCE_MM:
            differences.append(f"{attach_id} centre at y = {model[1]:.3f} mm, board file {centre:.3f} mm")
    return {
        "boardFile": rule["file"], "sha256": hashlib.sha256(data).hexdigest(), "headerPads": pad_count,
        "connectionPoints": len(points), "worstPadDistanceMm": round(worst_pad, 4),
        "mountingHoles": len(file_holes), "worstHoleDistanceMm": round(worst_hole, 4),
        "outlineMm": [round(size[0], 3), round(size[1], 3)], "connectors": connectors,
        "differences": differences, "passed": not differences,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--source-dir", required=True, help="folder with the downloaded board files or archives")
    parser.add_argument("--report", default=os.path.join(ROOT, REPORT))
    arguments = parser.parse_args()
    available = find_board_files(arguments.source_dir)
    boards = {}
    for component_id, rule in BOARDS.items():
        data = available.get(rule["file"].lower())
        if data is None:
            boards[component_id] = {"boardFile": rule["file"], "skipped": "board file not found in the source folder"}
            print(f"[board-files] {component_id}: SKIPPED ({rule['file']} not found)")
            continue
        boards[component_id] = check_board(component_id, rule, data)
        result = boards[component_id]
        print(f"[board-files] {component_id}: {'PASS' if result['passed'] else 'FAIL'} - {result['headerPads']} pads, "
              f"worst {result['worstPadDistanceMm']} mm, {result['mountingHoles']} holes")
        for difference in result["differences"]:
            print(f"    {difference}")
    checked = [result for result in boards.values() if "skipped" not in result]
    if not checked:
        print("[board-files] no board file found; nothing was compared and the report was left untouched")
        return 2
    report = {
        "schemaVersion": "1.0.0",
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "source": "official Arduino board files (EAGLE XML), supplied by the user and not part of this repository",
        "tolerancesMm": {"pad": PAD_TOLERANCE_MM, "hole": HOLE_TOLERANCE_MM, "connector": CONNECTOR_TOLERANCE_MM},
        "boards": boards,
        "boardsChecked": len(checked),
        "headerPadsChecked": sum(result["headerPads"] for result in checked),
        "passed": bool(checked) and all(result["passed"] for result in checked),
    }
    os.makedirs(os.path.dirname(arguments.report), exist_ok=True)
    with io.open(arguments.report, "w", encoding="utf-8", newline="\n") as handle:
        json.dump(report, handle, ensure_ascii=False, indent=2)
        handle.write("\n")
    print(f"[board-files] {report['boardsChecked']} board(s), {report['headerPadsChecked']} header pads: "
          f"{'PASS' if report['passed'] else 'FAIL'}")
    return 0 if report["passed"] else 1


if __name__ == "__main__":
    sys.exit(main())
