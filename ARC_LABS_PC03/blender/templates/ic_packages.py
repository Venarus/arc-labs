"""Dual/single in-line packages and SMD chip packages.

DIP frame: pin 1 at -X, front row (-Y); numbering runs counter-clockwise seen from above, exactly as
in manufacturer top-view drawings. The seating plane (lead shoulders) is Z = 0.
"""
from __future__ import annotations

import math

from nlgen.materials import M

from .common import DECAL, marking as mark_lines

LEAD_THICKNESS = 0.25
LEAD_WIDE = 1.52
LEAD_NARROW = 0.46


def dip_positions(count, pitch=2.54, row=7.62):
    """(x, y) of pins 1..count for a DIP with ``count`` pins."""
    half = count // 2
    positions = []
    for index in range(half):
        positions.append(((index - (half - 1) / 2.0) * pitch, -row / 2.0))
    for index in range(half):
        positions.append((((half - 1) / 2.0 - index) * pitch, row / 2.0))
    return positions


def dip_lead(part, x, side, body_w, row, top_z, below, wide=LEAD_WIDE, narrow=LEAD_NARROW):
    """One stamped DIP lead: horizontal shoulder plus a tapered vertical blade."""
    y_row = side * row / 2.0
    y_body = side * (body_w / 2.0 - 0.15)
    part.box2(M.TIN, (x - wide / 2.0, min(y_body, y_row + side * LEAD_THICKNESS / 2.0), top_z - LEAD_THICKNESS),
              (x + wide / 2.0, max(y_body, y_row + side * LEAD_THICKNESS / 2.0), top_z))
    half_w, half_n = wide / 2.0, narrow / 2.0
    blade = [(top_z, -half_w), (0.0, -half_w), (-0.6, -half_n), (-below + 0.3, -half_n), (-below, -half_n * 0.4),
             (-below, half_n * 0.4), (-below + 0.3, half_n), (-0.6, half_n), (0.0, half_w), (top_z, half_w)]
    outline = [(z, x + offset) for z, offset in blade]
    part.prism(M.TIN, outline, y_row - LEAD_THICKNESS / 2.0, y_row + LEAD_THICKNESS / 2.0, axis="y", crease=0.0)


def dip(asm, n=8, body_len=9.81, body_w=6.35, body_h=3.3, row=7.62, pitch=2.54, marking=("NE555P",),
        pin_ids=None, body_mat=None, ink=None, notch=True, dot=True, standoff=0.5, lead_below=3.3,
        top_labels=(), text_height=None):
    """Plastic dual in-line package with stamped leads."""
    part = asm.part()
    body_mat = body_mat or M.EPOXY
    ink = ink or M.INK_LASER
    pin_ids = pin_ids or [f"p{k}" for k in range(1, n + 1)]
    bottom = standoff
    top = standoff + body_h
    middle = standoff + body_h * 0.5
    section = [(-body_w / 2.0 + 0.25, bottom), (body_w / 2.0 - 0.25, bottom), (body_w / 2.0, middle),
               (body_w / 2.0 - 0.3, top), (-body_w / 2.0 + 0.3, top), (-body_w / 2.0, middle)]
    part.prism(body_mat, section, -body_len / 2.0, body_len / 2.0, axis="x", crease=0.0)

    surface = top + DECAL
    if notch:
        radius = min(0.9, body_w * 0.14)
        arc = [(-body_len / 2.0 + radius * math.cos(math.radians(angle)), radius * math.sin(math.radians(angle)), surface)
               for angle in range(-90, 91, 30)]
        part.add(M.RUBBER, arc, [tuple(range(len(arc)))])
    if dot:
        part.disc(M.RUBBER, (-body_len / 2.0 + 1.25, -body_w / 2.0 + 1.25, surface), 0.42, segments=12)
    height = text_height or min(1.35, body_w * 0.19, body_len * 0.95 / max(len(max(marking, key=len)), 1) / 0.72)
    mark_lines(part, ink, marking, height, (0.25 if notch else 0.0, 0.0, surface))
    for x, y, label, label_height in top_labels:
        part.text(ink, label, label_height, at=(x, y, surface))

    for (x, y), pin in zip(dip_positions(n, pitch, row), pin_ids):
        side = -1.0 if y < 0.0 else 1.0
        dip_lead(part, x, side, body_w, row, middle + LEAD_THICKNESS / 2.0, lead_below)
        asm.pin(pin, (x, y, 0.0), connector="ic-lead", shape="flat",
                size=(LEAD_NARROW, LEAD_THICKNESS), length=lead_below)


