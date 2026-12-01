// Run from app/: node --test src/scene/arrivalReady.test.ts
// First visit on the public demo: the 12.5 MB arrival GLB took 19 s, the player walked an empty
// fog world into invisible collision boxes, then froze 5 s when the square first drew.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createReadyFlag, holdsMovement } from "./arrivalReady.ts";

const read = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

test("the ready flag starts unset, notifies on change and resets", () => {
  const flag = createReadyFlag();
  let calls = 0;
  const off = flag.subscribe(() => { calls += 1; });
  assert.equal(flag.get(), false);
  flag.set(true);
  flag.set(true);
  assert.equal(flag.get(), true);
  assert.equal(calls, 1, "an unchanged value does not notify");
  off();
  flag.set(false);
  assert.equal(calls, 1);
});

test("walking is held only while a place waits for its world and it is not drawn yet", () => {
  assert.equal(holdsMovement(true, false), true);
  assert.equal(holdsMovement(true, true), false);
  assert.equal(holdsMovement(false, false), false, "houses, the salon and a failed arrival never wait");
});

test("the arrival marks itself drawn after a rendered frame and the plaza player waits for it", () => {
  const square = read("scene/ArrivalSquare.tsx");
  assert.match(square, /arrivalDrawn\.set\(true\)/);
  assert.match(square, /arrivalDrawn\.set\(false\)/);
  assert.match(read("scene/SceneView.tsx"), /waitForWorld=\{!!arrival\}/);
  assert.match(read("player/PlayerController.tsx"), /holdsMovement\(waitForWorld, arrivalDrawn\.get\(\)\)/);
});

test("the arrival GLB starts downloading as soon as the layout is known, before entering", () => {
  const app = read("App.tsx");
  assert.match(app, /startArrivalLoad\(arrivalGlbUrl\(district\.base, l\.plaza\)\)/);
});
