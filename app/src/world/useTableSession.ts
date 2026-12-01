/**
 * React side of the poker-seat flow: sitting opens the table app in its
 * own window (from the E/Enter or click handler, so the browser allows it),
 * watches until the player closes it, then fades back to the street outside
 * the casino. The game only keeps the window handle; sign-in happens in the app.
 */
import { useCallback, useEffect, useReducer, useRef } from "react";
import { attemptLaunch, closedEvent, type LaunchHandle, type LauncherDeps } from "./tableAppLauncher";
import { tableAppUrl } from "./tableAppUrl";
import { casinoExit, type Seat } from "./seats";
import { ROAMING, locksInput, overlayOf, pausesWorld, returnFadeMs, seatOf, transition, unavailableReason, type TableOverlay } from "./tableSession";
import { tableAnnouncement } from "./tableAnnounce";
import { VENUE_LABEL } from "./place";
import { announcer } from "./announce";
import { useReducedMotion } from "../ui/useControlSettings";

export type ExitPose = ReturnType<typeof casinoExit>;

export interface TableSession {
  overlay: TableOverlay;
  seatId: string | null;
  /** Why the table app is unavailable (configuration), or null. */
  unavailable: string | null;
  locked: boolean;
  paused: boolean;
  sit: (seat: Seat) => void;
  retry: () => void;
  leave: () => void;
}

/** The game window going away or coming back: a hidden or covered tab throttles timers, so check on return too. */
function watchGame(onAway: () => void, onBack: () => void): () => void {
  const onVisibility = () => (document.visibilityState === "visible" ? onBack() : onAway());
  window.addEventListener("blur", onAway);
  window.addEventListener("focus", onBack);
  document.addEventListener("visibilitychange", onVisibility);
  return () => {
    window.removeEventListener("blur", onAway);
    window.removeEventListener("focus", onBack);
    document.removeEventListener("visibilitychange", onVisibility);
  };
}

const browserDeps: LauncherDeps = {
  open: (url, name, features) => window.open(url, name, features),
  setInterval: (fn, ms) => window.setInterval(fn, ms),
  clearInterval: (id) => window.clearInterval(id as number),
  now: () => performance.now(),
  watchGame,
};

/** `onReturn` moves the player to the casino exit on the street once the fade ends. */
export function useTableSession(onReturn: (exit: ExitPose) => void): TableSession {
  const [state, dispatch] = useReducer(transition, ROAMING);
  const handle = useRef<LaunchHandle | null>(null);
  const reduced = useReducedMotion();
  const onReturnRef = useRef(onReturn);
  onReturnRef.current = onReturn;

  /** Opens (or reattaches to) the app window inside the current gesture. */
  const launch = useCallback(() => {
    handle.current?.stop();
    const attempt = attemptLaunch(tableAppUrl(), browserDeps, (how) => dispatch(closedEvent(how)), import.meta.env.DEV === true);
    handle.current = attempt.handle;
    return attempt.launch;
  }, []);

  const sit = useCallback((seat: Seat) => dispatch({ type: "sit", seatId: seat.id, ...launch() }), [launch]);
  const retry = useCallback(() => dispatch({ type: "relaunch", ...launch() }), [launch]);

  const leave = useCallback(() => {
    handle.current?.close();
    handle.current = null;
    dispatch({ type: "leaveTable" });
  }, []);

  useEffect(() => {
    const text = tableAnnouncement(state, VENUE_LABEL);
    if (text) announcer.announce(text);
  }, [state]);

  const returning = state.kind === "returning";
  useEffect(() => {
    if (!returning) return;
    const id = window.setTimeout(() => {
      onReturnRef.current(casinoExit());
      dispatch({ type: "timeout" });
    }, returnFadeMs(reduced));
    return () => window.clearTimeout(id);
  }, [returning, reduced]);

  useEffect(() => () => handle.current?.stop(), []);

  return {
    overlay: overlayOf(state),
    seatId: seatOf(state),
    unavailable: unavailableReason(state),
    locked: locksInput(state),
    paused: pausesWorld(state),
    sit,
    retry,
    leave,
  };
}
