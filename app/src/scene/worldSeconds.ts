/**
 * Seconds of drawn world time, summed from frame deltas. The fiber's own clock is not safe to keep
 * time by: it restarts at 0 whenever the frame loop mode changes (a paused table, a shader
 * precompile), so anything that remembered an earlier, larger reading waits until the clock catches
 * up (a seal that stops bobbing, a townsperson who will not speak). Pure (node --test).
 */

/** A longer frame is a stall or a tab that was away: it must not fast-forward the world. */
export const MAX_FRAME_S = 0.25;

/** The world time after one more frame of `delta` seconds. Never goes backwards, never jumps. */
export function advanceSeconds(now: number, delta: number): number {
  if (!Number.isFinite(delta) || delta <= 0) return now;
  return now + Math.min(delta, MAX_FRAME_S);
}
