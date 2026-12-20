"""Power sources: primary cells, a two-cell holder with flying leads and a bench power supply."""
from __future__ import annotations

from nlgen.geometry import circle_points, rounded_rect
from nlgen.materials import M

from .common import DECAL, marking as mark_lines


def _bezier(control, steps=10):
    path = []
    for step in range(steps + 1):
        t = step / steps
        weights = ((1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3)
        path.append(tuple(sum(w * p[axis] for w, p in zip(weights, control)) for axis in range(3)))
    return path


def aa_battery(asm, pins=("pos", "neg"), diameter=14.5, length=50.5):
    """AA (LR6) cell lying on the bench along X; the positive button points to +X."""
    part = asm.part()
    radius = diameter / 2.0
    low, high = -length / 2.0, length / 2.0 - 1.0
    with asm.at((0.0, 0.0, radius), rot=(0.0, 90.0, 0.0)):  # local +Z -> +X
        part.revolve(M.STEEL, [(0.0, low), (radius - 0.8, low), (radius - 0.2, low + 0.35), (radius - 0.2, low + 1.3)], segments=24)
        part.revolve(M.LABEL_BLACK, [(radius - 0.2, low + 1.3), (radius, low + 1.3), (radius, high - 12.0)], segments=24)
        part.revolve(M.LABEL_SILVER, [(radius, high - 12.0), (radius, high - 2.0), (radius - 0.2, high - 2.0)], segments=24)
        part.revolve(M.STEEL, [(radius - 0.2, high - 2.0), (radius - 0.2, high - 0.7), (radius - 1.0, high), (2.75, high),
                               (2.75, high + 1.0), (0.0, high + 1.0)], segments=24)
    with asm.at((0.0, 0.0, radius), rot=(48.0, 0.0, 0.0)):
        surface = radius + 0.03
        part.text(M.INK_WHITE, "AA  LR6  1.5 V", 2.3, at=(-4.0, 0.0, surface))
        part.text(M.INK_BLACK, "+", 3.0, at=(high - 7.0, 0.0, surface))
        part.text(M.INK_WHITE, "-", 3.0, at=(low + 4.5, 0.0, surface))
    asm.pin(pins[0], (length / 2.0, 0.0, radius), direction=(1.0, 0.0, 0.0), connector="battery-terminal",
            shape="round", size=(5.5,), length=1.0)
    asm.pin(pins[1], (-length / 2.0, 0.0, radius), direction=(-1.0, 0.0, 0.0), connector="battery-terminal",
            shape="round", size=(9.0,), length=0.0)


def battery_9v(asm, pins=("pos", "neg")):
    """9 V block (6LR61 / PP3) standing upright; snap terminals on top, 12.7 mm apart."""
    part = asm.part()
    width, depth, body_h = 26.5, 17.5, 45.6
    part.prism(M.LABEL_BLACK, rounded_rect(width, depth, 2.0), 0.4, body_h)
    part.prism(M.STEEL, rounded_rect(width - 0.4, depth - 0.4, 1.8), 0.0, 0.4)
    part.prism(M.BLACK, rounded_rect(width - 0.6, depth - 0.6, 1.8), body_h, body_h + 0.5)
    top = body_h + 0.5
    with asm.at((-6.35, 0.0, top)):
        part.revolve(M.STEEL, [(2.5, 0.0), (2.5, 1.5), (2.9, 1.9), (2.9, 2.4), (0.0, 2.4)], segments=16)
    with asm.at((6.35, 0.0, top)):
        part.revolve(M.STEEL, [(4.1, 0.0), (4.1, 2.4), (3.0, 2.4), (3.0, 0.5), (0.0, 0.5)], segments=6, smooth=False)
    with asm.at((0.0, -depth / 2.0 - DECAL, body_h / 2.0), rot=(90.0, 0.0, 0.0)):
        part.text(M.INK_WHITE, "9V", 8.0, at=(0.0, 5.0, 0.0))
        part.text(M.INK_WHITE, "6LR61", 2.6, at=(0.0, -6.0, 0.0))
        part.text(M.INK_WHITE, "+", 3.4, at=(-6.35, 18.0, 0.0))
        part.text(M.INK_WHITE, "-", 3.4, at=(6.35, 18.0, 0.0))
    asm.pin(pins[0], (-6.35, 0.0, top + 2.4), direction=(0.0, 0.0, 1.0), connector="battery-snap-9v",
            shape="round", size=(5.8,), length=2.4, note="Küçük silindirik çıtçıt artı kutuptur.")
    asm.pin(pins[1], (6.35, 0.0, top + 2.4), direction=(0.0, 0.0, 1.0), connector="battery-snap-9v",
            shape="round", size=(8.2,), length=2.4, note="Büyük altıgen çıtçıt eksi kutuptur.")


def coin_cell(asm, pins=("pos", "neg"), diameter=20.0, height=3.2, label="CR2032"):
    """Lithium coin cell lying flat, positive can face up."""
    part = asm.part()
    radius = diameter / 2.0
    part.revolve(M.ALU, [(0.0, 0.0), (radius - 2.0, 0.0), (radius - 1.8, 0.2), (radius - 1.8, 0.3)], segments=28)
    part.revolve(M.BLACK, [(radius - 1.8, 0.3), (radius - 1.1, 0.3)], segments=28)
    part.revolve(M.STEEL, [(radius - 1.1, 0.3), (radius - 0.4, 0.3), (radius, 0.7), (radius, height - 0.3),
                           (radius - 0.3, height), (0.0, height)], segments=28)
    surface = height + DECAL
    part.text(M.STEEL_DARK, label, 2.2, at=(0.0, 3.2, surface))
    part.text(M.STEEL_DARK, "3V", 2.2, at=(0.0, -4.4, surface))
    part.text(M.STEEL_DARK, "+", 3.4, at=(0.0, -0.6, surface))
    asm.pin(pins[0], (0.0, 0.0, height), direction=(0.0, 0.0, 1.0), connector="battery-terminal", shape="round",
            size=(diameter,), length=0.0, note="Üst yüz ve yan kenar artı kutuptur.")
    asm.pin(pins[1], (0.0, 0.0, 0.0), direction=(0.0, 0.0, -1.0), connector="battery-terminal", shape="round",
            size=(diameter - 4.0,), length=0.0)


def battery_holder_2aa(asm):
    """Open two-AA holder (cells side by side, wired in series) with red/black flying leads."""
    part = asm.part()
    length, width, height, wall = 57.8, 31.4, 15.6, 1.2
    half_l, half_w = length / 2.0, width / 2.0
    part.box2(M.BLACK, (-half_l, -half_w, 0.0), (half_l, half_w, wall))
    for sign in (-1.0, 1.0):
        part.box2(M.BLACK, (-half_l, sign * half_w - (wall if sign > 0 else 0.0), wall),
                  (half_l, sign * half_w + (wall if sign < 0 else 0.0), height))
        part.box2(M.BLACK, (sign * half_l - (wall if sign > 0 else 0.0), -half_w + wall, wall),
                  (sign * half_l + (wall if sign < 0 else 0.0), half_w - wall, height))
    part.box2(M.BLACK, (-half_l + wall, -0.6, wall), (half_l - wall, 0.6, 7.0))
    axis_z = wall + 7.25
    inner = half_l - wall
    slots = (("cell1", -7.6, 1.0), ("cell2", 7.6, -1.0))  # (name, y, direction of the cell's + end)
    for name, y, direction in slots:
        flat_x = direction * (inner - 0.25)
        spring_x = -direction * inner
        part.box(M.STEEL, (flat_x, y, axis_z), (0.5, 6.0, 6.0))
        part.cyl(M.STEEL, (spring_x, y, axis_z), (spring_x + direction * 4.2, y, axis_z), 3.4, radius1=2.0, segments=10)
        asm.attach(f"slot_{name}", (0.0, y, axis_z), (direction, 0.0, 0.0), "battery-slot-aa",
                   note="Yön vektörü pilin artı ucunun bakacağı yönü gösterir.")
    part.box(M.STEEL, (-inner + 0.1, 0.0, axis_z + 1.0), (0.2, 15.0, 2.5))  # series link between the two cells
    asm.pin("pos", (inner - 0.5, -7.6, axis_z), direction=(-1.0, 0.0, 0.0), cp="cell1_pos",
            connector="battery-holder-contact", shape="flat", size=(6.0, 6.0), length=0.0)
    asm.pin("link", (-inner + 4.2, -7.6, axis_z), direction=(1.0, 0.0, 0.0), cp="cell1_neg",
            connector="battery-holder-contact", shape="round", size=(4.0,), length=0.0)
    asm.pin("link", (-inner + 0.5, 7.6, axis_z), direction=(1.0, 0.0, 0.0), cp="cell2_pos",
            connector="battery-holder-contact", shape="flat", size=(6.0, 6.0), length=0.0)
    asm.pin("neg", (inner - 4.2, 7.6, axis_z), direction=(-1.0, 0.0, 0.0), cp="cell2_neg",
            connector="battery-holder-contact", shape="round", size=(4.0,), length=0.0)
    with asm.at((0.0, 0.0, wall + DECAL)):
        part.text(M.INK_WHITE, "+", 3.0, at=(inner - 6.0, -7.6, 0.0))
        part.text(M.INK_WHITE, "-", 3.0, at=(-inner + 9.0, -7.6, 0.0))
        part.text(M.INK_WHITE, "+", 3.0, at=(-inner + 6.0, 7.6, 0.0))
        part.text(M.INK_WHITE, "-", 3.0, at=(inner - 9.0, 7.6, 0.0))
    leads = (("pos", M.WIRE_RED, -5.0), ("neg", M.WIRE_BLACK, 5.0))
    preview = asm.part("lead_preview")
    for pin, material, y in leads:
        name = f"lead_{pin}"
        tip_x = half_l + 16.0
        tip = asm.part(name, pivot=(tip_x, y, 0.0))
        tip.cyl(M.TIN, (tip_x, y, -6.0), (tip_x, y, 1.0), 0.32, segments=6)
        tip.cyl(material, (tip_x, y, 1.0), (tip_x, y, 9.0), 0.7, segments=8)
        asm.pin(pin, (tip_x, y, 0.0), direction=(0.0, 0.0, -1.0), cp="lead", connector="wire-end", shape="round",
                size=(0.65,), length=6.0, parent=name)
        asm.attach(f"wire_{name}", (tip_x, y, 9.0), (0.0, 0.0, 1.0), "wire-exit", parent=name)
        exit_point = (half_l, y * 1.5, 3.0)
        asm.attach(f"exit_{name}", exit_point, (1.0, 0.0, 0.0), "wire-exit")
        control = [exit_point, (half_l + 9.0, y * 1.5, 3.0), (tip_x, y, 18.0), (tip_x, y, 9.0)]
        preview.tube(material, _bezier(control), 0.7, segments=6, caps=(False, False))
        asm.movable(name, "free-end", (0.0, 0.0, 1.0), (0.0, 0.0), parameter=None,
                    note_tr="Kalaylı kablo ucu bağımsız konumlandırılır; kablo 3B motor tarafından üretilir.")
    asm.info["leads"] = {"previewNode": "PART__lead_preview", "lengthMm": 150.0, "wireDiameterMm": 1.4,
                         "dynamicBody": True, "cells": 2, "wiring": "series"}


def lab_psu(asm):
    """Single-channel adjustable bench supply (0-30 V / 0-5 A class) with 4 mm binding posts."""
    part = asm.part()
    width, depth, height, feet = 110.0, 260.0, 150.0, 6.0
    half_w, half_d = width / 2.0, depth / 2.0
    part.box2(M.GREY_DARK, (-half_w, -half_d, feet), (half_w, half_d, feet + height))
    for x in (-half_w + 14.0, half_w - 14.0):
        for y in (-half_d + 18.0, half_d - 18.0):
            part.box(M.RUBBER, (x, y, feet / 2.0), (14.0, 14.0, feet))
    with asm.at((0.0, -half_d, feet), rot=(90.0, 0.0, 0.0)):  # panel X -> world X, panel Y -> world Z, normal -> -Y
        part.prism(M.GREY, rounded_rect(width, height, 3.0, center=(0.0, height / 2.0)), 0.0, 2.5)
        face = 2.5
        display = (0.0, 112.0)
        part.box2(M.BEZEL, (display[0] - 40.0, display[1] - 20.0, face), (display[0] + 40.0, display[1] + 20.0, face + 1.2))
        screen = asm.part("screen", pivot=(display[0], display[1], face + 1.2))
        screen.rect(M.SCREEN_OFF, (display[0], display[1], face + 1.2 + DECAL), (72.0, 32.0), uv=True)
        asm.dynamic(M.SCREEN_OFF, "display-surface", None)
        for name, x, label in (("voltage", -27.0, "V"), ("current", 27.0, "A")):
            knob = asm.part(f"knob_{name}", pivot=(x, 66.0, face))
            with asm.at((x, 66.0, face)):
                knob.revolve(M.BLACK, [(11.0, 0.0), (11.0, 2.0), (9.0, 2.0), (8.2, 14.0), (0.0, 14.0)], segments=20)
                knob.box(M.INK_WHITE, (0.0, 5.0, 14.01), (1.2, 6.0, 0.02))
            asm.movable(f"knob_{name}", "rotary", (0.0, 0.0, 1.0), (-150.0, 150.0),
                        parameter="voltage" if name == "voltage" else "currentLimit",
                        note_tr="Düğme -150°..+150° döner; ayar aralığını doğrusal olarak tarar.")
            part.text(M.INK_BLACK, label, 5.0, at=(x, 84.0, face + DECAL))
        button = asm.part("button_output", pivot=(0.0, 66.0, face))
        button.box2(M.GREEN, (-6.0, 61.0, face), (6.0, 71.0, face + 3.0))
        asm.movable("button_output", "push", (0.0, 0.0, -1.0), (0.0, 1.0), parameter="outputEnabled",
                    note_tr="Çıkışı açıp kapatan kilitlemeli düğme.")
        part.text(M.INK_BLACK, "OUT", 3.0, at=(0.0, 78.0, face + DECAL))
        posts = (("neg", -19.0, M.BLACK, "-"), ("gnd", 0.0, M.GREEN, "GND"), ("pos", 19.0, M.RED, "+"))
        for pin, x, colour, label in posts:
            with asm.at((x, 26.0, face)):
                part.revolve(colour, [(6.0, 0.0), (6.0, 4.0), (2.6, 4.0)], segments=16)
                part.revolve(M.BRASS, [(2.6, 4.0), (2.6, 9.0)], segments=12)
                part.revolve(colour, [(2.6, 9.0), (5.5, 9.0), (5.5, 18.0), (4.8, 19.0), (2.0, 19.0)], segments=16)
                part.revolve(M.BRASS, [(2.0, 19.0), (2.0, 11.0), (0.0, 11.0)], segments=12)
                asm.pin(pin, (0.0, 0.0, 19.0), direction=(0.0, 0.0, 1.0), connector="binding-post-4mm",
                        shape="round", size=(4.0,), length=8.0)
            part.text(M.INK_BLACK, label, 4.0, at=(x, 12.5, face + DECAL))
    asm.info["display"] = {"node": "PART__screen", "type": "instrument-readout", "activeAreaMm": [72.0, 32.0],
                           "uv": "0..1 across the window, +U right, +V up",
                           "fields": ["voltage", "current", "outputEnabled", "ccMode"]}
    asm.info["bindingPostSpacingMm"] = 19.0