def sip(asm, n=9, body_len=22.81, thick=2.49, height=5.08, pitch=2.54, marking=("9X-1-103",),
        pin_ids=None, standoff=0.6, lead_below=3.3, body_mat=None):
    """Single in-line moulded network (pin 1 marked with a dot on the front face)."""
    part = asm.part()
    pin_ids = pin_ids or [f"p{k}" for k in range(1, n + 1)]
    body_mat = body_mat or M.EPOXY
    top = height
    section = [(-thick / 2.0 + 0.2, standoff), (thick / 2.0 - 0.2, standoff), (thick / 2.0, standoff + 0.4),
               (thick / 2.0, top - 0.4), (thick / 2.0 - 0.3, top), (-thick / 2.0 + 0.3, top),
               (-thick / 2.0, top - 0.4), (-thick / 2.0, standoff + 0.4)]
    part.prism(body_mat, section, -body_len / 2.0, body_len / 2.0, axis="x", crease=0.0)
    with asm.at((0.0, -thick / 2.0 - DECAL, (standoff + top) / 2.0), rot=(90.0, 0.0, 0.0)):
        mark_lines(part, M.INK_WHITE, marking, 1.3, (0.6, 0.0, 0.0))
        part.disc(M.INK_WHITE, (-(n - 1) / 2.0 * pitch, -(top - standoff) / 2.0 + 0.75, 0.0), 0.35, segments=10)
    for index, pin in enumerate(pin_ids):
        x = (index - (n - 1) / 2.0) * pitch
        part.box2(M.TIN, (x - 0.25, -LEAD_THICKNESS / 2.0, -lead_below), (x + 0.25, LEAD_THICKNESS / 2.0, standoff + 0.3))
        asm.pin(pin, (x, 0.0, 0.0), connector="ic-lead", shape="flat", size=(0.5, LEAD_THICKNESS),
                length=lead_below)


def chip(asm, pins=("1", "2"), length=2.0, width=1.25, height=0.5, term=0.35, body_mat=None,
         top_mat=None, marking=None):
    """Two-terminal SMD chip (resistor / MLCC). The bottom of the terminations is the seating plane."""
    part = asm.part()
    body_mat = body_mat or M.CERAMIC_WHITE
    inner = length - 2.0 * term
    part.box(body_mat, (0.0, 0.0, height / 2.0), (inner, width, height - 0.04))
    for sign, pin in ((-1.0, pins[0]), (1.0, pins[1])):
        centre_x = sign * (length / 2.0 - term / 2.0)
        part.box(M.TIN, (centre_x, 0.0, height / 2.0), (term, width + 0.02, height))
        asm.pin(pin, (centre_x, 0.0, 0.0), connector="smd-pad", shape="rect", size=(term, width), length=0.0)
    if top_mat:
        part.box(top_mat, (0.0, 0.0, height - 0.01), (inner - 0.1, width - 0.16, 0.03))
    if marking:
        part.text(M.INK_WHITE, marking, min(0.55, width * 0.42), at=(0.0, 0.0, height + 0.005 + DECAL))


def inductor_smd(asm, pins=("1", "2"), size=6.0, height=4.5, marking="100"):
    """Shielded SMD power inductor (ferrite body with two bottom/side terminals)."""
    part = asm.part()
    corner = size * 0.18
    half = size / 2.0
    outline = [(-half + corner, -half), (half - corner, -half), (half, -half + corner), (half, half - corner),
               (half - corner, half), (-half + corner, half), (-half, half - corner), (-half, -half + corner)]
    part.prism(M.FERRITE, outline, 0.08, height, crease=0.0)
    part.disc(M.GREY_DARK, (0.0, 0.0, height + 0.01), size * 0.36, segments=20)
    part.text(M.INK_WHITE, marking, size * 0.2, at=(0.0, 0.0, height + 0.01 + DECAL))
    for sign, pin in ((-1.0, pins[0]), (1.0, pins[1])):
        part.box2(M.TIN, (sign * (half - 1.3), -size * 0.3, 0.0), (sign * (half + 0.02), size * 0.3, 0.9))
        asm.pin(pin, (sign * (half - 0.65), 0.0, 0.0), connector="smd-pad", shape="rect",
                size=(1.3, size * 0.6), length=0.0)
