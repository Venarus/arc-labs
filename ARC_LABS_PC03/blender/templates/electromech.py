"""Electromechanical parts: potentiometers, switches, relay, chokes and motors.

Moving elements (knobs, levers, button caps, shafts) are separate glTF nodes (``PART__*``) with their
pivot at the node origin, declared through ``asm.movable`` so a 3D engine can animate them.
"""
from __future__ import annotations

import math

from nlgen.geometry import circle_points, rounded_rect
from nlgen.materials import M

from .common import DECAL, lead, marking as mark_lines

SWITCH_LEAD = 3.5


def _flat_pin(asm, part, pin, x, y, z_top, width=0.7, thick=0.3, below=SWITCH_LEAD, connector="tht-lead",
              along="x"):
    size = (width, thick) if along == "x" else (thick, width)
    part.box2(M.TIN, (x - size[0] / 2.0, y - size[1] / 2.0, -below), (x + size[0] / 2.0, y + size[1] / 2.0, z_top))
    if pin is not None:
        asm.pin(pin, (x, y, 0.0), connector=connector, shape="flat", size=(width, thick), length=below)


# --------------------------------------------------------------------------- potentiometers
def trimmer_pot(asm, pins=("p1", "p2", "p3"), width=6.60, depth=6.99, height=4.88, marking=("3362P", "103")):
    """Bourns 3362P single-turn top-adjust trimmer, dimensions from the manufacturer's drawing.

    Body 6.60 mm wide (along the row of pins 1 and 3), 6.99 mm deep and 4.88 mm high on 0.25 mm standoffs.
    Pins 1 and 3 are 5.08 mm apart, 3.53 mm behind the marked front edge; pin 2 (wiper) is 2.54 mm further
    back on the centre line. The adjustment rotor is 3.84 mm behind the front edge; pins are 0.46 mm in
    diameter and 5.46 mm long. Origin: centre of the pin pattern, as before.
    """
    part = asm.part()
    base = 0.25
    row_y = -1.27                       # pins 1 and 3
    front = row_y - 3.53
    centre_y = front + depth / 2.0
    rotor_y = front + 3.84
    part.prism(M.BLUE, rounded_rect(width, depth, 0.5, center=(0.0, centre_y)), base, height)
    for (x, y), pin in zip(((-2.54, row_y), (0.0, row_y + 2.54), (2.54, row_y)), pins):
        lead(asm, part, pin, x, y, base + 0.4, 0.46, 5.46)
    with asm.at((0.0, front - DECAL, (base + height) / 2.0), rot=(90.0, 0.0, 0.0)):
        mark_lines(part, M.INK_WHITE, marking, 0.9, (0.0, 0.0, 0.0))
    for x, label in ((-2.6, "1"), (2.6, "3")):
        part.text(M.INK_WHITE, label, 0.7, at=(x, front + 0.75, height + DECAL))
    rotor = asm.part("wiper", pivot=(0.0, rotor_y, height))
    rotor.cyl(M.WHITE, (0.0, rotor_y, height - 0.02), (0.0, rotor_y, height + 0.28), 2.3, segments=18)
    rotor.box(M.RUBBER, (0.0, rotor_y, height + 0.29), (0.6, 4.0, 0.02))
    rotor.prism(M.RUBBER, [(-0.7, rotor_y + 1.2), (0.7, rotor_y + 1.2), (0.0, rotor_y + 2.1)], height + 0.28, height + 0.3)
    asm.movable("wiper", "rotary", (0.0, 0.0, 1.0), (120.0, -120.0), parameter="position",
                note_tr="Tek tur ayar (ayar açısı 240°). Konum 0: süpürge 1 numaralı uçta (tam saat yönü tersi, "
                        "+120°); konum 1: süpürge 3 numaralı uçta (tam saat yönü, -120°). Üstten bakışta saat yönü, "
                        "yukarı eksen etrafında negatif açıdır.")


