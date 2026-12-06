/**
 * The poker-seat session: sit at a casino table, play in the table app
 * window, and return to the street when the app closes. Pure: no runtime
 * imports, every state is frozen and unchanged events keep the same reference.
 *
 * The window is opened inside the sit gesture, so a sit already knows how the
 * launch went: there is no in-between "opening" state.
 */
export type LaunchOutcome =
  | { readonly outcome: "opened" }
  | { readonly outcome: "blocked" }
  | { readonly outcome: "unavailable"; readonly reason: string };

export type SeatedPhase = "blocked" | "unavailable";

export type TableState =
  | { readonly kind: "roaming"; readonly returned: boolean }
  | { readonly kind: "seated"; readonly seatId: string; readonly phase: SeatedPhase; readonly attempts: number; readonly reason: string | null }
  | { readonly kind: "playing"; readonly seatId: string }
  | { readonly kind: "returning"; readonly seatId: string; readonly reason: "appClosed" | "leaveTable" };

export type TableEvent =
  | ({ readonly type: "sit"; readonly seatId: string } & LaunchOutcome)
  | ({ readonly type: "relaunch" } & LaunchOutcome)
  /** The window closed straight after opening: a popup blocker, not the player. */
  | { readonly type: "popupBlocked" }
  | { readonly type: "appClosed" }
  | { readonly type: "leaveTable" }
  /** The server refused the seat. Back to roaming, with no return announcement. */
  | { readonly type: "reject" }
  | { readonly type: "timeout" };

export type TableOverlay = "none" | SeatedPhase | "playing" | "fade";

export const ROAMING: TableState = Object.freeze({ kind: "roaming", returned: false });

const RETURNED: TableState = Object.freeze({ kind: "roaming", returned: true });

const playing = (seatId: string): TableState => Object.freeze({ kind: "playing", seatId });
const returning = (seatId: string, reason: "appClosed" | "leaveTable"): TableState =>
  Object.freeze({ kind: "returning", seatId, reason });
const blocked = (seatId: string, attempts: number): TableState =>
  Object.freeze({ kind: "seated", seatId, phase: "blocked", attempts, reason: null });

/** Where a launch attempt leaves the player; `attempts` counts blocked tries so each one is announced. */
function launched(seatId: string, launch: LaunchOutcome, attempts: number): TableState {
  if (launch.outcome === "opened") return playing(seatId);
  if (launch.outcome === "blocked") return blocked(seatId, attempts + 1);
  return Object.freeze({ kind: "seated", seatId, phase: "unavailable", attempts, reason: launch.reason });
}

function fromSeated(s: Extract<TableState, { kind: "seated" }>, e: TableEvent): TableState {
  if (e.type === "reject") return ROAMING;
  if (e.type === "leaveTable") return returning(s.seatId, "leaveTable");
  // An unavailable app cannot be retried: only Leave table gets the player out.
  return e.type === "relaunch" && s.phase === "blocked" ? launched(s.seatId, e, s.attempts) : s;
}

function fromPlaying(s: Extract<TableState, { kind: "playing" }>, e: TableEvent): TableState {
  if (e.type === "reject") return ROAMING;
  if (e.type === "appClosed") return returning(s.seatId, "appClosed");
  if (e.type === "popupBlocked") return blocked(s.seatId, 1);
  return e.type === "leaveTable" ? returning(s.seatId, "leaveTable") : s;
}

export function transition(state: TableState, event: TableEvent): TableState {
  switch (state.kind) {
    case "roaming":
      return event.type === "sit" ? launched(event.seatId, event, 0) : state;
    case "seated":
      return fromSeated(state, event);
    case "playing":
      return fromPlaying(state, event);
    case "returning":
      return event.type === "timeout" ? RETURNED : state;
  }
}

/** Walking, looking and door keys are off from the moment the player sits until the return fade ends. */
export const locksInput = (s: TableState): boolean => s.kind !== "roaming";

/** The 3D world renders on demand only while the app window is open. */
export const pausesWorld = (s: TableState): boolean => s.kind === "playing";

export function overlayOf(s: TableState): TableOverlay {
  if (s.kind === "roaming") return "none";
  if (s.kind === "seated") return s.phase;
  return s.kind === "playing" ? "playing" : "fade";
}

export const seatOf = (s: TableState): string | null => (s.kind === "roaming" ? null : s.seatId);

/** Why the app is unavailable (a configuration problem), shown on the table card. */
export const unavailableReason = (s: TableState): string | null => (s.kind === "seated" ? s.reason : null);

/** Short fade back to the street; skipped under reduced motion. */
export const RETURN_FADE_MS = 450;

export const returnFadeMs = (reducedMotion: boolean): number => (reducedMotion ? 0 : RETURN_FADE_MS);
