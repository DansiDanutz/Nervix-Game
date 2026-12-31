#!/usr/bin/env node
// AV2 faces, last step: prune and quantize the GLB written by blender/scripts/av2_face.py.
// Body and face are quantized in one shared volume: the game draws both from one skeleton, so their inverse bind matrices must match.
// Unlike finish.mjs it never touches the clips, the scale or the skeleton: the body is already a finished hero.
//   node scripts/av2/packFace.mjs <face-build.glb> <hero.glb>   (needs @gltf-transform 4.2.1 installed outside the repo)
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, prune, quantize, resample } from "@gltf-transform/functions";
const [src, out] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(src);
await doc.transform(resample({ tolerance: 1e-4 }), dedup(), prune(), quantize({ quantizationVolume: "scene", quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12, quantizeWeight: 8 }));
await io.write(out, doc);
let triangles = 0;
for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) triangles += (p.getIndices()?.getCount() ?? 0) / 3;
console.log(JSON.stringify({ out, triangles }));
