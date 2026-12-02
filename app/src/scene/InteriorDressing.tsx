/**
 * Step 6 Mediterranean cafe dressing (A07 reference) for the walk-in merchant house room:
 *   - textured warm honey sandstone walls, molded walnut wainscot & carved stone cornice
 *   - beamed & coffered walnut ceiling with corbel brackets and hanging brass lanterns
 *   - grand arched sunlit left window bay with Mediterranean vista, teal curtains, cushioned bench
 *     with plum/cream pillows, sunlit floor glow pools, and two walnut bistro tables with chairs
 *   - arched back exit surround with sandstone voussoirs, hanging teal olive-leaf banner, framed
 *     blank notice board, and ornate brass wall sconces
 *   - arched right-wall shelving alcove stocked with brass coffee pots, porcelain cups & canisters
 *     plus cascading ivy vines and corner terracotta olive amphorae
 *   - carved walnut & travertine counter with arched teal brass-trimmed panels, draped runner,
 *     glass pastry cloche, brass coffee ibrik & woven Mediterranean teal-gold floor runner
 *
 * Purely visual: no names the E2E or collision read, nothing raycast. Shared geometries and
 * lazily cached procedural textures run identically on WebGPU and WebGL.
 */
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { InteriorRoomLayout, ShelfBoard } from "../world/interiorLayout";
import { exitStackIndex, shelfFrameParts } from "./shelfFrame";
import {
  A07_PALETTE,
  AMPHORAE,
  BISTRO_TABLES,
  CEILING_BEAMS_Z,
  RIGHT_ALCOVE,
  WALL_SCONCES,
  WINDOW_BAY,
} from "./interiorDressingModel";
import { sharedInteriorTextures } from "./interiorTextures";

export const CAFE = Object.freeze({
  wall: "#dec094",
  floor: "#9a6a52",
  ceiling: "#5a361e",
  beam: "#452614",
  wainscot: "#6b4226",
  stone: "#e8d2ab",
  niche: "#c49e72",
  lanternGlow: "#ffbe6b",
  lanternPane: "#8a5a32",
  iron: "#241d18",
  counterTop: "#e6d2b0",
  counterPanel: "#5a361e",
});

const NO_RAYCAST = () => null;
const std = (color: string, roughness: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, ...extra });

interface MaterialBank {
  readonly ceiling: THREE.MeshStandardMaterial;
  readonly beam: THREE.MeshStandardMaterial;
  readonly wainscot: THREE.MeshStandardMaterial;
  readonly stone: THREE.MeshStandardMaterial;
  readonly niche: THREE.MeshStandardMaterial;
  readonly iron: THREE.MeshStandardMaterial;
  readonly brass: THREE.MeshStandardMaterial;
  readonly gold: THREE.MeshStandardMaterial;
  readonly glow: THREE.MeshStandardMaterial;
  readonly counterTop: THREE.MeshStandardMaterial;
  readonly counterPanel: THREE.MeshStandardMaterial;
  readonly teal: THREE.MeshStandardMaterial;
  readonly tealDeep: THREE.MeshStandardMaterial;
  readonly plum: THREE.MeshStandardMaterial;
  readonly cream: THREE.MeshStandardMaterial;
  readonly terracotta: THREE.MeshStandardMaterial;
  readonly glass: THREE.MeshStandardMaterial;
  readonly pastry: THREE.MeshStandardMaterial;
  readonly coffee: THREE.MeshStandardMaterial;
  readonly porcelain: THREE.MeshStandardMaterial;
  readonly vista: THREE.MeshStandardMaterial;
  readonly banner: THREE.MeshStandardMaterial;
  readonly foliage: THREE.MeshStandardMaterial;
  readonly sunbeam: THREE.MeshBasicMaterial;
}

let cachedMat: MaterialBank | undefined;

