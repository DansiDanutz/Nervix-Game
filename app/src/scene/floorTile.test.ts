import { test } from "node:test";
import assert from "node:assert/strict";
import { FLOOR_TILE, hexToRgb, meanRgb, saturation, speckleSequence } from "./floorTile.ts";

const luma = ([r, g, b]: readonly number[]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

test("tile faces average a worn terracotta near #9a6a52", () => {
  const mean = meanRgb(FLOOR_TILE.tones);
  const target = hexToRgb(FLOOR_TILE.average);
  mean.forEach((c, i) => assert.ok(Math.abs(c - target[i]) <= 4, `channel ${i}: ${c} vs ${target[i]}`));
});

test("tiles are less saturated than the old flat orange", () => {
  const old = saturation(hexToRgb("#a5583a"));
  for (const tone of FLOOR_TILE.tones) assert.ok(saturation(hexToRgb(tone)) < old - 0.1, tone);
});

test("per-tile variation is present but subtle", () => {
  const lumas = FLOOR_TILE.tones.map((t) => luma(hexToRgb(t)));
  const spread = Math.max(...lumas) - Math.min(...lumas);
  assert.ok(spread >= 3 && spread <= 14, `spread ${spread}`);
});

test("grout is clearly darker than every tile", () => {
  const grout = luma(hexToRgb(FLOOR_TILE.grout));
  for (const tone of FLOOR_TILE.tones) assert.ok(luma(hexToRgb(tone)) - grout > 30, tone);
});

test("speckle sequence is deterministic and in 0..1", () => {
  const a = speckleSequence(7, 50);
  assert.deepEqual(a, speckleSequence(7, 50));
  assert.ok(a.every((v) => v >= 0 && v < 1));
});
