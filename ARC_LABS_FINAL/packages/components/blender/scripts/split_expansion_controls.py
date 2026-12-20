"""Separates the operable parts of expansion models into nodes of their own (run inside Blender).

A NOTREDA Component package delivers every model as one mesh. A knob, a lever or a slider that is
part of that mesh cannot be moved in the 3D view, so the potentiometers, switches and push buttons
of a package were still models. This script opens the delivered GLB of each such part in Blender,
moves the faces of the operable part into an object of its own (a child of the root, its origin at
the pivot) and writes the model again with the exporter settings of the library generator:

    <out>/<component>.glb      the model with its PART__ nodes
    <out>/controls.json        component -> interactiveParts (node, kind, axis, pivot, limits, parameter)

Nothing else changes: not a vertex, not a material, not an anchor. `scripts/apply_expansion_controls.py`
checks exactly that, triangle by triangle, before it puts the files into the package.

    blender --background --python split_expansion_controls.py -- --models <package>/models --out <folder>

or, in a running Blender, set SOURCE_DIR and OUTPUT_DIR and call `main()`. Blender 5.3 (glTF I/O 5.3).
The scene of the open file is emptied: run it in a scratch file.

Which faces are the operable part, per family:

    panel potentiometers   the aluminium shaft with its flat            -> PART__shaft, turns about the shaft
    trimmers               the adjustment screw with its slot           -> PART__screw / PART__rotor
    toggle switches        the lever                                    -> PART__lever, tilts along the pin row
    rocker switch          the rocker                                   -> PART__rocker
    DIP switches           every slider (pieces of one material)        -> PART__slider1..n, slides across the slot
    tactile switches       the plunger (the piece above the body)       -> PART__plunger, pressed down

The parameters the parts are bound to (position, closed, switch1.., pressed) are those the family
rules of the library add to these parts (src/expansions/families.ts).
"""
import json
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

SOURCE_DIR = ""
OUTPUT_DIR = ""

AXES = {"x": [1.0, 0.0, 0.0], "y": [0.0, 1.0, 0.0], "z": [0.0, 0.0, 1.0]}

# component: (node, materials of the part, axis of rotation, travel in degrees, what the travel is)
POTENTIOMETERS = {
    "ntc.pas.rv16": ("PART__shaft", ["metal_alu", "metal_dark"], "z", 300.0, "Mil 300° döner (üretici verisi)"),
    "ntc.pas.rv24": ("PART__shaft", ["metal_alu", "metal_dark"], "z", 300.0, "Mil 300° döner (üretici verisi)"),
    "ntc.pas.3590s": ("PART__shaft", ["metal_alu", "metal_dark"], "z", 3600.0, "Mil 10 tur döner (3600°)"),
    "ntc.pas.3266w": ("PART__screw", ["metal_brass", "metal_dark"], "y", 12 * 360.0, "Ayar vidası 12 tur döner"),
    "ntc.pas.3296w": ("PART__screw", ["metal_brass", "metal_dark"], "y", 25 * 360.0, "Ayar vidası 25 tur döner"),
    "ntc.pas.3296y": ("PART__screw", ["metal_brass", "metal_dark"], "y", 25 * 360.0, "Ayar vidası 25 tur döner"),
    "ntc.pas.3296x": ("PART__screw", ["metal_brass", "metal_dark"], "z", 25 * 360.0, "Ayar vidası 25 tur döner"),
    "ntc.pas.3386p": ("PART__screw", ["metal_brass", "metal_dark"], "y", 310.0, "Tek tur ayar: mekanik açı 310° (Bourns 3386 veri sayfası)"),
    "ntc.pas.rm065": ("PART__rotor", ["plastic_blue", "metal_dark"], "y", 270.0, "Tek tur ayar: 270° alınmıştır (üreticiye göre 210°–270°)"),
}
TOGGLES = ["ntc.dmr.mts-103", "ntc.dmr.mts-202", "ntc.dmr.mts-203"]
# The lever of this part is modelled leaning to one side: its angle is the throw of the family.
TOGGLE_REFERENCE = "ntc.dmr.mts-202"
ROCKERS = ["ntc.dmr.kcd4-201"]
DIP_SWITCHES = ["ntc.dmr.dip-switch-2", "ntc.dmr.dip-switch-6", "ntc.dmr.dip-switch-8", "ntc.dmr.dip-switch-10"]
# component: (travel in millimetres, where the travel comes from)
PUSH_BUTTONS = {
    "ntc.dmr.b3f-4055": (0.3, "0,3 mm (Omron B3F ön hareket mesafesi)"),
    "ntc.dmr.b3s-1000": (0.25, "0,25 mm (tipik değer)"),
}


