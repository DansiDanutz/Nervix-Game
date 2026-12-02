/**
 * Where an in-world DOM label sits on screen: the same maths drei 10's <Html> uses (projected
 * position, distanceFactor scale, z-index by distance, hidden behind the camera), so WorldLabel
 * can stand in for it. Pure (three core only), so Node tests it.
 */
import * as THREE from "three";

export interface LabelOptions {
  /** Scale with distance like drei's distanceFactor; undefined keeps scale 1. */
  readonly distanceFactor?: number;
  /** [nearest, farthest] z-index, as drei's zIndexRange. */
  readonly zIndexRange: readonly [number, number];
}

export interface LabelPlacement {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
  readonly behind: boolean;
  readonly zIndex: number;
}

const projected = new THREE.Vector3();
const cameraPos = new THREE.Vector3();
const toLabel = new THREE.Vector3();
const lookDir = new THREE.Vector3();

function objectScale(camera: THREE.Camera, distance: number): number {
  if ((camera as THREE.OrthographicCamera).isOrthographicCamera) return (camera as THREE.OrthographicCamera).zoom;
  const perspective = camera as THREE.PerspectiveCamera;
  if (!perspective.isPerspectiveCamera) return 1;
  return 1 / (2 * Math.tan((perspective.fov * Math.PI) / 360) * distance);
}

function zIndexOf(distance: number, camera: THREE.Camera, [near, far]: readonly [number, number]): number {
  const c = camera as THREE.PerspectiveCamera;
  if (!c.isPerspectiveCamera && !(camera as THREE.OrthographicCamera).isOrthographicCamera) return near;
  const a = (far - near) / (c.far - c.near);
  return Math.round(a * distance + (far - a * c.far));
}

/** The label at world point `world`, seen by `camera` on a canvas of `size` CSS pixels. */
export function labelPlacement(world: THREE.Vector3, camera: THREE.Camera, size: { width: number; height: number }, options: LabelOptions): LabelPlacement {
  cameraPos.setFromMatrixPosition(camera.matrixWorld);
  const distance = world.distanceTo(cameraPos);
  camera.getWorldDirection(lookDir);
  const behind = toLabel.subVectors(world, cameraPos).angleTo(lookDir) > Math.PI / 2;
  projected.copy(world).project(camera);
  const halfW = size.width / 2;
  const halfH = size.height / 2;
  return Object.freeze({
    x: projected.x * halfW + halfW,
    y: -(projected.y * halfH) + halfH,
    scale: options.distanceFactor === undefined ? 1 : objectScale(camera, distance) * options.distanceFactor,
    behind,
    zIndex: zIndexOf(distance, camera, options.zIndexRange),
  });
}

export const labelTransform = (p: LabelPlacement) => `translate3d(${p.x}px,${p.y}px,0) scale(${p.scale})`;

/**
 * WorldLabel wraps a label in two elements that only place it. Neither takes a pointer event: the
 * inner one is as large as the label, sits over the HUD (the z-index range) and stays laid out
 * while the label is faded, so if it were pressable an invisible label would swallow the tap meant
 * for the control under it. A label that should take the pointer says so on its own content
 * (styles.css .door-label), which a faded label hides (nearFade.ts).
 */
export const LABEL_WRAPPER_CSS = "position:absolute;top:0;left:0;transform-origin:0 0;display:none;pointer-events:none;";

export const labelInnerStyle = (center: boolean) =>
  Object.freeze({ position: "absolute", transform: center ? "translate3d(-50%,-50%,0)" : "none", pointerEvents: "none" } as const);
