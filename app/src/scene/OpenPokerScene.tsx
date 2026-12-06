import { useEffect, useMemo } from "react";
import { useGLTF } from "@react-three/drei";
import type * as THREE from "three";
import { WorldLabel } from "./WorldLabel";
import type { Anchor, SalonLightPoint } from "./slice";
import { VENUE_LABEL } from "../world/place";
import { useLitClone } from "./metalReflection";
import { ARRIVAL_MATERIAL_GRADE } from "./materialGrade";
import { useNearFade } from "./useNearFade";
import { isDeliberateClick } from "./clickGuard";
import { CASINO_EAST_PORTAL_DOOR } from "../player/groundHeight";
import { Receptionist } from "./Receptionist";
import { ExitDaylight, SunPatches } from "./SunPatches";
import { CityVista, CofferedCeiling, TableLamps } from "./SalonDecor";
import { SunMotes, TableChampagne } from "./SalonAir";
import { SalonGlow } from "./SalonGlow";
import { RouletteDressing, SalonPaintings } from "./SalonArt";
import { OpenPlayersSign, TableHands } from "./SalonDetails";
import { CasinoFloor } from "./CasinoFloor";
import { SALON_INNER_DOOR } from "./closedOpenings";
import { SALON_EXIT_LABEL, SALON_FILL, SALON_SUN, SALON_WINDOW_GLOW, SALON_WINDOW_MATERIAL, salonCastsShadow } from "./salonLook";

export const SALON_GLB = "/slice/nervix_openpoker_salon.glb";
export const FACADE_GLB = "/slice/nervix_openpoker_facade.glb";

/** Warm interior bounce: what the gold and brass reflect (the salon's cream stone and wood floor). */
const REFLECT_SKY = "#f3dcb8";
const REFLECT_GROUND = "#8a5a3c";

/**
 * Warm chandelier bulbs over the reception. Unshadowed point lights only, capped by MAX_SALON_CHANDELIERS
 * (slice.ts), so the WebGPU and WebGL forward passes stay inside the interior light budget.
 */
export const CHANDELIER_LIGHT = { intensity: 26, distance: 13, decay: 1.6, colour: "#ffbf73" } as const;
/** Lights used when an older manifest carries no chandelier points. */
const FALLBACK_LIGHTS: readonly SalonLightPoint[] = [
  { x: -4, y: 3, z: 4 },
  { x: 4, y: 3, z: -2 },
];

function useShadowed(url: string, grade?: typeof ARRIVAL_MATERIAL_GRADE) {
  const { scene } = useGLTF(url);
  return useLitClone(scene, REFLECT_SKY, REFLECT_GROUND, grade);
}

const materialsOf = (mesh: THREE.Mesh): THREE.Material[] => (Array.isArray(mesh.material) ? mesh.material : [mesh.material]);

/**
 * The salon clone, lit for the game: glass, window panes and light fittings stop casting shadow maps
 * (salonLook.ts), so the sun reaches the floor through the west windows, and the window panes glow
 * at the salon's strength instead of blowing out to flat white. The window material is cloned per
 * salon instance, so the shared GLTF cache (and the facade and plaza that reuse it) is untouched.
 */
function useSalonModel() {
  const root = useShadowed(SALON_GLB);
  const model = useMemo(() => {
    const dimmed = new Map<THREE.Material, THREE.Material>();
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const materials = materialsOf(mesh);
      mesh.castShadow = materials.every((m) => salonCastsShadow(m.name));
      if (!materials.some((m) => m.name === SALON_WINDOW_MATERIAL)) return;
      const swap = (m: THREE.Material) => {
        if (m.name !== SALON_WINDOW_MATERIAL) return m;
        const known = dimmed.get(m);
        if (known) return known;
        const copy = (m as THREE.MeshStandardMaterial).clone();
        copy.emissiveIntensity = SALON_WINDOW_GLOW;
        dimmed.set(m, copy);
        return copy;
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
    });
    return { root, owned: [...dimmed.values()] };
  }, [root]);
  // The dimmed window copies belong to this salon instance: free them when it leaves.
  useEffect(() => () => model.owned.forEach((m) => m.dispose()), [model]);
  return model.root;
}

