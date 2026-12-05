/**
 * Pure Click-to-Move steering, stuck detection, hit classification and canvas-click binding.
 * Zero Three.js or DOM runtime dependencies so every rule is unit-tested under plain `node --test`.
 */
import type { Box, Vec2 } from "./cameraRig";
import type { Drive } from "../input/movement";

/** Distance (m) within which the player has arrived at the clicked point and walking stops. */
export const CLICK_ARRIVAL_RADIUS = 0.35;
/** Simulated seconds over which net progress is measured before declaring the path blocked. */
export const CLICK_STUCK_WINDOW_S = 0.45;
/** Minimum displacement (m) required over CLICK_STUCK_WINDOW_S to keep walking. */
export const CLICK_STUCK_MIN_PROGRESS_M = 0.12;
/** Pointer travel (px) above which a press-release is a look-drag, not a walk click (matches clickGuard.ts). */
export const CLICK_MAX_TRAVEL_PX = 6;
/** Scene object name for the active destination ground ring (always ignored by raycasts). */
export const CLICK_WALK_RING_NAME = "click_walk_ring";
/** Vertical offset (m) above walkable ground for the destination ring. */
export const CLICK_WALK_RING_LIFT = 0.04;

export interface ClickWalkTarget {
  readonly x: number;
  readonly z: number;
}

export interface ClickWalkState {
  readonly target: ClickWalkTarget;
  /** Player position at the start of the current stuck-detection window. */
  readonly anchor: Readonly<Vec2>;
  /** Distance from anchor to target at the start of the current stuck-detection window. */
  readonly anchorDist: number;
  /** Accumulated simulated seconds since the last stuck-detection checkpoint. */
  readonly elapsed: number;
}

export interface ClickWalkOptions {
  readonly arrivalRadius?: number;
  readonly stuckWindowS?: number;
  readonly minProgressM?: number;
  readonly radius?: number;
}

export interface ClickWalkStep {
  readonly active: boolean;
  readonly state: ClickWalkState | null;
  /** Desired horizontal velocity (m/s) fed into PlayerController's travelStep pipeline. */
  readonly velocity: Readonly<Vec2>;
  /** Desired displacement for this step (m), equal to velocity * dt. */
  readonly dx: number;
  readonly dz: number;
  /** Facing angle toward target (rad; 0 faces +z, matching LocalAvatar / SkinnedAvatar), or null when idle. */
  readonly heading: number | null;
  readonly arrived: boolean;
  readonly stuck: boolean;
}

export interface ClickWalkCancelInput {
  readonly drive: Pick<Drive, "forward" | "strafe">;
  readonly locked?: boolean;
  readonly seated?: unknown;
  readonly held?: boolean;
  /** A text field holds the keyboard (the chat after T): typing never moves the avatar. */
  readonly typing?: boolean;
}

export interface HitObjectLike {
  readonly name?: string;
  readonly visible?: boolean;
  readonly renderOrder?: number;
  readonly userData?: Record<string, unknown>;
  readonly parent?: HitObjectLike | null;
  readonly __r3f?: {
    readonly handlers?: Record<string, unknown>;
  };
}

export interface RaycastHitLike {
  readonly object: HitObjectLike;
  readonly point: { readonly x: number; readonly y: number; readonly z: number };
}

export type ClickWalkHitResult =
  | { readonly kind: "interactive" }
  | { readonly kind: "point"; readonly x: number; readonly z: number }
  | { readonly kind: "miss" };

const ZERO_VEL: Readonly<Vec2> = Object.freeze({ x: 0, z: 0 });
const DEFAULT_PLAYER_RADIUS = 0.35;

const clampAxis = (v: number, lo: number, hi: number) => (lo <= hi ? Math.min(hi, Math.max(lo, v)) : (lo + hi) / 2);

/** Clamps a clicked world point inside walkable bounds, matching cameraRig.ts resolveMove. */
export function clampClickTarget(point: Vec2, bounds: number | Box, radius = DEFAULT_PLAYER_RADIUS): ClickWalkTarget {
  const b = typeof bounds === "number" ? { minX: -bounds, maxX: bounds, minZ: -bounds, maxZ: bounds } : bounds;
  const margin = typeof bounds === "number" ? 0 : Math.max(0, radius);
  return Object.freeze({
    x: clampAxis(point.x, b.minX + margin, b.maxX - margin),
    z: clampAxis(point.z, b.minZ + margin, b.maxZ - margin),
  });
}

