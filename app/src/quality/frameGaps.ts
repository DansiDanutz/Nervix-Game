/**
 * Frame gaps: the time between two animation frames, as a player feels a freeze. Used by the
 * first-draw stall gate (e2e/first-draw-stall.spec.ts). Pure (node --test).
 */

/** A gap between two consecutive frames: when the late frame ran, and how long the wait was. */
export type FrameGap = Readonly<{ at: number; ms: number }>;

/** Gaps at or below this are ordinary frames (a dropped frame or two) and are not kept. */
export const FRAME_GAP_FLOOR_MS = 100;

/**
 * The longest gap that overlaps [from, to], or null when there is none. A gap runs from
 * `at - ms` to `at`. A freeze that began before `from` and ended inside the window counts (the
 * player saw it end), and so does one that began inside it and ended after `to`: cutting that one
 * off would hide exactly the freeze the window was opened to catch.
 */
export function longestGap(gaps: readonly FrameGap[], from: number, to: number): FrameGap | null {
  return gaps
    .filter((g) => g.at >= from && g.at - g.ms <= to)
    .reduce<FrameGap | null>((worst, g) => (worst === null || g.ms > worst.ms ? g : worst), null);
}
