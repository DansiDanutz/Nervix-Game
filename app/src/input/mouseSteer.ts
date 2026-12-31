/**
 * Mouse steering while walking: with W (or Shift+W) held, moving the cursor turns the player toward
 * the spot it points at. Moving it a little right of where it was turns a little right; the turn
 * then settles (the view centre catches up with the cursor) instead of circling. Only real cursor
 * movement steers: a cursor resting off centre (after a door, the HUD or a drag-look release) walks
 * straight. No pointer lock: the cursor stays visible for doors and the HUD. Drag-look still owns
 * any held button.
 *
 * The state is the pending turn (the gap, in half-widths of the view, + = right) and the last cursor
 * offset it was measured from. The maths is pure; bindMouseSteer reports the aim (the offset, or null
 * when the cursor is not on the world) from DOM events. Tested in mouseSteer.test.ts; the controller
 * integrates it.
 */

/** |offset| up to this (share of the half-width) maps to no heading: small moves near the centre never steer. */
export const DEAD_ZONE = 0.05;
/** The most turn (in half-widths of the view) a cursor move can bank: never past the view edge. */
export const MAX_GAP = 1;
/** Fastest turn (rad/s) at look sensitivity 1, under the Q/R key rate. */
export const MAX_STEER_RATE = 1.6;
/** Time constant (s) of closing the gap: the turn eases out as the view catches up with the cursor. */
export const STEER_TAU = 0.18;
/** A pending turn below this (rad) is done. */
const TURN_EPSILON = 1e-4;

export interface HorizontalRect {
  readonly left: number;
  readonly width: number;
}

export interface SteerState {
  /** The last cursor offset, or null while the cursor is not on the world. */
  readonly prev: number | null;
  /** Turn still to make, in half-widths of the view (+ = right). */
  readonly gap: number;
}

export const NO_STEER: SteerState = Object.freeze({ prev: null, gap: 0 });

