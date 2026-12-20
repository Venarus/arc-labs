"""Development boards.

Each board is described in its own mechanical frame (millimetres, origin at the lower-left PCB corner,
USB connector on the left unless noted) and then shifted so that the component origin is the centre of
the PCB outline (free-standing boards) or of the pin pattern (breadboard boards).

Header, mounting-hole and outline coordinates follow the published reference dimensions. Decorative
parts (ICs, passives, LEDs, buttons) sit where the official board file or drawing of each board shows
them; their bodies are simplified package shapes. Pin identifiers are the electrical nets; one net
may own several connection points (for example every GND contact).
"""
from __future__ import annotations

import math

from nlgen.geometry import circle_points, rounded_rect
from nlgen.materials import M

from . import pcb_parts as pp
from .common import (DECAL, HEADER_MATE, HEADER_PIN, HEADER_PLASTIC, SOCKET_HEIGHT, pin_header_down,
                     socket_header)

MIL = 0.0254
STANDING_Z = 1.6   # underside of a free-standing board above the bench (solder stubs below)
BREADBOARD_Z = 2.54


def _mil(x, y):
    return (x * MIL, y * MIL)


def _sockets(asm, part, zt, zb, first, step, entries, rows=1):
    """Female header row(s); ``entries`` is a list of (pin_id, connection_point_id) or None for decoration."""
    count = len(entries) // rows
    positions = socket_header(asm, part, first, count, step, [None] * len(entries), zt, rows=rows, stub_z=zb - 0.7)
    for (x, y), entry in zip(positions, entries):
        if entry is None:
            continue
        asm.pin(entry[0], (x, y, zt + SOCKET_HEIGHT), direction=(0.0, 0.0, 1.0), cp=entry[1],
                connector="header-socket-2.54", shape="square", size=(1.0,), length=6.0)
    return positions


def _pins_down(asm, part, zt, zb, positions, entries):
    """Male header under the board (breadboard insertion); entries are (pin_id, connection_point_id)."""
    pin_header_down(asm, part, positions, [None] * len(positions), zb, zt)
    for (x, y), (pin, cp) in zip(positions, entries):
        asm.pin(pin, (x, y, 0.0), direction=(0.0, 0.0, -1.0), cp=cp, connector="header-pin-0.64",
                shape="square", size=(HEADER_PIN,), length=HEADER_MATE)
    pp.pads(part, positions, zt, size=(1.7, 1.7))


ICSP_INFO = ("ICSP header exposed as connection points icsp_1..icsp_6 (1 MISO/CIPO, 2 +5V, 3 SCK, 4 MOSI/COPI, "
             "5 RESET, 6 GND); numbering and orientation read from the official pinout document")


def _icsp_header(asm, part, zt, positions, nets, dot=None):
    """2 x 3 ICSP header with male pins pointing up.

    ``positions`` maps the ICSP pin number to (x, y) in board millimetres and ``nets`` maps it to the
    electrical pin id. Numbering and orientation follow the official Arduino pinout documents:
    1 MISO/CIPO, 2 +5V, 3 SCK, 4 MOSI/COPI, 5 RESET, 6 GND. A silk dot marks pin 1: diagonally outside
    the pin-1 corner, or at ``dot`` = (x, y) where that spot is not free.
    """
    xs = [x for x, _y in positions.values()]
    ys = [y for _x, y in positions.values()]
    half_pitch = 1.27
    part.box2(M.BLACK, (min(xs) - half_pitch, min(ys) - half_pitch, zt),
              (max(xs) + half_pitch, max(ys) + half_pitch, zt + HEADER_PLASTIC))
    half = HEADER_PIN / 2.0
    for number, (x, y) in sorted(positions.items()):
        part.box2(M.GOLD, (x - half, y - half, zt), (x + half, y + half, zt + HEADER_PLASTIC + HEADER_MATE))
        asm.pin(nets[number], (x, y, zt + HEADER_PLASTIC), direction=(0.0, 0.0, 1.0), cp=f"icsp_{number}",
                connector="header-pin-0.64", shape="square", size=(HEADER_PIN,), length=HEADER_MATE)
    centre_x = (min(xs) + max(xs)) / 2.0
    centre_y = (min(ys) + max(ys)) / 2.0
    first_x, first_y = positions[1]
    dot_x = first_x + (2.1 if first_x > centre_x else -2.1)
    dot_y = first_y + (2.1 if first_y > centre_y else -2.1)
    if dot is not None:
        dot_x, dot_y = dot
    part.disc(M.SILK, (dot_x, dot_y, zt + DECAL), 0.45, segments=10)


def _dip_in_socket(asm, part, zt, x, y, count, length, label, rot=0.0):
    """Socketed DIP microcontroller drawn for realism (no connection points of its own)."""
    with asm.at((x, y, zt), rot=(0.0, 0.0, rot)):
        part.box(M.BLACK, (0.0, 0.0, 1.5), (length + 1.6, 10.2, 3.0))
        body_z = 3.5
        section = [(-3.4, body_z), (3.4, body_z), (3.6, body_z + 1.6), (3.3, body_z + 3.3), (-3.3, body_z + 3.3), (-3.6, body_z + 1.6)]
        part.prism(M.EPOXY, section, -length / 2.0, length / 2.0, axis="x", crease=0.0)
        half = count // 2
        for index in range(half):
            px = (index - (half - 1) / 2.0) * 2.54
            for side in (-1.0, 1.0):
                part.box(M.TIN, (px, side * 3.75, 4.2), (0.5, 0.3, 2.6))
        top = body_z + 3.3 + DECAL
        part.disc(M.RUBBER, (length / 2.0 - 1.0, 0.0, top), 0.8, segments=10)
        part.text(M.INK_LASER, label, 1.5, at=(0.0, 0.0, top))


def _module_antenna(asm, part, zt, x0, y0, length, width, can, label, antenna=6.0, pcb_mat=None):
    """Wi-Fi module: small PCB with shield can and a meander antenna at its +X end."""
    part.box2(pcb_mat or M.PCB_BLACK, (x0, y0, zt), (x0 + length, y0 + width, zt + 0.8))
    top = zt + 0.8
    pp.shield_can(asm, part, top, x0 + 0.8 + can[0] / 2.0, y0 + width / 2.0, can[0], can[1], can[2], label=label,
                  text_height=1.0)
    start = x0 + length - antenna + 0.6
    for index in range(5):
        y = y0 + 1.6 + index * (width - 3.2) / 4.0
        part.box(M.PAD, (start + (antenna - 1.4) / 2.0, y, top + 0.012), (antenna - 1.4, 0.5, 0.02))
    for index in range(4):
        y = y0 + 1.6 + (index + 0.5) * (width - 3.2) / 4.0
        x = start if index % 2 == 0 else start + antenna - 1.4
        part.box(M.PAD, (x, y, top + 0.012), (0.5, (width - 3.2) / 4.0 + 0.5, 0.02))


# --------------------------------------------------------------------------- Arduino boards
# Outline, mounting holes, header pads, connectors and the position of every drawn part of the five
# Arduino boards were read from the board files Arduino publishes on each product page
# (UNO-TH_Rev3e, MEGA2560_Rev3e, Leonardo_Rev3d, NanoV3.3 and Micro_Rev1j). Only positions were taken
# over: every shape is generated by the helpers of this library. Coordinates are board millimetres with
# the USB connector on the left; small parts are listed as (kind, x, y, angle[, "b" = solder side]).
UNO_HOLES = [(13.97, 2.54), (15.24, 50.8), (66.04, 7.62), (66.04, 35.56)]
MEGA_HOLES = UNO_HOLES + [(90.17, 50.8), (96.52, 2.54)]
UNO_ICSP = {1: (63.627, 30.48), 2: (66.167, 30.48), 3: (63.627, 27.94), 4: (66.167, 27.94),
            5: (63.627, 25.4), 6: (66.167, 25.4)}
RESET_NOTE = "Mikrodenetleyiciyi sıfırlar (RESET hattını toprağa çeker)."

