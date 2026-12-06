import { useEffect, useRef } from "react";
import type { Marker } from "../scene/marker";
import type { QuestProgress, Session } from "../net/api";
import type { Place } from "../world/place";
import type { Target } from "../world/targets";
import { escapeLayers } from "./escapeLayers";
import { listenLatest } from "./latestListener";
import { consumesKey, keyName, shellKeyActions, type ShellAction } from "./keys";
import { shellInput } from "./shellInput";
import { townGuide } from "../world/townGuide";
import { askNextTip } from "../world/tellTownGuide";
import { townMapOpen } from "../world/townMap";

export interface ShellKeys {
  session: Session | null;
  nearby: Marker | null;
  quest: QuestProgress | null;
  place: Place;
  target: Target | null;
  goPlaza: () => void;
  activate: (t: Target) => void;
  toggleGuide: () => void;
  closeGuide: () => void;
  /** W5: P turns photo mode on and off (ui/PostcardMode.tsx). */
  togglePostcard: () => void;
  /** 1 to 4: the emote on that key (world/emotes.ts). */
  emote: (key: string) => void;
  /** A seal can be recovered at the landmark in reach (shell/useQuestFlow), and how to do it. */
  canRecoverSeal: boolean;
  recoverSeal: () => void;
  /** At a casino poker table or the Market Corner: Esc leaves the seat; at the corner E also opens the tips. */
  seated: boolean;
  leaveTable: () => void;
  /** Seated at the Market Corner (world/useMarketSeat.ts), and how to open its tips. */
  marketSeated?: boolean;
  openMarket?: () => void;
  /** A landmark's plaque is on offer (shell/usePlaque): F opens it, and closes it again. */
  canReadPlaque: boolean;
  readPlaque: () => void;
}

function run(action: ShellAction, k: ShellKeys, key: string) {
  if (action === "toggle-guide") k.toggleGuide();
  else if (action === "toggle-postcard") k.togglePostcard();
  else if (action === "emote") k.emote(key);
  else if (action === "close-panels") escapeLayers.closeTop();
  else if (action === "close-guide") k.closeGuide();
  else if (action === "leave-table") k.leaveTable();
  else if (action === "leave-place") k.goPlaza();
  else if (action === "activate-target" && k.target) k.activate(k.target);
  else if (action === "collect-seal") k.recoverSeal();
  else if (action === "next-tip") askNextTip();
  // The map's open state is a store of its own (world/townMap.ts): M needs nothing passed in from the shell.
  else if (action === "toggle-map") townMapOpen.toggle();
  else if (action === "read-plaque") k.readPlaque();
  else if (action === "open-market") k.openMarket?.();
}

/** One shell keydown, with what the shell knew at its last render. */
function onShellKey(e: KeyboardEvent, k: ShellKeys) {
  const { place, target, canRecoverSeal, seated, marketSeated, canReadPlaque } = k;
  // The guide is read as the key goes down: the canvas writes that store, and nothing here re-renders for it.
  const state = { placeKind: place.kind, hasTarget: target !== null, marketSeated, canCollectSeal: canRecoverSeal, seated, guideTalking: townGuide.get().talking, canReadPlaque };
  const actions = shellKeyActions(shellInput(e, state, escapeLayers));
  if (consumesKey(actions)) e.preventDefault();
  actions.forEach((a) => run(a, k, keyName(e)));
}

/**
 * Shell keys (drop-in for shell/useWorldKeys): G guide, P postcard, 1 to 4 emotes, F plaque, M map, Esc closes open side
 * panels first and only then leaves, E/Enter doors (never Enter on a focused
 * button, never auto-repeat), E collects seals, else asks the town guide for the next tip. Only visible registered layers
 * count as open panels, in every place (a hidden side column never holds Esc back).
 * The listener is added once and reads the keys of the last render, so a key pressed
 * while the shell re-renders is never dropped (latestListener.ts).
 */
export function useShellKeys(k: ShellKeys) {
  const latest = useRef(k);
  useEffect(() => {
    latest.current = k;
  });
  useEffect(() => listenLatest<KeyboardEvent>(window, "keydown", () => (e) => onShellKey(e, latest.current)), []);
}