/** Stone rails across the three upper arches, so the gallery view is a balcony, not a door. */
function GalleryRails() {
  return (
    <group name="salon_gallery_rails">
      {[-4.4, 0, 4.4].map((x) => (
        <group key={x} position={[x, 4.55, -8.75]}>
          <mesh castShadow>
            <boxGeometry args={[2.05, 0.08, 0.08]} />
            <meshStandardMaterial color="#e6d7c3" roughness={0.7} />
          </mesh>
          {[-0.8, -0.4, 0, 0.4, 0.8].map((dx) => (
            <mesh key={dx} position={[dx, -0.28, 0]}>
              <boxGeometry args={[0.06, 0.5, 0.06]} />
              <meshStandardMaterial color="#e6d7c3" roughness={0.7} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  );
}

/** Plum leaves pulled shut across the inner spade opening. The hall beyond is not a room. */
function ShutInnerDoors() {
  const leaf = SALON_INNER_DOOR.width / 2 - 0.04;
  return (
    <group name="salon_inner_doors_shut" position={[SALON_INNER_DOOR.x, 0, SALON_INNER_DOOR.z]}>
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * leaf / 2, 1.55, 0]} castShadow>
          <boxGeometry args={[leaf, 3.05, 0.08]} />
          <meshStandardMaterial color="#4a2030" roughness={0.55} />
        </mesh>
      ))}
      <mesh position={[0, 3.12, 0]}>
        <boxGeometry args={[SALON_INNER_DOOR.width, 0.08, 0.1]} />
        <meshStandardMaterial color="#c99a52" metalness={0.6} roughness={0.35} />
      </mesh>
    </group>
  );
}

/**
 * A17 salon from Blender. Lighting approximates the Blender render: warm sun from the left windows.
 * The salon's merchant door is labelled once, by HouseDoors (blockout) from SceneView; `houseLabel` is
 * painted on the sign board over that door. `openplayersDoor` is still passed by SceneView and unused here.
 */
export function SalonScene({
  exit,
  chandeliers = [],
  innerDoors,
  reception,
  houseLabel,
}: {
  exit: Anchor;
  openplayersDoor: Anchor;
  houseLabel: string | null;
  chandeliers?: readonly SalonLightPoint[];
  innerDoors?: Anchor;
  reception?: Anchor;
}) {
  const root = useSalonModel();
  const lights = chandeliers.length > 0 ? chandeliers : FALLBACK_LIGHTS;
  return (
    <group name="openpoker_salon">
      <primitive object={root} />
      <ambientLight intensity={SALON_FILL.ambient} color="#ffdcb0" />
      <directionalLight
        position={[...SALON_SUN.position]}
        intensity={SALON_SUN.intensity}
        color={SALON_SUN.colour}
        castShadow
        shadow-mapSize-width={SALON_SUN.shadowMapSize}
        shadow-mapSize-height={SALON_SUN.shadowMapSize}
        shadow-bias={SALON_SUN.shadowBias}
        shadow-normalBias={SALON_SUN.shadowNormalBias}
        shadow-camera-left={-SALON_SUN.shadowExtent}
        shadow-camera-right={SALON_SUN.shadowExtent}
        shadow-camera-top={SALON_SUN.shadowExtent}
        shadow-camera-bottom={-SALON_SUN.shadowExtent}
        shadow-camera-near={1}
        shadow-camera-far={40}
      />
      {lights.map((p) => (
        <pointLight
          key={`${p.x},${p.y},${p.z}`}
          position={[p.x, p.y, p.z]}
          intensity={CHANDELIER_LIGHT.intensity}
          distance={CHANDELIER_LIGHT.distance}
          decay={CHANDELIER_LIGHT.decay}
          color={CHANDELIER_LIGHT.colour}
        />
      ))}
      {innerDoors && <ShutInnerDoors />}
      <GalleryRails />
      <SunPatches />
      <ExitDaylight x={exit.x} />
      <CofferedCeiling />
      <TableLamps />
      <CityVista />
      <OpenPlayersSign houseLabel={houseLabel} />
      <TableHands />
      <CasinoFloor />
      <SalonPaintings />
      <RouletteDressing />
      <SunMotes />
      <TableChampagne />
      <SalonGlow />
      {reception && <Receptionist spot={reception} />}
      <WorldLabel position={[exit.x, SALON_EXIT_LABEL.height, exit.z]} center distanceFactor={SALON_EXIT_LABEL.distanceFactor} nearDistance={SALON_EXIT_LABEL.nearDistance}>
        <div className="door-label">
          <strong>Plaza</strong>
          <small>exit</small>
        </div>
      </WorldLabel>
    </group>
  );
}

/** A16 facade from Blender, drawn exactly where Blender placed it (district frame). */
export function FacadeModel({ door, onClickDoor }: { door: Anchor; onClickDoor: () => void }) {
  // The facade stands on the arrival square: same gold/plum correction as the square itself.
  const root = useShadowed(FACADE_GLB, ARRIVAL_MATERIAL_GRADE);
  const label = useNearFade<HTMLDivElement>(door.x, door.z);
  const east = CASINO_EAST_PORTAL_DOOR;
  const eastLabel = useNearFade<HTMLDivElement>(east.x, east.z);
  const eastOut = 0.25 * Math.SQRT1_2;
  const handleDoorClick = (e: { stopPropagation: () => void; delta: number }) => {
    e.stopPropagation();
    if (!isDeliberateClick(e.delta)) return;
    onClickDoor();
  };
  return (
    <group name="openpoker_facade">
      <primitive object={root} />
      {/* Main fountain-facing casino doorway: hitbox spans the full visual reveal and door arch. */}
      <mesh position={[door.x, 2.2, door.z + 0.55]} onClick={handleDoorClick} userData-door="openpoker">
        <boxGeometry args={[2.6, 3.4, 1.3]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      <WorldLabel position={[door.x, 4.2, door.z]} center distanceFactor={11}>
        <div ref={label} className="door-label" data-testid="label-openpoker">
          <strong>{VENUE_LABEL}</strong>
          <small>open platform venue · E or click</small>
        </div>
      </WorldLabel>
      {/* Canted 45-deg east red-carpet portal facing the spawn street: second interactive entrance. */}
      <mesh
        position={[east.x + eastOut, 2.3, east.z + eastOut]}
        rotation={[0, east.yaw, 0]}
        onClick={handleDoorClick}
        userData-door="openpoker-east">
        <boxGeometry args={[2.4, 3.2, 0.8]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      <WorldLabel position={[east.x, 3.6, east.z]} center distanceFactor={11}>
        <div ref={eastLabel} className="door-label" data-testid="label-openpoker-east">
          <strong>{VENUE_LABEL}</strong>
          <small>open platform venue · E or click</small>
        </div>
      </WorldLabel>
    </group>
  );
}