def rotary_pot(asm, pins=("p1", "p2", "p3"), shaft_len=20.0):
    """Bourns PTV09A-4 (horizontal / rear mount, bushingless) 9 mm potentiometer, shaft normal to the board.

    Recommended PCB layout of the manufacturer: terminals 1-2-3 in a row with 2.5 mm pitch, the two
    mounting lugs 7.0 mm behind that row on the shaft centre line and 10.6 mm apart. The body is
    10.0 mm wide, 6.8 mm high and ends 5.5 mm behind the shaft axis; the shaft tip is ``shaft_len``
    above the board. Origin: centre between the terminal row and the lug line.
    """
    part = asm.part()
    width, body_h = 10.0, 6.8
    axis_y = 3.5
    back, front = axis_y + 5.5, axis_y - 5.3
    base = 0.3
    collar_top = body_h + 1.2
    part.box2(M.BLACK, (-width / 2.0, front, base), (width / 2.0, back, base + 4.2))
    part.box2(M.BLACK, (-3.9, -4.4, base), (3.9, front, base + 3.0))
    part.box2(M.STEEL, (-width / 2.0 - 0.05, front + 0.4, base + 4.2), (width / 2.0 + 0.05, back + 0.05, body_h))
    part.cyl(M.STEEL, (0.0, axis_y, body_h), (0.0, axis_y, collar_top), 3.5, segments=18)
    for index, pin in enumerate(pins):
        _flat_pin(asm, part, pin, (index - 1) * 2.5, -3.5, base + 1.0, width=1.0, thick=0.3, below=3.8)
    for sign in (-1.0, 1.0):
        part.box2(M.STEEL, (sign * 5.3 - 0.2, axis_y - 1.0, -3.8), (sign * 5.3 + 0.2, axis_y + 1.0, body_h - 0.5))
    shaft = asm.part("shaft", pivot=(0.0, axis_y, collar_top))
    top = shaft_len
    outline = [(x, axis_y + min(y, 1.5)) for x, y in circle_points(3.0, 18)]
    shaft.cyl(M.ALU, (0.0, axis_y, collar_top), (0.0, axis_y, top - 7.0), 3.0, segments=18)
    shaft.prism(M.ALU, outline, top - 7.0, top)
    asm.movable("shaft", "rotary", (0.0, 0.0, 1.0), (-140.0, 140.0), parameter="position",
                note_tr="Mil -140°..+140° döner (mekanik açı 280°); düz yüzey orta konumda arkaya bakar.")


def cm_choke(asm, pins=("p1", "p2", "p3", "p4")):
    """Upright toroidal common-mode choke on a plastic base, two windings on opposite halves."""
    part = asm.part()
    base_h = 1.6
    part.prism(M.BLACK, rounded_rect(13.0, 9.6, 0.8), 0.2, 0.2 + base_h)
    centre_z = 0.2 + base_h + 5.7
    with asm.at((0.0, 0.0, centre_z), rot=(90.0, 0.0, 0.0)):  # toroid axis along Y
        core = [(3.0, -2.2), (5.5, -2.2), (5.5, 2.2), (3.0, 2.2), (3.0, -2.2)]
        part.revolve(M.INDUCTOR_GREEN, core, segments=28)
        winding = [(2.6, -2.6), (5.9, -2.6), (5.9, 2.6), (2.6, 2.6), (2.6, -2.6)]
        part.revolve(M.COPPER, winding, segments=12, start_deg=108.0, sweep_deg=144.0)
        part.revolve(M.COPPER, winding, segments=12, start_deg=-72.0, sweep_deg=144.0)
    for (x, y), pin in zip(((-5.08, -3.81), (-5.08, 3.81), (5.08, 3.81), (5.08, -3.81)), pins):
        lead(asm, part, pin, x, y, 0.2 + base_h + 0.5, 0.7, 4.0)
        part.tube(M.COPPER, [(x, y, 0.2 + base_h), (x * 0.92, y * 0.55, centre_z - 4.6)], 0.3, segments=5)


