import assert from "node:assert/strict";
import test from "node:test";
import {
  bindZoom, clampZoom, DEFAULT_ZOOM, lerpZoom, pinchedZoom, WHEEL_ZOOM_PER_PX, wheelZoomFactor, ZOOM_LIMITS,
} from "./zoom.ts";
import { isZoomResetKey } from "./keys.ts";
import { bindPinchZoom } from "./pinchZoom.ts";

const INPUTS = { isResetKey: isZoomResetKey, bindPinch: bindPinchZoom };

const send = (el: EventTarget, type: string, props = {}) => el.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), props));
const touch = (el: EventTarget, type: string, pointerId: number, clientX: number) => send(el, type, { pointerType: "touch", pointerId, clientX, clientY: 0 });
/** A keydown on `win`; `target` (a getter on Event) is redefined for the typing filter. */
const key = (win: EventTarget, k: string, { target = null, ...props }: Record<string, unknown> = {}) =>
  win.dispatchEvent(Object.defineProperty(Object.assign(new Event("keydown"), { key: k, ...props }), "target", { value: target }));

test("the default level is 1", () => {
  assert.equal(DEFAULT_ZOOM, 1);
});

test("clampZoom keeps the level inside the limits and treats non-finite input as default", () => {
  assert.equal(clampZoom(0), ZOOM_LIMITS.min);
  assert.equal(clampZoom(99), ZOOM_LIMITS.max);
  assert.equal(clampZoom(2), 2);
  assert.equal(clampZoom(Number.NaN), 1);
  assert.equal(clampZoom(Number.POSITIVE_INFINITY), 1);
});

test("wheel down zooms out, wheel up zooms in by the same factor; line and page modes scale to pixels", () => {
  assert.ok(Math.abs(wheelZoomFactor(100) - Math.exp(100 * WHEEL_ZOOM_PER_PX)) < 1e-12);
  assert.ok(Math.abs(wheelZoomFactor(100) * wheelZoomFactor(-100) - 1) < 1e-12);
  assert.equal(wheelZoomFactor(3, 1), wheelZoomFactor(48, 0));
  assert.equal(wheelZoomFactor(1, 2), wheelZoomFactor(800, 0));
  assert.equal(wheelZoomFactor(Number.NaN), 1);
});

test("a huge wheel delta stays finite and never exceeds one full sweep of the zoom range", () => {
  const sweep = ZOOM_LIMITS.max / ZOOM_LIMITS.min;
  for (const [deltaY, deltaMode] of [[1e6, 0], [1e308, 0], [1e5, 1], [500, 2]]) {
    const out = wheelZoomFactor(deltaY, deltaMode), inn = wheelZoomFactor(-deltaY, deltaMode);
    assert.ok(Number.isFinite(out) && out > 0, `zoom-out factor for ${deltaY}/${deltaMode} is ${out}`);
    assert.ok(Math.abs(out - sweep) < 1e-9, `zoom-out factor ${out} is one full sweep`);
    assert.ok(inn > 0 && Math.abs(inn - 1 / sweep) < 1e-12, `zoom-in factor ${inn} is one full sweep`);
  }
});

test("a huge wheel delta clamps the bound level to the limits instead of resetting it", () => {
  const canvas = new EventTarget(), win = new EventTarget(), levels: number[] = [];
  const off = bindZoom(canvas, win, z => levels.push(z), INPUTS);
  send(canvas, "wheel", { deltaY: 1e6, deltaMode: 0 });
  assert.deepEqual(levels, [ZOOM_LIMITS.max]);
  send(canvas, "wheel", { deltaY: 500, deltaMode: 2 });
  assert.deepEqual(levels, [ZOOM_LIMITS.max], "already at the max: no change, no reset to the default");
  send(canvas, "wheel", { deltaY: -1e6, deltaMode: 0 });
  assert.deepEqual(levels, [ZOOM_LIMITS.max, ZOOM_LIMITS.min]);
  off();
});

test("a pinch spread brings the camera closer, a squeeze moves it out, bad scales are ignored", () => {
  assert.equal(pinchedZoom(1, 2), 0.5);
  assert.equal(pinchedZoom(0.5, 0.25), 2);
  assert.equal(pinchedZoom(2, 0), 2);
  assert.equal(pinchedZoom(2, Number.NaN), 2);
  assert.equal(pinchedZoom(1, 100), ZOOM_LIMITS.min);
});

test("wheel clamps, consumes scrolling and resets only on the bound canvas", () => {
  const canvas = new EventTarget(), win = new EventTarget(), levels: number[] = [];
  const off = bindZoom(canvas, win, z => levels.push(z), INPUTS);
  send(win, "wheel", { deltaY: 20 });
  assert.equal(send(canvas, "wheel", { deltaY: 99999 }), false);
  send(canvas, "wheel", { deltaY: -99999 });
  send(canvas, "dblclick");
  off();
  assert.equal(send(canvas, "wheel", { deltaY: 20 }), true);
  assert.deepEqual(levels, [3.5, 0.35, 1]);
});

test("Z resets the zoom; R (turn right), modifiers, repeats and typing never do", () => {
  const canvas = new EventTarget(), win = new EventTarget(), levels: number[] = [];
  const off = bindZoom(canvas, win, z => levels.push(z), INPUTS);
  send(canvas, "wheel", { deltaY: 300 });
  key(win, "r");
  key(win, "z", { metaKey: true });
  key(win, "z", { repeat: true });
  key(win, "z", { target: { tagName: "INPUT" } });
  assert.equal(levels.length, 1);
  key(win, "Z");
  assert.deepEqual(levels, [levels[0], 1]);
  off();
  send(canvas, "wheel", { deltaY: 300 });
  key(win, "z");
  assert.equal(levels.length, 2);
});

test("every binding (a new place's canvas) starts at the default zoom", () => {
  const win = new EventTarget(), first: number[] = [], second: number[] = [];
  const a = new EventTarget();
  const offA = bindZoom(a, win, z => first.push(z), INPUTS);
  send(a, "wheel", { deltaY: 400 });
  offA();
  const b = new EventTarget();
  const offB = bindZoom(b, win, z => second.push(z), INPUTS);
  send(b, "dblclick"); // already at the default: nothing to report
  send(b, "wheel", { deltaY: 100 });
  offB();
  assert.ok(Math.abs(second[0] - Math.exp(0.2)) < 1e-12);
  assert.ok(first[0] > second[0]);
});

test("pinch needs two local touches; cancel, blur and canvas replacement end the gesture", () => {
  const a = new EventTarget(), b = new EventTarget(), win = new EventTarget();
  const first: number[] = [], second: number[] = [];
  const offA = bindZoom(a, win, z => first.push(z), INPUTS);
  const offB = bindZoom(b, win, z => second.push(z), INPUTS);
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
