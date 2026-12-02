// Run from app/: node --test src/world/bearing.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { HERE_M, whereFrom, wind } from "./bearing.ts";

test("north is -z and east is +x, as the district is laid out", () => {
  assert.equal(wind(0, -10), "north", "the casino from the fountain");
  assert.equal(wind(0, 10), "south", "the café from the fountain");
  assert.equal(wind(19, 0), "east", "the arrival street from the fountain");
  assert.equal(wind(-40, 0), "west", "the arch from the fountain");
});

test("the four diagonals", () => {
  assert.equal(wind(5, -5), "north-east");
  assert.equal(wind(5, 5), "south-east");
  assert.equal(wind(-5, 5), "south-west");
  assert.equal(wind(-5, -5), "north-west");
});

test("a direction snaps to the nearest of eight winds", () => {
  assert.equal(wind(1, -10), "north");
  assert.equal(wind(-1, -10), "north", "just west of north wraps correctly");
  assert.equal(wind(10, -3), "east");
});

test("nearby is here; further off is a rounded distance and a wind", () => {
  assert.equal(whereFrom(HERE_M - 0.1, 1, 1), "here");
  assert.equal(whereFrom(4.4, 0, -4.4), "4 m north");
  assert.equal(whereFrom(23, -16, 16), "25 m south-west");
  assert.equal(whereFrom(41.6, -41.6, 0), "40 m west");
});