# --------------------------------------------------------------------------- switches
def tact_button(asm, pins=("p1", "p2", "p3", "p4"), body=6.0, height=4.3, span=(7.62, 5.08), cap=None):
    """6 x 6 mm tactile switch with legs formed for a breadboard (7.62 x 5.08 mm)."""
    part = asm.part()
    half = body / 2.0
    part.prism(M.BLACK, rounded_rect(body, body, 0.4), 0.1, 3.1)
    part.prism(M.STEEL, rounded_rect(body, body, 0.4), 3.1, 3.45)
    for corner_x in (-1.0, 1.0):
        for corner_y in (-1.0, 1.0):
            part.disc(M.BLACK, (corner_x * 2.2, corner_y * 2.2, 3.46), 0.45, segments=8)
    positions = ((-span[0] / 2.0, span[1] / 2.0), (span[0] / 2.0, span[1] / 2.0),
                 (-span[0] / 2.0, -span[1] / 2.0), (span[0] / 2.0, -span[1] / 2.0))
    for (x, y), pin in zip(positions, pins):
        side = 1.0 if x > 0 else -1.0
        exit_y = math.copysign(2.25, y)
        path = [(side * (half - 0.2), exit_y, 1.3), (side * (half + 0.45), exit_y, 1.2), (x, y, 0.2), (x, y, -SWITCH_LEAD)]
        part.bar(M.TIN, path, 0.3, 0.7, up=(1.0, 0.0, 0.0))
        asm.pin(pin, (x, y, 0.0), connector="tht-lead", shape="flat", size=(0.7, 0.3), length=SWITCH_LEAD)
    button = asm.part("cap", pivot=(0.0, 0.0, 3.45))
    button.cyl(cap or M.BLACK, (0.0, 0.0, 3.3), (0.0, 0.0, height), 1.75, segments=18)
    asm.movable("cap", "push", (0.0, 0.0, -1.0), (0.0, 0.25), parameter="pressed",
                note_tr="Basıldığında 0,25 mm aşağı iner; bırakıldığında geri döner (anlık).")


def toggle_switch(asm, pins=("p1", "p2", "p3")):
    """Miniature SPDT toggle (MTS-102 style). Origin: centre of the body bottom, lugs point down."""
    part = asm.part()
    length, width, body_h = 13.2, 7.9, 9.4
    part.box2(M.BLUE, (-length / 2.0, -width / 2.0, 0.0), (length / 2.0, width / 2.0, body_h - 1.2))
    part.box2(M.STEEL, (-length / 2.0 - 0.05, -width / 2.0 - 0.05, body_h - 1.2), (length / 2.0 + 0.05, width / 2.0 + 0.05, body_h))
    bush_top = body_h + 8.9
    part.cyl(M.STEEL, (0.0, 0.0, body_h), (0.0, 0.0, bush_top), 3.0, segments=18)
    part.prism(M.STEEL, circle_points(4.6, 6), body_h + 3.0, body_h + 5.0, crease=0.0)
    for index, pin in enumerate(pins):
        x = (index - 1) * 4.7
        part.box2(M.TIN, (x - 1.0, -0.4, -4.0), (x + 1.0, 0.4, 0.3))
        asm.pin(pin, (x, 0.0, -2.5), direction=(0.0, 0.0, -1.0), connector="solder-lug", shape="flat",
                size=(2.0, 0.8), length=4.0)
    lever = asm.part("lever", pivot=(0.0, 0.0, bush_top - 1.0))
    with asm.at((0.0, 0.0, bush_top - 1.0), rot=(0.0, -12.0, 0.0)):
        lever.cyl(M.STEEL, (0.0, 0.0, 0.0), (0.0, 0.0, 9.0), 1.2, radius1=1.6, segments=14)
        lever.revolve(M.STEEL, [(1.6, 9.0), (1.5, 10.0), (0.9, 10.5), (0.0, 10.6)], segments=14, soft=True)
    asm.movable("lever", "rotary", (0.0, 1.0, 0.0), (0.0, 24.0), parameter="position",
                note_tr="Kol iki kararlı konum arasında 24° devrilir; model 1 numaralı uca doğru yatıktır.")


