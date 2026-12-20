"""Parametric mesh assembler for the NOTREDA component library.

Authoring conventions (identical for every template):

* Units are millimetres. Conversion to metres happens exactly once, in ``nlgen.scene``.
* Axes follow Blender: X right, Y back (away from the viewer), Z up. The seating plane of a
  component is Z = 0. The exported glTF/runtime frame is Y-up: ``runtime = (x, z, -y)``.
* Faces are wound counter-clockwise seen from outside, so normals point out of the material.

The module is pure Python. ``mathutils``/``bpy`` are imported lazily and only for polygon caps
with holes and for text outlines, so the assembler can be unit-tested outside Blender.
"""
from __future__ import annotations

import math
from contextlib import contextmanager

Vec = tuple  # (x, y, z) in millimetres

IDENTITY = ((1.0, 0.0, 0.0, 0.0), (0.0, 1.0, 0.0, 0.0), (0.0, 0.0, 1.0, 0.0), (0.0, 0.0, 0.0, 1.0))
TEXT_RESOLUTION = 2
TEXT_CAP_HEIGHT = 0.691  # cap height of Blender's built-in font at size 1.0 (measured)
_TEXT_CACHE: dict = {}


# --------------------------------------------------------------------------- vector helpers
def v_add(a, b):
    return (a[0] + b[0], a[1] + b[1], a[2] + b[2])


def v_sub(a, b):
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def v_mul(a, s):
    return (a[0] * s, a[1] * s, a[2] * s)


def v_dot(a, b):
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def v_cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def v_len(a):
    return math.sqrt(v_dot(a, a))


def v_norm(a):
    length = v_len(a)
    if length < 1e-12:
        return (0.0, 0.0, 1.0)
    return (a[0] / length, a[1] / length, a[2] / length)


# --------------------------------------------------------------------------- matrix helpers
def mat_mul(a, b):
    return tuple(
        tuple(sum(a[row][k] * b[k][col] for k in range(4)) for col in range(4))
        for row in range(4)
    )


def mat_translate(x, y, z):
    return ((1.0, 0.0, 0.0, x), (0.0, 1.0, 0.0, y), (0.0, 0.0, 1.0, z), (0.0, 0.0, 0.0, 1.0))


def mat_scale(sx, sy, sz):
    return ((sx, 0.0, 0.0, 0.0), (0.0, sy, 0.0, 0.0), (0.0, 0.0, sz, 0.0), (0.0, 0.0, 0.0, 1.0))


def mat_rot(axis, degrees):
    c = math.cos(math.radians(degrees))
    s = math.sin(math.radians(degrees))
    if axis == "x":
        return ((1.0, 0.0, 0.0, 0.0), (0.0, c, -s, 0.0), (0.0, s, c, 0.0), (0.0, 0.0, 0.0, 1.0))
    if axis == "y":
        return ((c, 0.0, s, 0.0), (0.0, 1.0, 0.0, 0.0), (-s, 0.0, c, 0.0), (0.0, 0.0, 0.0, 1.0))
    return ((c, -s, 0.0, 0.0), (s, c, 0.0, 0.0), (0.0, 0.0, 1.0, 0.0), (0.0, 0.0, 0.0, 1.0))


def mat_compose(loc=(0.0, 0.0, 0.0), rot=(0.0, 0.0, 0.0), scale=(1.0, 1.0, 1.0)):
    """Translation * Rz * Ry * Rx * Scale (Blender XYZ Euler order, angles in degrees)."""
    matrix = mat_translate(*loc)
    if rot[2]:
        matrix = mat_mul(matrix, mat_rot("z", rot[2]))
    if rot[1]:
        matrix = mat_mul(matrix, mat_rot("y", rot[1]))
    if rot[0]:
        matrix = mat_mul(matrix, mat_rot("x", rot[0]))
    if scale != (1.0, 1.0, 1.0):
        matrix = mat_mul(matrix, mat_scale(*scale))
    return matrix


def xf_point(m, p):
    return (
        m[0][0] * p[0] + m[0][1] * p[1] + m[0][2] * p[2] + m[0][3],
        m[1][0] * p[0] + m[1][1] * p[1] + m[1][2] * p[2] + m[1][3],
        m[2][0] * p[0] + m[2][1] * p[1] + m[2][2] * p[2] + m[2][3],
    )


