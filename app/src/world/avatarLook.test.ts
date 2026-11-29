// Run: node --test app/src/world/avatarLook.test.ts (Node type stripping, no deps)
import test from "node:test";
import assert from "node:assert/strict";
import { avatarDebugView, avatarLook, dominantClip } from "./avatarLook.ts";

test("the skinned figure counts only once it is mounted with a loaded kit", () => {
  assert.equal(avatarLook({ kit: "loading", boundaryFailed: false, mounted: false }), "pending");
  assert.equal(avatarLook({ kit: "ready", boundaryFailed: false, mounted: false }), "pending");
  assert.equal(avatarLook({ kit: "ready", boundaryFailed: false, mounted: true }), "skinned");
});

test("a failed kit manifest or a caught render error shows the fallback", () => {
  assert.equal(avatarLook({ kit: "failed", boundaryFailed: false, mounted: false }), "fallback");
  assert.equal(avatarLook({ kit: "ready", boundaryFailed: true, mounted: false }), "fallback");
  // The boundary wins: a figure that threw after mounting is drawn as the fallback.
  assert.equal(avatarLook({ kit: "ready", boundaryFailed: true, mounted: true }), "fallback");
});

test("the dominant clip is the heaviest running action", () => {
  assert.equal(dominantClip([{ name: "idle", weight: 1 }, { name: "walk", weight: 0 }, { name: "run", weight: 0 }]), "idle");
  assert.equal(dominantClip([{ name: "idle", weight: 0.2 }, { name: "walk", weight: 0.8 }, { name: "run", weight: 0 }]), "walk");
  assert.equal(dominantClip([{ name: "idle", weight: 0 }, { name: "walk", weight: 0.4 }, { name: "run", weight: 0.6 }]), "run");
});

test("ties go to the first clip, and no running clip is null", () => {
  assert.equal(dominantClip([{ name: "idle", weight: 0.5 }, { name: "walk", weight: 0.5 }]), "idle");
  assert.equal(dominantClip([]), null);
  assert.equal(dominantClip([{ name: "idle", weight: 0 }]), null);
  assert.equal(dominantClip([{ name: "walk", weight: Number.NaN }]), null);
});

test("the debug view is frozen and carries no more than look, preset, clip and the body drawn", () => {
  const view = avatarDebugView("skinned", "teal", "walk");
  assert.deepEqual(view, { look: "skinned", preset: "teal", clip: "walk", body: "k1" });
  assert.ok(Object.isFrozen(view));
  assert.deepEqual(avatarDebugView("skinned", "burgundy", "run", "a13_merchant"), { look: "skinned", preset: "burgundy", clip: "run", body: "a13_merchant" });
});
