import { useEffect } from "react";
import type { Marker } from "../scene/marker";
import type { QuestProgress, Session } from "../net/api";
import type { Place } from "../world/place";
import type { Target } from "../world/targets";
import { escapeLayers } from "./escapeLayers";
import { consumesKey, keyName, shellKeyActions, type ShellAction } from "./keys";
import { shellInput } from "./shellInput";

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
  /** At a casino poker table: only Esc (leave the table) reaches the shell. */
  seated: boolean;
  leaveTable: () => void;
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
}

/**
 * Shell keys (drop-in for shell/useWorldKeys): G guide, P postcard, 1 to 4 emotes, Esc closes open side
 * panels first and only then leaves, E/Enter doors (never Enter on a focused
 * button, never auto-repeat), E collects seals. Only visible registered layers
 * count as open panels, in every place (a hidden side column never holds Esc back).
 */
export function useShellKeys(k: ShellKeys) {
  const { session, nearby, quest, place, target, goPlaza, activate, toggleGuide, closeGuide, togglePostcard, emote, canRecoverSeal, recoverSeal, seated, leaveTable } = k;
  useEffect(() => {
    const keys: ShellKeys = { session, nearby, quest, place, target, goPlaza, activate, toggleGuide, closeGuide, togglePostcard, emote, canRecoverSeal, recoverSeal, seated, leaveTable };
    const onKey = (e: KeyboardEvent) => {
      const state = { placeKind: place.kind, hasTarget: target !== null, canCollectSeal: canRecoverSeal, seated };
      const actions = shellKeyActions(shellInput(e, state, escapeLayers));
      if (consumesKey(actions)) e.preventDefault();
      actions.forEach((a) => run(a, keys, keyName(e)));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [session, nearby, quest, place, target, goPlaza, activate, toggleGuide, closeGuide, togglePostcard, emote, canRecoverSeal, recoverSeal, seated, leaveTable]);
}
