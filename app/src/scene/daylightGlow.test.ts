// Run from app/: node --test src/scene/daylightGlow.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { DAYLIGHT_GLOW_CAP, glowStrength } from "./daylightGlow.ts";

test("by day lamps and lit windows are capped, so their bloom does not haze over the buildings", () => {
  assert.equal(glowStrength("ar_lantern_glow", 7.5, "golden"), DAYLIGHT_GLOW_CAP.ar_lantern_glow);
  assert.equal(glowStrength("ar_window_glow", 2.98, "golden"), DAYLIGHT_GLOW_CAP.ar_window_glow);
});

test("a weaker export is never brightened, and other materials are untouched", () => {
  assert.equal(glowStrength("ar_lantern_glow", 2, "golden"), 2);
  assert.equal(glowStrength("ar_flower_magenta", 1, "golden"), 1);
});

test("Festival Night keeps the export's own glow", () => {
  assert.equal(glowStrength("ar_lantern_glow", 7.5, "night"), 7.5);
});
