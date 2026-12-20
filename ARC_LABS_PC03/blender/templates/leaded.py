"""Through-hole leaded packages: axial, radial, TO-92 and TO-220 families.

Frame: leads enter the seating plane Z = 0, the marked/front side faces -Y (the viewer).
Polarised two-lead parts put the positive/anode lead at -X and the negative/cathode lead at +X.
"""
from __future__ import annotations

import math

from nlgen.geometry import circle_points, round_corners, rounded_rect
from nlgen.materials import M

from .common import DECAL, LEAD_BELOW, formed_lead, lead, marking as mark_lines

BAND_MATERIALS = (M.BAND1, M.BAND2, M.BAND3, M.BAND4)


# --------------------------------------------------------------------------- axial family
def axial(asm, pins=("1", "2"), body_len=6.3, body_dia=2.4, lead_dia=0.55, pitch=10.16,
          style="resistor", body_mat=None, band=None, band_parameter="resistance",
          standoff=0.25, below=LEAD_BELOW):
    """Axial package lying on the board. ``style``: resistor | inductor | epoxy | glass | reed."""
    part = asm.part()
    radius = body_dia / 2.0
    axis_z = standoff + radius
    half = pitch / 2.0
    length = body_len
    for sign, pin in ((-1.0, pins[0]), (1.0, pins[1])):
        path = round_corners(
            [(sign * (length / 2.0 - 0.2), 0.0, axis_z), (sign * half, 0.0, axis_z), (sign * half, 0.0, -below)],
            radius=min(1.0, axis_z), steps=3,
        )
        part.tube(M.TIN, path, lead_dia / 2.0, segments=6)
        asm.pin(pin, (sign * half, 0.0, 0.0), connector="tht-lead", size=(lead_dia,), length=below)

    with asm.at((0.0, 0.0, axis_z), rot=(0.0, 90.0, 0.0)):  # local +Z -> component +X
        if style in ("resistor", "inductor"):
            end = min(1.7, length * 0.27)
            waist_r = radius * 0.86
            profile = [
                (0.0, -length / 2.0), (radius * 0.55, -length / 2.0), (radius, -length / 2.0 + 0.4),
                (radius, -length / 2.0 + end - 0.25), (waist_r, -length / 2.0 + end + 0.15),
                (waist_r, length / 2.0 - end - 0.15), (radius, length / 2.0 - end + 0.25),
                (radius, length / 2.0 - 0.4), (radius * 0.55, length / 2.0), (0.0, length / 2.0),
            ]
            default = M.RESISTOR_BODY if style == "resistor" else M.INDUCTOR_GREEN
            part.revolve(body_mat or default, profile, segments=14, soft=True)
            waist = length - 2.0 * end - 0.3
            for fraction, material in zip((-0.36, -0.14, 0.08, 0.38), BAND_MATERIALS):
                centre = fraction * waist
                part.arc_band(material, waist_r + 0.02, centre - 0.26, centre + 0.26, 0.0, 360.0, segments=14)
                asm.dynamic(material, "value-colour-band", band_parameter)
        elif style == "epoxy":
            chamfer = 0.25
            profile = [
                (0.0, -length / 2.0), (radius - chamfer, -length / 2.0), (radius, -length / 2.0 + chamfer),
                (radius, length / 2.0 - chamfer), (radius - chamfer, length / 2.0), (0.0, length / 2.0),
            ]
            part.revolve(body_mat or M.EPOXY, profile, segments=14)
            if band:
                part.arc_band(band, radius + 0.02, length / 2.0 - length * 0.27, length / 2.0 - length * 0.1,
                              0.0, 360.0, segments=14)
        elif style == "glass":
            profile = [
                (0.0, -length / 2.0), (radius * 0.6, -length / 2.0), (radius, -length / 2.0 + radius * 0.5),
                (radius, length / 2.0 - radius * 0.5), (radius * 0.6, length / 2.0), (0.0, length / 2.0),
            ]
            part.cyl(M.COPPER, (0.0, 0.0, -length / 2.0 + 0.1), (0.0, 0.0, -0.15), radius * 0.55, segments=8)
            part.cyl(M.COPPER, (0.0, 0.0, 0.15), (0.0, 0.0, length / 2.0 - 0.1), radius * 0.55, segments=8)
            part.cyl(M.STEEL_DARK, (0.0, 0.0, -0.15), (0.0, 0.0, 0.15), radius * 0.35, segments=8)
            part.revolve(body_mat or M.GLASS_AMBER, profile, segments=12, soft=True)
            if band:
                part.arc_band(band, radius + 0.02, length / 2.0 - length * 0.3, length / 2.0 - length * 0.12,
                              0.0, 360.0, segments=12)
        elif style == "reed":
            profile = [
                (0.0, -length / 2.0), (radius * 0.45, -length / 2.0), (radius, -length / 2.0 + radius),
                (radius, length / 2.0 - radius), (radius * 0.45, length / 2.0), (0.0, length / 2.0),
            ]
            part.box(M.STEEL, (0.07, 0.0, (-length / 2.0 + 0.7) / 2.0), (0.1, radius * 0.9, length / 2.0 + 0.7))
            part.box(M.STEEL, (-0.07, 0.0, (length / 2.0 - 0.7) / 2.0), (0.1, radius * 0.9, length / 2.0 + 0.7))
            part.revolve(M.GLASS, profile, segments=12, soft=True)
        else:
            raise ValueError(f"unknown axial style {style!r}")


