/**
 * The poker-seat session: sit at a casino table, play in the OpenPlayers app
 * window, and return to the street when the app closes. Pure: no runtime
 * imports, every state is frozen and unchanged events keep the same reference.
 */
export type TableState =
  | { readonly kind: "roaming"; readonly returned: boolean }
  | { readonly kind: "seated"; readonly seatId: string; readonly phase: "launching" | "blocked" }
  | { readonly kind: "playing"; readonly seatId: string }
  | { readonly kind: "returning"; readonly seatId: string; readonly reason: "appClosed" | "leaveTable" };

export type TableEvent =
  | { readonly type: "sit"; readonly seatId: string }
  | { readonly type: "appOpened" }
  | { readonly type: "popupBlocked" }
  | { readonly type: "appClosed" }
  | { readonly type: "leaveTable" }
  | { readonly type: "timeout" };

export type TableOverlay = "none" | "launching" | "blocked" | "playing" | "fade";

export const ROAMING: TableState = Object.freeze({ kind: "roaming", returned: false });

const RETURNED: TableState = Object.freeze({ kind: "roaming", returned: true });

const seated = (seatId: string, phase: "launching" | "blocked"): TableState =>
  Object.freeze({ kind: "seated", seatId, phase });
const playing = (seatId: string): TableState => Object.freeze({ kind: "playing", seatId });
const returning = (seatId: string, reason: "appClosed" | "leaveTable"): TableState =>
  Object.freeze({ kind: "returning", seatId, reason });

function fromSeated(s: Extract<TableState, { kind: "seated" }>, e: TableEvent): TableState {
  if (e.type === "leaveTable") return returning(s.seatId, "leaveTable");
  if (e.type === "appOpened") return playing(s.seatId);
  if (s.phase !== "launching") return s;
  return e.type === "popupBlocked" || e.type === "timeout" ? seated(s.seatId, "blocked") : s;
}

export function transition(state: TableState, event: TableEvent): TableState {
  switch (state.kind) {
    case "roaming":
      return event.type === "sit" ? seated(event.seatId, "launching") : state;
    case "seated":
      return fromSeated(state, event);
    case "playing":
      if (event.type === "appClosed") return returning(state.seatId, "appClosed");
      return event.type === "leaveTable" ? returning(state.seatId, "leaveTable") : state;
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

/** If the window has not been reported open by then, offer the manual Open button. */
export const LAUNCH_TIMEOUT_MS = 4000;

/** Short fade back to the street; skipped under reduced motion. */
export const RETURN_FADE_MS = 450;

export const returnFadeMs = (reducedMotion: boolean): number => (reducedMotion ? 0 : RETURN_FADE_MS);
