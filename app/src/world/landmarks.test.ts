// Run from app/: node --test src/world/landmarks.test.ts
// W1: since E1 retired the root manifest the guide was empty and no seal could be collected.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LANDMARKS, LANDMARK_OBJECTS, footprintOf, landmarkById, landmarkMarkers, type Footprint } from "./landmarks.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
const words = (s: string) => s.trim().split(/\s+/).length;

/** The layout and object boxes of the committed slice (app/public/slice), rounded. */
const LAYOUT = { spawn: { x: 19, z: 0.6 }, fountain: { x: 0, z: 0, radius: 4.1 }, testBuilderDoor: { x: 15, z: 3.7 } };
const OBJECTS: Record<string, Footprint> = {
  cafe_terrace: { minX: -8, maxX: 2.8, minZ: 5.7, maxZ: 9.8 },
  casino_perron_W: { minX: -6.7, maxX: -1.4, minZ: -7.3, maxZ: -4.6 },
  arcade_arches: { minX: -41.5, maxX: -8.9, minZ: 8.1, maxZ: 8.9 },
  street_arch: { minX: -45, maxX: -43, minZ: -8.3, maxZ: 8.8 },
};

test("there are seven landmarks with unique ids and names", () => {
  assert.equal(LANDMARKS.length, 7);
  assert.equal(new Set(LANDMARKS.map((l) => l.id)).size, 7);
  assert.equal(new Set(LANDMARKS.map((l) => l.name)).size, 7);
  for (const l of LANDMARKS) assert.match(l.id, /^[a-z][a-z-]*$/);
});

test("every landmark has a one-line hint and a story worth stopping for", () => {
  for (const l of LANDMARKS) {
    assert.ok(l.hint.length >= 30 && l.hint.length <= 100, `${l.id} hint is ${l.hint.length} characters`);
    assert.ok(words(l.story) >= 60 && words(l.story) <= 120, `${l.id} story is ${words(l.story)} words`);
    for (const text of [l.hint, l.story, l.seal?.recovered ?? ""]) {
      assert.doesNotMatch(text, /!/, `${l.id}: no exclamation marks`);
      assert.doesNotMatch(text, /\s{2,}/, `${l.id}: no doubled spaces`);
    }
  }
});

test("every landmark has a second story for after the seals, shorter than the first and different from it", () => {
  for (const l of LANDMARKS) {
    assert.ok(words(l.epilogue) >= 35 && words(l.epilogue) <= 70, `${l.id} epilogue is ${words(l.epilogue)} words`);
    assert.doesNotMatch(l.epilogue, /!/, `${l.id}: no exclamation marks`);
    assert.doesNotMatch(l.epilogue, /\s{2,}/, `${l.id}: no doubled spaces`);
    assert.doesNotMatch(l.epilogue, /\b(win|winnings|jackpot|prize|reward|bet|payout|free money)\b/i, l.id);
    const first = new Set(l.story.split(/(?<=\.)\s+/));
    for (const sentence of l.epilogue.split(/(?<=\.)\s+/)) assert.ok(!first.has(sentence), `${l.id}: "${sentence}" repeats the first story`);
  }
  assert.equal(new Set(LANDMARKS.map((l) => l.epilogue)).size, LANDMARKS.length);
});

test("each seal is named in the second story of the landmark that held it", () => {
  for (const l of LANDMARKS) if (l.seal) assert.ok(l.epilogue.includes(l.seal.name.replace(/^The /, "")), `${l.id} tells its seal's story`);
});

test("the stories never promise money, winnings or rewards", () => {
  for (const l of LANDMARKS) {
    assert.doesNotMatch(`${l.story} ${l.seal?.recovered ?? ""}`, /\b(win|winnings|jackpot|prize|reward|bet|payout|free money)\b/i, l.id);
  }
});

