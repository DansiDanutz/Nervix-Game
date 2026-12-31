// Run from app/: node --test src/input/mouseSteer.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import {
  aimSteer, bindMouseSteer, DEAD_ZONE, halfHorizontalFov, MAX_GAP, MAX_STEER_RATE, NO_STEER, STEER_TAU, steerAllowed,
  steerHeading, steerOffset, steerStep, type SteerState,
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

const HALF_FOV = 0.75;
const step = (s: SteerState, dt = 1 / 60, allowed = true, sensitivity = 1) => steerStep(s, { allowed, halfFov: HALF_FOV, sensitivity, dt });

/** Hold the gate open for `seconds` at 60 fps; returns the total turn (rad, + = left) and the state. */
function walk(s: SteerState, seconds: number, sensitivity = 1) {
  let total = 0;
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    const r = step(s, 1 / 60, true, sensitivity);
    total += r.turn;
    s = r.state;
  }
  return { total, state: s };
}

test("the horizontal half field of view follows the vertical fov and the aspect", () => {
  close(halfHorizontalFov(90, 1), Math.PI / 4);
  close(halfHorizontalFov(55, 16 / 9), Math.atan(Math.tan((27.5 * Math.PI) / 180) * (16 / 9)));
  assert.equal(halfHorizontalFov(55, 0), 0, "a collapsed view never steers");
});

test("inside the dead zone the heading is zero; outside it grows continuously to one at the edge", () => {
  for (const x of [0, 0.02, -0.02, DEAD_ZONE, -DEAD_ZONE]) assert.equal(steerHeading(x), 0, `x ${x}`);
  close(steerHeading(1), 1);
  close(steerHeading(-1), -1);
  assert.ok(steerHeading(DEAD_ZONE + 1e-6) < 1e-5, "no jump at the edge of the dead zone");
  assert.ok(steerHeading(0.3) > steerHeading(0.2) && steerHeading(0.2) > 0);
});

test("only real cursor movement steers: the first aim, a rebase (drag release) and a resting cursor add no turn", () => {
  const first = aimSteer(NO_STEER, 0.6, false);
  assert.equal(first.gap, 0, "the cursor resting off centre when it first reports never turns");
  assert.equal(walk(first, 2).total, 0, "walking with a still, off-centre cursor goes straight");
  const released = aimSteer(aimSteer(first, null, false), 0.31, true);
  assert.deepEqual(released, { prev: 0.31, gap: 0 }, "a drag release is the new neutral");
  close(aimSteer(released, 0.31, false).gap, 0);
});

test("moving the cursor right while walking turns right toward the spot it points at, then settles", () => {
  const s = aimSteer(aimSteer(NO_STEER, 0, false), 0.3, false);
  close(s.gap, steerHeading(0.3));
  const { total, state } = walk(s, 4);
  close(total, -steerHeading(0.3) * HALF_FOV, 1e-3);
  assert.equal(state.gap, 0, "converged: the cursor now points straight ahead");
  assert.equal(step(state).turn, 0, "and held still, it never turns further");
  const left = walk(aimSteer(aimSteer(NO_STEER, 0, false), -0.4, false), 4).total;
  close(left, steerHeading(0.4) * HALF_FOV, 1e-3);
});

test("the turn is bounded by the cursor movement: further right turns further, never past half the view", () => {
  const turn = (x: number) => -walk(aimSteer(aimSteer(NO_STEER, 0, false), x, false), 4).total;
  assert.ok(turn(0.6) > 2 * turn(0.2), `${turn(0.6)} vs ${turn(0.2)}`);
  let s = aimSteer(NO_STEER, -1, false);
  for (let i = 0; i < 5; i++) s = aimSteer(aimSteer(s, 1, false), -1, true);
  assert.ok(Math.abs(s.gap) <= MAX_GAP, "repeated swipes never bank more than half the view");
  const back = aimSteer(aimSteer(aimSteer(NO_STEER, 0, false), 0.5, false), 0.3, false);
  close(back.gap, steerHeading(0.3), 1e-9);
});

