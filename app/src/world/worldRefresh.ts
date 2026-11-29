/**
 * B3/B5: a request to read the world directory again (GET /world/houses). The
 * directory is otherwise read once per page, so an owner who just held a plot,
 * opened, closed or released a shop saw the change only after a reload. The
 * deed wizard requests a refresh after each of those writes; useWorldDirectory
 * listens. Pure (no React), so Node tests it.
 */
export interface WorldRefresh {
  /** How many refreshes were requested (useSyncExternalStore snapshot). */
  readonly version: () => number;
  readonly request: () => void;
  readonly subscribe: (listener: () => void) => () => void;
}

export function createWorldRefresh(): WorldRefresh {
  let version = 0;
  const listeners = new Set<() => void>();
  return Object.freeze({
    version: () => version,
    request: () => {
      version += 1;
      for (const listener of [...listeners]) {
        try {
          listener();
        } catch (error) {
          console.error("[world] refresh listener failed", error);
        }
      }
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  });
}

/** The one refresh signal for the running client. */
export const worldRefresh = createWorldRefresh();
