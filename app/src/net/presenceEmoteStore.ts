/**
 * The one emote store for the running client, and the hooks that read it. `usePresence` feeds it
 * the live sender, the room and every `emote` frame; the keys and the emote buttons press it; the
 * scene's speech bubbles read who is emoting. Memory only: nothing is persisted.
 */
import { useCallback, useSyncExternalStore } from "react";
import * as model from "../world/emotes";
import type { ActiveEmote, EmoteState } from "../world/emotes";
import { announcer } from "../world/announce";
import { createEmoteStore } from "./presenceEmote";

export const emoteStore = createEmoteStore(model, { now: Date.now, announce: announcer.announce });

/** The timer is asked for a little late, so the caption has certainly run out when it fires. */
const TIMER_SLACK_MS = 20;

/** DEV-only test hook (E2E): the name others see, and who is emoting right now. */
function publishDebug(state: EmoteState): void {
  if (!import.meta.env?.DEV) return;
  (window as unknown as Record<string, unknown>).__nervixEmotes = Object.freeze({
    shownAs: state.shownAs,
    emoting: model.liveEmotes(state.emoting, Date.now()).map((e) => ({ playerId: e.playerId, emote: e.emote, self: e.self, name: e.name })),
  });
}

let expiry: ReturnType<typeof setTimeout> | undefined;

/** Captions run out by themselves, whether or not anything is drawing them: no caption can stay stuck. */
function scheduleExpiry(): void {
  clearTimeout(expiry);
  const next = model.nextEmoteExpiry(emoteStore.get().emoting);
  if (next === null) return;
  expiry = setTimeout(() => {
    emoteStore.expire();
    scheduleExpiry();
  }, Math.max(0, next - Date.now()) + TIMER_SLACK_MS);
}

if (typeof window !== "undefined") {
  emoteStore.subscribe(() => {
    publishDebug(emoteStore.get());
    scheduleExpiry();
  });
}

export function useEmoteState(): EmoteState {
  return useSyncExternalStore(emoteStore.subscribe, emoteStore.get, emoteStore.get);
}

/** Who is emoting in this place right now, the local player included (`self`). */
export function useEmoting(): readonly ActiveEmote[] {
  return model.liveEmotes(useEmoteState().emoting, Date.now());
}

/**
 * The shell's 1 to 4 keys (input/useShellKeys.ts): the emote on that key. Nothing at the sign-in
 * gate: presence is already connected there, but the player is not in the world yet.
 */
export function useEmoteKey(entered: boolean): (key: string) => void {
  return useCallback((key: string) => {
    const emote = model.emoteByKey(key);
    if (entered && emote) emoteStore.press(emote.id);
  }, [entered]);
}
