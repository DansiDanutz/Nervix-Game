/** Pure third-person camera and movement maths, shared by the controller and tests. */

export interface Vec2 {
  x: number;
  z: number;
}

export interface Look {
  yaw: number;
  pitch: number;
}

export interface Box {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Top of the obstacle (m, manifest top_y); absent = a full-height wall. Only the camera boom reads it. */
  topY?: number;
}

export const PITCH_LIMITS = Object.freeze({ min: -0.15, max: 0.9 });

/** Camera position relative to the player. yaw 0 = camera on +z looking toward -z. */
export function cameraOffset(yaw: number, pitch: number, distance: number): Vec2 & { y: number } {
  const flat = Math.cos(pitch) * distance;
  return { x: Math.sin(yaw) * flat, y: Math.sin(pitch) * distance, z: Math.cos(yaw) * flat };
}

export interface ViewRig {
  /** Camera distance behind the player (m). */
  distance: number;
  /** Camera elevation angle (rad) around the player. */
  pitch: number;
  /** Eye height the camera orbits and looks at (m). */
  eye: number;
  /** Sideways camera shift to screen-right (m): keeps the avatar off the centre of the view. */
  shoulder: number;
  /** How far ahead of the player the camera looks (m). */
  lookAhead: number;
  /** Look target sits this far below eye height (m): a level, slightly lowered gaze. */
  lookDrop: number;
}

/**
 * Pedestrian third-person framing for the 1.8 m figure. Exterior: eye level ~2 m, level gaze, camera
 * behind the player and shifted 1.3 m to screen-right so the avatar sits in the
 * lower-left of the frame and what the player faces (the fountain on arrival)
 * stays in the horizontal centre.
 */
export const VIEW: Readonly<Record<"exterior" | "interior", Readonly<ViewRig>>> = Object.freeze({
  exterior: Object.freeze({ distance: 3.0, pitch: 0.12, eye: 1.62, shoulder: 1.3, lookAhead: 6, lookDrop: 0.1 }),
  // Indoors the boom is raised and pulled back for the 1.8 m figure (head 0.6 m under the eye), so
  // it stays in the lower left at about a third of the frame and the shelves and the middle of the
  // room stay in view (cameraRig.test.ts). Walls still pull it in (pulledInCamera).
  interior: Object.freeze({ distance: 3.6, pitch: 0.05, eye: 2.4, shoulder: 0.65, lookAhead: 6, lookDrop: 0.1 }),
});

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Where the camera sits and what it looks at, for a player at `at` (standing at `groundY`) with `look`. */
export function thirdPersonFrame(at: Vec2, look: Look, view: ViewRig, groundY = 0): { camera: Vec3; target: Vec3 } {
  const offset = cameraOffset(look.yaw, look.pitch, view.distance);
  const right = moveVector(0, 1, look.yaw);
  const ahead = cameraOffset(look.yaw, 0, -view.lookAhead);
  return {
    camera: {
      x: at.x + offset.x + right.x * view.shoulder,
      y: groundY + view.eye + offset.y,
      z: at.z + offset.z + right.z * view.shoulder,
    },
    // Parallel to the player's facing, past the shoulder, so the gaze stays straight ahead.
    target: {
      x: at.x + ahead.x + right.x * view.shoulder,
      y: groundY + view.eye - view.lookDrop,
      z: at.z + ahead.z + right.z * view.shoulder,
    },
  };
}

/** Unit ground vector for forward/strafe input, relative to the camera yaw. */
export function moveVector(forward: number, strafe: number, yaw: number): Vec2 {
  if (forward === 0 && strafe === 0) return { x: 0, z: 0 };
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  // Screen-right is forward rotated -90 degrees about +y.
  const x = fx * forward + -fz * strafe;
  const z = fz * forward + fx * strafe;
  const len = Math.hypot(x, z);
  return { x: x / len, z: z / len };
}

