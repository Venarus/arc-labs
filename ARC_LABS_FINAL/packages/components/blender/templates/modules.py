"""Sensor and display modules (breakout boards, cased sensors, character/graphic displays).

Breadboard-pluggable modules use the centre of their pin row as origin and rest on the 2.54 mm plastic
spacer of their header, so the board underside is at Z = 2.54 mm.
"""
from __future__ import annotations

import math

from nlgen.geometry import circle_points, rounded_rect
from nlgen.materials import M

from . import pcb_parts as pp
from .common import DECAL, HEADER_MATE, HEADER_PIN, lead, marking as mark_lines, pin_header_down

BOARD_Z = 2.54


def _row(first_x, y, count, pitch=2.54):
    return [(first_x + index * pitch, y) for index in range(count)]


# --------------------------------------------------------------------------- cased sensors
def dht11(asm, pins=("vdd", "data", "nc", "gnd")):
    """DHT11 bare sensor standing on four pins; pin 1 is on the left seen from the grille (-Y).

    Body 12.0 x 15.5 x 5.5 mm and 8 mm pins as in the manufacturer's package drawing; 5 mm of each pin is
    inserted, so the body starts 3.0 mm above the seating plane.
    """
    part = asm.part()
    width, depth, base, top = 12.0, 5.5, 3.0, 18.5
    part.box2(M.BLUE, (-width / 2.0, -depth / 2.0, base), (width / 2.0, depth / 2.0, top))
    for index, pin in enumerate(pins):
        lead(asm, part, pin, (index - 1.5) * 2.54, 0.0, base + 0.5, 0.5, 5.0, square=True)
    with asm.at((0.0, -depth / 2.0 - DECAL, (base + top) / 2.0 + 1.0), rot=(90.0, 0.0, 0.0)):
        for column in range(5):
            for row in range(6):
                part.rect(M.RUBBER, ((column - 2) * 1.9, (row - 2.5) * 1.9, 0.0), (1.1, 1.1))
    with asm.at((0.0, depth / 2.0 + DECAL, (base + top) / 2.0), rot=(90.0, 0.0, 180.0)):
        mark_lines(part, M.INK_WHITE, ("DHT11",), 1.6, (0.0, 0.0, 0.0))


def dht22(asm, pins=("vdd", "data", "nc", "gnd")):
    """DHT22 / AM2302: white housing with slots and a mounting ear on top.

    15.1 mm wide, 7.7 mm deep, body 20.0 mm and 25.1 mm including the ear with its 3 mm hole, 8.5 mm pins
    (manufacturer's dimension drawing); 5 mm of each pin is inserted, so the body starts at 3.5 mm.
    """
    part = asm.part()
    width, depth, base, body_top, ear_top = 15.1, 7.7, 3.5, 23.5, 28.6
    outline = [(base, -width / 2.0), (base, width / 2.0), (body_top, width / 2.0), (body_top, 4.0),
               (ear_top - 1.5, 4.0), (ear_top, 2.5), (ear_top, -2.5), (ear_top - 1.5, -4.0),
               (body_top, -4.0), (body_top, -width / 2.0)]
    hole = circle_points(1.5, 12, center=(body_top + 2.6, 0.0))
    part.prism(M.WHITE, outline, -depth / 2.0, depth / 2.0, axis="y", holes=[hole], crease=30.0)
    for index, pin in enumerate(pins):
        lead(asm, part, pin, (index - 1.5) * 2.54, 0.0, base + 0.5, 0.5, 5.0, square=True)
    with asm.at((0.0, -depth / 2.0 - DECAL, (base + body_top) / 2.0 + 1.5), rot=(90.0, 0.0, 0.0)):
        for row in range(7):
            part.rect(M.RUBBER, (0.0, (row - 3) * 2.0, 0.0), (10.5, 0.9))


