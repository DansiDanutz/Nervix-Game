/**
 * Where the player stands and looks, for the shell (W6, the compass strip). The player controller
 * offers its pose every frame; the store keeps one at most about ten times a second and only when
 * it changed, so a subscriber re-renders at a calm rate and not at all while the player stands
 * still. playerState.ts stays the per-frame state the scene reads; this is the slow copy React may
 * subscribe to. Pure apart from the module store (node --test).
 */
export type PlayerPose = Readonly<{ x: number; z: number; yaw: number }>;

/** The least time between two kept poses: about ten a second. */
export const POSE_INTERVAL_MS = 100;

export interface PoseStore {
  /** The last kept pose, or null before the first frame. */
  get: () => PlayerPose | null;
  /** Offer the current pose (district x and z, look yaw in radians) at time `nowMs`. */
  write: (x: number, z: number, yaw: number, nowMs: number) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createPoseStore(intervalMs: number = POSE_INTERVAL_MS): PoseStore {
  let value: PlayerPose | null = null;
  let keptAt = Number.NEGATIVE_INFINITY;
  let listeners: ReadonlyArray<() => void> = [];
  return Object.freeze({
    get: () => value,
    write: (x: number, z: number, yaw: number, nowMs: number) => {
      if (nowMs - keptAt < intervalMs) return;
      if (value && value.x === x && value.z === z && value.yaw === yaw) return;
      if (![x, z, yaw].every(Number.isFinite)) return;
      value = Object.freeze({ x, z, yaw });
      keptAt = nowMs;
      listeners.forEach((l) => l());
    },
    subscribe: (listener: () => void) => {
      listeners = [...listeners, listener];
      return () => {
        listeners = listeners.filter((l) => l !== listener);
      };
    },
  });
}

/** The one pose store for the running client: written by PlayerController, read by the compass strip. */
export const playerPose = createPoseStore();
