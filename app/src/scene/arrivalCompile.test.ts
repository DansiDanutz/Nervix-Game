// Run from app/: node --test src/scene/arrivalCompile.test.ts
// Q1-rest: the square's first draw compiled every pipeline in one frame (2.7 s frozen on WebGPU at a
// laptop-class CPU, e2e/first-draw-stall.spec.ts). The canvas now holds its frames while the
// renderer compiles asynchronously.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { canvasFrameloop, compileHeld, compileRecord, createCompileHold, createCompileQueue, createCompileQueues, createCompilerSlot, settleCompile, withoutFrustumCulling, type CullableNode } from "./arrivalCompile.ts";

const read = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

/** Timers the test fires by hand. */
function fakeTimers() {
  let pending: { id: number; fn: () => void }[] = [];
  let next = 1;
  return {
    set: (fn: () => void) => {
      const id = next++;
      pending = [...pending, { id, fn }];
      return id;
    },
    clear: (id: unknown) => {
      pending = pending.filter((t) => t.id !== id);
    },
    fire: () => {
      const due = pending;
      pending = [];
      due.forEach((t) => t.fn());
    },
    count: () => pending.length,
  };
}

function deferred() {
  let resolve = () => {};
  let reject = (_: Error) => {};
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test("the hold is active while any holder remains and notifies only when that changes", () => {
  const hold = createCompileHold();
  let calls = 0;
  hold.subscribe(() => { calls += 1; });
  assert.equal(hold.active(), false);
  const a = hold.begin();
  const b = hold.begin();
  assert.equal(hold.active(), true);
  assert.equal(calls, 1, "a second holder changes nothing the canvas can see");
  a();
  assert.equal(hold.active(), true);
  b();
  assert.equal(hold.active(), false);
  assert.equal(calls, 2);
});

test("releasing twice never frees someone else's hold", () => {
  const hold = createCompileHold();
  const a = hold.begin();
  const b = hold.begin();
  a();
  a();
  assert.equal(hold.active(), true, "the second release of a is a no-op");
  b();
  assert.equal(hold.active(), false);
});

test("an unsubscribed listener is not called again", () => {
  const hold = createCompileHold();
  let calls = 0;
  const off = hold.subscribe(() => { calls += 1; });
  off();
  hold.begin()();
  assert.equal(calls, 0);
});

test("the canvas runs on demand while compiling or paused, and is never given the fiber's never mode", () => {
  assert.equal(canvasFrameloop(false, false), "always");
  assert.equal(canvasFrameloop(true, false), "demand");
  assert.equal(canvasFrameloop(false, true), "demand", "per-frame scene work must not starve the compile");
  assert.equal(canvasFrameloop(true, true), "demand");
  // "never" lets one stray frame through with the rAF timestamp as the clock's elapsed time.
  assert.doesNotMatch(read("scene/SceneView.tsx"), /"never"/);
});

test("the compiler slot keeps the latest compiler and an old owner cannot remove it", () => {
  const slot = createCompilerSlot();
  assert.equal(slot.get(), null);
  const first = () => Promise.resolve();
  const second = () => Promise.resolve();
  const dropFirst = slot.set(first);
  const dropSecond = slot.set(second);
  dropFirst();
  assert.equal(slot.get(), second, "the rebuilt chain's compiler survives the old chain's cleanup");
  dropSecond();
  assert.equal(slot.get(), null);
});

test("a compile settles as compiled, failed (rejected or thrown) or timeout, and never rejects", async () => {
  const timers = fakeTimers();
  assert.equal(await settleCompile(() => Promise.resolve(), 10, timers), "compiled");
  assert.equal(timers.count(), 0, "the timeout is cleared once the compile settles");
  assert.equal(await settleCompile(() => Promise.reject(new Error("device lost")), 10, timers), "failed");
  assert.equal(await settleCompile(() => { throw new Error("no compileAsync"); }, 10, timers), "failed");
  const never = settleCompile(() => new Promise(() => {}), 10, timers);
  timers.fire();
  assert.equal(await never, "timeout");
});

test("queued compiles run one at a time, in order", async () => {
  const queue = createCompileQueue(10, fakeTimers());
  const first = deferred();
  const log: string[] = [];
  const a = queue(() => { log.push("a starts"); return first.promise; });
  const b = queue(() => { log.push("b starts"); return Promise.resolve(); });
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(log, ["a starts"], "b waits for a");
  first.resolve();
  assert.deepEqual([await a, await b], ["compiled", "compiled"]);
  assert.deepEqual(log, ["a starts", "b starts"]);
});

test("a compile that never settles times out and the queue moves on", async () => {
  const timers = fakeTimers();
  const queue = createCompileQueue(10, timers);
  const stuck = queue(() => new Promise(() => {}));
  const next = queue(() => Promise.resolve());
  await Promise.resolve();
  timers.fire();
  assert.equal(await stuck, "timeout");
  assert.equal(await next, "compiled");
});

test("a job nobody wants any more is skipped when its turn comes", async () => {
  const queue = createCompileQueue(10, fakeTimers());
  let ran = false;
  const outcome = await queue(() => { ran = true; return Promise.resolve(); }, () => false);
  assert.equal(outcome, "cancelled");
  assert.equal(ran, false);
});

test("compileHeld holds the canvas for the whole compile and frees it on every outcome", async () => {
  const hold = createCompileHold();
  const queue = createCompileQueue(10, fakeTimers());
  const job = deferred();
  const running = compileHeld(hold, queue, () => job.promise);
  assert.equal(hold.active(), true, "held before the compile starts, so no frame slips in");
  job.resolve();
  assert.equal(await running.outcome, "compiled");
  assert.equal(hold.active(), false);
  assert.equal(await compileHeld(hold, queue, () => Promise.reject(new Error("x"))).outcome, "failed");
  assert.equal(hold.active(), false, "a failed compile still lets the world draw");
  assert.equal(await compileHeld(hold, queue, () => Promise.resolve(), () => false).outcome, "cancelled");
  assert.equal(hold.active(), false);
});

test("an owner that unmounts releases its hold at once, even while its compile is still running", async () => {
  // A place change tears the canvas down mid-compile: the next canvas must not stay blank behind it.
  const hold = createCompileHold();
  const queue = createCompileQueue(10, fakeTimers());
  const stuck = deferred();
  const held = compileHeld(hold, queue, () => stuck.promise);
  held.release();
  assert.equal(hold.active(), false);
  const next = hold.begin();
  stuck.resolve();
  await held.outcome;
  assert.equal(hold.active(), true, "the late compile's own release does not free the next owner's hold");
  next();
  assert.ok(Object.isFrozen(held));
});

test("each renderer has its own queue, and a renderer keeps the same one", async () => {
  const queueFor = createCompileQueues(10, fakeTimers());
  const oldCanvas = {};
  const newCanvas = {};
  assert.equal(queueFor(oldCanvas), queueFor(oldCanvas));
  assert.notEqual(queueFor(oldCanvas), queueFor(newCanvas));
  const stuck = queueFor(oldCanvas)(() => new Promise(() => {}));
  assert.equal(await queueFor(newCanvas)(() => Promise.resolve()), "compiled", "a compile stuck on a dead renderer does not block the live one");
  void stuck;
});

test("a compile record carries its length and when it ended, on the page clock", () => {
  const record = compileRecord("square", "compiled", 1200.4, 3000.9);
  assert.deepEqual(record, { source: "square", outcome: "compiled", ms: 1801, endedAt: 3001 });
  assert.ok(Object.isFrozen(record));
});

/** A minimal scene graph: traverse visits the node and its descendants, like three's Object3D. */
function node(frustumCulled: boolean, children: CullableNode[] = []): CullableNode {
  const self: CullableNode = {
    frustumCulled,
    traverse: (visit) => {
      visit(self);
      children.forEach((c) => c.traverse(visit));
    },
  };
  return self;
}

test("culling is lifted on the whole tree while the scene is projected, then restored", () => {
  const sky = node(false);
  const facade = node(true);
  const root = node(true, [sky, node(true, [facade])]);
  const during = withoutFrustumCulling(root, () => [root.frustumCulled, sky.frustumCulled, facade.frustumCulled]);
  assert.deepEqual(during, [false, false, false], "nothing behind the camera is skipped by the compile");
  assert.deepEqual([root.frustumCulled, sky.frustumCulled, facade.frustumCulled], [true, false, true], "the sky stays unculled, as it was");
});

test("culling is restored when the projection throws, and the error is not swallowed", () => {
  const mesh = node(true);
  assert.throws(() => withoutFrustumCulling(node(true, [mesh]), () => { throw new Error("device lost"); }), /device lost/);
  assert.equal(mesh.frustumCulled, true);
});

test("the projection's result (the compile promise) is returned untouched", async () => {
  const pending = Promise.resolve("compiled");
  assert.equal(withoutFrustumCulling(node(true), () => pending), pending);
  assert.equal(await pending, "compiled");
});

test("the square holds the canvas before its first frame and compiles for the chain's own target", () => {
  assert.match(read("scene/ArrivalSquare.tsx"), /useArrivalPrecompile\(root\)/);
  const hook = read("scene/useArrivalPrecompile.ts");
  assert.match(hook, /useLayoutEffect\(\(\) => \{\s+const release = arrivalCompile\.begin\(\)/, "held in a layout effect: before the frame that would stall");
  assert.match(hook, /const compile = \(\) => \(sceneCompiler\.get\(\) \?\? forCanvas\)\(\);/, "the chain's compiler wins, and is looked up when the job runs: never a disposed chain's");
  assert.match(hook, /wanted = false;\s+held\.release\(\);/, "unmounting lets go of the hold");
  assert.match(read("scene/SceneView.tsx"), /frameloop=\{canvasFrameloop\(!!props\.paused, compiling\)\}/);
  assert.match(read("render/WebGpuPost.tsx"), /sceneCompiler\.set\(/);
  assert.match(read("scene/ArrivalAmbientOcclusion.tsx"), /sceneCompiler\.set\(/);
  assert.match(read("render/webgpu/postPipeline.ts"), /withoutFrustumCulling\(scene, \(\) => scenePass\.compileAsync\(renderer\)\)/, "compiled for the scene pass target and MRT, the whole scene");
  assert.match(read("scene/ArrivalAmbientOcclusion.tsx"), /gl\.setRenderTarget\(built\.composer\.renderTarget1\)/, "WebGL programs differ by output target");
});

test("every owner of the arrival draw skips it while the hold is set, and the frame loop keeps running", () => {
  assert.match(read("render/WebGpuPost.tsx"), /if \(!chain \|\| arrivalCompile\.active\(\)\) return;/);
  const webgl = read("scene/ArrivalAmbientOcclusion.tsx");
  assert.match(webgl, /if \(!chain \|\| arrivalCompile\.active\(\)\) return;/);
  assert.match(webgl, /if \(!arrivalCompile\.active\(\)\) gl\.render\(scene, camera\);/, "the software tier has no chain: its plain render holds too");
  assert.match(webgl, /<PostChain threshold=\{threshold\} cap=\{post\} \/> : <PlainArrivalRender \/>/);
});

test("the DEV arrival probe survives the fiber restarting its clock when the loop mode changes", () => {
  assert.match(read("scene/ArrivalSquare.tsx"), /if \(t >= last\.current && t - last\.current < PROBE_INTERVAL_S\) return;/);
});

test("held frames count neither as drawn frames nor as frame-rate samples", () => {
  assert.match(read("scene/ArrivalSquare.tsx"), /if \(arrivalCompile\.active\(\)\) return;\s+framesSeen\.current \+= 1;/, "walking still waits for a drawn square");
  assert.match(read("render/QualityGovernor.tsx"), /if \(arrivalCompile\.active\(\)\) \{\s+if \(!probe\.current\.done\) probe\.current = \{ done: false, elapsed: 0, frames: \[\] \};\s+return;/, "undrawn frames are fast: they must not pass the start-up probe");
});

test("the WebGPU chain restores the renderer after a compile and is never disposed mid-compile", () => {
  const pipeline = read("render/webgpu/postPipeline.ts");
  assert.match(pipeline, /try \{\s+await withoutFrustumCulling\(scene, \(\) => scenePass\.compileAsync\(renderer\)\);\s+\} finally \{\s+state\.setRenderTarget\(before\.target\);\s+state\.setMRT\(before\.mrt\);\s+state\.contextNode = before\.context;/, "a rejected compile must not leave the renderer drawing into the pass");
  const post = read("render/WebGpuPost.tsx");
  assert.match(post, /held\.release\(\);/);
  assert.match(post, /void held\.outcome\.then\(\(\) => built\.dispose\(\)\);/);
  assert.doesNotMatch(post, /setChain\(null\);\s+built\.dispose\(\);/);
});

test("no frame is drawn straight to the canvas while a post chain is still being built", () => {
  // That frame compiled every shader for the canvas target, and the chain then compiled them all again.
  for (const file of ["render/WebGpuPost.tsx", "scene/ArrivalAmbientOcclusion.tsx"]) {
    const source = read(file);
    assert.match(source, /if \(!chain \|\| arrivalCompile\.active\(\)\) return;/, file);
    assert.doesNotMatch(source, /if \(!chain\) \{\s+gl\.render\(scene, camera\)/, file);
  }
  assert.match(read("render/WebGpuPost.tsx"), /useLayoutEffect\(\(\) => \{\s+const built = nodeKit\(\)/, "the WebGPU chain holds the canvas before the next frame");
});

test("the loading overlay does not lift while the square is still compiling", () => {
  assert.match(read("loading/ArrivalLoader.tsx"), /sceneAssets\.idle\(\) && !arrivalCompile\.active\(\)/);
});