def slide_switch(asm, pins=("p1", "p2", "p3"), pitch=2.54):
    """Miniature SPDT slide switch (SS12D00 style) with a 3 mm actuator."""
    part = asm.part()
    length, width, body_h = 8.6, 3.6, 3.5
    part.box2(M.STEEL, (-length / 2.0, -width / 2.0, 0.6), (length / 2.0, width / 2.0, body_h))
    part.box2(M.BLACK, (-length / 2.0 + 0.3, -width / 2.0 + 0.2, 0.1), (length / 2.0 - 0.3, width / 2.0 - 0.2, 0.6))
    part.box(M.RUBBER, (0.0, 0.0, body_h + 0.005), (4.4, 1.6, 0.02))
    for index, pin in enumerate(pins):
        _flat_pin(asm, part, pin, (index - 1) * pitch, 0.0, 0.4, width=0.5, thick=0.3, below=3.0)
    actuator = asm.part("actuator", pivot=(0.0, 0.0, body_h))
    actuator.box2(M.BLACK, (-2.0, -0.75, body_h - 0.2), (0.0, 0.75, body_h + 3.0))
    asm.movable("actuator", "linear", (1.0, 0.0, 0.0), (0.0, 2.0), parameter="position",
                note_tr="Sürgü 2 mm kayar; modelde 1 numaralı uç tarafındadır (ortak uç 2, 1'e bağlı).")


def dip_switch(asm, positions=4):
    """DIP switch, 2.54 mm pitch. Switch k connects pin k to pin (2n + 1 - k)."""
    part = asm.part()
    length = 2.54 * positions + 1.64
    width, body_h, row = 9.9, 5.6, 7.62
    part.box2(M.BLUE, (-length / 2.0, -width / 2.0, 0.3), (length / 2.0, width / 2.0, body_h))
    surface = body_h + DECAL
    part.text(M.INK_WHITE, "ON", 1.0, at=(-length / 2.0 + 1.5, width / 2.0 - 1.0, surface))
    for index in range(positions):
        x = (index - (positions - 1) / 2.0) * 2.54
        part.box(M.RUBBER, (x, 0.3, body_h + 0.006), (1.3, 4.4, 0.02))
        part.text(M.INK_WHITE, str(index + 1), 0.85, at=(x, -width / 2.0 + 1.0, surface))
        name = f"slider{index + 1}"
        slider = asm.part(name, pivot=(x, -1.0, body_h))
        slider.box2(M.WHITE, (x - 0.55, -1.8, body_h), (x + 0.55, -0.2, body_h + 0.9))
        asm.movable(name, "linear", (0.0, 1.0, 0.0), (0.0, 2.6), parameter=f"switch{index + 1}",
                    note_tr="Sürgü ON yazısına doğru 2,6 mm itildiğinde kontak kapanır.")
        for side, pin_number in ((-1.0, index + 1), (1.0, 2 * positions - index)):
            _flat_pin(asm, part, f"p{pin_number}", x, side * row / 2.0, 0.5, width=0.6, thick=0.25,
                      below=3.3, connector="ic-lead")


