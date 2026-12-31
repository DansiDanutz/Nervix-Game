import { Suspense, useCallback, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { WorldLabel } from "./WorldLabel";
import { useFrame } from "@react-three/fiber";
import type { HouseDoor } from "./HouseDoors";
import type { WorldHouse } from "../net/api/world";
import { useK2Kit } from "../world3d/MerchantHouse";
import { ProductDisplays } from "../world3d/ProductDisplays";
import { InteriorMerchantNpc } from "../world3d/MerchantNpcs";
import { interiorTemplate, selectVariant, type InteriorTemplate } from "../world/interiorTemplate";
import { interiorRoomLayout, ROOM_FRAME, type InteriorRoomLayout } from "../world/interiorLayout";
import { useHouseSnapshot } from "../world/useHouseSnapshot";
import { productSelection } from "../ui/ProductCardModel";
import { useQuality } from "../render/qualityStore";
import { bakedRoomFor, type BakedRoom } from "../world/bakedRooms";
import { BakedRoomScene } from "./BakedRoomScene";
import { CAFE, CafeShellDressing, FurnitureDressing } from "./InteriorDressing";
import { FLOOR_TILE, speckleSequence } from "./floorTile";
import { sharedInteriorTextures } from "./interiorTextures";

const ROOM = { w: ROOM_FRAME.width, d: ROOM_FRAME.depth, h: ROOM_FRAME.height };
/** The room has no plot of its own yet (B2): every house uses the K2 medium template. */
const ROOM_SIZE_CLASS = "medium";
/** P1 warm cafe palette: worn terracotta floor, sandstone walls (the ceiling and trim live in InteriorDressing). */
const FLOOR = CAFE.floor;
const WALL = CAFE.wall;
const WOOD = "#6b4423";
const SHELF = "#8a6a48";
const COUNTER_SIZE: [number, number, number] = [1.6, 1.0, 0.6];
const EXIT_Z = -ROOM.d / 2 + 0.6;
const EXIT_REACH = 2.4;
/** The exit door's [x, z] in the room frame (the RoomShell door on the far wall). */
const EXIT_XZ: readonly [number, number] = Object.freeze([0, EXIT_Z]) as readonly [number, number];
const TILE = Object.freeze({ px: 128, perMetre: 0.75 });
const SHADOW_TIERS: ReadonlySet<string> = new Set(["high", "ultra"]);
const CEILING_SHADOW_MAP = 512;

/** A worn terracotta tile texture: darker grout, per-tile tone and faint wear flecks (built once, shared by every room). */
function makeTileTexture(): THREE.CanvasTexture | null {
  const canvas = document.createElement("canvas");
  canvas.width = TILE.px * 2;
  canvas.height = TILE.px * 2;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const g = FLOOR_TILE.groutPx;
  FLOOR_TILE.tones.forEach((tone, i) => {
    const x0 = (i % 2) * TILE.px;
    const y0 = Math.floor(i / 2) * TILE.px;
    ctx.fillStyle = FLOOR_TILE.grout;
    ctx.fillRect(x0, y0, TILE.px, TILE.px);
    ctx.fillStyle = tone;
    ctx.fillRect(x0 + g, y0 + g, TILE.px - 2 * g, TILE.px - 2 * g);
    const r = speckleSequence(i + 1, FLOOR_TILE.specklesPerTile * 3);
    for (let k = 0; k < FLOOR_TILE.specklesPerTile; k++) {
      ctx.fillStyle = r[k * 3 + 2] < 0.5 ? `rgba(40,28,20,${FLOOR_TILE.speckleAlpha})` : `rgba(235,215,190,${FLOOR_TILE.speckleAlpha})`;
      ctx.fillRect(x0 + g + r[k * 3] * (TILE.px - 2 * g - 4), y0 + g + r[k * 3 + 1] * (TILE.px - 2 * g - 4), 4, 4);
    }
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(ROOM.w * TILE.perMetre, ROOM.d * TILE.perMetre);
  texture.anisotropy = 8;
  return texture;
}

let floorTexture: THREE.CanvasTexture | null | undefined;
const sharedFloorTexture = () => (floorTexture === undefined ? (floorTexture = makeTileTexture()) : floorTexture);
/**
 * The shop's own light, on top of the place's dim hemisphere and key light (SceneView). Point
 * lights fall off physically (decay 2), so the earlier 12 and 8 lit the slate walls to a mean
 * luma near 33/255 on both backends: a shop read as a cellar. A warm fill and stronger ceiling
 * lights bring the room to a lit-shop level without changing its colours or the tone mapping.
 */
const INTERIOR_LIGHT = Object.freeze({
  fill: Object.freeze({ intensity: 1.05, sky: "#fff4e2", ground: "#9a6c4a" }),
  ceiling: Object.freeze({ intensity: 52, distance: 18, colour: "#ffd298" }),
  counter: Object.freeze({ intensity: 36, distance: 13, colour: "#ffd490" }),
  windowSun: Object.freeze({ intensity: 2.1, colour: "#ffcf8e" }),
});

/** The room shell: floor, sandstone ashlar walls, the exit door on the far wall and its label. */
function RoomShell({ accent, nearExit }: { accent: string; nearExit: boolean }) {
  const floorMap = useMemo(() => sharedFloorTexture(), []);
  const wallMap = useMemo(() => sharedInteriorTextures().wallStone, []);
  return (
    <>
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[ROOM.w, ROOM.d]} />
        <meshStandardMaterial color={floorMap ? "#ffffff" : FLOOR} map={floorMap} roughness={0.85} />
      </mesh>
      {[
        [0, ROOM.h / 2, -ROOM.d / 2, ROOM.w, 0.2],
        [0, ROOM.h / 2, ROOM.d / 2, ROOM.w, 0.2],
        [-ROOM.w / 2, ROOM.h / 2, 0, 0.2, ROOM.d],
        [ROOM.w / 2, ROOM.h / 2, 0, 0.2, ROOM.d],
      ].map(([x, y, z, w, d], i) => (
        <mesh key={i} position={[x, y, z]} receiveShadow>
          <boxGeometry args={[w, ROOM.h, d]} />
          <meshStandardMaterial color={wallMap ? "#ffffff" : WALL} map={wallMap} roughness={0.92} />
        </mesh>
      ))}
      <CafeShellDressing room={ROOM} />
      <mesh position={[0, 1.2, -ROOM.d / 2 + 0.15]}>
        <boxGeometry args={[1.8, 2.4, 0.12]} />
        <meshStandardMaterial color={accent} roughness={0.6} />
      </mesh>
      <ExitLabel z={-ROOM.d / 2 + 0.3} near={nearExit} />
    </>
  );
}

/** K2 template furniture in template coordinates: shelf boards under the display slots and the counter. */
function TemplateFurniture({ layout, accent }: { layout: InteriorRoomLayout; accent: string }) {
  return (
    <>
      <FurnitureDressing layout={layout} counterSize={COUNTER_SIZE} accent={accent} exit={EXIT_XZ} />
      {layout.shelfBoards.map((b) => (
        <mesh key={b.id} name={`interior_${b.id}`} position={b.position as [number, number, number]} castShadow receiveShadow>
          <boxGeometry args={b.size as [number, number, number]} />
          <meshStandardMaterial color={SHELF} roughness={0.7} />
        </mesh>
      ))}
      <mesh
        name="interior_counter"
        position={[layout.counter.position[0], layout.counter.position[1] + COUNTER_SIZE[1] / 2, layout.counter.position[2]]}
        rotation={[0, layout.counter.yaw, 0]}
        castShadow>
        <boxGeometry args={COUNTER_SIZE} />
        <meshStandardMaterial color={WOOD} roughness={0.55} />
      </mesh>
    </>
  );
}

/** Products from the house panel's snapshot on the template slots, and the merchant's NPC at the station. */
function TemplateContents({ door, house, template, accent }: { door: HouseDoor; house: WorldHouse | null; template: InteriorTemplate; accent: string }) {
  const layout = useMemo(() => interiorRoomLayout(template), [template]);
  const listings = useHouseSnapshot(door.propertyId);
  const onSelect = useCallback((id: string) => productSelection.select(door.propertyId, id), [door.propertyId]);
  return (
    <group name="interior_template" position={layout.origin as [number, number, number]} userData={{ variant: template.variantId }}>
      <TemplateFurniture layout={layout} accent={accent} />
      <ProductDisplays house={listings} slots={template.displaySlots} onSelect={onSelect} />
      <InteriorMerchantNpc house={house} station={template.npcStation} />
    </group>
  );
}

const EXIT_FRONT_Z = ROOM.d / 2 - 0.25;

/** Follows whether the local player is within reach of the exit at `z`. */
function useNearExit(z: number): boolean {
  const [near, setNear] = useState(false);
  const last = useRef(false);
  useFrame(({ scene }) => {
    const player = scene.getObjectByName("player");
    if (!player) return;
    const now = Math.hypot(player.position.x, player.position.z - z) < EXIT_REACH;
    if (now === last.current) return;
    last.current = now;
    setNear(now);
  });
  return near;
}

function ExitLabel({ z, near }: { z: number; near: boolean }) {
  return (
    <WorldLabel position={[0, 3.0, z]} center distanceFactor={9}>
      <div className="door-label">
        <strong>Exit to plaza</strong>
        <small>{near ? "press E" : "walk here"}</small>
      </div>
    </WorldLabel>
  );
}

/** A house with its own room built and lit in Blender (world/bakedRooms.ts); its one exit is the door you came in by. */
function OwnRoom({ door, house, room }: { door: HouseDoor; house: WorldHouse | null; room: BakedRoom }) {
  const near = useNearExit(EXIT_FRONT_Z);
  const listings = useHouseSnapshot(door.propertyId);
  const onSelect = useCallback((id: string) => productSelection.select(door.propertyId, id), [door.propertyId]);
  return (
    <group name="nervix_interior" userData={{ room: room.id }}>
      <Suspense fallback={null}>
        <BakedRoomScene room={room} name={house?.merchantName ?? door.label} accent={house?.accent ?? door.trim} />
      </Suspense>
      <ProductDisplays house={listings} slots={room.template.displaySlots} onSelect={onSelect} />
      <InteriorMerchantNpc house={house} station={room.template.npcStation} />
      <ExitLabel z={EXIT_FRONT_Z} near={near} />
    </group>
  );
}

export function InteriorRoom(props: { door: HouseDoor; house: WorldHouse | null }) {
  const room = bakedRoomFor(props.door.propertyId);
  return room ? <OwnRoom {...props} room={room} /> : <SharedRoom {...props} />;
}

/**
 * A physical walk-in room: the shell keeps its frame, bounds and exits; the furnishings come from
 * the K2 interior template (B4) with live listings (P3/P4) and the AI representative (C8).
 * `house` is the world-directory entry (null: not listed, so no NPC). Identity is never baked here.
 */
function SharedRoom({ door, house }: { door: HouseDoor; house: WorldHouse | null }) {
  const nearExit = useNearExit(EXIT_Z);
  const kit = useK2Kit();
  const template = useMemo(() => (kit ? interiorTemplate(selectVariant(kit, door.propertyId, ROOM_SIZE_CLASS)) : null), [kit, door.propertyId]);
  const accent = house?.accent ?? door.trim;
  const shadows = SHADOW_TIERS.has(useQuality().tier);

  return (
    <group name="nervix_interior">
      <RoomShell accent={accent} nearExit={nearExit} />
      {template && <TemplateContents door={door} house={house} template={template} accent={accent} />}
      <hemisphereLight intensity={INTERIOR_LIGHT.fill.intensity} color={INTERIOR_LIGHT.fill.sky} groundColor={INTERIOR_LIGHT.fill.ground} />
      {/* Golden-hour sunlight streaming through the left arched window across the floor and counter */}
      <directionalLight position={[-9, 6.2, 1.2]} intensity={INTERIOR_LIGHT.windowSun.intensity} color={INTERIOR_LIGHT.windowSun.colour} />
      <pointLight
        position={[0, ROOM.h - 0.6, 0]}
        intensity={INTERIOR_LIGHT.ceiling.intensity}
        distance={INTERIOR_LIGHT.ceiling.distance}
        color={INTERIOR_LIGHT.ceiling.colour}
        castShadow={shadows}
        shadow-mapSize={[CEILING_SHADOW_MAP, CEILING_SHADOW_MAP]}
        shadow-bias={-0.002}
      />
      <pointLight position={[0, 3.2, 1.5]} intensity={INTERIOR_LIGHT.counter.intensity} distance={INTERIOR_LIGHT.counter.distance} color={INTERIOR_LIGHT.counter.colour} />
    </group>
  );
}