# --------------------------------------------------------------------------- radial capacitors
def _kinked_leads(asm, part, pins, pitch, lead_dia, body_radius, centre_z, standoff, below):
    for sign, pin in ((-1.0, pins[0]), (1.0, pins[1])):
        end_x = sign * pitch / 2.0
        inner_x = sign * min(pitch / 2.0, body_radius * 0.6)
        inner_z = centre_z - math.sqrt(max(body_radius ** 2 - inner_x ** 2, 0.0)) + 0.5
        if abs(inner_x - end_x) < 1e-6:
            path = [(inner_x, 0.0, inner_z), (end_x, 0.0, -below)]
        else:
            path = [(inner_x, 0.0, inner_z), (end_x, 0.0, standoff * 0.45), (end_x, 0.0, -below)]
        part.tube(M.TIN, path, lead_dia / 2.0, segments=6)
        asm.pin(pin, (end_x, 0.0, 0.0), connector="tht-lead", size=(lead_dia,), length=below)


def cap_disc(asm, pins=("1", "2"), dia=5.0, thick=2.5, pitch=5.08, lead_dia=0.5, marking="104",
             mat=None, ink=None, standoff=2.5, below=LEAD_BELOW):
    """Coated disc (ceramic disc capacitor, disc thermistor)."""
    part = asm.part()
    radius = dia / 2.0
    centre_z = standoff + radius
    _kinked_leads(asm, part, pins, pitch, lead_dia, radius, centre_z, standoff, below)
    with asm.at((0.0, 0.0, centre_z), rot=(90.0, 0.0, 0.0)):  # disc axis along Y, +Z face to the viewer
        half = thick / 2.0
        profile = [(0.0, -half), (radius * 0.72, -half), (radius, -half * 0.35),
                   (radius, half * 0.35), (radius * 0.72, half), (0.0, half)]
        part.revolve(mat or M.CERAMIC_TAN, profile, segments=20, soft=True)
        if marking:
            part.text(ink or M.INK_BLACK, marking, min(1.3, dia * 0.24), at=(0.0, 0.0, half + DECAL))


