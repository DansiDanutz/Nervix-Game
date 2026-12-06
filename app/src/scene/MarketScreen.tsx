/**
 * The Market Corner on the arrival street, drawn in code (provisional: a Blender room may follow):
 * a big screen of free market notes on two posts, and the stools that face it. Placement is the
 * market-room contract's (world/marketRoom.ts), proven clear of the town guide, the walkers, the
 * plaques, every collider and the arrival camera's view (shared/contracts/districts/market-room.test.mjs).
 *
 * The screen is an unlit plane with a canvas texture (scene/marketScreenPaint.ts), repainted when
 * what it shows changes. No lights are added. Nothing mounts until the player has started
 * exploring (App.tsx passes onOpenMarket only then) and the arrival square has been drawn, so the
 * untouched arrival, and with it the first-frame gate, is exactly as before (AGENTS.md): no
 * request, no paint, no mesh. A deliberate click on the screen from within reach opens the tips
 * (the side panel); farther away it does nothing.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import type { ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { arrivalDrawn } from "./arrivalReady";
import { isDeliberateClick } from "./clickGuard";
import { marketScreenSpec, paintMarketScreen, SCREEN_HEIGHT, SCREEN_WIDTH, type Measure } from "./marketScreenPaint";
import { MARKET_ROOM, screenInReach, type MarketSeat } from "../world/marketRoom";
import { marketScreenModel, type MarketScreenModel } from "../world/marketNotes";
import { useMarketFeed, useMinuteClock } from "../world/useMarketFeed";
import { playerState } from "../player/playerState";
import { TEXTURE_ANISOTROPY } from "../render/textureAnisotropy";
import { groundYAt } from "../player/groundHeight";

const FRAME = { border: 0.07, depth: 0.08, colour: "#1d232b", roughness: 0.55, metalness: 0.35 } as const;
const POST = { radius: 0.05, inset: 0.25, colour: "#2a3038" } as const;
const STOOL = { radius: 0.2, height: 0.45, colour: "#6b4a2e", top: "#3c2a1c" } as const;
/** The face sits just proud of the frame so the two never z-fight. */
const FACE_Z = FRAME.depth / 2 + 0.004;

/** DEV only: window.__nervixMarketScreen for e2e/market-corner.spec.ts (what the screen shows, and how often it was painted). */
export interface MarketScreenProbe {
  readonly paints: number;
  readonly state: MarketScreenModel["state"];
  readonly tone: MarketScreenModel["tone"];
  readonly lines: readonly string[];
}

function publishProbe(probe: MarketScreenProbe | null): void {
  if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__nervixMarketScreen = probe;
}

/** The canvas texture, repainted whenever the model's key changes. */
function useScreenTexture(model: MarketScreenModel): THREE.CanvasTexture {
  const canvas = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = SCREEN_WIDTH;
    c.height = SCREEN_HEIGHT;
    return c;
  }, []);
  const texture = useMemo(() => {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = TEXTURE_ANISOTROPY;
    return t;
  }, [canvas]);
  const paints = useRef(0);
  useEffect(() => () => {
    texture.dispose();
    publishProbe(null);
  }, [texture]);
  useLayoutEffect(() => {
    const ctx = canvas.getContext("2d");
    const measure: Measure = (text, font) => {
      if (!ctx) return 0;
      ctx.font = font;
      return ctx.measureText(text).width;
    };
    const spec = marketScreenSpec(model, measure);
    if (!paintMarketScreen(canvas, spec)) return;
    texture.needsUpdate = true;
    paints.current += 1;
    publishProbe(Object.freeze({ paints: paints.current, state: model.state, tone: model.tone, lines: spec.texts.map((t) => t.text) }));
    // The key stands for everything the model holds: a new model with the same words is not repainted.
  }, [model.key, canvas, texture]);
  return texture;
}

function Stool({ seat }: { seat: MarketSeat }) {
  const y = groundYAt("plaza", seat.x, seat.z);
  return (
    <group name={seat.id} position={[seat.x, y, seat.z]}>
      <mesh position={[0, STOOL.height / 2, 0]}>
        <cylinderGeometry args={[STOOL.radius * 0.75, STOOL.radius * 0.9, STOOL.height - 0.04, 14]} />
        <meshStandardMaterial color={STOOL.colour} roughness={0.75} />
      </mesh>
      <mesh position={[0, STOOL.height - 0.02, 0]}>
        <cylinderGeometry args={[STOOL.radius, STOOL.radius, 0.04, 18]} />
        <meshStandardMaterial color={STOOL.top} roughness={0.6} />
      </mesh>
    </group>
  );
}

function Corner({ onOpen }: { onOpen: () => void }) {
  const { status, feed } = useMarketFeed();
  const now = useMinuteClock();
  const model = useMemo(() => marketScreenModel(feed, status === "ready", now, MARKET_ROOM), [feed, status, now]);
  const texture = useScreenTexture(model);
  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen;
  const s = MARKET_ROOM.screen;
  const ground = groundYAt("plaza", s.x, s.z);
  const bottom = s.y - s.height / 2 - FRAME.border;
  const postHeight = Math.max(0.1, bottom - ground);

  const onClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (!isDeliberateClick(e.delta)) return;
    const p = playerState.ref.current;
    if (screenInReach(MARKET_ROOM, p.x, p.z)) onOpenRef.current();
  };

  return (
    <group name="market_corner">
      <group position={[s.x, 0, s.z]} rotation={[0, s.yaw, 0]}>
        <mesh name="market_screen" position={[0, s.y, FACE_Z]} onClick={onClick} userData-market="screen">
          <planeGeometry args={[s.width, s.height]} />
          <meshBasicMaterial map={texture} toneMapped={false} />
        </mesh>
        <mesh position={[0, s.y, 0]}>
          <boxGeometry args={[s.width + FRAME.border * 2, s.height + FRAME.border * 2, FRAME.depth]} />
          <meshStandardMaterial color={FRAME.colour} roughness={FRAME.roughness} metalness={FRAME.metalness} />
        </mesh>
        {[-1, 1].map((side) => (
          <mesh key={side} position={[side * (s.width / 2 - POST.inset), ground + postHeight / 2, -FRAME.depth / 2]}>
            <cylinderGeometry args={[POST.radius, POST.radius, postHeight, 10]} />
            <meshStandardMaterial color={POST.colour} roughness={0.5} metalness={0.4} />
          </mesh>
        ))}
      </group>
      {MARKET_ROOM.seats.map((seat) => <Stool key={seat.id} seat={seat} />)}
    </group>
  );
}

/** Mounts once the arrival square is drawn: never in the first frame. */
export function MarketScreen({ onOpen }: { onOpen: () => void }) {
  const drawn = useSyncExternalStore(arrivalDrawn.subscribe, arrivalDrawn.get);
  return drawn ? <Corner onOpen={onOpen} /> : null;
}
