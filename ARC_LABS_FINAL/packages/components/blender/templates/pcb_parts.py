"""Printed-circuit-board building blocks shared by modules and development boards.

All helpers work in *board coordinates*: X/Y on the board, Z up from the seating plane, with ``zt``
the height of the top copper/solder-mask surface. Rotations are in degrees about +Z.
"""
from __future__ import annotations

from nlgen.geometry import circle_points, rounded_rect
from nlgen.materials import M

from .common import DECAL

PCB_THICKNESS = 1.6


def pcb(part, outline, z0, mask, thickness=PCB_THICKNESS, holes=(), hole_segments=12, hole_rings=True):
    """Board substrate with real through holes. ``holes`` is a list of (x, y, diameter).

    Holes of 1.6 mm and more get a bare ring 0.55 mm wide unless ``hole_rings`` is false (plain holes
    close to the board edge).
    """
    loops = [circle_points(diameter / 2.0, hole_segments, center=(x, y)) for x, y, diameter in holes]
    part.prism(M.FR4, outline, z0, z0 + thickness, holes=loops or None, cap_materials=(mask, mask))
    for x, y, diameter in holes:
        if hole_rings and diameter >= 1.6:
            part.annulus(M.PAD, (x, y, z0 + thickness + DECAL), diameter / 2.0, diameter / 2.0 + 0.55, hole_segments)
    return z0 + thickness


def silk(part, text, height, x, y, zt, rot=0.0, anchor="c", material=None):
    part.text(material or M.SILK, text, height, at=(x, y, zt + DECAL), anchor=anchor, rot=rot)


def pads(part, positions, zt, size=(1.7, 1.7), material=None):
    for x, y in positions:
        part.rect(material or M.PAD, (x, y, zt + DECAL), size)


def chip_ic(asm, part, zt, x, y, width, depth, height=1.0, rot=0.0, label=None, leads="qfp",
            text_height=None, dot=True):
    """Generic SMD IC. ``leads``: qfp (all sides) | soic (two long sides) | qfn (none)."""
    with asm.at((x, y, zt), rot=(0.0, 0.0, rot)):
        lift = 0.1 if leads != "qfn" else 0.0
        if leads == "qfp":
            part.box(M.TIN, (0.0, 0.0, 0.1), (width + 1.6, depth + 1.6, 0.16))
        elif leads == "soic":
            part.box(M.TIN, (0.0, 0.0, 0.1), (width - 0.6, depth + 1.8, 0.16))
        part.box(M.EPOXY, (0.0, 0.0, lift + height / 2.0), (width, depth, height))
        top = lift + height + DECAL
        if dot:
            part.disc(M.INK_LASER, (-width / 2.0 + 0.55, -depth / 2.0 + 0.55, top), 0.22, segments=8)
        if label:
            lines = label if isinstance(label, (tuple, list)) else (label,)
            size = text_height or min(0.9, depth * 0.22, width * 0.9 / max(len(max(lines, key=len)), 1) / 0.72)
            for index, line in enumerate(lines):
                offset = ((len(lines) - 1) / 2.0 - index) * size * 1.5
                part.text(M.INK_LASER, line, size, at=(0.0, offset, top))


def smd_passive(asm, part, zt, x, y, rot=0.0, size=(1.6, 0.8, 0.5), body=None):
    with asm.at((x, y, zt), rot=(0.0, 0.0, rot)):
        length, width, height = size
        part.box(body or M.BLACK, (0.0, 0.0, height / 2.0), (length * 0.56, width, height))
        for sign in (-1.0, 1.0):
            part.box(M.TIN, (sign * length * 0.39, 0.0, height / 2.0), (length * 0.22, width + 0.02, height + 0.02))


def smd_cap_can(part, zt, x, y, diameter=5.0, height=5.4):
    part.box(M.BLACK, (x, y, zt + 0.5), (diameter + 0.3, diameter + 0.3, 1.0))
    part.cyl(M.ALU, (x, y, zt + 1.0), (x, y, zt + height), diameter / 2.0, segments=16)
    part.box(M.BLACK, (x - diameter * 0.2, y, zt + height + 0.01), (diameter * 0.5, diameter * 0.9, 0.02))


def crystal(asm, part, zt, x, y, rot=0.0, size=(11.0, 4.6, 3.5)):
    with asm.at((x, y, zt), rot=(0.0, 0.0, rot)):
        part.prism(M.STEEL, rounded_rect(size[0], size[1], size[1] / 2.0 - 0.05, segments=4), 0.1, size[2])