def cap_electrolytic(asm, pins=("pos", "neg"), dia=6.3, height=11.0, pitch=2.5, lead_dia=0.5,
                     below=LEAD_BELOW, marking=("100uF", "25V")):
    """Radial aluminium electrolytic can. Negative stripe faces +X (negative lead side)."""
    part = asm.part()
    radius = dia / 2.0
    base = 0.15
    top = base + height
    lead(asm, part, pins[0], -pitch / 2.0, 0.0, base + 0.5, lead_dia, below)
    lead(asm, part, pins[1], pitch / 2.0, 0.0, base + 0.5, lead_dia, below)
    part.cyl(M.RUBBER, (0.0, 0.0, 0.0), (0.0, 0.0, base + 0.1), radius - 0.5, segments=16)
    sleeve = [
        (radius - 0.6, base), (radius - 0.25, base), (radius, base + 0.25), (radius, base + 1.3),
        (radius - 0.28, base + 1.6), (radius - 0.28, base + 2.0), (radius, base + 2.3),
        (radius, top - 0.45), (radius - 0.45, top), (radius - 0.9, top),
    ]
    part.revolve(M.CAP_SLEEVE, sleeve, segments=20)
    part.revolve(M.ALU, [(radius - 0.9, top), (0.0, top)], segments=20)
    part.box(M.STEEL_DARK, (0.0, 0.0, top + 0.01), (dia * 0.5, 0.12, 0.02))
    part.box(M.STEEL_DARK, (0.0, 0.0, top + 0.01), (0.12, dia * 0.5, 0.02))
    part.arc_band(M.CAP_STRIPE, radius + 0.02, base + 2.6, top - 0.9, -30.0, 30.0, segments=6)
    span = top - base - 3.9
    for index in range(3):
        centre = base + 3.0 + span * (index + 0.5) / 3.0
        part.arc_band(M.INK_BLACK, radius + 0.04, centre - 0.16, centre + 0.16, -11.0, 11.0, segments=3)
    for index, line in enumerate(marking):
        part.text_wrap(M.INK_WHITE, line, 0.9, radius + DECAL, (base + top) / 2.0 + 0.9 - index * 1.5,
                       center_deg=-78.0)


def cap_tantalum(asm, pins=("pos", "neg"), dia=5.5, height=7.5, pitch=2.54, lead_dia=0.5,
                 standoff=2.2, below=LEAD_BELOW, marking=("10", "25")):
    """Dipped radial tantalum bead. The '+' mark sits above the positive lead (-X)."""
    part = asm.part()
    radius = dia / 2.0
    lead(asm, part, pins[0], -pitch / 2.0, 0.0, standoff + height * 0.25, lead_dia, below)
    lead(asm, part, pins[1], pitch / 2.0, 0.0, standoff + height * 0.25, lead_dia, below)
    with asm.at((0.0, 0.0, standoff), scale=(1.0, 0.72, 1.0)):
        profile = [(0.0, 0.0), (radius * 0.42, height * 0.05), (radius * 0.85, height * 0.25),
                   (radius, height * 0.5), (radius * 0.9, height * 0.74), (radius * 0.55, height * 0.94),
                   (0.0, height)]
        part.revolve(M.TANTALUM, profile, segments=16, soft=True)
        for index, line in enumerate(marking):
            part.text_wrap(M.INK_BLACK, line, 0.85, radius + 0.04, height * 0.62 - index * 1.35,
                           center_deg=-78.0)
        part.text_wrap(M.INK_BLACK, "+", 1.0, radius * 0.97 + 0.04, height * 0.4, center_deg=-125.0)


def cap_film(asm, pins=("1", "2"), length=7.2, width=2.5, height=6.5, pitch=5.0, lead_dia=0.5,
             below=LEAD_BELOW, marking=("0.1", "63-")):
    """Boxed film capacitor (WIMA MKS2 style)."""
    part = asm.part()
    base = 0.3
    lead(asm, part, pins[0], -pitch / 2.0, 0.0, base + 0.3, lead_dia, below)
    lead(asm, part, pins[1], pitch / 2.0, 0.0, base + 0.3, lead_dia, below)
    part.prism(M.FILM_RED, rounded_rect(length, width, 0.35), base, base + height)
    with asm.at((0.0, -width / 2.0 - DECAL, base + height / 2.0), rot=(90.0, 0.0, 0.0)):
        mark_lines(part, M.INK_WHITE, marking, 1.1, (0.0, 0.0, 0.0))