# --------------------------------------------------------------------------- sensor modules
def hc_sr04(asm, pins=("vcc", "trig", "echo", "gnd")):
    """HC-SR04 ultrasonic ranger standing upright on a right-angle header, transducers facing -Y."""
    part = asm.part()
    length, height = 45.0, 20.0
    bottom = 0.6
    with asm.at((-length / 2.0, 0.0, bottom), rot=(90.0, 0.0, 0.0)):  # board X/Y -> world X/Z, normal -> -Y
        holes = [(1.6, 1.6, 1.8), (length - 1.6, 1.6, 1.8), (1.6, height - 1.6, 1.8), (length - 1.6, height - 1.6, 1.8)]
        zt = pp.pcb(part, [(0.0, 0.0), (length, 0.0), (length, height), (0.0, height)], 0.0, M.PCB_BLUE, holes=holes)
        for centre_x, label in ((length / 2.0 - 13.0, "T"), (length / 2.0 + 13.0, "R")):
            part.cyl(M.RUBBER, (centre_x, height / 2.0, zt), (centre_x, height / 2.0, zt + 1.6), 8.3, segments=24)
            part.cyl(M.ALU, (centre_x, height / 2.0, zt + 1.6), (centre_x, height / 2.0, zt + 12.0), 8.0, segments=24)
            part.disc(M.STEEL_DARK, (centre_x, height / 2.0, zt + 12.0 + DECAL), 6.3, segments=20)
            pp.silk(part, label, 1.8, centre_x, 1.9, zt)
        pp.crystal(asm, part, zt, length / 2.0, height - 3.6, size=(10.0, 3.6, 3.2))
        pp.silk(part, "HC-SR04", 1.5, length / 2.0, 6.6, zt)
        for index, label in enumerate(("Vcc", "Trig", "Echo", "Gnd")):
            pp.silk(part, label, 0.95, length / 2.0 + (index - 1.5) * 2.54, 3.6, zt)
    part.box2(M.BLACK, (-5.08, 0.0, 0.0), (5.08, 2.54, 2.54))
    for index, pin in enumerate(pins):
        x = (index - 1.5) * 2.54
        half = HEADER_PIN / 2.0
        part.box2(M.GOLD, (x - half, 1.27 - half, -HEADER_MATE), (x + half, 1.27 + half, 1.6 + half))
        part.box2(M.GOLD, (x - half, -2.4, 1.6 - half), (x + half, 1.27 + half, 1.6 + half))
        asm.pin(pin, (x, 1.27, 0.0), connector="header-pin-0.64", shape="square", size=(HEADER_PIN,), length=HEADER_MATE)


def pir_module(asm, pins=("vcc", "out", "gnd")):
    """HC-SR501 PIR module lying dome-up on its bottom-side parts; the header points down under the board.

    Layout of the component side (two independent descriptions agree): the 3-pin header is in the
    middle of one long edge, the two trimmers are on the opposite edge. Looking at the component side
    with the header edge at the bottom the pins read VCC, OUT, GND from left to right, the left trimmer
    sets the output time and the right one the sensitivity; the trigger jumper is in the upper right
    corner. In this dome-up model that puts VCC at -X. Positions of the other parts are approximate.
    """
    part = asm.part()
    length, width, board_bottom = 32.0, 24.0, 9.0
    with asm.at((-length / 2.0, -width / 2.0, 0.0)):
        holes = [(2.0, width / 2.0, 2.0), (length - 2.0, width / 2.0, 2.0)]
        zt = pp.pcb(part, [(0.0, 0.0), (length, 0.0), (length, width), (0.0, width)], board_bottom, M.PCB_BLUE, holes=holes)
        centre = (length / 2.0, width / 2.0)
        part.box2(M.LENS_WHITE, (centre[0] - 11.5, centre[1] - 11.5, zt), (centre[0] + 11.5, centre[1] + 11.5, zt + 3.4))
        with asm.at((centre[0], centre[1], zt + 3.4)):
            dome = [(11.3, 0.0), (10.4, 4.4), (8.0, 8.0), (4.4, 10.4), (0.0, 11.3)]
            part.revolve(M.LENS_WHITE, dome, segments=14, smooth=False)
        for x in (6.6, 25.4):
            part.cyl(M.ALU, (x, 12.4, board_bottom), (x, 12.4, 0.0), 2.6, segments=14)
        for _name, x in (("delay", 8.6), ("sensitivity", 17.6)):
            part.cyl(M.ORANGE, (x, 4.2, board_bottom), (x, 4.2, board_bottom - 4.6), 3.3, segments=14)
            part.box(M.RUBBER, (x, 4.2, board_bottom - 4.61), (3.6, 0.7, 0.02))
        part.box2(M.BLACK, (23.4, 1.6, board_bottom - 2.54), (31.0, 4.2, board_bottom))
        for index in range(3):
            half = HEADER_PIN / 2.0
            x = 24.66 + index * 2.54
            part.box2(M.GOLD, (x - half, 2.9 - half, board_bottom - 8.4), (x + half, 2.9 + half, board_bottom - 2.54))
        part.box2(M.YELLOW, (23.3, 1.5, board_bottom - 7.6), (28.6, 4.3, board_bottom - 2.6))
        pp_bottom = board_bottom
        part.box2(M.EPOXY, (11.0, 9.6, pp_bottom - 1.6), (21.0, 13.6, pp_bottom))
        header_y = width - 2.2
        part.box2(M.BLACK, (centre[0] - 3.81, header_y - 1.27, board_bottom - 2.54), (centre[0] + 3.81, header_y + 1.27, board_bottom))
        for index, pin in enumerate(pins):
            x = centre[0] + (index - 1) * 2.54
            half = HEADER_PIN / 2.0
            part.box2(M.GOLD, (x - half, header_y - half, board_bottom - 2.54 - HEADER_MATE), (x + half, header_y + half, zt + 0.8))
            asm.pin(pin, (x, header_y, board_bottom - 2.54), direction=(0.0, 0.0, -1.0), connector="header-pin-0.64",
                    shape="square", size=(HEADER_PIN,), length=HEADER_MATE)
        for index, label in enumerate(("VCC", "OUT", "GND")):
            pp.silk(part, label, 0.8, centre[0] + (index - 1) * 2.9, width - 0.75, zt)


