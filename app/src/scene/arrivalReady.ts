/**
 * Whether the Blender arrival square has been drawn at least once in the current plaza canvas.
 * The plaza player holds walking until then: on a first visit the GLB can take many seconds and
 * its first draw compiles every material (a multi-second freeze on WebGPU), and walking an empty
 * fog world into invisible collision boxes until then reads as broken. Pure (node --test).
 */
export interface ReadyFlag {
  get: () => boolean;
  set: (value: boolean) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createReadyFlag(): ReadyFlag {
  let value = false;
  let listeners: ReadonlyArray<() => void> = [];
  return Object.freeze({
    get: () => value,
    set: (next: boolean) => {
      if (next === value) return;
      value = next;
      listeners.forEach((l) => l());
    },
    subscribe: (listener: () => void) => {
      listeners = [...listeners, listener];
      return () => {
        listeners = listeners.filter((l) => l !== listener);
      };
    },
  });
}

/** The one flag for the running client: set by ArrivalSquare, read by PlayerController. */
export const arrivalDrawn = createReadyFlag();

/** True while a place that waits for its world (the arrival plaza) has not drawn it yet. */
export function holdsMovement(waitForWorld: boolean, drawn: boolean): boolean {
  return waitForWorld && !drawn;
}

/** Walking is held until the world is drawn, and the whole time the player sits at a poker table. */
export function holdsWalking(waitForWorld: boolean, drawn: boolean, seated: boolean): boolean {
  return seated || holdsMovement(waitForWorld, drawn);
}
