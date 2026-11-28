import test from "node:test";
import assert from "node:assert/strict";
import { bindPinchZoom, pinchSpan } from "./pinchZoom.ts";

const pointer = (type: string, pointerId: number, clientX: number, clientY = 0) =>
  Object.assign(new Event(type), { pointerId, clientX, clientY });

function setup() {
  const el = new EventTarget();
  const win = new EventTarget();
  const scales: number[] = [];
  const unbind = bindPinchZoom(el, win, (s) => scales.push(s));
  return { el, win, scales, unbind };
}

test("two pointers spreading report the span scale", () => {
  const { el, win, scales } = setup();
  el.dispatchEvent(pointer("pointerdown", 1, 100));
  el.dispatchEvent(pointer("pointerdown", 2, 200));
  win.dispatchEvent(pointer("pointermove", 2, 300));
  win.dispatchEvent(pointer("pointermove", 1, 200));
  assert.deepEqual(scales, [2, 0.5]);
});

test("a single finger never zooms", () => {
  const { el, win, scales } = setup();
  el.dispatchEvent(pointer("pointerdown", 1, 100));
  for (let i = 1; i <= 5; i++) win.dispatchEvent(pointer("pointermove", 1, 100 + i * 20));
  win.dispatchEvent(pointer("pointerup", 1, 200));
  assert.deepEqual(scales, []);
});

test("a pointer pressed elsewhere (the touch pad) is not part of the pinch", () => {
  const { el, win, scales } = setup();
  el.dispatchEvent(pointer("pointerdown", 1, 100));
  win.dispatchEvent(pointer("pointerdown", 99, 0));
  win.dispatchEvent(pointer("pointermove", 99, 500));
  win.dispatchEvent(pointer("pointermove", 1, 150));
  assert.deepEqual(scales, []);
});

test("lifting one of two fingers ends the pinch; a new second finger starts afresh", () => {
  const { el, win, scales } = setup();
  el.dispatchEvent(pointer("pointerdown", 1, 0));
  el.dispatchEvent(pointer("pointerdown", 2, 100));
  win.dispatchEvent(pointer("pointercancel", 2, 100));
  win.dispatchEvent(pointer("pointermove", 1, 50));
  assert.deepEqual(scales, []);
  el.dispatchEvent(pointer("pointerdown", 3, 250));
  win.dispatchEvent(pointer("pointermove", 3, 450));
  assert.deepEqual(scales, [2]);
});

test("each binding tracks its own pointers", () => {
  const a = setup();
  const b = setup();
  a.el.dispatchEvent(pointer("pointerdown", 1, 0));
  b.el.dispatchEvent(pointer("pointerdown", 2, 100));
  a.win.dispatchEvent(pointer("pointermove", 1, 50));
  b.win.dispatchEvent(pointer("pointermove", 2, 300));
  assert.deepEqual(a.scales, []);
  assert.deepEqual(b.scales, []);
  b.el.dispatchEvent(pointer("pointerdown", 3, 0));
  b.win.dispatchEvent(pointer("pointermove", 3, 150));
  assert.deepEqual(b.scales, [0.5]);
  assert.deepEqual(a.scales, []);
});

test("unbind stops reporting", () => {
  const { el, win, scales, unbind } = setup();
  el.dispatchEvent(pointer("pointerdown", 1, 0));
  el.dispatchEvent(pointer("pointerdown", 2, 100));
  unbind();
  win.dispatchEvent(pointer("pointermove", 2, 300));
  el.dispatchEvent(pointer("pointerdown", 3, 0));
  assert.deepEqual(scales, []);
});

test("pinchSpan needs exactly two pointers", () => {
  const p = (id: number, x: number, y: number) => [id, { pointerId: id, clientX: x, clientY: y }] as const;
  assert.equal(pinchSpan(new Map([p(1, 0, 0)])), 0);
  assert.equal(pinchSpan(new Map([p(1, 0, 0), p(2, 3, 4)])), 5);
  assert.equal(pinchSpan(new Map([p(1, 0, 0), p(2, 3, 4), p(3, 9, 9)])), 0);
});

test("a third finger is ignored, so the pinch keeps going", () => {
  const { el, win, scales } = setup();
  el.dispatchEvent(pointer("pointerdown", 1, 0));
  el.dispatchEvent(pointer("pointerdown", 2, 100));
  el.dispatchEvent(pointer("pointerdown", 3, 500));
  win.dispatchEvent(pointer("pointermove", 2, 200));
  assert.deepEqual(scales, [2]);
});

test("mouse and pen pointers never pinch; window blur ends the gesture", () => {
  const { el, win, scales } = setup();
  el.dispatchEvent(Object.assign(pointer("pointerdown", 1, 0), { pointerType: "mouse" }));
  el.dispatchEvent(Object.assign(pointer("pointerdown", 2, 100), { pointerType: "touch" }));
  el.dispatchEvent(Object.assign(pointer("pointerdown", 3, 0), { pointerType: "pen" }));
  win.dispatchEvent(pointer("pointermove", 2, 200));
  assert.deepEqual(scales, []);
  el.dispatchEvent(Object.assign(pointer("pointerdown", 4, 0), { pointerType: "touch" }));
  win.dispatchEvent(new Event("blur"));
  win.dispatchEvent(pointer("pointermove", 2, 400));
  assert.deepEqual(scales, []);
});
