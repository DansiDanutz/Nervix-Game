/**
 * Pure geometry for the cafe shelf frames (InteriorDressing). The earlier frame
 * had 7 cm full-depth end uprights that stood between the camera and the room
 * when entering; the frame now carries only slim back posts (no front uprights),
 * a top cap and a lip on each board. Positions are in K2 template coordinates
 * and the K2 shelf boards themselves are never moved or renamed.
 */
import type { ShelfBoard } from "../world/interiorLayout";

type V3 = readonly [number, number, number];

export interface FramePart {
  readonly at: V3;
  readonly size: V3;
}

export const SHELF_FRAME = Object.freeze({
  /** Post cross-section, metres (at most 4 cm). */
  post: 0.035,
  /** Floor gap below the lowest board and rise above the highest. */
  below: 0.9,
  above: 0.5,
  cap: 0.06,
  lip: Object.freeze({ height: 0.06, depth: 0.025 }),
});

export interface ShelfFrameParts {
  readonly posts: readonly FramePart[];
  /** Null on an open stack (no cap over the camera's view into the room). */
  readonly cap: FramePart | null;
  readonly lips: readonly FramePart[];
}

/**
 * Back posts, top cap and board lips for one stack of boards sharing an x/z (+z is the open front).
 * `open` (the stack nearest the exit, see exitStackIndex) keeps only the lips: entering, the camera
 * stands right behind that stack, and its posts and cap would frame the whole view into the room.
 */
export function shelfFrameParts(boards: readonly ShelfBoard[], open = false): ShelfFrameParts {
  const [x, , z] = boards[0].position;
  const [w, , d] = boards[0].size;
  const ys = boards.map((b) => b.position[1]);
  const bottom = Math.max(0, Math.min(...ys) - SHELF_FRAME.below);
  const top = Math.max(...ys) + SHELF_FRAME.above;
  const p = SHELF_FRAME.post;
  const backZ = z - d / 2 + p / 2;
  const posts = [-1, 1].map((s) => ({ at: [x + s * (w / 2 + p / 2), (top + bottom) / 2, backZ] as V3, size: [p, top - bottom, p] as V3 }));
  const cap = { at: [x, top + SHELF_FRAME.cap / 2, z - 0.01] as V3, size: [w + 2 * p, SHELF_FRAME.cap, d] as V3 };
  const lips = boards.map((b) => ({
    at: [b.position[0], b.position[1] - SHELF_FRAME.lip.height / 2, b.position[2] + b.size[2] / 2 + 0.01] as V3,
    size: [b.size[0], SHELF_FRAME.lip.height, SHELF_FRAME.lip.depth] as V3,
  }));
  return open ? { posts: [], cap: null, lips } : { posts, cap, lips };
}

/** Index of the stack whose board centre is nearest `exit` ([x, z] in the same template coordinates), or -1. */
export function exitStackIndex(stacks: readonly (readonly ShelfBoard[])[], exit: readonly [number, number]): number {
  let best = -1;
  let bestDistance = Infinity;
  stacks.forEach((boards, i) => {
    const [x, , z] = boards[0].position;
    const distance = Math.hypot(x - exit[0], z - exit[1]);
    if (distance < bestDistance) {
      best = i;
      bestDistance = distance;
    }
  });
  return best;
}