def bmp280_breakout(asm, pins=("vcc", "gnd", "scl", "sda", "csb", "sdo")):
    """GY-BMP280-3.3 breakout: 15.0 x 11.5 mm board on a 1x6 header."""
    part = asm.part()
    length, width = 15.0, 11.5
    with asm.at((-length / 2.0, -1.4, 0.0)):
        holes = [(2.2, width - 2.2, 2.6), (length - 2.2, width - 2.2, 2.6)]
        zt = pp.pcb(part, rounded_rect(length, width, 0.8, center=(length / 2.0, width / 2.0)), BOARD_Z, M.PCB_PURPLE, holes=holes)
        positions = _row((length - 12.7) / 2.0, 1.4, 6)
        pin_header_down(asm, part, positions, pins, BOARD_Z, zt)
        pp.pads(part, positions, zt, size=(1.6, 1.6))
        part.box2(M.STEEL, (length / 2.0 - 1.25, 5.6, zt), (length / 2.0 + 1.25, 7.6, zt + 0.95))
        part.disc(M.RUBBER, (length / 2.0 - 0.6, 6.1, zt + 0.95 + DECAL), 0.2, segments=8)
        pp.smd_passive(asm, part, zt, 3.6, 6.4, 90.0, size=(1.0, 0.5, 0.35), body=M.MLCC)
        pp.smd_passive(asm, part, zt, 11.4, 6.4, 90.0, size=(1.0, 0.5, 0.35), body=M.BLACK)
        for (x, _y), label in zip(positions, ("VCC", "GND", "SCL", "SDA", "CSB", "SDO")):
            pp.silk(part, label, 0.62, x, 3.6, zt, rot=90.0)
        pp.silk(part, "BMP280", 0.9, length / 2.0, width - 2.2, zt)