/** Mouse delta (px) to a new look. Dragging right turns right. */
export function applyLook(look: Look, dx: number, dy: number, sensitivity: number): Look {
  const pitch = Math.min(PITCH_LIMITS.max, Math.max(PITCH_LIMITS.min, look.pitch + dy * sensitivity));
  return { yaw: look.yaw - dx * sensitivity, pitch };
}

function hits(p: Vec2, box: Box, radius: number) {
  return p.x > box.minX - radius && p.x < box.maxX + radius && p.z > box.minZ - radius && p.z < box.maxZ + radius;
}

function clampTo(p: Vec2, bounds: number | Box, radius: number): Vec2 {
  const b = typeof bounds === "number" ? { minX: -bounds, maxX: bounds, minZ: -bounds, maxZ: bounds } : bounds;
  return {
    x: Math.min(b.maxX - radius, Math.max(b.minX + radius, p.x)),
    z: Math.min(b.maxZ - radius, Math.max(b.minZ + radius, p.z)),
  };
}

/** How far along x a move from `p` to `toX` gets before touching a box (expanded by radius). */
function sweepX(p: Vec2, toX: number, obstacles: readonly Box[], radius: number): number {
  let x = toX;
  for (const b of obstacles) {
    if (hits(p, b, radius) || p.z <= b.minZ - radius || p.z >= b.maxZ + radius) continue;
    if (toX > p.x && b.minX - radius >= p.x) x = Math.min(x, b.minX - radius);
    if (toX < p.x && b.maxX + radius <= p.x) x = Math.max(x, b.maxX + radius);
  }
  return x;
}

const swapped = (p: Vec2): Vec2 => ({ x: p.z, z: p.x });
const swappedBox = (b: Box): Box => ({ minX: b.minZ, maxX: b.maxZ, minZ: b.minX, maxZ: b.maxX });

/**
 * Axis-separated collision that moves each axis up to the contact (the larger component first),
 * so the player slides along walls and stops flush against them instead of short of them: an
 * axis move that would end inside a box used to be dropped whole, which made the player creep
 * against a face (0 / 0.3 / 0 m/s frames). A box the player already overlaps is ignored.
 */
export function resolveMove(from: Vec2, to: Vec2, obstacles: Box[], radius: number, bounds: number | Box): Vec2 {
  const target = clampTo(to, bounds, typeof bounds === "number" ? 0 : radius);
  const flipped = obstacles.map(swappedBox);
  const moveX = (p: Vec2): Vec2 => ({ x: sweepX(p, target.x, obstacles, radius), z: p.z });
  const moveZ = (p: Vec2): Vec2 => swapped({ x: sweepX(swapped(p), target.z, flipped, radius), z: p.x });
  const xFirst = Math.abs(target.x - from.x) >= Math.abs(target.z - from.z);
  return xFirst ? moveZ(moveX(from)) : moveX(moveZ(from));
}

/* ---- CT5: camera pull-in against walls ------------------------------------
 * The camera boom runs from the eye pivot (player position at eye height) to
 * the unobstructed third-person camera. The scene casts that ray (a three.js
 * Raycaster against wall meshes, or rayBoxDistance against the collision
 * boxes) and hands the hit distance back; everything below is pure.
 */

export const CAMERA_COLLISION = Object.freeze({
  /** Stop this far in front of the wall face (m), so the near plane never clips it. */
  margin: 0.2,
  /** Never closer to the eye pivot than this (m): the avatar stays readable. */
  minDistance: 0.6,
  /** Ease-out rate (1/s) when the wall is gone. */
  easeOutRate: 4,
  /** Ease-in rate (1/s) toward a wall the pivot is about to bring onto the boom (anticipated). */
  pullInRate: 12,
  /** Look this far ahead along the pivot's velocity (s) for walls about to cross the boom. */
  anticipateS: 0.35,
});

export interface BoomRay {
  readonly origin: Vec3;
  /** Unit vector from the eye pivot toward the camera. */
  readonly direction: Vec3;
  /** Unobstructed boom length (m). */
  readonly length: number;
}

