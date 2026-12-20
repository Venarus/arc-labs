"""Minimal, dependency-free GLB (glTF 2.0 binary) reader used by the validators.

numpy is used when available (it ships with Blender's Python) for the geometry-proximity checks;
everything else works with the standard library only.
"""
from __future__ import annotations

import json
import math
import struct

try:  # optional acceleration
    import numpy as np
except Exception:  # noqa: BLE001
    np = None

COMPONENT_FORMATS = {5120: ("b", 1), 5121: ("B", 1), 5122: ("h", 2), 5123: ("H", 2), 5125: ("I", 4), 5126: ("f", 4)}
TYPE_SIZES = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
NUMPY_TYPES = {5120: "i1", 5121: "u1", 5122: "<i2", 5123: "<u2", 5125: "<u4", 5126: "<f4"}
INSTANCING = "EXT_mesh_gpu_instancing"


class GlbError(Exception):
    pass


def identity():
    return [[1.0, 0.0, 0.0, 0.0], [0.0, 1.0, 0.0, 0.0], [0.0, 0.0, 1.0, 0.0], [0.0, 0.0, 0.0, 1.0]]


def multiply(a, b):
    return [[sum(a[row][k] * b[k][col] for k in range(4)) for col in range(4)] for row in range(4)]


def trs_matrix(translation=(0.0, 0.0, 0.0), rotation=(0.0, 0.0, 0.0, 1.0), scale=(1.0, 1.0, 1.0)):
    x, y, z, w = rotation
    rot = [
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ]
    matrix = identity()
    for row in range(3):
        for col in range(3):
            matrix[row][col] = rot[row][col] * scale[col]
        matrix[row][3] = translation[row]
    return matrix


def transform_point(matrix, point):
    return tuple(matrix[row][0] * point[0] + matrix[row][1] * point[1] + matrix[row][2] * point[2] + matrix[row][3]
                 for row in range(3))