/** Starts a new click-walk toward `rawTarget` (clamped inside `bounds`), or returns null if invalid/already there. */
export function startClickWalk(
  from: Vec2,
  rawTarget: Vec2,
  bounds: number | Box,
  opts: ClickWalkOptions = {},
): ClickWalkState | null {
  if (![from.x, from.z, rawTarget.x, rawTarget.z].every(Number.isFinite)) return null;
  const arrivalRadius = opts.arrivalRadius ?? CLICK_ARRIVAL_RADIUS;
  const target = clampClickTarget(rawTarget, bounds, opts.radius ?? DEFAULT_PLAYER_RADIUS);
  const dist = Math.hypot(target.x - from.x, target.z - from.z);
  if (dist <= arrivalRadius) return null;
  return Object.freeze({
    target,
    anchor: Object.freeze({ x: from.x, z: from.z }),
    anchorDist: dist,
    elapsed: 0,
  });
}

/** True whenever manual movement input, seating/lock, world-hold or a focused text field must cancel an active click-walk. */
export function shouldCancelClickWalk(input: ClickWalkCancelInput): boolean {
  return Boolean(
    input.drive.forward !== 0 ||
      input.drive.strafe !== 0 ||
      input.locked ||
      input.seated ||
      input.held ||
      input.typing,
  );
}

function idleStep(arrived: boolean, stuck: boolean): ClickWalkStep {
  return Object.freeze({
    active: false,
    state: null,
    velocity: ZERO_VEL,
    dx: 0,
    dz: 0,
    heading: null,
    arrived,
    stuck,
  });
}

/**
 * Advances click-to-move steering by `dt` seconds from current position `pos`.
 * Clears cleanly on arrival (<= arrivalRadius) or when blocked (insufficient progress over stuckWindowS).
 */
export function stepClickWalk(
  state: ClickWalkState | null,
  pos: Vec2,
  bounds: number | Box,
  dt: number,
  walkSpeed: number,
  opts: ClickWalkOptions = {},
): ClickWalkStep {
  if (!state || ![pos.x, pos.z, walkSpeed].every(Number.isFinite) || walkSpeed <= 0) {
    return idleStep(false, false);
  }
  const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
  const arrivalRadius = opts.arrivalRadius ?? CLICK_ARRIVAL_RADIUS;
  const stuckWindowS = opts.stuckWindowS ?? CLICK_STUCK_WINDOW_S;
  const minProgressM = opts.minProgressM ?? CLICK_STUCK_MIN_PROGRESS_M;

  const target = clampClickTarget(state.target, bounds, opts.radius ?? DEFAULT_PLAYER_RADIUS);
  const toX = target.x - pos.x;
  const toZ = target.z - pos.z;
  const dist = Math.hypot(toX, toZ);

  if (dist <= arrivalRadius) {
    return idleStep(true, false);
  }

  let anchor = state.anchor;
  let anchorDist = state.anchorDist;
  let elapsed = state.elapsed;

  // Evaluate stuckness only once a full window of simulated movement has already elapsed.
  if (elapsed >= stuckWindowS) {
    const netMoved = Math.hypot(pos.x - anchor.x, pos.z - anchor.z);
    const closer = anchorDist - dist;
    if (netMoved < minProgressM || closer <= 0) {
      return idleStep(false, true);
    }
    anchor = Object.freeze({ x: pos.x, z: pos.z });
    anchorDist = dist;
    elapsed = 0;
  }

  const ux = toX / dist;
  const uz = toZ / dist;
  const speed = safeDt > 0 ? Math.min(walkSpeed, dist / safeDt) : walkSpeed;
  const vx = ux * speed;
  const vz = uz * speed;
  const nextState: ClickWalkState = Object.freeze({
    target,
    anchor,
    anchorDist,
    elapsed: elapsed + safeDt,
  });

  return Object.freeze({
    active: true,
    state: nextState,
    velocity: Object.freeze({ x: vx, z: vz }),
    dx: vx * safeDt,
    dz: vz * safeDt,
    heading: Math.atan2(ux, uz),
    arrived: false,
    stuck: false,
  });
}

/** True when a raycast hit should be skipped (player avatar, click ring, hidden nodes, or SkyDome). */
export function isIgnoredWalkHit(obj: HitObjectLike | null | undefined): boolean {
  let cur: HitObjectLike | null | undefined = obj;
  while (cur) {
    if (cur.visible === false) return true;
    if (cur.name === "player" || cur.name === CLICK_WALK_RING_NAME) return true;
    if (cur.userData?.clickWalkIgnore === true) return true;
    if (cur.renderOrder === -1) return true;
    cur = cur.parent;
  }
  return false;
}

/** True when a raycast hit belongs to an interactive door, product hitbox, or R3F clickable mesh. */
export function isInteractiveHit(obj: HitObjectLike | null | undefined): boolean {
  let cur: HitObjectLike | null | undefined = obj;
  while (cur) {
    const ud = cur.userData;
    if (ud && ud.door !== undefined) return true;
    if (cur.name && (cur.name.startsWith("door_target_") || cur.name.startsWith("product_hit_"))) return true;
    const handlers = cur.__r3f?.handlers;
    if (
      handlers &&
      (typeof handlers.onClick === "function" ||
        typeof handlers.onPointerUp === "function" ||
        typeof handlers.onPointerDown === "function")
    ) {
      return true;
    }
    cur = cur.parent;
  }
  return false;
}