def regulator_sot223(asm, part, zt, x, y, rot=0.0):
    """SOT-223 regulator: body 6.5 x 3.5 mm, heat tab on local +Y, the three leads on local -Y."""
    with asm.at((x, y, zt), rot=(0.0, 0.0, rot)):
        part.box(M.TIN, (0.0, 2.6, 0.15), (3.0, 1.8, 0.3))
        part.box(M.TIN, (0.0, -2.6, 0.15), (5.4, 1.8, 0.3))
        part.box(M.EPOXY, (0.0, 0.0, 0.9), (6.5, 3.5, 1.6))


def sot23(asm, part, zt, x, y, rot=0.0):
    """SOT-23 transistor: body 2.9 x 1.3 mm, one lead on local +Y and two on local -Y."""
    with asm.at((x, y, zt), rot=(0.0, 0.0, rot)):
        part.box(M.EPOXY, (0.0, 0.0, 0.55), (2.9, 1.3, 1.0))
        part.box(M.TIN, (0.0, 0.95, 0.08), (0.4, 0.6, 0.15))
        for offset in (-0.95, 0.95):
            part.box(M.TIN, (offset, -0.95, 0.08), (0.4, 0.6, 0.15))


def tantalum_smd(asm, part, zt, x, y, rot=0.0, size=(3.5, 2.8, 1.9)):
    """Moulded SMD tantalum capacitor (case B by default); the bar marks the positive end (local +X)."""
    length, width, height = size
    with asm.at((x, y, zt), rot=(0.0, 0.0, rot)):
        part.box(M.TANTALUM, (0.0, 0.0, height / 2.0), (length, width, height))
        part.rect(M.INK_BLACK, (length / 2.0 - 0.5, 0.0, height + DECAL), (0.5, width))
        for sign in (-1.0, 1.0):
            part.box(M.TIN, (sign * (length / 2.0 + 0.05), 0.0, height * 0.3), (0.1, width * 0.75, height * 0.6))


def shield_can(asm, part, zt, x, y, width, depth, height, rot=0.0, label=None, text_height=1.0):
    with asm.at((x, y, zt), rot=(0.0, 0.0, rot)):
        part.prism(M.STEEL, rounded_rect(width, depth, 0.6), 0.0, height)
        if label:
            lines = label if isinstance(label, (tuple, list)) else (label,)
            for index, line in enumerate(lines):
                offset = ((len(lines) - 1) / 2.0 - index) * text_height * 1.6
                part.text(M.INK_BLACK, line, text_height, at=(0.0, offset, height + DECAL))


def tact_smd(asm, name, zt, x, y, rot=0.0, size=(4.2, 3.2), cap=None, parameter="pressed", note_tr=None):
    """Small SMD push button; the cap is its own node so it can be pressed."""
    part = asm.part()
    with asm.at((x, y, zt), rot=(0.0, 0.0, rot)):
        part.box(M.STEEL, (0.0, 0.0, 0.8), (size[0], size[1], 1.6))
        part.box(M.TIN, (0.0, 0.0, 0.2), (size[0] + 1.2, size[1] * 0.5, 0.3))
        button = asm.part(f"button_{name}", pivot=(0.0, 0.0, 1.6))
        button.cyl(cap or M.BLACK, (0.0, 0.0, 1.5), (0.0, 0.0, 2.3), min(size) * 0.3, segments=12)
        asm.movable(f"button_{name}", "push", (0.0, 0.0, -1.0), (0.0, 0.2), parameter=parameter, note_tr=note_tr)


def led_smd(asm, name, zt, x, y, rot=0.0, material=None, role=None, pin=None, colour=None, active_low=False,
            driver=None, activity_of=None):
    """0603-size indicator LED on its own node (``PART__led_<name>``) so an engine can light it.

    ``pin`` is the net whose level lights the LED, or None when no header net does. ``active_low``
    records that the LED is lit while that pin is LOW (LED wired to the supply rail). ``driver`` names
    what switches an LED that is not a plain function of a header pin ("usb-bridge" for the serial
    activity LEDs of a USB-to-serial chip, "mcu" for LEDs flashed by the microcontroller firmware) and
    ``activity_of`` the pin whose serial traffic such an LED reports.
    """
    material = material or M.LED_SMD_GREEN
    with asm.at((x, y, zt), rot=(0.0, 0.0, rot)):
        led = asm.part(f"led_{name}", pivot=(0.0, 0.0, 0.0))
        led.box(material, (0.0, 0.0, 0.3), (1.0, 0.8, 0.5))
        led.box(M.TIN, (-0.65, 0.0, 0.2), (0.35, 0.82, 0.4))
        led.box(M.TIN, (0.65, 0.0, 0.2), (0.35, 0.82, 0.4))
    asm.dynamic(material, "indicator-led", None)
    asm.info.setdefault("indicators", []).append(
        {"node": f"PART__led_{name}", "name": name, "role": role, "pin": pin, "colour": colour,
         "activeLow": bool(active_low), "driver": driver, "activityOf": activity_of})