UNO_PARTS = [
    ("can", 18.41, 9.14, 90), ("can", 25.53, 9.14, 90), ("sot223", 7.75, 17.40, 90), ("sot23", 8.13, 26.52, 90),
    ("sot23_5", 21.97, 15.24, 90), ("msop8", 19.05, 20.32, 90), ("resonator", 41.27, 24.89, 0),
    ("smb", 21.59, 2.79, 0), ("fuse", 4.07, 26.55, 90), ("d1206", 13.08, 46.23, 90), ("d1206", 59.44, 27.94, 90),
    ("rn", 12.83, 36.83, 90), ("rn", 27.94, 23.88, 90), ("rn", 27.94, 39.37, 90), ("rn", 58.42, 33.78, 90),
    ("l0805", 7.62, 45.09, 0), ("l0805", 39.12, 8.13, 0), ("v0603", 12.70, 33.66, 0), ("v0603", 12.70, 39.37, 0),
    ("c0603", 12.07, 29.84, 0), ("c0603", 12.70, 41.90, 0), ("c0603", 16.01, 29.59, 0), ("c0603", 18.42, 15.37, 90),
    ("c0603", 22.22, 29.60, 0), ("c0603", 25.52, 15.36, 90), ("c0603", 27.94, 29.85, 0), ("c0603", 27.94, 31.50, 0),
    ("c0603", 27.94, 44.44, 0), ("c0603", 44.33, 10.54, 0), ("c0603", 45.72, 22.87, 0), ("r0603", 19.05, 29.59, 0),
    ("r0603", 41.27, 22.73, 0),
]
MEGA_PARTS = [
    ("can", 18.44, 9.16, 90), ("can", 25.55, 9.16, 90), ("sot223", 8.66, 17.79, 90), ("sot23", 9.17, 25.90, 90),
    ("sot23_5", 27.97, 25.18, 0), ("msop8", 18.44, 21.35, 90), ("resonator", 38.38, 14.62, 90),
    ("smb", 21.62, 2.81, 0), ("fuse", 4.47, 26.69, 90), ("d1206", 13.11, 46.24, 90), ("d1206", 35.59, 14.62, 90),
    ("rn", 12.09, 37.10, 90), ("rn", 18.44, 16.52, 90), ("rn", 27.97, 31.13, 90), ("rn", 27.97, 39.38, 90),
    ("rn", 80.67, 36.84, 90), ("l0805", 11.99, 41.52, 0), ("l0805", 41.71, 37.74, 90), ("v0603", 12.09, 34.30, 0),
    ("v0603", 12.09, 39.69, 0), ("c0603", 12.09, 29.34, 0), ("c0603", 12.09, 31.00, 0), ("c0603", 14.38, 17.67, 90),
    ("c0603", 15.27, 29.34, 0), ("c0603", 15.35, 37.22, 0), ("c0603", 21.61, 29.35, 0), ("c0603", 21.62, 17.15, 0),
    ("c0603", 24.79, 29.35, 0), ("c0603", 27.96, 18.31, 0), ("c0603", 27.96, 21.61, 0), ("c0603", 27.96, 44.47, 0),
    ("c0603", 33.56, 14.62, 90), ("c0603", 38.63, 7.13, 0), ("c0603", 40.07, 30.43, 0), ("c0603", 43.67, 36.89, 90),
    ("c0603", 59.05, 39.39, 0), ("r0603", 18.44, 29.35, 0), ("r0603", 40.54, 14.62, 90),
]
LEONARDO_PARTS = [
    ("sot223", 16.51, 17.14, 90), ("sot23", 17.78, 28.55, 90), ("sot23_5", 24.77, 17.14, 90),
    ("msop8", 20.95, 34.29, 0), ("xtal", 48.90, 28.57, 90), ("smb", 21.59, 7.62, 90), ("fuse", 12.69, 43.82, 0),
    ("tan_b", 12.70, 28.57, 0), ("tan_b", 17.78, 7.62, 90), ("tan_b", 25.40, 7.62, 90), ("d1206", 58.93, 26.67, 90),
    ("rn", 12.70, 24.77, 90), ("rn", 12.70, 37.47, 90), ("rn", 30.48, 18.41, 90), ("l0805", 12.70, 32.38, 0),
    ("l0805", 55.24, 26.67, 90), ("v0603", 12.70, 34.29, 0), ("v0603", 12.70, 40.64, 0), ("c0603", 22.86, 30.49, 0),
    ("c0603", 22.86, 38.35, 0), ("c0603", 24.76, 14.61, 0), ("c0603", 24.77, 19.68, 0), ("c0603", 39.24, 10.42, 0),
    ("c0603", 48.26, 31.76, 0), ("c0603", 51.43, 26.67, 90), ("c0603", 53.33, 26.67, 90), ("c0603", 55.07, 10.46, 0),
    ("c0603", 57.15, 16.52, 0), ("c0603", 57.15, 18.03, 0), ("c0603", 57.16, 26.67, 90), ("r0603", 19.05, 38.35, 0),
    ("r0603", 48.26, 25.40, 0),
]
NANO_PARTS = [
    ("sot223", 33.15, 6.48, 270, "b"), ("smp", 28.57, 12.32, 90, "b"), ("tan_a", 2.54, 6.22, 90, "b"),
    ("tan_a", 32.92, 11.15, 0, "b"), ("rn", 23.62, 5.79, 90, "b"), ("rn", 23.62, 12.19, 90, "b"),
    ("c0603", 4.58, 9.01, 90, "b"), ("c0603", 7.04, 3.03, 0, "b"), ("c0603", 16.82, 6.05, 0, "b"),
    ("c0603", 19.86, 6.12, 0, "b"), ("c0603", 28.58, 3.56, 0, "b"), ("c0603", 29.65, 9.28, 0, "b"),
    ("c0603", 31.29, 13.84, 0, "b"), ("r0603", 2.07, 4.50, 0, "b"), ("resonator", 20.85, 13.21, 135),
]
MICRO_PARTS = [
    ("sot223", 34.16, 10.29, 180, "b"), ("sot23", 30.48, 4.41, 90, "b"), ("sot23", 37.72, 4.42, 270, "b"),
    ("sot23_5", 4.70, 4.57, 90, "b"), ("fuse", 13.08, 12.57, 0, "b"), ("tan_b", 4.95, 13.59, 0, "b"),
    ("d1206", 42.29, 10.92, 0, "b"), ("rn", 11.43, 8.89, 90, "b"), ("v0603", 6.22, 7.75, 90, "b"),
    ("v0603", 7.87, 7.75, 90, "b"), ("c0402", 1.02, 8.89, 90, "b"), ("c0402", 9.27, 3.56, 0, "b"),
    ("c0402", 22.23, 4.83, 45, "b"), ("c0402", 27.18, 7.37, 90, "b"), ("c0402", 28.45, 9.84, 90, "b"),
    ("c0402", 37.85, 6.99, 90, "b"), ("c0402", 40.64, 8.00, 0, "b"), ("r0402", 4.32, 8.89, 90, "b"),
    ("r0402", 26.16, 7.37, 90, "b"), ("r0402", 38.94, 6.99, 90, "b"), ("xtal", 29.84, 13.46, 0),
    ("tan_b", 33.40, 5.21, 0), ("l0805", 30.48, 2.92, 0), ("c0402", 28.45, 5.21, 90), ("c0402", 29.72, 11.18, 90),
    ("c0402", 30.23, 5.21, 90), ("c0402", 32.38, 14.22, 90), ("r0402", 13.97, 5.72, 90), ("r0402", 13.97, 12.07, 90),
    ("r0402", 33.40, 2.92, 0), ("r0402", 33.66, 10.80, 0), ("r0402", 35.56, 10.80, 0),
]

# Body length, width, height and material of the two-terminal chip parts drawn by ``_small_part``.
CHIP_PARTS = {
    "c0603": (1.6, 0.8, 0.8, M.MLCC), "r0603": (1.6, 0.8, 0.45, M.BLACK), "v0603": (1.6, 0.8, 0.6, M.GREY_DARK),
    "c0402": (1.0, 0.5, 0.5, M.MLCC), "r0402": (1.0, 0.5, 0.35, M.BLACK), "l0805": (2.0, 1.25, 0.9, M.FERRITE),
    "d1206": (3.2, 1.6, 1.1, M.EPOXY), "smb": (4.3, 3.6, 2.2, M.EPOXY), "smp": (3.6, 2.2, 1.0, M.EPOXY),
    "fuse": (4.5, 3.2, 0.8, M.GREY_DARK), "resonator": (3.2, 1.3, 0.9, M.GREY), "xtal": (3.2, 2.5, 0.8, M.STEEL),
}


def _arc(cx, cy, radius, start_deg, end_deg, steps=4):
    points = []
    for k in range(steps + 1):
        angle = math.radians(start_deg + (end_deg - start_deg) * k / steps)
        points.append((cx + radius * math.cos(angle), cy + radius * math.sin(angle)))
    return points


