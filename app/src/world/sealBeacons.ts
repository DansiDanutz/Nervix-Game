/**
 * Seal beacons (W1 follow-up): the golden seal that hovers at a landmark while its seal can be
 * recovered there. The quest decides which landmark that is (the marker's `wanted` flag, set from
 * questFlow.sealAt in App.tsx); this module only says where the beacon floats and how it moves.
 * Nothing shows on arrival: a new quest has no seal to recover yet. Pure (node --test).
 */
import type { Marker } from "../scene/marker";

/** Height of the seal's centre above the ground: over a figure's head, under an arcade vault. */
export const BEACON_HEIGHT_M = 2.3;
/** The seal's radius and thickness: a medallion a hand could hold, readable from across the square. */
export const BEACON_RADIUS_M = 0.3;
export const BEACON_THICKNESS_M = 0.05;
/** It rises and falls by this much, once every BOB_PERIOD_S, and turns once every SPIN_PERIOD_S. */
export const BOB_AMPLITUDE_M = 0.08;
export const BOB_PERIOD_S = 2.8;
export const SPIN_PERIOD_S = 6;

/** How far in front of the landmark's face the seal hangs: clear of piers, steps and awnings. */
export const BEACON_STANDOFF_M = 0.6;

export type BeaconSpot = Readonly<{ seal: string; landmark: string; x: number; z: number }>;

/**
 * Where a landmark's seal hangs: in front of the middle of its long side, on the side that faces
 * `toward` (the fountain). A landmark is a building front, and the middle of its footprint is
 * inside it: under the arcade the seal would hide behind the piers. A marker with no footprint
 * keeps its own point.
 */
function inFrontOf(m: Marker, toward: Readonly<{ x: number; z: number }>): { x: number; z: number } {
  const f = m.footprint;
  if (!f) return { x: m.position[0], z: m.position[2] };
  const cx = (f.minX + f.maxX) / 2;
  const cz = (f.minZ + f.maxZ) / 2;
  if (f.maxX - f.minX >= f.maxZ - f.minZ) {
    return { x: cx, z: toward.z < cz ? f.minZ - BEACON_STANDOFF_M : f.maxZ + BEACON_STANDOFF_M };
  }
  return { x: toward.x < cx ? f.minX - BEACON_STANDOFF_M : f.maxX + BEACON_STANDOFF_M, z: cz };
}

/** One beacon per landmark where a seal waits right now, in front of the landmark, facing `toward`. */
export function beaconSpots(markers: readonly Marker[], toward: Readonly<{ x: number; z: number }>): readonly BeaconSpot[] {
  return markers.flatMap((m) => (m.wanted && m.seal ? [Object.freeze({ seal: m.seal, landmark: m.id, ...inFrontOf(m, toward) })] : []));
}

export type BeaconPose = Readonly<{ y: number; yaw: number }>;

/** Where the seal is `t` seconds in: its height and its turn. With `still` (reduced motion) it hangs in place. */
export function beaconPose(t: number, still = false): BeaconPose {
  if (still) return { y: BEACON_HEIGHT_M, yaw: 0 };
  const turn = 2 * Math.PI;
  return {
    y: BEACON_HEIGHT_M + BOB_AMPLITUDE_M * Math.sin((t / BOB_PERIOD_S) * turn),
    yaw: ((t / SPIN_PERIOD_S) * turn) % turn,
  };
}

/** The scene object's name for a seal's beacon (read by the E2E through the DEV scene hook). */
export const beaconName = (seal: string) => `seal-beacon:${seal}`;
