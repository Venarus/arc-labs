# assets/textures

This folder is intentionally empty.

The component library uses no texture images: markings, silkscreen and labels are flat meshes 0.02 mm
above their surface, and every material is a plain PBR colour from
`assets/materials/material_library.json`. The automated validator and the test suite check that no GLB
file contains a texture or an image.

Dynamic surfaces (LCD, OLED and bench-supply screens) expose a quad with 0..1 UV coordinates so that the
3D engine can assign its own run-time texture; such textures belong to the engine, not to this library.

Türkçe: Bu klasör bilerek boştur; kütüphane hiçbir doku görüntüsü kullanmaz.