def _face_cavity(asm, part, shell, height, width, cavity, depth, z_centre):
    """Front face (towards local -X) of a connector shell with a recessed opening."""
    with asm.at((0.0, 0.0, 0.0), rot=(0.0, -90.0, 0.0)):  # local +Z -> -X, local X -> +Z
        part.hole_cell(shell, M.RUBBER, (z_centre, 0.0, 0.0), (height, width), cavity, depth)


def usb_b(asm, part, zt, x, y, rot=0.0, port="usb"):
    """Full-size USB-B receptacle. (x, y) is the centre of the opening face; the body extends along local +X."""
    with asm.at((x, y, zt), rot=(0.0, 0.0, rot)):
        length, width, height = 16.4, 12.0, 10.9
        part.add(M.STEEL, [(0, -width / 2, 0), (length, -width / 2, 0), (length, width / 2, 0), (0, width / 2, 0),
                           (0, -width / 2, height), (length, -width / 2, height), (length, width / 2, height),
                           (0, width / 2, height)],
                 [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6)])
        _face_cavity(asm, part, M.STEEL, height, width, (7.8, 8.5), 9.0, height / 2.0)
        part.box(M.WHITE, (4.6, 0.0, height / 2.0), (8.0, 5.6, 3.2))
        asm.attach(port, (0.0, 0.0, height / 2.0), (-1.0, 0.0, 0.0), "usb-b-receptacle")


def usb_small(asm, part, zt, x, y, rot=0.0, kind="micro", port="usb"):
    """Micro-B or Mini-B USB receptacle; (x, y) is the centre of the opening face."""
    length, width, height, cavity = ((5.6, 7.5, 2.7, (1.7, 6.7)) if kind == "micro" else (9.2, 7.7, 3.9, (2.9, 6.9)))
    with asm.at((x, y, zt), rot=(0.0, 0.0, rot)):
        part.add(M.STEEL, [(0, -width / 2, 0), (length, -width / 2, 0), (length, width / 2, 0), (0, width / 2, 0),
                           (0, -width / 2, height), (length, -width / 2, height), (length, width / 2, height),
                           (0, width / 2, height)],
                 [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6)])
        _face_cavity(asm, part, M.STEEL, height, width, cavity, 4.0, height / 2.0)
        part.box(M.BLACK, (2.4, 0.0, height / 2.0), (4.0, cavity[1] - 1.4, 0.6))
        asm.attach(port, (0.0, 0.0, height / 2.0), (-1.0, 0.0, 0.0), f"usb-{kind}-b-receptacle")


def barrel_jack(asm, part, zt, x, y, rot=0.0, port="dc_jack"):
    """5.5 x 2.1 mm DC barrel jack; (x, y) is the centre of the opening face."""
    with asm.at((x, y, zt), rot=(0.0, 0.0, rot)):
        length, width, height = 14.2, 9.0, 11.0
        part.add(M.BLACK, [(0, -width / 2, 0), (length, -width / 2, 0), (length, width / 2, 0), (0, width / 2, 0),
                           (0, -width / 2, height), (length, -width / 2, height), (length, width / 2, height),
                           (0, width / 2, height)],
                 [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6)])
        _face_cavity(asm, part, M.BLACK, height, width, (6.3, 6.3), 9.5, 6.5)
        part.cyl(M.TIN, (1.0, 0.0, 6.5), (9.0, 0.0, 6.5), 1.0, segments=8)
        asm.attach(port, (0.0, 0.0, 6.5), (-1.0, 0.0, 0.0), "dc-barrel-5.5x2.1-receptacle")


def jumper_header(asm, part, zt, x, y, columns=2, rows=1, rot=0.0, cap=None, cap_columns=None):
    """Unconnected configuration header drawn for realism (optionally with a shorting cap).

    ``cap_columns`` = (first column, count) limits the cap to some columns, for example a two-pin
    jumper on a three-pin selector; by default the cap covers the whole header.
    """
    with asm.at((x, y, zt), rot=(0.0, 0.0, rot)):
        width = columns * 2.54
        depth = rows * 2.54
        part.box(M.BLACK, (0.0, 0.0, 1.27), (width, depth, 2.54))
        for column in range(columns):
            for row in range(rows):
                px = (column - (columns - 1) / 2.0) * 2.54
                py = (row - (rows - 1) / 2.0) * 2.54
                part.box(M.GOLD, (px, py, 4.3), (0.64, 0.64, 8.6))
        if cap:
            first, count = cap_columns if cap_columns else (0, columns)
            cap_x = (first + (count - 1) / 2.0 - (columns - 1) / 2.0) * 2.54
            part.box(cap, (cap_x, 0.0, 5.5), (count * 2.54 + 0.1, depth + 0.1, 6.0))
