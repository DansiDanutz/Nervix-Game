# Rodin fountain centrepiece

Classical limestone fountain centrepiece for the A01 arrival plaza: fluted pedestal, scalloped
lower bowl, baluster stem, small upper bowl, pinecone finial.

- Source: Hyper3D Rodin, generation id `69d74065-9c97-4cfc-a9c9-237ab2e81d30` (0.5 credit).
- License: Hyper3D Rodin output owned by the account holder.

## Files

| File | Contents |
| --- | --- |
| `rodin_fountain.glb` | Mesh only (no material), Y up in the file, Z up after Blender import, centred on the origin, transform applied. 16,200 tris. |
| `rodin_fountain_albedo.jpg` | Base colour, 1024 px, sRGB. |
| `rodin_fountain_normal.jpg` | Tangent-space normal map, 1024 px, non-colour. |

## Preparation

The generated `base_basic_pbr.glb` (60,000 tris, 2048 px PBR textures) was opened in Blender only.
It was decimated with Collapse (ratio 0.27, triangulated) to 16,200 tris; the largest radial
deviation of the silhouette is 0.0087 in source units (height 1.881). The textures were scaled to
1024 px and saved as JPEG (quality 88, Standard view transform). The metallic-roughness map was
dropped: the scene material sets a constant roughness.

## Use

`blender/scripts/arrival_fountain_rodin.py` imports the mesh, fits it into the basin with the
non-uniform piecewise scale from `blender/scripts/arrival_fountain_fit.py` and names it
`fountain_tiers`. The material `ar_fountain_rodin` tints the albedo toward the plaza's cream
limestone and is baked into the arrival lightmap like the rest of the stone.
