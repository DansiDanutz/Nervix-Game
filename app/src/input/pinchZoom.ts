/**
 * Two-finger pinch → zoom, for touch screens (CT6). Each binding tracks the
 * pointers that pressed its element; while exactly two are down, every move
 * reports the span scale (current / previous). A single finger (look drag),
 * pointers that pressed elsewhere (the touch pad), a third finger and mouse or
 * pen pointers never report. Window blur ends the gesture.
 */

/** Most fingers a pinch tracks: a resting palm or third finger never freezes it. */
const PINCH_FINGERS = 2;

interface PointerLike {
  readonly pointerId: number;
  readonly clientX: number;
  readonly clientY: number;
}

type Points = ReadonlyMap<number, PointerLike>;

const asPointer = (e: Event): PointerLike | null => {
  const p = e as unknown as Partial<PointerLike>;
  if (typeof p.pointerId !== "number" || !Number.isFinite(p.pointerId)) return null;
  return { pointerId: p.pointerId, clientX: Number(p.clientX) || 0, clientY: Number(p.clientY) || 0 };
};

/** Distance between the two tracked pointers, or 0 unless exactly two are down. */
export function pinchSpan(points: Points): number {
  if (points.size !== 2) return 0;
  const [a, b] = [...points.values()];
  return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
}

/** Touch only; a synthetic event without a pointerType counts as touch. */
const isTouch = (e: Event): boolean => {
  const type = (e as unknown as { pointerType?: unknown }).pointerType;
  return type === undefined || type === "touch";
};

const withPoint = (points: Points, p: PointerLike): Points => new Map([...points, [p.pointerId, p]]);
const withoutPoint = (points: Points, id: number): Points => new Map([...points].filter(([k]) => k !== id));

/** Binds pinch zoom: pointers pressed on `el`, tracked on `win`. Returns the unbind. */
export function bindPinchZoom(el: EventTarget, win: EventTarget, onScale: (scale: number) => void): () => void {
  let points: Points = new Map();
  let lastSpan = 0;

  const onDown = (e: Event) => {
    const p = asPointer(e);
    if (!p || !isTouch(e) || points.size >= PINCH_FINGERS) return;
    points = withPoint(points, p);
    lastSpan = pinchSpan(points);
  };

  const onMove = (e: Event) => {
    const p = asPointer(e);
    if (!p || !points.has(p.pointerId)) return;
    points = withPoint(points, p);
    const span = pinchSpan(points);
    if (lastSpan > 0 && span > 0 && span !== lastSpan) onScale(span / lastSpan);
    lastSpan = span;
  };

  const onEnd = (e: Event) => {
    const p = asPointer(e);
    if (!p || !points.has(p.pointerId)) return;
    points = withoutPoint(points, p.pointerId);
    lastSpan = pinchSpan(points);
  };

  const onBlur = () => {
    points = new Map();
    lastSpan = 0;
  };

  el.addEventListener("pointerdown", onDown);
  win.addEventListener("pointermove", onMove);
  win.addEventListener("pointerup", onEnd);
  win.addEventListener("pointercancel", onEnd);
  win.addEventListener("blur", onBlur);

  return () => {
    onBlur();
    el.removeEventListener("pointerdown", onDown);
    win.removeEventListener("pointermove", onMove);
    win.removeEventListener("pointerup", onEnd);
    win.removeEventListener("pointercancel", onEnd);
    win.removeEventListener("blur", onBlur);
  };
}
