// Run from app/: node --test src/corner/cornerSurfaces.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bakedSurface, surfaceKind } from "./cornerSurfaces.ts";

const glb = readFileSync(new URL("../../../assets/models/nervix_corner_cafe.glb", import.meta.url));
const gltf = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString()) as {
  meshes: { primitives: { material: number; attributes: Record<string, number> }[] }[];
  materials: { name: string; pbrMetallicRoughness?: { metallicFactor?: number } }[];
};
const kinds = new Map(gltf.meshes.flatMap((m) => m.primitives).map((p) => {
  const m = gltf.materials[p.material];
  return [m.name.replace("corner_game_", ""), surfaceKind(m.name, (m.pbrMetallicRoughness?.metallicFactor ?? 1) >= 0.5, "TEXCOORD_1" in p.attributes)] as const;
}));

test("water moves, gold and iron reflect, everything solid shows baked light", () => {
  assert.deepEqual(["pool", "stream", "foam"].map((k) => kinds.get(k)), ["pool", "stream", "foam"]);
  assert.equal(kinds.get("brass"), "metal");
  assert.equal(kinds.get("glow"), "lamp");
  for (const k of ["stone", "roof", "fan_paving", "fountain", "leaf_a", "bougainvillea", "hill"]) assert.equal(kinds.get(k), "baked", k);
});

test("only glass is drawn as exported", () => {
  assert.deepEqual([...kinds].filter(([, kind]) => kind === "as exported").map(([name]) => name).sort(), ["glass"]);
});

test("detail is found under the exported name", () => {
  assert.ok(bakedSurface("corner_game_stone"));
  assert.equal(bakedSurface("corner_game_wood"), null);
});