def xf_dir(m, d):
    return v_norm(
        (
            m[0][0] * d[0] + m[0][1] * d[1] + m[0][2] * d[2],
            m[1][0] * d[0] + m[1][1] * d[1] + m[1][2] * d[2],
            m[2][0] * d[0] + m[2][1] * d[1] + m[2][2] * d[2],
        )
    )


def mat_det3(m):
    return (
        m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1])
        - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0])
        + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0])
    )


def to_runtime(p):
    """Blender authoring frame (Z up) -> exported runtime frame (Y up)."""
    return (p[0], p[2], -p[1])


# --------------------------------------------------------------------------- 2D helpers
def polygon_area(points):
    area = 0.0
    for index, (x0, y0) in enumerate(points):
        x1, y1 = points[(index + 1) % len(points)]
        area += x0 * y1 - x1 * y0
    return area / 2.0


def circle_points(radius, segments=16, center=(0.0, 0.0), start_deg=0.0):
    return [
        (
            center[0] + radius * math.cos(math.radians(start_deg) + 2.0 * math.pi * k / segments),
            center[1] + radius * math.sin(math.radians(start_deg) + 2.0 * math.pi * k / segments),
        )
        for k in range(segments)
    ]


def rounded_rect(width, height, radius, segments=3, center=(0.0, 0.0)):
    """Counter-clockwise rounded rectangle outline."""
    radius = max(0.0, min(radius, width / 2.0 - 1e-6, height / 2.0 - 1e-6))
    if radius <= 1e-9:
        hx, hy = width / 2.0, height / 2.0
        return [
            (center[0] - hx, center[1] - hy),
            (center[0] + hx, center[1] - hy),
            (center[0] + hx, center[1] + hy),
            (center[0] - hx, center[1] + hy),
        ]
    points = []
    corners = (
        (width / 2.0 - radius, -height / 2.0 + radius, -90.0),
        (width / 2.0 - radius, height / 2.0 - radius, 0.0),
        (-width / 2.0 + radius, height / 2.0 - radius, 90.0),
        (-width / 2.0 + radius, -height / 2.0 + radius, 180.0),
    )
    for cx, cy, start in corners:
        for k in range(segments + 1):
            angle = math.radians(start + 90.0 * k / segments)
            points.append((center[0] + cx + radius * math.cos(angle), center[1] + cy + radius * math.sin(angle)))
    return points


def round_corners(path, radius, steps=3):
    """Round the interior corners of a 3D polyline with quadratic Bezier blends."""
    if len(path) < 3 or radius <= 0.0:
        return list(path)
    result = [tuple(path[0])]
    for index in range(1, len(path) - 1):
        previous, corner, following = path[index - 1], path[index], path[index + 1]
        d_in = v_sub(corner, previous)
        d_out = v_sub(following, corner)
        reach = min(radius, v_len(d_in) * 0.49, v_len(d_out) * 0.49)
        start = v_sub(corner, v_mul(v_norm(d_in), reach))
        end = v_add(corner, v_mul(v_norm(d_out), reach))
        for k in range(steps + 1):
            t = k / steps
            a = (1.0 - t) * (1.0 - t)
            b = 2.0 * t * (1.0 - t)
            c = t * t
            result.append(
                (
                    a * start[0] + b * corner[0] + c * end[0],
                    a * start[1] + b * corner[1] + c * end[1],
                    a * start[2] + b * corner[2] + c * end[2],
                )
            )
    result.append(tuple(path[-1]))
    return result


def _tessellate(loops):
    """Triangulate a polygon with holes. ``loops`` is a list of 2D point lists (outer first)."""
    from mathutils import Vector
    from mathutils.geometry import tessellate_polygon

    return tessellate_polygon([[Vector((x, y, 0.0)) for x, y in loop] for loop in loops])


