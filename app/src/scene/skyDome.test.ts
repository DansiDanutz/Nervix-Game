// Run from app/: node --test src/scene/skyDome.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { cameraReach, skyDomeRadius, SKY_RADIUS_OF_FOG_FAR } from "./skyDome.ts";
import { QUALITY_TIERS, TIER_SETTINGS } from "../render/qualityTier.ts";

const FOG_FAR = 460; // the exported arrival fog (slice manifest)
const PLAZA_BOUNDS = { minX: -42, maxX: 34, minZ: -13, maxZ: 13 };
const farOf = (drawDistance: number) => FOG_FAR * 1.5 * drawDistance; // SceneView: fog.far * 1.5 * tier

test("the camera's reach covers the farthest bounds corner plus a fully zoomed-out boom", () => {
  const reach = cameraReach(PLAZA_BOUNDS);
  assert.ok(reach >= Math.hypot(42, 13) + 3 * 3.5, `reach ${reach}`);
});

test("on every tier the whole dome stays inside the far plane from anywhere the camera can be", () => {
  const reach = cameraReach(PLAZA_BOUNDS);
  for (const tier of QUALITY_TIERS) {
    const far = farOf(TIER_SETTINGS[tier].drawDistance);
    const r = skyDomeRadius(FOG_FAR, far, reach);
    // The farthest dome point from a camera `reach` metres off centre is r + reach away.
    assert.ok(r + reach < far, `${tier}: dome ${r} + reach ${reach} >= far ${far}`);
    assert.ok(r > 0);
  }
});

test("a generous far plane keeps the dome at its fog-scaled radius", () => {
  assert.equal(skyDomeRadius(FOG_FAR, 10_000, 60), FOG_FAR * SKY_RADIUS_OF_FOG_FAR);
});

test("the Low tier no longer clips the dome on the west end of the street (x = -42)", () => {
  const far = farOf(TIER_SETTINGS.low.drawDistance);
  const r = skyDomeRadius(FOG_FAR, far, cameraReach(PLAZA_BOUNDS));
  const camera = { x: -42 - 1.3, z: 0 };
  assert.ok(Math.hypot(camera.x, camera.z) + r < far);
});