def rotary_encoder(asm, shaft_len=15.0):
    """Bourns PEC11R-4xxxF-Sxxxx: 12 mm incremental encoder with push switch, vertical PC pins.

    Seen from the shaft end the manufacturer drawing shows A, C (common) and B along one edge
    (5.0 mm from A to B) and the switch terminals 1 and 2 on the opposite edge. The encoder row is
    7.5 mm and the switch row 7.0 mm from the shaft axis; the lugs are 13.2 mm apart on the shaft
    centre line. ``shaft_len`` is dimension L, measured from the top of the 6.5 mm high body.
    Origin: centre of the pin pattern, so the shaft axis is at y = +0.25.
    """
    part = asm.part()
    width, depth, body_h = 12.5, 13.4, 6.5
    axis_y = 0.25
    near, far = axis_y - depth / 2.0, axis_y + depth / 2.0
    bush_top = body_h + 5.0
    part.box2(M.BLACK, (-width / 2.0, near + 0.6, 0.3), (width / 2.0, far - 0.6, 3.6))
    part.box2(M.BLACK, (-3.6, -7.7, 0.3), (3.6, near + 0.6, 1.8))
    part.box2(M.BLACK, (-3.6, far - 0.6, 0.3), (3.6, 7.7, 1.8))
    part.box2(M.STEEL, (-width / 2.0, near, 3.6), (width / 2.0, far, body_h))
    part.cyl(M.STEEL, (0.0, axis_y, body_h), (0.0, axis_y, bush_top), 3.5, segments=18)
    for x, pin in ((-2.5, "a"), (0.0, "c"), (2.5, "b")):
        _flat_pin(asm, part, pin, x, -7.25, 1.2, width=0.8, thick=0.3)
    for x, pin in ((-2.5, "s1"), (2.5, "s2")):
        _flat_pin(asm, part, pin, x, 7.25, 1.2, width=0.8, thick=0.3)
    for sign in (-1.0, 1.0):
        part.box2(M.STEEL, (sign * 6.6 - 0.2, axis_y - 1.0, -SWITCH_LEAD), (sign * 6.6 + 0.2, axis_y + 1.0, 4.0))
    top = body_h + shaft_len
    shaft = asm.part("shaft", pivot=(0.0, axis_y, bush_top))
    outline = [(x, axis_y + min(y, 1.5)) for x, y in circle_points(3.0, 18)]
    shaft.cyl(M.ALU, (0.0, axis_y, bush_top), (0.0, axis_y, top - 7.0), 3.0, segments=18)
    shaft.prism(M.ALU, outline, top - 7.0, top)
    asm.movable("shaft", "rotary-continuous", (0.0, 0.0, 1.0), (0.0, 360.0), parameter="angle",
                note_tr="Sürekli döner; tur başına 24 kademe/24 darbe (varsayılan).")
    asm.movable("shaft", "push", (0.0, 0.0, -1.0), (0.0, 0.5), parameter="pressed",
                note_tr="Mile basıldığında S1-S2 kontağı kapanır.")


def relay(asm, marking=("SRD-05VDC-SL-C", "10A 250VAC", "10A 30VDC")):
    """Sugar-cube SPDT power relay (Songle SRD / T73). Pins are too thick and off-grid for a breadboard.

    Terminal positions follow the manufacturer's bottom-view drawings: COM on the centre line, the two
    coil pins 2.0 mm further in and 12.0 mm apart, NO and NC 12.2 mm beyond the coil pins and 3.4 mm
    from that end face. Mirrored to the top view used here (COM at -X): NO is the far pin at the
    front (-Y) and NC the far pin at the back (+Y). Origin: centre of the pin pattern.
    """
    part = asm.part()
    length, width, height = 19.0, 15.5, 15.3
    body_x = 7.1 + 3.4 - length / 2.0
    part.prism(M.BLUE, rounded_rect(length, width, 0.8, center=(body_x, 0.0)), 0.4, height)
    for x, y in ((-8.0, -6.3), (-8.0, 6.3), (8.0, -6.3), (8.0, 6.3)):
        part.box(M.BLUE, (body_x + x, y, 0.2), (1.6, 1.6, 0.4))
    mark_lines(part, M.INK_WHITE, marking, 1.05, (body_x, 0.0, height + DECAL))
    layout = (("com", -7.1, 0.0, 1.0), ("coil1", -5.1, -6.0, 0.6), ("coil2", -5.1, 6.0, 0.6),
              ("no", 7.1, -6.0, 1.0), ("nc", 7.1, 6.0, 1.0))
    for pin, x, y, pin_width in layout:
        _flat_pin(asm, part, pin, x, y, 0.6, width=pin_width, thick=0.5, below=3.5)


