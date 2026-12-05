/**
 * Where an in-world DOM label sits on screen: the same maths drei 10's <Html> uses (projected
 * position, distanceFactor scale, z-index by distance, hidden behind the camera), so WorldLabel
 * can stand in for it. Pure (three core only), so Node tests it.
 */
import * as THREE from "three";

export interface LabelOptions {
  /** Scale with distance like drei's distanceFactor; undefined keeps scale 1. */
  readonly distanceFactor?: number;
  /**
   * Distance (m) below which the label stops growing: closer than this it draws at the size it
   * has here, so a speaker one step away does not fill the screen. Undefined: no cap (drei).
   */
  readonly nearDistance?: number;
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
    scale: options.distanceFactor === undefined ? 1 : objectScale(camera, Math.max(distance, options.nearDistance ?? 0)) * options.distanceFactor,
    behind,
    zIndex: zIndexOf(distance, camera, options.zIndexRange),
  });
}

export const labelTransform = (p: LabelPlacement) => `translate3d(${p.x}px,${p.y}px,0) scale(${p.scale})`;

/**
 * Every label of a canvas is put in one layer inside the canvas wrapper, and two rules hold there,
 * so a label is only ever something to read:
 *
 * - Stacking. The layer is its own stacking context at z-index 0. The z-index range that orders
 *   labels by distance (up to 16777271) stays inside it, and the layer itself is painted in
 *   document order with the HUD, which comes after the canvas: the HUD, the side menu, the chat
 *   field, the touch pad and every panel draw over any label, whatever its z-index.
 * - Pointer. The layer takes no pointer events and everything in it inherits that. No label has a
 *   handler of its own (a door is entered through its 3D mesh, E or the pad), so a press on a
 *   label, shown or faded, goes to what is under it: the canvas or a control.
 */
/**
 * [nearest, farthest] z-index ranges inside the label layer (its own stacking context, under the HUD).
 * Every label stays at or under LABEL_LAYER_Z_TOP (drei's default top; the side panels sit one above
 * it). The top slice is the speech bubbles': a bubble always stacks above every place and door label
 * (someone talking to you must never be covered by a sign across the room), nearer bubbles above
 * farther ones.
 */
export const LABEL_LAYER_Z_TOP = 16777271;
const SPEECH_Z_SPAN = 20;
export const SPEECH_Z_RANGE: readonly [number, number] = Object.freeze([
  LABEL_LAYER_Z_TOP,
  LABEL_LAYER_Z_TOP - SPEECH_Z_SPAN,
]) as readonly [number, number];
export const PLACE_LABEL_Z_RANGE: readonly [number, number] = Object.freeze([SPEECH_Z_RANGE[1] - 1, 0]) as readonly [number, number];

export const LABEL_LAYER_ATTRIBUTE = "data-world-labels";
export const LABEL_LAYER_CSS = "position:absolute;top:0;left:0;width:0;height:0;z-index:0;pointer-events:none;";