# ---------------------------------------------------------------------------- scene and files


def purge_scene():
    """Empties the scratch file: every object and every data block an import created."""
    if bpy.context.object is not None and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    for scene_object in list(bpy.data.objects):
        bpy.data.objects.remove(scene_object, do_unlink=True)
    for blocks in (bpy.data.meshes, bpy.data.materials, bpy.data.images, bpy.data.cameras, bpy.data.lights):
        for block in list(blocks):
            blocks.remove(block)
    for collection in list(bpy.data.collections):
        bpy.data.collections.remove(collection)


def import_model(component_id):
    purge_scene()
    path = os.path.join(SOURCE_DIR, f"{component_id}.glb")
    bpy.ops.import_scene.gltf(filepath=path, merge_vertices=False, import_shading="NORMALS")
    roots = [scene_object for scene_object in bpy.data.objects if scene_object.parent is None]
    if len(roots) != 1 or roots[0].type != "MESH":
        raise RuntimeError(f"{component_id}: expected one mesh root, found {[item.name for item in roots]}")
    return roots[0]


def export_model(root, component_id):
    for scene_object in bpy.context.scene.objects:
        scene_object.select_set(False)
    for scene_object in [root] + list(root.children_recursive):
        scene_object.select_set(True)
    bpy.context.view_layer.objects.active = root
    path = os.path.join(OUTPUT_DIR, f"{component_id}.glb")
    # The settings of the library generator (nlgen/scene.py, export_glb).
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_extras=True,
        export_cameras=False,
        export_lights=False,
        export_animations=False,
        export_skins=False,
        export_morph=False,
        export_normals=True,
        export_texcoords=True,
        export_tangents=False,
        export_materials="EXPORT",
        export_gpu_instances=False,
    )
    return path


# ---------------------------------------------------------------------------- coordinates


def to_model(vector):
    """Blender (x, y, z) in metres -> model coordinates of the GLB (x, z, -y) in millimetres."""
    return (vector.x * 1000.0, vector.z * 1000.0, -vector.y * 1000.0)


def from_model(point_mm):
    """Model coordinates in millimetres -> Blender vector in metres."""
    x, y, z = point_mm
    return Vector((x / 1000.0, -z / 1000.0, y / 1000.0))


def rounded(values):
    return [round(float(value), 3) + 0.0 for value in values]


# ---------------------------------------------------------------------------- faces


def slot_index(scene_object, material_name):
    for index, slot in enumerate(scene_object.material_slots):
        if slot.material is not None and slot.material.name == material_name:
            return index
    raise RuntimeError(f"{scene_object.name}: no material {material_name}")


def polygons_of_materials(root, material_names):
    indices = {slot_index(root, name) for name in material_names}
    return [polygon.index for polygon in root.data.polygons if polygon.material_index in indices]


