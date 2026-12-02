/** A named point of interest the player can stand near (Hud prompt, GuidePanel list, seal collection). */
export interface Marker {
  id: string;
  kind: string | null;
  slot: string | null;
  /** Runtime frame (x, y, z), y up: the marker's centre. */
  position: [number, number, number];
  /** The ground the marker covers (W1 landmarks); absent = just the point. */
  footprint?: Readonly<{ minX: number; maxX: number; minZ: number; maxZ: number }>;
  /** The Lost Seals seal recovered here, if any (server/src/quests.mjs). */
  seal?: string;
  /** Something can be done here right now (a seal waits): preferred over a nearer marker in reach. */
  wanted?: boolean;
}

/**
 * Ground distance from (x, z) to a marker: to its footprint when it has one (0 inside it), else to
 * its point. A café terrace or an arcade is "near" along its whole length, not only at its centre.
 */
export function distanceToMarker(m: Marker, x: number, z: number): number {
  const f = m.footprint;
  if (!f) return Math.hypot(m.position[0] - x, m.position[2] - z);
  const dx = Math.max(f.minX - x, 0, x - f.maxX);
  const dz = Math.max(f.minZ - z, 0, z - f.maxZ);
  return Math.hypot(dx, dz);
}

/**
 * The marker the player is standing at: the nearest within `reach`, except that one where
 * something waits (`wanted`) wins over a nearer one. Landmarks sit side by side (the café terrace
 * is two steps from the fountain's rim), and the one with a seal to recover must not lose the
 * prompt to its neighbour by a few centimetres. Null when nothing is in reach.
 */
export function nearestMarker(markers: readonly Marker[], x: number, z: number, reach: number): Marker | null {
  const inReach = markers
    .map((marker) => ({ marker, distance: distanceToMarker(marker, x, z) }))
    .filter((m) => m.distance < reach);
  const pool = inReach.some((m) => m.marker.wanted) ? inReach.filter((m) => m.marker.wanted) : inReach;
  return pool.reduce<{ marker: Marker; distance: number } | null>((best, m) => (best === null || m.distance < best.distance ? m : best), null)?.marker ?? null;
}