def _uno_outline(length):
    """Counter-clockwise outline of the Uno form factor (Uno and Leonardo 68.58 mm, Mega 101.6 mm long).

    The end opposite the USB connector projects 2.54 mm between y = 5.08 and y = 37.846 with 45 degree
    flanks; three corners have a 1 mm radius and the upper far corner is chamfered by 1.524 mm.
    """
    step = length - 2.54
    return (_arc(1.0, 1.0, 1.0, 180.0, 270.0) + _arc(step - 1.0, 1.0, 1.0, 270.0, 360.0)
            + [(step, 2.54), (length, 5.08), (length, 37.846), (step, 40.386), (step, 51.816), (step - 1.524, 53.34)]
            + _arc(1.0, 52.34, 1.0, 90.0, 180.0))


def _small_part(asm, part, kind, z, x, y, angle):
    if kind in CHIP_PARTS:
        length, width, height, body = CHIP_PARTS[kind]
        pp.smd_passive(asm, part, z, x, y, angle, size=(length, width, height), body=body)
    elif kind == "rn":                                   # 4 x 0603 resistor array, terminals on the long sides
        with asm.at((x, y, z), rot=(0.0, 0.0, angle)):
            part.box(M.TIN, (0.0, 0.0, 0.2), (2.9, 1.7, 0.4))
            part.box(M.BLACK, (0.0, 0.0, 0.3), (3.2, 1.2, 0.6))
    elif kind == "can":
        pp.smd_cap_can(part, z, x, y, 6.3, 5.6)
    elif kind == "sot223":
        pp.regulator_sot223(asm, part, z, x, y, rot=angle)
    elif kind == "sot23":
        pp.sot23(asm, part, z, x, y, rot=angle)
    elif kind == "sot23_5":
        pp.chip_ic(asm, part, z, x, y, 2.9, 1.6, 1.1, rot=angle, leads="soic", dot=False)
    elif kind == "msop8":
        pp.chip_ic(asm, part, z, x, y, 3.0, 3.0, 0.9, rot=angle, leads="soic")
    elif kind == "tan_b":
        pp.tantalum_smd(asm, part, z, x, y, rot=angle)
    elif kind == "tan_a":
        pp.tantalum_smd(asm, part, z, x, y, rot=angle, size=(3.2, 1.6, 1.6))
    else:
        raise ValueError(f"unknown small part kind: {kind}")


def _underside(asm, x, y, zb, angle=0.0):
    """Frame of a part soldered to the underside: local +Z points down, local +Y keeps its direction."""
    return asm.at((x, y, zb), rot=(0.0, 180.0, angle))


def _small_parts(asm, part, zt, zb, table):
    """Decorative SMD parts of a board from a (kind, x, y, angle[, "b"]) table."""
    for kind, x, y, angle, *side in table:
        if side and side[0] == "b":
            with _underside(asm, x, y, zb, angle):
                _small_part(asm, part, kind, 0.0, 0.0, 0.0, 0.0)
        else:
            _small_part(asm, part, kind, zt, x, y, angle)


def _leds(asm, zt, entries, label_dx=2.0):
    """Indicator LEDs: (name, x, y, material, colour, role, pin[, options]); a silk label sits beside each.

    Options: ``rot`` (degrees), ``active_low``, ``driver`` and ``activity_of`` as in ``pcb_parts.led_smd``,
    ``label`` (text, empty for none).
    """
    for name, x, y, material, colour, role, pin, *rest in entries:
        options = rest[0] if rest else {}
        pp.led_smd(asm, name, zt, x, y, rot=options.get("rot", 0.0), material=material, role=role, pin=pin,
                   colour=colour, active_low=options.get("active_low", False), driver=options.get("driver"),
                   activity_of=options.get("activity_of"))
        label = options.get("label", name.upper())
        if label:
            pp.silk(asm.part(), label, 0.7, x + label_dx, y, zt, anchor="l" if label_dx > 0 else "r")


def _uno_headers(asm, part, zt, zb, sda_pin, scl_pin):
    high = [(scl_pin, "scl"), (sda_pin, "sda"), ("aref", "header"), ("gnd", "digital"), ("d13", "header"),
            ("d12", "header"), ("d11", "header"), ("d10", "header"), ("d9", "header"), ("d8", "header")]
    low = [(f"d{k}", "header") for k in range(7, -1, -1)]
    power = [("nc", "header"), ("ioref", "header"), ("reset", "header"), ("3v3", "header"), ("5v", "header"),
             ("gnd", "power1"), ("gnd", "power2"), ("vin", "header")]
    analog = [(f"a{k}", "header") for k in range(6)]
    _sockets(asm, part, zt, zb, _mil(740, 2000), (2.54, 0.0), high)
    _sockets(asm, part, zt, zb, _mil(1800, 2000), (2.54, 0.0), low)
    _sockets(asm, part, zt, zb, _mil(1100, 100), (2.54, 0.0), power)
    _sockets(asm, part, zt, zb, _mil(2000, 100), (2.54, 0.0), analog)
    labels_top = ["SCL", "SDA", "AREF", "GND", "13", "12", "~11", "~10", "~9", "8"]
    for index, label in enumerate(labels_top):
        pp.silk(part, label, 0.8, (740 + 100 * index) * MIL, 2000 * MIL - 2.6, zt, rot=90.0, anchor="r")
    for index, label in enumerate(["7", "~6", "~5", "4", "~3", "2", "TX1", "RX0"]):
        pp.silk(part, label, 0.8, (1800 + 100 * index) * MIL, 2000 * MIL - 2.6, zt, rot=90.0, anchor="r")
    for index, label in enumerate(["", "IOREF", "RESET", "3.3V", "5V", "GND", "GND", "VIN"]):
        pp.silk(part, label, 0.8, (1100 + 100 * index) * MIL, 100 * MIL + 2.6, zt, rot=90.0, anchor="l")
    for index in range(6):
        pp.silk(part, f"A{index}", 0.8, (2000 + 100 * index) * MIL, 100 * MIL + 2.6, zt, rot=90.0, anchor="l")


def _uno_board(part, length, holes):
    """Substrate of an Uno form factor board standing on its solder joints; returns (top, underside)."""
    zb = STANDING_Z
    zt = pp.pcb(part, _uno_outline(length), zb, M.PCB_TEAL, holes=[(x, y, 3.2) for x, y in holes])
    return zt, zb


def _usb_bridge_block(asm, part, zt, mcu_x, mcu_y, crystal_x, crystal_y):
    """ATmega16U2 USB bridge of the Uno and the Mega with its crystal, programming header and JP2 pads."""
    pp.chip_ic(asm, part, zt, mcu_x, mcu_y, 5.0, 5.0, 0.9, label="16U2", leads="qfn", text_height=0.8)
    pp.crystal(asm, part, zt, crystal_x, crystal_y)
    pp.jumper_header(asm, part, zt, 18.288, 46.228, columns=3, rows=2)
    pp.pads(part, [(x, y) for x in (18.288, 20.828) for y in (39.878, 42.418)], zt, size=(1.5, 1.5))


def arduino_uno(asm):
    """Arduino Uno R3 (UNO-TH_Rev3e): USB-B and DC jack on the left, digital headers along +Y."""
    part = asm.part()
    with asm.at((-34.29, -26.67, 0.0)):
        zt, zb = _uno_board(part, 68.58, UNO_HOLES)
        _uno_headers(asm, part, zt, zb, sda_pin="a4", scl_pin="a5")
        _icsp_header(asm, part, zt, UNO_ICSP, {1: "d12", 2: "5v", 3: "d13", 4: "d11", 5: "reset", 6: "gnd"})
        pp.silk(part, "ICSP", 0.8, 64.9, 33.1, zt)
        pp.usb_b(asm, part, zt, -6.34, 38.1)
        pp.barrel_jack(asm, part, zt, -1.8, 7.8)
        _dip_in_socket(asm, part, zt, 46.355, 16.383, 28, 34.8, "ATMEGA328P-PU")
        _usb_bridge_block(asm, part, zt, 19.94, 34.67, 18.92, 26.16)
        pp.tact_smd(asm, "reset", zt, 6.35, 49.4, size=(6.0, 3.6), cap=M.RED, parameter="resetPressed",
                    note_tr=RESET_NOTE)
        _small_parts(asm, part, zt, zb, UNO_PARTS)
        bridge = {"driver": "usb-bridge"}
        _leds(asm, zt, [("l", 27.94, 42.16, M.LED_SMD_AMBER, "amber", "pin-state", "d13"),
                        ("tx", 27.94, 36.58, M.LED_SMD_AMBER, "amber", "serial-tx", None, dict(bridge, activity_of="d1")),
                        ("rx", 27.94, 34.29, M.LED_SMD_AMBER, "amber", "serial-rx", None, dict(bridge, activity_of="d0")),
                        ("on", 58.42, 36.58, M.LED_SMD_GREEN, "green", "power", "5v")], label_dx=-2.0)
        pp.silk(part, "UNO R3", 3.2, 46.0, 36.0, zt)
        pp.silk(part, "DIGITAL (PWM~)", 0.9, 44.0, 44.4, zt)
        pp.silk(part, "POWER", 0.9, 35.6, 9.2, zt)
        pp.silk(part, "ANALOG IN", 0.9, 57.2, 9.2, zt)
    asm.info["board"] = {"mcu": "ATmega328P-PU", "usbBridge": "ATmega16U2", "pcbMm": [68.58, 53.34, 1.6],
                         "boardFile": "UNO-TH_Rev3e", "icspHeader": ICSP_INFO,
                         "icsp1Header": "ATmega16U2 programming header: drawn only, no connection points"}