function mats(): MaterialBank {
  if (cachedMat) return cachedMat;
  const tex = sharedInteriorTextures();
  cachedMat = Object.freeze({
    ceiling: std(CAFE.ceiling, 0.85, { map: tex.walnutWood ?? undefined }),
    beam: std(CAFE.beam, 0.72, { map: tex.walnutWood ?? undefined }),
    wainscot: std(CAFE.wainscot, 0.62, { map: tex.walnutWood ?? undefined }),
    stone: std(CAFE.stone, 0.88),
    niche: std(CAFE.niche, 0.92),
    iron: std(CAFE.iron, 0.45, { metalness: 0.72 }),
    brass: std(A07_PALETTE.brass, 0.26, { metalness: 0.86 }),
    gold: std(A07_PALETTE.goldTrim, 0.22, { metalness: 0.88 }),
    glow: std(CAFE.lanternPane, 0.35, { emissive: new THREE.Color(CAFE.lanternGlow), emissiveIntensity: 1.45 }),
    counterTop: std(CAFE.counterTop, 0.36),
    counterPanel: std(CAFE.counterPanel, 0.58, { map: tex.walnutWood ?? undefined }),
    teal: std(A07_PALETTE.tealFabric, 0.82),
    tealDeep: std(A07_PALETTE.tealDeep, 0.85),
    plum: std(A07_PALETTE.plumPillow, 0.84),
    cream: std(A07_PALETTE.creamPillow, 0.86),
    terracotta: std(A07_PALETTE.terracotta, 0.65),
    glass: std(A07_PALETTE.glassTint, 0.12, { transparent: true, opacity: 0.34, depthWrite: false }),
    pastry: std(A07_PALETTE.pastryGold, 0.52),
    coffee: std(A07_PALETTE.coffeeBean, 0.75),
    porcelain: std("#f3eadb", 0.28),
    vista: std("#ffffff", 0.95, {
      map: tex.windowVista ?? undefined,
      emissive: new THREE.Color("#fff0d4"),
      emissiveMap: tex.windowVista ?? undefined,
      emissiveIntensity: 0.95,
    }),
    banner: std("#ffffff", 0.82, { map: tex.bannerLeaf ?? undefined, side: THREE.DoubleSide }),
    foliage: std("#ffffff", 0.72, {
      map: tex.foliageSprig ?? undefined,
      alphaTest: 0.35,
      side: THREE.DoubleSide,
    }),
    sunbeam: new THREE.MeshBasicMaterial({
      color: A07_PALETTE.sunbeamGlow,
      transparent: true,
      opacity: 0.14,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  });
  return cachedMat;
}

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const UNIT_CYL = new THREE.CylinderGeometry(0.5, 0.5, 1, 16);
const UNIT_SPHERE = new THREE.SphereGeometry(0.5, 14, 10);
const UNIT_PLANE = new THREE.PlaneGeometry(1, 1);
const LANTERN_CAP = new THREE.ConeGeometry(0.17, 0.14, 6);
const ARCH_RING = new THREE.TorusGeometry(1.25, 0.1, 8, 24, Math.PI);
const NICHE_HALF_DISC = new THREE.CircleGeometry(1.2, 24, 0, Math.PI);
const WINDOW_HALF_DISC = new THREE.CircleGeometry(WINDOW_BAY.archRadius, 28, 0, Math.PI);
const WINDOW_RING = new THREE.TorusGeometry(WINDOW_BAY.archRadius + 0.08, 0.12, 8, 28, Math.PI);
const ALCOVE_HALF_DISC = new THREE.CircleGeometry(RIGHT_ALCOVE.archRadius, 24, 0, Math.PI);
const ALCOVE_RING = new THREE.TorusGeometry(RIGHT_ALCOVE.archRadius + 0.08, 0.1, 8, 24, Math.PI);
const COUNTER_ARCH_DISC = new THREE.CircleGeometry(0.24, 16, 0, Math.PI);
const COUNTER_ARCH_RING = new THREE.TorusGeometry(0.25, 0.02, 6, 16, Math.PI);
const CLOCHE_DOME = new THREE.SphereGeometry(0.17, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2);

type V3 = readonly [number, number, number];

function Slab({ at, size, material, rotY = 0, rotX = 0, rotZ = 0 }: {
  at: V3; size: V3; material: THREE.Material; rotY?: number; rotX?: number; rotZ?: number;
}) {
  return (
    <mesh
      geometry={UNIT_BOX}
      material={material}
      position={at as [number, number, number]}
      scale={size as [number, number, number]}
      rotation={[rotX, rotY, rotZ]}
      raycast={NO_RAYCAST}
      receiveShadow
    />
  );
}

function Cyl({ at, size, material, rotX = 0, rotZ = 0 }: {
  at: V3; size: V3; material: THREE.Material; rotX?: number; rotZ?: number;
}) {
  return (
    <mesh
      geometry={UNIT_CYL}
      material={material}
      position={at as [number, number, number]}
      scale={size as [number, number, number]}
      rotation={[rotX, 0, rotZ]}
      raycast={NO_RAYCAST}
      receiveShadow
    />
  );
}

function Orb({ at, size, material }: { at: V3; size: V3; material: THREE.Material }) {
  return (
    <mesh
      geometry={UNIT_SPHERE}
      material={material}
      position={at as [number, number, number]}
      scale={size as [number, number, number]}
      raycast={NO_RAYCAST}
    />
  );
}

/** Crossed alpha-cutout olive/ivy foliage sprigs (no blocky spheres). */
function FoliageCluster({ at, width, height, count = 3, rotY = 0 }: {
  at: V3; width: number; height: number; count?: number; rotY?: number;
}) {
  const m = mats();
  return (
    <group position={at as [number, number, number]} rotation={[0, rotY, 0]}>
      {Array.from({ length: count }, (_, k) => (
        <mesh
          key={k}
          geometry={UNIT_PLANE}
          material={m.foliage}
          position={[0, height / 2, 0]}
          scale={[width, height, 1]}
          rotation={[0, (k * Math.PI) / count, 0]}
          raycast={NO_RAYCAST}
        />
      ))}
    </group>
  );
}

export interface RoomSize {
  readonly w: number;
  readonly d: number;
  readonly h: number;
}

const INSET = 0.1;
const WAINSCOT_H = 0.96;
const RAIL_H = 0.07;
const CORNICE_H = 0.22;

function WallBands({ room, y, height, depth, material }: {
  room: RoomSize; y: number; height: number; depth: number; material: THREE.Material;
}) {
  const x = room.w / 2 - INSET - depth / 2;
  const z = room.d / 2 - INSET - depth / 2;
  return (
    <>
      <Slab at={[0, y, -z]} size={[room.w - 0.2, height, depth]} material={material} />
      <Slab at={[0, y, z]} size={[room.w - 0.2, height, depth]} material={material} />
      <Slab at={[-x, y, 0]} size={[depth, height, room.d - 0.2]} material={material} />
      <Slab at={[x, y, 0]} size={[depth, height, room.d - 0.2]} material={material} />
    </>
  );
}

export const BEAM_Z: readonly number[] = CEILING_BEAMS_Z;
export const LANTERN_X: readonly number[] = [-3.6, 0, 3.6];
const BEAM_SIZE: V3 = [0.26, 0.28, 0.26];
const RAFTER_X: readonly number[] = [-4.6, -2.6, -0.6, 1.4, 3.4, 5.0];

/** Coffered walnut ceiling: heavy cross-beams, longitudinal rafters & carved wall corbels (A07). */
function Ceiling({ room }: { room: RoomSize }) {
  const m = mats();
  const beamY = room.h - BEAM_SIZE[1] / 2;
  return (
    <>
      <mesh material={m.ceiling} position={[0, room.h - 0.02, 0]} rotation={[Math.PI / 2, 0, 0]} raycast={NO_RAYCAST}>
        <planeGeometry args={[room.w, room.d]} />
      </mesh>
      {RAFTER_X.map((rx) => (
        <Slab key={rx} at={[rx, room.h - 0.09, 0]} size={[0.14, 0.14, room.d - 0.2]} material={m.wainscot} />
      ))}
      {BEAM_Z.map((z) => (
        <group key={z}>
          <Slab at={[0, beamY, z]} size={[room.w - 0.2, BEAM_SIZE[1], BEAM_SIZE[2]]} material={m.beam} />
          {/* Stepped timber corbel brackets with brass accent straps at both wall ends */}
          {[-1, 1].map((sx) => (
            <group key={sx} position={[sx * (room.w / 2 - INSET - 0.24), beamY - 0.2, z]}>
              <Slab at={[0, 0, 0]} size={[0.42, 0.18, 0.22]} material={m.wainscot} />
              <Slab at={[sx * 0.08, -0.14, 0]} size={[0.26, 0.14, 0.18]} material={m.beam} />
              <Slab at={[-sx * 0.18, 0.14, 0]} size={[0.04, 0.28, 0.28]} material={m.brass} />
            </group>
          ))}
        </group>
      ))}
    </>
  );
}

const LANTERN_Y = 3.28;

function Lantern({ x, z, top }: { x: number; z: number; top: number }) {
  const m = mats();
  const rod = Math.max(0.15, top - LANTERN_Y - 0.2);
  return (
    <group position={[x, LANTERN_Y, z]}>
      <Cyl at={[0, 0.2 + rod / 2, 0]} size={[0.025, rod, 0.025]} material={m.iron} />
      <mesh geometry={LANTERN_CAP} material={m.brass} position={[0, 0.18, 0]} raycast={NO_RAYCAST} />
      <Cyl at={[0, 0, 0]} size={[0.2, 0.28, 0.2]} material={m.glow} />
      {[-0.09, 0.09].map((dx) =>
        [-0.09, 0.09].map((dz) => (
          <Slab key={`${dx}:${dz}`} at={[dx, 0, dz]} size={[0.022, 0.3, 0.022]} material={m.brass} />
        )),
      )}
      <Cyl at={[0, -0.16, 0]} size={[0.24, 0.045, 0.24]} material={m.brass} />
      <Orb at={[0, -0.22, 0]} size={[0.06, 0.08, 0.06]} material={m.brass} />
    </group>
  );
}

/** Ornate wrought-iron scroll wall sconces holding glowing brass lanterns (A07). */
function WallSconces() {
  const m = mats();
  return (
    <>
      {WALL_SCONCES.map((s) => (
        <group key={s.id} position={s.position as [number, number, number]} rotation={[0, s.rotY, 0]}>
          <Slab at={[0, 0.1, 0.02]} size={[0.12, 0.34, 0.03]} material={m.iron} />
          <Slab at={[0, 0.22, 0.16]} size={[0.035, 0.035, 0.28]} material={m.iron} />
          <Slab at={[0, 0.08, 0.12]} size={[0.03, 0.24, 0.03]} material={m.iron} rotX={0.65} />
          <mesh geometry={LANTERN_CAP} material={m.brass} position={[0, 0.14, 0.28]} raycast={NO_RAYCAST} />
          <Cyl at={[0, -0.02, 0.28]} size={[0.18, 0.24, 0.18]} material={m.glow} />
          <Cyl at={[0, -0.15, 0.28]} size={[0.22, 0.04, 0.22]} material={m.brass} />
          <Orb at={[0, -0.21, 0.28]} size={[0.055, 0.07, 0.055]} material={m.brass} />
        </group>
      ))}
    </>
  );
}

const DOOR_HALF = 0.9;
const NICHE_SPRING = 2.4;

/** Arched sandstone exit surround with radiating voussoirs, hanging teal banner & blank framed board (A07). */
function ExitNiche({ room }: { room: RoomSize }) {
  const m = mats();
  const z = -room.d / 2 + INSET + 0.005;
  const pilasterX = DOOR_HALF + 0.42;
  return (
    <group position={[0, 0, z]}>
      <Slab at={[0, NICHE_SPRING / 2, 0.005]} size={[2.4, NICHE_SPRING, 0.01]} material={m.niche} />
      <mesh geometry={NICHE_HALF_DISC} material={m.niche} position={[0, NICHE_SPRING, 0.011]} raycast={NO_RAYCAST} />
      <mesh geometry={ARCH_RING} material={m.stone} position={[0, NICHE_SPRING, 0.07]} raycast={NO_RAYCAST} />
      {/* Radiating sandstone voussoir blocks around the archway */}
      {Array.from({ length: 9 }, (_, k) => {
        const a = (Math.PI * (k + 0.5)) / 9;
        return (
          <Slab
            key={k}
            at={[-1.28 * Math.cos(a), NICHE_SPRING + 1.28 * Math.sin(a), 0.1]}
            size={[0.26, 0.16, 0.14]}
            material={m.stone}
            rotZ={a - Math.PI / 2}
          />
        );
      })}
      {[-pilasterX, pilasterX].map((x) => (
        <group key={x}>
          <Slab at={[x, NICHE_SPRING / 2, 0.08]} size={[0.32, NICHE_SPRING, 0.16]} material={m.stone} />
          <Slab at={[x, NICHE_SPRING + 0.04, 0.1]} size={[0.42, 0.1, 0.2]} material={m.stone} />
          <Slab at={[x, 0.09, 0.1]} size={[0.42, 0.18, 0.2]} material={m.stone} />
        </group>
      ))}
      {/* Decorative iron strapwork, plank ribs & brass ring handle on the exit door leaf */}
      <group position={[0, 0, 0.13]}>
        {[-0.6, -0.2, 0.2, 0.6].map((dx) => (
          <Slab key={dx} at={[dx, 1.2, 0]} size={[0.025, 2.34, 0.02]} material={m.beam} />
        ))}
        {[0.55, 1.85].map((dy) => (
          <Slab key={dy} at={[0, dy, 0.015]} size={[1.7, 0.07, 0.025]} material={m.iron} />
        ))}
        <Cyl at={[0.52, 1.18, 0.03]} size={[0.12, 0.03, 0.12]} material={m.brass} rotX={Math.PI / 2} />
        <Orb at={[0.52, 1.08, 0.04]} size={[0.14, 0.14, 0.05]} material={m.gold} />
      </group>
      {/* Hanging teal olive-leaf banner with brass rod & gold fringe over the arch (A07) */}
      <group position={[0, 3.68, 0.22]}>
        <Cyl at={[0, 0.36, 0]} size={[0.04, 0.9, 0.04]} material={m.brass} rotZ={Math.PI / 2} />
        {[-0.46, 0.46].map((fx) => (
          <Orb key={fx} at={[fx, 0.36, 0]} size={[0.08, 0.08, 0.08]} material={m.gold} />
        ))}
        <mesh geometry={UNIT_PLANE} material={m.banner} position={[0, -0.04, 0.01]} scale={[0.72, 0.78, 1]} raycast={NO_RAYCAST} />
        <Slab at={[0, -0.46, 0.01]} size={[0.72, 0.06, 0.02]} material={m.gold} />
      </group>
      {/* Blank brass-piped wall notice frame on the left back wall (A07 left-center, zero hardcoded identity) */}
      <group position={[-3.35, 2.35, 0.08]}>
        <Slab at={[0, 0, 0]} size={[1.18, 1.48, 0.04]} material={m.niche} />
        <Slab at={[0, 0.76, 0.03]} size={[1.28, 0.06, 0.06]} material={m.brass} />
        <Slab at={[0, -0.76, 0.03]} size={[1.28, 0.06, 0.06]} material={m.brass} />
        <Slab at={[-0.62, 0, 0.03]} size={[0.06, 1.56, 0.06]} material={m.brass} />
        <Slab at={[0.62, 0, 0.03]} size={[0.06, 1.56, 0.06]} material={m.brass} />
        {[-0.62, 0.62].map((cx) =>
          [-0.76, 0.76].map((cy) => (
            <Orb key={`${cx}:${cy}`} at={[cx, cy, 0.04]} size={[0.1, 0.1, 0.1]} material={m.gold} />
          )),
        )}
      </group>
    </group>
  );
}

/** Grand arched sunlit left window bay with Mediterranean vista, curtains, cushioned bench & sunbeams (A07). */
function LeftWindowBay() {
  const m = mats();
  const { wallX, centerZ, width, sillY, archSpringY, archRadius, benchX, benchHeight, benchDepth, benchLength } = WINDOW_BAY;
  const rectH = archSpringY - sillY;
  return (
    <group>
      {/* Window arch frame & glowing Mediterranean vista mounted on left wall facing +x */}
      <group position={[wallX + 0.02, 0, centerZ]} rotation={[0, Math.PI / 2, 0]}>
        <mesh geometry={UNIT_PLANE} material={m.vista} position={[0, sillY + rectH / 2, 0.01]} scale={[archRadius * 2, rectH, 1]} raycast={NO_RAYCAST} />
        <mesh geometry={WINDOW_HALF_DISC} material={m.vista} position={[0, archSpringY, 0.012]} raycast={NO_RAYCAST} />
        {/* Timber window mullions & sill */}
        <Slab at={[0, sillY + rectH / 2, 0.05]} size={[0.07, rectH + archRadius * 0.92, 0.06]} material={m.beam} />
        <Slab at={[-0.75, sillY + rectH / 2, 0.05]} size={[0.06, rectH + archRadius * 0.7, 0.06]} material={m.beam} />
        <Slab at={[0.75, sillY + rectH / 2, 0.05]} size={[0.06, rectH + archRadius * 0.7, 0.06]} material={m.beam} />
        <Slab at={[0, archSpringY - 0.05, 0.05]} size={[archRadius * 2, 0.07, 0.06]} material={m.beam} />
        <Slab at={[0, sillY + 0.04, 0.09]} size={[width + 0.2, 0.12, 0.22]} material={m.stone} />
        {/* Carved sandstone arch surround & voussoirs */}
        <mesh geometry={WINDOW_RING} material={m.stone} position={[0, archSpringY, 0.08]} raycast={NO_RAYCAST} />
        {Array.from({ length: 11 }, (_, k) => {
          const a = (Math.PI * (k + 0.5)) / 11;
          return (
            <Slab
              key={k}
              at={[-(archRadius + 0.14) * Math.cos(a), archSpringY + (archRadius + 0.14) * Math.sin(a), 0.11]}
              size={[0.3, 0.18, 0.16]}
              material={m.stone}
              rotZ={a - Math.PI / 2}
            />
          );
        })}
        {[-1, 1].map((sx) => (
          <group key={sx}>
            <Slab at={[sx * (archRadius + 0.16), archSpringY / 2, 0.11]} size={[0.32, archSpringY, 0.2]} material={m.stone} />
            <Slab at={[sx * (archRadius + 0.16), archSpringY + 0.02, 0.13]} size={[0.42, 0.12, 0.24]} material={m.stone} />
            {/* Draped teal window curtains with gold tie-back cords */}
            <Slab at={[sx * (archRadius - 0.12), 2.1, 0.18]} size={[0.32, 2.35, 0.12]} material={m.teal} rotZ={sx * 0.08} />
            <Slab at={[sx * (archRadius - 0.02), 1.55, 0.22]} size={[0.36, 0.08, 0.16]} material={m.gold} />
          </group>
        ))}
      </group>

      {/* Built-in cushioned window bench with teal cushions & plum/cream pillows (A07 left) */}
      <group position={[benchX, 0, centerZ]}>
        <Slab at={[0, benchHeight / 2, 0]} size={[benchDepth, benchHeight, benchLength]} material={m.stone} />
        <Slab at={[0.04, benchHeight + 0.07, 0]} size={[benchDepth + 0.04, 0.14, benchLength - 0.1]} material={m.teal} />
        {[-1.35, -0.55, 0.65, 1.35].map((pz, idx) => (
          <Slab
            key={pz}
            at={[-0.18, benchHeight + 0.28, pz]}
            size={[0.16, 0.34, 0.36]}
            material={idx % 2 === 0 ? m.plum : m.cream}
            rotZ={-0.18}
            rotY={idx % 2 === 0 ? 0.14 : -0.12}
          />
        ))}
      </group>

      {/* Soft warm golden sunbeam pools falling onto the terracotta floor below the arched window */}
      {[-1.7, -0.5].map((sz) => (
        <mesh
          key={sz}
          geometry={UNIT_PLANE}
          material={m.sunbeam}
          position={[-3.35, 0.015, sz]}
          rotation={[-Math.PI / 2, 0, -0.22]}
          scale={[3.2, 1.35, 1]}
          raycast={NO_RAYCAST}
        />
      ))}
    </group>
  );
}

/** Right-wall arched sandstone shelving alcove stocked with brass pots, cups, jars & cascading ivy (A07). */
function RightShelvedAlcove() {
  const m = mats();
  const { wallX, centerZ, width, baseY, archSpringY, archRadius, shelfYs } = RIGHT_ALCOVE;
  const rectH = archSpringY - baseY;
  return (
    <group position={[wallX - 0.02, 0, centerZ]} rotation={[0, -Math.PI / 2, 0]}>
      {/* Warm recessed stone alcove back & arched voussoir frame */}
      <Slab at={[0, baseY + rectH / 2, 0.01]} size={[width - 0.15, rectH, 0.02]} material={m.niche} />
      <mesh geometry={ALCOVE_HALF_DISC} material={m.niche} position={[0, archSpringY, 0.015]} raycast={NO_RAYCAST} />
      <mesh geometry={ALCOVE_RING} material={m.stone} position={[0, archSpringY, 0.08]} raycast={NO_RAYCAST} />
      {Array.from({ length: 9 }, (_, k) => {
        const a = (Math.PI * (k + 0.5)) / 9;
        return (
          <Slab
            key={k}
            at={[-(archRadius + 0.11) * Math.cos(a), archSpringY + (archRadius + 0.11) * Math.sin(a), 0.1]}
            size={[0.24, 0.15, 0.14]}
            material={m.stone}
            rotZ={a - Math.PI / 2}
          />
        );
      })}
      {[-1, 1].map((sx) => (
        <Slab key={sx} at={[sx * (archRadius + 0.12), (baseY + archSpringY) / 2, 0.09]} size={[0.24, rectH, 0.18]} material={m.stone} />
      ))}
      {/* Lower walnut credenza cabinet under the alcove */}
      <Slab at={[0, baseY / 2, 0.2]} size={[width, baseY, 0.42]} material={m.wainscot} />
      <Slab at={[0, baseY + 0.03, 0.22]} size={[width + 0.12, 0.07, 0.48]} material={m.counterTop} />

      {/* Three walnut shelves stocked with gleaming brass ibriks, porcelain teacups & bean canisters */}
      {shelfYs.map((sy, idx) => (
        <group key={sy} position={[0, sy, 0.16]}>
          <Slab at={[0, 0, 0]} size={[width - 0.34, 0.05, 0.3]} material={m.beam} />
          {idx === 0 && (
            <>
              <Cyl at={[-0.62, 0.15, 0.02]} size={[0.16, 0.26, 0.16]} material={m.brass} />
              <Cyl at={[-0.18, 0.12, 0.02]} size={[0.2, 0.18, 0.2]} material={m.brass} />
              <Cyl at={[0.32, 0.16, 0.02]} size={[0.18, 0.28, 0.18]} material={m.coffee} />
              <Cyl at={[0.32, 0.31, 0.02]} size={[0.2, 0.04, 0.2]} material={m.brass} />
              <Cyl at={[0.68, 0.14, 0.02]} size={[0.18, 0.22, 0.18]} material={m.terracotta} />
            </>
          )}
          {idx === 1 && (
            <>
              {[-0.66, -0.4, -0.14, 0.12].map((cx) => (
                <group key={cx} position={[cx, 0.08, 0.02]}>
                  <Cyl at={[0, 0, 0]} size={[0.13, 0.09, 0.13]} material={m.porcelain} />
                  <Cyl at={[0, 0.09, 0]} size={[0.12, 0.08, 0.12]} material={m.porcelain} />
                </group>
              ))}
              <Cyl at={[0.52, 0.17, 0.02]} size={[0.19, 0.3, 0.19]} material={m.coffee} />
              <Cyl at={[0.52, 0.33, 0.02]} size={[0.21, 0.04, 0.21]} material={m.brass} />
            </>
          )}
          {idx === 2 && (
            <>
              <Cyl at={[-0.45, 0.14, 0.02]} size={[0.16, 0.24, 0.16]} material={m.terracotta} />
              <Cyl at={[-0.1, 0.13, 0.02]} size={[0.18, 0.2, 0.18]} material={m.porcelain} />
              <Cyl at={[0.28, 0.17, 0.02]} size={[0.16, 0.3, 0.16]} material={m.brass} />
              <Cyl at={[0.58, 0.14, 0.02]} size={[0.14, 0.22, 0.14]} material={m.gold} />
            </>
          )}
        </group>
      ))}
      {/* Trailing green ivy cascading over the upper-left edge of the alcove arch (A07 right) */}
      <FoliageCluster at={[-0.95, 2.75, 0.22]} width={0.85} height={0.95} count={2} rotY={0.25} />
      <FoliageCluster at={[-0.52, 3.15, 0.22]} width={0.95} height={0.85} count={2} rotY={-0.2} />
    </group>
  );
}

/** Two walnut bistro tables with travertine bases, brass vases & teal-cushioned cafe chairs (A07 left). */
function BistroTables() {
  const m = mats();
  return (
    <>
      {BISTRO_TABLES.map((t) => (
        <group key={t.id} position={[t.x, 0, t.z]}>
          {/* Turned walnut pedestal table on travertine stone plinth */}
          <Cyl at={[0, 0.08, 0]} size={[0.42, 0.16, 0.42]} material={m.stone} />
          <Cyl at={[0, 0.18, 0]} size={[0.26, 0.05, 0.26]} material={m.brass} />
          <Cyl at={[0, 0.45, 0]} size={[0.18, 0.54, 0.18]} material={m.beam} />
          <Cyl at={[0, 0.74, 0]} size={[0.92, 0.06, 0.92]} material={m.wainscot} />
          {/* Brass olive vase & espresso cups on the table */}
          <Cyl at={[0, 0.85, 0]} size={[0.12, 0.16, 0.12]} material={m.brass} />
          <FoliageCluster at={[0, 0.9, 0]} width={0.26} height={0.28} count={2} />
          <Cyl at={[0.22, 0.8, 0.14]} size={[0.09, 0.06, 0.09]} material={m.porcelain} />
          <Cyl at={[-0.2, 0.8, -0.12]} size={[0.09, 0.06, 0.09]} material={m.porcelain} />

          {/* Paired walnut cafe chairs with teal seat cushions */}
          {t.chairAngles.map((ang, ci) => {
            const cx = Math.cos(ang) * 0.74;
            const cz = Math.sin(ang) * 0.74;
            return (
              <group key={ci} position={[cx, 0, cz]} rotation={[0, -ang + Math.PI / 2, 0]}>
                {[-0.17, 0.17].map((lx) =>
                  [-0.17, 0.17].map((lz) => (
                    <Slab key={`${lx}:${lz}`} at={[lx, 0.23, lz]} size={[0.055, 0.46, 0.055]} material={m.beam} />
                  )),
                )}
                <Slab at={[0, 0.46, 0]} size={[0.42, 0.05, 0.42]} material={m.wainscot} />
                <Slab at={[0, 0.51, 0]} size={[0.38, 0.07, 0.38]} material={m.teal} />
                <Slab at={[0, 0.76, -0.19]} size={[0.4, 0.46, 0.05]} material={m.wainscot} />
                <Slab at={[0, 0.76, -0.16]} size={[0.16, 0.22, 0.02]} material={m.gold} />
              </group>
            );
          })}
        </group>
      ))}
    </>
  );
}

/** Painted terracotta amphorae with lush olive branch sprays in the far room corners (A07). */
function CornerAmphorae() {
  const m = mats();
  return (
    <>
      {AMPHORAE.map((a) => (
        <group key={a.id} position={[a.x, 0, a.z]} scale={[a.scale, a.scale, a.scale]}>
          <Cyl at={[0, 0.12, 0]} size={[0.34, 0.24, 0.34]} material={m.terracotta} />
          <Orb at={[0, 0.48, 0]} size={[0.58, 0.62, 0.58]} material={m.terracotta} />
          <Cyl at={[0, 0.48, 0]} size={[0.59, 0.12, 0.59]} material={m.stone} />
          <Cyl at={[0, 0.8, 0]} size={[0.3, 0.24, 0.3]} material={m.terracotta} />
          <Cyl at={[0, 0.92, 0]} size={[0.36, 0.06, 0.36]} material={m.stone} />
          <FoliageCluster at={[0, 0.88, 0]} width={0.85} height={1.05} count={3} rotY={a.x > 0 ? 0.4 : -0.3} />
        </group>
      ))}
    </>
  );
}

/** Central woven Mediterranean teal & gold aisle runner leading toward the back arch (A07). */
function CenterAisleRunner() {
  const m = mats();
  const mat = useMemo(() => {
    const tex = sharedInteriorTextures().rugWeave;
    return new THREE.MeshStandardMaterial({ color: "#ffffff", map: tex ?? undefined, roughness: 0.92 });
  }, []);
  useEffect(() => () => mat.dispose(), [mat]);
  return (
    <group position={[-0.25, 0.014, -1.25]} rotation={[-Math.PI / 2, 0, Math.PI / 2]}>
      <mesh material={m.gold} raycast={NO_RAYCAST} receiveShadow>
        <planeGeometry args={[4.4, 1.92]} />
      </mesh>
      <mesh material={mat} position={[0, 0, 0.002]} raycast={NO_RAYCAST} receiveShadow>
        <planeGeometry args={[4.2, 1.78]} />
      </mesh>
    </group>
  );
}

/** Walls, ceiling, lanterns, sunlit arched window bay, bistro tables, alcove, runner & amphorae. */
export function CafeShellDressing({ room }: { room: RoomSize }) {
  const m = mats();
  return (
    <group name="cafe_dressing">
      <WallBands room={room} y={WAINSCOT_H / 2} height={WAINSCOT_H} depth={0.04} material={m.wainscot} />
      <WallBands room={room} y={WAINSCOT_H + RAIL_H / 2} height={RAIL_H} depth={0.09} material={m.beam} />
      <WallBands room={room} y={room.h - CORNICE_H / 2 - 0.02} height={CORNICE_H} depth={0.16} material={m.stone} />
      <Ceiling room={room} />
      {LANTERN_X.map((x) => (
        <Lantern key={x} x={x} z={BEAM_Z[2]} top={room.h - BEAM_SIZE[1]} />
      ))}
      <WallSconces />
      <ExitNiche room={room} />
      <LeftWindowBay />
      <RightShelvedAlcove />
      <BistroTables />
      <CornerAmphorae />
      <CenterAisleRunner />
    </group>
  );
}

/**
 * Slim back posts, a top cap and a lip on each board that share one x/z (shelfFrame.ts). Open-backed
 * and with no front uprights on purpose: the camera looks into the room past the shelves. The `open`
 * stack (nearest the exit) gets lips only, so nothing frames the view on entering.
 */
function ShelfFrame({ boards, open }: { boards: readonly ShelfBoard[]; open: boolean }) {
  const m = mats();
  const { posts, cap, lips } = shelfFrameParts(boards, open);
  return (
    <group>
      {posts.map((p, i) => (
        <Slab key={i} at={p.at} size={p.size} material={m.wainscot} />
      ))}
      {cap && <Slab at={cap.at} size={cap.size} material={m.wainscot} />}
      {lips.map((l, i) => (
        <Slab key={boards[i].id} at={l.at} size={l.size} material={m.wainscot} />
      ))}
    </group>
  );
}

const shelfKey = (b: ShelfBoard) => `${b.position[0].toFixed(2)}:${b.position[2].toFixed(2)}`;

function groupBoards(boards: readonly ShelfBoard[]): readonly (readonly ShelfBoard[])[] {
  const keys = [...new Set(boards.map(shelfKey))];
  return keys.map((k) => boards.filter((b) => shelfKey(b) === k));
}

/**
 * Carved Mediterranean cafe counter (A07): travertine countertop, carved walnut paneling with
 * arched teal brass-trimmed bays, draped tasseled runner, brass coffee ibrik & glass pastry cloche.
 */
function CounterTrim({ size, lift }: { size: V3; lift: number }) {
  const m = mats();
  const [w, h, d] = size;
  const front = d / 2 + 0.015;
  const plinth = 0.12 + lift;
  const topY = h / 2 + 0.07;
  return (
    <>
      {/* Smooth travertine stone countertop slab & carved stone plinth */}
      <Slab at={[0, h / 2 + 0.035, 0.02]} size={[w + 0.16, 0.07, d + 0.16]} material={m.counterTop} />
      <Slab at={[0, -h / 2 - lift + plinth / 2, 0.02]} size={[w + 0.08, plinth, d + 0.08]} material={m.stone} />
      {/* Carved walnut pilasters & two arched teal brass-trimmed front panels */}
      {[-w / 2, 0, w / 2].map((px) => (
        <Slab key={px} at={[px, 0, front + 0.01]} size={[0.1, h - 0.08, 0.04]} material={m.beam} />
      ))}
      {[-w / 4, w / 4].map((bx) => (
        <group key={bx} position={[bx, -0.06, front + 0.012]}>
          <Slab at={[0, -0.1, 0]} size={[0.48, 0.44, 0.015]} material={m.tealDeep} />
          <mesh geometry={COUNTER_ARCH_DISC} material={m.tealDeep} position={[0, 0.12, 0.008]} raycast={NO_RAYCAST} />
          <mesh geometry={COUNTER_ARCH_RING} material={m.brass} position={[0, 0.12, 0.016]} raycast={NO_RAYCAST} />
          <Slab at={[0, -0.32, 0.012]} size={[0.5, 0.04, 0.02]} material={m.brass} />
        </group>
      ))}
      {/* Draped teal & gold tasseled counter runner hanging cleanly over the right edge */}
      <Slab at={[w * 0.22, topY + 0.004, 0.02]} size={[0.42, 0.012, d + 0.18]} material={m.teal} />
      <Slab at={[w * 0.22, topY - 0.18, front + 0.08]} size={[0.42, 0.36, 0.016]} material={m.teal} />
      <Slab at={[w * 0.22, topY - 0.35, front + 0.082]} size={[0.44, 0.04, 0.02]} material={m.gold} />
      {/* Gleaming brass coffee ibrik & porcelain cup tray on the left end of the counter */}
      <group position={[-w * 0.34, topY, 0.02]}>
        <Cyl at={[0, 0.01, 0]} size={[0.32, 0.02, 0.24]} material={m.brass} />
        <Cyl at={[-0.06, 0.14, -0.02]} size={[0.13, 0.24, 0.13]} material={m.brass} />
        <Orb at={[-0.06, 0.28, -0.02]} size={[0.07, 0.07, 0.07]} material={m.gold} />
        <Cyl at={[0.08, 0.06, 0.04]} size={[0.09, 0.07, 0.09]} material={m.porcelain} />
      </group>
      {/* Glass pastry cloche dome on a brass pedestal with golden pastries on the right end */}
      <group position={[w * 0.34, topY, -0.02]}>
        <Cyl at={[0, 0.05, 0]} size={[0.12, 0.1, 0.12]} material={m.brass} />
        <Cyl at={[0, 0.11, 0]} size={[0.34, 0.025, 0.34]} material={m.gold} />
        <Orb at={[-0.06, 0.15, 0.03]} size={[0.1, 0.06, 0.07]} material={m.pastry} />
        <Orb at={[0.06, 0.15, -0.02]} size={[0.1, 0.06, 0.07]} material={m.pastry} />
        <Orb at={[0, 0.2, 0]} size={[0.09, 0.06, 0.07]} material={m.pastry} />
        <mesh geometry={CLOCHE_DOME} material={m.glass} position={[0, 0.12, 0]} raycast={NO_RAYCAST} />
        <Orb at={[0, 0.31, 0]} size={[0.045, 0.045, 0.045]} material={m.gold} />
      </group>
      {/* Small brass service bell */}
      <Orb at={[0.04, topY + 0.035, 0.14]} size={[0.09, 0.07, 0.09]} material={m.gold} />
    </>
  );
}

const RUG = Object.freeze({ width: 2.9, depth: 1.8, ahead: 1.45, border: 0.1 });

/** Woven Mediterranean teal & gold geometric runner rug with gold end fringes (A07). */
function CafeRug({ accent }: { accent: string }) {
  const m = mats();
  const material = useMemo(() => {
    const tex = sharedInteriorTextures().rugWeave;
    // Blend subtly toward the merchant accent while preserving the woven teal-gold border pattern.
    const tint = new THREE.Color("#ffffff").lerp(new THREE.Color(accent), 0.18);
    return new THREE.MeshStandardMaterial({ color: tint, map: tex ?? undefined, roughness: 0.92 });
  }, [accent]);
  useEffect(() => () => material.dispose(), [material]);
  return (
    <group position={[0, 0.012, RUG.ahead]} rotation={[-Math.PI / 2, 0, 0]}>
      <mesh material={m.gold} raycast={NO_RAYCAST} receiveShadow>
        <planeGeometry args={[RUG.width + RUG.border * 2, RUG.depth + RUG.border * 0.6]} />
      </mesh>
      <mesh material={material} position={[0, 0, 0.002]} raycast={NO_RAYCAST} receiveShadow>
        <planeGeometry args={[RUG.width, RUG.depth]} />
      </mesh>
    </group>
  );
}

/**
 * Shelf frames, counter trim and the rug, in template coordinates (beside, never replacing, the K2 meshes).
 * `exit` is the room's exit [x, z] in the room frame; the shelf stack nearest it is left unframed.
 */
export function FurnitureDressing({ layout, counterSize, accent, exit }: {
  layout: InteriorRoomLayout; counterSize: V3; accent: string; exit: readonly [number, number];
}) {
  const [cx, cy, cz] = layout.counter.position;
  const stacks = groupBoards(layout.shelfBoards);
  const openStack = exitStackIndex(stacks, [exit[0] - layout.origin[0], exit[1] - layout.origin[2]]);
  return (
    <group name="cafe_furniture_dressing">
      {stacks.map((boards, i) => (
        <ShelfFrame key={shelfKey(boards[0])} boards={boards} open={i === openStack} />
      ))}
      <group position={[cx, 0, cz]} rotation={[0, layout.counter.yaw, 0]}>
        <group position={[0, cy + counterSize[1] / 2, 0]}>
          <CounterTrim size={counterSize} lift={cy} />
        </group>
        <CafeRug accent={accent} />
      </group>
    </group>
  );
}