def mpu6050_breakout(asm, pins=("vcc", "gnd", "scl", "sda", "xda", "xcl", "ad0", "int")):
    """GY-521 (MPU-6050) breakout: 21.2 x 16.4 mm board on a 1x8 header."""
    part = asm.part()
    length, width = 21.2, 16.4
    with asm.at((-length / 2.0, -1.5, 0.0)):
        holes = [(2.6, width - 2.6, 3.0), (length - 2.6, width - 2.6, 3.0)]
        zt = pp.pcb(part, rounded_rect(length, width, 0.8, center=(length / 2.0, width / 2.0)), BOARD_Z, M.PCB_BLUE, holes=holes)
        positions = _row((length - 17.78) / 2.0, 1.5, 8)
        pin_header_down(asm, part, positions, pins, BOARD_Z, zt)
        pp.pads(part, positions, zt, size=(1.6, 1.6))
        pp.chip_ic(asm, part, zt, length / 2.0, 8.2, 4.0, 4.0, 0.9, label=("MPU", "6050"), leads="qfn", text_height=0.7)
        pp.chip_ic(asm, part, zt, 4.2, 8.6, 2.9, 1.6, 1.0, rot=90.0, leads="soic", dot=False)
        for x, y in ((15.6, 6.4), (15.6, 10.0), (17.6, 8.2)):
            pp.smd_passive(asm, part, zt, x, y, 0.0, size=(1.6, 0.8, 0.6), body=M.MLCC)
        pp.led_smd(asm, "power", zt, 7.0, 12.6, material=M.LED_SMD_GREEN, role="power", pin="vcc", colour="green")
        for (x, _y), label in zip(positions, ("VCC", "GND", "SCL", "SDA", "XDA", "XCL", "AD0", "INT")):
            pp.silk(part, label, 0.62, x, 3.8, zt, rot=90.0)
        pp.silk(part, "GY-521", 0.9, length / 2.0, width - 2.4, zt)


def soil_sensor(asm, pins=("gnd", "vcc", "aout")):
    """Capacitive soil moisture sensor v1.2 lying flat; probe towards +X, 3-pin connector at -X."""
    part = asm.part()
    length, width = 98.0, 23.0
    half_l, half_w = length / 2.0, width / 2.0
    outline = [(-half_l, -half_w), (half_l - 11.0, -half_w), (half_l, -3.0), (half_l, 3.0),
               (half_l - 11.0, half_w), (-half_l, half_w)]
    zt = pp.pcb(part, outline, 0.0, M.PCB_BLACK)
    part.box(M.SILK, (-half_l + 33.0, 0.0, zt + 0.012), (0.5, width, 0.02))
    for sign in (-1.0, 1.0):
        part.box(M.SILK, (9.0, sign * 8.6, zt + 0.012), (64.0, 0.35, 0.02))
    pp.silk(part, "Capacitive Soil Moisture Sensor v1.2", 1.5, 10.0, 0.0, zt)
    pp.chip_ic(asm, part, zt, -half_l + 20.0, 2.0, 4.9, 3.9, 1.4, label="555", leads="soic", text_height=0.9)
    pp.regulator_sot223(asm, part, zt, -half_l + 20.0, -6.0)
    for x, y in ((-half_l + 12.0, 6.0), (-half_l + 27.0, 6.5), (-half_l + 27.0, -1.0), (-half_l + 12.5, -1.5)):
        pp.smd_passive(asm, part, zt, x, y, 0.0, size=(2.0, 1.25, 0.6), body=M.MLCC)
    part.box2(M.WHITE, (-half_l + 0.2, -4.0, zt), (-half_l + 6.0, 4.0, zt + 4.6))
    for index, (pin, label) in enumerate(zip(pins, ("GND", "VCC", "AOUT"))):
        y = (1 - index) * 2.0
        part.box2(M.TIN, (-half_l - 0.2, y - 0.25, zt + 1.6), (-half_l + 5.0, y + 0.25, zt + 2.1))
        asm.pin(pin, (-half_l + 0.2, y, zt + 1.85), direction=(-1.0, 0.0, 0.0), connector="jst-ph-header-2.0",
                shape="square", size=(0.5,), length=4.0)
        pp.silk(part, label, 0.8, -half_l + 8.2, y * 1.6, zt, anchor="l")