def cap_trimmer(asm, pins=("1", "2"), dia=6.0, height=4.6, pitch=5.0, below=LEAD_BELOW):
    """Small ceramic trimmer capacitor with a slotted rotor on top."""
    part = asm.part()
    radius = dia / 2.0
    lead(asm, part, pins[0], -pitch / 2.0, 0.0, 0.8, 0.7, below, square=True)
    lead(asm, part, pins[1], pitch / 2.0, 0.0, 0.8, 0.7, below, square=True)
    part.revolve(M.CERAMIC_WHITE, [(0.0, 0.4), (radius, 0.4), (radius, 2.6), (0.0, 2.6)], segments=18)
    part.box(M.TIN, (-pitch / 2.0, 0.0, 1.5), (1.2, 1.4, 2.2))
    part.box(M.TIN, (pitch / 2.0, 0.0, 1.5), (1.2, 1.4, 2.2))
    rotor = asm.part("rotor", pivot=(0.0, 0.0, 2.6))
    rotor.revolve(M.BRASS, [(radius * 0.8, 2.6), (radius * 0.8, height - 0.3), (radius * 0.7, height), (0.0, height)],
                  segments=18)
    rotor.box(M.RUBBER, (0.0, 0.0, height + 0.01), (radius * 1.3, 0.55, 0.02))
    rotor.prism(M.STEEL, [(-radius * 0.75, -radius * 0.35), (0.0, -radius * 0.78), (radius * 0.75, -radius * 0.35)],
                height, height + 0.03)
    asm.movable("rotor", "rotary", (0.0, 0.0, 1.0), (0.0, 180.0), parameter="capacitance",
                note_tr="Rotor yarım turda minimumdan maksimum kapasiteye gider.")


def inductor_radial(asm, pins=("1", "2"), dia=9.0, height=12.5, pitch=5.0, lead_dia=0.65,
                    below=LEAD_BELOW, marking="102"):
    """Radial drum-core inductor with a black sleeve."""
    part = asm.part()
    radius = dia / 2.0
    base = 0.3
    top = base + height
    lead(asm, part, pins[0], -pitch / 2.0, 0.0, base + 0.4, lead_dia, below)
    lead(asm, part, pins[1], pitch / 2.0, 0.0, base + 0.4, lead_dia, below)
    part.revolve(M.FERRITE, [(0.0, base), (radius, base), (radius, base + 1.6), (radius - 0.35, base + 1.6)],
                 segments=20)
    part.revolve(M.BLACK, [(radius - 0.35, base + 1.6), (radius - 0.35, top - 1.6)], segments=20)
    part.revolve(M.FERRITE, [(radius - 0.35, top - 1.6), (radius, top - 1.6), (radius, top), (0.0, top)],
                 segments=20)
    part.text(M.INK_WHITE, marking, 1.7, at=(0.0, 0.0, top + DECAL))


# --------------------------------------------------------------------------- LEDs and optics
def _lens(part, material, radius, base, total_height, segments=16):
    profile = [(radius, base), (radius, base + total_height - radius)]
    for step in range(1, 7):
        angle = math.radians(15.0 * step)
        profile.append((radius * math.cos(angle), base + total_height - radius + radius * math.sin(angle)))
    profile[-1] = (0.0, base + total_height)
    part.revolve(material, profile, segments=segments, soft=True)


def led(asm, pins=("anode", "cathode"), dia=5.0, standoff=2.0, lens=None, below=LEAD_BELOW):
    """Round through-hole LED. The flange flat and the larger internal anvil mark the cathode (+X)."""
    part = asm.part()
    lens = lens or M.LED_LENS
    radius = dia / 2.0
    base = standoff
    total = dia * 1.72
    part.box(M.TIN, (0.75, 0.0, base + 2.5), (1.5, 0.5, 3.0))
    part.box(M.TIN, (-1.0, 0.0, base + 2.2), (0.7, 0.5, 2.4))
    lead(asm, part, pins[0], -1.27, 0.0, base + 1.2, 0.5, below, square=True)
    lead(asm, part, pins[1], 1.27, 0.0, base + 1.2, 0.5, below, square=True)
    flange = [(min(x, radius), y) for x, y in circle_points(radius + 0.4, 20)]
    part.prism(lens, flange, base, base + 1.0)
    _lens(part, lens, radius, base + 1.0, total - 1.0)
    asm.dynamic(lens, "light-emitter", "color")


