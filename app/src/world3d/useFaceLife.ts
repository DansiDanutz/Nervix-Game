/** Blinking, and a smile that grows while somebody is near, for a hero body outside SkinnedAvatar. */
import { useMemo, useRef, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import type { Object3D } from "three";
import { applyFace, createFaceClock, findFaces, stepBlink } from "./faceLife";
import { idleSeed } from "./idleLife";

/** How quickly a smile comes and goes (1/s). */
const SMILE_RATE = 3;
const MAX_STEP_S = 0.1;

/** `friendly` is read every frame: true while the figure is with the player. */
export function useFaceLife(root: Object3D, friendly: RefObject<boolean>) {
  const faces = useMemo(() => findFaces(root), [root]);
  const clock = useMemo(() => createFaceClock(idleSeed(root.uuid)), [root]);
  const smile = useRef(0);
  useFrame((_, delta) => {
    if (faces.length === 0) return;
    const dtS = Math.min(delta, MAX_STEP_S);
    smile.current += ((friendly.current ? 1 : 0) - smile.current) * Math.min(1, SMILE_RATE * dtS);
    applyFace(faces, stepBlink(clock, dtS), smile.current);
  });
}