test("the three seals of the quest each sit at exactly one landmark, with a name and a line", () => {
  const server = read("../../../server/src/quests.mjs");
  const seals = /seals: Object\.freeze\(\[([^\]]+)\]\)/.exec(server)?.[1].match(/seal-[a-z]+/g) ?? [];
  assert.deepEqual(seals, ["seal-court", "seal-cafe", "seal-venue"], "the server's seal ids");
  const placed = LANDMARKS.flatMap((l) => (l.seal ? [l.seal.id] : []));
  assert.deepEqual([...placed].sort(), [...seals].sort());
  for (const l of LANDMARKS) {
    if (!l.seal) continue;
    assert.match(l.seal.name, /^The Seal of /);
    assert.ok(words(l.seal.recovered) >= 15, `${l.id} seal line`);
  }
});

test("no seal sits on a door: E at a door enters it (input/keys.ts), so a seal there could never be taken", () => {
  assert.equal(landmarkById("merchant-house")?.seal, undefined);
  assert.deepEqual(landmarkById("casino")?.source, { kind: "objects", names: ["casino_perron_W"] }, "the steps, not the threshold");
});

test("every object a landmark is anchored to exists in the arrival GLB", () => {
  const glb = readFileSync(new URL("../../public/slice/nervix_arrival_square.glb", import.meta.url));
  const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString("utf8")) as { nodes: { name?: string }[] };
  const names = new Set(json.nodes.map((n) => n.name));
  assert.deepEqual([...LANDMARK_OBJECTS].sort(), Object.keys(OBJECTS).sort());
  for (const name of LANDMARK_OBJECTS) assert.ok(names.has(name), `${name} is in the exported square`);
});

test("footprints come from the layout or from the measured objects, never from constants here", () => {
  assert.deepEqual(footprintOf(landmarkById("compass-rose")!, LAYOUT, {}), { minX: 19, maxX: 19, minZ: 0.6, maxZ: 0.6 });
  assert.deepEqual(footprintOf(landmarkById("fountain")!, LAYOUT, {}), { minX: -4.1, maxX: 4.1, minZ: -4.1, maxZ: 4.1 });
  assert.deepEqual(footprintOf(landmarkById("merchant-house")!, LAYOUT, {}), { minX: 15, maxX: 15, minZ: 3.7, maxZ: 3.7 });
  assert.deepEqual(footprintOf(landmarkById("cafe")!, LAYOUT, OBJECTS), OBJECTS.cafe_terrace);
  assert.equal(footprintOf(landmarkById("cafe")!, LAYOUT, {}), null, "not measured yet: no guess");
  assert.doesNotMatch(read("./landmarks.ts"), /-?\d+\.\d+/, "no coordinates in the landmark module");
});

test("markers follow guide order, carry the footprint and the seal, and skip unmeasured landmarks", () => {
  const all = landmarkMarkers(LAYOUT, OBJECTS);
  assert.deepEqual(all.map((m) => m.id), LANDMARKS.map((l) => l.id));
  const cafe = all.find((m) => m.id === "cafe")!;
  assert.deepEqual(cafe.position, [-2.6, 0, 7.75]);
  assert.equal(cafe.seal, "seal-cafe");
  assert.equal(cafe.kind, "landmark");
  assert.deepEqual(landmarkMarkers(LAYOUT, {}).map((m) => m.id), ["compass-rose", "fountain", "merchant-house"]);
});

test("the landmark list and its entries are frozen", () => {
  assert.ok(Object.isFrozen(LANDMARKS));
  for (const l of LANDMARKS) assert.ok(Object.isFrozen(l) && Object.isFrozen(l.source));
});

test("the landmark ids are the contract's, in its order: the server validates the journal against the same list (W4)", () => {
  const contract = JSON.parse(read("../../../shared/contracts/landmarks.json")) as { landmarks: { id: string }[] };
  assert.deepEqual(LANDMARKS.map((l) => l.id), contract.landmarks.map((l) => l.id));
});
