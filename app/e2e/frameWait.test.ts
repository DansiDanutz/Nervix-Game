import test from "node:test";
import assert from "node:assert/strict";
import { waitForFrames, type FrameWaitClock } from "./helpers/frameWait.ts";

/** A fake clock: sleeping advances time, and `onTick` lets frames arrive as time passes. */
function fakeClock(onTick: (now: number) => void): FrameWaitClock & { slept: number[] } {
  let t = 0;
  const slept: number[] = [];
  return {
    slept,
    now: () => t,
    sleep: async (ms) => {
      slept.push(ms);
      t += ms;
      onTick(t);
    },
  };
}

const OPTS = Object.freeze({ minMs: 1000, minFrames: 11, timeoutMs: 30_000, pollMs: 50 });

test("a fast renderer is still sampled for the whole minimum window", async () => {
  let frames = 0;
  const clock = fakeClock((t) => { frames = Math.floor(t / 16); });
  const waited = await waitForFrames(() => frames, OPTS, clock);
  assert.equal(waited, 1000);
  assert.ok(frames > 60, `expected a full second of 60 fps frames, got ${frames}`);
});

test("a slow renderer is sampled until enough frames arrived, not cut off after one second", async () => {
  let frames = 0;
  const clock = fakeClock((t) => { frames = Math.floor(t / 1000); });
  const waited = await waitForFrames(() => frames, OPTS, clock);
  assert.equal(frames, 11);
  assert.equal(waited, 11_000);
});

test("a renderer that stops drawing returns at the timeout with the frames it had", async () => {
  let frames = 0;
  const clock = fakeClock((t) => { frames = Math.min(4, Math.floor(t / 500)); });
  const waited = await waitForFrames(() => frames, OPTS, clock);
  assert.equal(waited, 30_000);
  assert.equal(frames, 4);
});

test("rejects nonsensical options", async () => {
  const clock = fakeClock(() => undefined);
  await assert.rejects(waitForFrames(() => 0, { ...OPTS, minFrames: 0 }, clock), /minFrames/);
  await assert.rejects(waitForFrames(() => 0, { ...OPTS, timeoutMs: 500 }, clock), /timeoutMs/);
  await assert.rejects(waitForFrames(() => 0, { ...OPTS, pollMs: 0 }, clock), /pollMs/);
});
