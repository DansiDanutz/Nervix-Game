/**
 * A ref slot for an element that can be mounted by more than one React root over its life.
 *
 * WorldLabel gives every mount its own root and unmounts the old one in a microtask, so under
 * StrictMode the old root's detach can arrive after the new root attached its element. A plain
 * object ref would then be set to null and stay null. This slot's ref is a React 19 callback ref
 * whose cleanup clears the slot only when it still holds that same element.
 */
export interface ElementSlot<T> {
  /** Callback ref; the returned cleanup detaches only this element. */
  readonly ref: (el: T | null) => () => void;
  readonly current: () => T | null;
}

const noop = () => {};

export function createElementSlot<T>(): ElementSlot<T> {
  let held: T | null = null;
  return Object.freeze({
    ref: (el: T | null) => {
      if (el === null) return noop;
      held = el;
      return () => {
        if (held === el) held = null;
      };
    },
    current: () => held,
  });
}
