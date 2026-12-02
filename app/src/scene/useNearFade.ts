import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { nearFadeOpacity, nearFadeStyle } from "./nearFade";
import { createElementSlot } from "./elementSlot";

/**
 * Callback ref for a WorldLabel's element: its opacity follows the camera's ground distance to
 * (x, z). Written straight to the element style each frame (no React re-render). Fully faded, the
 * label is visibility: hidden (nearFade.ts), so it takes no pointer events and is not announced.
 * The slot survives a label remount (elementSlot.ts), and the cache is per element: a remounted
 * label is a new element with no style yet, so it is written even when the opacity is unchanged.
 */
export function useNearFade<T extends HTMLElement>(x: number, z: number) {
  const slot = useRef(createElementSlot<T>()).current;
  const last = useRef<{ el: T | null; opacity: number }>({ el: null, opacity: -1 });
  useFrame(({ camera }) => {
    const el = slot.current();
    if (!el) return;
    const opacity = +nearFadeOpacity(Math.hypot(camera.position.x - x, camera.position.z - z)).toFixed(2);
    if (el === last.current.el && opacity === last.current.opacity) return;
    last.current = { el, opacity };
    const style = nearFadeStyle(opacity);
    el.style.opacity = style.opacity;
    el.style.visibility = style.visibility;
  });
  return slot.ref;
}
