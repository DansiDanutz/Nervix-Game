// Run from app/: node --test src/scene/salonGlowModel.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CANDLE_RINGS,
  CHANDELIERS,
  FLICKER,
  GLOW,
  LANTERNS,
  WALL_FACES,
  candleFlames,
  flicker,
  phasesFor,
  scallopFor,
  type Vec3,
} from "./salonGlowModel.ts";
import { CEILING, COFFERS } from "./salonDressing.ts";

type Quat = readonly [number, number, number, number];

/** Rotate v by the unit quaternion q (x, y, z, w). */
function rotate([x, y, z]: readonly number[], [qx, qy, qz, qw]: Quat): [number, number, number] {
  const tx = 2 * (qy * z - qz * y);
  const ty = 2 * (qz * x - qx * z);
  const tz = 2 * (qx * y - qy * x);
  return [x + qw * tx + (qy * tz - qz * ty), y + qw * ty + (qz * tx - qx * tz), z + qw * tz + (qx * ty - qy * tx)];
}

/** Every vertex of the salon GLB's meshes in `material`, in the salon's runtime frame. */
function glbVertices(material: string): Vec3[] {
  const glb = readFileSync(new URL("../../public/slice/nervix_openpoker_salon.glb", import.meta.url));
  const jsonLength = glb.readUInt32LE(12);
  const gltf = JSON.parse(glb.subarray(20, 20 + jsonLength).toString("utf8"));
  const bin = 20 + jsonLength + 8;
  const materialIndex = gltf.materials.findIndex((m: { name: string }) => m.name === material);
  const out: Vec3[] = [];
  gltf.meshes.forEach((mesh: { primitives: { material: number; attributes: { POSITION: number } }[] }, meshIndex: number) => {
    const node = gltf.nodes.find((n: { mesh?: number }) => n.mesh === meshIndex);
    const t = node.translation ?? [0, 0, 0];
    const s = node.scale ?? [1, 1, 1];
    const r: Quat = node.rotation ?? [0, 0, 0, 1];
    for (const p of mesh.primitives.filter((prim) => prim.material === materialIndex)) {
      const accessor = gltf.accessors[p.attributes.POSITION];
      const view = gltf.bufferViews[accessor.bufferView];
      const start = bin + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
      for (let i = 0; i < accessor.count; i++) {
        const local = [0, 4, 8].map((o, k) => glb.readFloatLE(start + i * 12 + o) * s[k]);
        const [x, y, z] = rotate(local, r);
        out.push({ x: x + t[0], y: y + t[1], z: z + t[2] });
      }
    }
  });
  return out;
}

const dist = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
/** Every vertex within `reach` of `at`. */
const around = (vs: readonly Vec3[], at: Vec3, reach: number) => vs.filter((v) => dist(v, at) < reach);
const centre = (vs: readonly Vec3[]): Vec3 => ({
  x: vs.reduce((s, v) => s + v.x, 0) / vs.length,
  y: vs.reduce((s, v) => s + v.y, 0) / vs.length,
  z: vs.reduce((s, v) => s + v.z, 0) / vs.length,
});

test("every modelled candle flame sits on a flame in the salon GLB, and every GLB chandelier flame is modelled", () => {
  const glbFlames = glbVertices("oc_candle_glow");
  const modelled = CHANDELIERS.flatMap(candleFlames);
  assert.equal(modelled.length, CHANDELIERS.length * CANDLE_RINGS.reduce((n, r) => n + r.count, 0));
  for (const f of modelled) {
    const near = around(glbFlames, f, 0.1);
    assert.ok(near.length > 0, `a GLB flame at ${f.x.toFixed(2)}, ${f.z.toFixed(2)}`);
    assert.ok(dist(centre(near), f) < 0.03, "on the flame's centre");
  }
  const chandelierFlames = glbFlames.filter((v) => v.y > 5);
  for (const v of chandelierFlames) assert.ok(modelled.some((f) => dist(f, v) < 0.1), "no GLB chandelier flame left without a halo");
});

test("every lantern halo sits inside a GLB lantern, and every lantern in the hall has one", () => {
  const glass = glbVertices("oc_lantern_glow");
  for (const l of LANTERNS) {
    const near = around(glass, l, 0.4);
    assert.ok(near.length > 0, `a lantern at ${l.x}, ${l.z}`);
    const c = centre(near);
    assert.ok(Math.hypot(c.x - l.x, c.z - l.z) < 0.03, "centred in plan");
    assert.ok(l.y > Math.min(...near.map((v) => v.y)) && l.y < Math.max(...near.map((v) => v.y)), "between the glass's base and top");
  }
  // The corridor lanterns past the spade doors (z < -9) belong to the poker room, not the hall.
  const hall = glass.filter((v) => v.z > WALL_FACES.back);
  assert.ok(hall.length < glass.length, "the corridor lanterns are in the file");
  for (const v of hall) assert.ok(LANTERNS.some((l) => dist(l, v) < 0.4), "no hall lantern left without a halo");
});

test("each lantern hangs just off its wall, and its scallop lies flat on that wall behind it", () => {
  for (const l of LANTERNS) {
    const s = scallopFor(l);
    const offWall = l.wall === "back" ? l.z - WALL_FACES.back : Math.abs(WALL_FACES[l.wall] - l.x);
    assert.ok(offWall > 0.2 && offWall < 0.5, "a bracket's reach from the wall");
    if (l.wall === "back") assert.ok(Math.abs(s.z - WALL_FACES.back) <= GLOW.scallop.gap + 1e-9 && s.x === l.x);
    else assert.ok(Math.abs(s.x - WALL_FACES[l.wall]) <= GLOW.scallop.gap + 1e-9 && s.z === l.z);
    // The plane's normal (yaw 0 faces +z) points into the hall.
    const normal = { x: Math.sin(s.yaw), z: Math.cos(s.yaw) };
    assert.ok(normal.x * (l.x - s.x) + normal.z * (l.z - s.z) > 0, "faces the lantern");
    assert.ok(s.y - GLOW.scallop.height / 2 > 0, "stays above the floor");
  }
});

test("the ceiling pool sits just under the plaster, inside its chandelier's coffer", () => {
  const { radius, y } = GLOW.ceiling;
  assert.ok(y < CEILING.y && y > CEILING.y - COFFERS.ribDepth, "under the plaster, above the rib bottoms");
  assert.ok(radius < COFFERS.pitchX / 2 - COFFERS.ribWidth / 2 && radius < COFFERS.pitchZ / 2 - COFFERS.ribWidth / 2 + 0.1);
  assert.ok(radius > COFFERS.roseRadius * 2, "wider than the ceiling rose it surrounds");
});

test("flicker stays within its amplitude, moves over time and differs from flame to flame", () => {
  const a = phasesFor(0);
  const b = phasesFor(1);
  assert.notDeepEqual(a, b);
  const amp = FLICKER.candleAmplitude;
  const samples = Array.from({ length: 400 }, (_, i) => flicker(a, amp, i * 0.037));
  for (const v of samples) assert.ok(v >= 1 - amp - 1e-9 && v <= 1 + amp + 1e-9);
  assert.ok(Math.max(...samples) - Math.min(...samples) > amp, "visibly alive");
  assert.notEqual(flicker(a, amp, 2.5), flicker(b, amp, 2.5));
  assert.equal(flicker(a, 0, 3.3), 1, "no amplitude, no flicker (reduced motion)");
});
