/**
 * Shader precompile for the arrival square (Q1-rest). The square's first draw used to build every
 * material's pipeline on the main thread inside one frame: a freeze of seconds, with the loading
 * bar stopped and input dead. Now nothing is drawn while the renderer compiles the scene
 * asynchronously (three's compileAsync, which yields to the page), and drawing resumes once the
 * pipelines exist. The page stays responsive throughout.
 *
 * Three parts, all pure apart from the module stores and with no three import (the shell reads the
 * hold through ArrivalLoader):
 *   - the hold: a counted flag. While it is set the canvas runs on demand (canvasFrameloop), so
 *     the scene's per-frame work does not starve the compile of its time slices (with the loop
 *     left running, a compile of 2.6 s took 19 s at a laptop-class CPU), and whoever draws the
 *     arrival canvas skips the draw (the post chains and PlainArrivalRender), so a frame something
 *     else asks for still draws nothing. Not `frameloop="never"`: the fiber then lets one
 *     already-scheduled frame through with the rAF timestamp as the clock's elapsed time, which
 *     froze everything timed by that clock;
 *   - the compiler: whoever owns the render target the scene is really drawn into (the post chain)
 *     registers how to compile for it, so the compiled pipelines are the ones the draw asks for;
 *   - the queue: compiles run one at a time and each is bounded by a timeout, so a compile that
 *     never settles (a lost device) delays the world but cannot hide it for ever.
 */

/** Longest a single compile may hold the canvas before it draws anyway (and stalls, as it used to). */
export const COMPILE_TIMEOUT_MS = 20_000;

export type CompileOutcome = "compiled" | "failed" | "timeout" | "cancelled";

export interface CompileHold {
  /** True while at least one compile holds the canvas. */
  active: () => boolean;
  /** Starts holding; the returned release is safe to call more than once. */
  begin: () => () => void;
  subscribe: (listener: () => void) => () => void;
}

export function createCompileHold(): CompileHold {
  let holders = 0;
  let listeners: ReadonlyArray<() => void> = [];
  const change = (by: number) => {
    const was = holders > 0;
    holders += by;
    if (holders > 0 !== was) listeners.forEach((l) => l());
  };
  return Object.freeze({
    active: () => holders > 0,
    begin: () => {
      let held = true;
      change(1);
      return () => {
        if (!held) return;
        held = false;
        change(-1);
      };
    },
    subscribe: (listener: () => void) => {
      listeners = [...listeners, listener];
      return () => {
        listeners = listeners.filter((l) => l !== listener);
      };
    },
  });
}

export type FrameLoop = "always" | "demand";

/** A paused table app and a compile in progress both draw on demand only; the fiber never gets "never". */
export function canvasFrameloop(paused: boolean, compiling: boolean): FrameLoop {
  return paused || compiling ? "demand" : "always";
}

export type SceneCompiler = () => Promise<unknown>;

export interface CompilerSlot {
  get: () => SceneCompiler | null;
  /** Registers the compiler; the returned function removes it only if it is still the current one. */
  set: (compiler: SceneCompiler) => () => void;
}

export function createCompilerSlot(): CompilerSlot {
  let current: SceneCompiler | null = null;
  return Object.freeze({
    get: () => current,
    set: (compiler: SceneCompiler) => {
      current = compiler;
      return () => {
        if (current === compiler) current = null;
      };
    },
  });
}

interface Timers {
  set: (fn: () => void, ms: number) => unknown;
  clear: (id: unknown) => void;
}

const REAL_TIMERS: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
};

/** Runs one compile to a named outcome: it never rejects and never outlives `timeoutMs`. */
export function settleCompile(compile: SceneCompiler, timeoutMs: number, timers: Timers = REAL_TIMERS): Promise<CompileOutcome> {
  return new Promise<CompileOutcome>((resolve) => {
    const timer = timers.set(() => resolve("timeout"), timeoutMs);
    const finish = (outcome: CompileOutcome) => {
      timers.clear(timer);
      resolve(outcome);
    };
    let job: Promise<unknown>;
    try {
      job = compile();
    } catch {
      finish("failed");
      return;
    }
    job.then(() => finish("compiled"), () => finish("failed"));
  });
}

