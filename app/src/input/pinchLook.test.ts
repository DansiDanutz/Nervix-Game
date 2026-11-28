import test from "node:test";
import assert from "node:assert/strict";
import { bindDragLook } from "./pointer.ts";

/**
 * CT6: a two-finger pinch on the canvas zooms (pinchZoom.ts) and never turns
 * the camera. Drag-look is suspended from the second finger until every
 * canvas finger has lifted.
 */
const FINGER_A = 11;
const FINGER_B = 12;
const PAD_FINGER = 3;

const pointer = (type: string, pointerId: number, x: number, y: number, extra: Record<string, unknown> = {}) =>
  Object.assign(new Event(type), { pointerId, clientX: x, clientY: y, buttons: type === "pointerup" ? 0 : 1, ...extra });

function setup() {
  const el = new EventTarget();
  const win = new EventTarget();
  const drags: Array<[number, number]> = [];
  bindDragLook(el, win, (dx, dy) => drags.push([dx, dy]));
  return { el, win, drags };
}

test("spreading two canvas fingers never feeds the look drag", () => {
  const { el, win, drags } = setup();
  el.dispatchEvent(pointer("pointerdown", FINGER_A, 300, 300, { isPrimary: true }));
  el.dispatchEvent(pointer("pointerdown", FINGER_B, 340, 300, { isPrimary: false }));
  for (let i = 1; i <= 5; i++) {
    win.dispatchEvent(pointer("pointermove", FINGER_A, 300 - i * 10, 300 - i * 5));
    win.dispatchEvent(pointer("pointermove", FINGER_B, 340 + i * 10, 300 + i * 5));
  }
  assert.deepEqual(drags, []);
});

test("the finger left after a pinch does not resume looking until all fingers lift", () => {
  const { el, win, drags } = setup();
  el.dispatchEvent(pointer("pointerdown", FINGER_A, 300, 300, { isPrimary: true }));
  el.dispatchEvent(pointer("pointerdown", FINGER_B, 340, 300, { isPrimary: false }));
  win.dispatchEvent(pointer("pointerup", FINGER_B, 360, 300));
  win.dispatchEvent(pointer("pointermove", FINGER_A, 260, 300));
  win.dispatchEvent(pointer("pointermove", FINGER_A, 240, 300));
  assert.deepEqual(drags, []);
  win.dispatchEvent(pointer("pointerup", FINGER_A, 240, 300));
  el.dispatchEvent(pointer("pointerdown", FINGER_A, 300, 300, { isPrimary: true }));
  win.dispatchEvent(pointer("pointermove", FINGER_A, 320, 300));
  assert.deepEqual(drags, [[20, 0]]);
});

test("a pad finger is not a pinch: the canvas finger still looks", () => {
  const { el, win, drags } = setup();
  // The pad finger presses another element, so the canvas never sees its pointerdown.
  el.dispatchEvent(pointer("pointerdown", FINGER_A, 300, 300, { isPrimary: false }));
  win.dispatchEvent(pointer("pointermove", PAD_FINGER, 40, 700));
  win.dispatchEvent(pointer("pointermove", FINGER_A, 320, 300));
  assert.deepEqual(drags, [[20, 0]]);
});

test("a primary press clears a pointer whose pointerup was lost", () => {
  const { el, win, drags } = setup();
  el.dispatchEvent(pointer("pointerdown", FINGER_A, 300, 300, { isPrimary: true }));
  // FINGER_A's pointerup never arrives; the next touch starts fresh as primary.
  el.dispatchEvent(pointer("pointerdown", FINGER_B, 100, 100, { isPrimary: true }));
  win.dispatchEvent(pointer("pointermove", FINGER_B, 120, 100));
  assert.deepEqual(drags, [[20, 0]]);
});
