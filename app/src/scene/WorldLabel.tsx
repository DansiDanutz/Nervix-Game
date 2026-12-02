/**
 * An in-world DOM label (door names, chat bubbles, the exit sign): a stand-in for the subset of
 * drei 10's <Html> this app uses (position, center, distanceFactor, zIndexRange), placed by the
 * same maths (labelPlacement.ts) into the same element (R3F's event source, the canvas wrapper).
 *
 * Why not drei <Html>: it unmounts its own React root synchronously in a layout-effect cleanup.
 * React 19 runs that cleanup inside a render (StrictMode's mount -> cleanup -> mount, or a keyed
 * Canvas unmounting) and logs "Attempted to synchronously unmount a root while React was already
 * rendering" for every label on every load. Here each mount gets its own container and root, and
 * the old root is unmounted in a microtask, after React's commit.
 *
 * Unlike drei, labels do not hang straight off the canvas wrapper: they share one layer in it that
 * stacks under the HUD and takes no pointer events (labelPlacement.ts LABEL_LAYER_CSS).
 */
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { LABEL_LAYER_ATTRIBUTE, LABEL_LAYER_CSS, labelPlacement, labelTransform } from "./labelPlacement";

/** drei's default zIndexRange. */
const DEFAULT_Z_RANGE: readonly [number, number] = Object.freeze([16777271, 0]) as readonly [number, number];

export interface WorldLabelProps {
  readonly position: readonly [number, number, number];
  readonly center?: boolean;
  readonly distanceFactor?: number;
  /** Distance (m) below which the label stops growing (labelPlacement's nearDistance). */
  readonly nearDistance?: number;
  readonly zIndexRange?: readonly [number, number];
  readonly children: ReactNode;
}

interface Mounted {
  readonly el: HTMLDivElement;
  readonly root: Root;
  last: string;
  shown: boolean;
}

const world = new THREE.Vector3();

/** The label layer of a canvas wrapper, made on first use and shared by all its labels. */
function labelLayerOf(target: HTMLElement): HTMLElement {
  for (const child of target.children) {
    if (child instanceof HTMLElement && child.hasAttribute(LABEL_LAYER_ATTRIBUTE)) return child;
  }
  const layer = document.createElement("div");
  layer.setAttribute(LABEL_LAYER_ATTRIBUTE, "");
  layer.style.cssText = LABEL_LAYER_CSS;
  target.appendChild(layer);
  return layer;
}

export function WorldLabel({ position, center = false, distanceFactor, nearDistance, zIndexRange = DEFAULT_Z_RANGE, children }: WorldLabelProps) {
  const group = useRef<THREE.Group>(null);
  const mounted = useRef<Mounted | null>(null);
  const gl = useThree((s) => s.gl);
  const connected = useThree((s) => s.events.connected) as HTMLElement | null | undefined;
  const target = connected ?? gl.domElement.parentElement;

  useLayoutEffect(() => {
    if (!target) return undefined;
    const el = document.createElement("div");
    el.style.cssText = "position:absolute;top:0;left:0;transform-origin:0 0;display:none;";
    const layer = labelLayerOf(target);
    layer.appendChild(el);
    const root = createRoot(el);
    mounted.current = { el, root, last: "", shown: false };
    return () => {
      if (mounted.current?.root === root) mounted.current = null;
      el.remove();
      // The target changes once R3F connects its events: leave no empty layer behind on the old one.
      if (layer.childElementCount === 0) layer.remove();
      // Never synchronously: this cleanup can run while React is rendering (see the header).
      queueMicrotask(() => root.unmount());
    };
  }, [target]);

  useLayoutEffect(() => {
    mounted.current?.root.render(
      <div style={{ position: "absolute", transform: center ? "translate3d(-50%,-50%,0)" : "none" }}>{children}</div>,
    );
  });

  useFrame(({ camera, size }) => {
    const m = mounted.current;
    const g = group.current;
    if (!m || !g) return;
    g.getWorldPosition(world);
    const p = labelPlacement(world, camera, size, { distanceFactor, nearDistance, zIndexRange });
    const shown = !p.behind;
    if (shown !== m.shown) {
      m.el.style.display = shown ? "block" : "none";
      m.shown = shown;
    }
    if (!shown) return;
    const transform = labelTransform(p);
    if (transform === m.last) return;
    m.last = transform;
    m.el.style.transform = transform;
    m.el.style.zIndex = String(p.zIndex);
  });

  return <group ref={group} position={position as [number, number, number]} />;
}
