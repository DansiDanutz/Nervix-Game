import { useCallback, useEffect, useSyncExternalStore } from "react";
import { createPostcardStore, isPostcardOn, leavePostcard, togglePostcard, type PostcardState } from "../world/postcard";

/**
 * The one photo-mode state for the running client (W5). A store, not App state, so the P key, the
 * side-menu entry (features/postcardPanel.tsx) and the mode (ui/PostcardMode.tsx) share it without
 * widening the shell context.
 */
export const postcardStore = createPostcardStore();

export const usePostcardState = (): PostcardState => useSyncExternalStore(postcardStore.subscribe, postcardStore.get);

/**
 * The shell's side of photo mode: whether it is on, and the P key's toggle. Nothing turns it on
 * before the world is entered, so the gate and the first frame are as they were.
 */
export function usePostcardMode(entered: boolean): { readonly on: boolean; readonly toggle: () => void } {
  const state = usePostcardState();
  const toggle = useCallback(() => {
    if (entered) postcardStore.apply(togglePostcard);
  }, [entered]);
  // The store outlives the shell: a remount (dev HMR) never comes back in photo mode.
  useEffect(() => () => postcardStore.apply(leavePostcard), []);
  return { on: entered && isPostcardOn(state), toggle };
}
