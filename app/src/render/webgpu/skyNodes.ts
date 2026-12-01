/**
 * The golden-hour sky dome of skyShader.ts as a TSL node material for WebGPU: Blender's six-stop
 * ramp over the view height, cream cloud banks from four octaves of value noise (scale 3, ramp
 * 0.55 -> 0.75) drifting slowly, times the camera strength. Never fogged; the output transform
 * (AgX - Punchy) applies to it as to the buildings.
 */
import * as THREE from "three";
import { MeshBasicNodeMaterial } from "three/webgpu";
import { clamp, dot, floor, fract, max, mix, normalize, positionLocal, sin, uniform, vec3 } from "three/tsl";
import { BLENDER_WORLD } from "../../scene/skyRamp";
import type { Tsl } from "./agxNode";

/** Sum of the three octave amplitudes 0.5 + 0.25 + 0.125, as fbm3 normalises. */
const FBM_NORM = 0.875;
const DRIFT = Object.freeze({ x: 0.0022, y: 0.0007 });
const CLOUD_SHADE = "#d4a6c2";
const CLOUD_HIGHLIGHT = "#fff7eb";
const HORIZON_GLOW = "#ffddb0";

const linear = (hex: string): Tsl => {
  const c = new THREE.Color(hex);
  return vec3(c.r, c.g, c.b);
};

const sstep = (lo: number, hi: number, x: Tsl): Tsl => {
  const t: Tsl = clamp(x.sub(lo).div(Math.max(hi - lo, 1e-5)), 0, 1);
  return t.mul(t).mul(t.mul(-2).add(3));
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
  const o0: Tsl = noise3(p).mul(0.5);
  const o1: Tsl = noise3(p.mul(2.04).add(vec3(1.7, -0.9, 0.4))).mul(0.25);
  const o2: Tsl = noise3(p.mul(4.12).add(vec3(-2.3, 1.5, -0.8))).mul(0.125);
  return o0.add(o1).add(o2).div(FBM_NORM);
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

  // Crisp Mediterranean golden-hour blue overhead and subtle warm peach horizon glow.
  const hBand: Tsl = clamp(d.y.mul(4.5), 0, 1).oneMinus();
  let baseSky: Tsl = mix(ramp(d.y), linear(HORIZON_GLOW), hBand.mul(hBand).mul(0.24));
  baseSky = mix(baseSky, vec3(0.22, 0.46, 0.84), sstep(0.16, 0.62, d.y).mul(0.2));

  // Perspective-projected cumulus sky plane: distinct sculpted puffs foreshortening toward the horizon.
  const elev: Tsl = max(d.y, 0.04);
  const proj: Tsl = elev.add(0.26).reciprocal();
  const p: Tsl = vec3(d.x.mul(proj).mul(1.05), d.z.negate().mul(proj).mul(1.05), d.y.mul(1.1))
    .mul(BLENDER_WORLD.cloudScale * 0.38)
    .add(vec3(1.35, 0.85, 0.25))
    .add(vec3(t.mul(DRIFT.x), t.mul(DRIFT.y), 0));
  const baseN: Tsl = fbm3(p);

  const elevMask: Tsl = sstep(0.06, 0.14, d.y).mul(sstep(0.48, 0.9, d.y).mul(0.3).oneMinus());
  const cloud: Tsl = sstep(BLENDER_WORLD.cloudLow - 0.04, BLENDER_WORLD.cloudHigh - 0.11, baseN).mul(elevMask);

  // Directional golden-hour shading: luminous warm cream tops over soft rose-lavender undersides.
  const litN: Tsl = noise3(p.add(vec3(0.22, -0.1, 0.24)));
  const sunLit: Tsl = clamp(baseN.sub(litN).mul(2.2).add(0.56).add(d.y.mul(0.24)), 0, 1);
  let cloudCol: Tsl = mix(linear(CLOUD_SHADE), linear(BLENDER_WORLD.cloudColor), sunLit);
  cloudCol = mix(cloudCol, linear(CLOUD_HIGHLIGHT), sstep(0.46, 0.88, sunLit).mul(0.88));

  const m = new MeshBasicNodeMaterial({ name: "arrival_sky", side: THREE.BackSide, depthWrite: false, fog: false });
  m.colorNode = mix(baseSky, cloudCol, cloud.mul(0.94)).mul(BLENDER_WORLD.strength);
  return m;
}