def _text_outline(string):
    """Unit-size (font size 1.0) mesh of ``string`` in the XY plane: (verts2d, faces, bounds)."""
    if string in _TEXT_CACHE:
        return _TEXT_CACHE[string]
    import bpy

    curve = bpy.data.curves.new("nl_tmp_text", type="FONT")
    curve.body = string
    curve.size = 1.0
    curve.resolution_u = TEXT_RESOLUTION
    text_object = bpy.data.objects.new("nl_tmp_text", curve)
    mesh = bpy.data.meshes.new_from_object(text_object)
    verts = [(vertex.co.x, vertex.co.y) for vertex in mesh.vertices]
    faces = []
    for polygon in mesh.polygons:
        indices = list(polygon.vertices)
        if polygon.normal.z < 0.0:
            indices.reverse()
        faces.append(tuple(indices))
    if verts:
        xs = [v[0] for v in verts]
        ys = [v[1] for v in verts]
        bounds = (min(xs), max(xs), min(ys), max(ys))
    else:
        bounds = (0.0, 0.0, 0.0, 0.0)
    bpy.data.meshes.remove(mesh)
    bpy.data.objects.remove(text_object)
    bpy.data.curves.remove(curve)
    _TEXT_CACHE[string] = (verts, faces, bounds)
    return _TEXT_CACHE[string]


