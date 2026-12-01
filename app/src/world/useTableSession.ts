/**
 * React side of the poker-seat flow: sitting opens the OpenPlayers app in its
 * own window (from the E/Enter or click handler, so the browser allows it),
 * polls until the player closes it, then fades back to the street outside the
 * casino. The game only keeps the window handle; sign-in happens in the app.
 */
import { useCallback, useEffect, useReducer, useRef } from "react";
import { launchOpenPlayers, type LaunchHandle, type LauncherDeps } from "./openPlayersLauncher";
import { openPlayersUrl } from "./openPlayersUrl";
import { casinoExit, type Seat } from "./seats";
import { LAUNCH_TIMEOUT_MS, ROAMING, locksInput, overlayOf, pausesWorld, returnFadeMs, seatOf, transition, type TableOverlay } from "./tableSession";
import { tableAnnouncement } from "./tableAnnounce";
import { announcer } from "./announce";
import { useReducedMotion } from "../ui/useControlSettings";

export type ExitPose = ReturnType<typeof casinoExit>;

export interface TableSession {
  overlay: TableOverlay;
  seatId: string | null;
  locked: boolean;
  paused: boolean;
  sit: (seat: Seat) => void;
  retry: () => void;
  leave: () => void;
}

const browserDeps: LauncherDeps = {
  open: (url, name, features) => window.open(url, name, features),
  setInterval: (fn, ms) => window.setInterval(fn, ms),
  clearInterval: (id) => window.clearInterval(id as number),
};

/** `onReturn` moves the player to the casino exit on the street once the fade ends. */
export function useTableSession(onReturn: (exit: ExitPose) => void): TableSession {
  const [state, dispatch] = useReducer(transition, ROAMING);
  const handle = useRef<LaunchHandle | null>(null);
  const reduced = useReducedMotion();
  const onReturnRef = useRef(onReturn);
  onReturnRef.current = onReturn;

  const launch = useCallback(() => {
    handle.current?.stop();
    handle.current = null;
    const url = openPlayersUrl();
    const result = url.ok
      ? launchOpenPlayers(url.url, browserDeps, () => dispatch({ type: "appClosed" }), import.meta.env.DEV === true)
      : null;
    if (result?.kind !== "opened") return dispatch({ type: "popupBlocked" });
    handle.current = result.handle;
    dispatch({ type: "appOpened" });
  }, []);

  const sit = useCallback((seat: Seat) => {
    dispatch({ type: "sit", seatId: seat.id });
    launch();
  }, [launch]);

  const leave = useCallback(() => {
    handle.current?.close();
    handle.current = null;
    dispatch({ type: "leaveTable" });
  }, []);

  useEffect(() => {
    const text = tableAnnouncement(state);
    if (text) announcer.announce(text);
  }, [state]);

  // Watchdog: a launch that never reports offers the manual Open button.
  const launching = state.kind === "seated" && state.phase === "launching";
  useEffect(() => {
    if (!launching) return;
    const id = window.setTimeout(() => dispatch({ type: "timeout" }), LAUNCH_TIMEOUT_MS);
    return () => window.clearTimeout(id);
  }, [launching]);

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
    locked: locksInput(state),
    paused: pausesWorld(state),
    sit,
    retry: launch,
    leave,
  };
}
