// Run from app/: node --test src/scene/marker.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { distanceToMarker, nearestMarker, type Marker } from "./marker.ts";

const pointMarker: Marker = { id: "p", kind: "landmark", slot: null, position: [3, 0, 4] };
const arcade: Marker = { id: "arcade", kind: "landmark", slot: null, position: [-25, 0, 8.5], footprint: { minX: -41, maxX: -9, minZ: 8, maxZ: 9 } };

test("a marker without a footprint is measured to its point", () => {
  assert.equal(distanceToMarker(pointMarker, 0, 0), 5);
  assert.equal(distanceToMarker(pointMarker, 3, 4), 0);
});

test("a footprint is near along its whole length, not only at its centre", () => {
  assert.equal(distanceToMarker(arcade, -40, 6), 2, "the far end of the arcade, 2 m in front of it");
  assert.equal(distanceToMarker(arcade, -10, 6), 2);
  assert.ok(Math.hypot(-25 - -40, 8.5 - 6) > 15, "its centre is far from that same spot");
});

test("inside the footprint the distance is zero, and past a corner it is the diagonal", () => {
  assert.equal(distanceToMarker(arcade, -20, 8.5), 0);
  assert.equal(distanceToMarker(arcade, -6, 13), 5, "3 m east and 4 m south of the south-east corner");
});

const fountain: Marker = { id: "fountain", kind: "landmark", slot: null, position: [0, 0, 0], footprint: { minX: -4, maxX: 4, minZ: -4, maxZ: 4 } };
const cafe: Marker = { id: "cafe", kind: "landmark", slot: null, position: [-2.6, 0, 7.7], footprint: { minX: -8, maxX: 2.8, minZ: 5.7, maxZ: 9.8 } };
const REACH = 2.6;

test("the nearest marker in reach is the one the player stands at; nothing in reach is null", () => {
  assert.equal(nearestMarker([fountain, cafe], 0, 4.5, REACH)?.id, "fountain", "half a metre from the rim, over a metre from the terrace");
  assert.equal(nearestMarker([fountain, cafe], 0, 5.4, REACH)?.id, "cafe");
  assert.equal(nearestMarker([fountain, cafe], 30, 30, REACH), null);
  assert.equal(nearestMarker([], 0, 0, REACH), null);
});

test("a marker where something waits wins over a nearer neighbour, but only within reach", () => {
  const waiting = { ...cafe, wanted: true };
  assert.equal(nearestMarker([fountain, waiting], 0, 4.5, REACH)?.id, "cafe", "the seal's landmark keeps the prompt beside the fountain");
  assert.equal(nearestMarker([fountain, waiting], 0, 1, REACH)?.id, "fountain", "out of the café's reach the fountain is still the fountain");
  assert.equal(nearestMarker([{ ...fountain, wanted: true }, waiting], 0, 5.4, REACH)?.id, "cafe", "between two that wait, the nearer");
});

test("the marker list is not changed", () => {
  const list = Object.freeze([Object.freeze({ ...fountain }), Object.freeze({ ...cafe })]);
  assert.equal(nearestMarker(list, 0, 4.5, REACH)?.id, "fountain");
});
