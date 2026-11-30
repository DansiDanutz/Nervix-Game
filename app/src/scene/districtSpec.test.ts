/**
 * A1 drift test: the app side of the district spec. shared/contracts/districts/<id>.json is the
 * single source of truth; until phase C the app keeps its own copies (slice.ts fallbacks, the
 * App.tsx presence district, place.ts ids). This binds each copy, and the manifest the app parses,
 * to the spec, and checks the spec's runtime values are the Blender values after the
 * runtime = (bx, bz, -by) conversion.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { STREET_SPAWN, TEST_BUILDER_DOOR, parseSliceManifest, testBuilderDoor } from "./slice.ts";
import { KNOWN_PLACE_IDS } from "../world/place.ts";

const TOL = 1e-6;
const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), "utf8");

type Vec = readonly number[];
interface Spec {
  id: string;
  aliases: { id: string; scope: string }[];
  plot_district: string;
  place_id: string;
  bounds: { blender: { x0: number; x1: number; y0: number; y1: number }; runtime: { minX: number; maxX: number; minZ: number; maxZ: number } };
  spawn: { blender: Vec; runtime: Vec; yaw: number };
  plots: { id: string; size_class: string; door_blender: Vec; outward_blender: Vec; door_runtime: Vec; outward_runtime: Vec; yaw: number }[];
  doors: { id: string; place_id: string; position_blender: Vec; outward_blender: Vec; runtime: { x: number; z: number; yaw: number } }[];
  venues: { id: string; place_id: string; threshold_blender: Vec; threshold_runtime: Vec; outward_blender: Vec; yaw: number }[];
  chunks: { required: string[] };
  budgets: { glb: { file: string } };
}

const spec = JSON.parse(read("../../../shared/contracts/districts/nervix_city_district_01.json")) as Spec;
const layout = parseSliceManifest(JSON.parse(read("../../public/slice/manifest.json")), "public/slice/manifest.json");

const close = (got: Vec, want: Vec, what: string) => {
  assert.equal(got.length, want.length, what);
  got.forEach((g, i) => assert.ok(Math.abs(g - want[i]) <= TOL, `${what}: [${got}] != [${want}]`));
};
// Spec runtime points carry 3 decimals (spec.coordinates.precision.point), as the exporter rounds them.
const r3 = (v: number) => Math.round(v * 1000) / 1000 + 0;
const point = (b: Vec): Vec => [r3(b[0]), r3(b[2]), r3(-b[1])];
const dir = (b: Vec): Vec => [b[0], -b[1]];
const yawOf = (out: Vec) => Math.atan2(out[0], out[1]);

test("the spec runtime values are the Blender values after the runtime conversion", () => {
  const b = spec.bounds.blender;
  const r = spec.bounds.runtime;
  close([r.minX, r.maxX, r.minZ, r.maxZ], [b.x0, b.x1, -b.y1, -b.y0], "bounds");
  close(spec.spawn.runtime, point(spec.spawn.blender), "spawn");
  for (const p of spec.plots) {
    close(p.door_runtime, point(p.door_blender), `${p.id} door`);
    close(p.outward_runtime, dir(p.outward_blender), `${p.id} outward`);
    close([p.yaw], [yawOf(p.outward_runtime)], `${p.id} yaw`);
  }
  for (const d of spec.doors) {
    const rt = point(d.position_blender);
    close([d.runtime.x, d.runtime.z, d.runtime.yaw], [rt[0], rt[2], yawOf(dir(d.outward_blender))], d.id);
  }
  for (const v of spec.venues) {
    close(v.threshold_runtime, point(v.threshold_blender), `${v.id} threshold`);
    close([v.yaw], [yawOf(dir(v.outward_blender))], `${v.id} yaw`);
  }
});

test("slice.ts STREET_SPAWN is the spec spawn", () => {
  close([STREET_SPAWN.x, STREET_SPAWN.z, STREET_SPAWN.yaw ?? NaN], [spec.spawn.runtime[0], spec.spawn.runtime[2], spec.spawn.yaw], "STREET_SPAWN");
});

test("slice.ts TEST_BUILDER_DOOR is the spec test builder door's place", () => {
  const d = spec.doors.find((x) => x.id === "test_builder_door");
  assert.ok(d, "spec has the test builder door");
  assert.equal(TEST_BUILDER_DOOR.propertyId, d.place_id);
  const door = testBuilderDoor(layout);
  close([door.position[0], door.position[2], door.yaw ?? NaN], [d.runtime.x, d.runtime.z, d.runtime.yaw], "testBuilderDoor(layout)");
});

test("the parsed manifest plaza is the spec spawn, bounds, GLB and chunks", () => {
  const plaza = layout.plaza;
  assert.ok(plaza, "manifest has runtime_layout.plaza");
  const r = spec.bounds.runtime;
  close([plaza.bounds.minX, plaza.bounds.maxX, plaza.bounds.minZ, plaza.bounds.maxZ], [r.minX, r.maxX, r.minZ, r.maxZ], "plaza.bounds");
  close([plaza.spawn.x, plaza.spawn.z, plaza.spawn.yaw ?? NaN], [spec.spawn.runtime[0], spec.spawn.runtime[2], spec.spawn.yaw], "plaza.spawn");
  assert.equal(plaza.glb, spec.budgets.glb.file);
  assert.deepEqual([...plaza.replacesChunks].sort(), [...spec.chunks.required].sort());
});

test("the parsed manifest plots and OpenPoker door are the spec plots and venue", () => {
  assert.deepEqual((layout.plots ?? []).map((p) => p.id), spec.plots.map((p) => p.id));
  for (const [i, p] of spec.plots.entries()) {
    const got = layout.plots?.[i];
    assert.ok(got, p.id);
    assert.equal(got.district, spec.plot_district, p.id);
    assert.equal(got.sizeClass, p.size_class, p.id);
    close([got.door.x, got.door.z, got.door.yaw], [p.door_runtime[0], p.door_runtime[2], p.yaw], `${p.id} door`);
    close([got.outward.x, got.outward.z], p.outward_runtime, `${p.id} outward`);
  }
  const op = spec.venues.find((v) => v.id === "openpoker");
  assert.ok(op, "spec has the OpenPoker venue");
  close([layout.facadeDoor.x, layout.facadeDoor.z, layout.facadeDoor.yaw ?? NaN], [op.threshold_runtime[0], op.threshold_runtime[2], op.yaw], "facadeDoor");
});

test("App.tsx presence district is the spec's presence alias", () => {
  const m = /usePresence\(\{[^}]*?district:\s*"([^"]+)"/s.exec(read("../App.tsx"));
  assert.ok(m, "App.tsx passes a literal presence district");
  const presence = spec.aliases.filter((a) => a.scope === "presence").map((a) => a.id);
  assert.deepEqual(presence, [m[1]]);
});

test("every spec place id is a known app place id", () => {
  const used = [spec.place_id, ...spec.doors.map((d) => d.place_id), ...spec.venues.map((v) => v.place_id)];
  assert.deepEqual(used.filter((id) => !KNOWN_PLACE_IDS.includes(id)), []);
});