def arduino_leonardo(asm):
    """Arduino Leonardo (Leonardo_Rev3d): Uno outline and headers, Micro-B USB, ATmega32U4 in TQFP-44."""
    part = asm.part()
    with asm.at((-34.29, -26.67, 0.0)):
        zt, zb = _uno_board(part, 68.58, UNO_HOLES)
        _uno_headers(asm, part, zt, zb, sda_pin="d2", scl_pin="d3")
        _icsp_header(asm, part, zt, UNO_ICSP, {1: "miso", 2: "5v", 3: "sck", 4: "mosi", 5: "reset", 6: "gnd"})
        pp.silk(part, "ICSP", 0.8, 64.9, 33.1, zt)
        pp.usb_small(asm, part, zt, -0.84, 38.1, kind="micro")
        pp.barrel_jack(asm, part, zt, -1.8, 7.8)
        pp.chip_ic(asm, part, zt, 46.99, 16.51, 10.0, 10.0, 1.0, rot=90.0, label=("ATMEGA", "32U4"), leads="qfp")
        pp.tact_smd(asm, "reset", zt, 6.35, 49.4, size=(6.0, 3.6), cap=M.RED, parameter="resetPressed",
                    note_tr=RESET_NOTE)
        _small_parts(asm, part, zt, zb, LEONARDO_PARTS)
        firmware = {"driver": "mcu", "active_low": True}
        _leds(asm, zt, [("on", 4.445, 16.51, M.LED_SMD_GREEN, "green", "power", "5v"),
                        ("l", 4.445, 20.32, M.LED_SMD_AMBER, "amber", "pin-state", "d13"),
                        ("tx", 4.445, 24.13, M.LED_SMD_AMBER, "amber", "serial-tx", None, firmware),
                        ("rx", 4.445, 27.94, M.LED_SMD_AMBER, "amber", "serial-rx", None, firmware)])
        pp.silk(part, "LEONARDO", 3.2, 46.0, 36.0, zt)
        pp.silk(part, "DIGITAL (PWM~)", 0.9, 44.0, 44.4, zt)
        pp.silk(part, "POWER", 0.9, 36.8, 9.2, zt)
        pp.silk(part, "ANALOG IN", 0.9, 57.2, 9.2, zt)
    asm.info["board"] = {"mcu": "ATmega32U4 (TQFP-44)", "usbBridge": "native USB", "pcbMm": [68.58, 53.34, 1.6],
                         "boardFile": "Leonardo_Rev3d", "icspHeader": ICSP_INFO}


def arduino_mega(asm):
    """Arduino Mega 2560 R3 (MEGA2560_Rev3e): Uno shield area on the left, 2 x 18 header at the far end.

    The double row spans y = 7.62 mm (GND pair) to y = 50.80 mm (5 V pair); the column 2.54 mm further
    inboard carries the even pins D22 ... D52 and the column beside the board edge the odd pins.
    """
    part = asm.part()
    with asm.at((-50.8, -26.67, 0.0)):
        zt, zb = _uno_board(part, 101.6, MEGA_HOLES)
        _uno_headers(asm, part, zt, zb, sda_pin="d20", scl_pin="d21")
        # Uno-style analog header is 6 pins; the Mega continues with A6-A15 and D14-D21.
        _sockets(asm, part, zt, zb, _mil(2600, 100), (2.54, 0.0), [("a6", "header"), ("a7", "header")])
        _sockets(asm, part, zt, zb, _mil(2900, 100), (2.54, 0.0), [(f"a{k}", "header") for k in range(8, 16)])
        _sockets(asm, part, zt, zb, _mil(2700, 2000), (2.54, 0.0), [(f"d{k}", "header") for k in range(14, 22)])
        even = [("gnd", "xio1")] + [(f"d{k}", "header") for k in range(52, 20, -2)] + [("5v", "xio1")]
        odd = [("gnd", "xio2")] + [(f"d{k}", "header") for k in range(53, 21, -2)] + [("5v", "xio2")]
        _sockets(asm, part, zt, zb, _mil(3700, 300), (0.0, 2.54), even + odd, rows=2)
        for index, label in enumerate(["A6", "A7"]):
            pp.silk(part, label, 0.8, (2600 + 100 * index) * MIL, 100 * MIL + 2.6, zt, rot=90.0, anchor="l")
        for index in range(8):
            pp.silk(part, f"A{index + 8}", 0.8, (2900 + 100 * index) * MIL, 100 * MIL + 2.6, zt, rot=90.0, anchor="l")
            pp.silk(part, str(14 + index), 0.8, (2700 + 100 * index) * MIL, 2000 * MIL - 2.6, zt, rot=90.0, anchor="r")
        # no "5V" label beside the top pair: the mounting hole at (90.17, 50.8) occupies that spot
        for index, label in enumerate(["GND", "52", "", "48", "", "44", "", "40", "", "36", "", "32", "", "28", "", "24", "22", ""]):
            if label:
                pp.silk(part, label, 0.75, 3700 * MIL - 1.9, (300 + 100 * index) * MIL, zt, anchor="r")
        _icsp_header(asm, part, zt, UNO_ICSP, {1: "d50", 2: "5v", 3: "d52", 4: "d51", 5: "reset", 6: "gnd"})
        pp.silk(part, "ICSP", 0.8, 64.9, 33.1, zt)
        pp.usb_b(asm, part, zt, -6.34, 38.1)
        pp.barrel_jack(asm, part, zt, -1.8, 7.8)
        pp.chip_ic(asm, part, zt, 50.83, 28.36, 14.0, 14.0, 1.2, rot=270.0, label=("ATMEGA", "2560"), leads="qfp",
                   text_height=1.4)
        _usb_bridge_block(asm, part, zt, 19.96, 34.81, 18.44, 26.05)
        pp.tact_smd(asm, "reset", zt, 6.25, 48.78, size=(6.0, 3.6), cap=M.RED, parameter="resetPressed",
                    note_tr=RESET_NOTE)
        _small_parts(asm, part, zt, zb, MEGA_PARTS)
        bridge = {"driver": "usb-bridge"}
        _leds(asm, zt, [("l", 27.97, 42.18, M.LED_SMD_AMBER, "amber", "pin-state", "d13"),
                        ("tx", 27.97, 36.59, M.LED_SMD_AMBER, "amber", "serial-tx", None, dict(bridge, activity_of="d1")),
                        ("rx", 27.97, 34.3, M.LED_SMD_AMBER, "amber", "serial-rx", None, dict(bridge, activity_of="d0")),
                        ("on", 76.23, 36.84, M.LED_SMD_GREEN, "green", "power", "5v")], label_dx=-2.0)
        pp.silk(part, "MEGA 2560", 3.2, 66.0, 43.0, zt)
    asm.info["board"] = {"mcu": "ATmega2560 (TQFP-100)", "usbBridge": "ATmega16U2", "pcbMm": [101.6, 53.34, 1.6],
                         "boardFile": "MEGA2560_Rev3e", "icspHeader": ICSP_INFO,
                         "doubleRowHeader": "2 x 18, y = 7.62 mm (GND, GND) to 50.80 mm (5V, 5V); even pins on the "
                                            "inboard column",
                         "icsp1Header": "ATmega16U2 programming header: drawn only, no connection points"}


# --------------------------------------------------------------------------- breadboard boards
def _dual_row_board(asm, length, width, mask, thickness, holes, rows, hole_rings=True):
    """PCB on two downward pin rows. ``rows`` = [(y, [(x, pin, cp), ...]), ...] in board coordinates."""
    part = asm.part()
    zb = BREADBOARD_Z
    outline = [(0.0, 0.0), (length, 0.0), (length, width), (0.0, width)]
    zt = pp.pcb(part, outline, zb, mask, thickness=thickness, holes=holes, hole_rings=hole_rings)
    for y, entries in rows:
        positions = [(x, y) for x, _pin, _cp in entries]
        _pins_down(asm, part, zt, zb, positions, [(pin, cp) for _x, pin, cp in entries])
    return part, zt, zb


