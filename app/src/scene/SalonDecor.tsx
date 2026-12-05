import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { SEAT_SOURCE } from "../world/seats";
import {
  CEILING,
  COFFERS,
  HALL,
  TABLE_LAMP,
  VISTA_OPENINGS,
  cofferRibs,
  tableLamps,
  vistaWindow,
} from "./salonDressing";
import { vistaTexture } from "./salonVista";

const HALL_W = HALL.maxX - HALL.minX;
const HALL_D = HALL.maxZ - HALL.minZ;
/** Just below the plaster, so the panels never fight its depth. */
const PANEL_Y = CEILING.y - 0.004;

/** One coffer's recess: bright in the middle, shaded toward the ribs, with a thin gold bead. */
function cofferPanelTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const shade = ctx.createRadialGradient(size / 2, size / 2, size * 0.1, size / 2, size / 2, size * 0.72);
  shade.addColorStop(0, CEILING.panelColour);
  shade.addColorStop(1, CEILING.panelShade);
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = COFFERS.colour;
  ctx.lineWidth = 5;
  ctx.strokeRect(size * 0.1, size * 0.1, size * 0.8, size * 0.8);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Every coffer as its own quad (uv 0..1), merged into one geometry: one draw call for the ceiling. */
function cofferPanels(): THREE.BufferGeometry {
  const ribs = cofferRibs();
  const xs = ribs.filter((r) => r.axis === "z").map((r) => r.at);
  const zs = ribs.filter((r) => r.axis === "x").map((r) => r.at);
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (let i = 0; i < xs.length - 1; i += 1) {
    for (let j = 0; j < zs.length - 1; j += 1) {
      const base = position.length / 3;
      const [x0, x1, z0, z1] = [xs[i], xs[i + 1], zs[j], zs[j + 1]];
      position.push(x0, PANEL_Y, z0, x1, PANEL_Y, z0, x1, PANEL_Y, z1, x0, PANEL_Y, z1);
      uv.push(0, 0, 1, 0, 1, 1, 0, 1);
      // Wound to face down, into the hall.
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

function ribMatrices(): THREE.Matrix4[] {
  const y = CEILING.y - COFFERS.ribDepth / 2;
  const q = new THREE.Quaternion();
  return cofferRibs().map((r) => r.axis === "x"
    ? new THREE.Matrix4().compose(new THREE.Vector3((HALL.minX + HALL.maxX) / 2, y, r.at), q, new THREE.Vector3(HALL_W, COFFERS.ribDepth, COFFERS.ribWidth))
    : new THREE.Matrix4().compose(new THREE.Vector3(r.at, y, (HALL.minZ + HALL.maxZ) / 2), q, new THREE.Vector3(COFFERS.ribWidth, COFFERS.ribDepth, HALL_D)));
}

export function CofferedCeiling() {
  const parts = useMemo(() => {
    const matrices = ribMatrices();
    const ribs = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ color: COFFERS.colour, metalness: 0.55, roughness: 0.42 }),
      matrices.length,
    );
    matrices.forEach((m, i) => ribs.setMatrixAt(i, m));
    ribs.instanceMatrix.needsUpdate = true;
    ribs.name = "salon_coffer_ribs";
    return { ribs, panels: cofferPanels(), texture: cofferPanelTexture() };
  }, []);
  useEffect(() => () => {
    parts.ribs.geometry.dispose();
    (parts.ribs.material as THREE.Material).dispose();
    parts.ribs.dispose();
    parts.panels.dispose();
    parts.texture.dispose();
  }, [parts]);
  return (
    <group name="salon_coffered_ceiling">
      <primitive object={parts.ribs} />
      <mesh geometry={parts.panels} name="salon_coffer_panels">
        <meshStandardMaterial map={parts.texture} roughness={0.95} />
      </mesh>
    </group>
  );
}

/** A soft round light pool: white in the middle, clear at the rim. */
function poolTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.6, "rgba(255,255,255,0.6)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const TABLES = SEAT_SOURCE.tables.map((t) => ({ id: t.id, x: t.center[0], z: t.center[1] }));
const FLAT = -Math.PI / 2;

