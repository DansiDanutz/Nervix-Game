import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { useReducedMotion } from "../ui/useControlSettings";
import { SEAT_SOURCE } from "../world/seats";
import {
  BOTTLE,
  COUPE,
  MOTES,
  alcoveChampagne,
  moteAt,
  motesFor,
  tableCoupes,
  type Shaft,
  type Vec3,
} from "./salonAirModel";
import { SALON_SUN, SALON_WINDOWS } from "./salonLook";

const SHAFTS: readonly Shaft[] = SALON_WINDOWS.centresZ.map((centreZ) => Object.freeze({
  sun: SALON_SUN.position,
  wallX: SALON_WINDOWS.wallX,
  centreZ,
  width: SALON_WINDOWS.width,
  sillY: SALON_WINDOWS.sillY,
  litTopY: SALON_WINDOWS.litTopY,
  floorY: 0,
}));
const MOTE_SETS = SHAFTS.map((_, i) => motesFor(i));
const MOTE_COUNT = MOTE_SETS.reduce((n, set) => n + set.length, 0);

/** A soft round speck: bright centre, clear edge. */
function speckTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 32;
  c.height = 32;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.4, "rgba(255,255,255,0.6)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}

/** Every mote's place and glow at `timeS`, window by window. */
function motesAt(timeS: number) {
  return SHAFTS.flatMap((s, w) => MOTE_SETS[w].map((m) => moteAt(s, m, timeS)));
}

/**
 * Dust drifting and glinting in the sun shafts from the west windows; held still under reduced
 * motion. One instanced mesh of small quads turned to the camera every frame (the WebGPU renderer
 * draws points one pixel wide, whatever their size).
 */
export function SunMotes() {
  const reduced = useReducedMotion();
  const mesh = useMemo(() => {
    const speck = speckTexture();
    const m = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(MOTES.size, MOTES.size),
      new THREE.MeshBasicMaterial({
        map: speck,
        transparent: true,
        opacity: MOTES.opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
      MOTE_COUNT,
    );
    m.name = "salon_sun_motes";
    m.frustumCulled = false;
    return m;
  }, []);
  const still = useMemo(() => motesAt(0), []);
  const scratch = useMemo(() => ({ matrix: new THREE.Matrix4(), at: new THREE.Vector3(), one: new THREE.Vector3(1, 1, 1), colour: new THREE.Color(), tint: new THREE.Color(MOTES.colour) }), []);
  useEffect(() => () => {
    mesh.geometry.dispose();
    const material = mesh.material as THREE.MeshBasicMaterial;
    material.map?.dispose();
    material.dispose();
    mesh.dispose();
  }, [mesh]);
  useFrame(({ clock, camera }) => {
    const motes = reduced ? still : motesAt(clock.elapsedTime);
    motes.forEach((p, i) => {
      mesh.setMatrixAt(i, scratch.matrix.compose(scratch.at.set(p.x, p.y, p.z), camera.quaternion, scratch.one));
      mesh.setColorAt(i, scratch.colour.copy(scratch.tint).multiplyScalar(p.glow));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  });
  return <primitive object={mesh} />;
}

const POKER_TABLES = SEAT_SOURCE.tables.map((t) => ({ id: t.id, x: t.center[0], z: t.center[1], seatAnglesDeg: t.seat_angles_deg }));
/** The alcove card table (openpoker_salon.py CARD_C, runtime z = -y). */
const ALCOVE_TABLE = Object.freeze({ x: 5.3, z: 1.6 });

function Coupe({ at, glass, wine }: { at: Vec3; glass: THREE.LatheGeometry; wine: THREE.Material }) {
  return (
    <group position={[at.x, at.y, at.z]}>
      <mesh geometry={glass}>
        <meshPhysicalMaterial color="#f6f2ea" transparent opacity={0.35} roughness={0.05} metalness={0} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <mesh position={[0, COUPE.wineY, 0]} rotation={[-Math.PI / 2, 0, 0]} material={wine}>
        <circleGeometry args={[COUPE.wineRadius, 20]} />
      </mesh>
    </group>
  );
}

function Bottle({ at }: { at: Vec3 }) {
  const B = BOTTLE;
  return (
    <group position={[at.x, at.y, at.z]} name="alcove_champagne_bottle">
      <mesh position={[0, B.bodyHeight / 2, 0]}>
        <cylinderGeometry args={[B.radius, B.radius, B.bodyHeight, 18]} />
        <meshStandardMaterial color={B.glass} roughness={0.15} metalness={0.1} />
      </mesh>
      <mesh position={[0, B.bodyHeight * 0.45, 0]}>
        <cylinderGeometry args={[B.radius + 0.001, B.radius + 0.001, B.bodyHeight * 0.35, 18, 1, true]} />
        <meshStandardMaterial color={B.label} roughness={0.7} />
      </mesh>
      <mesh position={[0, B.bodyHeight + B.neckHeight / 2, 0]}>
        <cylinderGeometry args={[B.neckRadius, B.radius, B.neckHeight, 14]} />
        <meshStandardMaterial color={B.glass} roughness={0.15} metalness={0.1} />
      </mesh>
      <mesh position={[0, B.bodyHeight + B.neckHeight - B.foilHeight / 2 + 0.005, 0]}>
        <cylinderGeometry args={[B.neckRadius + 0.003, B.neckRadius + 0.005, B.foilHeight, 14]} />
        <meshStandardMaterial color={B.foil} metalness={0.6} roughness={0.35} />
      </mesh>
    </group>
  );
}

/** Champagne coupes beside the players at the poker tables, and a bottle with two coupes on the alcove table. */
export function TableChampagne() {
  const glass = useMemo(() => new THREE.LatheGeometry(COUPE.profile.map(([r, y]) => new THREE.Vector2(r, y)), 24), []);
  const wine = useMemo(() => new THREE.MeshStandardMaterial({ color: COUPE.wine, roughness: 0.2, emissive: COUPE.wine, emissiveIntensity: 0.15 }), []);
  useEffect(() => () => {
    glass.dispose();
    wine.dispose();
  }, [glass, wine]);
  const alcove = alcoveChampagne(ALCOVE_TABLE);
  const coupes = [...POKER_TABLES.flatMap(tableCoupes), ...alcove.coupes];
  return (
    <group name="salon_table_champagne">
      {coupes.map((c, i) => <Coupe key={i} at={c} glass={glass} wine={wine} />)}
      <Bottle at={alcove.bottle} />
    </group>
  );
}
