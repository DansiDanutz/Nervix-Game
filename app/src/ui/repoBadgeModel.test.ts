import test from "node:test";
import assert from "node:assert/strict";
import { badgeLabels, formatStars, LINK_REL } from "./repoBadgeModel.ts";

test("formatStars is exact below a thousand and abbreviated above", () => {
  assert.equal(formatStars(0), "0");
  assert.equal(formatStars(999), "999");
  assert.equal(formatStars(1000), "1k");
  assert.equal(formatStars(1234), "1.2k");
  assert.equal(formatStars(15_600), "15.6k");
  assert.equal(formatStars(1_250_000), "1.3M");
});

test("the star label carries the count only when there is one", () => {
  assert.deepEqual(badgeLabels(null), { count: null, starAria: "Star Nervix World on GitHub (opens in a new tab)" });
  assert.deepEqual(badgeLabels(1), { count: "1", starAria: "Star Nervix World on GitHub, 1 star (opens in a new tab)" });
  assert.equal(badgeLabels(42).starAria, "Star Nervix World on GitHub, 42 stars (opens in a new tab)");
});

test("outbound links never hand the opener to GitHub", () => {
  assert.equal(LINK_REL, "noopener noreferrer");
});
