/**
 * P2: a wrought-iron bracket sign beside a Blender-built plaza door, in the
 * door's local frame (local +z points out of the facade). A dark iron arm
 * projects from the wall with a curled tip and two chain links; a carved wood
 * board (paintCarvedSignboard) hangs from it. Textures are cached per label and
 * accent; geometry and iron material are module constants shared by every sign.
 * Medium tier and above give the board a slow idle sway from one useFrame that
 * writes rotation.z through a ref (no per-frame allocation).
 */
import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { carvedSignKey, carvedSignSpec, paintCarvedSignboard } from "../world/signboard";
import { useQuality } from "../render/qualityStore";
import { variantHash } from "../world/interiorTemplate";

/** Where the arm leaves the wall, relative to the door centre (m). Left of the door (-x) so the board stays out of the sky band of the street-walk start view. */
const ARM_ORIGIN: readonly [number, number, number] = [-1.55, 3.0, -0.05];
const ARM_LENGTH = 0.9;
const ARM_RADIUS = 0.022;
const BOARD = Object.freeze({ width: 0.84, height: 0.26, depth: 0.045 });
/** The board hangs this far below the arm (chain length plus links), m. */
const HANG = 0.17;
const SWAY = Object.freeze({ amplitude: 0.035, speed: 1.1 });

const IRON = new THREE.MeshStandardMaterial({ color: "#1c1917", roughness: 0.55, metalness: 0.75 });
const BOARD_EDGE = new THREE.MeshStandardMaterial({ color: "#4a2a14", roughness: 0.8 });
const ARM_GEOMETRY = new THREE.CylinderGeometry(ARM_RADIUS, ARM_RADIUS, ARM_LENGTH, 8);
const BRACE_GEOMETRY = new THREE.CylinderGeometry(ARM_RADIUS * 0.7, ARM_RADIUS * 0.7, 0.62, 8);
const CURL_GEOMETRY = new THREE.TorusGeometry(0.09, ARM_RADIUS * 0.8, 6, 16, Math.PI * 1.5);
const PLATE_GEOMETRY = new THREE.BoxGeometry(0.16, 0.34, 0.02);
const LINK_GEOMETRY = new THREE.TorusGeometry(0.03, 0.007, 5, 10);
const BOARD_GEOMETRY = new THREE.BoxGeometry(BOARD.depth, BOARD.height, BOARD.width);
/** Link centres along the arm (fraction of its length). */
const CHAIN_AT: readonly number[] = [0.22, 0.9];

const boardMaterials = new Map<string, THREE.Material[]>();

/** Wood edges on four faces, the carved face on both broad (±x) faces. Cached per label and accent. */
function boardMaterial(label: string, accent: string): THREE.Material[] | null {
  const key = carvedSignKey({ label, accent });
  const cached = boardMaterials.get(key);
  if (cached) return cached;
  const canvas = document.createElement("canvas");
  if (!paintCarvedSignboard(canvas, carvedSignSpec({ label, accent }))) return null;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const face = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.62, metalness: 0.05 });
  const materials = [face, face, BOARD_EDGE, BOARD_EDGE, BOARD_EDGE, BOARD_EDGE];
  boardMaterials.set(key, materials);
  return materials;
}

function Bracket() {
  return (
    <>
      <mesh geometry={PLATE_GEOMETRY} material={IRON} position={[0, -0.04, 0.01]} castShadow />
      <mesh geometry={ARM_GEOMETRY} material={IRON} position={[0, 0, ARM_LENGTH / 2]} rotation={[Math.PI / 2, 0, 0]} castShadow />
      <mesh geometry={BRACE_GEOMETRY} material={IRON} position={[0, -0.18, 0.27]} rotation={[Math.PI / 2 - 0.62, 0, 0]} castShadow />
      <mesh geometry={CURL_GEOMETRY} material={IRON} position={[0, 0.09, ARM_LENGTH - 0.02]} rotation={[0, Math.PI / 2, Math.PI]} />
    </>
  );
}

function HangingBoard({ label, accent, phase }: { label: string; accent: string; phase: number }) {
  const swing = useRef<THREE.Group>(null);
  const { tier } = useQuality();
  const sways = tier !== "low";
  const materials = useMemo(() => boardMaterial(label, accent), [label, accent]);
  useFrame(({ clock }) => {
    const g = swing.current;
    if (!g) return;
    g.rotation.z = sways ? Math.sin(clock.elapsedTime * SWAY.speed + phase) * SWAY.amplitude : 0;
  });
  if (!materials) return null;
  const mid = (CHAIN_AT[0] + CHAIN_AT[1]) / 2;
  return (
    <group ref={swing} position={[0, 0, 0]}>
      {CHAIN_AT.map((t) => (
        <group key={t} position={[0, 0, ARM_LENGTH * t]}>
          <mesh geometry={LINK_GEOMETRY} material={IRON} position={[0, -0.04, 0]} rotation={[0, Math.PI / 2, 0]} />
          <mesh geometry={LINK_GEOMETRY} material={IRON} position={[0, -0.1, 0]} />
        </group>
      ))}
      <mesh
        name="bracket_sign_board"
        geometry={BOARD_GEOMETRY}
        material={materials}
        position={[0, -HANG - BOARD.height / 2, ARM_LENGTH * mid]}
        castShadow
        raycast={() => null}
      />
    </group>
  );
}

/** Mount inside a door's group (door-local frame). Purely decorative: never raycast. */
export function BracketSign({ id, label, accent }: { id: string; label: string; accent: string }) {
  const phase = useMemo(() => (variantHash(id) % 628) / 100, [id]);
  return (
    <group name={`bracket_sign_${id}`} position={ARM_ORIGIN as [number, number, number]}>
      <Bracket />
      <HangingBoard label={label} accent={accent} phase={phase} />
    </group>
  );
}
