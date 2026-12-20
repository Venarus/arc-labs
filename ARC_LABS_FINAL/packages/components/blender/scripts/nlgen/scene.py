"""Blender-side realisation of an assembly: meshes, anchors, GLB export, .blend source, thumbnail.

The only place where millimetres become metres (``MM``) and where Blender objects are created.
"""
from __future__ import annotations

import math
import os
import struct

import bpy
from mathutils import Vector

from .geometry import to_runtime
from .materials import ensure_material

MM = 0.001
ROOT_PREFIX = "NL_ROOT__"
ANCHOR_PREFIX = "CP__"
PART_PREFIX = "PART__"
ATTACH_PREFIX = "ATTACH__"
INSTANCE_PREFIX = "INST__"
BODY_NODE = "BODY"
COPYRIGHT = "NOTREDA Labs component library (PC03) - original procedural geometry"
NEUTRAL_PATH = "//"
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
PNG_TEXT_CHUNKS = (b"tEXt", b"zTXt", b"iTXt", b"tIME")


def neutralise_machine_paths(scene=None):
    """Keep paths, dates and host details of the generating computer out of saved files.

    * Render stamp options decide which metadata Blender embeds in a rendered PNG (path of the source
      .blend, date, host name ...). All of them are switched off.
    * The render output path is reset to the blend-relative marker.
    * Every File Browser editor stores its last folder in the .blend (the user's Documents folder
      after a factory reset). It is overwritten as well.
    """
    scene = scene or bpy.context.scene
    render = scene.render
    for name in dir(render):
        if name.startswith("use_stamp"):
            setattr(render, name, False)
    _overwrite_path(render, "filepath")
    for screen in bpy.data.screens:
        for area in screen.areas:
            for space in area.spaces:
                if space.type != "FILE_BROWSER":
                    continue
                parameters = space.params
                if parameters is not None:
                    _overwrite_path(parameters, "directory", as_bytes=True)


def _overwrite_path(owner, attribute, as_bytes=False):
    """Replace a path that Blender keeps in a fixed-size buffer.

    Assigning a short string rewrites only the first bytes of the buffer, so the rest of the old path
    would still be written to the .blend. The long filler goes in first; afterwards nothing of the old
    path is left.
    """
    filler, neutral = "/" * 1000, NEUTRAL_PATH
    if as_bytes:
        filler, neutral = filler.encode("ascii"), neutral.encode("ascii")
    setattr(owner, attribute, filler)
    setattr(owner, attribute, neutral)


def strip_png_text(path):
    """Losslessly drop text and time chunks (render timings, dates) from a PNG; pixels are untouched."""
    with open(path, "rb") as handle:
        data = handle.read()
    if data[:8] != PNG_SIGNATURE:
        return False
    kept = [data[:8]]
    removed = 0
    offset = 8
    while offset + 12 <= len(data):
        length = struct.unpack(">I", data[offset:offset + 4])[0]
        end = offset + 12 + length
        if data[offset + 4:offset + 8] in PNG_TEXT_CHUNKS:
            removed += 1
        else:
            kept.append(data[offset:end])
        offset = end
    if offset != len(data):
        return False  # unexpected structure: leave the file exactly as Blender wrote it
    if removed:
        temporary = path + ".tmp"
        with open(temporary, "wb") as handle:
            handle.write(b"".join(kept))
        os.replace(temporary, path)
    return True


