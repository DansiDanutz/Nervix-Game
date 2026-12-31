#!/usr/bin/env node
// Baked rooms, last step: shrink the GLB and light picture written by blender/scripts/room_library.py for the web.
//   node scripts/rooms/pack.mjs <build folder> <room_library> <app/public/kits/rooms> <library>
// Needs @gltf-transform 4.2.1 and sharp installed outside the repo.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, prune, quantize, textureCompress, weld } from "@gltf-transform/functions";
import sharp from "sharp";

const [build, from, out, name] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(join(build, `${from}_raw.glb`));
await doc.transform(
  dedup(),
  prune({ keepAttributes: true }),
  weld(),
  // The light picture is 2048 wide: its coordinates need all 16 bits.
  quantize({ quantizePosition: 14, quantizeNormal: 8, quantizeTexcoord: 16 }),
  textureCompress({ encoder: sharp, targetFormat: "webp", quality: 82, resize: [1024, 1024], pattern: /^(?!.*pictures).*$/ }),
  textureCompress({ encoder: sharp, targetFormat: "webp", quality: 84, pattern: /pictures/ }),
);
await io.write(join(out, `${name}.glb`), doc);
await sharp(await readFile(join(build, `${from}_light.jpg`))).webp({ quality: 84 }).toFile(join(out, `${name}_light.webp`));
await sharp(await readFile(join(build, `${from}_reflection.jpg`))).jpeg({ quality: 82 }).toFile(join(out, `${name}_reflection.jpg`));
