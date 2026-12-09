import assert from "node:assert/strict";
import test from "node:test";
import { isWindSwayNode, windPhaseFromName, windSwayAngle } from "./plazaWind.ts";

test("isWindSwayNode matches banners, swags, and hanging vines while excluding masonry", () => {
  assert.equal(isWindSwayNode("street_right_07_banner"), true);
  assert.equal(isWindSwayNode("terrace_left_cascade"), true);
  assert.equal(isWindSwayNode("swag"), true);
  assert.equal(isWindSwayNode("fountain_stone"), false);
  assert.equal(isWindSwayNode("street_right_07_roof"), false);
  assert.equal(isWindSwayNode(""), false);
});

test("windPhaseFromName is deterministic and varies across banner names", () => {
  const a = windPhaseFromName("banner_1");
  const b = windPhaseFromName("banner_2");
  assert.equal(a, windPhaseFromName("banner_1"));
  assert.notEqual(a, b);
  assert.ok(a >= 0 && a < 6.3);
});

test("windSwayAngle stays bounded within subtle cloth amplitude", () => {
  const amp = 0.018;
  for (let t = 0; t < 20; t += 0.37) {
    const angle = windSwayAngle(t, 1.2, amp);
    assert.ok(Math.abs(angle) <= amp * 1.36, `angle ${angle} exceeded subtle bound`);
  }
});
