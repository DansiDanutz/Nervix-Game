// Run from app/: node --test src/ui/postcardFrame.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { GRAB_MAX_FRAMES, GRAB_TIMEOUT_MS, grabAfterDraw, isBlankPixels, type FrameLoop, type GrabTimers } from "./postcardFrame.ts";

function fakeLoop() {
  const subscribers = new Set<() => void>();
  const state = { requested: 0 };
  const loop: FrameLoop = {
    afterDraw: (callback) => {
      subscribers.add(callback);
      return () => void subscribers.delete(callback);
    },
    requestFrame: () => {
      state.requested += 1;
    },
  };
  return { loop, state, subscribers, draw: () => [...subscribers].forEach((callback) => callback()) };
}

function fakeTimers() {
  const pending = new Map<number, { fn: () => void; ms: number }>();
  let next = 1;
  const timers: GrabTimers = {
    set: (fn, ms) => {
      pending.set(next, { fn, ms });
      return next++;
    },
    clear: (id) => void pending.delete(id as number),
  };
  return { timers, pending, fire: () => [...pending.values()].forEach((t) => t.fn()) };
}

/* A picture or not. */

const rgba = (...pixels: number[][]) => Uint8ClampedArray.from(pixels.flat());

test("pixels that are all black or transparent are a blank frame", () => {
  assert.equal(isBlankPixels(rgba([0, 0, 0, 0], [0, 0, 0, 0])), true);
  assert.equal(isBlankPixels(rgba([0, 0, 0, 255], [0, 0, 0, 255])), true);
  assert.equal(isBlankPixels(rgba()), true);
});

test("one coloured pixel makes it a picture", () => {
  assert.equal(isBlankPixels(rgba([0, 0, 0, 255], [0, 3, 0, 255])), false);
  assert.equal(isBlankPixels(rgba([120, 160, 200, 255])), false);
});

/* Grabbing in the task of a draw. */

test("the grab runs in the after-draw callback of the next frame, which it asks for", async () => {
  const { loop, state, subscribers, draw } = fakeLoop();
  const { timers, pending } = fakeTimers();
  const grabs: string[] = [];
  const outcome = grabAfterDraw({ loop, timers, grab: () => (grabs.push("grab"), true) });
  assert.equal(grabs.length, 0, "nothing is read before the world has drawn");
  assert.equal(state.requested, 1, "an on-demand loop is asked for a frame");
  assert.equal(subscribers.size, 1);
  draw();
  assert.deepEqual(grabs, ["grab"], "read synchronously, in the draw's own task");
  assert.equal(await outcome, "drawn");
  assert.equal(subscribers.size, 0, "unsubscribed");
  assert.equal(pending.size, 0, "the deadline is cleared");
});

test("a blank frame is tried again on the next one, asking for a frame each time", async () => {
  const { loop, state, subscribers, draw } = fakeLoop();
  const { timers } = fakeTimers();
  const answers = [false, false, true];
  const outcome = grabAfterDraw({ loop, timers, grab: () => answers.shift() ?? true });
  draw();
  draw();
  assert.equal(subscribers.size, 1, "still waiting after two blank frames");
  assert.equal(state.requested, 3);
  draw();
  assert.equal(await outcome, "drawn");
  assert.equal(answers.length, 0);
});

test("it gives up as blank after the frame limit, without asking for more", async () => {
  const { loop, state, subscribers, draw } = fakeLoop();
  const { timers, pending } = fakeTimers();
  let grabs = 0;
  const outcome = grabAfterDraw({ loop, timers, maxFrames: 3, grab: () => (grabs += 1, false) });
  for (let i = 0; i < 5; i++) draw();
  assert.equal(await outcome, "blank");
  assert.equal(grabs, 3);
  assert.equal(state.requested, 3);
  assert.equal(subscribers.size, 0);
  assert.equal(pending.size, 0);
});

test("a world that never draws ends at the deadline as no-frame", async () => {
  const { loop, subscribers } = fakeLoop();
  const { timers, pending, fire } = fakeTimers();
  const outcome = grabAfterDraw({ loop, timers, timeoutMs: 1234, grab: () => true });
  assert.deepEqual([...pending.values()].map((t) => t.ms), [1234]);
  fire();
  assert.equal(await outcome, "no-frame");
  assert.equal(subscribers.size, 0);
});

test("a deadline that passes after only blank frames is blank, not no-frame", async () => {
  const { loop, draw } = fakeLoop();
  const { timers, fire } = fakeTimers();
  const outcome = grabAfterDraw({ loop, timers, grab: () => false });
  draw();
  fire();
  assert.equal(await outcome, "blank");
});

test("a grab that throws rejects once and never throws into the frame loop", async () => {
  const { loop, subscribers, draw } = fakeLoop();
  const { timers, pending } = fakeTimers();
  const outcome = grabAfterDraw({ loop, timers, grab: () => { throw new Error("tainted"); } });
  assert.doesNotThrow(draw);
  await assert.rejects(outcome, /tainted/);
  assert.equal(subscribers.size, 0);
  assert.equal(pending.size, 0);
});

test("frames drawn after the outcome are ignored", async () => {
  const { loop, draw } = fakeLoop();
  const { timers, fire } = fakeTimers();
  let grabs = 0;
  const outcome = grabAfterDraw({ loop, timers, grab: () => (grabs += 1, true) });
  draw();
  draw();
  fire();
  assert.equal(await outcome, "drawn");
  assert.equal(grabs, 1);
});

test("the defaults allow a short run of frames and a few seconds", () => {
  assert.ok(GRAB_MAX_FRAMES >= 5 && GRAB_MAX_FRAMES <= 120);
  assert.ok(GRAB_TIMEOUT_MS >= 1000 && GRAB_TIMEOUT_MS <= 10_000);
});
