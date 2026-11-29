import test from "node:test";
import assert from "node:assert/strict";
import { createModalityStore, initialModality, modalityAfter } from "./pointerModality.ts";

test("before any pointer is seen: a coarse primary pointer, or touch with no fine pointer at all, means touch", () => {
  assert.equal(initialModality({ coarse: true, anyFine: false, maxTouchPoints: 5 }), "coarse");
  assert.equal(initialModality({ coarse: false, anyFine: false, maxTouchPoints: 5 }), "coarse");
  // Hybrid laptop: touch screen plus a trackpad starts as a desktop until a finger is used.
  assert.equal(initialModality({ coarse: false, anyFine: true, maxTouchPoints: 10 }), "fine");
  // Desktop, and a headless browser with no pointer device at all: no pad.
  assert.equal(initialModality({ coarse: false, anyFine: true, maxTouchPoints: 0 }), "fine");
  assert.equal(initialModality({ coarse: false, anyFine: false, maxTouchPoints: 0 }), "fine");
});

test("the pointer actually used wins: a finger shows the pad, a mouse hides it, a pen changes nothing", () => {
  assert.equal(modalityAfter("fine", "touch"), "coarse");
  assert.equal(modalityAfter("coarse", "mouse"), "fine");
  assert.equal(modalityAfter("fine", "pen"), "fine");
  assert.equal(modalityAfter("coarse", "pen"), "coarse");
  assert.equal(modalityAfter("coarse", ""), "coarse");
});

test("the store notifies only on a change", () => {
  const store = createModalityStore("fine");
  let calls = 0;
  const leave = store.subscribe(() => { calls += 1; });
  store.seen("mouse");
  store.seen("touch");
  store.seen("touch");
  leave();
  store.seen("mouse");
  assert.equal(calls, 1);
  assert.equal(store.get(), "fine");
});
