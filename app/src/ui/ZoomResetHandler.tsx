import { useEffect } from "react";
import { isZoomResetKey } from "../input/keys";
import { resetZoom } from "../input/zoom";

/**
 * CT6 zoom reset: Z resets the camera zoom (never while typing in chat or any
 * field), and every new place starts at the default camera. Render it outside
 * the Canvas, which remounts per place.
 */
export function ZoomResetHandler({ placeKey }: { placeKey: string }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isZoomResetKey(e)) resetZoom();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    resetZoom();
  }, [placeKey]);

  return null;
}