/** Brass pendants with burgundy shades over the poker tables, and the warm pools they paint below. */
export function TableLamps() {
  const pool = useMemo(poolTexture, []);
  useEffect(() => () => pool.dispose(), [pool]);
  const L = TABLE_LAMP;
  const shadeMidY = L.shadeBottomY + L.shadeHeight / 2;
  const shadeTopY = L.shadeBottomY + L.shadeHeight;
  const rodLength = CEILING.y - shadeTopY;
  const poolMaterial = (opacity: number) => (
    <meshBasicMaterial map={pool} color={L.poolColour} transparent opacity={opacity} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
  );
  return (
    <group name="salon_table_lamps">
      {tableLamps(TABLES).map((lamp) => (
        <group key={lamp.id} position={[lamp.x, 0, lamp.z]} name={`table_lamp_${lamp.id}`}>
          <mesh position={[0, shadeTopY + rodLength / 2, 0]}>
            <cylinderGeometry args={[L.rodRadius, L.rodRadius, rodLength, 8]} />
            <meshStandardMaterial color={L.trimColour} metalness={0.7} roughness={0.35} />
          </mesh>
          <mesh position={[0, shadeMidY, 0]}>
            <cylinderGeometry args={[L.shadeTopRadius, L.shadeBottomRadius, L.shadeHeight, 40, 1, true]} />
            <meshStandardMaterial color={L.shadeColour} roughness={0.75} side={THREE.FrontSide} />
          </mesh>
          <mesh position={[0, shadeMidY, 0]}>
            <cylinderGeometry args={[L.shadeTopRadius, L.shadeBottomRadius, L.shadeHeight, 40, 1, true]} />
            <meshBasicMaterial color={L.glowColour} side={THREE.BackSide} toneMapped={false} />
          </mesh>
          {[L.shadeBottomY, shadeTopY].map((y) => (
            <mesh key={y} position={[0, y, 0]} rotation={[FLAT, 0, 0]}>
              <torusGeometry args={[y === L.shadeBottomY ? L.shadeBottomRadius : L.shadeTopRadius, 0.018, 8, 40]} />
              <meshStandardMaterial color={L.trimColour} metalness={0.7} roughness={0.35} />
            </mesh>
          ))}
          <mesh position={[0, L.feltPoolY, 0]} rotation={[FLAT, 0, 0]} renderOrder={2}>
            <circleGeometry args={[L.feltPoolRadius, 40]} />
            {poolMaterial(L.feltPoolOpacity)}
          </mesh>
          <mesh position={[0, L.floorPoolY, 0]} rotation={[FLAT, 0, 0]} renderOrder={2}>
            <circleGeometry args={[L.floorPoolRadius, 40]} />
            {poolMaterial(L.floorPoolOpacity)}
          </mesh>
        </group>
      ))}
    </group>
  );
}

const VISTA_TURN = Object.freeze({ east: Math.PI / 2, south: 0, north: Math.PI });

/** The painted city through the west windows, gallery arches and entrance loggias, in place of the flat panels. */
export function CityVista() {
  const views = useMemo(() => {
    const base = vistaTexture();
    const openings = VISTA_OPENINGS.map((o) => {
      const t = base.clone();
      const w = vistaWindow(o);
      t.offset.set(w.offsetU, w.offsetV);
      t.repeat.set(w.repeatU, w.repeatV);
      t.needsUpdate = true;
      return { o, texture: t };
    });
    return { base, openings };
  }, []);
  useEffect(() => () => {
    views.base.dispose();
    for (const v of views.openings) v.texture.dispose();
  }, [views]);
  return (
    <group name="salon_city_vista">
      {views.openings.map(({ o, texture }) => (
        <mesh key={o.id} name={o.id} position={[o.x, o.y, o.z]} rotation={[0, VISTA_TURN[o.facing], 0]}>
          <planeGeometry args={[o.width, o.height]} />
          <meshBasicMaterial map={texture} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}
