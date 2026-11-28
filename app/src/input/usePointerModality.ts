import { useEffect, useSyncExternalStore } from "react";
import { createModalityStore, initialModality, type Modality } from "./pointerModality";

const matches = (query: string): boolean => {
  try {
    return typeof window.matchMedia === "function" && window.matchMedia(query).matches;
  } catch {
    return false;
  }
};

const store = createModalityStore(
  typeof window === "undefined"
    ? "fine"
    : initialModality({ coarse: matches("(pointer: coarse)"), anyFine: matches("(any-pointer: fine)"), maxTouchPoints: navigator.maxTouchPoints ?? 0 }),
);

/** "coarse" while the player is using a finger, "fine" with a mouse or trackpad. */
export function usePointerModality(): Modality {
  useEffect(() => {
    const onPointer = (e: PointerEvent) => store.seen(e.pointerType);
    window.addEventListener("pointerdown", onPointer, { capture: true, passive: true });
    window.addEventListener("pointermove", onPointer, { capture: true, passive: true });
    return () => {
      window.removeEventListener("pointerdown", onPointer, { capture: true });
      window.removeEventListener("pointermove", onPointer, { capture: true });
    };
  }, []);
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}
