// Run from app/: node --test src/world/sealBeacons.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BEACON_HEIGHT_M, BEACON_STANDOFF_M, BOB_AMPLITUDE_M, BOB_PERIOD_S, SPIN_PERIOD_S, beaconName, beaconPose, beaconSpots } from "./sealBeacons.ts";
import { landmarkMarkers } from "./landmarks.ts";
import { sealAt } from "./questFlow.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
const LAYOUT = { spawn: { x: 19, z: 0.6 }, fountain: { x: 0, z: 0, radius: 4.1 }, testBuilderDoor: { x: 15, z: 3.7 } };
const OBJECTS = {
  cafe_terrace: { minX: -8, maxX: 2.8, minZ: 5.7, maxZ: 9.8 },
  casino_perron_W: { minX: -6.7, maxX: -1.4, minZ: -7.3, maxZ: -4.6 },
  arcade_arches: { minX: -41.5, maxX: -8.9, minZ: 8.1, maxZ: 8.9 },
  street_arch: { minX: -45, maxX: -43, minZ: -8.3, maxZ: 8.8 },
};
/** The markers as App.tsx builds them: `wanted` where the quest lets a seal be recovered now. */
const FOUNTAIN = { x: 0, z: 0 };
const markersFor = (quest: { stepIndex: number; seals: string[]; completed: boolean }) =>
  landmarkMarkers(LAYOUT, OBJECTS).map((m) => ({ ...m, wanted: sealAt(quest, m.seal) !== null }));

test("a new quest shows no beacon: nothing new in the first untouched frame", () => {
  assert.deepEqual(beaconSpots(markersFor({ stepIndex: 0, seals: [], completed: false }), FOUNTAIN), []);
  assert.deepEqual(beaconSpots(markersFor({ stepIndex: 1, seals: [], completed: false }), FOUNTAIN), [], "not until the guide has been consulted");
});

test("once the quest reaches a seal, one beacon hangs in front of that seal's landmark", () => {
  const spots = beaconSpots(markersFor({ stepIndex: 2, seals: [], completed: false }), FOUNTAIN);
  // The arcade runs east-west on the south side: the seal hangs before the middle of its north face.
  assert.deepEqual(spots, [{ seal: "seal-court", landmark: "arcade", x: -25.2, z: 8.1 - BEACON_STANDOFF_M }]);
  assert.ok(Object.isFrozen(spots[0]));
});

test("each seal hangs on the side of its landmark that faces the fountain, outside the footprint", () => {
  const at = (quest: Parameters<typeof markersFor>[0]) => beaconSpots(markersFor(quest), FOUNTAIN)[0];
  const cafe = at({ stepIndex: 3, seals: ["seal-court"], completed: false });
  assert.deepEqual([cafe.seal, cafe.x, cafe.z], ["seal-cafe", -2.6, 5.7 - BEACON_STANDOFF_M], "north of the terrace, towards the fountain");
  const casino = at({ stepIndex: 4, seals: ["seal-court", "seal-cafe"], completed: false });
  assert.equal(casino.seal, "seal-venue");
  assert.ok(Math.abs(casino.x - -4.05) < 1e-9 && Math.abs(casino.z - (-4.6 + BEACON_STANDOFF_M)) < 1e-9, "south of the steps, towards the fountain");
  assert.ok(Math.hypot(casino.x, casino.z) > 4.1, "clear of the fountain's basin");
});

test("a tall, narrow landmark's seal hangs beside it, and a point marker keeps its point", () => {
  const arch = { id: "street-arch", kind: "landmark", slot: null, position: [-44, 0, 0.25] as [number, number, number], footprint: { minX: -45, maxX: -43, minZ: -8.3, maxZ: 8.8 }, seal: "seal-x", wanted: true };
  assert.deepEqual(beaconSpots([arch], FOUNTAIN), [{ seal: "seal-x", landmark: "street-arch", x: -43 + BEACON_STANDOFF_M, z: 0.25 }]);
  const point = { id: "p", kind: "landmark", slot: null, position: [3, 0, 4] as [number, number, number], seal: "seal-y", wanted: true };
  assert.deepEqual(beaconSpots([point], FOUNTAIN), [{ seal: "seal-y", landmark: "p", x: 3, z: 4 }]);
});

test("a recovered seal's beacon is gone and the next one appears", () => {
  const next = beaconSpots(markersFor({ stepIndex: 3, seals: ["seal-court"], completed: false }), FOUNTAIN);
  assert.deepEqual(next.map((s) => s.seal), ["seal-cafe"]);
  assert.deepEqual(beaconSpots(markersFor({ stepIndex: 4, seals: ["seal-court", "seal-cafe", "seal-venue"], completed: true }), FOUNTAIN), []);
});

test("a landmark that is wanted for another reason, or has no seal, gets no beacon", () => {
  assert.deepEqual(beaconSpots([{ id: "fountain", kind: "landmark", slot: null, position: [0, 0, 0], wanted: true }], FOUNTAIN), []);
  assert.deepEqual(beaconSpots([{ id: "cafe", kind: "landmark", slot: null, position: [0, 0, 0], seal: "seal-cafe" }], FOUNTAIN), []);
});

test("the seal bobs gently around its height and turns steadily", () => {
  assert.deepEqual(beaconPose(0), { y: BEACON_HEIGHT_M, yaw: 0 });
  assert.ok(Math.abs(beaconPose(BOB_PERIOD_S / 4).y - (BEACON_HEIGHT_M + BOB_AMPLITUDE_M)) < 1e-9, "top of the bob");
  assert.ok(Math.abs(beaconPose((3 * BOB_PERIOD_S) / 4).y - (BEACON_HEIGHT_M - BOB_AMPLITUDE_M)) < 1e-9, "bottom of the bob");
  assert.ok(Math.abs(beaconPose(SPIN_PERIOD_S / 2).yaw - Math.PI) < 1e-9, "half a turn at half the period");
  for (const t of [0, 1.3, 7, 100]) {
    const p = beaconPose(t);
    assert.ok(Math.abs(p.y - BEACON_HEIGHT_M) <= BOB_AMPLITUDE_M + 1e-9 && p.yaw >= 0 && p.yaw < 2 * Math.PI);
  }
});

test("with reduced motion the seal hangs still", () => {
  assert.deepEqual(beaconPose(12.3, true), { y: BEACON_HEIGHT_M, yaw: 0 });
});

test("the beacons are drawn on the plaza from the same markers the HUD prompt uses, and add no light", () => {
  assert.equal(beaconName("seal-cafe"), "seal-beacon:seal-cafe");
  assert.match(read("../scene/SceneView.tsx"), /<SealBeacons markers=\{props\.markers\} toward=\{plaza\.fountain\} \/>/);
  const beacons = read("../scene/SealBeacons.tsx");
  assert.match(beacons, /beaconSpots\(markers, \{ x, z \}\)/);
  // A light added at run time changes every lit material's program: the whole square would recompile.
  assert.doesNotMatch(beacons, /<pointLight|<spotLight|<directionalLight|new THREE\.\w*Light/);
});
