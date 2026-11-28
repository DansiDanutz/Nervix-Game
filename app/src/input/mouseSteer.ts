/**
 * Mouse steering while walking: with W (or Shift+W) held, the horizontal distance of the cursor
 * from the centre of the world view sets a turn rate. A little right of centre curves gently
 * right, further right turns faster, a centred cursor (the dead zone) walks straight. No pointer
 * lock: the cursor stays visible for doors and the HUD. Drag-look still owns any held button.
 *
 * The maths is pure; bindMouseSteer reports the aim (the offset, or null when the cursor is not
 * on the world) from DOM events. Tested in mouseSteer.test.ts; the controller integrates it.
 */

/** |offset| below this (share of the half-width) never steers. */
export const DEAD_ZONE = 0.12;
/** Turn rate (rad/s) with the cursor at the edge of the view, at look sensitivity 1. */
export const MAX_STEER_RATE = 1.6;
/** Response curve exponent: > 1 keeps small offsets gentle. */
export const STEER_CURVE = 1.3;
/** Time constant (s) of the turn-rate ease, so starting, stopping and re-aiming never jerk. */
export const STEER_TAU = 0.12;
/** A smoothed rate below this (rad/s) heading for zero is zero. */
const RATE_EPSILON = 1e-4;

export interface HorizontalRect {
  readonly left: number;
  readonly width: number;
}

/** Cursor x as a share of the canvas half-width from its centre, clamped to [-1, 1]. */
export function steerOffset(clientX: number, rect: HorizontalRect): number {
  if (!(rect.width > 0)) return 0;
  const x = (clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
  return Math.min(1, Math.max(-1, x));
}

/** Target turn rate (rad/s) for an offset: right of centre turns right (yaw decreases). */
export function steerRate(offset: number, sensitivity: number): number {
  const magnitude = Math.abs(offset);
  if (magnitude <= DEAD_ZONE) return 0;
  const t = Math.min(1, (magnitude - DEAD_ZONE) / (1 - DEAD_ZONE));
  const rate = -Math.sign(offset) * MAX_STEER_RATE * sensitivity * t ** STEER_CURVE;
  return rate === 0 ? 0 : rate; // never -0
}

/** The turn rate eased toward `target` over `dt` seconds (exact exponential, frame-rate independent). */
export function smoothTurn(current: number, target: number, dt: number): number {
  if (!(dt > 0)) return current;
  const next = current + (target - current) * (1 - Math.exp(-dt / STEER_TAU));
  return target === 0 && Math.abs(next) < RATE_EPSILON ? 0 : next;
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
  readonly pointerType?: string;
  readonly clientX: number;
  readonly buttons: number;
  readonly movementX?: number;
  readonly movementY?: number;
}

interface SteerCanvas extends EventTarget {
  getBoundingClientRect(): HorizontalRect;
}

interface SteerDocument extends EventTarget {
  readonly visibilityState: string;
}

/**
 * Reports the aim: the cursor offset while a mouse hovers the canvas with no button held, null
 * when it hovers anything else (HUD, menu, chat), leaves, a button goes down, the window blurs or
 * the tab hides. Touch and pen are ignored (the touch pad and pinch own them). A move with no
 * movement (the browser re-targeting a still cursor after a layout change) is ignored, so nothing
 * steers until the player actually moves the mouse. Returns the unbind.
 */
export function bindMouseSteer(canvas: SteerCanvas, win: EventTarget, doc: SteerDocument, onAim: (aim: number | null) => void): () => void {
  const fromPointer = (e: Event, requireMovement: boolean) => {
    const p = e as unknown as SteerPointer;
    if (p.pointerType !== "mouse") return;
    if (requireMovement && !p.movementX && !p.movementY) return;
    if (p.target !== canvas || p.buttons !== 0) {
      onAim(null);
      return;
    }
    onAim(steerOffset(p.clientX, canvas.getBoundingClientRect()));
  };
  const onMove = (e: Event) => fromPointer(e, true);
  const onUp = (e: Event) => fromPointer(e, false);
  const clear = () => onAim(null);
  const onDown = (e: Event) => {
    if ((e as unknown as SteerPointer).pointerType === "mouse") clear();
  };
  const onVisibility = () => {
    if (doc.visibilityState !== "visible") clear();
  };
  win.addEventListener("pointermove", onMove);
  win.addEventListener("pointerup", onUp);
  win.addEventListener("blur", clear);
  canvas.addEventListener("pointerleave", clear);
  canvas.addEventListener("pointerdown", onDown);
  doc.addEventListener("visibilitychange", onVisibility);
  return () => {
    win.removeEventListener("pointermove", onMove);
    win.removeEventListener("pointerup", onUp);
    win.removeEventListener("blur", clear);
    canvas.removeEventListener("pointerleave", clear);
    canvas.removeEventListener("pointerdown", onDown);
    doc.removeEventListener("visibilitychange", onVisibility);
  };
}
