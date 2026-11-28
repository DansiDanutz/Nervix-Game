/**
 * Shared camera zoom (CT6). Wheel, pinch and reset handlers write immutable
 * zoom levels into a tiny store; the player controller reads `zoom.get()` every
 * frame and scales the camera boom. Level 1 is the judged default camera.
 * Pure functions are tested in zoom.test.ts.
 */
/** Zoom level: 1 = normal boom, 0.35 = close behind the shoulder, 3.5 = high over the square. */
export interface ZoomState {
  readonly level: number;
}

export const ZOOM_LIMITS = Object.freeze({ min: 0.35, max: 3.5 });
export const ZOOM_DEFAULT = 1;
/** Level change per wheel pixel: one 100 px notch moves the boom by 0.2 levels. */
export const WHEEL_ZOOM_PER_PX = 0.002;
/** Rate (1/s) the shown zoom eases toward the target level. */
export const ZOOM_EASE_RATE = 8;
/** Pixels per wheel "line" (deltaMode 1); a "page" (deltaMode 2) is taken as 800 px. */
const WHEEL_LINE_PX = 16;
const WHEEL_PAGE_PX = 800;
/** The eased zoom snaps onto its target within this gap, so level 1 is reached exactly. */
const ZOOM_SNAP = 1e-3;

export function clampZoom(level: number): number {
  if (!Number.isFinite(level)) return ZOOM_DEFAULT;
  return Math.min(ZOOM_LIMITS.max, Math.max(ZOOM_LIMITS.min, level));
}

const freezeZoom = (level: number): ZoomState => Object.freeze({ level: clampZoom(level) });

export const DEFAULT_ZOOM: ZoomState = freezeZoom(ZOOM_DEFAULT);

let currentZoom: ZoomState = DEFAULT_ZOOM;
const zoomListeners = new Set<() => void>();

function commitLevel(level: number) {
  const next = clampZoom(level);
  if (next === currentZoom.level) return;
  currentZoom = next === ZOOM_DEFAULT ? DEFAULT_ZOOM : freezeZoom(next);
  for (const listener of [...zoomListeners]) listener();
}

export const zoom = Object.freeze({
  get: (): ZoomState => currentZoom,
  subscribe(listener: () => void): () => void {
    zoomListeners.add(listener);
    return () => {
      zoomListeners.delete(listener);
    };
  },
});

/** Set an absolute zoom level (clamped). */
export function setZoom(level: number) {
  commitLevel(level);
}

/** Add a relative step to the level (wheel), clamped. Positive zooms out. */
export function adjustZoom(delta: number) {
  if (!Number.isFinite(delta)) return;
  commitLevel(currentZoom.level + delta);
}

/** Divide the level by a pinch scale: fingers apart (scale > 1) bring the camera closer. */
export function zoomByPinch(scale: number) {
  if (!Number.isFinite(scale) || scale <= 0) return;
  commitLevel(currentZoom.level / scale);
}

/** Back to the default camera (R, double-click, a new place). */
export function resetZoom() {
  commitLevel(ZOOM_DEFAULT);
}

/** Level step for one wheel event: scrolling down (positive deltaY) zooms out. */
export function wheelZoomStep(deltaY: number, deltaMode = 0): number {
  if (!Number.isFinite(deltaY)) return 0;
  const px = deltaMode === 1 ? deltaY * WHEEL_LINE_PX : deltaMode === 2 ? deltaY * WHEEL_PAGE_PX : deltaY;
  return px * WHEEL_ZOOM_PER_PX;
}

/** Ease the shown zoom toward the target over one frame; reduced motion snaps. */
export function lerpZoom(current: number, target: number, delta: number, rate = ZOOM_EASE_RATE, reducedMotion = false): number {
  if (reducedMotion || !Number.isFinite(current)) return target;
  const k = 1 - Math.exp(-rate * Math.max(0, delta));
  const next = current + (target - current) * k;
  return Math.abs(target - next) < ZOOM_SNAP ? target : next;
}