# --------------------------------------------------------------------------- displays
def seven_segment(asm, width=12.7, height=19.05, depth=8.0):
    """0.56 inch single-digit display; pins 1-5 on the lower edge left to right, 6-10 on the upper edge."""
    part = asm.part()
    base = 0.3
    top = base + depth
    part.box2(M.GREY, (-width / 2.0, -height / 2.0, base), (width / 2.0, height / 2.0, top - 0.6))
    part.box2(M.SEG_FACE, (-width / 2.0, -height / 2.0, top - 0.6), (width / 2.0, height / 2.0, top))
    for index in range(5):
        x = (index - 2) * 2.54
        lead(asm, part, f"p{index + 1}", x, -7.62, base + 0.5, 0.5, 4.0, square=True)
        lead(asm, part, f"p{10 - index}", x, 7.62, base + 0.5, 0.5, 4.0, square=True)
    slant = math.tan(math.radians(10.0))
    thick, horizontal, vertical = 1.35, 5.3, 5.5

    def bar(name, centre, is_vertical):
        if is_vertical:
            shape = [(0.0, -vertical / 2.0), (thick / 2.0, -vertical / 2.0 + thick / 2.0), (thick / 2.0, vertical / 2.0 - thick / 2.0),
                     (0.0, vertical / 2.0), (-thick / 2.0, vertical / 2.0 - thick / 2.0), (-thick / 2.0, -vertical / 2.0 + thick / 2.0)]
        else:
            shape = [(-horizontal / 2.0, 0.0), (-horizontal / 2.0 + thick / 2.0, -thick / 2.0), (horizontal / 2.0 - thick / 2.0, -thick / 2.0),
                     (horizontal / 2.0, 0.0), (horizontal / 2.0 - thick / 2.0, thick / 2.0), (-horizontal / 2.0 + thick / 2.0, thick / 2.0)]
        points = [(centre[0] + x + (centre[1] + y) * slant, centre[1] + y, top + DECAL) for x, y in shape]
        segment = asm.part(f"seg_{name}")
        segment.add(M.SEGMENT, points, [tuple(range(len(points)))])

    offset_x = -0.7
    reach = 3.05
    bar("a", (offset_x, 6.2), False)
    bar("g", (offset_x, 0.0), False)
    bar("d", (offset_x, -6.2), False)
    bar("f", (offset_x - reach, 3.1), True)
    bar("b", (offset_x + reach, 3.1), True)
    bar("e", (offset_x - reach, -3.1), True)
    bar("c", (offset_x + reach, -3.1), True)
    point = asm.part("seg_dp")
    point.disc(M.SEGMENT, (4.4, -6.3, top + DECAL), 0.75, segments=12)
    asm.dynamic(M.SEGMENT, "light-emitter", None)
    asm.info["segments"] = {name: f"PART__seg_{name}" for name in ("a", "b", "c", "d", "e", "f", "g", "dp")}
    asm.info["digitHeightMm"] = 14.22