class Glb:
    """Parsed GLB container with accessor decoding and node world transforms."""

    def __init__(self, path):
        with open(path, "rb") as handle:
            data = handle.read()
        if len(data) < 20:
            raise GlbError("file too small to be a GLB")
        magic, version, length = struct.unpack_from("<4sII", data, 0)
        if magic != b"glTF":
            raise GlbError("missing glTF magic")
        if version != 2:
            raise GlbError(f"unsupported GLB container version {version}")
        if length != len(data):
            raise GlbError(f"declared length {length} differs from file size {len(data)}")
        offset = 12
        self.json = None
        self.bin = b""
        while offset < length:
            chunk_length, chunk_type = struct.unpack_from("<II", data, offset)
            offset += 8
            chunk = data[offset:offset + chunk_length]
            offset += chunk_length
            if chunk_type == 0x4E4F534A:
                self.json = json.loads(chunk.decode("utf-8"))
            elif chunk_type == 0x004E4942:
                self.bin = chunk
        if self.json is None:
            raise GlbError("GLB has no JSON chunk")
        self.size = len(data)
        self.nodes = self.json.get("nodes", [])
        self._world = None

    # -- accessors ---------------------------------------------------------------------
    def accessor(self, index, as_numpy=False):
        accessor = self.json["accessors"][index]
        view = self.json["bufferViews"][accessor["bufferView"]]
        fmt, width = COMPONENT_FORMATS[accessor["componentType"]]
        size = TYPE_SIZES[accessor["type"]]
        count = accessor["count"]
        start = view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
        stride = view.get("byteStride") or width * size
        if start + (count - 1) * stride + width * size > len(self.bin):
            raise GlbError(f"accessor {index} exceeds the binary chunk")
        if np is not None and (as_numpy or count > 2000) and stride == width * size:
            array = np.frombuffer(self.bin, dtype=NUMPY_TYPES[accessor["componentType"]], count=count * size, offset=start)
            array = array.reshape(count, size) if size > 1 else array
            return array if as_numpy else array.tolist()
        values = []
        packer = struct.Struct("<" + fmt * size)
        for item in range(count):
            element = packer.unpack_from(self.bin, start + item * stride)
            values.append(element if size > 1 else element[0])
        if as_numpy and np is not None:
            return np.array(values)
        return values

    # -- scene graph -------------------------------------------------------------------
    def local_matrix(self, node):
        if "matrix" in node:
            m = node["matrix"]
            return [[m[col * 4 + row] for col in range(4)] for row in range(4)]
        return trs_matrix(node.get("translation", (0.0, 0.0, 0.0)), node.get("rotation", (0.0, 0.0, 0.0, 1.0)),
                          node.get("scale", (1.0, 1.0, 1.0)))

    def world_matrices(self):
        if self._world is not None:
            return self._world
        world = {}
        scene = self.json["scenes"][self.json.get("scene", 0)]

        def visit(index, parent):
            node = self.nodes[index]
            matrix = multiply(parent, self.local_matrix(node))
            world[index] = matrix
            for child in node.get("children", []):
                visit(child, matrix)

        for root in scene.get("nodes", []):
            visit(root, identity())
        self._world = world
        return world

    def node_index(self, name):
        for index, node in enumerate(self.nodes):
            if node.get("name") == name:
                return index
        return None

    def node_names(self):
        return [node.get("name", "") for node in self.nodes]

    def world_position(self, name):
        index = self.node_index(name)
        if index is None:
            return None
        matrix = self.world_matrices().get(index)
        if matrix is None:
            return None
        return (matrix[0][3], matrix[1][3], matrix[2][3])

    def instance_translations(self, node):
        extension = node.get("extensions", {}).get(INSTANCING)
        if not extension:
            return None
        attributes = extension["attributes"]
        return self.accessor(attributes["TRANSLATION"]) if "TRANSLATION" in attributes else None

    # -- statistics --------------------------------------------------------------------
    def mesh_nodes(self):
        world = self.world_matrices()
        for index, node in enumerate(self.nodes):
            if "mesh" in node and index in world:
                yield index, node, world[index]

    def statistics(self):
        triangles = 0
        vertices = 0
        draw_calls = 0
        for _index, node, _matrix in self.mesh_nodes():
            instances = self.instance_translations(node)
            factor = len(instances) if instances is not None else 1
            for primitive in self.json["meshes"][node["mesh"]]["primitives"]:
                if primitive.get("mode", 4) != 4:
                    continue
                position = self.json["accessors"][primitive["attributes"]["POSITION"]]
                count = self.json["accessors"][primitive["indices"]]["count"] if "indices" in primitive else position["count"]
                triangles += count // 3 * factor
                vertices += position["count"]
                draw_calls += 1
        return {
            "triangles": triangles, "vertices": vertices, "drawCalls": draw_calls,
            "materials": len(self.json.get("materials", [])),
            "textures": len(self.json.get("textures", [])), "images": len(self.json.get("images", [])),
            "nodes": len(self.nodes), "meshes": len(self.json.get("meshes", [])),
        }

    def bounds(self):
        """World-space axis-aligned bounding box in metres from accessor min/max."""
        low = [math.inf] * 3
        high = [-math.inf] * 3
        for _index, node, matrix in self.mesh_nodes():
            offsets = self.instance_translations(node) or [(0.0, 0.0, 0.0)]
            shift_low = [min(offset[axis] for offset in offsets) for axis in range(3)]
            shift_high = [max(offset[axis] for offset in offsets) for axis in range(3)]
            for primitive in self.json["meshes"][node["mesh"]]["primitives"]:
                accessor = self.json["accessors"][primitive["attributes"]["POSITION"]]
                if "min" not in accessor or "max" not in accessor:
                    raise GlbError("POSITION accessor without min/max")
                for x in (accessor["min"][0] + shift_low[0], accessor["max"][0] + shift_high[0]):
                    for y in (accessor["min"][1] + shift_low[1], accessor["max"][1] + shift_high[1]):
                        for z in (accessor["min"][2] + shift_low[2], accessor["max"][2] + shift_high[2]):
                            point = transform_point(matrix, (x, y, z))
                            for axis in range(3):
                                low[axis] = min(low[axis], point[axis])
                                high[axis] = max(high[axis], point[axis])
        return low, high

    def triangles(self, node_filter=None, expand_instances=False):
        """World-space triangles (metres) as an (N, 3, 3) numpy array. Requires numpy."""
        if np is None:
            raise GlbError("numpy is required for triangle extraction")
        chunks = []
        for index, node, matrix in self.mesh_nodes():
            if node_filter is not None and not node_filter(index, node):
                continue
            world = np.array(matrix)
            for primitive in self.json["meshes"][node["mesh"]]["primitives"]:
                if primitive.get("mode", 4) != 4:
                    continue
                positions = self.accessor(primitive["attributes"]["POSITION"], as_numpy=True).astype(np.float64)
                if "indices" in primitive:
                    indices = self.accessor(primitive["indices"], as_numpy=True).astype(np.int64).reshape(-1, 3)
                else:
                    indices = np.arange(len(positions)).reshape(-1, 3)
                triangles = positions[indices]
                instances = self.instance_translations(node)
                if instances is not None and expand_instances:
                    offsets = np.array(instances, dtype=np.float64)
                    triangles = (triangles[None, :, :, :] + offsets[:, None, None, :]).reshape(-1, 3, 3)
                triangles = triangles @ world[:3, :3].T + world[:3, 3]
                chunks.append(triangles)
        if not chunks:
            return np.zeros((0, 3, 3))
        return np.concatenate(chunks, axis=0)