def arduino_nano(asm):
    """Arduino Nano (NanoV3.3): Mini-B USB on the left, D13 row at -Y; FT232RL and regulator underneath."""
    length, width = 43.18, 17.78
    bottom = ["d13", "3v3", "aref", "a0", "a1", "a2", "a3", "a4", "a5", "a6", "a7", "5v", "reset", "gnd", "vin"]
    top = ["d12", "d11", "d10", "d9", "d8", "d7", "d6", "d5", "d4", "d3", "d2", "gnd", "reset", "d0", "d1"]
    with asm.at((-length / 2.0, -width / 2.0, 0.0)):
        holes = [(x, y, 1.65) for x in (1.27, length - 1.27) for y in (1.27, width - 1.27)]
        rows = [(1.27, [(3.81 + 2.54 * k, pin, "row_a") for k, pin in enumerate(bottom)]),
                (width - 1.27, [(3.81 + 2.54 * k, pin, "row_b") for k, pin in enumerate(top)])]
        part, zt, zb = _dual_row_board(asm, length, width, M.PCB_BLUE, 1.6, holes, rows, hole_rings=False)
        pp.usb_small(asm, part, zt, -1.83, 8.88, kind="mini")
        pp.chip_ic(asm, part, zt, 15.49, 8.84, 5.0, 5.0, 0.9, rot=135.0, label="328P", leads="qfn", text_height=0.8)
        pp.tact_smd(asm, "reset", zt, 24.51, 8.93, rot=90.0, size=(3.6, 2.5), cap=M.WHITE, parameter="resetPressed",
                    note_tr="Mikrodenetleyiciyi sıfırlar.")
        _icsp_header(asm, part, zt,
                     {1: (41.808, 6.35), 2: (39.268, 6.35), 3: (41.808, 8.89), 4: (39.268, 8.89),
                      5: (41.808, 11.43), 6: (39.268, 11.43)},
                     {1: "d12", 2: "5v", 3: "d13", 4: "d11", 5: "reset", 6: "gnd"}, dot=(41.808, 4.25))
        with _underside(asm, 10.38, 8.86, zb):
            pp.chip_ic(asm, part, 0.0, 0.0, 0.0, 10.2, 5.3, 1.75, label="FT232RL", leads="soic", text_height=0.9)
        _small_parts(asm, part, zt, zb, NANO_PARTS)
        bridge = {"driver": "usb-bridge"}
        _leds(asm, zt, [("l", 28.956, 4.318, M.LED_SMD_AMBER, "amber", "pin-state", "d13"),
                        ("pwr", 28.956, 7.366, M.LED_SMD_GREEN, "green", "power", "5v"),
                        ("rx", 28.956, 10.414, M.LED_SMD_AMBER, "red", "serial-rx", None, dict(bridge, activity_of="d0")),
                        ("tx", 28.956, 13.462, M.LED_SMD_GREEN, "green", "serial-tx", None, dict(bridge, activity_of="d1"))],
              label_dx=-1.4)
        for k, label in enumerate(["D13", "3V3", "REF", "A0", "A1", "A2", "A3", "A4", "A5", "A6", "A7", "5V", "RST", "GND", "VIN"]):
            pp.silk(part, label, 0.6, 3.81 + 2.54 * k, 2.9, zt, rot=90.0, anchor="l")
        for k, label in enumerate(["D12", "D11", "D10", "D9", "D8", "D7", "D6", "D5", "D4", "D3", "D2", "GND", "RST", "RX0", "TX1"]):
            pp.silk(part, label, 0.6, 3.81 + 2.54 * k, width - 2.9, zt, rot=90.0, anchor="r")
    asm.info["board"] = {"mcu": "ATmega328P-MU (VQFN-32)", "usbBridge": "FT232RL (underside)",
                         "pcbMm": [length, width, 1.6], "rowSpacingMm": 15.24, "boardFile": "NanoV3.3",
                         "icspHeader": ICSP_INFO}


def arduino_micro(asm):
    """Arduino Micro (Micro_Rev1j): Micro-B USB on the left, D13 row at -Y, MISO/SCK and SS/MOSI at the far end.

    The board file is drawn with the USB connector at the bottom; it is turned here so that a point
    (x, y) of the file lies at (y, 17.78 - x).
    """
    length, width = 48.26, 17.78
    bottom = ["d13", "3v3", "aref", "a0", "a1", "a2", "a3", "a4", "a5", "nc1", "nc2", "5v", "reset", "gnd", "vin", "miso", "sck"]
    top = ["d12", "d11", "d10", "d9", "d8", "d7", "d6", "d5", "d4", "d3", "d2", "gnd", "reset", "d0", "d1", "ss", "mosi"]
    with asm.at((-length / 2.0, -width / 2.0, 0.0)):
        holes = [(x, y, 1.2) for x in (1.27, length - 1.27) for y in (1.27, width - 1.27)]
        rows = [(1.27, [(3.81 + 2.54 * k, pin, "row_a") for k, pin in enumerate(bottom)]),
                (width - 1.27, [(3.81 + 2.54 * k, pin, "row_b") for k, pin in enumerate(top)])]
        part, zt, zb = _dual_row_board(asm, length, width, M.PCB_TEAL, 1.6, holes, rows)
        pp.usb_small(asm, part, zt, -0.84, width / 2.0, kind="micro")
        pp.chip_ic(asm, part, zt, 21.59, 8.89, 7.0, 7.0, 0.9, rot=45.0, label=("MEGA", "32U4"), leads="qfn")
        pp.tact_smd(asm, "reset", zt, 43.1, 11.56, size=(6.0, 3.6), cap=M.WHITE, parameter="resetPressed",
                    note_tr="Mikrodenetleyiciyi sıfırlar.")
        _icsp_header(asm, part, zt,
                     {1: (40.64, 3.81), 2: (40.64, 6.35), 3: (43.18, 3.81), 4: (43.18, 6.35),
                      5: (45.72, 3.81), 6: (45.72, 6.35)},
                     {1: "miso", 2: "5v", 3: "sck", 4: "mosi", 5: "reset", 6: "gnd"}, dot=(38.5, 3.81))
        _small_parts(asm, part, zt, zb, MICRO_PARTS)
        upright = {"rot": 90.0, "label": ""}
        firmware = dict(upright, driver="mcu")
        _leds(asm, zt, [("l", 13.97, 8.89, M.LED_SMD_GREEN, "green", "pin-state", "d13", dict(upright, label="L")),
                        ("tx", 33.655, 13.208, M.LED_SMD_AMBER, "amber", "serial-tx", None, firmware),
                        ("rx", 35.56, 13.208, M.LED_SMD_AMBER, "amber", "serial-rx", "ss", firmware)], label_dx=-1.6)
        with _underside(asm, 2.921, 8.89, zb, 90.0):     # the blue power LED sits under the USB connector
            pp.led_smd(asm, "on", 0.0, 0.0, 0.0, material=M.LED_SMD_GREEN, role="power", pin="5v", colour="blue")
        for k, label in enumerate(["13", "3V", "REF", "A0", "A1", "A2", "A3", "A4", "A5", "", "", "5V", "RST", "GND", "VIN", "MI", "SCK"]):
            if label:
                pp.silk(part, label, 0.6, 3.81 + 2.54 * k, 2.9, zt, rot=90.0, anchor="l")
        for k, label in enumerate(["12", "11", "10", "9", "8", "7", "6", "5", "4", "3", "2", "GND", "RST", "RX", "TX", "SS", "MO"]):
            pp.silk(part, label, 0.6, 3.81 + 2.54 * k, width - 2.9, zt, rot=90.0, anchor="r")
    asm.info["board"] = {"mcu": "ATmega32U4 (QFN-44)", "usbBridge": "native USB", "pcbMm": [length, width, 1.6],
                         "rowSpacingMm": 15.24, "boardFile": "Micro_Rev1j", "icspHeader": ICSP_INFO,
                         "leds": "RX and TX are wired from the pin to GND (lit while HIGH); RX shares the SS / D17 pin; "
                                 "the power LED is on the underside"}


ESP32_J2 = ["3v3", "en", "gpio36", "gpio39", "gpio34", "gpio35", "gpio32", "gpio33", "gpio25", "gpio26", "gpio27",
            "gpio14", "gpio12", "gnd", "gpio13", "gpio9", "gpio10", "gpio11", "5v"]