const pivotOf = (at: Vec2, view: ViewRig, groundY = 0): Vec3 => ({ x: at.x, y: groundY + view.eye, z: at.z });

/** The ray the scene casts to find the first wall between the eye and the camera. */
export function boomRay(at: Vec2, look: Look, view: ViewRig, groundY = 0): BoomRay {
  const origin = pivotOf(at, view, groundY);
  const { camera } = thirdPersonFrame(at, look, view, groundY);
  const d = { x: camera.x - origin.x, y: camera.y - origin.y, z: camera.z - origin.z };
  const length = Math.hypot(d.x, d.y, d.z);
  const direction = length > 0 ? { x: d.x / length, y: d.y / length, z: d.z / length } : { x: 0, y: 0, z: 1 };
  return Object.freeze({ origin: Object.freeze(origin), direction: Object.freeze(direction), length });
}

/** Boom length for a wall hit at `hit` metres along the ray (null: nothing hit). */
export function pullInDistance(desired: number, hit: number | null): number {
  if (hit === null || !Number.isFinite(hit) || hit - CAMERA_COLLISION.margin >= desired) return desired;
  const floor = Math.min(desired, CAMERA_COLLISION.minDistance);
  return Math.max(floor, hit - CAMERA_COLLISION.margin);
}

/**
 * Next boom length when walls ahead are anticipated: ease in toward `soft` (the boom a wall about
 * to cross it will allow) at pullInRate, ease out as easeBoom does, and never exceed `hard` (the
 * wall on the boom now): a wall is never in view. The first frame and reduced motion take `hard`.
 */
export function anticipateBoom(current: number, hard: number, soft: number, delta: number, reducedMotion: boolean): number {
  if (!Number.isFinite(current) || reducedMotion) return hard;
  const target = Math.min(hard, soft);
  const eased = target < current
    ? current + (target - current) * (1 - Math.exp(-CAMERA_COLLISION.pullInRate * Math.max(0, delta)))
    : easeBoom(current, target, delta, reducedMotion);
  return Math.min(hard, eased);
}

/** Next boom length: pull in at once (no frame with a wall in view), ease back out; reduced motion snaps. */
export function easeBoom(current: number, target: number, delta: number, reducedMotion: boolean): number {
  if (!Number.isFinite(current) || target <= current || reducedMotion) return target;
  const k = 1 - Math.exp(-CAMERA_COLLISION.easeOutRate * Math.max(0, delta));
  return Math.min(target, current + (target - current) * k);
}

/** The third-person frame with the camera slid in along the boom to `boom` metres (never longer than the rig). */
export function frameAtBoom(at: Vec2, look: Look, view: ViewRig, boom: number, groundY = 0): { camera: Vec3; target: Vec3 } {
  const full = thirdPersonFrame(at, look, view, groundY);
  const ray = boomRay(at, look, view, groundY);
  if (!(boom < ray.length)) return full;
  const d = Math.max(0, boom);
  const { origin: o, direction: u } = ray;
  return { camera: { x: o.x + u.x * d, y: o.y + u.y * d, z: o.z + u.z * d }, target: full.target };
}

/**
 * Entry distance of a ray into one box, or null. The box spans its ground footprint and, in height,
 * everything below its topY (absent: full height). So a box whose top is below the boom ray where the
 * ray crosses it is passed over; a falling ray may enter through the top instead of a side.
 */
function slabEntry(origin: Vec3, dir: Vec3, box: Box): number | null {
  let near = -Infinity;
  let far = Infinity;
  const top = box.topY ?? Infinity;
  const slabs = [[origin.x, dir.x, box.minX, box.maxX], [origin.z, dir.z, box.minZ, box.maxZ], [origin.y, dir.y, -Infinity, top]] as const;
  for (const [o, d, lo, hi] of slabs) {
    if (d === 0) {
      if (o <= lo || o >= hi) return null;
      continue;
    }
    const t1 = (lo - o) / d;
    const t2 = (hi - o) / d;
    near = Math.max(near, Math.min(t1, t2));
    far = Math.min(far, Math.max(t1, t2));
  }
  // near < 0: the pivot is inside this box (it cannot be, the player is kept out); ignore it.
  return near >= 0 && near <= far ? near : null;
}

