import type { Box, Pt } from "./walk";

const CELL = 0.5;
const PAD = 0.6; // player radius and a little room
const STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

const blocked = (p: Pt, boxes: readonly Box[]) => boxes.some((b) => p.x > b.minX - PAD && p.x < b.maxX + PAD && p.z > b.minZ - PAD && p.z < b.maxZ + PAD);

function clear(a: Pt, b: Pt, boxes: readonly Box[]) {
  const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.2);
  for (let i = 1; i <= n; i++) if (blocked({ x: a.x + ((b.x - a.x) * i) / n, z: a.z + ((b.z - a.z) * i) / n }, boxes)) return false;
  return true;
}

/** The fewest straight legs of a shortest grid path; for squares made of many small boxes (planRoute stops at a few). */
export function gridRoute(from: Pt, to: Pt, boxes: readonly Box[], bounds: Box): Pt[] {
  const at = (i: number, j: number): Pt => ({ x: from.x + i * CELL, z: from.z + j * CELL });
  const key = (i: number, j: number) => `${i},${j}`;
  const came = new Map<string, [number, number] | null>([[key(0, 0), null]]);
  const queue: [number, number][] = [[0, 0]];
  for (let head = 0; head < queue.length; head++) {
    const [i, j] = queue[head];
    if (Math.hypot(at(i, j).x - to.x, at(i, j).z - to.z) < CELL) {
      const path: Pt[] = [to];
      for (let c: [number, number] | null = [i, j]; c; c = came.get(key(...c)) ?? null) path.unshift(at(...c));
      const legs: Pt[] = [];
      for (let k = 0; k < path.length - 1;) {
        let far = path.length - 1;
        while (far > k + 1 && !clear(path[k], path[far], boxes)) far--;
        legs.push(path[far]);
        k = far;
      }
      return legs;
    }
    for (const [di, dj] of STEPS) {
      const p = at(i + di, j + dj);
      const inside = p.x > bounds.minX && p.x < bounds.maxX && p.z > bounds.minZ && p.z < bounds.maxZ;
      if (!inside || came.has(key(i + di, j + dj)) || blocked(p, boxes)) continue;
      came.set(key(i + di, j + dj), [i, j]);
      queue.push([i + di, j + dj]);
    }
  }
  throw new Error(`no way from (${from.x}, ${from.z}) to (${to.x}, ${to.z})`);
}