ESP32_J3 = ["gnd", "gpio23", "gpio22", "gpio1", "gpio3", "gpio21", "gnd", "gpio19", "gpio18", "gpio5", "gpio17",
            "gpio16", "gpio4", "gpio0", "gpio2", "gpio15", "gpio8", "gpio7", "gpio6"]
ESP32_J2_LABELS = ["3V3", "EN", "VP", "VN", "34", "35", "32", "33", "25", "26", "27", "14", "12", "GND", "13", "D2", "D3", "CMD", "5V"]
ESP32_J3_LABELS = ["GND", "23", "22", "TX", "RX", "21", "GND", "19", "18", "5", "17", "16", "4", "0", "2", "15", "D1", "D0", "CLK"]


def esp32_devkitc(asm):
    """ESP32-DevKitC V4: USB on the left, antenna on the right; J2 is the far (+Y) row, pin 1 at the antenna end.

    Outline, header rows and the antenna overhang follow Espressif's dimension drawing
    (esp32_devkitc_v4_dimensions.pdf): PCB 48.26 x 27.94 mm, rows 25.40 mm apart, module 18.00 mm wide and
    overhanging the board end by 6.04 mm. The larger parts sit where the board photo of the user guide
    shows them (5 V power LED beside the EN button, CP2102 and regulator on the centre line).
    """
    length, width = 48.26, 27.94
    overhang = 6.04
    with asm.at((-length / 2.0, -width / 2.0, 0.0)):
        rows = [(width - 1.27, [(length - 1.27 - 2.54 * k, pin, f"j2_{k + 1}") for k, pin in enumerate(ESP32_J2)]),
                (1.27, [(length - 1.27 - 2.54 * k, pin, f"j3_{k + 1}") for k, pin in enumerate(ESP32_J3)])]
        part, zt, _zb = _dual_row_board(asm, length, width, M.PCB_BLACK, 1.6, [], rows)
        _module_antenna(asm, part, zt, length + overhang - 25.5, width / 2.0 - 9.0, 25.5, 18.0, (15.8, 15.6, 2.4),
                        ("ESP32", "WROOM-32E"))
        pp.usb_small(asm, part, zt, -1.0, width / 2.0, kind="micro")
        pp.chip_ic(asm, part, zt, 12.2, 14.0, 5.0, 5.0, 0.8, label="CP2102", leads="qfn", text_height=0.6)
        pp.regulator_sot223(asm, part, zt, 19.4, 13.9, rot=180.0)
        pp.tact_smd(asm, "en", zt, 3.7, 21.6, parameter="enPressed", note_tr="EN (sıfırlama) düğmesi.")
        pp.tact_smd(asm, "boot", zt, 3.7, 6.3, parameter="bootPressed", note_tr="BOOT (GPIO0) düğmesi.")
        pp.silk(part, "EN", 0.7, 7.4, 21.6, zt)
        pp.silk(part, "Boot", 0.7, 7.7, 6.3, zt)
        pp.led_smd(asm, "power", zt, 12.2, 22.0, material=M.LED_SMD_GREEN, role="power", pin="5v", colour="red")
        for x in (10.8, 18.8):
            pp.sot23(asm, part, zt, x, 6.6)
        for x, y in ((17.5, 21.9), (19.6, 21.9), (21.2, 19.9), (8.6, 19.0)):
            pp.smd_passive(asm, part, zt, x, y, 0.0, size=(1.6, 0.8, 0.6), body=M.MLCC)
        for k, label in enumerate(ESP32_J2_LABELS):
            pp.silk(part, label, 0.6, length - 1.27 - 2.54 * k, width - 3.1, zt, rot=90.0, anchor="r")
        for k, label in enumerate(ESP32_J3_LABELS):
            pp.silk(part, label, 0.6, length - 1.27 - 2.54 * k, 3.1, zt, rot=90.0, anchor="l")
    asm.info["board"] = {"mcu": "ESP32-D0WD-V3 (ESP32-WROOM-32E module)", "usbBridge": "CP2102N",
                         "pcbMm": [length, width, 1.6], "rowSpacingMm": 25.4, "antennaOverhangMm": overhang,
                         "overallLengthMm": round(length + overhang, 2)}


NODEMCU_LEFT = ["a0", "rsv1", "rsv2", "sd3", "sd2", "sd1", "cmd", "sd0", "clk", "gnd", "3v3", "en", "rst", "gnd", "vin"]
NODEMCU_RIGHT = ["d0", "d1", "d2", "d3", "d4", "3v3", "gnd", "d5", "d6", "d7", "d8", "rx", "tx", "gnd", "3v3"]


def nodemcu(asm):
    """NodeMCU DevKit v1.0 (ESP-12E): USB on the left, antenna on the right.

    J1 (A0 ... Vin) is the far (+Y) row and J2 (D0 ... 3V3) the near row, pin 1 of both at the antenna
    end, exactly as on sheet "IO CONN" of the open hardware design. Outline (25.40 x 48.26 mm), the four
    3.0 mm holes, the header rows and the larger parts follow the PCB print of that design; the ESP-12E
    module ends flush with the board.
    """
    length, width = 48.26, 25.4
    with asm.at((-length / 2.0, -width / 2.0, 0.0)):
        holes = [(x, y, 3.0) for x in (2.3, length - 2.3) for y in (2.3, width - 2.3)]
        rows = [(width - 1.27, [(41.91 - 2.54 * k, pin, f"j1_{k + 1}") for k, pin in enumerate(NODEMCU_LEFT)]),
                (1.27, [(41.91 - 2.54 * k, pin, f"j2_{k + 1}") for k, pin in enumerate(NODEMCU_RIGHT)])]
        part, zt, _zb = _dual_row_board(asm, length, width, M.PCB_BLACK, 1.6, holes, rows)
        _module_antenna(asm, part, zt, length - 24.0, width / 2.0 - 8.0, 24.0, 16.0, (15.0, 12.0, 2.4),
                        ("ESP-12E",), antenna=6.5)
        pp.usb_small(asm, part, zt, -1.0, width / 2.0, kind="micro")
        pp.chip_ic(asm, part, zt, 9.7, 11.5, 5.0, 5.0, 0.8, label="CP2102", leads="qfn", text_height=0.6)
        pp.regulator_sot223(asm, part, zt, 19.9, 11.4, rot=180.0)
        pp.tantalum_smd(asm, part, zt, 18.4, 17.0)
        pp.tact_smd(asm, "rst", zt, 3.07, 18.91, size=(4.0, 3.1), parameter="rstPressed",
                    note_tr="RST düğmesi; nRST hattını 470 Ω üzerinden toprağa çeker.")
        pp.tact_smd(asm, "flash", zt, 3.07, 6.49, size=(4.0, 3.1), parameter="flashPressed",
                    note_tr="FLASH düğmesi; GPIO0 (D3) hattını 470 Ω üzerinden toprağa çeker.")
        pp.silk(part, "RST", 0.7, 7.4, 18.9, zt)
        pp.silk(part, "FLASH", 0.7, 8.2, 6.5, zt)
        # LED1 sits between 3V3 (through 470 ohm) and GPIO16, so it is lit while D0 is LOW
        pp.led_smd(asm, "user", zt, 12.0, 16.8, material=M.LED_SMD_AMBER, role="pin-state", pin="d0", colour="blue",
                   active_low=True)
        for x in (18.2, 10.95):
            pp.sot23(asm, part, zt, x, 5.7, rot=90.0)
        pp.smd_passive(asm, part, zt, 9.7, 19.6, 0.0, size=(2.5, 1.3, 1.0), body=M.EPOXY)  # input Schottky diode
        for k in range(6):
            pp.smd_passive(asm, part, zt, 14.65, 5.6 + 2.9 * k, 90.0, size=(1.0, 0.5, 0.35), body=M.BLACK)
        for k, label in enumerate(["A0", "RSV", "RSV", "SD3", "SD2", "SD1", "CMD", "SD0", "CLK", "GND", "3V3", "EN", "RST", "GND", "Vin"]):
            pp.silk(part, label, 0.6, 41.91 - 2.54 * k, width - 2.9, zt, rot=90.0, anchor="r")
        for k, label in enumerate(["D0", "D1", "D2", "D3", "D4", "3V3", "GND", "D5", "D6", "D7", "D8", "RX", "TX", "GND", "3V3"]):
            pp.silk(part, label, 0.6, 41.91 - 2.54 * k, 2.9, zt, rot=90.0, anchor="l")
    asm.info["board"] = {"mcu": "ESP8266EX (ESP-12E module)", "usbBridge": "CP2102", "pcbMm": [length, width, 1.6],
                         "rowSpacingMm": 22.86, "headers": "J1 = A0 ... Vin, J2 = D0 ... 3V3, pin 1 at the antenna end",
                         "userLed": "LED1 (blue) between 3V3 and GPIO16/D0, active low"}


