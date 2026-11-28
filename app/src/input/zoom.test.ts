import assert from "node:assert/strict";
import test from "node:test";
import { bindZoom, lerpZoom } from "./zoom.ts";

const send = (el: EventTarget, type: string, props = {}) => el.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), props));
const touch = (el: EventTarget, type: string, pointerId: number, clientX: number) => send(el, type, { pointerType: "touch", pointerId, clientX, clientY: 0 });

test("wheel clamps, consumes scrolling and resets only on the bound canvas", () => {
  const canvas = new EventTarget(), win = new EventTarget(), levels: number[] = [];
  const off = bindZoom(canvas, win, z => levels.push(z));
  send(win, "wheel", { deltaY: 20 });
  assert.equal(send(canvas, "wheel", { deltaY: 99999 }), false);
  send(canvas, "wheel", { deltaY: -99999 });
  send(canvas, "dblclick");
  off();
  assert.equal(send(canvas, "wheel", { deltaY: 20 }), true);
  assert.deepEqual(levels, [3.5, 0.35, 1]);
});

test("pinch needs two local touches; cancel, blur and canvas replacement end the gesture", () => {
  const a = new EventTarget(), b = new EventTarget(), win = new EventTarget();
  const first: number[] = [], second: number[] = [];
  const offA = bindZoom(a, win, z => first.push(z));
  const offB = bindZoom(b, win, z => second.push(z));
  touch(a, "pointerdown", 1, 0); touch(b, "pointerdown", 2, 10);
  touch(win, "pointermove", 2, 20);
  touch(a, "pointerdown", 3, 10); touch(win, "pointermove", 3, 20);
  touch(win, "pointercancel", 3, 20); touch(win, "pointermove", 3, 30);
  offA();
  touch(b, "pointerdown", 4, 30); touch(win, "pointermove", 4, 25);
  send(win, "blur"); touch(win, "pointermove", 4, 40);
  offB();
  assert.deepEqual(first, [0.5]); assert.deepEqual(second, [2]);
});

test("zoom easing approaches without overshoot regardless of frame subdivision", () => {
  const halfway = lerpZoom(1, 3, 0.025);
  assert.ok(halfway > 1 && halfway < 3);
  assert.ok(Math.abs(lerpZoom(halfway, 3, 0.025) - lerpZoom(1, 3, 0.05)) < 1e-12);
});
