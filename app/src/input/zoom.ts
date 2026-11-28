/**
 * Camera zoom (CT6), scoped to one place's canvas. `bindZoom` owns the level
 * for the canvas it binds: the keyed per-place Canvas remounts the player
 * controller, so every new place (a doorway, fast travel, leaving a house)
 * starts at the judged default camera without any document-wide store.
 * Wheel over the canvas (page scroll elsewhere is untouched), a two-finger
 * pinch, a double-click and Z reset. R stays turn-right. Pure functions are
 * tested in zoom.test.ts.
 */

/**
 * The key rule and pinch binder bindZoom wires in (keys.ts `isZoomResetKey`,
 * pinchZoom.ts `bindPinchZoom`). Passed in so this module has no runtime
 * imports and runs under plain `node --test`.
 */
export interface ZoomInputs {
  readonly isResetKey: (e: KeyboardEvent) => boolean;
  readonly bindPinch: (el: EventTarget, win: EventTarget, onScale: (scale: number) => void) => () => void;
}

/** Zoom level: 1 = the judged default boom, 0.35 = close behind the shoulder, 3.5 = high over the square. */
export const ZOOM_LIMITS = Object.freeze({ min: 0.35, max: 3.5 });
export const DEFAULT_ZOOM = 1;
/** Wheel zoom per pixel, as an exponent: one 100 px notch scales the boom by e^0.2 (~1.22x). */
export const WHEEL_ZOOM_PER_PX = 0.002;
/**
 * Largest wheel exponent either way: one event may sweep the whole zoom range
 * (min to max) and no further, so a huge delta clamps instead of overflowing
 * Math.exp to Infinity (which clampZoom would read as a reset to the default).
 */
const WHEEL_MAX_EXPONENT = Math.log(ZOOM_LIMITS.max / ZOOM_LIMITS.min);
/** Rate (1/s) the shown zoom eases toward the target level. */
export const ZOOM_EASE_RATE = 8;
/** Pixels per wheel "line" (deltaMode 1); a "page" (deltaMode 2) is taken as 800 px. */
const WHEEL_LINE_PX = 16;
const WHEEL_PAGE_PX = 800;
/** The eased zoom snaps onto its target within this gap, so level 1 is reached exactly. */
const ZOOM_SNAP = 1e-3;

export function clampZoom(level: number): number {
  if (!Number.isFinite(level)) return DEFAULT_ZOOM;
  return Math.min(ZOOM_LIMITS.max, Math.max(ZOOM_LIMITS.min, level));
}

/**
 * Zoom factor for one wheel event: scrolling down (positive deltaY) zooms out.
 * Multiplicative, so a notch feels the same close in and far out.
 */
export function wheelZoomFactor(deltaY: number, deltaMode = 0): number {
  if (!Number.isFinite(deltaY)) return 1;
  const px = deltaMode === 1 ? deltaY * WHEEL_LINE_PX : deltaMode === 2 ? deltaY * WHEEL_PAGE_PX : deltaY;
  const exponent = Math.min(WHEEL_MAX_EXPONENT, Math.max(-WHEEL_MAX_EXPONENT, px * WHEEL_ZOOM_PER_PX));
  return Math.exp(exponent);
}

/** Level after a pinch scale: fingers apart (scale > 1) bring the camera closer. */
export function pinchedZoom(level: number, scale: number): number {
  if (!Number.isFinite(scale) || scale <= 0) return level;
  return clampZoom(level / scale);
}

/** Ease the shown zoom toward the target over one frame; reduced motion snaps. */
export function lerpZoom(current: number, target: number, delta: number, rate = ZOOM_EASE_RATE, reducedMotion = false): number {
  if (reducedMotion || !Number.isFinite(current)) return target;
  const next = target + (current - target) * Math.exp(-rate * Math.max(0, delta));
  return Math.abs(target - next) < ZOOM_SNAP ? target : next;
}

/**
 * Binds wheel, pinch, double-click and Z-key zoom for one canvas. `update`
 * hears every change of the level, which starts at DEFAULT_ZOOM. Returns the unbind.
 */
export function bindZoom(canvas: EventTarget, win: EventTarget, update: (level: number) => void, inputs: ZoomInputs): () => void {
  let level = DEFAULT_ZOOM;
  const set = (value: number) => {
    const next = clampZoom(value);
    if (next === level) return;
    level = next;
    update(level);
  };
  const reset = () => set(DEFAULT_ZOOM);
  const onWheel = (event: Event) => {
    const e = event as WheelEvent;
    if (!Number.isFinite(e.deltaY)) return;
    e.preventDefault();
    set(level * wheelZoomFactor(e.deltaY, e.deltaMode));
  };
  const onKey = (event: Event) => {
    if (inputs.isResetKey(event as KeyboardEvent)) reset();
  };
  const controller = new AbortController();
  const { signal } = controller;
  canvas.addEventListener("wheel", onWheel, { passive: false, signal });
  canvas.addEventListener("dblclick", reset, { signal });
  win.addEventListener("keydown", onKey, { signal });
  const unbindPinch = inputs.bindPinch(canvas, win, (scale) => set(pinchedZoom(level, scale)));
  return () => {
    controller.abort();
    unbindPinch();
  };
}
