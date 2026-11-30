/**
 * P1 warm cafe dressing for the walk-in house room: sandstone walls with a wood
 * wainscot and cornice, a beamed ceiling with hanging lanterns, an arched niche
 * framing the back exit, and slim open shelf frames, counter trim and a rug for the K2 furniture.
 * Purely visual: no names the E2E or collision read, nothing raycast. All
 * geometry and materials are module constants built once and shared.
 */
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { InteriorRoomLayout, ShelfBoard } from "../world/interiorLayout";
import { exitStackIndex, shelfFrameParts } from "./shelfFrame";

export const CAFE = Object.freeze({
  wall: "#d9b98f",
  floor: "#9a6a52",
  ceiling: "#5a3a22",
  beam: "#4a2e1a",
  wainscot: "#6b4226",
  stone: "#e6cfa6",
  niche: "#b8946a",
  lanternGlow: "#ffb060",
  lanternPane: "#7a5230",
  iron: "#1f1a16",
  counterTop: "#9a6a40",
  counterPanel: "#5a3820",
});

const NO_RAYCAST = () => null;
const std = (color: string, roughness: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, ...extra });

const MAT = Object.freeze({
  ceiling: std(CAFE.ceiling, 0.85),
  beam: std(CAFE.beam, 0.75),
  wainscot: std(CAFE.wainscot, 0.6),
  stone: std(CAFE.stone, 0.9),
  niche: std(CAFE.niche, 0.95),
  iron: std(CAFE.iron, 0.5, { metalness: 0.7 }),
  glow: std(CAFE.lanternPane, 0.4, { emissive: new THREE.Color(CAFE.lanternGlow), emissiveIntensity: 0.7 }),
  counterTop: std(CAFE.counterTop, 0.45),
  counterPanel: std(CAFE.counterPanel, 0.6),
});

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const LANTERN_CAP = new THREE.ConeGeometry(0.17, 0.14, 4);
const ARCH_RING = new THREE.TorusGeometry(1.25, 0.09, 8, 24, Math.PI);
const NICHE_HALF_DISC = new THREE.CircleGeometry(1.2, 24, 0, Math.PI);

type V3 = readonly [number, number, number];

/** A scaled unit box: every slab, band and beam in the room shares one geometry. */
function Slab({ at, size, material, rotY = 0 }: { at: V3; size: V3; material: THREE.Material; rotY?: number }) {
  return <mesh geometry={UNIT_BOX} material={material} position={at as [number, number, number]} scale={size as [number, number, number]} rotation={[0, rotY, 0]} raycast={NO_RAYCAST} receiveShadow />;
}

export interface RoomSize {
  readonly w: number;
  readonly d: number;
  readonly h: number;
}

const INSET = 0.1;
const WAINSCOT_H = 1.05;
const RAIL_H = 0.06;
const CORNICE_H = 0.2;