def face_clusters(mesh, material_index):
    """Faces of one material grouped into pieces that touch (vertices compared by position)."""
    parent = {}

    def find(item):
        while parent[item] != item:
            parent[item] = parent[parent[item]]
            item = parent[item]
        return item

    faces = [polygon for polygon in mesh.polygons if polygon.material_index == material_index]
    for polygon in faces:
        keys = []
        for vertex_index in polygon.vertices:
            co = mesh.vertices[vertex_index].co
            keys.append((round(co.x, 6), round(co.y, 6), round(co.z, 6)))
        for key in keys:
            parent.setdefault(key, key)
        for key in keys[1:]:
            first, second = find(keys[0]), find(key)
            if first != second:
                parent[second] = first
    groups = {}
    for polygon in faces:
        co = mesh.vertices[polygon.vertices[0]].co
        groups.setdefault(find((round(co.x, 6), round(co.y, 6), round(co.z, 6))), []).append(polygon.index)
    return list(groups.values())


def bounds_mm(mesh, polygon_indices):
    """Bounding box of some faces in model coordinates (millimetres)."""
    points = np.array([to_model(mesh.vertices[vertex].co) for polygon_index in polygon_indices for vertex in mesh.polygons[polygon_index].vertices])
    return points.min(axis=0).tolist(), points.max(axis=0).tolist()


def lever_axis(mesh, polygon_indices):
    """Base point and direction of an elongated part (model coordinates, millimetres)."""
    vertex_indices = sorted({vertex for polygon_index in polygon_indices for vertex in mesh.polygons[polygon_index].vertices})
    points = np.array([to_model(mesh.vertices[index].co) for index in vertex_indices])
    centroid = points.mean(axis=0)
    _, _, vectors = np.linalg.svd(points - centroid)
    direction = vectors[0]
    if direction[1] < 0:
        direction = -direction
    along = (points - centroid) @ direction
    base = points[along < along.min() + 0.05].mean(axis=0)
    return base, direction


def separate_polygons(root, polygon_indices, name):
    """Moves the given faces of the root mesh into an object of their own, a child of the root."""
    wanted = set(polygon_indices)
    for scene_object in bpy.context.scene.objects:
        scene_object.select_set(False)
    bpy.context.view_layer.objects.active = root
    root.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    edit_mesh = bmesh.from_edit_mesh(root.data)
    edit_mesh.faces.ensure_lookup_table()
    for element in list(edit_mesh.verts) + list(edit_mesh.edges):
        element.select = False
    for face in edit_mesh.faces:
        face.select = face.index in wanted
    edit_mesh.select_flush(True)
    bmesh.update_edit_mesh(root.data)
    bpy.ops.mesh.separate(type="SELECTED")
    bpy.ops.object.mode_set(mode="OBJECT")
    created = [scene_object for scene_object in bpy.context.selected_objects if scene_object is not root]
    if len(created) != 1:
        raise RuntimeError(f"{root.name}: separating {name} gave {len(created)} objects")
    part = created[0]
    part.name = name
    part.data.name = name
    # Only the materials the part uses stay on it; the identification of the root stays on the root.
    for scene_object in bpy.context.scene.objects:
        scene_object.select_set(False)
    bpy.context.view_layer.objects.active = part
    part.select_set(True)
    bpy.ops.object.material_slot_remove_unused()
    for key in list(part.keys()):
        del part[key]
    part.parent = root
    part.matrix_parent_inverse = Matrix.Identity(4)
    return part


def set_origin(part, pivot_mm):
    """Moves the origin of a part to its pivot without moving its geometry."""
    pivot = from_model(pivot_mm)
    part.data.transform(Matrix.Translation(-pivot))
    part.location = pivot
    part.rotation_euler = (0.0, 0.0, 0.0)
    part.scale = (1.0, 1.0, 1.0)


def clean_root(root):
    for scene_object in bpy.context.scene.objects:
        scene_object.select_set(False)
    bpy.context.view_layer.objects.active = root
    root.select_set(True)
    bpy.ops.object.material_slot_remove_unused()


# ---------------------------------------------------------------------------- families