def led_rgb(asm, pins=("red", "common", "green", "blue"), dia=5.0, standoff=4.6, below=LEAD_BELOW):
    """5 mm four-lead RGB LED (YSL-R596CR3G4B5C-C10 outline) with leads formed to a 2.54 mm pitch.

    Lead order 1 red, 2 common cathode, 3 green, 4 blue; as on the real part the common lead is the
    longest and the blue one the shortest (the leads are modelled shortened for a breadboard).
    """
    part = asm.part()
    radius = dia / 2.0
    base = standoff
    total = dia * 1.74
    part.box(M.TIN, (0.0, 0.0, base + 2.3), (3.6, 0.5, 2.6))
    exits = (-1.905, -0.635, 0.635, 1.905)
    ends = (-3.81, -1.27, 1.27, 3.81)
    lengths = (below, below + 1.0, below - 0.5, below - 1.0)
    for exit_x, end_x, pin, lead_below in zip(exits, ends, pins, lengths):
        formed_lead(asm, part, pin, (exit_x, 0.0, base + 1.0), (end_x, 0.0), drop=2.0, run=2.2,
                    section=(0.5, 0.5), below=lead_below)
    part.prism(M.LED_LENS_RGB, circle_points(radius + 0.4, 20), base, base + 1.0)
    _lens(part, M.LED_LENS_RGB, radius, base + 1.0, total - 1.0)
    asm.dynamic(M.LED_LENS_RGB, "light-emitter", "color")


def ldr(asm, pins=("1", "2"), dia=5.1, flat=4.3, thick=2.0, lead_exit=3.4, pitch=2.54,
        standoff=5.0, below=LEAD_BELOW):
    """CdS photoresistor (GL55xx): disc with two flats and a serpentine track on top."""
    part = asm.part()
    outline = [(x, max(-flat / 2.0, min(flat / 2.0, y))) for x, y in circle_points(dia / 2.0, 20)]
    for sign, pin in ((-1.0, pins[0]), (1.0, pins[1])):
        formed_lead(asm, part, pin, (sign * lead_exit / 2.0, 0.0, standoff + 0.4), (sign * pitch / 2.0, 0.0),
                    drop=1.6, run=1.6, section=(0.45, 0.45), below=below)
    top = standoff + thick
    part.prism(M.CERAMIC_WHITE, outline, standoff, top, cap_materials=(M.CERAMIC_WHITE, M.LDR_FACE))
    step = 0.62
    for index in range(-2, 3):
        part.box(M.LDR_TRACK, (0.0, index * step, top + 0.012), (3.3, 0.24, 0.02))
    for index in range(-2, 2):
        end_x = 1.53 if index % 2 == 0 else -1.53
        part.box(M.LDR_TRACK, (end_x, (index + 0.5) * step, top + 0.012), (0.24, step + 0.24, 0.02))


def thermistor_bead(asm, pins=("1", "2"), dia=3.3, pitch=2.54, lead_dia=0.6, standoff=4.0,
                    mat=None, below=LEAD_BELOW):
    """Epoxy-coated bead thermistor (NTC)."""
    part = asm.part()
    radius = dia / 2.0
    lead(asm, part, pins[0], -pitch / 2.0, 0.0, standoff + radius * 0.6, lead_dia, below)
    lead(asm, part, pins[1], pitch / 2.0, 0.0, standoff + radius * 0.6, lead_dia, below)
    profile = []
    for step in range(0, 9):
        angle = math.radians(-90.0 + 22.5 * step)
        profile.append((radius * math.cos(angle) if 0 < step < 8 else 0.0,
                        standoff + radius * 1.15 * (1.0 + math.sin(angle))))
    part.revolve(mat or M.THERMISTOR, profile, segments=14, soft=True)


