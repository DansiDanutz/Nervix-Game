/**
 * Touch or mouse, for the on-screen pad (TouchControls). The hover/pointer
 * media queries describe only the primary input and are wrong on hybrid touch
 * laptops (touch screen plus trackpad) and in headless browsers (no pointer at
 * all), so they only seed the guess; the pointer type of each pointerdown
 * decides from then on.
 */

export type Modality = "fine" | "coarse";

export interface PointerEnv {
  /** matchMedia("(pointer: coarse)"): the primary pointer is a finger. */
  coarse: boolean;
  /** matchMedia("(any-pointer: fine)"): some mouse, trackpad or pen exists. */
  anyFine: boolean;
  maxTouchPoints: number;
}

export function initialModality(env: PointerEnv): Modality {
  if (env.coarse) return "coarse";
  return !env.anyFine && env.maxTouchPoints > 0 ? "coarse" : "fine";
}

export function modalityAfter(current: Modality, pointerType: string): Modality {
  if (pointerType === "touch") return "coarse";
  if (pointerType === "mouse") return "fine";
  return current;
}

export interface ModalityStore {
  get: () => Modality;
  seen: (pointerType: string) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createModalityStore(initial: Modality): ModalityStore {
  let state = initial;
  let listeners: ReadonlyArray<() => void> = [];
  return Object.freeze({
    get: () => state,
    seen: (pointerType: string) => {
      const next = modalityAfter(state, pointerType);
      if (next === state) return;
      state = next;
      for (const l of listeners) l();
    },
    subscribe: (listener: () => void) => {
      listeners = [...listeners, listener];
      return () => {
        listeners = listeners.filter((l) => l !== listener);
      };
    },
  });
}
