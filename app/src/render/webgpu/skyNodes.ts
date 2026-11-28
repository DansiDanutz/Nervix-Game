/**
 * The golden-hour sky dome of skyShader.ts as a TSL node material for WebGPU: Blender's six-stop
 * ramp over the view height, cream cloud banks from four octaves of value noise (scale 3, ramp
 * 0.55 -> 0.75) drifting slowly, times the camera strength. Never fogged; the output transform
 * (AgX - Punchy) applies to it as to the buildings.
 */
import * as THREE from "three";
import { MeshBasicNodeMaterial } from "three/webgpu";
import { clamp, dot, floor, fract, mix, normalize, positionLocal, sin, uniform, vec3 } from "three/tsl";
import { BLENDER_WORLD } from "../../scene/skyRamp";
import type { Tsl } from "./agxNode";

const OCTAVES = 4;
/** Sum of the octave amplitudes 0.5 + 0.25 + 0.125 + 0.0625, as fbm3 normalises. */
const FBM_NORM = 0.9375;
const DRIFT = Object.freeze({ x: 0.003, y: 0.001 });

const linear = (hex: string): Tsl => {
  const c = new THREE.Color(hex);
  return vec3(c.r, c.g, c.b);
};

const hash3 = (p: Tsl): Tsl => fract(sin(dot(p, vec3(127.1, 311.7, 74.7))).mul(43758.5453));

function noise3(p: Tsl): Tsl {
  const i: Tsl = floor(p);
  const f0: Tsl = fract(p);
  const f: Tsl = f0.mul(f0).mul(f0.mul(-2).add(3));
  const h = (x: number, y: number, z: number): Tsl => hash3(i.add(vec3(x, y, z)));
  const a = mix(h(0, 0, 0), h(1, 0, 0), f.x);
  const b = mix(h(0, 1, 0), h(1, 1, 0), f.x);
  const c = mix(h(0, 0, 1), h(1, 0, 1), f.x);
  const d = mix(h(0, 1, 1), h(1, 1, 1), f.x);
  return mix(mix(a, b, f.y), mix(c, d, f.y), f.z);
}

function fbm3(p: Tsl): Tsl {
  let sum: Tsl = noise3(p).mul(0.5);
  for (let o = 1; o < OCTAVES; o++) sum = sum.add(noise3(p.mul(2 ** o)).mul(0.5 / 2 ** o));
  return sum.div(FBM_NORM);
}

function ramp(fac: Tsl): Tsl {
  const stops = BLENDER_WORLD.stops;
  let col: Tsl = linear(stops[0].color);
  for (let i = 0; i < stops.length - 1; i++) {
    const span = Math.max(stops[i + 1].position - stops[i].position, 1e-5);
    col = mix(col, linear(stops[i + 1].color), clamp(fac.sub(stops[i].position).div(span), 0, 1));
  }
  return col;
}

export function skyNodeMaterial(time: { value: number }): THREE.Material {
  const t: Tsl = uniform(0);
  t.onRenderUpdate(() => time.value);
  const d: Tsl = normalize(positionLocal);
  // Blender's Generated world coordinates are the view direction (z up); runtime y is up.
  const q: Tsl = vec3(d.x, d.z.negate(), d.y).mul(BLENDER_WORLD.cloudScale).add(vec3(t.mul(DRIFT.x), t.mul(DRIFT.y), 0));
  const cloud: Tsl = clamp(fbm3(q).sub(BLENDER_WORLD.cloudLow).div(BLENDER_WORLD.cloudHigh - BLENDER_WORLD.cloudLow), 0, 1);
  const m = new MeshBasicNodeMaterial({ name: "arrival_sky", side: THREE.BackSide, depthWrite: false, fog: false });
  m.colorNode = mix(ramp(d.y), linear(BLENDER_WORLD.cloudColor), cloud).mul(BLENDER_WORLD.strength);
  return m;
}
