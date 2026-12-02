// Run from app/: node --test src/world/guideEntries.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { GUIDE_INTRO, GUIDE_INTRO_AFTER_SEALS, guideEntries, guideIntro, type GuideTools } from "./guideEntries.ts";
import { LANDMARKS, landmarkMarkers } from "./landmarks.ts";
import { questDestination, sealAt } from "./questFlow.ts";
import { whereFrom } from "./bearing.ts";
import { distanceToMarker } from "../scene/marker.ts";

const tools: GuideTools = { distanceTo: distanceToMarker, whereFrom, sealAt };
const LAYOUT = { spawn: { x: 19, z: 0.6 }, fountain: { x: 0, z: 0, radius: 4.1 }, testBuilderDoor: { x: 15, z: 3.7 } };
const OBJECTS = {
  cafe_terrace: { minX: -8, maxX: 2.8, minZ: 5.7, maxZ: 9.8 },
  casino_perron_W: { minX: -6.7, maxX: -1.4, minZ: -7.3, maxZ: -4.6 },
  arcade_arches: { minX: -41.5, maxX: -8.9, minZ: 8.1, maxZ: 8.9 },
  street_arch: { minX: -45, maxX: -43, minZ: -8.3, maxZ: 8.8 },
};
const markers = landmarkMarkers(LAYOUT, OBJECTS);
const at = (x: number, z: number, quest: Parameters<typeof guideEntries>[0]["quest"] = null) =>
  guideEntries({ landmarks: LANDMARKS, markers, position: { x, z }, quest, destination: questDestination(quest) }, tools);

test("from the arrival spot the guide lists all seven places with honest bearings", () => {
  const rows = at(19, 0.6);
  assert.deepEqual(rows.map((r) => r.id), LANDMARKS.map((l) => l.id));
  const where = Object.fromEntries(rows.map((r) => [r.id, r.where]));
  assert.equal(where["compass-rose"], "here");
  assert.equal(where.fountain, "15 m west");
  assert.equal(where.casino, "20 m west", "the steps are north-west, but mostly west from the arrival street");
  assert.equal(where["street-arch"], "60 m west");
  assert.match(where.cafe, /^\d+ m (west|south-west)$/);
});

test("bearings follow the player", () => {
  const rows = at(0, 6);
  assert.equal(rows.find((r) => r.id === "cafe")!.where, "here", "standing at the terrace's edge");
  assert.equal(rows.find((r) => r.id === "compass-rose")!.where, "20 m east");
});

test("a new quest points at the fountain; nothing else carries a quest line", () => {
  const rows = at(19, 0.6, { stepIndex: 0, seals: [], completed: false });
  assert.deepEqual(rows.filter((r) => r.wanted).map((r) => r.id), ["fountain"]);
  assert.equal(rows.find((r) => r.id === "fountain")!.quest, "The quest leads here next.");
  assert.ok(rows.filter((r) => r.id !== "fountain").every((r) => r.quest === null));
});

test("a reachable seal is announced where it waits, and a recovered one is named", () => {
  const rows = at(0, 0, { stepIndex: 3, seals: ["seal-court"], completed: false });
  assert.equal(rows.find((r) => r.id === "arcade")!.quest, "The Seal of Fair Measure: recovered.");
  assert.equal(rows.find((r) => r.id === "cafe")!.quest, "A seal is waiting here. Stand close and press E.");
  assert.equal(rows.find((r) => r.id === "casino")!.quest, null, "still locked: the guide gives nothing away");
});

test("places not measured yet are left out, not guessed", () => {
  const early = guideEntries({ landmarks: LANDMARKS, markers: landmarkMarkers(LAYOUT, {}), position: { x: 19, z: 0.6 }, quest: null, destination: null }, tools);
  assert.deepEqual(early.map((r) => r.id), ["compass-rose", "fountain", "merchant-house"]);
});

test("the guide speaks in its own voice, briefly, and rows are frozen", () => {
  const words = GUIDE_INTRO.trim().split(/\s+/).length;
  assert.ok(words >= 30 && words <= 60, `${words} words`);
  assert.doesNotMatch(GUIDE_INTRO, /!/);
  assert.ok(at(0, 0).every((r) => Object.isFrozen(r)));
});

test("the second stories stay untold until every seal is recovered", () => {
  assert.ok(at(0, 0).every((r) => r.epilogue === null), "no quest");
  assert.ok(at(0, 0, { stepIndex: 4, seals: ["seal-court", "seal-cafe"], completed: false }).every((r) => r.epilogue === null), "two seals are not enough");
  const after = at(0, 0, { stepIndex: 4, seals: ["seal-court", "seal-cafe", "seal-venue"], completed: true });
  assert.deepEqual(after.map((r) => r.epilogue), LANDMARKS.map((l) => l.epilogue));
  assert.ok(after.every((r) => r.epilogue !== r.story));
});

test("the guide greets a finished quest differently, and briefly", () => {
  assert.equal(guideIntro(null), GUIDE_INTRO);
  assert.equal(guideIntro({ stepIndex: 2, seals: [], completed: false }), GUIDE_INTRO);
  assert.equal(guideIntro({ stepIndex: 4, seals: ["seal-court", "seal-cafe", "seal-venue"], completed: true }), GUIDE_INTRO_AFTER_SEALS);
  const count = GUIDE_INTRO_AFTER_SEALS.trim().split(/\s+/).length;
  assert.ok(count >= 30 && count <= 60, `${count} words`);
  assert.doesNotMatch(GUIDE_INTRO_AFTER_SEALS, /!/);
});