export type CompileQueue = (compile: SceneCompiler, wanted?: () => boolean) => Promise<CompileOutcome>;

/**
 * One compile at a time: three keeps a single precompile state per renderer, so two overlapping
 * compileAsync calls would corrupt each other. `wanted` is asked when the job's turn comes; a job
 * nobody waits for any more (its component unmounted) is skipped.
 */
export function createCompileQueue(timeoutMs: number = COMPILE_TIMEOUT_MS, timers: Timers = REAL_TIMERS): CompileQueue {
  let tail: Promise<unknown> = Promise.resolve();
  return (compile, wanted = () => true) => {
    const run = tail.then(() => (wanted() ? settleCompile(compile, timeoutMs, timers) : "cancelled"));
    tail = run;
    return run;
  };
}

/** A queued compile and the hold it keeps: `release` lets go early (the owner unmounted), and is safe to call twice. */
export type HeldCompile = Readonly<{ outcome: Promise<CompileOutcome>; release: () => void }>;

/**
 * Holds the canvas for as long as the queued compile takes, whatever its outcome. The owner calls
 * `release` from its cleanup, so a compile still running for a canvas that is gone (a place change)
 * cannot keep the next canvas blank.
 */
export function compileHeld(hold: CompileHold, queue: CompileQueue, compile: SceneCompiler, wanted?: () => boolean): HeldCompile {
  const release = hold.begin();
  const outcome = queue(compile, wanted).finally(release);
  return Object.freeze({ outcome, release });
}

/**
 * One queue per renderer: three's precompile state is per renderer, and a compile stuck on a
 * renderer whose canvas was torn down must not block the queue of the canvas that replaced it.
 */
export function createCompileQueues(timeoutMs: number = COMPILE_TIMEOUT_MS, timers: Timers = REAL_TIMERS): (renderer: object) => CompileQueue {
  const queues = new WeakMap<object, CompileQueue>();
  return (renderer) => {
    const known = queues.get(renderer);
    if (known) return known;
    const queue = createCompileQueue(timeoutMs, timers);
    queues.set(renderer, queue);
    return queue;
  };
}

/** The part of a three Object3D the culling lift needs (duck-typed: this module imports no three). */
export interface CullableNode {
  frustumCulled: boolean;
  traverse(visit: (node: CullableNode) => void): void;
}

/**
 * Runs `project` with frustum culling lifted on everything under `root`, then puts every flag back,
 * also when `project` throws. three's compileAsync only queues what the camera would draw, and at
 * mount the camera is not aimed yet: the square was skipped and compiled on its first real frame
 * anyway. Compiling the whole scene also means turning round later never stalls.
 *
 * Only the synchronous part of `project` runs unculled, which is where compileAsync walks the scene.
 */
export function withoutFrustumCulling<T>(root: CullableNode, project: () => T): T {
  const culled: CullableNode[] = [];
  root.traverse((node) => {
    if (node.frustumCulled) culled.push(node);
  });
  for (const node of culled) node.frustumCulled = false;
  try {
    return project();
  } finally {
    for (const node of culled) node.frustumCulled = true;
  }
}

/** The running client's hold, compiler and queue: set by the scene, read by SceneView and ArrivalLoader. */
export const arrivalCompile = createCompileHold();
export const sceneCompiler = createCompilerSlot();
export const compileQueueFor = createCompileQueues();

/** `endedAt` is on the page clock (performance.now), so a test can place the compile among its frames. */
export type CompileRecord = Readonly<{ source: string; outcome: CompileOutcome; ms: number; endedAt: number }>;

/** A record for a compile that started at `startedAt` and has just ended. */
export function compileRecord(source: string, outcome: CompileOutcome, startedAt: number, now: number = performance.now()): CompileRecord {
  return Object.freeze({ source, outcome, ms: Math.round(now - startedAt), endedAt: Math.round(now) });
}

/** DEV only: window.__nervixCompile lists every precompile, for the first-draw stall E2E. */
export function recordCompile(record: CompileRecord): void {
  if (!import.meta.env?.DEV) return;
  const w = window as unknown as { __nervixCompile?: CompileRecord[] };
  w.__nervixCompile = [...(w.__nervixCompile ?? []), record];
}
