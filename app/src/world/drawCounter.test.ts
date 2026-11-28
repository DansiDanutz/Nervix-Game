import test from "node:test";
import assert from "node:assert/strict";
import { createDrawCounter, frameDrawCalls, type DrawHookTarget } from "./drawCounter.ts";

const target = (): DrawHookTarget => ({ onAfterRender: () => {}, onAfterShadow: () => {} });

test("counts every main-pass and shadow-pass draw of attached objects", () => {
  const counter = createDrawCounter();
  const a = target();
  const b = target();
  counter.attach(a);
  counter.attach(b);
  a.onAfterRender();
  a.onAfterRender(); // a second pass (e.g. the post chain's normal pass) is a real draw
  b.onAfterRender();
  a.onAfterShadow();

  assert.deepEqual(counter.take(), { main: 3, shadow: 1 });
});

test("take returns the counts since the last take and starts again from zero", () => {
  const counter = createDrawCounter();
  const a = target();
  counter.attach(a);
  a.onAfterRender();
  counter.take();
  a.onAfterRender();

  assert.deepEqual(counter.take(), { main: 1, shadow: 0 });
  assert.deepEqual(counter.take(), { main: 0, shadow: 0 });
});

test("attaching the same object twice does not double count", () => {
  const counter = createDrawCounter();
  const a = target();

  assert.equal(counter.attach(a), true);
  assert.equal(counter.attach(a), false);
  a.onAfterRender();

  assert.deepEqual(counter.take(), { main: 1, shadow: 0 });
});

test("an object's own hooks still run, with their arguments", () => {
  const seen: unknown[][] = [];
  const a: DrawHookTarget = {
    onAfterRender: (...args: unknown[]) => void seen.push(["render", ...args]),
    onAfterShadow: (...args: unknown[]) => void seen.push(["shadow", ...args]),
  };
  const counter = createDrawCounter();
  counter.attach(a);
  a.onAfterRender("renderer", "scene");
  a.onAfterShadow("renderer");

  assert.deepEqual(seen, [["render", "renderer", "scene"], ["shadow", "renderer"]]);
  assert.deepEqual(counter.take(), { main: 1, shadow: 1 });
});

test("objects of an unattached counter are not counted", () => {
  const counted = createDrawCounter();
  const other = createDrawCounter();
  const a = target();
  other.attach(a);
  a.onAfterRender();

  assert.deepEqual(counted.take(), { main: 0, shadow: 0 });
  assert.deepEqual(other.take(), { main: 1, shadow: 0 });
});

test("take returns a frozen snapshot", () => {
  assert.equal(Object.isFrozen(createDrawCounter().take()), true);
});

test("frameDrawCalls reads WebGPU's per-frame drawCalls, not its since-start calls", () => {
  // three.js common/Info: `calls` counts render() calls since start; `drawCalls` is this frame's draws.
  assert.equal(frameDrawCalls({ calls: 6064, drawCalls: 1450 }), 1450);
});

test("frameDrawCalls reads WebGL's calls, which are per-frame draws there", () => {
  assert.equal(frameDrawCalls({ calls: 2920 }), 2920);
});
