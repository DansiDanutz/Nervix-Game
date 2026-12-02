import { useEffect } from "react";
import type { Marker } from "../scene/marker";
import type { QuestProgress, Session } from "../net/api";
import type { Place } from "../world/place";
import type { Target } from "../world/targets";
import { escapeLayers } from "./escapeLayers";
import { consumesKey, shellKeyActions, type ShellAction } from "./keys";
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
  /** A seal can be recovered at the landmark in reach (shell/useQuestFlow), and how to do it. */
  canRecoverSeal: boolean;
  recoverSeal: () => void;
  /** At a casino poker table: only Esc (leave the table) reaches the shell. */
  seated: boolean;
  leaveTable: () => void;
  /** A landmark's plaque is on offer (shell/usePlaque): F opens it, and closes it again. */
  canReadPlaque: boolean;
  readPlaque: () => void;
}

function run(action: ShellAction, k: ShellKeys) {
  if (action === "toggle-guide") k.toggleGuide();
  else if (action === "toggle-postcard") k.togglePostcard();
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
}

/**
 * Shell keys (drop-in for shell/useWorldKeys): G guide, P postcard, F plaque, Esc closes open side
 * panels first and only then leaves, E/Enter doors (never Enter on a focused
 * button, never auto-repeat), E collects seals, else asks the town guide for the next tip. Only visible registered layers
 * count as open panels, in every place (a hidden side column never holds Esc back).
 */
export function useShellKeys(k: ShellKeys) {
  const { session, nearby, quest, place, target, goPlaza, activate, toggleGuide, closeGuide, togglePostcard, canRecoverSeal, recoverSeal, seated, leaveTable, canReadPlaque, readPlaque } = k;
  useEffect(() => {
    const keys: ShellKeys = { session, nearby, quest, place, target, goPlaza, activate, toggleGuide, closeGuide, togglePostcard, canRecoverSeal, recoverSeal, seated, leaveTable, canReadPlaque, readPlaque };
    const onKey = (e: KeyboardEvent) => {
      // The guide is read as the key goes down: the canvas writes that store, and nothing here re-renders for it.
      const state = { placeKind: place.kind, hasTarget: target !== null, canCollectSeal: canRecoverSeal, seated, guideTalking: townGuide.get().talking, canReadPlaque };
      const actions = shellKeyActions(shellInput(e, state, escapeLayers));
      if (consumesKey(actions)) e.preventDefault();
      actions.forEach((a) => run(a, keys));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [session, nearby, quest, place, target, goPlaza, activate, toggleGuide, closeGuide, togglePostcard, canRecoverSeal, recoverSeal, seated, leaveTable, canReadPlaque, readPlaque]);
}