def lcd1602(asm):
    """HD44780 16x2 character LCD (1602A) with its 1x16 header soldered pins-down.

    Dimensions from the module outline drawing of the Tinsharp TC1602A-01T: PCB 80.0 x 36.0 x 1.6 mm,
    four 2.5 mm holes on 75.0 x 31.0 mm, header pin 1 at 8.0 mm from the left and 2.5 mm from the top edge,
    bezel 71.3 x 26.8 mm starting 5.8 mm below the top edge and 8.9 mm high, viewing area 64.5 x 13.8 mm,
    active area 57.7 x 9.4 mm (characters 2.95 x 4.35 mm on a 3.65 x 5.05 mm pitch).
    """
    part = asm.part()
    length, width = 80.0, 36.0
    bezel_w, bezel_h, bezel_z = 71.3, 26.8, 8.9
    window_w, window_h = 64.5, 13.8
    pin_ids = ["vss", "vdd", "v0", "rs", "rw", "e"] + [f"d{k}" for k in range(8)] + ["a", "k"]
    with asm.at((-27.05, -33.5, 0.0)):
        holes = [(2.5, 2.5, 2.5), (length - 2.5, 2.5, 2.5), (2.5, width - 2.5, 2.5), (length - 2.5, width - 2.5, 2.5)]
        zt = pp.pcb(part, [(0.0, 0.0), (length, 0.0), (length, width), (0.0, width)], BOARD_Z, M.PCB_GREEN, holes=holes)
        positions = _row(8.0, 33.5, 16)
        pin_header_down(asm, part, positions, pin_ids, BOARD_Z, zt)
        pp.pads(part, positions, zt, size=(1.6, 1.6))
        pp.silk(part, "1", 1.0, 8.0, 31.3, zt)
        pp.silk(part, "16", 1.0, 46.1, 31.3, zt)
        centre = (length / 2.0, width - 5.8 - bezel_h / 2.0)   # also the display centre: 19.2 mm below the top edge
        frame = rounded_rect(bezel_w, bezel_h, 0.8, center=centre)
        window = [(centre[0] - window_w / 2.0, centre[1] - window_h / 2.0), (centre[0] + window_w / 2.0, centre[1] - window_h / 2.0),
                  (centre[0] + window_w / 2.0, centre[1] + window_h / 2.0), (centre[0] - window_w / 2.0, centre[1] + window_h / 2.0)]
        part.prism(M.BEZEL, frame, zt, zt + bezel_z, holes=[window])
        part.box2(M.WHITE, (length - 4.2, centre[1] - 9.0, zt), (length - 1.2, centre[1] + 9.0, zt + 5.0))
        part.cyl(M.EPOXY, (22.0, 12.0, BOARD_Z), (22.0, 12.0, BOARD_Z - 1.4), 4.5, segments=14)
        part.cyl(M.EPOXY, (50.0, 12.0, BOARD_Z), (50.0, 12.0, BOARD_Z - 1.4), 3.5, segments=14)
        screen = asm.part("screen", pivot=(centre[0], centre[1], zt + bezel_z - 0.8))
        screen.rect(M.LCD_GREEN, (centre[0], centre[1], zt + bezel_z - 0.8), (window_w, window_h), uv=True)
        asm.dynamic(M.LCD_GREEN, "display-surface", None)
    asm.info["display"] = {"node": "PART__screen", "type": "character-lcd", "columns": 16, "rows": 2,
                           "visibleWindowMm": [window_w, window_h], "activeAreaMm": [57.7, 9.4],
                           "uv": "0..1 across the visible window, +U right, +V up",
                           "characterSizeMm": [2.95, 4.35], "characterPitchMm": [3.65, 5.05],
                           "controller": "HD44780 compatible"}


def oled096(asm, pins=("gnd", "vcc", "scl", "sda")):
    """0.96 inch SSD1306 128x64 I2C OLED module, 4-pin header variant GND-VCC-SCL-SDA."""
    part = asm.part()
    length, width = 27.3, 27.8
    with asm.at((-length / 2.0, -(width - 1.7), 0.0)):
        holes = [(2.0, 2.0, 2.0), (length - 2.0, 2.0, 2.0), (2.0, width - 2.0, 2.0), (length - 2.0, width - 2.0, 2.0)]
        zt = pp.pcb(part, rounded_rect(length, width, 1.2, center=(length / 2.0, width / 2.0)), BOARD_Z, M.PCB_BLUE, holes=holes)
        positions = _row(length / 2.0 - 3.81, width - 1.7, 4)
        pin_header_down(asm, part, positions, pins, BOARD_Z, zt)
        pp.pads(part, positions, zt, size=(1.6, 1.6))
        for (x, _y), label in zip(positions, ("GND", "VCC", "SCL", "SDA")):
            pp.silk(part, label, 0.6, x, width - 3.9, zt)
        glass_centre = (length / 2.0, 12.4)
        part.box2(M.BEZEL, (glass_centre[0] - 13.35, glass_centre[1] - 9.65, zt), (glass_centre[0] + 13.35, glass_centre[1] + 9.65, zt + 1.45))
        part.box2(M.BROWN, (glass_centre[0] - 6.0, 0.4, zt), (glass_centre[0] + 6.0, glass_centre[1] - 9.65, zt + 0.3))
        screen = asm.part("screen", pivot=(glass_centre[0], glass_centre[1] + 1.6, zt + 1.45))
        screen.rect(M.SCREEN_OFF, (glass_centre[0], glass_centre[1] + 1.6, zt + 1.45 + DECAL), (21.74, 10.86), uv=True)
        asm.dynamic(M.SCREEN_OFF, "display-surface", None)
    asm.info["display"] = {"node": "PART__screen", "type": "graphic-oled", "pixels": [128, 64],
                           "activeAreaMm": [21.74, 10.86], "uv": "0..1 across the active area, +U right, +V up",
                           "controller": "SSD1306", "interface": "I2C", "defaultAddress": "0x3C"}
