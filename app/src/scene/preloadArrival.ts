/**
 * Starts the arrival GLB download (drei's useGLTF cache) as soon as the layout is known, while the
 * visitor is still at the gate, so ArrivalSquare usually finds it parsed. Loaded lazily from App,
 * so three and drei stay out of the first paint.
 */
import { useGLTF } from "@react-three/drei";
import type { PlazaLayout } from "./slice";
import { arrivalUrl } from "./ArrivalSquare";

export function preloadArrival(plaza: PlazaLayout): void {
  useGLTF.preload(arrivalUrl(plaza));
}