def buzzer(asm, pins=("pos", "neg"), dia=12.0, height=9.5, pitch=7.6, lead_dia=0.6, hole=2.3,
           plus_mark=True, below=LEAD_BELOW):
    """Cylindrical buzzer / piezo sounder with a real sound port on top."""
    part = asm.part()
    radius = dia / 2.0
    base = 0.05
    top = base + height
    lead(asm, part, pins[0], -pitch / 2.0, 0.0, base + 0.5, lead_dia, below)
    lead(asm, part, pins[1], pitch / 2.0, 0.0, base + 0.5, lead_dia, below)
    profile = [(0.0, base), (radius, base), (radius, top - 0.6), (radius - 0.6, top),
               (hole / 2.0, top), (hole / 2.0, top - 2.6), (0.0, top - 2.6)]
    part.revolve(M.BLACK, profile, segments=24)
    if plus_mark:
        part.text(M.INK_WHITE, "+", 1.8, at=(-radius * 0.55, 0.0, top + DECAL))


def photodiode(asm, pins=("anode", "cathode"), length=4.5, width=4.0, height=2.0, pitch=5.08,
               overall_height=5.5, chip=3.0):
    """Flat clear PIN photodiode (Vishay BPW34, drawing 6.544-5315.01-4).

    The body rests on the seating plane. Both flat leads leave the short ends of the package at the
    parting line and run down outside the body; the small tab on the +X lead is the cathode marking.
    """
    part = asm.part()
    below = overall_height - height   # lead length under the body
    parting_z = height - 0.7          # the lead frame leaves the package 0.7 mm below its top
    lead_x = pitch / 2.0
    part.box(M.TIN, (0.0, 0.0, parting_z), (2.0 * lead_x, 2.4, 0.2))
    part.box(M.STEEL_DARK, (0.0, 0.0, parting_z + 0.22), (chip, chip, 0.25))
    for side, pin in ((-1.0, pins[0]), (1.0, pins[1])):
        part.box2(M.TIN, (side * lead_x - 0.15, -0.35, -below), (side * lead_x + 0.15, 0.35, parting_z + 0.1))
        asm.pin(pin, (side * lead_x, 0.0, 0.0), connector="tht-lead", shape="flat", size=(0.7, 0.3), length=below)
    part.box(M.TIN, (lead_x, 0.55, parting_z - 0.45), (0.3, 0.4, 0.5))
    part.prism(M.LENS_CLEAR, rounded_rect(length, width, 0.25), 0.0, height)
    part.prism(M.LENS_CLEAR, rounded_rect(length + 0.15, width + 0.3, 0.25), parting_z - 0.1, parting_z + 0.1)


def ir_receiver(asm, pins=("out", "gnd", "vs"), width=5.0, body_depth=2.8, height=6.95, lens_radius=2.0,
                lens_top=5.55, pitch=2.54, standoff=1.3, below=LEAD_BELOW):
    """38 kHz IR receiver module (Vishay TSOP382.., Minicast package, drawing 6.550-5263.01-4).

    Dark epoxy body 5.0 x 6.95 x 2.8 mm with a 4 mm wide lens bulge on the front (-Y), 4.8 mm deep
    overall. Seen from the lens side with the leads down the pins are 1 = OUT, 2 = GND, 3 = VS.
    The lead centre line is 1.2 mm in front of the back face; the lead shoulders hold the body
    1.3 mm above the seating plane.
    """
    part = asm.part()
    base = standoff
    back = 1.2
    front = back - body_depth
    for index, pin in enumerate(pins):
        lead(asm, part, pin, (index - 1) * pitch, 0.0, base + 0.6, 0.5, below, square=True)
    part.prism(M.LENS_DARK, rounded_rect(width, body_depth, 0.3, center=(0.0, (back + front) / 2.0)),
               base, base + height)
    crown = base + lens_top - lens_radius
    part.cyl(M.LENS_DARK, (0.0, front, base), (0.0, front, crown), lens_radius, segments=16, caps=(True, False))
    with asm.at((0.0, front, crown)):
        dome = [(lens_radius, 0.0), (lens_radius * 0.92, lens_radius * 0.38), (lens_radius * 0.71, lens_radius * 0.71),
                (lens_radius * 0.38, lens_radius * 0.92), (0.0, lens_radius)]
        part.revolve(M.LENS_DARK, dome, segments=16, soft=True)