/**
 * Classifies closest-first raycaster intersections:
 * - ignores the player avatar, destination ring, hidden meshes, and sky dome
 * - yields to interactive door/product clicks so they handle the click without starting a walk
 * - otherwise returns the closest valid world point (x, z), or "miss" for plane fallback.
 */
export function classifyClickWalkHits(hits: readonly RaycastHitLike[]): ClickWalkHitResult {
  for (const hit of hits) {
    if (isIgnoredWalkHit(hit.object)) continue;
    if (isInteractiveHit(hit.object)) return Object.freeze({ kind: "interactive" });
    const { x, z } = hit.point;
    if (Number.isFinite(x) && Number.isFinite(z)) {
      return Object.freeze({ kind: "point", x, z });
    }
  }
  return Object.freeze({ kind: "miss" });
}

interface ClickPointerLike {
  readonly clientX: number;
  readonly clientY: number;
  readonly button?: number;
  readonly pointerId?: number;
  readonly isPrimary?: boolean;
  readonly metaKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly altKey?: boolean;
  readonly target?: EventTarget | null;
}

/**
 * Binds deliberate left-click detection on a canvas element `el`:
 * - only primary button (`button === 0`) without modifier keys
 * - cancels if pointer travel exceeds `maxTravelPx` at any point during the press (so orbit drags never walk)
 * - cancels on multi-touch pinches or pointercancel
 * - ignores releases outside `el` (e.g. pointer dragged onto HUD)
 */
export function bindCanvasClick(
  el: EventTarget,
  win: EventTarget,
  onClick: (clientX: number, clientY: number) => void,
  maxTravelPx = CLICK_MAX_TRAVEL_PX,
): () => void {
  let activeId: number | undefined;
  let start: { x: number; y: number } | null = null;
  let dragged = false;
  let pressed: ReadonlySet<number | undefined> = new Set();
  let pinching = false;

  const onDown = (event: Event) => {
    const p = event as unknown as ClickPointerLike;
    pressed = new Set([...(p.isPrimary === true ? [] : pressed), p.pointerId]);
    if (pressed.size > 1) {
      pinching = true;
      start = null;
      activeId = undefined;
      dragged = false;
      return;
    }
    if ((p.button !== undefined && p.button !== 0) || p.metaKey || p.ctrlKey || p.altKey) {
      start = null;
      activeId = undefined;
      return;
    }
    pinching = false;
    activeId = p.pointerId;
    start = { x: p.clientX, y: p.clientY };
    dragged = false;
  };

  const onMove = (event: Event) => {
    const p = event as unknown as ClickPointerLike;
    if (!start || dragged || p.pointerId !== activeId) return;
    if (Math.hypot(p.clientX - start.x, p.clientY - start.y) > maxTravelPx) {
      dragged = true;
    }
  };

  const releasePointer = (id: number | undefined) => {
    if (pressed.has(id)) {
      pressed = new Set([...pressed].filter((k) => k !== id));
      if (pressed.size === 0) pinching = false;
    }
  };

  const onUp = (event: Event) => {
    const p = event as unknown as ClickPointerLike;
    const wasPinch = pinching;
    releasePointer(p.pointerId);
    if (!start || p.pointerId !== activeId) return;
    const origin = start;
    const wasDragged = dragged;
    start = null;
    activeId = undefined;
    dragged = false;
    if (wasDragged || wasPinch) return;
    if (p.button !== undefined && p.button !== 0) return;
    if (p.target !== undefined && p.target !== null && p.target !== el && p.target !== win) return;
    const travel = Math.hypot(p.clientX - origin.x, p.clientY - origin.y);
    if (Number.isFinite(travel) && travel <= maxTravelPx) {
      onClick(p.clientX, p.clientY);
    }
  };

  const onCancel = (event: Event) => {
    const p = event as unknown as ClickPointerLike;
    releasePointer(p.pointerId);
    if (p.pointerId === activeId) {
      start = null;
      activeId = undefined;
      dragged = false;
    }
  };

  el.addEventListener("pointerdown", onDown);
  win.addEventListener("pointermove", onMove);
  win.addEventListener("pointerup", onUp);
  win.addEventListener("pointercancel", onCancel);
  return () => {
    el.removeEventListener("pointerdown", onDown);
    win.removeEventListener("pointermove", onMove);
    win.removeEventListener("pointerup", onUp);
    win.removeEventListener("pointercancel", onCancel);
  };
}