/** One band (wainscot, rail or cornice) on each of the four inner wall faces. */
function WallBands({ room, y, height, depth, material }: { room: RoomSize; y: number; height: number; depth: number; material: THREE.Material }) {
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

export const BEAM_Z: readonly number[] = [-2.6, 0.4, 3.0];
export const LANTERN_X: readonly number[] = [-3.6, 0, 3.6];
const BEAM_SIZE: V3 = [0.22, 0.26, 0.22];

function Ceiling({ room }: { room: RoomSize }) {
  return (
    <>
      <mesh material={MAT.ceiling} position={[0, room.h - 0.02, 0]} rotation={[Math.PI / 2, 0, 0]} raycast={NO_RAYCAST}>
        <planeGeometry args={[room.w, room.d]} />
      </mesh>
      {BEAM_Z.map((z) => (
        <Slab key={z} at={[0, room.h - BEAM_SIZE[1] / 2, z]} size={[room.w - 0.2, BEAM_SIZE[1], BEAM_SIZE[2]]} material={MAT.beam} />
      ))}
    </>
  );
}

const LANTERN_Y = 3.3;

function Lantern({ x, z, top }: { x: number; z: number; top: number }) {
  const rod = top - LANTERN_Y - 0.2;
  return (
    <group position={[x, LANTERN_Y, z]}>
      <Slab at={[0, 0.2 + rod / 2, 0]} size={[0.02, rod, 0.02]} material={MAT.iron} />
      <mesh geometry={LANTERN_CAP} material={MAT.iron} position={[0, 0.17, 0]} rotation={[0, Math.PI / 4, 0]} raycast={NO_RAYCAST} />
      <Slab at={[0, 0, 0]} size={[0.2, 0.28, 0.2]} material={MAT.glow} />
      <Slab at={[0, -0.16, 0]} size={[0.24, 0.04, 0.24]} material={MAT.iron} />
    </group>
  );
}

const DOOR_HALF = 0.9;
const NICHE_SPRING = 2.4;

/** A plastered arched recess with pilasters and an archivolt framing the back-wall exit. */
function ExitNiche({ room }: { room: RoomSize }) {
  const z = -room.d / 2 + INSET + 0.005;
  const pilasterX = DOOR_HALF + 0.42;
  return (
    <group position={[0, 0, z]}>
      <Slab at={[0, NICHE_SPRING / 2, 0.005]} size={[2.4, NICHE_SPRING, 0.01]} material={MAT.niche} />
      <mesh geometry={NICHE_HALF_DISC} material={MAT.niche} position={[0, NICHE_SPRING, 0.011]} raycast={NO_RAYCAST} />
      <mesh geometry={ARCH_RING} material={MAT.stone} position={[0, NICHE_SPRING, 0.06]} raycast={NO_RAYCAST} castShadow />
      {[-pilasterX, pilasterX].map((x) => (
        <group key={x}>
          <Slab at={[x, NICHE_SPRING / 2, 0.07]} size={[0.3, NICHE_SPRING, 0.14]} material={MAT.stone} />
          <Slab at={[x, NICHE_SPRING + 0.04, 0.09]} size={[0.38, 0.08, 0.18]} material={MAT.stone} />
          <Slab at={[x, 0.08, 0.09]} size={[0.38, 0.16, 0.18]} material={MAT.stone} />
        </group>
      ))}
    </group>
  );
}

/** Walls, ceiling, lanterns and niche: everything the shell adds beyond the floor and walls. */
export function CafeShellDressing({ room }: { room: RoomSize }) {
  return (
    <group name="cafe_dressing">
      <WallBands room={room} y={WAINSCOT_H / 2} height={WAINSCOT_H} depth={0.04} material={MAT.wainscot} />
      <WallBands room={room} y={WAINSCOT_H + RAIL_H / 2} height={RAIL_H} depth={0.08} material={MAT.wainscot} />
      <WallBands room={room} y={room.h - CORNICE_H / 2 - 0.02} height={CORNICE_H} depth={0.14} material={MAT.stone} />
      <Ceiling room={room} />
      {LANTERN_X.map((x) => (
        <Lantern key={x} x={x} z={BEAM_Z[1]} top={room.h - BEAM_SIZE[1]} />
      ))}
      <ExitNiche room={room} />
    </group>
  );
}

/**
 * Slim back posts, a top cap and a lip on each board that share one x/z (shelfFrame.ts). Open-backed
 * and with no front uprights on purpose: the camera looks into the room past the shelves. The `open`
 * stack (nearest the exit) gets lips only, so nothing frames the view on entering.
 */
function ShelfFrame({ boards, open }: { boards: readonly ShelfBoard[]; open: boolean }) {
  const { posts, cap, lips } = shelfFrameParts(boards, open);
  return (
    <group>
      {posts.map((p, i) => (
        <Slab key={i} at={p.at} size={p.size} material={MAT.wainscot} />
      ))}
      {cap && <Slab at={cap.at} size={cap.size} material={MAT.wainscot} />}
      {lips.map((l, i) => (
        <Slab key={boards[i].id} at={l.at} size={l.size} material={MAT.wainscot} />
      ))}
    </group>
  );
}

const shelfKey = (b: ShelfBoard) => `${b.position[0].toFixed(2)}:${b.position[2].toFixed(2)}`;

function groupBoards(boards: readonly ShelfBoard[]): readonly (readonly ShelfBoard[])[] {
  const keys = [...new Set(boards.map(shelfKey))];
  return keys.map((k) => boards.filter((b) => shelfKey(b) === k));
}

/** Trim on a K2 counter of the given size: a lighter top slab, a plinth and two front panels. */
function CounterTrim({ size, lift }: { size: V3; lift: number }) {
  const [w, h, d] = size;
  const front = d / 2 + 0.012;
  const plinth = 0.1 + lift;
  return (
    <>
      <Slab at={[0, h / 2 + 0.03, 0.02]} size={[w + 0.12, 0.06, d + 0.12]} material={MAT.counterTop} />
      <Slab at={[0, -h / 2 - lift + plinth / 2, 0.01]} size={[w + 0.04, plinth, d + 0.04]} material={MAT.counterPanel} />
      {[-1, 1].map((s) => (
        <Slab key={s} at={[(s * w) / 4, 0.02, front]} size={[w / 2 - 0.14, h - 0.36, 0.02]} material={MAT.counterPanel} />
      ))}
    </>
  );
}

const RUG = Object.freeze({ width: 2.6, depth: 1.6, ahead: 1.35, border: 0.12 });

const RUG_WEAVE = new THREE.Color("#8e2f3c");

/** The accent dyed with a deep wine red (colour multiply), so even a pale accent reads as a rug on terracotta. */
const rugTone = (accent: string) => `#${new THREE.Color(accent).multiply(RUG_WEAVE).getHexString()}`;

/** A rug in the merchant's accent on the customer side of the counter. */
function CafeRug({ accent }: { accent: string }) {
  const material = useMemo(() => std(rugTone(accent), 0.95), [accent]);
  useEffect(() => () => material.dispose(), [material]);
  return (
    <group position={[0, 0.012, RUG.ahead]} rotation={[-Math.PI / 2, 0, 0]}>
      <mesh material={MAT.counterPanel} raycast={NO_RAYCAST} receiveShadow>
        <planeGeometry args={[RUG.width + RUG.border * 2, RUG.depth + RUG.border * 2]} />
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
export function FurnitureDressing({ layout, counterSize, accent, exit }: { layout: InteriorRoomLayout; counterSize: V3; accent: string; exit: readonly [number, number] }) {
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