def point_triangles_distance(point, triangles):
    """Minimum distance from a point to a set of triangles (Ericson closest-point, vectorised)."""
    if len(triangles) == 0:
        return math.inf
    p = np.asarray(point, dtype=np.float64)
    a, b, c = triangles[:, 0], triangles[:, 1], triangles[:, 2]
    ab, ac, bc = b - a, c - a, c - b
    ap, bp, cp = p - a, p - b, p - c
    d1, d2 = (ab * ap).sum(1), (ac * ap).sum(1)
    d3, d4 = (ab * bp).sum(1), (ac * bp).sum(1)
    d5, d6 = (ab * cp).sum(1), (ac * cp).sum(1)
    va = d3 * d6 - d5 * d4
    vb = d5 * d2 - d1 * d6
    vc = d1 * d4 - d3 * d2

    def safe(numerator, denominator):
        return numerator / np.where(np.abs(denominator) < 1e-30, 1e-30, denominator)

    total = va + vb + vc
    closest = a + ab * safe(vb, total)[:, None] + ac * safe(vc, total)[:, None]
    edge_bc = (va <= 0) & ((d4 - d3) >= 0) & ((d5 - d6) >= 0)
    closest = np.where(edge_bc[:, None], b + bc * safe(d4 - d3, (d4 - d3) + (d5 - d6))[:, None], closest)
    edge_ac = (vb <= 0) & (d2 >= 0) & (d6 <= 0)
    closest = np.where(edge_ac[:, None], a + ac * safe(d2, d2 - d6)[:, None], closest)
    closest = np.where(((d6 >= 0) & (d5 <= d6))[:, None], c, closest)
    edge_ab = (vc <= 0) & (d1 >= 0) & (d3 <= 0)
    closest = np.where(edge_ab[:, None], a + ab * safe(d1, d1 - d3)[:, None], closest)
    closest = np.where(((d3 >= 0) & (d4 <= d3))[:, None], b, closest)
    closest = np.where(((d1 <= 0) & (d2 <= 0))[:, None], a, closest)
    return float(np.sqrt(((p - closest) ** 2).sum(1)).min())
