// Run from app/: node --test src/player/groundHeight.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { CASINO_EAST_LANDING, CASINO_EAST_PORTAL_DOOR, easeGroundY, groundYAt, plazaGroundY, salonGroundY } from "./groundHeight.ts";

test("flat plaza paving and spawn sit at y = 0", () => {
  assert.equal(plazaGroundY(19, 0.6), 0);
  assert.equal(plazaGroundY(0, 0), 0);
  assert.equal(plazaGroundY(12.5, -5.0), 0);
});

test("main casino front stairs rise smoothly from 0 to the 0.6 m landing and doorway reveal", () => {
  assert.equal(plazaGroundY(0, -5.8), 0);
  const mid = plazaGroundY(0, -6.49);
  assert.ok(mid > 0.25 && mid < 0.35, `mid-flight y = ${mid}`);
  assert.equal(plazaGroundY(0, -7.5), 0.6);
  assert.equal(plazaGroundY(0, -9.2), 0.6);
});

test("canted east casino red-carpet stair rises monotonically from 0 to 0.75 m at the landing", () => {
  // Walk straight up the centre of the red carpet (u = 2.5) from v = 3.0 down to v = 0.4.
  const samples = [3.0, 2.4, 1.8, 1.2, 0.6, 0.2].map((v) => {
    const bx = 7.8 + (2.5 + v) * Math.SQRT1_2;
    const by = 6.6 + (2.5 - v) * Math.SQRT1_2;
    return plazaGroundY(bx, -by);
  });
  assert.equal(samples[0], 0);
  for (let i = 1; i < samples.length; i++) {
    assert.ok(samples[i] >= samples[i - 1], `step ${i} did not rise: ${samples}`);
  }
  assert.equal(samples.at(-1), 0.75);
  assert.equal(plazaGroundY(CASINO_EAST_LANDING.x, CASINO_EAST_LANDING.z), 0.75);
  assert.equal(plazaGroundY(CASINO_EAST_PORTAL_DOOR.x, CASINO_EAST_PORTAL_DOOR.z), 0.75);
});

test("west casino perron return stair rises from 0 to 0.6 m", () => {
  assert.equal(plazaGroundY(-7.0, -6.0), 0);
  const mid = plazaGroundY(-5.5, -6.0);
  assert.ok(mid > 0.2 && mid < 0.4, `west perron mid y = ${mid}`);
  assert.equal(plazaGroundY(-3.5, -6.2), 0.6);
});

test("salon imperial staircase climbs 0 -> 2.1 m landing -> 4.2 m gallery", () => {
  assert.equal(salonGroundY(0, 4.0), 0);
  const midCentral = salonGroundY(0, -0.3);
  assert.ok(midCentral > 0.9 && midCentral < 1.2, `central mid y = ${midCentral}`);
  assert.equal(salonGroundY(0, -2.2), 2.1);
  const midSide = salonGroundY(2.6, -4.25);
  assert.ok(midSide > 3.0 && midSide < 3.3, `side mid y = ${midSide}`);
  assert.equal(salonGroundY(0, -7.0), 4.2);
});

test("groundYAt dispatches by place kind and easeGroundY converges cleanly", () => {
  assert.equal(groundYAt("house", 0, -7.5), 0);
  assert.equal(groundYAt("plaza", 0, -7.5), 0.6);
  assert.equal(groundYAt("venue", 0, -2.2), 2.1);
  assert.equal(easeGroundY(0, 0.75, 0.016, true), 0.75);
  const step = easeGroundY(0, 0.75, 0.05, false);
  assert.ok(step > 0.4 && step < 0.75);
});
