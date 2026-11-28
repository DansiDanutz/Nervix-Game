// Run: node --test app/src/player/avatarShape.test.ts (Node type stripping, no deps)
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AVATAR_BUILD_HEIGHT, AVATAR_HEIGHT, AVATAR_SCALE, FIGURE_HEIGHT_M } from "./avatarShape.ts";

const k1 = JSON.parse(readFileSync(new URL("../../public/kits/k1/manifest.json", import.meta.url), "utf8"));

test("every figure shares the K1 kit height: skinned player, NPCs, pedestrians and the crowd", () => {
  assert.equal(FIGURE_HEIGHT_M, k1.height_m);
});

test("the pawn fallback stands as tall as the skinned figure it replaces", () => {
  assert.ok(Math.abs(AVATAR_HEIGHT - FIGURE_HEIGHT_M) < 1e-9, `pawn ${AVATAR_HEIGHT} m`);
  assert.ok(Math.abs(AVATAR_BUILD_HEIGHT * AVATAR_SCALE - FIGURE_HEIGHT_M) < 1e-9);
});
