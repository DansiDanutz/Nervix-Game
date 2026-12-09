/**
 * The casino floor export: a small GLB, the reel meshes the client spins, and a
 * script that stays inside the world-builder line budget. Positions live in the
 * contract, which the client copy is checked against in app/src/scene/casinoFloor.test.ts.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const glb = readFileSync(join(root, "app/public/slice/casino_floor.glb"));
const script = readFileSync(join(root, "blender/scripts/casino_floor_props.py"), "utf8");

function gltf(buf) {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const length = view.getUint32(12, true);
  return JSON.parse(new TextDecoder().decode(buf.subarray(20, 20 + length)));
}

test("the casino floor script is reproducible and stays under 400 lines", () => {
  assert.match(script, /NERVIX_MANAGED/);
  assert.match(script, /casino_floor\.json/);
  assert.match(script, /nervix_city_district_01/, "it must name the file it refuses to open");
  assert.ok(script.split("\n").length < 400);
});

test("the exported GLB is small and names a reel on every cabinet", () => {
  assert.ok(glb.length < 2 * 1024 * 1024, `glb is ${glb.length} bytes`);
  const doc = gltf(glb);
  const names = (doc.nodes ?? []).map((n) => n.name).filter(Boolean);
  const reels = names.filter((n) => n.startsWith("casino_reel_"));
  assert.equal(reels.length, 15, "five cabinets, three reels each");
  assert.ok(names.includes("tournament_desk"));
  assert.ok(names.includes("slot_w1") || names.some((n) => n.startsWith("slot_w")));
  let tris = 0;
  for (const mesh of doc.meshes ?? []) {
    for (const prim of mesh.primitives ?? []) {
      const acc = doc.accessors[prim.indices ?? prim.attributes.POSITION];
      tris += acc.count / 3;
    }
  }
  assert.ok(tris < 20_000, `tris ${tris}`);
});