def process_potentiometer(component_id):
    node, materials, axis_name, travel, travel_note = POTENTIOMETERS[component_id]
    root = import_model(component_id)
    faces = polygons_of_materials(root, materials)
    low, high = bounds_mm(root.data, polygons_of_materials(root, [materials[0]]))
    # A point of the axis of rotation, where the part leaves the body.
    pivot = [(low[index] + high[index]) / 2 for index in range(3)]
    axis_index = "xyz".index(axis_name)
    pivot[axis_index] = low[axis_index]
    part = separate_polygons(root, faces, node)
    set_origin(part, pivot)
    clean_root(root)
    export_model(root, component_id)
    half = travel / 2
    view = "Üstten" if axis_name == "y" else "Önden (milin ucundan)"
    return [{
        "node": node,
        "kind": "rotary",
        "axis": AXES[axis_name],
        "pivot": rounded(pivot),
        "limits": [half, -half],
        "parameter": "position",
        "noteTr": f"{travel_note}. Konum 0: saat yönünün tersine dayalı (CCW ucu, +{half:g}°); konum 1: saat yönüne dayalı (CW ucu, -{half:g}°). {view} bakışta saat yönü, eksen etrafında negatif açıdır.",
    }]


def toggle_throw_angle():
    root = import_model(TOGGLE_REFERENCE)
    _, direction = lever_axis(root.data, polygons_of_materials(root, ["metal_can"]))
    return abs(math.degrees(math.atan2(direction[0], direction[1])))


def process_toggle(component_id, throw_angle):
    root = import_model(component_id)
    faces = polygons_of_materials(root, ["metal_can"])
    base, direction = lever_axis(root.data, faces)
    baked = math.degrees(math.atan2(direction[0], direction[1]))
    part = separate_polygons(root, faces, "PART__lever")
    set_origin(part, base)
    clean_root(root)
    export_model(root, component_id)
    if abs(baked) > 1.0:
        # The model leans to one side: that is the pose of the first position.
        limits = [0.0, round(-2 * baked, 2)]
        pose = f"model {'+X' if baked > 0 else '-X'} yönüne {abs(baked):.1f}° yatıktır".replace(".", ",")
    else:
        limits = [round(throw_angle, 2), round(-throw_angle, 2)]
        pose = "model kolu ortada (dik) gösterir"
    return [{
        "node": "PART__lever",
        "kind": "rotary",
        "axis": [0.0, 0.0, -1.0],
        "pivot": rounded(base),
        "limits": limits,
        "parameter": "position",
        "noteTr": f"Kol iki kararlı konum arasında devrilir; {pose}. Kol, bağlanan kontağın karşı tarafına yatar: 'a' konumunda (ortak uç A'ya bağlı) kol B tarafına (+X) bakar.",
    }]


def process_rocker(component_id):
    root = import_model(component_id)
    faces = polygons_of_materials(root, ["plastic_red"])
    low, high = bounds_mm(root.data, faces)
    pivot = [(low[0] + high[0]) / 2, low[1], (low[2] + high[2]) / 2]
    part = separate_polygons(root, faces, "PART__rocker")
    set_origin(part, pivot)
    clean_root(root)
    export_model(root, component_id)
    return [{
        "node": "PART__rocker",
        "kind": "rotary",
        "axis": [0.0, 0.0, -1.0],
        "pivot": rounded(pivot),
        "limits": [-10.0, 10.0],
        "parameter": "closed",
        "noteTr": "Basılan taraf 10° devrilir; iki kararlı konum (açık: -X tarafı basılı, kapalı: +X tarafı basılı). Model kapağı ortada (düz) gösterir.",
    }]


