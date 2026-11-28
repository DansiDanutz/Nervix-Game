/** Canvas-scoped input. A keyed place mounts a new controller at normal zoom. */
export const DEFAULT_ZOOM = 1;
const clamp = (level: number) => Math.max(0.35, Math.min(3.5, level));

export function lerpZoom(current: number, target: number, delta: number): number {
  return target + (current - target) * Math.exp(-8 * delta);
}

export function bindZoom(canvas: EventTarget, win: EventTarget, update: (level: number) => void) {
  let level = DEFAULT_ZOOM;
  const points = new Map<number, PointerEvent>();
  const set = (value: number) => {
    level = clamp(value);
    update(level);
  };
  const reset = () => set(DEFAULT_ZOOM);
  const wheel = (event: Event) => {
    const e = event as WheelEvent;
    if (!Number.isFinite(e.deltaY)) return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 800 : 1;
    set(level * Math.exp(e.deltaY * unit * 0.002));
  };
  const down = (event: Event) => {
    const p = event as PointerEvent;
    if (p.pointerType === "touch" && points.size < 2) points.set(p.pointerId, p);
  };
  const move = (event: Event) => {
    const p = event as PointerEvent;
    const old = points.get(p.pointerId);
    if (!old) return;
    points.set(p.pointerId, p);
    for (const [id, other] of points) {
      if (id === p.pointerId) continue;
      const span = (pt: PointerEvent) => Math.hypot(pt.clientX - other.clientX, pt.clientY - other.clientY);
      const before = span(old), after = span(p);
      if (before > 0 && after > 0) set(level * before / after);
    }
  };
  const end = (event: Event) => { points.delete((event as PointerEvent).pointerId); };
  const clear = () => points.clear();
  const controller = new AbortController();
  const { signal } = controller;
  canvas.addEventListener("wheel", wheel, { passive: false, signal });
  canvas.addEventListener("dblclick", reset, { signal });
  canvas.addEventListener("pointerdown", down, { signal });
  win.addEventListener("pointermove", move, { signal });
  win.addEventListener("pointerup", end, { signal });
  win.addEventListener("pointercancel", end, { signal });
  win.addEventListener("blur", clear, { signal });
  return () => { controller.abort(); clear(); };
}