/** Nearest blocking hit along the boom against the collision boxes (tops honoured), in metres along the 3D ray, or null. */
export function rayBoxDistance(origin: Vec3, direction: Vec3, length: number, boxes: readonly Box[]): number | null {
  let best: number | null = null;
  for (const box of boxes) {
    const t = slabEntry(origin, direction, box);
    if (t !== null && t <= length && (best === null || t < best)) best = t;
  }
  return best;
}

/** Thickness of the virtual walls around a room's bounds (m); only their inner faces matter. */
const ROOM_WALL_THICKNESS = 1;

/** Four full-height wall boxes just outside `bounds`, for the boom ray inside a walled room. */
export function roomWalls(bounds: Box, thickness = ROOM_WALL_THICKNESS): readonly Box[] {
  const { minX, maxX, minZ, maxZ } = bounds;
  const t = thickness;
  return Object.freeze([
    { minX: maxX, maxX: maxX + t, minZ: minZ - t, maxZ: maxZ + t },
    { minX: minX - t, maxX: minX, minZ: minZ - t, maxZ: maxZ + t },
    { minX: minX - t, maxX: maxX + t, minZ: maxZ, maxZ: maxZ + t },
    { minX: minX - t, maxX: maxX + t, minZ: minZ - t, maxZ: minZ },
  ].map((b) => Object.freeze(b)));
}

export interface CameraStepInput {
  readonly at: Vec2;
  readonly look: Look;
  readonly view: ViewRig;
  /** Collision boxes and room walls the boom must not pass through. */
  readonly blockers: readonly Box[];
  /** Last frame's boom length (NaN before the first frame). */
  readonly boom: number;
  readonly delta: number;
  readonly reducedMotion: boolean;
  /** Pivot velocity (m/s): walls it is about to bring onto the boom pull it in early and smoothly. */
  readonly velocity?: Vec2;
  /** Walkable floor/stair height under the player (m, default 0). */
  readonly groundY?: number;
}

export interface CameraStep {
  readonly camera: Vec3;
  readonly target: Vec3;
  readonly boom: number;
  readonly pulledIn: boolean;
}

/**
 * One controller frame of the CT5 camera around the (smoothed, cameraFollow.ts) pivot `at`: pull in
 * against blockers, ease back out. The camera is placed exactly on the boom; there is no position
 * lerp, so a pull-in only shortens the boom and never snaps across a follow gap.
 */
export function pulledInCamera(input: CameraStepInput): CameraStep {
  const { at, look, view, blockers, delta, reducedMotion, velocity, groundY = 0 } = input;
  const boomFor = (p: Vec2) => {
    const ray = boomRay(p, look, view, groundY);
    return pullInDistance(ray.length, rayBoxDistance(ray.origin, ray.direction, ray.length, blockers));
  };
  const ray = boomRay(at, look, view, groundY);
  const hard = boomFor(at);
  const ahead = velocity ? { x: at.x + velocity.x * CAMERA_COLLISION.anticipateS, z: at.z + velocity.z * CAMERA_COLLISION.anticipateS } : at;
  const soft = velocity && (velocity.x !== 0 || velocity.z !== 0) ? boomFor(ahead) : hard;
  const boom = anticipateBoom(input.boom, hard, soft, delta, reducedMotion);
  const frame = frameAtBoom(at, look, view, boom, groundY);
  const pulledIn = boom < ray.length - 1e-3;
  return Object.freeze({ camera: frame.camera, target: frame.target, boom, pulledIn });
}
