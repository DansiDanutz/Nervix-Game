/**
 * How the corner look test is drawn: baked surfaces show picture x Cycles light (no runtime light on
 * them), metals reflect a small blurred capture of the corner itself, water gets the game's animated
 * shaders. Source materials are never mutated.
 */
import * as THREE from "three";
import { bakedSurface, surfaceKind } from "./cornerSurfaces";
import type { CornerFacts, Triple } from "./cornerFacts";
import { detailShared, withBakedDetail } from "../scene/bakedDetailShader";
import { waterMaterial, type WaterContext } from "../scene/waterMaterials";
import { isNodeRenderer, nodeKit } from "../render/nodeKit";
import { withoutMrt } from "../render/withoutMrt";

const METAL = 0.5;
/** Where the reflection is captured: open paving between the cafe, the fountain and the player. */
const CAPTURE = Object.freeze({ at: new THREE.Vector3(2.6, 1, 9.5), size: 128, blur: 0.03, near: 0.1, far: 500 });

export const hexOf = (c: Triple) => `#${new THREE.Color().setRGB(...c).getHexString()}`;

/** The lamps are lit but it is still day: a small halo, not a night glow. */
const DAY_GLOW = 0.6;

/** What a baked surface needs to know. */
export type LitFacts = Pick<CornerFacts, "light" | "sun" | "sky">;

export interface CornerLook {
  water: THREE.Mesh[];
  materials: THREE.Material[];
  metals: THREE.MeshStandardMaterial[];
}

function baked(src: THREE.MeshStandardMaterial, light: THREE.Texture, facts: LitFacts, gl: THREE.WebGLRenderer, relief: boolean): THREE.Material {
  const basic = new THREE.MeshBasicMaterial({
    name: `${src.name}#baked`, color: src.color.clone(), map: src.map, lightMap: light,
    // three divides a light map by pi; the picture holds the light itself.
    lightMapIntensity: facts.light.scale * Math.PI,
    transparent: src.transparent, opacity: src.opacity, alphaTest: src.alphaTest, side: src.side,
  });
  const detail = relief ? bakedSurface(src.name) : null;
  if (!detail) return basic;
  const shared = detailShared(facts.sun.toward, hexOf(facts.sun.colour), hexOf(facts.sky.zenith));
  if (!isNodeRenderer(gl)) return withBakedDetail(basic, detail, shared, src.normalMap, src.normalScale);
  return nodeKit().bakedDetailNodeMaterial(basic, detail, shared, src.normalMap, src.normalScale);
}

/** Dresses `root` (a clone the caller owns); returns the new materials, to dispose of later. Without `relief`, baked surfaces are one picture and one light. */
export function dressCorner(root: THREE.Object3D, light: THREE.Texture, facts: LitFacts, water: WaterContext, gl: THREE.WebGLRenderer, relief = true): CornerLook {
  const look: CornerLook = { water: [], materials: [], metals: [] };
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const src = mesh.material as THREE.MeshStandardMaterial;
    const kind = surfaceKind(src.name, src.metalness >= METAL, !!mesh.geometry.getAttribute("uv1"));
    if (kind === "as exported") return;
    let made: THREE.Material;
    if (kind === "lamp") {
      const lamp = src.clone();
      lamp.emissiveIntensity *= DAY_GLOW;
      made = lamp;
    } else if (kind === "metal") {
      const metal = src.clone();
      look.metals.push(metal);
      made = metal;
    } else if (kind === "baked") made = baked(src, light, facts, gl, relief);
    else {
      look.water.push(mesh);
      made = isNodeRenderer(gl) ? nodeKit().waterNodeMaterial(kind, water, src.name) : waterMaterial(kind, water, src.name);
    }
    look.materials.push(made);
    mesh.material = made;
  });
  return look;
}

/** Captures the corner once from its middle, blurs it for every roughness, and hands it to the metals. */
export function reflectCorner(gl: THREE.WebGLRenderer, scene: THREE.Scene, look: CornerLook, at: THREE.Vector3 = CAPTURE.at): THREE.WebGLRenderTarget {
  const generator = (isNodeRenderer(gl) ? new (nodeKit().PMREMGenerator)(gl as never) : new THREE.PMREMGenerator(gl)) as THREE.PMREMGenerator;
  // The moving water writes extra targets for the post chain, which the capture does not have.
  for (const mesh of look.water) mesh.visible = false;
  const target = withoutMrt(gl as never, () => generator.fromScene(scene, CAPTURE.blur, CAPTURE.near, CAPTURE.far, { size: CAPTURE.size, position: at })) as THREE.WebGLRenderTarget;
  generator.dispose();
  for (const mesh of look.water) mesh.visible = true;
  for (const metal of look.metals) {
    metal.envMap = target.texture;
    metal.needsUpdate = true;
  }
  return target;
}