test("the turn eases out exponentially and never exceeds the max rate, scaled by look sensitivity", () => {
  const s = aimSteer(aimSteer(NO_STEER, 0, false), 1, false);
  const first = step(s, 1 / 60);
  assert.ok(Math.abs(first.turn) <= MAX_STEER_RATE / 60 + 1e-12, `${first.turn}`);
  assert.ok(MAX_STEER_RATE < KEY_TURN_RATE, "never faster than the Q/R keys at sensitivity 1");
  const fast = step(s, 1 / 60, true, 2);
  assert.ok(Math.abs(fast.turn) > Math.abs(first.turn));
  assert.equal(step(s, 1 / 60, true, 0).turn, 0, "sensitivity 0 never steers");
  const small = aimSteer(aimSteer(NO_STEER, 0, false), 0.1, false);
  close(step(small, 0.01).turn, -small.gap * HALF_FOV * (1 - Math.exp(-0.01 / STEER_TAU)));
  assert.equal(step(s, 0).turn, 0, "no time, no turn");
});

test("when steering is not allowed (W up, setting off, panel open) the turn stops at once and the gap is dropped", () => {
  const s = aimSteer(aimSteer(NO_STEER, 0, false), 0.8, false);
  const stopped = step(s, 1 / 60, false);
  assert.equal(stopped.turn, 0);
  assert.deepEqual(stopped.state, { prev: 0.8, gap: 0 }, "no banked turn when walking resumes");
  assert.equal(walk(stopped.state, 1).total, 0);
});

test("the cursor leaving the world clears the aim and the gap", () => {
  assert.deepEqual(aimSteer(aimSteer(aimSteer(NO_STEER, 0, false), 0.5, false), null, false), NO_STEER);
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

/** R3F's outer canvas wrapper: drei <Html> labels (door labels, chat bubbles) are portalled into it. */
const label = { kind: "door label" };
const layer = { contains: (t: unknown) => t === label };
const inner = { parentElement: layer };

function rig() {
  const canvas = Object.assign(new Target(), { parentElement: inner, getBoundingClientRect: () => ({ left: 0, width: 1000 }) });
  const win = new Target();
  const doc = Object.assign(new Target(), { visibilityState: "visible" });
  const aims: (number | null)[] = [];
  const rebases: boolean[] = [];
  const unbind = bindMouseSteer(canvas as never, win as never, doc as never, (a, rebase) => { aims.push(a); rebases.push(rebase); });
  const move = (clientX: number, extra: Record<string, unknown> = {}) =>
    win.emit("pointermove", { target: canvas, pointerType: "mouse", clientX, buttons: 0, movementX: 1, movementY: 0, ...extra });
  return { canvas, win, doc, aims, rebases, unbind, move };
}

test("a mouse move over the canvas reports the offset; no aim before the first move", () => {
  const r = rig();
  assert.deepEqual(r.aims, []);
  r.move(600);
  close(r.aims.at(-1)!, 0.2);
  assert.equal(r.rebases.at(-1), false, "a move is real cursor movement");
});

test("an in-world label over the canvas (a merchant door label) is still the world, also when the cursor slides onto it", () => {
  const r = rig();
  r.move(600);
  r.canvas.emit("pointerleave", { pointerType: "mouse", relatedTarget: label });
  close(r.aims.at(-1)!, 0.2, 1e-9);
  r.move(945, { target: label });
  close(r.aims.at(-1)!, 0.89, 1e-9);
  assert.equal(r.rebases.at(-1), false, "the move onto the label keeps steering");
  r.canvas.emit("pointerleave", { pointerType: "mouse", relatedTarget: {} });
  r.move(950, { target: {} });
  assert.equal(r.aims.at(-1), null, "moving onto the HUD clears it");
});

test("a HUD element that slides under a still cursor does not cancel the turn; the next real move on it does", () => {
  const r = rig();
  r.move(300);
  const before = r.aims.length;
  // The browser reports the leave when the layout changes, with no pointermove: the cursor has not moved.
  r.canvas.emit("pointerleave", { pointerType: "mouse", relatedTarget: {} });
  assert.equal(r.aims.length, before, "the pending turn is kept");
  r.move(301, { target: {} });
  assert.equal(r.aims.at(-1), null, "a real move over the HUD stops it");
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
  assert.equal(r.rebases.at(-1), true, "the drag release point is the new neutral, not a steer");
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
