import { useEffect } from "react";
import { Box3, type Object3D } from "three";
import { LANDMARK_OBJECTS } from "../world/landmarks";
import { NO_FOOTPRINTS, footprintFromBox, landmarkFootprints, type Footprints } from "./landmarkFootprints";

/**
 * Measures, in the loaded arrival square, the objects the landmarks are anchored to
 * (world/landmarks.ts) and publishes their ground footprints for the shell. Read from the Blender
 * export itself, so a landmark can never sit where its building is not. An object missing from an
 * export is simply left out: its landmark then does not appear, rather than appearing somewhere wrong.
 */
export function useLandmarkFootprints(root: Object3D): void {
  useEffect(() => {
    root.updateMatrixWorld(true);
    const box = new Box3();
    const measured: Record<string, Footprints[string]> = {};
    for (const name of LANDMARK_OBJECTS) {
      const object = root.getObjectByName(name);
      if (!object) continue;
      box.setFromObject(object);
      if (!box.isEmpty()) measured[name] = footprintFromBox(box.min, box.max);
    }
    landmarkFootprints.set(Object.freeze(measured));
    return () => landmarkFootprints.set(NO_FOOTPRINTS);
  }, [root]);
}
