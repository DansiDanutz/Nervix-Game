// Run from app/: node --test src/input/mouseSteer.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import {
  bindMouseSteer, DEAD_ZONE, MAX_STEER_RATE, STEER_TAU, smoothTurn, steerAllowed, steerOffset, steerRate,
} from "./mouseSteer.ts";
import { KEY_TURN_RATE } from "./movement.ts";

const close = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test("the offset is the cursor's distance from the canvas centre in half-widths, clamped", () => {
  const rect = { left: 100, width: 800 };
  close(steerOffset(500, rect), 0);
  close(steerOffset(900, rect), 1);
  close(steerOffset(100, rect), -1);
  close(steerOffset(580, rect), 0.2);
  close(steerOffset(5000, rect), 1);
  close(steerOffset(-5000, rect), -1);
  assert.equal(steerOffset(500, { left: 0, width: 0 }), 0, "a collapsed canvas never steers");
});

test("inside the dead zone the rate is zero: a centred cursor walks straight", () => {
  for (const x of [0, 0.05, -0.05, DEAD_ZONE, -DEAD_ZONE]) assert.equal(steerRate(x, 1), 0, `x ${x}`);
});

test("right of centre turns right (yaw decreases), left turns left, like a rightward drag", () => {
  assert.ok(steerRate(0.3, 1) < 0);
  assert.ok(steerRate(-0.3, 1) > 0);
  close(steerRate(0.3, 1), -steerRate(-0.3, 1));
});

test("further from centre turns faster, gently near the dead zone, up to the max at the edge", () => {
  const rates = [0.15, 0.2, 0.4, 0.7, 1].map((x) => -steerRate(x, 1));
  for (let i = 1; i < rates.length; i++) assert.ok(rates[i] > rates[i - 1], `${rates}`);
  close(-steerRate(1, 1), MAX_STEER_RATE);
  assert.ok(-steerRate(0.2, 1) < 0.15, `a little right is a gentle turn: ${-steerRate(0.2, 1)} rad/s`);
  assert.ok(MAX_STEER_RATE < KEY_TURN_RATE, "never faster than the Q/R keys at sensitivity 1");
});

test("the look sensitivity setting scales the turn rate", () => {
  close(steerRate(0.5, 2), 2 * steerRate(0.5, 1));
  assert.equal(steerRate(0.5, 0), 0);
});

test("the turn rate eases toward its target with time constant STEER_TAU, frame-rate independently", () => {
  close(smoothTurn(0, 1, STEER_TAU), 1 - Math.exp(-1));
  let a = 0;
  for (let i = 0; i < 6; i++) a = smoothTurn(a, 1, 1 / 60);
  close(a, smoothTurn(0, 1, 0.1), 1e-9);
  assert.equal(smoothTurn(0.5, 0, 0), 0.5, "no time, no change");
  assert.equal(smoothTurn(1e-6, 0, 1 / 60), 0, "a vanishing tail snaps to zero");
});

test("steering applies only when walking forward, enabled, with an aim and nothing else owning the mouse", () => {
  const ok = { enabled: true, forward: 1, aim: 0.4, pointerLocked: false, panelsOpen: false };
  assert.equal(steerAllowed(ok), true);
  assert.equal(steerAllowed({ ...ok, enabled: false }), false, "setting off");
  assert.equal(steerAllowed({ ...ok, forward: 0 }), false, "standing or strafing");
  assert.equal(steerAllowed({ ...ok, forward: -1 }), false, "walking back");
  assert.equal(steerAllowed({ ...ok, aim: null }), false, "cursor not on the world");
  assert.equal(steerAllowed({ ...ok, pointerLocked: true }), false, "pointer lock already looks");
  assert.equal(steerAllowed({ ...ok, panelsOpen: true }), false, "a panel or the menu is open");
});

/* ---- event binding ---- */

class Target {
  private listeners = new Map<string, Set<(e: unknown) => void>>();
  addEventListener(type: string, fn: (e: unknown) => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
  }
  removeEventListener(type: string, fn: (e: unknown) => void) {
    this.listeners.get(type)?.delete(fn);
  }
  emit(type: string, e: Record<string, unknown> = {}) {
    for (const fn of this.listeners.get(type) ?? []) fn({ type, ...e });
  }
  count() {
    return [...this.listeners.values()].reduce((n, s) => n + s.size, 0);
  }
}

function rig() {
  const canvas = Object.assign(new Target(), { getBoundingClientRect: () => ({ left: 0, width: 1000 }) });
  const win = new Target();
  const doc = Object.assign(new Target(), { visibilityState: "visible" });
  const aims: (number | null)[] = [];
  const unbind = bindMouseSteer(canvas as never, win as never, doc as never, (a) => aims.push(a));
  const move = (clientX: number, extra: Record<string, unknown> = {}) =>
    win.emit("pointermove", { target: canvas, pointerType: "mouse", clientX, buttons: 0, movementX: 1, movementY: 0, ...extra });
  return { canvas, win, doc, aims, unbind, move };
}

test("a mouse move over the canvas reports the offset; no aim before the first move", () => {
  const r = rig();
  assert.deepEqual(r.aims, []);
  r.move(600);
  close(r.aims.at(-1)!, 0.2);
});

test("hovering the HUD, a touch or pen, a held button and a zero-movement layout move give no aim", () => {
  const r = rig();
  r.move(700);
  r.move(700, { target: {} });
  assert.equal(r.aims.at(-1), null, "the pointer is over a HUD element, not the world");
  r.move(700);
  r.move(700, { pointerType: "touch" });
  close(r.aims.at(-1)!, 0.4, 1e-9);
  r.move(700, { pointerType: "pen" });
  close(r.aims.at(-1)!, 0.4, 1e-9);
  r.move(800, { buttons: 1 });
  assert.equal(r.aims.at(-1), null, "a held button is a drag-look");
  r.win.emit("pointerup", { target: r.canvas, pointerType: "mouse", clientX: 800, buttons: 0 });
  close(r.aims.at(-1)!, 0.6, 1e-9);
  const before = r.aims.length;
  r.move(900, { movementX: 0, movementY: 0 });
  assert.equal(r.aims.length, before, "a synthetic move after a layout change (no movement) is ignored");
});

test("leaving the canvas, blurring the window or hiding the tab clears the aim; unbind removes listeners", () => {
  const r = rig();
  r.move(700);
  r.canvas.emit("pointerleave", { pointerType: "mouse" });
  assert.equal(r.aims.at(-1), null);
  r.move(700);
  r.win.emit("blur");
  assert.equal(r.aims.at(-1), null);
  r.move(700);
  r.doc.visibilityState = "hidden";
  r.doc.emit("visibilitychange");
  assert.equal(r.aims.at(-1), null);
  r.move(700);
  r.canvas.emit("pointerdown", { pointerType: "mouse" });
  assert.equal(r.aims.at(-1), null, "a press starts a possible drag");
  r.unbind();
  assert.equal(r.canvas.count() + r.win.count() + r.doc.count(), 0);
});
