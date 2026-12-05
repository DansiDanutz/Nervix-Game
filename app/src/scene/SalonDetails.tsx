import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { SEAT_SOURCE } from "../world/seats";
import {
  CARD,
  CHIPS,
  COMMUNITY_CARDS,
  CREST,
  DEALER_BUTTON,
  SIGN,
  chipStacks,
  communityCards,
  dealerButton,
  signText,
  type Chip,
  type TableSpot,
} from "./salonDetailsModel";
import { cardTexture, crestTexture, dealerFaceTexture, signTexture } from "./salonPaint";

/** Faces the hall from the east wall (normal -x); the texture's right runs toward the entrance (+z). */
const FACE_WEST = -Math.PI / 2;
const FLAT = -Math.PI / 2;
const GOLD = "#c99a52";

const POKER_TABLES: readonly TableSpot[] = SEAT_SOURCE.tables.map((t) => ({ id: t.id, x: t.center[0], z: t.center[1], seatAnglesDeg: t.seat_angles_deg }));
/** The alcove card table (openpoker_salon.py CARD_C, runtime z = -y): cards only, its seats are not playable. */
const ALCOVE_TABLE = Object.freeze({ x: 5.3, z: 1.6 });

/** The house's name painted on the board over the OpenPlayers door, and the crest banner above it. */
export function OpenPlayersSign({ houseLabel }: { houseLabel: string | null }) {
  const text = signText(houseLabel);
  const sign = useMemo(() => signTexture(text), [text]);
  const crest = useMemo(() => crestTexture(CREST.width, CREST.height), []);
  useEffect(() => () => sign.dispose(), [sign]);
  useEffect(() => () => crest.dispose(), [crest]);
  const rodY = CREST.y + CREST.height / 2 + 0.03;
  return (
    <group name="salon_openplayers_sign">
      <mesh position={[SIGN.x, SIGN.y, SIGN.z]} rotation={[0, FACE_WEST, 0]} name="openplayers_sign_face">
        <planeGeometry args={[SIGN.width, SIGN.height]} />
        <meshStandardMaterial map={sign} roughness={0.6} metalness={0.1} />
      </mesh>
      <mesh position={[CREST.x, CREST.y, CREST.z]} rotation={[0, FACE_WEST, 0]} name="openplayers_crest">
        <planeGeometry args={[CREST.width, CREST.height]} />
        <meshStandardMaterial map={crest} roughness={0.85} alphaTest={0.5} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[CREST.x - 0.03, rodY, CREST.z]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.018, 0.018, CREST.width + 0.24, 10]} />
        <meshStandardMaterial color={GOLD} metalness={0.7} roughness={0.35} />
      </mesh>
      {[-1, 1].map((side) => (
        <mesh key={side} position={[CREST.x - 0.03, rodY, CREST.z + side * (CREST.width / 2 + 0.14)]}>
          <sphereGeometry args={[0.035, 12, 10]} />
          <meshStandardMaterial color={GOLD} metalness={0.7} roughness={0.35} />
        </mesh>
      ))}
    </group>
  );
}

function useCardTextures() {
  const textures = useMemo(() => COMMUNITY_CARDS.map(cardTexture), []);
  useEffect(() => () => textures.forEach((t) => t.dispose()), [textures]);
  return textures;
}

/** Every chip of every stack as one instanced mesh, each chip its own colour. */
export function useChipMesh(chips: readonly Chip[], name: string) {
  const mesh = useMemo(() => {
    const m = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(CHIPS.radius, CHIPS.radius, CHIPS.thickness, 18),
      new THREE.MeshStandardMaterial({ roughness: 0.45 }),
      chips.length,
    );
    const matrix = new THREE.Matrix4();
    const colour = new THREE.Color();
    chips.forEach((c, i) => {
      m.setMatrixAt(i, matrix.makeTranslation(c.x, c.y, c.z));
      m.setColorAt(i, colour.set(c.colour));
    });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.name = name;
    return m;
  }, [chips, name]);
  useEffect(() => () => {
    mesh.geometry.dispose();
    (mesh.material as THREE.Material).dispose();
    mesh.dispose();
  }, [mesh]);
  return mesh;
}

/** A hand in progress at each poker table: the five community cards, the dealer button and the players' chips. */
export function TableHands() {
  const cards = useCardTextures();
  const stacks = useMemo(() => POKER_TABLES.flatMap((t) => chipStacks(t)), []);
  const chips = useChipMesh(stacks, "salon_chip_stacks");
  const face = useMemo(dealerFaceTexture, []);
  useEffect(() => () => face.dispose(), [face]);
  const cardTables = [...POKER_TABLES, ALCOVE_TABLE];
  return (
    <group name="salon_table_hands">
      {cardTables.flatMap((t, ti) => communityCards(t).map((c, ci) => (
        <mesh key={`${ti}-${ci}`} position={[c.x, c.y, c.z]} rotation={[FLAT, 0, 0]}>
          <planeGeometry args={[CARD.width, CARD.height]} />
          <meshStandardMaterial map={cards[ci]} roughness={0.7} />
        </mesh>
      )))}
      <primitive object={chips} />
      {POKER_TABLES.map((t) => {
        const b = dealerButton(t);
        return (
          <group key={t.id} position={[b.x, b.y, b.z]}>
            <mesh>
              <cylinderGeometry args={[DEALER_BUTTON.radius, DEALER_BUTTON.radius, DEALER_BUTTON.thickness, 24]} />
              <meshStandardMaterial color="#f7f3ea" roughness={0.4} />
            </mesh>
            <mesh position={[0, DEALER_BUTTON.thickness / 2 + 0.0005, 0]} rotation={[FLAT, 0, 0]}>
              <circleGeometry args={[DEALER_BUTTON.radius * 0.9, 24]} />
              <meshStandardMaterial map={face} roughness={0.4} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}