# --------------------------------------------------------------------------- transistor outlines
def to92(asm, pins=("1", "2", "3"), marking=("2N", "3904"), style="to92", standoff=4.2,
         lead_pitch=2.54, below=LEAD_BELOW):
    """TO-92 (or flat 'ua' SIP) with leads formed to ``lead_pitch``. Pin 1 is at -X seen from the flat."""
    part = asm.part()
    base = standoff
    if style == "to92":
        radius, centre_y, flat_y, height = 2.35, -0.25, -1.5, 4.8
        start = math.degrees(math.asin((flat_y - centre_y) / radius))
        outline = []
        for step in range(15):
            angle = math.radians(start + (180.0 - 2.0 * start) * step / 14.0)
            outline.append((radius * math.cos(angle), centre_y + radius * math.sin(angle)))
        part.prism(M.EPOXY, outline, base, base + height, crease=40.0)
        text_height = 0.85
    elif style == "ua":
        width, thick, height, flat_y = 4.09, 1.52, 3.02, -0.76
        outline = [(-width / 2.0, thick / 2.0), (-width / 2.0, flat_y + 0.4), (-width / 2.0 + 0.4, flat_y),
                   (width / 2.0 - 0.4, flat_y), (width / 2.0, flat_y + 0.4), (width / 2.0, thick / 2.0)]
        part.prism(M.EPOXY, outline, base, base + height, crease=30.0)
        text_height = 0.7
    else:
        raise ValueError(f"unknown TO-92 style {style!r}")
    with asm.at((0.0, flat_y - DECAL, base + height * 0.55), rot=(90.0, 0.0, 0.0)):
        mark_lines(part, M.INK_LASER, marking, text_height, (0.0, 0.0, 0.0))
    for exit_x, end_x, pin in zip((-1.27, 0.0, 1.27), (-lead_pitch, 0.0, lead_pitch), pins):
        formed_lead(asm, part, pin, (exit_x, 0.0, base + 0.3), (end_x, 0.0), drop=1.2, run=1.8,
                    section=(0.45, 0.4), below=below)


def to220(asm, pins=("1", "2", "3"), marking=("IRLZ44N",), standoff=3.6, below=LEAD_BELOW):
    """TO-220AB standing on its leads: metal tab at the back (+Y), marking on the front (-Y)."""
    part = asm.part()
    base = standoff
    width = 10.0
    tab_top = base + 15.6
    outline = [(base, -width / 2.0), (base, width / 2.0), (tab_top - 1.0, width / 2.0),
               (tab_top, width / 2.0 - 1.0), (tab_top, -width / 2.0 + 1.0), (tab_top - 1.0, -width / 2.0)]
    hole = circle_points(1.85, 14, center=(tab_top - 2.8, 0.0))
    part.prism(M.STEEL, outline, 1.28, 2.55, axis="y", holes=[hole], crease=30.0)
    section = [(-1.95, base), (1.28, base), (1.28, base + 9.2), (-1.35, base + 9.2), (-1.95, base + 8.4)]
    part.prism(M.EPOXY, section, -width / 2.0, width / 2.0, axis="x", crease=0.0)
    with asm.at((0.0, -1.95 - DECAL, base + 4.4), rot=(90.0, 0.0, 0.0)):
        mark_lines(part, M.INK_LASER, marking, 1.0, (0.0, 0.0, 0.0))
    for index, pin in enumerate(pins):
        x = (index - 1) * 2.54
        part.box2(M.TIN, (x - 0.65, -0.25, base - 3.0), (x + 0.65, 0.25, base + 0.2))
        part.box2(M.TIN, (x - 0.4, -0.25, -below), (x + 0.4, 0.25, base - 3.0))
        asm.pin(pin, (x, 0.0, 0.0), connector="tht-lead", shape="flat", size=(0.8, 0.5), length=below)
    asm.pin(pins[1], (0.0, 2.55, tab_top - 2.8), direction=(0.0, 1.0, 0.0), cp="tab", connector="mounting-tab",
            shape="flat", size=(width, 1.27), length=None,
            note="Metal soğutucu sekmesi orta bacağa elektriksel olarak bağlıdır.")