PICO_PINS = ["gp0", "gp1", "gnd", "gp2", "gp3", "gp4", "gp5", "gnd", "gp6", "gp7", "gp8", "gp9", "gnd", "gp10",
             "gp11", "gp12", "gp13", "gnd", "gp14", "gp15", "gp16", "gp17", "gnd", "gp18", "gp19", "gp20", "gp21",
             "gnd", "gp22", "run", "gp26", "gp27", "agnd", "gp28", "adc_vref", "3v3", "3v3_en", "gnd", "vsys", "vbus"]


def pico(asm, wireless=False):
    """Raspberry Pi Pico / Pico W with soldered header pins: USB on the left, pin 1 at the near-left corner.

    Outline (51 x 21 x 1 mm), pin rows (17.78 mm apart, 1.61 mm from the long edges), the four 2.1 mm
    holes, the 1.3 mm USB overhang and the debug contacts follow figure 3 of the datasheets. The larger
    parts sit where the board drawings show them: LED and BOOTSEL beside pins 1 and 2, the power supply
    beside pins 37 to 39, and on the Pico W the radio can in front of the antenna end.
    """
    length, width = 51.0, 21.0
    with asm.at((-length / 2.0, -width / 2.0, 0.0)):
        holes = [(x, y, 2.1) for x in (2.0, length - 2.0) for y in (4.8, width - 4.8)]
        near = [(1.37 + 2.54 * k, PICO_PINS[k], f"pin{k + 1}") for k in range(20)]
        far = [(1.37 + 2.54 * k, PICO_PINS[39 - k], f"pin{40 - k}") for k in range(20)]
        part, zt, _zb = _dual_row_board(asm, length, width, M.PCB_GREEN, 1.0, holes, [(1.61, near), (width - 1.61, far)])
        pp.usb_small(asm, part, zt, -1.3, width / 2.0, kind="micro")
        pp.led_smd(asm, "user", zt, 4.8, 4.8, rot=90.0, material=M.LED_SMD_GREEN, role="pin-state",
                   pin=None if wireless else "gp25_internal", colour="green")
        pp.silk(part, "LED", 0.6, 6.3, 4.8, zt, rot=90.0)
        pp.silk(part, "USB", 0.6, 6.3, width / 2.0, zt, rot=90.0)
        pp.tact_smd(asm, "bootsel", zt, 11.9, 6.9, size=(4.4, 3.3), cap=M.WHITE, parameter="bootselPressed",
                    note_tr="BOOTSEL düğmesi; açılışta basılı tutulursa USB yığın depolama kipine girer.")
        pp.silk(part, "BOOTSEL", 0.6, 11.9, 4.2, zt, rot=180.0)
        pp.smd_passive(asm, part, zt, 6.4, 16.5, 0.0, size=(3.2, 1.8, 1.1), body=M.EPOXY)  # input Schottky diode
        if wireless:
            mcu_x = 23.9
            pp.chip_ic(asm, part, zt, 10.9, 12.8, 3.0, 4.1, 0.8, leads="qfn", dot=False)        # buck-boost converter
            pp.smd_passive(asm, part, zt, 10.9, 16.5, 0.0, size=(2.4, 2.0, 1.0), body=M.FERRITE)
            pp.chip_ic(asm, part, zt, 16.7, 7.2, 2.1, 3.0, 0.6, leads="qfn", dot=False)         # flash
            pp.smd_passive(asm, part, zt, 30.3, 5.9, 90.0, size=(3.3, 2.4, 0.8), body=M.STEEL)  # crystal
            pp.shield_can(asm, part, zt, 37.7, width / 2.0, 9.8, 11.0, 1.9)
            antenna = [(47.2, 6.9, zt + DECAL), (50.7, 6.9, zt + DECAL), (50.7, 14.1, zt + DECAL), (48.6, 14.1, zt + DECAL)]
            part.add(M.PAD, antenna, [(0, 1, 2, 3)])
            # SWD header: 19.8 mm from the antenna end, middle contact 7.38 mm from the pin 21-40 edge
            pp.pads(part, [(31.2, 13.62 + offset) for offset in (-2.54, 0.0, 2.54)], zt, size=(1.5, 1.5))
            pp.silk(part, "DEBUG", 0.6, 28.9, 13.62, zt, rot=90.0)
        else:
            mcu_x = 26.0
            pp.chip_ic(asm, part, zt, 10.9, 13.4, 2.4, 2.4, 0.8, leads="qfn", dot=False)        # buck-boost converter
            pp.smd_passive(asm, part, zt, 10.9, 16.5, 0.0, size=(2.4, 1.8, 1.0), body=M.FERRITE)
            pp.chip_ic(asm, part, zt, 19.05, 6.76, 3.0, 2.0, 0.6, leads="qfn", dot=False)       # flash
            pp.smd_passive(asm, part, zt, 34.5, 8.2, 90.0, size=(3.2, 2.5, 0.8), body=M.STEEL)  # crystal
            # SWD pads on the end opposite the USB: 2.4 mm long, 1.6 mm wide, 2.54 mm pitch, centred
            pp.pads(part, [(length - 1.2, width / 2.0 + offset) for offset in (-2.54, 0.0, 2.54)], zt, size=(2.4, 1.6))
            pp.silk(part, "DEBUG", 0.6, length - 3.4, width / 2.0, zt, rot=90.0)
        pp.chip_ic(asm, part, zt, mcu_x, width / 2.0, 7.0, 7.0, 0.85, label="RP2040", leads="qfn", text_height=0.9)
        pp.silk(part, "1", 0.7, 1.37, 2.9, zt, rot=90.0)
        pp.silk(part, "2", 0.7, 3.91, 2.9, zt, rot=90.0)
        pp.silk(part, "39", 0.7, 3.91, width - 3.1, zt, rot=90.0)
    asm.info["board"] = {"mcu": "RP2040", "wireless": "Infineon CYW43439 (2.4 GHz Wi-Fi / Bluetooth)" if wireless else None,
                         "pcbMm": [length, width, 1.0], "rowSpacingMm": 17.78,
                         "debugPads": "drawn, not exposed as connection points"}


# --------------------------------------------------------------------------- STM32 Nucleo-64
NUCLEO_CN7 = ["pc10", "pc11", "pc12", "pd2", "vdd", "e5v", "boot0", "gnd", "nc_cn7_9", "nc_cn7_10", "nc_cn7_11",
              "ioref", "pa13", "nrst", "pa14", "3v3", "pa15", "5v", "gnd", "gnd", "pb7", "gnd", "pc13", "vin", "pc14",
              "nc_cn7_26", "pc15", "pa0", "ph0", "pa1", "ph1", "pa4", "vbat", "pb0", "pc2", "pc1", "pc3", "pc0"]
NUCLEO_CN10 = ["pc9", "pc8", "pb8", "pc6", "pb9", "pc5", "avdd", "u5v", "gnd", "nc_cn10_10", "pa5", "pa12", "pa6",
               "pa11", "pa7", "pb12", "pb6", "nc_cn10_18", "pc7", "gnd", "pa9", "pb2", "pa8", "pb1", "pb10", "pb15",
               "pb4", "pb14", "pb5", "pb13", "pb3", "agnd", "pa10", "pc4", "pa2", "nc_cn10_36", "pa3", "nc_cn10_38"]
NUCLEO_CN6 = ["nc_cn6_1", "ioref", "nrst", "3v3", "5v", "gnd", "gnd", "vin"]
NUCLEO_CN8 = ["pa0", "pa1", "pa4", "pb0", "pc1", "pc0"]
NUCLEO_CN9 = ["pa3", "pa2", "pa10", "pb3", "pb5", "pb4", "pb10", "pa8"]            # D0..D7
NUCLEO_CN5 = ["pa9", "pc7", "pb6", "pa7", "pa6", "pa5", "gnd", "avdd", "pb9", "pb8"]  # D8..D13, GND, AVDD, D14, D15


