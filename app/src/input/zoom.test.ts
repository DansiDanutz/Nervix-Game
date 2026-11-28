import test from "node:test";
import assert from "node:assert/strict";
import {
  adjustZoom, clampZoom, DEFAULT_ZOOM, lerpZoom, resetZoom, setZoom, wheelZoomStep, zoom, ZOOM_DEFAULT, ZOOM_LIMITS, zoomByPinch,
} from "./zoom.ts";

test("the default level is 1 and frozen", () => {
  resetZoom();
  assert.equal(ZOOM_DEFAULT, 1);
  assert.equal(zoom.get(), DEFAULT_ZOOM);
  assert.equal(zoom.get().level, 1);
  assert.ok(Object.isFrozen(zoom.get()));
});

test("clampZoom keeps the level inside the limits and treats non-finite input as default", () => {
  assert.equal(clampZoom(0), ZOOM_LIMITS.min);
  assert.equal(clampZoom(99), ZOOM_LIMITS.max);
  assert.equal(clampZoom(2), 2);
  assert.equal(clampZoom(Number.NaN), 1);
  assert.equal(clampZoom(Number.POSITIVE_INFINITY), 1);
});

test("adjustZoom adds a step, clamps, and replaces the state instead of mutating it", () => {
  resetZoom();
  const before = zoom.get();
  adjustZoom(0.5);
  assert.equal(zoom.get().level, 1.5);
  assert.notEqual(zoom.get(), before);
  assert.equal(before.level, 1);
  adjustZoom(100);
  assert.equal(zoom.get().level, ZOOM_LIMITS.max);
  adjustZoom(-100);
  assert.equal(zoom.get().level, ZOOM_LIMITS.min);
  adjustZoom(Number.NaN);
  assert.equal(zoom.get().level, ZOOM_LIMITS.min);
  resetZoom();
});

test("listeners hear real changes only and can unsubscribe", () => {
  resetZoom();
  let calls = 0;
  const off = zoom.subscribe(() => calls++);
  setZoom(2);
  setZoom(2);
  adjustZoom(100);
  adjustZoom(1); // already at max: no change
  assert.equal(calls, 2);
  off();
  resetZoom();
  assert.equal(calls, 2);
});

test("resetZoom returns to the shared default state", () => {
  setZoom(3);
  resetZoom();
  assert.equal(zoom.get(), DEFAULT_ZOOM);
  setZoom(1);
  assert.equal(zoom.get(), DEFAULT_ZOOM);
});

test("a pinch spread brings the camera closer, a pinch squeeze moves it out", () => {
  resetZoom();
  zoomByPinch(2);
  assert.equal(zoom.get().level, 0.5);
  zoomByPinch(0.25);
  assert.equal(zoom.get().level, 2);
  zoomByPinch(0);
  zoomByPinch(Number.NaN);
  assert.equal(zoom.get().level, 2);
  resetZoom();
});

test("wheel down zooms out, wheel up zooms in, line and page modes scale to pixels", () => {
  assert.ok(Math.abs(wheelZoomStep(100) - 0.2) < 1e-9);
  assert.ok(wheelZoomStep(-100) < 0);
  assert.equal(wheelZoomStep(3, 1), wheelZoomStep(48, 0));
  assert.equal(wheelZoomStep(1, 2), wheelZoomStep(800, 0));
  assert.equal(wheelZoomStep(Number.NaN), 0);
});

test("lerpZoom eases toward the target, snaps when close, and reduced motion jumps", () => {
  const half = lerpZoom(1, 3, Math.log(2) / 8);
  assert.ok(Math.abs(half - 2) < 1e-9);
  assert.equal(lerpZoom(1, 3, 0), 1);
  assert.equal(lerpZoom(1.0005, 1, 0.016), 1);
  assert.equal(lerpZoom(1, 3, 0.016, 8, true), 3);
  assert.equal(lerpZoom(Number.NaN, 2, 0.016), 2);
  assert.equal(lerpZoom(1, 3, -1), 1);
  let z = 3;
  for (let i = 0; i < 120; i++) z = lerpZoom(z, 1, 1 / 60);
  assert.equal(z, 1);
});