def rocker_switch(asm, pins=("p1", "p2")):
    """Snap-in SPST rocker (KCD1-101 style). Origin: panel surface under the bezel."""
    part = asm.part()
    part.prism(M.BLACK, rounded_rect(21.0, 15.0, 1.5), 0.0, 2.0,
               holes=[[(-8.2, -5.2), (8.2, -5.2), (8.2, 5.2), (-8.2, 5.2)]])
    part.box2(M.BLACK, (-9.6, -6.5, -12.5), (9.6, 6.5, 0.0))
    part.quad(M.RUBBER, (-8.2, -5.2, 0.4), (8.2, -5.2, 0.4), (8.2, 5.2, 0.4), (-8.2, 5.2, 0.4))
    for sign, pin in ((-1.0, pins[0]), (1.0, pins[1])):
        x = sign * 3.6
        part.box2(M.BRASS, (x - 0.4, -2.4, -20.0), (x + 0.4, 2.4, -12.5))
        asm.pin(pin, (x, 0.0, -17.0), direction=(0.0, 0.0, -1.0), connector="solder-lug", shape="flat",
                size=(4.8, 0.8), length=7.5)
    rocker = asm.part("rocker", pivot=(0.0, 0.0, 1.0))
    with asm.at((0.0, 0.0, 1.0), rot=(0.0, 10.0, 0.0)):
        section = [(-8.0, -0.2), (8.0, -0.2), (8.0, 2.4), (0.0, 1.1), (-8.0, 2.4)]
        mapped = [(z, x) for x, z in section]
        rocker.prism(M.RED, mapped, -5.0, 5.0, axis="y", crease=0.0)
    asm.movable("rocker", "rotary", (0.0, 1.0, 0.0), (0.0, -20.0), parameter="closed",
                note_tr="Basılan taraf 20° devrilir; iki kararlı konum (açık/kapalı).")


# --------------------------------------------------------------------------- motors
def dc_motor(asm, pins=("pos", "neg")):
    """Mabuchi FA-130 size brushed DC motor lying on one of its flats, shaft towards +X."""
    part = asm.part()
    diameter, flats, can = 20.1, 15.1, 25.0
    axis_z = flats / 2.0
    outline = [(y, axis_z + max(-flats / 2.0, min(flats / 2.0, z))) for y, z in circle_points(diameter / 2.0, 28)]
    part.prism(M.STEEL, outline, -can / 2.0, can / 2.0, axis="x")
    part.prism(M.WHITE, [(y * 0.97, axis_z + (z - axis_z) * 0.97) for y, z in outline], -can / 2.0 - 2.1, -can / 2.0, axis="x")
    part.cyl(M.STEEL, (can / 2.0, 0.0, axis_z), (can / 2.0 + 1.7, 0.0, axis_z), 3.0, segments=16)
    part.cyl(M.BRASS, (-can / 2.0 - 2.1, 0.0, axis_z), (-can / 2.0 - 3.2, 0.0, axis_z), 2.5, segments=14)
    for sign, pin in ((-1.0, pins[0]), (1.0, pins[1])):
        y = sign * 6.6
        part.box2(M.BRASS, (-can / 2.0 - 5.6, y - 0.2, axis_z - 1.4), (-can / 2.0 - 1.0, y + 0.2, axis_z + 1.4))
        asm.pin(pin, (-can / 2.0 - 4.4, y, axis_z), direction=(-1.0, 0.0, 0.0), connector="solder-lug",
                shape="flat", size=(2.8, 0.4), length=3.5)
    part.cyl(M.INK_RED, (-can / 2.0 - 2.1, -4.2, axis_z + 3.6), (-can / 2.0 - 2.14, -4.2, axis_z + 3.6), 0.8,
             segments=10, caps=(False, True))
    shaft = asm.part("shaft", pivot=(can / 2.0 + 1.7, 0.0, axis_z))
    shaft.cyl(M.STEEL, (can / 2.0 + 1.7, 0.0, axis_z), (can / 2.0 + 9.4, 0.0, axis_z), 1.0, segments=10)
    asm.movable("shaft", "rotary-continuous", (1.0, 0.0, 0.0), (0.0, 360.0), parameter="angularVelocity",
                note_tr="Mil sürekli döner; yön uygulanan gerilimin kutbuna bağlıdır.")
    asm.attach("shaft_tip", (can / 2.0 + 9.4, 0.0, axis_z), (1.0, 0.0, 0.0), "shaft-output", parent="shaft")