def reset_scene():
    """Return to an empty factory scene; this also releases every datablock of the last component."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    units = scene.unit_settings
    units.system = "METRIC"
    units.scale_length = 1.0
    units.length_unit = "MILLIMETERS"
    try:
        bpy.context.preferences.filepaths.save_version = 0
    except Exception:  # noqa: BLE001 - preference is cosmetic (no .blend1 backups)
        pass
    return scene


def flatten_instances(asm):
    """Bake instanced parts into plain geometry (fallback when GPU instancing is disabled)."""
    for part in asm.parts.values():
        if not part.instances:
            continue
        base_verts = list(part.verts)
        base_faces = list(part.faces)
        base_mat = list(part.face_mat)
        base_smooth = list(part.face_smooth)
        part.verts, part.faces, part.face_mat, part.face_smooth = [], [], [], []
        for offset in part.instances:
            start = len(part.verts)
            part.verts.extend((v[0] + offset[0], v[1] + offset[1], v[2] + offset[2]) for v in base_verts)
            part.faces.extend(tuple(start + index for index in face) for face in base_faces)
            part.face_mat.extend(base_mat)
            part.face_smooth.extend(base_smooth)
        part.instances = None


def _build_mesh(name, part):
    px, py, pz = part.pivot
    verts = [((x - px) * MM, (y - py) * MM, (z - pz) * MM) for x, y, z in part.verts]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], part.faces)
    for material_name in part.materials:
        mesh.materials.append(ensure_material(material_name))
    mesh.polygons.foreach_set("material_index", part.face_mat)
    mesh.polygons.foreach_set("use_smooth", part.face_smooth)
    if part.face_uv:
        layer = mesh.uv_layers.new(name="UVMap")
        for face_index, coordinates in part.face_uv.items():
            polygon = mesh.polygons[face_index]
            for offset, uv in enumerate(coordinates):
                layer.data[polygon.loop_start + offset].uv = uv
    mesh.update()
    return mesh


def realize(asm):
    """Create Blender objects for an assembly. Returns (root, export_objects, statistics)."""
    scene = bpy.context.scene
    collection = bpy.data.collections.new("NL_COMPONENT")
    scene.collection.children.link(collection)

    root = bpy.data.objects.new(ROOT_PREFIX + asm.id, None)
    root.empty_display_size = 0.002
    root["nl_component_id"] = asm.id
    root["nl_schema_version"] = "1.0.0"
    root["nl_length_unit"] = "metre"
    collection.objects.link(root)
    objects = [root]
    part_nodes = {}
    stats = {"triangles": 0, "vertices": 0, "meshes": 0, "nodes": 1, "instancedNodes": 0}

    for part in asm.parts.values():
        if not part.faces:
            continue
        mesh = _build_mesh(f"{asm.id}__{part.name}", part)
        triangles = sum(len(polygon.vertices) - 2 for polygon in mesh.polygons)
        stats["meshes"] += 1
        if part.instances:
            holder = bpy.data.objects.new(INSTANCE_PREFIX + part.name, None)
            holder.empty_display_size = 0.002
            holder.parent = root
            holder.location = Vector(part.pivot) * MM
            holder["nl_instance_count"] = len(part.instances)
            collection.objects.link(holder)
            objects.append(holder)
            part_nodes[part.name] = holder
            for index, offset in enumerate(part.instances):
                child = bpy.data.objects.new(f"{part.name}_{index:04d}", mesh)
                child.parent = holder
                child.location = Vector(offset) * MM
                collection.objects.link(child)
                objects.append(child)
            stats["triangles"] += triangles * len(part.instances)
            stats["vertices"] += len(mesh.vertices)
            stats["instancedNodes"] += len(part.instances)
            stats["nodes"] += 1
        else:
            node_name = BODY_NODE if part.name == "body" else PART_PREFIX + part.name
            mesh_object = bpy.data.objects.new(node_name, mesh)
            mesh_object.parent = root
            mesh_object.location = Vector(part.pivot) * MM
            collection.objects.link(mesh_object)
            objects.append(mesh_object)
            part_nodes[part.name] = mesh_object
            stats["triangles"] += triangles
            stats["vertices"] += len(mesh.vertices)
            stats["nodes"] += 1

    def place(empty, entry):
        """Parent an anchor to the root or to the node of a movable part."""
        holder = part_nodes.get(entry.get("parent")) if entry.get("parent") else None
        if holder is not None:
            pivot = Vector(asm.parts[entry["parent"]].pivot)
            empty.parent = holder
            empty.location = (Vector(entry["position"]) - pivot) * MM
        else:
            empty.parent = root
            empty.location = Vector(entry["position"]) * MM
        empty.empty_display_type = "SINGLE_ARROW"
        empty.empty_display_size = 0.002
        empty.rotation_euler = Vector(entry["direction"]).to_track_quat("Z", "Y").to_euler()
        empty["nl_direction"] = [round(value, 6) for value in to_runtime(entry["direction"])]
        collection.objects.link(empty)
        objects.append(empty)
        stats["nodes"] += 1

    for anchor in asm.anchors:
        if not anchor.get("exportNode", True):
            continue
        empty = bpy.data.objects.new(f"{ANCHOR_PREFIX}{anchor['pin']}__{anchor['cp']}", None)
        empty["nl_pin"] = anchor["pin"]
        empty["nl_cp"] = anchor["cp"]
        empty["nl_connector"] = anchor["connector"]
        place(empty, anchor)

    for point in asm.attach_points:
        empty = bpy.data.objects.new(f"{ATTACH_PREFIX}{point['id']}", None)
        empty["nl_attach"] = point["id"]
        empty["nl_kind"] = point["kind"]
        place(empty, point)

    stats["materials"] = len({name for part in asm.parts.values() if part.faces for name in part.materials})
    return root, objects, stats


def export_glb(path, objects, instancing):
    wanted = set(objects)
    for scene_object in bpy.context.scene.objects:
        scene_object.select_set(scene_object in wanted)
    os.makedirs(os.path.dirname(path), exist_ok=True)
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
        export_gpu_instances=bool(instancing),
        export_copyright=COPYRIGHT,
    )


def setup_studio(bounds_mm, size=320, samples=32):
    """Cheap CPU-only thumbnail studio: orthographic camera fitted to the bounding box."""
    scene = bpy.context.scene
    studio = bpy.data.collections.new("NL_STUDIO")
    scene.collection.children.link(studio)
    low = Vector(bounds_mm[0]) * MM
    high = Vector(bounds_mm[1]) * MM
    center = (low + high) / 2.0
    extent = max((high - low).length, 0.002)

    azimuth = math.radians(32.0)
    elevation = math.radians(33.0)
    toward_camera = Vector((
        math.sin(azimuth) * math.cos(elevation),
        -math.cos(azimuth) * math.cos(elevation),
        math.sin(elevation),
    ))
    rotation = (-toward_camera).to_track_quat("-Z", "Y")
    right = rotation @ Vector((1.0, 0.0, 0.0))
    up = rotation @ Vector((0.0, 1.0, 0.0))
    horizontal, vertical = [], []
    for corner_x in (low.x, high.x):
        for corner_y in (low.y, high.y):
            for corner_z in (low.z, high.z):
                offset = Vector((corner_x, corner_y, corner_z)) - center
                horizontal.append(offset.dot(right))
                vertical.append(offset.dot(up))
    width = max(horizontal) - min(horizontal)
    height = max(vertical) - min(vertical)
    shift = right * ((max(horizontal) + min(horizontal)) / 2.0) + up * ((max(vertical) + min(vertical)) / 2.0)

    camera_data = bpy.data.cameras.new("NL_THUMB_CAMERA")
    camera_data.type = "ORTHO"
    camera_data.ortho_scale = max(width, height) * 1.12
    camera_data.clip_start = 0.0005
    camera_data.clip_end = extent * 8.0 + 1.0
    camera = bpy.data.objects.new("NL_THUMB_CAMERA", camera_data)
    camera.location = center + shift + toward_camera * (extent * 3.0 + 0.05)
    camera.rotation_euler = rotation.to_euler()
    studio.objects.link(camera)
    scene.camera = camera

    sun_data = bpy.data.lights.new("NL_THUMB_SUN", "SUN")
    sun_data.energy = 2.6
    sun_data.angle = math.radians(28.0)
    sun = bpy.data.objects.new("NL_THUMB_SUN", sun_data)
    sun.rotation_euler = Vector((0.45, 0.35, -0.82)).to_track_quat("-Z", "Y").to_euler()
    studio.objects.link(sun)

    plane_mesh = bpy.data.meshes.new("NL_SHADOW_CATCHER")
    half = extent * 6.0
    plane_mesh.from_pydata(
        [(-half, -half, 0.0), (half, -half, 0.0), (half, half, 0.0), (-half, half, 0.0)], [], [(0, 1, 2, 3)]
    )
    plane = bpy.data.objects.new("NL_SHADOW_CATCHER", plane_mesh)
    plane.location = (center.x, center.y, low.z - 0.00005)
    plane.is_shadow_catcher = True
    studio.objects.link(plane)

    world = bpy.data.worlds.new("NL_THUMB_WORLD")
    if world.node_tree is None:
        world.use_nodes = True
    background = next((node for node in world.node_tree.nodes if node.type == "BACKGROUND"), None)
    if background is not None:
        background.inputs[0].default_value = (1.0, 1.0, 1.0, 1.0)
        background.inputs[1].default_value = 0.9
    scene.world = world

    render = scene.render
    render.engine = "CYCLES"
    render.resolution_x = size
    render.resolution_y = size
    render.resolution_percentage = 100
    render.film_transparent = True
    if hasattr(render.image_settings, "media_type"):
        render.image_settings.media_type = "IMAGE"
    render.image_settings.file_format = "PNG"
    render.image_settings.color_mode = "RGBA"
    render.image_settings.compression = 70
    scene.view_settings.view_transform = "Standard"
    cycles = scene.cycles
    cycles.device = "CPU"
    cycles.samples = samples
    cycles.use_adaptive_sampling = True
    cycles.adaptive_threshold = 0.05
    cycles.max_bounces = 4
    cycles.glossy_bounces = 2
    cycles.transparent_max_bounces = 8
    cycles.caustics_reflective = False
    cycles.caustics_refractive = False
    cycles.use_denoising = True

    for screen in bpy.data.screens:
        for area in screen.areas:
            for space in area.spaces:
                if space.type == "VIEW_3D":
                    space.clip_start = 0.0005
                    space.clip_end = 10.0


def render_thumbnail(path):
    """CPU render to ``path``; the PNG carries pixels only (no source path, date or timing chunks)."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    scene = bpy.context.scene
    neutralise_machine_paths(scene)
    scene.render.filepath = path
    try:
        bpy.ops.render.render(write_still=True)
    finally:
        _overwrite_path(scene.render, "filepath")
    if not os.path.exists(path):
        return False
    strip_png_text(path)
    return True


def save_blend(path):
    """Save the editable source without any folder of the generating computer inside it."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    neutralise_machine_paths()
    bpy.ops.wm.save_as_mainfile(filepath=path, compress=True, check_existing=False)
    return os.path.exists(path)