/** Cursor x as a share of the canvas half-width from its centre, clamped to [-1, 1]. */
export function steerOffset(clientX: number, rect: HorizontalRect): number {
  if (!(rect.width > 0)) return 0;
  const x = (clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
  return Math.min(1, Math.max(-1, x));
}

/** Half the horizontal field of view (rad) of a camera with vertical `fovDeg` and `aspect`. */
export function halfHorizontalFov(fovDeg: number, aspect: number): number {
  if (!(aspect > 0)) return 0;
  return Math.atan(Math.tan((fovDeg * Math.PI) / 360) * aspect);
}

/** An offset as a heading in half-widths: zero in the dead zone, continuous, ±1 at the edges. */
export function steerHeading(offset: number): number {
  const magnitude = Math.abs(offset);
  if (magnitude <= DEAD_ZONE) return 0;
  return Math.sign(offset) * Math.min(1, (magnitude - DEAD_ZONE) / (1 - DEAD_ZONE));
}

/**
 * A new aim. A move adds the heading the cursor moved by to the gap; the first aim on the world and
 * a rebase (the drag-look release point) only set the reference; null (off the world) clears it all.
 */
export function aimSteer(s: SteerState, aim: number | null, rebase: boolean): SteerState {
  if (aim === null) return NO_STEER;
  if (rebase || s.prev === null) return { prev: aim, gap: s.gap };
  const gap = s.gap + steerHeading(aim) - steerHeading(s.prev);
  return { prev: aim, gap: Math.min(MAX_GAP, Math.max(-MAX_GAP, gap)) };
}

/** The state with no pending turn (same reference when there is none). */
export function withoutGap(s: SteerState): SteerState {
  return s.gap === 0 ? s : { prev: s.prev, gap: 0 };
}

/**
 * An aim applied at the time it happened: when steering is not allowed then (standing, a panel open),
 * the move only updates the reference, so walking on later never replays it.
 */
export function aimSteerAt(s: SteerState, aim: number | null, rebase: boolean, allowed: (aim: number | null) => boolean): SteerState {
  const aimed = aimSteer(s, aim, rebase);
  return allowed(aimed.prev) ? aimed : withoutGap(aimed);
}

export interface SteerFrame {
  /** steerAllowed for this step. */
  readonly allowed: boolean;
  /** halfHorizontalFov of the camera (rad per half-width). */
  readonly halfFov: number;
  readonly sensitivity: number;
  readonly dt: number;
}

/**
 * One step: the turn (rad, + = left, so a right gap turns right) closes the gap exponentially with
 * STEER_TAU, capped at MAX_STEER_RATE × sensitivity. Not allowed: no turn and the gap is dropped at
 * once (letting go of W stops turning; walking again never replays an old move).
 */
export function steerStep(s: SteerState, f: SteerFrame): { readonly state: SteerState; readonly turn: number } {
  if (!f.allowed) return { state: withoutGap(s), turn: 0 };
  if (!(f.dt > 0) || s.gap === 0 || !(f.halfFov > 0)) return { state: s, turn: 0 };
  const angle = s.gap * f.halfFov;
  const cap = MAX_STEER_RATE * Math.max(0, f.sensitivity) * f.dt;
  const closed = Math.sign(angle) * Math.min(Math.abs(angle) * (1 - Math.exp(-f.dt / STEER_TAU)), cap);
  const left = angle - closed;
  const done = Math.abs(left) < TURN_EPSILON;
  const turn = -(done && cap >= Math.abs(angle) ? angle : closed);
  const gap = done ? 0 : left / f.halfFov;
  return { state: { prev: s.prev, gap }, turn: turn === 0 ? 0 : turn };
}

export interface SteerGate {
  readonly enabled: boolean;
  /** Drive forward axis: +1 forward. */
  readonly forward: number;
  readonly aim: number | null;
  readonly pointerLocked: boolean;
  readonly panelsOpen: boolean;
}

/** Steering applies only while walking forward with the setting on and the cursor on the world. */
export function steerAllowed(g: SteerGate): boolean {
  return g.enabled && g.forward > 0 && g.aim !== null && !g.pointerLocked && !g.panelsOpen;
}

interface SteerPointer {
  readonly target: unknown;
  readonly relatedTarget?: unknown;
  readonly pointerType?: string;
  readonly clientX: number;
  readonly buttons: number;
  readonly movementX?: number;
  readonly movementY?: number;
}

interface SteerCanvas extends EventTarget {
  getBoundingClientRect(): HorizontalRect;
  /** R3F wraps the canvas in two divs; in-world labels (scene/WorldLabel) are portalled into the outer one (the event source). */
  readonly parentElement?: { readonly parentElement?: { contains(node: never): boolean } | null } | null;
}

interface SteerDocument extends EventTarget {
  readonly visibilityState: string;
}

/**
 * Reports the aim: the cursor offset while a mouse hovers the world (the canvas, or an in-world
 * label over it such as a merchant door label) with no button held, null when it hovers anything
 * else (HUD, menu, chat), leaves the page, a button goes down, the window blurs or the tab hides. `rebase` is
 * true on a button release: that point is the new neutral, not a steer. Touch and pen are ignored
 * (the touch pad and pinch own them). A move with no movement (the browser re-targeting a still
 * cursor after a layout change) is ignored, so nothing steers until the player actually moves the
 * mouse. For the same reason a leave to another element on the page is left to the move that comes
 * with it: a prompt or list that slides under a still cursor sends the leave alone, and must not cut
 * the turn short. Returns the unbind.
 */
export function bindMouseSteer(
  canvas: SteerCanvas, win: EventTarget, doc: SteerDocument, onAim: (aim: number | null, rebase: boolean) => void,
): () => void {
  const onWorld = (target: unknown) => {
    if (target === canvas) return true;
    const layer = canvas.parentElement?.parentElement;
    return !!target && !!layer && layer.contains(target as never);
  };
  const fromPointer = (e: Event, release: boolean) => {
    const p = e as unknown as SteerPointer;
    if (p.pointerType !== "mouse") return;
    if (!release && !p.movementX && !p.movementY) return;
    if (!onWorld(p.target) || p.buttons !== 0) {
      onAim(null, false);
      return;
    }
    onAim(steerOffset(p.clientX, canvas.getBoundingClientRect()), release);
  };
  const onMove = (e: Event) => fromPointer(e, false);
  const onUp = (e: Event) => fromPointer(e, true);
  const clear = () => onAim(null, false);
  const onLeave = (e: Event) => {
    if (!(e as unknown as SteerPointer).relatedTarget) clear();
  };
  const onDown = (e: Event) => {
    if ((e as unknown as SteerPointer).pointerType === "mouse") clear();
  };
  const onVisibility = () => {
    if (doc.visibilityState !== "visible") clear();
  };
  win.addEventListener("pointermove", onMove);
  win.addEventListener("pointerup", onUp);
  win.addEventListener("blur", clear);
  canvas.addEventListener("pointerleave", onLeave);
  canvas.addEventListener("pointerdown", onDown);
  doc.addEventListener("visibilitychange", onVisibility);
  return () => {
    win.removeEventListener("pointermove", onMove);
    win.removeEventListener("pointerup", onUp);
    win.removeEventListener("blur", clear);
    canvas.removeEventListener("pointerleave", onLeave);
    canvas.removeEventListener("pointerdown", onDown);
    doc.removeEventListener("visibilitychange", onVisibility);
  };
}
