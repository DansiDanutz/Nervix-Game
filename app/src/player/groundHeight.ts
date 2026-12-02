/**
 * Walkable stair and landing elevations (metres, runtime Y-up frame) for the arrival plaza and the
 * OpenPlayers Casino salon, plus the canted east casino portal door anchor.
 *
 * Geometry mirrors the Blender builders verbatim:
 *   - Main casino front stairs & landing: blender/scripts/openpoker_entry.py (FACADE_OFFSET y = 8.5)
 *   - West casino perron return stair:    blender/scripts/arrival_casino.py (_perron_side)
 *   - East canted casino portal stair:    blender/scripts/arrival_casino_portal.py (ORIGIN 7.8, 6.6; yaw 45 deg)
 *   - Salon imperial grand staircase:     blender/scripts/openpoker_stair.py (salon-local)
 *
 * Pure (no Three.js imports): unit-tested with Node type stripping.
 */
import type { Anchor } from "../scene/slice";

const SQRT1_2 = Math.SQRT1_2;
const clamp01 = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t);

/** Canted east casino portal door (runtime x, z, yaw facing outward toward the spawn street). */
export const CASINO_EAST_PORTAL_DOOR: Readonly<Required<Anchor> & { readonly y: number }> = Object.freeze({
  x: 9.568,
  z: -8.368,
  y: 0.75,
  yaw: Math.PI / 4,
});

/** Plaza-side landing spot right at the top of the east red-carpet stair (y = 0.75 m). */
export const CASINO_EAST_LANDING = Object.freeze({ x: 9.96, z: -7.98, y: 0.75 });

/** Reach (m) around either casino entrance (main front door or canted east red-carpet portal). */
export const CASINO_ENTRANCE_REACH = 3.0;

/** True when runtime (x, z) is within entrance reach of either the main facade door or the east red-carpet portal. */
export function nearCasinoEntrance(facadeDoor: Anchor, x: number, z: number, reach = CASINO_ENTRANCE_REACH): boolean {
  return (
    Math.hypot(x - facadeDoor.x, z - facadeDoor.z) <= reach ||
    Math.hypot(x - CASINO_EAST_PORTAL_DOOR.x, z - CASINO_EAST_PORTAL_DOOR.z) <= reach
  );
}

/**
 * Walkable elevation in the arrival plaza at runtime (x, z).
 * Returns the highest walkable stair/landing surface covering (x, z), or 0 on flat paving.
 */
export function plazaGroundY(x: number, z: number): number {
  let y = 0;

  // 1. Main casino front grand stair, landing and doorway threshold (runtime z = -by).
  if (Math.abs(x) <= 1.35 && z >= -9.85 && z <= -8.5) {
    y = Math.max(y, 0.6);
  }
  if (Math.abs(x) <= 3.9 && z >= -8.5 && z <= -7.0) {
    y = Math.max(y, 0.6);
  } else if (Math.abs(x) <= 3.76 && z > -7.0 && z <= -5.98) {
    y = Math.max(y, 0.6 * clamp01((-5.98 - z) / (7.0 - 5.98)));
  }

  // 2. West casino perron landing and return flight descending along -x.
  if (x >= -4.4 && x <= -1.45 && z >= -7.3 && z <= -5.8) {
    y = Math.max(y, 0.6);
  } else if (x >= -4.4 && x <= -3.1 && z > -5.8 && z <= -4.6) {
    y = Math.max(y, 0.6);
  } else if (x >= -6.65 && x < -4.4 && z >= -7.3 && z <= -4.6) {
    y = Math.max(y, 0.6 * clamp01((x + 6.65) / 2.25));
  }

  // 3. Canted east casino portal: 5 red-carpet steps (rise 0.15, run 0.42) up to a 0.75 m landing.
  const dx = x - 7.8;
  const dy = -z - 6.6;
  const u = (dx + dy) * SQRT1_2;
  const v = (dx - dy) * SQRT1_2;
  if (u >= 0.15 && u <= 4.85 && v >= -0.15 && v <= 2.58) {
    if (v <= 0.9) y = Math.max(y, 0.75);
    else y = Math.max(y, 0.75 * clamp01((2.58 - v) / (2.58 - 0.9)));
  }

  return y;
}

/**
 * Walkable elevation inside the OpenPlayers Casino salon (salon-local runtime frame: z = -by).
 * Covers the imperial central flight (0 -> 2.1 m), half landing (2.1 m), side flights (2.1 -> 4.2 m)
 * and upper gallery floor (4.2 m).
 */
export function salonGroundY(x: number, z: number): number {
  let y = 0;
  // Central flight with flared bottom curtail steps (Blender y -1.0..1.6 -> runtime z -1.6..1.0).
  const centralHalf = z > 0.2 ? 2.5 : 1.85;
  if (Math.abs(x) <= centralHalf && z >= -1.6 && z <= 1.25) {
    y = Math.max(y, 2.1 * clamp01((1.0 - z) / 2.6));
  }
  // Half landing (Blender y 1.6..3.0 -> runtime z -3.0..-1.6).
  if (Math.abs(x) <= 3.45 && z >= -3.0 && z < -1.6) {
    y = Math.max(y, 2.1);
  }
  // Left & right side flights up to the gallery (Blender |x| 1.9..3.4, y 3.0..5.5 -> z -5.5..-3.0).
  const ax = Math.abs(x);
  if (ax >= 1.85 && ax <= 3.45 && z >= -5.5 && z < -3.0) {
    y = Math.max(y, 2.1 + 2.1 * clamp01((-3.0 - z) / 2.5));
  }
  // Upper gallery floor (Blender |x| <= 5.5, y 5.5..9.0 -> runtime z -9.0..-5.5).
  if (ax <= 5.55 && z >= -9.0 && z < -5.5) {
    y = Math.max(y, 4.2);
  }
  return y;
}

/** Walkable floor/stair height (m) for any place kind. */
export function groundYAt(kind: "plaza" | "venue" | "house", x: number, z: number): number {
  if (kind === "plaza") return plazaGroundY(x, z);
  if (kind === "venue") return salonGroundY(x, z);
  return 0;
}

/** Smoothly ease current avatar Y toward target ground Y so steps climb cleanly without snaps. */
export function easeGroundY(current: number, target: number, delta: number, reducedMotion: boolean): number {
  if (!Number.isFinite(current) || reducedMotion || delta <= 0) return target;
  const k = 1 - Math.exp(-22 * delta);
  const next = current + (target - current) * k;
  return Math.abs(target - next) < 1e-4 ? target : next;
}
