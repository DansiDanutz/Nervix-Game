/**
 * One listener for as long as it is wanted, calling the handler of the moment.
 *
 * A listener that an effect removes and adds again on every re-render loses events: when an earlier
 * listener of the same event causes the re-render, the target has already fixed its list for that
 * event, so the old listener is gone and the new one is not heard. The shell re-renders several
 * times a second while the player moves, so a key was dropped now and then. Here the listener
 * stays and only what it calls changes. No relative imports: `node --test` loads this as is.
 */
export interface ListenTarget {
  addEventListener: (type: string, listener: (event: Event) => void) => void;
  removeEventListener: (type: string, listener: (event: Event) => void) => void;
}

/** Listens until the returned release is called; `latest` is read at each event. */
export function listenLatest<E extends Event>(target: ListenTarget, type: string, latest: () => (event: E) => void): () => void {
  const onEvent = (event: Event) => latest()(event as E);
  target.addEventListener(type, onEvent);
  return () => target.removeEventListener(type, onEvent);
}
