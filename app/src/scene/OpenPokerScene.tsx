import { useGLTF } from "@react-three/drei";
import { WorldLabel } from "./WorldLabel";
import type { Anchor, SalonLightPoint } from "./slice";
import { VENUE_LABEL } from "../world/place";
import { useLitClone } from "./metalReflection";
import { ARRIVAL_MATERIAL_GRADE } from "./materialGrade";
import { useNearFade } from "./useNearFade";
import { isDeliberateClick } from "./clickGuard";
import { CASINO_EAST_PORTAL_DOOR } from "../player/groundHeight";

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

/**
 * A17 salon from Blender. Lighting approximates the Blender render: warm sun from the left windows.
 * The salon's merchant door is labelled once, by HouseDoors (blockout) from SceneView. `openplayersDoor` and
 * `houseLabel` are still passed by SceneView and are unused here (follow-up: drop them there).
 */
export function SalonScene({
  exit,
  chandeliers = [],
  innerDoors,
}: {
  exit: Anchor;
  openplayersDoor: Anchor;
  houseLabel: string | null;
  chandeliers?: readonly SalonLightPoint[];
  innerDoors?: Anchor;
}) {
  const root = useShadowed(SALON_GLB);
  const lights = chandeliers.length > 0 ? chandeliers : FALLBACK_LIGHTS;
  return (
    <group name="openpoker_salon">
      <primitive object={root} />
      <ambientLight intensity={0.35} color="#ffdcb0" />
      <directionalLight position={[-12, 9, 2]} intensity={2.4} color="#ffc98a" castShadow shadow-mapSize-width={1024} shadow-mapSize-height={1024} />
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
      {innerDoors && (
        <WorldLabel position={[innerDoors.x, 3.2, innerDoors.z]} center distanceFactor={9}>
          <div className="door-label" data-testid="label-poker-salon">
            <strong>Poker Salon</strong>
            <small>through the spade doors</small>
          </div>
        </WorldLabel>
      )}
      <WorldLabel position={[exit.x, 2.6, exit.z]} center distanceFactor={9}>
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

useGLTF.preload(SALON_GLB);
useGLTF.preload(FACADE_GLB);
