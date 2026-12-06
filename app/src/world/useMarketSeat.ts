/**
 * React side of the Market Corner's seats: sitting moves the player onto the seat facing the big
 * screen (the camera turned so the screen is in the middle of the view) and locks walking and looking (the casino's seated mechanics: PlayerController `locked`,
 * LocalAvatar `seated`), with no app window and no chip check. Standing up (Esc or the card's
 * button) leaves the player where they sat. Leaving the square stands them up too. The order of
 * the sit effects is unit-tested in seatActivation.test.ts; the words in announce.test.ts.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { MARKET_ROOM, seatedLookYaw, type FrameAt, type MarketSeat } from "./marketRoom";
import { VIEW, thirdPersonFrame } from "../player/cameraRig";
import type { Place } from "./place";
import { sitAtMarket } from "./seatActivation";
import { announcer, MARKET_SEATED_ANNOUNCEMENT, MARKET_STOOD_ANNOUNCEMENT } from "./announce";

/** The exterior camera the player sees through (PlayerController.tsx), for centring the screen. */
const frameAt: FrameAt = (at, yaw) => thirdPersonFrame(at, { yaw, pitch: VIEW.exterior.pitch }, VIEW.exterior);

export interface MarketSeatEffects {
  /** Onto the seat: `yaw` is the look, turned so the over-the-shoulder camera centres the screen. */
  readonly teleport: (pose: { x: number; z: number; yaw: number }) => void;
  readonly sendMove: (x: number, z: number) => void;
}

export interface MarketSeating {
  /** The seat the player sits on, or null when standing. */
  readonly seat: MarketSeat | null;
  readonly sit: (seat: MarketSeat) => void;
  readonly stand: () => void;
}

export function useMarketSeat(placeKind: Place["kind"], effects: MarketSeatEffects): MarketSeating {
  const [seat, setSeat] = useState<MarketSeat | null>(null);
  const seatRef = useRef<MarketSeat | null>(null);
  const effectsRef = useRef(effects);
  effectsRef.current = effects;

  const sit = useCallback((next: MarketSeat) => {
    sitAtMarket(next, {
      teleport: (s) => effectsRef.current.teleport({ x: s.x, z: s.z, yaw: seatedLookYaw(s, MARKET_ROOM.screen, frameAt) }),
      sendMove: (x, z) => effectsRef.current.sendMove(x, z),
      seat: (s) => {
        seatRef.current = s;
        setSeat(s);
      },
    });
    announcer.announce(MARKET_SEATED_ANNOUNCEMENT);
  }, []);

  const stand = useCallback(() => {
    if (!seatRef.current) return;
    seatRef.current = null;
    setSeat(null);
    announcer.announce(MARKET_STOOD_ANNOUNCEMENT);
  }, []);

  // The corner is on the square: a seat never outlasts it.
  useEffect(() => {
    if (placeKind !== "plaza") stand();
  }, [placeKind, stand]);

  useEffect(() => {
    if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__nervixMarketSeat = seat?.id ?? null;
  }, [seat]);

  return { seat, sit, stand };
}
