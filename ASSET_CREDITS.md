# Asset credits

Record every non-code asset before publishing. The AGPL covers code, not art.

| Asset | Source | Licence / terms | Notes |
|---|---|---|---|
| `docs/references/ref1..ref4` | AI-generated concept images supplied by the project owner | Project owner's rights; not relicensed here | Concepts only, not meshes or blueprints |
| Blender meshes, materials, textures, animation | Original work, this repo | CC BY 4.0 (recommended) | Confirm before first release |
| Music, voice, sound effects | TBD | CC BY 4.0 or CC0 | Record provider and model |
| Merchant logos, creatives, ad copy | Merchants | Third-party | Loaded at runtime, never relicensed |
| `app/public/kits/av2/a13_merchant.glb`, `a15_traveler.glb` (AV2 hero bodies, incl. their rig and idle/walk/jog clips) | 3D models generated with Hyper3D Rodin (Gen-2.5) from Nervix reference art (`assets/references/A13-merchant.png`, `A15-traveler.png`), on the project owner's paid Hyper3D account; optimised in this repo (`scripts/av2/README.md`) | Project owner's rights under the Hyper3D terms for paid generations; shipped with the game, not relicensed as CC | No Poly Haven or other third-party asset used |
| `blender/assets/fountain/rodin_fountain.glb`, `rodin_fountain_albedo.jpg`, `rodin_fountain_normal.jpg` (A01 plaza fountain tiers), and the same mesh and textures embedded in `app/public/slice/nervix_arrival_square.glb` | 3D model generated with Hyper3D Rodin (generation `69d74065-9c97-4cfc-a9c9-237ab2e81d30`) on the project owner's paid Hyper3D account; decimated and its textures downscaled in this repo (`blender/assets/fountain/README.md`) | Project owner's rights under the Hyper3D terms for paid generations; shipped with the game, not relicensed as CC | No Poly Haven or other third-party asset used |
| `blender/textures/arrival/pbr/sandstone_blocks_05_{diffuse,nor_gl,rough}.jpg` (A01 sandstone walls) | Poly Haven (`sandstone_blocks_05`, https://polyhaven.com/a/sandstone_blocks_05) | CC0 1.0 Universal (Public Domain) | 1K PBR diffuse, OpenGL normal, and roughness maps |
| `blender/textures/arrival/pbr/clay_roof_tiles_02_{diffuse,nor_gl,rough}.jpg` (A01 terracotta roofs) | Poly Haven (`clay_roof_tiles_02`, https://polyhaven.com/a/clay_roof_tiles_02) | CC0 1.0 Universal (Public Domain) | 1K PBR diffuse, OpenGL normal, and roughness maps |
| `blender/textures/arrival/pbr/a03_cobble_{warm,warm_n,plum,cream}.jpg` (A01 Fountain Square fan cobbles) | Derived from project owner's reference paving sheet (`assets/references/A03-paving.png`) | Project owner's rights; not relicensed here | Seamless 1024px diffuse + 512px normal + graded plum/cream ring variants |
| `blender/assets/planters/*` (planter and olive plants: Shrub 04, Periwinkle Plant, Flower Gazania) | Poly Haven (polyhaven.com): Shrub 04 by Rico Cilliers; Periwinkle Plant by Amal Kumar; Flower Gazania by James Ray Cock (model) and Jenelle van Heerden (photography). 1k textures, decimated in this repo | CC0 1.0 (public domain) | Sources and hashes in `blender/assets/planters/planters.lock.json` |