def nucleo_f401re(asm):
    """NUCLEO-F401RE (MB1136 rev C) standing on its ST morpho pins (portrait, ST-LINK section at +Y).

    Board frame: X from the left edge, Y from the bottom of the lower tab. Outline, holes and every
    connector position follow figure 5 "mechanical dimensions" of UM1724: board 70.00 x 82.50 mm, Arduino
    columns 48.26 mm apart and 10.87 mm from the side edges, morpho columns 5.08 mm and 7.62 mm outside
    them (63.50 mm between the outer columns), last pin row 3.04 mm above the board edge and 5.04 mm above
    the bottom of the 33.00 mm wide tab, holes on the Arduino Uno pattern.
    """
    part = asm.part()
    length, height = 70.0, 82.5
    plastic, below, above = 2.54, 6.1, 5.6
    zb = plastic + below
    tab_depth, last_row = 2.0, 5.04
    left, right = 10.87, 59.13
    row_y = lambda row: last_row + 2.54 * (19 - row)  # noqa: E731 - morpho row 1 at the top
    cn5_first = row_y(12) + 4.064                       # D8, 160 mil above D7 as on the Uno
    holes = [(left, row_y(5) + 13.97, 3.2), (right, cn5_first + 9 * 2.54 + 3.56, 3.2),
             (left + 33.02, last_row - 2.54, 3.2)]
    with asm.at((-length / 2.0, -height / 2.0, 0.0)):
        outline = rounded_rect(length, height - tab_depth, 2.0,
                               center=(length / 2.0, tab_depth + (height - tab_depth) / 2.0))
        outline += [(11.5, tab_depth), (13.5, 0.0), (46.5, 0.0), (48.5, tab_depth)]
        zt = pp.pcb(part, outline, zb, M.PCB_WHITE, holes=holes)
        # ST morpho headers: male pins through the board, usable from above and from below
        for name, table, inner_x, outer_x, odd_inner in (("cn7", NUCLEO_CN7, left - 5.08, left - 7.62, False),
                                                         ("cn10", NUCLEO_CN10, right + 5.08, right + 7.62, True)):
            xs = (min(inner_x, outer_x) - 1.27, max(inner_x, outer_x) + 1.27)
            part.box2(M.BLACK, (xs[0], row_y(19) - 1.27, zb - plastic), (xs[1], row_y(1) + 1.27, zb))
            for index, pin in enumerate(table):
                number = index + 1
                row = (number + 1) // 2
                is_odd = number % 2 == 1
                x = inner_x if is_odd == odd_inner else outer_x
                y = row_y(row)
                half = HEADER_PIN / 2.0
                part.box2(M.GOLD, (x - half, y - half, 0.0), (x + half, y + half, zt + above))
                asm.pin(pin, (x, y, zt), direction=(0.0, 0.0, 1.0), cp=f"{name}_{number}_top",
                        connector="header-pin-0.64", shape="square", size=(HEADER_PIN,), length=above)
                asm.pin(pin, (x, y, zb - plastic), direction=(0.0, 0.0, -1.0), cp=f"{name}_{number}_bottom",
                        connector="header-pin-0.64", shape="square", size=(HEADER_PIN,), length=below)
        # Arduino Uno V3 sockets (CN5 starts 4.064 mm above CN9, exactly like the Uno's 160 mil gap)
        _sockets(asm, part, zt, zb, (left, row_y(12)), (0.0, 2.54),
                 [(pin, f"cn6_{8 - k}") for k, pin in enumerate(reversed(NUCLEO_CN6))])
        _sockets(asm, part, zt, zb, (left, row_y(19)), (0.0, 2.54),
                 [(pin, f"cn8_{6 - k}") for k, pin in enumerate(reversed(NUCLEO_CN8))])
        _sockets(asm, part, zt, zb, (right, row_y(19)), (0.0, 2.54),
                 [(pin, f"cn9_{k + 1}") for k, pin in enumerate(NUCLEO_CN9)])
        _sockets(asm, part, zt, zb, (right, cn5_first), (0.0, 2.54),
                 [(pin, f"cn5_{k + 1}") for k, pin in enumerate(NUCLEO_CN5)])
        ink = M.SILK_BLACK
        for label, x, y in (("CN7", left - 6.35, row_y(19) - 2.2), ("CN10", right + 6.35, row_y(19) - 2.2),
                            ("CN8", left, row_y(19) - 2.2), ("CN9", right, row_y(19) - 2.2),
                            ("CN6", left + 3.4, row_y(13)), ("CN5", right - 3.4, row_y(12) + 2.03)):
            pp.silk(part, label, 0.9, x, y, zt, material=ink)
        pp.silk(part, "NUCLEO-F401RE", 1.4, 47.0, 14.0, zt, material=ink)
        pp.silk(part, "MB1136", 1.1, 18.5, 49.6, zt, material=ink)
        pp.silk(part, "rev C", 1.0, 17.7, 47.8, zt, material=ink)
        # break-off slots between the ST-LINK and the target section, 57.54 mm above the tab
        for x0, x1 in ((8.2, 15.9), (18.7, 38.4), (42.4, 50.4), (53.8, length)):
            part.rect(ink, ((x0 + x1) / 2.0, 57.54, zt + DECAL), (x1 - x0, 0.6))
        # target section
        pp.chip_ic(asm, part, zt, 32.5, 24.1, 10.0, 10.0, 1.4, label=("STM32", "F401RE"), leads="qfp")
        pp.tact_smd(asm, "user", zt, 26.75, 53.2, size=(6.0, 6.0), cap=M.BLUE, parameter="userPressed",
                    note_tr="B1 kullanıcı düğmesi (PC13).")
        pp.tact_smd(asm, "reset", zt, 43.3, 53.2, size=(6.0, 6.0), cap=M.BLACK, parameter="resetPressed",
                    note_tr="B2 sıfırlama düğmesi (NRST).")
        pp.led_smd(asm, "ld2", zt, 44.7, 39.4, material=M.LED_SMD_GREEN, role="pin-state", pin="pa5", colour="green")
        pp.led_smd(asm, "ld3", zt, 22.7, 38.05, material=M.LED_SMD_AMBER, role="power", pin="5v", colour="red")
        pp.regulator_sot223(asm, part, zt, 29.2, 46.2, rot=90.0)
        pp.jumper_header(asm, part, zt, 45.8, 47.47, columns=3, rows=1, cap=M.BLACK, cap_columns=(1, 2))  # JP5 on U5V
        pp.jumper_header(asm, part, zt, 34.35, 41.25, columns=2, rows=1, cap=M.BLACK)                     # JP6 (IDD)
        pp.smd_passive(asm, part, zt, 20.4, 8.8, 0.0, size=(8.0, 3.8, 2.5), body=M.STEEL)                 # X2, 32.768 kHz
        for x, y in ((25.4, 31.6), (40.4, 31.0), (40.6, 20.4), (24.8, 16.8)):
            pp.smd_passive(asm, part, zt, x, y, 0.0, size=(1.6, 0.8, 0.6), body=M.MLCC)
        # ST-LINK/V2-1 section
        pp.led_smd(asm, "ld1", zt, 60.5, 76.2, rot=90.0, material=M.LED_SMD_AMBER, role="debugger-status", pin=None,
                   colour="red/green")
        pp.usb_small(asm, part, zt, 47.1, height + 1.0, rot=-90.0, kind="mini")
        pp.chip_ic(asm, part, zt, length / 2.0, 66.9, 7.0, 7.0, 1.4, label=("STM32", "F103"), leads="qfp", text_height=0.8)
        pp.crystal(asm, part, zt, 25.8, 65.75, rot=90.0, size=(10.5, 3.7, 3.3))
        pp.jumper_header(asm, part, zt, 22.3, 76.05, columns=1, rows=4, cap=M.BLACK)   # CN2: ST-LINK drives the target
        pp.jumper_header(asm, part, zt, 8.37, 67.14, columns=1, rows=6)                # CN4 (SWD)
        pp.jumper_header(asm, part, zt, 12.25, 61.45, columns=1, rows=2)               # CN3 (TX/RX)
        for x in (3.32, 66.74):
            pp.jumper_header(asm, part, zt, x, 77.3, columns=1, rows=2)                # CN12 / CN11 ground pins
    asm.info["board"] = {"mcu": "STM32F401RET6 (LQFP-64)", "debugger": "ST-LINK/V2-1 (on board)",
                         "pcbMm": [length, height, 1.6], "boardRevision": "MB1136 rev C",
                         "mechanicalReference": "UM1724 figure 5",
                         "arduinoColumnSpacingMm": 48.26, "morphoOuterColumnSpacingMm": 63.5,
                         "lastPinRowAboveTabMm": last_row, "tabMm": [33.0, tab_depth],
                         "mountingHolesMm": [[round(x, 3), round(y, 3)] for x, y, _d in holes],
                         "mountingHoleDiameterMm": 3.2}
