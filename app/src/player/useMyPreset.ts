/**
 * The local player's avatar preset (C5) and body (AV2): loaded from GET /me/avatar
 * for the signed-in session and updated by the avatar picker after a save. null
 * until known (the avatar then wears the default preset on the K1 body).
 */
import { useEffect, useSyncExternalStore } from "react";
import { api, isAvatarPresetId } from "../net/api";
import { DEFAULT_BODY, isAvatarBodyId } from "../net/api/avatar";
import { createPresetStore } from "./presetStore";

export const myPresetStore = createPresetStore(isAvatarPresetId);
/** The body id (shared/contracts/avatar-bodies.json); same store shape as the preset. */
export const myBodyStore = createPresetStore(isAvatarBodyId);

/** The local player's body: "k1" until a hero body is known. */
export function useMyBody(): string {
  return useSyncExternalStore(myBodyStore.subscribe, myBodyStore.get, myBodyStore.get) ?? DEFAULT_BODY;
}

export function useMyPreset(userId: string): string | null {
  useEffect(() => {
    if (!userId) {
      myPresetStore.clear();
      myBodyStore.clear();
      return undefined;
    }
    let live = true;
    api
      .myAvatar()
      .then((a) => {
        if (!live) return;
        myPresetStore.set(a.preset);
        myBodyStore.set(a.body ?? DEFAULT_BODY);
      })
      .catch((e) => console.warn("[avatar] saved preset unavailable; default look", e));
    return () => {
      live = false;
    };
  }, [userId]);
  return useSyncExternalStore(myPresetStore.subscribe, myPresetStore.get, myPresetStore.get);
}