# --------------------------------------------------------------------------- mesh part
class Part:
    """One exported glTF node. Geometry is stored in the component frame, in millimetres."""

    def __init__(self, asm, name, pivot=(0.0, 0.0, 0.0)):
        self.asm = asm
        self.name = name
        self.pivot = tuple(pivot)
        self.verts: list = []
        self.faces: list = []
        self.face_mat: list = []
        self.face_smooth: list = []
        self.face_uv: dict = {}
        self.materials: list = []
        self.instances = None  # list of (x, y, z) offsets when the part is GPU-instanced

    # -- low level ---------------------------------------------------------------------
    def _material_index(self, material):
        if material not in self.materials:
            self.materials.append(material)
        return self.materials.index(material)

    def add(self, material, verts, faces, smooth=False, uvs=None):
        """Append raw geometry given in the current local frame of the assembly."""
        matrix = self.asm.matrix
        flip = mat_det3(matrix) < 0.0
        base = len(self.verts)
        self.verts.extend(xf_point(matrix, vertex) for vertex in verts)
        material_index = self._material_index(material)
        for position, face in enumerate(faces):
            ordered = tuple(reversed(face)) if flip else tuple(face)
            self.faces.append(tuple(base + index for index in ordered))
            self.face_mat.append(material_index)
            self.face_smooth.append(bool(smooth))
            if uvs is not None:
                face_uv = uvs[position]
                self.face_uv[len(self.faces) - 1] = list(reversed(face_uv)) if flip else list(face_uv)

    # -- boxes -------------------------------------------------------------------------
    def box(self, material, center, size):
        cx, cy, cz = center
        hx, hy, hz = size[0] / 2.0, size[1] / 2.0, size[2] / 2.0
        verts = [
            (cx - hx, cy - hy, cz - hz), (cx + hx, cy - hy, cz - hz),
            (cx + hx, cy + hy, cz - hz), (cx - hx, cy + hy, cz - hz),
            (cx - hx, cy - hy, cz + hz), (cx + hx, cy - hy, cz + hz),
            (cx + hx, cy + hy, cz + hz), (cx - hx, cy + hy, cz + hz),
        ]
        faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
        self.add(material, verts, faces)

    def box2(self, material, p0, p1):
        """Axis-aligned box given by two opposite corners."""
        center = tuple((p0[k] + p1[k]) / 2.0 for k in range(3))
        size = tuple(abs(p1[k] - p0[k]) for k in range(3))
        self.box(material, center, size)

    # -- prisms ------------------------------------------------------------------------
    @staticmethod
    def _axis_map(axis):
        if axis == "x":
            return lambda u, v, w: (w, u, v)  # polygon in YZ, extruded along X
        if axis == "y":
            return lambda u, v, w: (v, w, u)  # polygon in ZX, extruded along Y
        return lambda u, v, w: (u, v, w)      # polygon in XY, extruded along Z

    def _side_strip(self, material, loop, w0, w1, mapping, crease_deg):
        """Side wall of a prism: consecutive edges share vertices unless the corner is sharper than
        ``crease_deg``, so rounded outlines shade smoothly and real corners stay crisp."""
        count = len(loop)
        directions = []
        for index in range(count):
            x0, y0 = loop[index]
            x1, y1 = loop[(index + 1) % count]
            length = math.hypot(x1 - x0, y1 - y0) or 1.0
            directions.append(((x1 - x0) / length, (y1 - y0) / length))
        breaks = []
        for index in range(count):
            previous = directions[index - 1]
            current = directions[index]
            cosine = max(-1.0, min(1.0, previous[0] * current[0] + previous[1] * current[1]))
            breaks.append(math.degrees(math.acos(cosine)) > crease_deg)
        if not any(breaks):
            verts = [mapping(u, v, w0) for u, v in loop] + [mapping(u, v, w1) for u, v in loop]
            faces = [(k, (k + 1) % count, count + (k + 1) % count, count + k) for k in range(count)]
            self.add(material, verts, faces, smooth=True)
            return
        start = breaks.index(True)
        run = [start]
        for step in range(1, count + 1):
            vertex = (start + step) % count
            run.append(vertex)
            if breaks[vertex] or step == count:
                size = len(run)
                verts = ([mapping(loop[i][0], loop[i][1], w0) for i in run]
                         + [mapping(loop[i][0], loop[i][1], w1) for i in run])
                faces = [(k, k + 1, size + k + 1, size + k) for k in range(size - 1)]
                self.add(material, verts, faces, smooth=size > 2)
                run = [vertex]

    def prism(self, material, points, w0, w1, axis="z", holes=None, crease=50.0,
              caps=(True, True), cap_materials=None):
        """Extrude a 2D polygon (optionally with holes) between ``w0`` and ``w1`` along ``axis``."""
        if w1 < w0:
            w0, w1 = w1, w0
        outer = list(points)
        if polygon_area(outer) < 0.0:
            outer.reverse()
        hole_loops = []
        for hole in holes or []:
            loop = list(hole)
            if polygon_area(loop) > 0.0:
                loop.reverse()
            hole_loops.append(loop)
        mapping = self._axis_map(axis)
        bottom_material = cap_materials[0] if cap_materials else material
        top_material = cap_materials[1] if cap_materials else material

        for loop in [outer] + hole_loops:
            self._side_strip(material, loop, w0, w1, mapping, crease)

        if not hole_loops:
            count = len(outer)
            if caps[0]:
                self.add(bottom_material, [mapping(u, v, w0) for u, v in outer], [tuple(reversed(range(count)))])
            if caps[1]:
                self.add(top_material, [mapping(u, v, w1) for u, v in outer], [tuple(range(count))])
            return

        flat = [point for loop in [outer] + hole_loops for point in loop]
        triangles = []
        for a, b, c in _tessellate([outer] + hole_loops):
            ax, ay = flat[a]
            bx, by = flat[b]
            cx, cy = flat[c]
            signed = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
            if abs(signed) < 1e-12:
                continue
            triangles.append((a, b, c) if signed > 0.0 else (a, c, b))
        if caps[1]:
            self.add(top_material, [mapping(u, v, w1) for u, v in flat], triangles)
        if caps[0]:
            self.add(bottom_material, [mapping(u, v, w0) for u, v in flat],
                     [(a, c, b) for a, b, c in triangles])

    def plate(self, material, center, size, radius=0.0, axis="z", holes=None, cap_materials=None,
              segments=3):
        """Rounded rectangular plate. ``size`` is (u, v, thickness) for the chosen axis."""
        outline = rounded_rect(size[0], size[1], radius, segments, center=(center[0], center[1]))
        self.prism(material, outline, center[2] - size[2] / 2.0, center[2] + size[2] / 2.0,
                   axis=axis, holes=holes, cap_materials=cap_materials)

    # -- round shapes ------------------------------------------------------------------
    def cyl(self, material, p0, p1, radius, radius1=None, segments=12, caps=(True, True), smooth=True,
            cap_materials=None):
        """Cylinder or cone frustum between two points."""
        radius1 = radius if radius1 is None else radius1
        axis = v_norm(v_sub(p1, p0))
        helper = (0.0, 0.0, 1.0) if abs(axis[2]) < 0.9 else (1.0, 0.0, 0.0)
        u = v_norm(v_cross(helper, axis))
        v = v_cross(axis, u)
        ring0, ring1 = [], []
        for k in range(segments):
            angle = 2.0 * math.pi * k / segments
            radial = v_add(v_mul(u, math.cos(angle)), v_mul(v, math.sin(angle)))
            ring0.append(v_add(p0, v_mul(radial, radius)))
            ring1.append(v_add(p1, v_mul(radial, radius1)))
        faces = [(k, (k + 1) % segments, segments + (k + 1) % segments, segments + k) for k in range(segments)]
        self.add(material, ring0 + ring1, faces, smooth=smooth)
        bottom_material = cap_materials[0] if cap_materials else material
        top_material = cap_materials[1] if cap_materials else material
        if caps[0] and radius > 1e-9:
            self.add(bottom_material, ring0, [tuple(reversed(range(segments)))])
        if caps[1] and radius1 > 1e-9:
            self.add(top_material, ring1, [tuple(range(segments))])

    def revolve(self, material, profile, segments=16, soft=False, smooth=True,
                start_deg=0.0, sweep_deg=360.0):
        """Lathe a (radius, z) profile around the local Z axis.

        Traverse the profile counter-clockwise in the (r, z) half-plane (bottom centre, outwards,
        upwards, back to the axis) so normals point outwards. With ``soft=True`` neighbouring bands
        share their rings (smooth shading along the profile); repeat a point to force a crease.
        ``start_deg``/``sweep_deg`` produce an open sector (used for toroid windings).
        """
        full = sweep_deg >= 359.999
        ring_size = segments if full else segments + 1

        def ring(radius, height):
            if radius < 1e-9:
                return [(0.0, 0.0, height)]
            points = []
            for k in range(ring_size):
                angle = math.radians(start_deg + sweep_deg * k / segments)
                points.append((radius * math.cos(angle), radius * math.sin(angle), height))
            return points

        verts: list = []
        faces: list = []

        def band(start_a, size_a, start_b, size_b):
            for k in range(segments):
                nxt = (k + 1) % segments if full else k + 1
                if size_a == 1 and size_b == 1:
                    continue
                if size_a == 1:
                    faces.append((start_a, start_b + nxt, start_b + k))
                elif size_b == 1:
                    faces.append((start_a + k, start_a + nxt, start_b))
                else:
                    faces.append((start_a + k, start_a + nxt, start_b + nxt, start_b + k))

        if soft:
            starts = []
            for radius, height in profile:
                points = ring(radius, height)
                starts.append((len(verts), len(points)))
                verts.extend(points)
            for index in range(len(profile) - 1):
                if profile[index] == profile[index + 1]:
                    continue
                band(starts[index][0], starts[index][1], starts[index + 1][0], starts[index + 1][1])
        else:
            for index in range(len(profile) - 1):
                if profile[index] == profile[index + 1]:
                    continue
                ring_a = ring(*profile[index])
                ring_b = ring(*profile[index + 1])
                start_a = len(verts)
                verts.extend(ring_a)
                start_b = len(verts)
                verts.extend(ring_b)
                band(start_a, len(ring_a), start_b, len(ring_b))
        self.add(material, verts, faces, smooth=smooth)

    def arc_band(self, material, radius, z0, z1, start_deg, end_deg, segments=6):
        """Curved patch on a cylinder around the local Z axis (stripes and labels)."""
        verts = []
        for k in range(segments + 1):
            angle = math.radians(start_deg + (end_deg - start_deg) * k / segments)
            verts.append((radius * math.cos(angle), radius * math.sin(angle), z0))
        for k in range(segments + 1):
            angle = math.radians(start_deg + (end_deg - start_deg) * k / segments)
            verts.append((radius * math.cos(angle), radius * math.sin(angle), z1))
        row = segments + 1
        faces = [(k, k + 1, row + k + 1, row + k) for k in range(segments)]
        self.add(material, verts, faces, smooth=True)

    def disc(self, material, center, radius, segments=16):
        """Flat disc facing +Z."""
        verts = [(x, y, center[2]) for x, y in circle_points(radius, segments, (center[0], center[1]))]
        self.add(material, verts, [tuple(range(segments))])

    def annulus(self, material, center, inner, outer, segments=16):
        """Flat ring facing +Z."""
        inner_ring = [(x, y, center[2]) for x, y in circle_points(inner, segments, (center[0], center[1]))]
        outer_ring = [(x, y, center[2]) for x, y in circle_points(outer, segments, (center[0], center[1]))]
        faces = [(k, segments + k, segments + (k + 1) % segments, (k + 1) % segments) for k in range(segments)]
        self.add(material, inner_ring + outer_ring, faces)

    def quad(self, material, a, b, c, d, uv=False):
        """Single quad; pass the corners counter-clockwise seen from the visible side."""
        uvs = [[(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]] if uv else None
        self.add(material, [a, b, c, d], [(0, 1, 2, 3)], uvs=uvs)

    def rect(self, material, center, size, uv=False):
        """Flat rectangle facing +Z (decals, screens, pads)."""
        cx, cy, cz = center
        hx, hy = size[0] / 2.0, size[1] / 2.0
        self.quad(material, (cx - hx, cy - hy, cz), (cx + hx, cy - hy, cz),
                  (cx + hx, cy + hy, cz), (cx - hx, cy + hy, cz), uv=uv)

    # -- sweeps ------------------------------------------------------------------------
    def sweep(self, material, path, section, up=(0.0, 0.0, 1.0), smooth=False, caps=(True, True)):
        """Sweep a closed 2D section along a 3D polyline using parallel-transport frames."""
        count = len(path)
        size = len(section)
        tangents = []
        for index in range(count):
            if index == 0:
                direction = v_sub(path[1], path[0])
            elif index == count - 1:
                direction = v_sub(path[-1], path[-2])
            else:
                direction = v_add(v_norm(v_sub(path[index], path[index - 1])),
                                  v_norm(v_sub(path[index + 1], path[index])))
            tangents.append(v_norm(direction))
        u = v_sub(up, v_mul(tangents[0], v_dot(up, tangents[0])))
        if v_len(u) < 1e-6:
            alternative = (1.0, 0.0, 0.0) if abs(tangents[0][0]) < 0.9 else (0.0, 1.0, 0.0)
            u = v_sub(alternative, v_mul(tangents[0], v_dot(alternative, tangents[0])))
        u = v_norm(u)
        verts = []
        for index in range(count):
            tangent = tangents[index]
            u = v_norm(v_sub(u, v_mul(tangent, v_dot(u, tangent))))
            v = v_cross(tangent, u)
            for a, b in section:
                verts.append(v_add(path[index], v_add(v_mul(u, a), v_mul(v, b))))
        faces = []
        for index in range(count - 1):
            ring_a = index * size
            ring_b = (index + 1) * size
            for k in range(size):
                nxt = (k + 1) % size
                faces.append((ring_a + k, ring_a + nxt, ring_b + nxt, ring_b + k))
        self.add(material, verts, faces, smooth=smooth)
        if caps[0]:
            self.add(material, verts[:size], [tuple(reversed(range(size)))])
        if caps[1]:
            self.add(material, verts[-size:], [tuple(range(size))])

    def tube(self, material, path, radius, segments=8, caps=(True, True)):
        self.sweep(material, path, circle_points(radius, segments), smooth=True, caps=caps)

    def bar(self, material, path, width, thickness, up=(0.0, 0.0, 1.0)):
        """Rectangular strip swept along a path (flat leads). ``width`` is measured along ``up``."""
        half_w, half_t = width / 2.0, thickness / 2.0
        section = [(-half_w, -half_t), (half_w, -half_t), (half_w, half_t), (-half_w, half_t)]
        self.sweep(material, path, section, up=up, smooth=False)

    # -- perforated surfaces -----------------------------------------------------------
    def hole_cell(self, material, hole_material, center, cell, hole, depth, chamfer=0.0, shape="square"):
        """Rectangular surface tile with a recessed hole. ``center`` is on the top surface.

        ``shape="round"`` makes a circular hole of diameter ``hole`` (12 segments); the default is a
        square or rectangular hole.
        """
        cx, cy, cz = center
        hx, hy = cell[0] / 2.0, cell[1] / 2.0
        if shape == "round":
            segments = 12
            radius = hole / 2.0
            per_side = segments // 4
            corners = [(hx, hy), (-hx, hy), (-hx, -hy), (hx, -hy)]
            border = []
            for index, (x0, y0) in enumerate(corners):
                x1, y1 = corners[(index + 1) % 4]
                for step in range(per_side):
                    t = step / per_side
                    border.append((cx + x0 + (x1 - x0) * t, cy + y0 + (y1 - y0) * t, cz))

            def circle(r, z):
                return [(cx + r * math.cos(math.radians(45.0 + 360.0 * k / segments)),
                         cy + r * math.sin(math.radians(45.0 + 360.0 * k / segments)), z) for k in range(segments)]

            ring = [(k, (k + 1) % segments, segments + (k + 1) % segments, segments + k) for k in range(segments)]
            self.add(material, border + circle(radius + chamfer, cz), ring)
            if chamfer > 0.0:
                self.add(material, circle(radius + chamfer, cz) + circle(radius, cz - chamfer), ring)
            self.add(hole_material, circle(radius, cz - chamfer) + circle(radius, cz - depth), ring)
            self.add(hole_material, circle(radius, cz - depth), [tuple(range(segments))])
            return
        if isinstance(hole, (tuple, list)):
            half_x, half_y = hole[0] / 2.0, hole[1] / 2.0
        else:
            half_x = half_y = hole / 2.0

        def square(extent_x, extent_y, z):
            return [(cx - extent_x, cy - extent_y, z), (cx + extent_x, cy - extent_y, z),
                    (cx + extent_x, cy + extent_y, z), (cx - extent_x, cy + extent_y, z)]

        ring_faces = [(k, (k + 1) % 4, 4 + (k + 1) % 4, 4 + k) for k in range(4)]
        lip_x, lip_y = half_x + chamfer, half_y + chamfer
        self.add(material, square(hx, hy, cz) + square(lip_x, lip_y, cz), ring_faces)
        if chamfer > 0.0:
            self.add(material, square(lip_x, lip_y, cz) + square(half_x, half_y, cz - chamfer), ring_faces)
        top = cz - chamfer
        self.add(hole_material, square(half_x, half_y, top) + square(half_x, half_y, cz - depth), ring_faces)
        self.add(hole_material, square(half_x, half_y, cz - depth), [(0, 1, 2, 3)])

    def socket_block(self, material, hole_material, origin, columns, rows, pitch, z0, z1,
                     hole=1.0, depth=3.0, margin=None):
        """Female header housing: rectangular block whose top is a grid of recessed holes."""
        margin = pitch / 2.0 if margin is None else margin
        x0 = origin[0] - margin
        y0 = origin[1] - margin
        x1 = origin[0] + (columns - 1) * pitch + margin
        y1 = origin[1] + (rows - 1) * pitch + margin
        walls = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
                 (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
        self.add(material, walls, [(0, 3, 2, 1), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)])
        cell = ((x1 - x0) / columns, (y1 - y0) / rows)
        for row in range(rows):
            for column in range(columns):
                center = (x0 + cell[0] * (column + 0.5), y0 + cell[1] * (row + 0.5), z1)
                self.hole_cell(material, hole_material, center, cell, hole, depth, chamfer=0.15)

    # -- text --------------------------------------------------------------------------
    def text(self, material, string, height, at=(0.0, 0.0, 0.0), anchor="c", rot=0.0):
        """Flat text facing +Z in the current frame. ``height`` is the capital-letter height."""
        if not string:
            return 0.0
        verts2d, faces, (min_x, max_x, min_y, max_y) = _text_outline(string)
        if not faces:
            return 0.0
        scale = height / TEXT_CAP_HEIGHT
        if anchor == "l":
            offset_x = -min_x
        elif anchor == "r":
            offset_x = -max_x
        else:
            offset_x = -(min_x + max_x) / 2.0
        offset_y = -TEXT_CAP_HEIGHT / 2.0
        cos_r = math.cos(math.radians(rot))
        sin_r = math.sin(math.radians(rot))
        verts = []
        for x, y in verts2d:
            px = (x + offset_x) * scale
            py = (y + offset_y) * scale
            verts.append((at[0] + px * cos_r - py * sin_r, at[1] + px * sin_r + py * cos_r, at[2]))
        self.add(material, verts, faces)
        return (max_x - min_x) * scale

    def text_wrap(self, material, string, height, radius, z, center_deg=-90.0):
        """Text wrapped on a cylinder around the local Z axis, readable from outside.

        ``center_deg`` is the angle of the text centre (-90 = facing -Y, the viewer)."""
        if not string:
            return
        verts2d, faces, (min_x, max_x, _min_y, _max_y) = _text_outline(string)
        if not faces:
            return
        scale = height / TEXT_CAP_HEIGHT
        offset_x = -(min_x + max_x) / 2.0
        verts = []
        for x, y in verts2d:
            angle = math.radians(center_deg) + (x + offset_x) * scale / radius
            verts.append((radius * math.cos(angle), radius * math.sin(angle),
                          z + (y - TEXT_CAP_HEIGHT / 2.0) * scale))
        self.add(material, verts, faces)

    # -- statistics --------------------------------------------------------------------
    def triangle_count(self):
        return sum(len(face) - 2 for face in self.faces)


# --------------------------------------------------------------------------- assembly
class Asm:
    """A component under construction: named parts, a transform stack and connection anchors."""

    def __init__(self, component_id):
        self.id = component_id
        self.parts: dict = {}
        self._stack = [IDENTITY]
        self.anchors: list = []
        self.attach_points: list = []
        self.moving: list = []
        self.dynamic_materials: list = []
        self.info: dict = {}

    @property
    def matrix(self):
        return self._stack[-1]

    def part(self, name="body", pivot=None):
        if name not in self.parts:
            world_pivot = xf_point(self.matrix, pivot) if pivot is not None else (0.0, 0.0, 0.0)
            self.parts[name] = Part(self, name, world_pivot)
        return self.parts[name]

    @contextmanager
    def at(self, loc=(0.0, 0.0, 0.0), rot=(0.0, 0.0, 0.0), scale=(1.0, 1.0, 1.0)):
        self._stack.append(mat_mul(self.matrix, mat_compose(loc, rot, scale)))
        try:
            yield self
        finally:
            self._stack.pop()

    def pin(self, pin_id, pos, direction=(0.0, 0.0, -1.0), cp="main", connector="tht-lead",
            shape="round", size=(0.5,), length=None, note=None, parent=None, export_node=True,
            instance=None):
        """Register a physical connection point for electrical pin ``pin_id``.

        ``parent`` names a part whose glTF node carries the anchor (it then follows that node).
        ``export_node=False`` keeps the anchor in metadata only (used for breadboard tie points,
        whose positions are stored as GPU-instance translations instead of 830 extra nodes)."""
        self.anchors.append({
            "pin": str(pin_id),
            "cp": str(cp),
            "position": xf_point(self.matrix, pos),
            "direction": xf_dir(self.matrix, direction),
            "connector": connector,
            "shape": shape,
            "size": [float(value) for value in size],
            "length": None if length is None else float(length),
            "note": note,
            "parent": parent,
            "exportNode": bool(export_node),
            "instance": instance,
        })

    def attach(self, attach_id, pos, direction, kind, parent=None, note=None):
        """Register a non-electrical attachment point (wire exits, cable ports, shafts)."""
        self.attach_points.append({
            "id": str(attach_id),
            "position": xf_point(self.matrix, pos),
            "direction": xf_dir(self.matrix, direction),
            "kind": kind,
            "parent": parent,
            "note": note,
        })

    def movable(self, part_name, kind, axis, limits, pivot=None, parameter=None, note_tr=None):
        """Declare an interactive sub-node (knob, lever, button cap...)."""
        part = self.parts[part_name]
        self.moving.append({
            "part": part_name,
            "kind": kind,
            "axis": xf_dir(self.matrix, axis),
            "pivot": part.pivot if pivot is None else xf_point(self.matrix, pivot),
            "limits": list(limits),
            "parameter": parameter,
            "note_tr": note_tr,
        })

    def dynamic(self, material, role, parameter=None):
        """Declare a material the 3D engine is expected to recolour or light up at runtime."""
        entry = {"material": material, "role": role, "parameter": parameter}
        if entry not in self.dynamic_materials:
            self.dynamic_materials.append(entry)

    def bounds(self):
        low = [float("inf")] * 3
        high = [float("-inf")] * 3
        for part in self.parts.values():
            offsets = part.instances or [(0.0, 0.0, 0.0)]
            if not part.verts:
                continue
            for axis in range(3):
                values = [vertex[axis] for vertex in part.verts]
                shifts = [offset[axis] for offset in offsets]
                low[axis] = min(low[axis], min(values) + min(shifts))
                high[axis] = max(high[axis], max(values) + max(shifts))
        return tuple(low), tuple(high)

    def triangle_count(self):
        return sum(part.triangle_count() * (len(part.instances) if part.instances else 1)
                   for part in self.parts.values())
