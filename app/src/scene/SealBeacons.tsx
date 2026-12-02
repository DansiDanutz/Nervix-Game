import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { Marker } from "./marker";
import { advanceSeconds } from "./worldSeconds";
import { BEACON_RADIUS_M, BEACON_THICKNESS_M, beaconName, beaconPose, beaconSpots, type BeaconSpot } from "../world/sealBeacons";

/** A deep gold that still reads as gold after the arrival's bloom and view transform (a pale one washes out to cream), and the darker rim. */
const SEAL_GOLD = "#f0b030";
const RIM_GOLD = "#96590f";
const RIM_TUBE_M = 0.025;
const FACE_SEGMENTS = 40;
/** The embossed boss at the centre of each face, as a share of the seal's radius. */
const BOSS_SHARE = 0.45;

const prefersStill = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

/**
 * One hovering seal: a gold medallion on edge, turning slowly and bobbing. Unlit materials only:
 * a light added at run time would change every lit material's program and recompile the square.
 */
function SealBeacon({ spot }: { spot: BeaconSpot }) {
  const group = useRef<THREE.Group>(null);
  const still = useMemo(prefersStill, []);
  /** Drawn time since this beacon appeared (worldSeconds.ts: the fiber clock restarts when the loop mode changes). */
  const age = useRef(0);
  useFrame((_, delta) => {
    const g = group.current;
    if (!g) return;
    age.current = advanceSeconds(age.current, delta);
    const pose = beaconPose(age.current, still);
    g.position.y = pose.y;
    g.rotation.y = pose.yaw;
  });
  const start = beaconPose(0, still);
  return (
    <group ref={group} name={beaconName(spot.seal)} position={[spot.x, start.y, spot.z]} userData={{ landmark: spot.landmark }}>
      {/* The medallion stands on edge: the cylinder's axis (y) is turned to face the viewer's side. */}
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[BEACON_RADIUS_M, BEACON_RADIUS_M, BEACON_THICKNESS_M, FACE_SEGMENTS]} />
        <meshBasicMaterial color={SEAL_GOLD} />
      </mesh>
      <mesh>
        <torusGeometry args={[BEACON_RADIUS_M, RIM_TUBE_M, 10, FACE_SEGMENTS]} />
        <meshBasicMaterial color={RIM_GOLD} />
      </mesh>
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[BEACON_RADIUS_M * BOSS_SHARE, BEACON_RADIUS_M * BOSS_SHARE, BEACON_THICKNESS_M * 1.6, FACE_SEGMENTS]} />
        <meshBasicMaterial color={RIM_GOLD} />
      </mesh>
    </group>
  );
}

/**
 * The seals of the Lost Seals quest, shown where they can be recovered right now (world/sealBeacons.ts).
 * Drawn from the same markers as the HUD prompt, so the beacon and the prompt can never disagree.
 */
export function SealBeacons({ markers, toward }: { markers: readonly Marker[]; toward: Readonly<{ x: number; z: number }> }) {
  const { x, z } = toward;
  const spots = useMemo(() => beaconSpots(markers, { x, z }), [markers, x, z]);
  return (
    <>
      {spots.map((spot) => (
        <SealBeacon key={spot.seal} spot={spot} />
      ))}
    </>
  );
}