def process_dip(component_id):
    root = import_model(component_id)
    described = []
    for cluster in face_clusters(root.data, slot_index(root, "plastic_white")):
        low, high = bounds_mm(root.data, cluster)
        described.append((round((low[2] + high[2]) / 2, 4), low, high, cluster))
    # Switch 1 is at the end of the first pins (S1A, S1B): the most negative Z.
    described.sort(key=lambda item: item[0])
    # Faces are identified by a marker that survives the separations: indices change with each of them.
    layer = root.data.attributes.new(name="nl_slider", type="INT", domain="FACE")
    for number, (_, _, _, cluster) in enumerate(described, start=1):
        for polygon_index in cluster:
            layer.data[polygon_index].value = number
    parts = []
    for number, (centre_z, low, high, _) in enumerate(described, start=1):
        marker = root.data.attributes["nl_slider"]
        faces = [polygon.index for polygon in root.data.polygons if marker.data[polygon.index].value == number]
        part = separate_polygons(root, faces, f"PART__slider{number}")
        if "nl_slider" in part.data.attributes:
            part.data.attributes.remove(part.data.attributes["nl_slider"])
        pivot = [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, centre_z]
        set_origin(part, pivot)
        travel = round(-low[0], 3)
        parts.append({
            "node": f"PART__slider{number}",
            "kind": "linear",
            "axis": [1.0, 0.0, 0.0],
            "pivot": rounded(pivot),
            "limits": [0.0, travel],
            "parameter": f"switch{number}",
            "noteTr": f"Sürgü yuvasının öteki ucuna {str(travel).replace('.', ',')} mm itildiğinde kontak kapanır (S{number}A–S{number}B).",
        })
    root.data.attributes.remove(root.data.attributes["nl_slider"])
    clean_root(root)
    export_model(root, component_id)
    return parts


def process_button(component_id):
    travel, travel_note = PUSH_BUTTONS[component_id]
    root = import_model(component_id)
    described = [(bounds_mm(root.data, cluster), cluster) for cluster in face_clusters(root.data, slot_index(root, "plastic_black"))]
    described.sort(key=lambda item: item[0][0][1])
    (low, high), plunger = described[-1]
    if len(described) != 2 or low[1] < described[0][0][1][1]:
        raise RuntimeError(f"{component_id}: the plunger is not a piece of its own above the body")
    part = separate_polygons(root, plunger, "PART__plunger")
    pivot = [(low[0] + high[0]) / 2, high[1], (low[2] + high[2]) / 2]
    set_origin(part, pivot)
    clean_root(root)
    export_model(root, component_id)
    return [{
        "node": "PART__plunger",
        "kind": "push",
        "axis": [0.0, -1.0, 0.0],
        "pivot": rounded(pivot),
        "limits": [0.0, travel],
        "parameter": "pressed",
        "noteTr": f"Basıldığında {travel_note} aşağı iner; bırakıldığında geri döner (anlık).",
    }]


def main():
    if not SOURCE_DIR or not OUTPUT_DIR:
        raise RuntimeError("SOURCE_DIR and OUTPUT_DIR must be set (or pass --models and --out)")
    os.makedirs(OUTPUT_DIR, exist_ok=True)
    controls = {}
    for component_id in POTENTIOMETERS:
        controls[component_id] = process_potentiometer(component_id)
    throw_angle = toggle_throw_angle()
    for component_id in TOGGLES:
        controls[component_id] = process_toggle(component_id, throw_angle)
    for component_id in ROCKERS:
        controls[component_id] = process_rocker(component_id)
    for component_id in DIP_SWITCHES:
        controls[component_id] = process_dip(component_id)
    for component_id in PUSH_BUTTONS:
        controls[component_id] = process_button(component_id)
    purge_scene()
    document = {
        "schemaVersion": "1.0.0",
        "generatedBy": "blender/scripts/split_expansion_controls.py",
        "blender": bpy.app.version_string,
        "components": {component_id: controls[component_id] for component_id in sorted(controls)},
    }
    with open(os.path.join(OUTPUT_DIR, "controls.json"), "w", encoding="utf-8", newline="\n") as handle:
        json.dump(document, handle, ensure_ascii=False, indent=1)
        handle.write("\n")
    return document


if __name__ == "__main__":
    arguments = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    for flag, target in (("--models", "SOURCE_DIR"), ("--out", "OUTPUT_DIR")):
        if flag in arguments:
            globals()[target] = os.path.abspath(arguments[arguments.index(flag) + 1])
    if SOURCE_DIR and OUTPUT_DIR:
        written = main()
        print(f"[controls] {len(written['components'])} models written to {OUTPUT_DIR}")
