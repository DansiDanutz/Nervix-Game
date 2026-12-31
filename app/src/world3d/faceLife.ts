/**
 * Face life: blinking and a warmer smile for hero bodies whose face has shape keys
 * (blender/scripts/av2_face.py). Shapes: `blink` (lids closed), `blinkMid` (keeps half-closed lids
 * on the round eye) and `smile`. A body without them is left alone.
 *
 * A blink lasts BLINK_S, one every BLINK_MIN_S..BLINK_MAX_S, seeded per figure so a group never
 * blinks together. The smile grows with the talk share (someone is near). Nothing is allocated per
 * frame. No runtime imports, so it is unit-tested with Node type stripping.
 */
import type { Mesh, Object3D } from "three";

export const BLINK_S = 0.2;
export const BLINK_MIN_S = 2.4;
export const BLINK_MAX_S = 6;

export interface FaceClock {
  rng: number;
  time: number;
  /** When the current or next blink starts (s). */
  blinkAt: number;
}

function nextGap(clock: FaceClock): number {
  clock.rng = (Math.imul(clock.rng, 1664525) + 1013904223) | 0;
  return BLINK_MIN_S + (BLINK_MAX_S - BLINK_MIN_S) * ((clock.rng >>> 8) / 0x1000000);
}

export function createFaceClock(seed: number): FaceClock {
  const clock: FaceClock = { rng: seed | 0, time: 0, blinkAt: 0 };
  clock.blinkAt = nextGap(clock);
  return clock;
}

/** Advances the clock by `dt` seconds and returns how closed the lids are (0 open, 1 closed). */
export function stepBlink(clock: FaceClock, dt: number): number {
  if (Number.isFinite(dt) && dt > 0) clock.time += dt;
  if (clock.time >= clock.blinkAt + BLINK_S) clock.blinkAt = clock.time + nextGap(clock);
  const t = (clock.time - clock.blinkAt) / BLINK_S;
  return t <= 0 ? 0 : Math.sin(Math.PI * t);
}

export interface FaceRig {
  readonly influences: number[];
  readonly blink: number;
  readonly blinkMid: number | undefined;
  readonly smile: number | undefined;
}

/** The faces under `root` (none for a body without face shapes). */
export function findFaces(root: Object3D): readonly FaceRig[] {
  const faces: FaceRig[] = [];
  root.traverse((o) => {
    const { morphTargetDictionary: names, morphTargetInfluences: influences } = o as Mesh;
    if (!names || !influences || names.blink === undefined) return;
    faces.push(Object.freeze({ influences, blink: names.blink, blinkMid: names.blinkMid, smile: names.smile }));
  });
  return Object.freeze(faces);
}

/** Writes the lids (`closed`) and the smile (0..1) to every face. */
export function applyFace(faces: readonly FaceRig[], closed: number, smile: number): void {
  for (const face of faces) {
    face.influences[face.blink] = closed;
    if (face.blinkMid !== undefined) face.influences[face.blinkMid] = 4 * closed * (1 - closed);
    if (face.smile !== undefined) face.influences[face.smile] = Math.min(1, Math.max(0, smile));
  }
}
