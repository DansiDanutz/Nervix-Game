/**
 * The fountain water of waterMaterials.ts as TSL node materials for WebGPU: the same pool (depth
 * tint, fresnel to sky, four scrolling waves, caustic shimmer, sun glint) and jet/foam ribbons
 * (48 de-phased lanes of falling streaks, sky rim). Built on MeshBasicNodeMaterial so scene fog,
 * the output transform and the MRT attachments of the post pipeline apply as for built-ins.
 *
 * The pool also tags itself as a smooth reflector in the MRT (`metalrough`), so screen-space
 * reflections (postPipeline.ts) mirror the square in it on tiers that run SSR.
 */
import * as THREE from "three";
import { MeshBasicNodeMaterial } from "three/webgpu";
import {
  abs, atan, cameraPosition, clamp, cos, dot, float, floor, fract, length, max, mix, mrt, normalWorld, output, normalize, positionWorld, pow, sin, smoothstep, uniform, vec2, vec3,
} from "three/tsl";
import { WATER_LOOK, streamAlpha, type WaterKind } from "../../scene/fountainWater";
import type { WaterContext } from "../../scene/waterMaterials";
import type { Tsl } from "./agxNode";

/** Pool roughness for the SSR mask: a still pool reads as a soft mirror. */
const POOL_ROUGHNESS = 0.08;
const LANES_PER_RADIAN = 7.6394; // 48 lanes around the axis

/** Linear-light vec3 from an sRGB hex, as THREE.Color converts it. */
const color = (hex: string): Tsl => {
  const c = new THREE.Color(hex);
  return vec3(c.r, c.g, c.b);
};

function clock(ctx: WaterContext): Tsl {
  // The owner advances ctx.time once per frame; the node reads it on every render.
  const t: Tsl = uniform(0);
  t.onRenderUpdate(() => ctx.time.value);
  return t;
}

const wave = (dir: Tsl, k: number, w: number, p: Tsl, t: Tsl): Tsl => dir.mul(cos(dot(dir, p).mul(k).add(t.mul(w))));

function poolMaterial(ctx: WaterContext, name: string): MeshBasicNodeMaterial {
  const time = clock(ctx);
  const center = vec2(...ctx.center);
  const sunDir = vec3(...ctx.sunDirection).normalize();
  const shading = () => {
    const p: Tsl = positionWorld.xz;
    const t: Tsl = time.mul(WATER_LOOK.waveSpeed * 6);
    const g: Tsl = wave(vec2(0.8, 0.6), 3.1, 1.7, p, t)
      .add(wave(vec2(-0.55, 0.83), 4.3, 2.3, p, t))
      .add(wave(vec2(0.2, -0.98), 6.7, 3.1, p, t).mul(0.5))
      .add(wave(vec2(-0.93, -0.37), 9.1, 4.0, p, t).mul(0.35));
    const n: Tsl = normalize(normalWorld.add(vec3(g.x.negate(), 0, g.y.negate()).mul(WATER_LOOK.waveStrength * 0.55)));
    const v: Tsl = normalize(cameraPosition.sub(positionWorld));
    const ndv: Tsl = clamp(dot(n, v), 0, 1);
    const fres: Tsl = float(0.04).add(pow(float(1).sub(ndv), 5).mul(0.96));
    const r: Tsl = length(p.sub(center));
    const shallow = color(WATER_LOOK.shallow);
    const caustic: Tsl = sin(p.x.mul(5).add(t.mul(1.3)).add(sin(p.y.mul(4).sub(t)).mul(1.5))).mul(sin(p.y.mul(5.3).sub(t.mul(1.1)).add(sin(p.x.mul(3.7).add(t)).mul(1.5))));
    const body: Tsl = mix(color(WATER_LOOK.deep), shallow, smoothstep(0, 2.6, r)).add(shallow.mul(0.18).mul(pow(caustic.mul(0.5).add(0.5), 3)));
    const h: Tsl = normalize(sunDir.add(v));
    const glint: Tsl = color(ctx.sunColor).mul(pow(max(dot(n, h), 0), 220).mul(2.5));
    const rgb: Tsl = mix(body, color(ctx.sky), fres).add(glint);
    return { rgb, alpha: mix(float(WATER_LOOK.alphaNear), float(WATER_LOOK.alphaGrazing), fres) };
  };
  const out = shading();
  // The pool writes depth: SSR reconstructs the reflecting surface from the depth buffer, and without
  // it traced from the basin floor under the water. Nothing transparent is meant to show under it.
  const m = new MeshBasicNodeMaterial({ name, transparent: true, depthWrite: true, side: THREE.FrontSide });
  m.colorNode = out.rgb;
  m.opacityNode = out.alpha;
  // `output` keeps the struct valid when the scene pass has no MRT (tiers without SSR).
  m.mrtNode = mrt({ output, metalrough: vec2(1, POOL_ROUGHNESS) });
  return m;
}

const hash1 = (n: Tsl): Tsl => fract(sin(n).mul(43758.5453));

function streamMaterial(kind: Exclude<WaterKind, "pool">, ctx: WaterContext, name: string): MeshBasicNodeMaterial {
  const time = clock(ctx);
  const foam = kind === "foam";
  const density = WATER_LOOK.streakDensity * (foam ? 2 : 1);
  const fall = WATER_LOOK.fallSpeed * (foam ? -0.6 : 1);
  const alpha = streamAlpha(kind);
  const foamMix = foam ? 0.55 : 0;
  const center = vec2(...ctx.center);
  const shading = () => {
    const rel: Tsl = positionWorld.xz.sub(center);
    const lane: Tsl = floor(atan(rel.y, rel.x).mul(LANES_PER_RADIAN));
    const phase: Tsl = hash1(lane);
    const along: Tsl = positionWorld.y.mul(density).add(time.mul(fall * density).mul(phase.mul(0.4).add(0.8))).add(phase.mul(7));
    const streak: Tsl = pow(clamp(float(1).sub(abs(fract(along).sub(0.5)).mul(2)), 0, 1), 3);
    const v: Tsl = normalize(cameraPosition.sub(positionWorld));
    const rim: Tsl = pow(float(1).sub(abs(dot(normalize(normalWorld), v))), 2);
    const rgb: Tsl = mix(color(ctx.fallColor ?? WATER_LOOK.shallow), color(WATER_LOOK.foam), clamp(streak.mul(0.7).add(foamMix), 0, 1)).add(color(ctx.sky).mul(rim.mul(0.25)));
    return { rgb, alpha: clamp(streak.mul(0.55).add(0.45).mul(alpha).add(rim.mul(0.2)), 0, 1) };
  };
  const out = shading();
  const m = new MeshBasicNodeMaterial({ name, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  m.colorNode = out.rgb;
  m.opacityNode = out.alpha;
  return m;
}

export function waterNodeMaterial(kind: WaterKind, ctx: WaterContext, sourceName: string): THREE.Material {
  return kind === "pool" ? poolMaterial(ctx, `${sourceName}#pool`) : streamMaterial(kind, ctx, `${sourceName}#${kind}`);
}
