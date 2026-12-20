"""Shared building blocks for the package templates: leads, pin headers, sockets, markings."""
from __future__ import annotations

from nlgen.materials import M

LEAD_BELOW = 5.0        # through-hole lead length below the seating plane (mm)
HEADER_PITCH = 2.54
HEADER_PIN = 0.64       # square pin of a standard 2.54 mm header
HEADER_MATE = 6.1       # mating length of a standard header pin
HEADER_PLASTIC = 2.54   # height of the plastic pin spacer
SOCKET_HEIGHT = 8.5     # height of a standard female header
DECAL = 0.02            # height of flat markings above their surface


def lead(asm, part, pin, x, y, z_top, dia=0.5, below=LEAD_BELOW, square=False,
         connector="tht-lead", cp="main"):
    """Straight vertical lead from ``z_top`` down through the seating plane."""
    path = [(x, y, z_top), (x, y, -below)]
    if square:
        part.bar(M.TIN, path, dia, dia, up=(1.0, 0.0, 0.0))
    else:
        part.tube(M.TIN, path, dia / 2.0, segments=6)
    if pin is not None:
        asm.pin(pin, (x, y, 0.0), connector=connector, shape="square" if square else "round",
                size=(dia,), length=below, cp=cp)


def formed_lead(asm, part, pin, start, end_xy, drop=0.9, run=1.8, section=(0.45, 0.4),
                below=LEAD_BELOW, connector="tht-lead"):
    """Flat lead leaving a body at ``start`` and splayed to ``end_xy`` on the seating plane."""
    sx, sy, sz = start
    ex, ey = end_xy
    if abs(sx - ex) < 1e-6 and abs(sy - ey) < 1e-6:
        path = [(sx, sy, sz), (ex, ey, -below)]
    else:
        path = [(sx, sy, sz), (sx, sy, sz - drop), (ex, ey, sz - drop - run), (ex, ey, -below)]
    part.bar(M.TIN, path, section[0], section[1], up=(1.0, 0.0, 0.0))
    asm.pin(pin, (ex, ey, 0.0), connector=connector, shape="flat", size=section, length=below)


def _strip_bounds(positions, margin=HEADER_PITCH / 2.0):
    xs = [p[0] for p in positions]
    ys = [p[1] for p in positions]
    return (min(xs) - margin, min(ys) - margin, max(xs) + margin, max(ys) + margin)


def pin_header_down(asm, part, positions, pin_ids, z_board_bottom, z_board_top, cp="main",
                    seat_z=0.0, mate=HEADER_MATE):
    """Male header under a board, pins pointing down (breadboard insertion).

    The plastic spacer rests on the seating plane ``seat_z`` and the anchors sit on that plane.
    """
    x0, y0, x1, y1 = _strip_bounds(positions)
    part.box2(M.BLACK, (x0, y0, seat_z), (x1, y1, z_board_bottom))
    for (x, y), pin in zip(positions, pin_ids):
        part.box2(M.GOLD, (x - HEADER_PIN / 2.0, y - HEADER_PIN / 2.0, seat_z - mate),
                  (x + HEADER_PIN / 2.0, y + HEADER_PIN / 2.0, z_board_top + 0.9))
        if pin is not None:
            asm.pin(pin, (x, y, seat_z), direction=(0.0, 0.0, -1.0), cp=cp, connector="header-pin-0.64",
                    shape="square", size=(HEADER_PIN,), length=mate)


def pin_header_up(asm, part, positions, pin_ids, z_base, cp="main", tail=3.0, mate=HEADER_MATE,
                  plastic=M.BLACK):
    """Male header on top of a board, pins pointing up (accepts female jumper ends)."""
    x0, y0, x1, y1 = _strip_bounds(positions)
    part.box2(plastic, (x0, y0, z_base), (x1, y1, z_base + HEADER_PLASTIC))
    for (x, y), pin in zip(positions, pin_ids):
        part.box2(M.GOLD, (x - HEADER_PIN / 2.0, y - HEADER_PIN / 2.0, z_base - tail),
                  (x + HEADER_PIN / 2.0, y + HEADER_PIN / 2.0, z_base + HEADER_PLASTIC + mate))
        if pin is not None:
            asm.pin(pin, (x, y, z_base + HEADER_PLASTIC), direction=(0.0, 0.0, 1.0), cp=cp,
                    connector="header-pin-0.64", shape="square", size=(HEADER_PIN,), length=mate)


def socket_header(asm, part, first, count, step, pin_ids, z_base, cp="main", height=SOCKET_HEIGHT,
                  rows=1, stub_z=None):
    """Female header on top of a board. ``first`` is the position of pin index 0 and ``step`` the
    signed pitch along X or Y. With ``rows=2`` pin ids are consumed row by row."""
    along_x = abs(step[0]) > abs(step[1])
    pitch = abs(step[0]) if along_x else abs(step[1])
    positions = []
    for row in range(rows):
        for index in range(count):
            x = first[0] + step[0] * index + (0.0 if along_x else pitch * row)
            y = first[1] + step[1] * index + (pitch * row if along_x else 0.0)
            positions.append((x, y))
    xs = [p[0] for p in positions]
    ys = [p[1] for p in positions]
    columns = count if along_x else rows
    lines = rows if along_x else count
    part.socket_block(M.BLACK, M.RUBBER, (min(xs), min(ys)), columns, lines, pitch,
                      z_base, z_base + height, hole=1.0, depth=4.0)
    for (x, y), pin in zip(positions, pin_ids):
        if stub_z is not None:
            part.box(M.SOLDER, (x, y, stub_z), (0.7, 0.7, 1.4))
        if pin is not None:
            asm.pin(pin, (x, y, z_base + height), direction=(0.0, 0.0, 1.0), cp=cp,
                    connector="header-socket-2.54", shape="square", size=(1.0,), length=6.0)
    return positions


def marking(part, material, lines, height, at, line_gap=0.45, rot=0.0):
    """Centred multi-line marking facing +Z in the current frame."""
    count = len(lines)
    pitch = height * (1.0 + line_gap)
    for index, line in enumerate(lines):
        offset = (count - 1) / 2.0 * pitch - index * pitch
        if rot:
            import math

            dx = -offset * math.sin(math.radians(rot))
            dy = offset * math.cos(math.radians(rot))
        else:
            dx, dy = 0.0, offset
        part.text(material, line, height, at=(at[0] + dx, at[1] + dy, at[2]), rot=rot)
