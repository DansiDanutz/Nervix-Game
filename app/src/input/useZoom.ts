import { useEffect } from "react";
import { adjustZoom, resetZoom, wheelZoomStep, zoomByPinch } from "./zoom";
import { bindPinchZoom } from "./pinchZoom";

/**
 * Binds camera zoom input to the WebGL canvas (CT6): the wheel over the canvas
 * (page scroll elsewhere is untouched), a two-finger pinch, and a double-click
 * reset. Returns the unbind; `useZoomInput` binds it to the R3F canvas.
 */
export function bindZoomInput(el: HTMLElement, win: EventTarget): () => void {
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    adjustZoom(wheelZoomStep(e.deltaY, e.deltaMode));
  };
  const unbindPinch = bindPinchZoom(el, win, zoomByPinch);
  el.addEventListener("wheel", onWheel, { passive: false });
  el.addEventListener("dblclick", resetZoom);
  return () => {
    el.removeEventListener("wheel", onWheel);
    el.removeEventListener("dblclick", resetZoom);
    unbindPinch();
  };
}

/** Wheel, pinch and double-click zoom on the given canvas (pass R3F's `gl.domElement`). */
export function useZoomInput(el: HTMLElement) {
  useEffect(() => bindZoomInput(el, window), [el]);
}
