import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { useReducedMotion } from "../ui/useControlSettings";
import {
  CHANDELIERS,
  FLICKER,
  GLOW,
  LANTERNS,
  candleFlames,
  flicker,
  phasesFor,
  scallopFor,
  type Phases,
  type Vec3,
} from "./salonGlowModel";

/** A soft glow: hot centre, long clear falloff; a canvas taller than wide stretches it into an oval. */
function glowTexture(width: number, height: number, stops: readonly (readonly [number, number])[]): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  const ctx = c.getContext("2d")!;
  const r = width / 2;
  ctx.translate(r, height / 2);
  ctx.scale(1, height / width);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
  stops.forEach(([at, alpha]) => g.addColorStop(at, `rgba(255,255,255,${alpha})`));
  ctx.fillStyle = g;
  ctx.fillRect(-r, -r, width, width);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const HALO_STOPS = [[0, 1], [0.15, 0.55], [0.45, 0.12], [1, 0]] as const;
const POOL_STOPS = [[0, 0.9], [0.5, 0.35], [1, 0]] as const;
const SCALLOP_STOPS = [[0, 1], [0.2, 0.55], [0.55, 0.14], [1, 0]] as const;

/** An additive, unlit, instanced glow layer that never writes depth (so glows never cut each other). */
function glowLayer(name: string, geometry: THREE.BufferGeometry, map: THREE.Texture, count: number): THREE.InstancedMesh {
  const m = new THREE.InstancedMesh(
    geometry,
    new THREE.MeshBasicMaterial({
      map,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      side: THREE.DoubleSide,
    }),
    count,
  );
  m.name = name;
  m.frustumCulled = false;
  return m;
}

function disposeLayer(m: THREE.InstancedMesh) {
  m.geometry.dispose();
  const material = m.material as THREE.MeshBasicMaterial;
  material.map?.dispose();
  material.dispose();
  m.dispose();
}

interface Glow {
  readonly at: Vec3;
  readonly size: number;
  readonly colour: THREE.Color;
  readonly amplitude: number;
  readonly phases: Phases;
}

const tinted = (hex: string, strength: number) => new THREE.Color(hex).multiplyScalar(strength);

/** Every flame's halo: chandelier candles, then lanterns. */
function halos(): readonly Glow[] {
  const candle = tinted(GLOW.candle.colour, GLOW.candle.strength);
  const lantern = tinted(GLOW.lantern.colour, GLOW.lantern.strength);
  const flames = CHANDELIERS.flatMap(candleFlames).map((at) => ({ at, size: GLOW.candle.size, colour: candle, amplitude: FLICKER.candleAmplitude }));
  const lanterns = LANTERNS.map((at) => ({ at, size: GLOW.lantern.size, colour: lantern, amplitude: FLICKER.lanternAmplitude }));
  return [...flames, ...lanterns].map((g, i) => ({ ...g, phases: phasesFor(i) }));
}

const HALOS = halos();
const POOL_PHASE_OFFSET = 101;
const SCALLOP_PHASE_OFFSET = 201;
const FACE_DOWN = new THREE.Euler(Math.PI / 2, 0, 0);

/**
 * Candlelight: a flickering halo round every chandelier candle and lantern flame (camera-facing
 * quads), a warm pool on the ceiling over each chandelier and a scallop of light on the wall behind
 * each lantern. Held steady under reduced motion.
 */
export function SalonGlow() {
  const reduced = useReducedMotion();
  const layers = useMemo(() => {
    const halo = glowLayer("salon_flame_halos", new THREE.PlaneGeometry(1, 1), glowTexture(64, 64, HALO_STOPS), HALOS.length);
    const pool = glowLayer("salon_ceiling_pools", new THREE.CircleGeometry(GLOW.ceiling.radius, 40), glowTexture(128, 128, POOL_STOPS), CHANDELIERS.length);
    const scallop = glowLayer(
      "salon_lantern_scallops",
      new THREE.PlaneGeometry(GLOW.scallop.width, GLOW.scallop.height),
      glowTexture(64, 128, SCALLOP_STOPS),
      LANTERNS.length,
    );
    const matrix = new THREE.Matrix4();
    const quaternion = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    CHANDELIERS.forEach((c, i) => {
      pool.setMatrixAt(i, matrix.compose(new THREE.Vector3(c.x, GLOW.ceiling.y, c.z), quaternion.setFromEuler(FACE_DOWN), one));
    });
    LANTERNS.forEach((l, i) => {
      const s = scallopFor(l);
      scallop.setMatrixAt(i, matrix.compose(new THREE.Vector3(s.x, s.y, s.z), quaternion.setFromEuler(new THREE.Euler(0, s.yaw, 0)), one));
    });
    // Colour every instance before the first frame, so no layer ever draws untinted white.
    const dark = new THREE.Color(0, 0, 0);
    [halo, pool, scallop].forEach((m) => {
      for (let i = 0; i < m.count; i++) m.setColorAt(i, dark);
    });
    return { halo, pool, scallop };
  }, []);
  const scratch = useMemo(() => ({
    matrix: new THREE.Matrix4(),
    at: new THREE.Vector3(),
    scale: new THREE.Vector3(),
    colour: new THREE.Color(),
    pool: tinted(GLOW.ceiling.colour, GLOW.ceiling.strength),
    scallop: tinted(GLOW.scallop.colour, GLOW.scallop.strength),
  }), []);
  useEffect(() => () => Object.values(layers).forEach(disposeLayer), [layers]);
  useFrame(({ clock, camera }) => {
    const t = clock.elapsedTime;
    const lit = (phases: Phases, amplitude: number) => (reduced ? 1 : flicker(phases, amplitude, t));
    HALOS.forEach((g, i) => {
      const k = lit(g.phases, g.amplitude);
      // A flame grows a little as it brightens, as a real one does.
      const size = g.size * (0.85 + 0.15 * k);
      layers.halo.setMatrixAt(i, scratch.matrix.compose(scratch.at.set(g.at.x, g.at.y, g.at.z), camera.quaternion, scratch.scale.set(size, size, size)));
      layers.halo.setColorAt(i, scratch.colour.copy(g.colour).multiplyScalar(k));
    });
    CHANDELIERS.forEach((_, i) => {
      layers.pool.setColorAt(i, scratch.colour.copy(scratch.pool).multiplyScalar(lit(phasesFor(POOL_PHASE_OFFSET + i), FLICKER.ceilingAmplitude)));
    });
    LANTERNS.forEach((_, i) => {
      layers.scallop.setColorAt(i, scratch.colour.copy(scratch.scallop).multiplyScalar(lit(phasesFor(SCALLOP_PHASE_OFFSET + i), FLICKER.lanternAmplitude)));
    });
    layers.halo.instanceMatrix.needsUpdate = true;
    Object.values(layers).forEach((m) => {
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    });
  });
  return (
    <group name="salon_candlelight">
      <primitive object={layers.halo} />
      <primitive object={layers.pool} />
      <primitive object={layers.scallop} />
    </group>
  );
}