def _plug_strip(asm, name, origin, pin_ids, wire_materials, plastic=None, pitch=2.54):
    """Female 1xN crimp housing standing on its mating face; one contact per wire."""
    count = len(pin_ids)
    part = asm.part(name, pivot=origin)
    with asm.at(origin):
        with asm.at((0.0, 0.0, 14.0), rot=(180.0, 0.0, 0.0)):
            part.socket_block(plastic or M.BLACK, M.RUBBER, (-(count - 1) / 2.0 * pitch, 0.0), count, 1, pitch,
                              0.0, 14.0, hole=0.9, depth=7.0)
        for index, (pin, material) in enumerate(zip(pin_ids, wire_materials)):
            x = (index - (count - 1) / 2.0) * pitch
            part.cyl(material, (x, 0.0, 14.0), (x, 0.0, 15.5), 0.6, segments=6, caps=(False, True))
            asm.pin(pin, (x, 0.0, 0.0), direction=(0.0, 0.0, -1.0), connector="dupont-female", shape="square",
                    size=(0.9,), length=6.5, parent=name)
        asm.attach(f"cable_{name}", (0.0, 0.0, 15.5), (0.0, 0.0, 1.0), "cable-exit", parent=name)


def _ribbon(part, materials, start, end, lift, spacing=1.25, radius=0.6):
    """Preview cable: parallel wires following one cubic Bezier from ``start`` to ``end``."""
    count = len(materials)
    control = [start, (start[0], start[1], start[2] + lift * 0.4),
               (end[0], end[1], end[2] + lift), end]
    path = []
    for step in range(11):
        t = step / 10.0
        weights = ((1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3)
        path.append(tuple(sum(w * p[axis] for w, p in zip(weights, control)) for axis in range(3)))
    for index, material in enumerate(materials):
        offset = (index - (count - 1) / 2.0) * spacing
        part.tube(material, [(x + offset, y, z) for x, y, z in path], radius, segments=5, caps=(False, False))


def servo(asm):
    """SG90 class 9 g micro servo standing on its base, cable ending in a 3-pin female plug."""
    part = asm.part()
    length, width, case_h = 22.8, 12.2, 22.7
    part.prism(M.BLUE, rounded_rect(length, width, 0.8), 0.0, case_h)
    ear_holes = [circle_points(1.05, 10, center=(sign * 13.9, 0.0)) for sign in (-1.0, 1.0)]
    part.prism(M.BLUE, rounded_rect(32.3, width, 1.0), 15.9, 18.4, holes=ear_holes)
    part.cyl(M.BLUE, (-5.4, 0.0, case_h), (-5.4, 0.0, case_h + 4.0), 5.9, segments=20)
    part.cyl(M.BLUE, (1.2, 0.0, case_h), (1.2, 0.0, case_h + 4.0), 2.6, segments=12)
    part.box2(M.BLUE, (-5.4, -2.6, case_h), (1.2, 2.6, case_h + 4.0))
    with asm.at((0.0, -width / 2.0 - DECAL, 8.0), rot=(90.0, 0.0, 0.0)):
        mark_lines(part, M.INK_WHITE, ("MICRO SERVO", "9 g"), 1.6, (0.0, 0.0, 0.0))
    horn = asm.part("horn", pivot=(-5.4, 0.0, case_h + 4.0))
    horn.cyl(M.WHITE, (-5.4, 0.0, case_h + 4.0), (-5.4, 0.0, case_h + 7.2), 2.4, segments=14)
    arm = [(-5.4 - 3.4, -3.4), (-5.4 + 3.4, -3.4), (-5.4 + 2.0, 15.0), (-5.4, 16.2), (-5.4 - 2.0, 15.0)]
    horn.prism(M.WHITE, arm, case_h + 5.6, case_h + 7.2, crease=30.0)
    asm.movable("horn", "rotary", (0.0, 0.0, 1.0), (-90.0, 90.0), parameter="angle",
                note_tr="Çıkış mili ±90° döner; 0° darbe genişliği 1,5 ms'ye karşılık gelir.")
    wires = (M.WIRE_BROWN, M.WIRE_RED, M.WIRE_ORANGE)
    plug_origin = (26.0, 0.0, 0.0)
    _plug_strip(asm, "plug", plug_origin, ("gnd", "vcc", "signal"), wires, plastic=M.BROWN)
    cable = asm.part("cable_preview")
    _ribbon(cable, wires, (length / 2.0 + 0.2, 0.0, 3.0), (plug_origin[0], 0.0, 15.5), 9.0)
    part.box2(M.BLUE, (length / 2.0 - 0.2, -2.2, 2.0), (length / 2.0 + 0.6, 2.2, 4.0))
    asm.attach("cable_body", (length / 2.0 + 0.6, 0.0, 3.0), (1.0, 0.0, 0.0), "cable-exit")
    asm.movable("plug", "free-end", (0.0, 0.0, 1.0), (0.0, 0.0), parameter=None,
                note_tr="3 pinli dişi fiş bağımsız konumlandırılır; kablo 3B motor tarafından üretilir.")
    asm.info["cable"] = {"lengthMm": 250.0, "wireColours": ["brown", "red", "orange"],
                         "previewNode": "PART__cable_preview", "plugNode": "PART__plug",
                         "attachPoints": ["cable_body", "cable_plug"], "dynamicBody": True}


def stepper(asm):
    """28BYJ-48 geared unipolar stepper, shaft up, 5-wire cable ending in a 5-pin plug."""
    part = asm.part()
    radius, height = 14.0, 19.0
    part.revolve(M.STEEL, [(0.0, 0.0), (radius, 0.0), (radius, height), (0.0, height)], segments=28)
    ear_holes = [circle_points(2.1, 12, center=(sign * 17.5, 0.0)) for sign in (-1.0, 1.0)]
    ears = [(-21.0, -3.5), (21.0, -3.5), (21.0, 3.5), (-21.0, 3.5)]
    part.prism(M.STEEL, ears, height - 0.8, height, holes=ear_holes)
    part.cyl(M.STEEL, (0.0, -8.0, height), (0.0, -8.0, height + 1.5), 4.5, segments=16)
    part.box2(M.BLUE, (-7.3, radius - 1.0, 0.5), (7.3, radius + 3.0, height - 1.0))
    with asm.at((0.0, 0.0, height + DECAL)):
        mark_lines(part, M.INK_BLACK, ("28BYJ-48", "5V DC"), 1.6, (0.0, 4.0, 0.0))
    shaft = asm.part("shaft", pivot=(0.0, -8.0, height + 1.5))
    shaft.cyl(M.STEEL, (0.0, -8.0, height + 1.5), (0.0, -8.0, height + 5.5), 2.5, segments=14)
    flatted = [(max(-1.5, min(1.5, x)), -8.0 + y) for x, y in circle_points(2.5, 14)]
    shaft.prism(M.STEEL, flatted, height + 5.5, height + 11.5)
    asm.movable("shaft", "rotary-continuous", (0.0, 0.0, 1.0), (0.0, 360.0), parameter="angle",
                note_tr="Dişli kutusu çıkışı; yarım adımda yaklaşık 4096 adım/tur (1:64 nominal).")
    asm.attach("shaft_tip", (0.0, -8.0, height + 11.5), (0.0, 0.0, 1.0), "shaft-output", parent="shaft")
    wires = (M.WIRE_BLUE, M.WIRE_PINK, M.WIRE_YELLOW, M.WIRE_ORANGE, M.WIRE_RED)
    plug_origin = (0.0, 34.0, 0.0)
    _plug_strip(asm, "plug", plug_origin, ("blue", "pink", "yellow", "orange", "red"), wires, plastic=M.WHITE)
    cable = asm.part("cable_preview")
    _ribbon(cable, wires, (0.0, radius + 3.0, 6.0), (0.0, plug_origin[1], 15.5), 10.0)
    asm.attach("cable_body", (0.0, radius + 3.0, 6.0), (0.0, 1.0, 0.0), "cable-exit")
    asm.movable("plug", "free-end", (0.0, 0.0, 1.0), (0.0, 0.0), parameter=None,
                note_tr="5 pinli fiş bağımsız konumlandırılır; kablo 3B motor tarafından üretilir.")
    asm.info["cable"] = {"lengthMm": 240.0, "wireColours": ["blue", "pink", "yellow", "orange", "red"],
                         "previewNode": "PART__cable_preview", "plugNode": "PART__plug",
                         "attachPoints": ["cable_body", "cable_plug"], "dynamicBody": True,
                         "plugNote": "Gerçek fiş JST XH 2,5 mm'dir; 2,54 mm dişi yuva olarak modellenmiştir."}
