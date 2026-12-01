/**
 * Wait on presented frames rather than wall time. A capture that must hold "more than N frames"
 * is racy when it only waits a fixed time: a loaded machine presents fewer frames in that time.
 * This waits at least `minMs` (so a fast renderer is sampled exactly as before) and then until
 * `minFrames` have arrived or `timeoutMs` has passed, whichever is first; the caller still asserts
 * the count, so a renderer that stops drawing fails as before.
 * Erasable TypeScript only, unit-tested with `node --test`.
 */
export interface FrameWaitClock {
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
}

export interface FrameWaitOptions {
  readonly minMs: number;
  readonly minFrames: number;
  readonly timeoutMs: number;
  readonly pollMs: number;
}

export const REAL_CLOCK: FrameWaitClock = Object.freeze({
  now: () => Date.now(),
  sleep: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
});

function check(opts: FrameWaitOptions) {
  if (!(opts.minFrames >= 1)) throw new Error(`waitForFrames: minFrames must be at least 1, got ${opts.minFrames}`);
  if (!(opts.minMs >= 0)) throw new Error(`waitForFrames: minMs must be non-negative, got ${opts.minMs}`);
  if (!(opts.timeoutMs >= opts.minMs)) throw new Error(`waitForFrames: timeoutMs ${opts.timeoutMs} is below minMs ${opts.minMs}`);
  if (!(opts.pollMs > 0)) throw new Error(`waitForFrames: pollMs must be positive, got ${opts.pollMs}`);
}

/** Resolves with the milliseconds waited once `frames()` reached `minFrames` (after `minMs`) or at the timeout. */
export async function waitForFrames(frames: () => number, opts: FrameWaitOptions, clock: FrameWaitClock = REAL_CLOCK): Promise<number> {
  check(opts);
  const start = clock.now();
  if (opts.minMs > 0) await clock.sleep(opts.minMs);
  while (frames() < opts.minFrames && clock.now() - start < opts.timeoutMs) {
    await clock.sleep(Math.min(opts.pollMs, opts.timeoutMs - (clock.now() - start)));
  }
  return clock.now() - start;
}
