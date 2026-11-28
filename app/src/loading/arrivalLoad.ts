/**
 * Arrival loading state: the bytes of the arrival square GLB as they arrive
 * (prefetch.ts), then the parse (ArrivalPreload.tsx), then ready. Every step
 * returns a new frozen state; the store only swaps them. Pure apart from the store.
 */

export type ArrivalPhase = "idle" | "downloading" | "preparing" | "ready" | "failed";

/** `skipped`: the player chose "Enter now", so the scene mounts while the download goes on. */
export type ArrivalLoad = Readonly<{ phase: ArrivalPhase; loaded: number; total: number | null; skipped: boolean }>;

const freeze = (s: ArrivalLoad): ArrivalLoad => Object.freeze({ ...s });

export const INITIAL_ARRIVAL: ArrivalLoad = freeze({ phase: "idle", loaded: 0, total: null, skipped: false });

/** Share of the bar the download fills; the parse and first frame take the rest. */
const DOWNLOAD_SHARE = 0.9;
const PREPARING_AT = 0.95;
const MB = 1024 * 1024;

const isDone = (s: ArrivalLoad) => s.phase === "ready" || s.phase === "failed";

export const started = (s: ArrivalLoad): ArrivalLoad => (s.phase === "idle" ? freeze({ ...s, phase: "downloading" }) : s);

export const received = (s: ArrivalLoad, loaded: number, total: number | null): ArrivalLoad =>
  s.phase === "downloading" ? freeze({ ...s, loaded, total }) : s;

export const downloaded = (s: ArrivalLoad): ArrivalLoad => (isDone(s) ? s : freeze({ ...s, phase: "preparing" }));

export const prepared = (s: ArrivalLoad): ArrivalLoad => (s.phase === "preparing" ? freeze({ ...s, phase: "ready" }) : s);

export const failed = (s: ArrivalLoad): ArrivalLoad => (isDone(s) ? s : freeze({ ...s, phase: "failed" }));

export const skipWait = (s: ArrivalLoad): ArrivalLoad => (s.skipped ? s : freeze({ ...s, skipped: true }));

/** 0..1 for the progress bar, or null while the total size is unknown (indeterminate). */
export function progressFraction(s: ArrivalLoad): number | null {
  if (s.phase === "ready" || s.phase === "failed") return 1;
  if (s.phase === "preparing") return PREPARING_AT;
  if (s.loaded === 0) return 0;
  if (!s.total) return null;
  return Math.round(Math.min(1, s.loaded / s.total) * DOWNLOAD_SHARE * 1000) / 1000;
}

const mb = (bytes: number) => (bytes / MB).toFixed(1);

/** What the overlay says (and screen readers hear as the progress value text). */
export function progressLabel(s: ArrivalLoad): string {
  if (s.phase === "preparing" || s.phase === "ready") return "Setting out the square…";
  if (s.loaded === 0) return "Downloading the square…";
  return s.total ? `Downloading the square: ${mb(s.loaded)} of ${mb(s.total)} MB` : `Downloading the square: ${mb(s.loaded)} MB`;
}

export interface ArrivalStore {
  get: () => ArrivalLoad;
  update: (step: (s: ArrivalLoad) => ArrivalLoad) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createArrivalStore(initial: ArrivalLoad = INITIAL_ARRIVAL): ArrivalStore {
  let state = initial;
  let listeners: ReadonlyArray<() => void> = [];
  return Object.freeze({
    get: () => state,
    update: (step: (s: ArrivalLoad) => ArrivalLoad) => {
      const next = step(state);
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
