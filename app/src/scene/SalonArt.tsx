import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { useChipMesh } from "./SalonDetails";
import { chipStacks } from "./salonDetailsModel";
import {
  FRAME,
  PAINTINGS,
  PICTURE_LIGHT,
  ROULETTE,
  frameBars,
  paintingYaw,
  rouletteBall,
  type Painting,
} from "./salonArtModel";
import { numberRingTexture, paintingTexture } from "./salonArtPaint";

const GILT = { color: "#dcae5c", metalness: 0.4, roughness: 0.32 } as const;
const LINER = { color: "#5a4220", metalness: 0.5, roughness: 0.5 } as const;
const BRASS = { color: "#b08a4a", metalness: 0.8, roughness: 0.3 } as const;
const FLAT = -Math.PI / 2;
/** The canvas sits recessed in the frame, a few millimetres proud of the liner so they never z-fight. */
const CANVAS_GAP = 0.004;
const CANVAS_Z = -FRAME.depth / 2 + FRAME.lip + CANVAS_GAP;
/** The canvas lights itself a little, as if the picture light were brighter than the hall's lights. */
const CANVAS_GLOW = 0.3;

/** The picture light's wash: bright under the hood, fading down the canvas. */
function washTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 256;
  const ctx = c.getContext("2d")!;
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.55, "rgba(255,255,255,0.35)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 256);
  return new THREE.CanvasTexture(c);
}

function PictureLight({ p, wash }: { p: Painting; wash: THREE.Texture }) {
  const L = PICTURE_LIGHT;
  const hoodY = p.height / 2 + FRAME.border + L.rise;
  const back = -FRAME.depth / 2;
  return (
    <group>
      <mesh position={[0, hoodY, L.reach]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[L.hoodRadius, L.hoodRadius * 0.8, L.hoodLength, 16, 1, false, 0, Math.PI]} />
        <meshStandardMaterial {...BRASS} side={THREE.DoubleSide} />
      </mesh>
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * L.hoodLength * 0.3, hoodY, (back + L.reach) / 2]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.008, 0.008, L.reach - back, 6]} />
          <meshStandardMaterial {...BRASS} />
        </mesh>
      ))}
      <mesh position={[0, 0, CANVAS_Z + CANVAS_GAP]}>
        <planeGeometry args={[p.width, p.height]} />
        <meshBasicMaterial map={wash} color={L.colour} transparent opacity={L.washOpacity} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  );
}

function FramedPainting({ p, wash }: { p: Painting; wash: THREE.Texture }) {
  const canvas = useMemo(() => paintingTexture(p), [p]);
  useEffect(() => () => canvas.dispose(), [canvas]);
  return (
    <group name={p.id} position={[p.x, p.y, p.z]} rotation={[0, paintingYaw(p.wall), 0]} userData={{ title: p.title }}>
      <mesh position={[0, 0, CANVAS_Z]}>
        <planeGeometry args={[p.width, p.height]} />
        <meshStandardMaterial map={canvas} emissiveMap={canvas} emissive="#ffffff" emissiveIntensity={CANVAS_GLOW} roughness={0.75} />
      </mesh>
      <mesh position={[0, 0, CANVAS_Z - CANVAS_GAP - FRAME.lip / 2]}>
        <boxGeometry args={[p.width + FRAME.liner, p.height + FRAME.liner, FRAME.lip]} />
        <meshStandardMaterial {...LINER} />
      </mesh>
      {frameBars(p).map((b, i) => (
        <mesh key={i} position={[b.x, b.y, 0]}>
          <boxGeometry args={[b.width, b.height, FRAME.depth]} />
          <meshStandardMaterial {...GILT} />
        </mesh>
      ))}
      <PictureLight p={p} wash={wash} />
    </group>
  );
}

/** Gilt-framed oil paintings on the bare walls, each under its own brass picture light. */
export function SalonPaintings() {
  const wash = useMemo(washTexture, []);
  useEffect(() => () => wash.dispose(), [wash]);
  return (
    <group name="salon_paintings">
      {PAINTINGS.map((p) => <FramedPainting key={p.id} p={p} wash={wash} />)}
    </group>
  );
}

const ROULETTE_SPOT = Object.freeze({ id: "roulette", x: ROULETTE.x, z: ROULETTE.z, seatAnglesDeg: ROULETTE.stoolAnglesDeg });

/** The roulette wheel's painted numbers, the ball in the last winning pocket and chips before each stool. */
export function RouletteDressing() {
  const ring = useMemo(numberRingTexture, []);
  useEffect(() => () => ring.dispose(), [ring]);
  const stacks = useMemo(() => chipStacks(ROULETTE_SPOT, { distance: ROULETTE.chipDistance, baseY: ROULETTE.rimTopY }), []);
  const chips = useChipMesh(stacks, "roulette_chip_stacks");
  const ball = rouletteBall();
  return (
    <group name="salon_roulette_dressing">
      <mesh position={[ROULETTE.x, ROULETTE.wheelTopY + 0.002, ROULETTE.z]} rotation={[FLAT, 0, 0]} name="roulette_number_ring">
        <ringGeometry args={[ROULETTE.numbersInner, ROULETTE.numbersOuter, 111, 1]} />
        <meshStandardMaterial map={ring} roughness={0.5} />
      </mesh>
      <mesh position={[ball.x, ball.y, ball.z]} name="roulette_ball">
        <sphereGeometry args={[ROULETTE.ballRadius, 16, 12]} />
        <meshStandardMaterial color="#f5f1e6" roughness={0.25} />
      </mesh>
      <primitive object={chips} />
    </group>
  );
}
