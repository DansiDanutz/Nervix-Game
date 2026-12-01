/**
 * Opens the OpenPlayers app (https://dangg.live by default) in its own named
 * window and reports when the player closes it. The game never sees or passes
 * credentials: the player signs in inside that window.
 *
 * The game keeps the window handle, to poll `closed` and to close it on Leave
 * table. The opener is deliberately kept too: Chromium refuses window.close()
 * from the game once the popup's opener is cleared, so clearing it would leave
 * the app open after Leave table. The URL is validated (https, no credentials).
 * The window opens blank and is then sent to the app, so a window of that name
 * already showing the app is reattached, never reloaded. Pure: browser APIs
 * come in through LauncherDeps.
 */
import type { LaunchOutcome, TableEvent } from "./tableSession.ts";

export const DEFAULT_OPENPLAYERS_URL = "https://dangg.live";
export const WINDOW_NAME = "openplayers";
export const WINDOW_FEATURES = "popup=yes,width=1280,height=860";
export const CLOSED_POLL_MS = 500;
/** A window closed this soon after opening, before the game ever lost focus, was closed by a blocker. */
export const CLOSE_GRACE_MS = 1000;

const BLANK = "about:blank";
const DEV_HOSTS: ReadonlySet<string> = new Set(["localhost", "127.0.0.1"]);

export type UrlCheck = { readonly ok: true; readonly url: string } | { readonly ok: false; readonly reason: string };

export interface WindowLike {
  readonly closed: boolean;
  close: () => void;
  focus?: () => void;
  /** Reading `href` throws while the window shows another origin. */
  readonly location: { readonly href: string; replace: (url: string) => void };
}

export interface LauncherDeps {
  open: (url: string, name: string, features: string) => WindowLike | null;
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (id: unknown) => void;
  now: () => number;
  /** Calls onAway when the game window loses focus or is hidden, onBack when it is shown or focused again. Returns an unsubscribe. */
  watchGame: (onAway: () => void, onBack: () => void) => () => void;
}

export interface LaunchHandle {
  /** Stop watching; onClosed will not fire. */
  stop: () => void;
  /** Stop watching and close the app window. */
  close: () => void;
}

/** "blocked": the window was closed by a popup blocker straight after opening. */
export type CloseKind = "closed" | "blocked";

export type LaunchResult =
  | { readonly kind: "opened"; readonly handle: LaunchHandle }
  | { readonly kind: "blocked" }
  | { readonly kind: "invalid"; readonly reason: string };

const refuse = (reason: string): UrlCheck => Object.freeze({ ok: false, reason });
const BLOCKED: LaunchResult = Object.freeze({ kind: "blocked" });

export function validateOpenPlayersUrl(raw: string | undefined, dev: boolean): UrlCheck {
  const text = raw && raw.trim() ? raw.trim() : DEFAULT_OPENPLAYERS_URL;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return refuse("not a valid URL");
  }
  if (url.username || url.password) return refuse("must not carry credentials");
  const devHttp = dev && url.protocol === "http:" && DEV_HOSTS.has(url.hostname);
  if (url.protocol !== "https:" && !devHttp) return refuse("must use https (http only for localhost in dev)");
  return Object.freeze({ ok: true, url: url.href });
}

/** True only for a window still on our own blank page; another origin throws on read. */
function isFreshBlank(win: WindowLike): boolean {
  try {
    return win.location.href === BLANK;
  } catch {
    return false;
  }
}

/** A blank window we just opened: send it to the app (replace, so Back never shows the blank page). */
function navigateFresh(win: WindowLike, url: string): boolean {
  try {
    win.location.replace(url);
    return true;
  } catch {
    win.close();
    return false;
  }
}

type Opened = { readonly win: WindowLike; readonly fresh: boolean };

/** An empty URL never navigates an existing named window, so a live app session is reattached, not reloaded. */
function openOrReattach(url: string, deps: LauncherDeps): Opened | null {
  let win: WindowLike | null;
  try {
    win = deps.open("", WINDOW_NAME, WINDOW_FEATURES);
  } catch {
    return null;
  }
  if (!win || win.closed) return null;
  if (!isFreshBlank(win)) {
    win.focus?.();
    return { win, fresh: false };
  }
  return navigateFresh(win, url) ? { win, fresh: true } : null;
}

function watchWindow(win: WindowLike, fresh: boolean, deps: LauncherDeps, onClosed: (how: CloseKind) => void): LaunchHandle {
  const openedAt = deps.now();
  let away = !fresh;
  let active = true;
  const check = () => {
    if (!active || !win.closed) return;
    stop();
    const early = !away && deps.now() - openedAt < CLOSE_GRACE_MS;
    onClosed(early ? "blocked" : "closed");
  };
  const timer = deps.setInterval(check, CLOSED_POLL_MS);
  const unwatch = deps.watchGame(() => { away = true; }, check);
  function stop() {
    if (!active) return;
    active = false;
    deps.clearInterval(timer);
    unwatch();
  }
  const close = () => {
    stop();
    if (!win.closed) win.close();
  };
  return Object.freeze({ stop, close });
}

export function launchOpenPlayers(url: string, deps: LauncherDeps, onClosed: (how: CloseKind) => void, dev = false): LaunchResult {
  const check = validateOpenPlayersUrl(url, dev);
  if (!check.ok) return Object.freeze({ kind: "invalid", reason: check.reason });
  const opened = openOrReattach(check.url, deps);
  if (!opened) return BLOCKED;
  return Object.freeze({ kind: "opened", handle: watchWindow(opened.win, opened.fresh, deps, onClosed) });
}

/** One launch attempt from the sit (or Open OpenPlayers) gesture, as the table outcome it produces. */
export interface LaunchAttempt {
  readonly launch: LaunchOutcome;
  /** Set only when the window opened: stop or close it later. */
  readonly handle: LaunchHandle | null;
}

const BLOCKED_ATTEMPT: LaunchAttempt = Object.freeze({ launch: Object.freeze({ outcome: "blocked" }), handle: null });
const unavailable = (reason: string): LaunchAttempt =>
  Object.freeze({ launch: Object.freeze({ outcome: "unavailable", reason }), handle: null });

/** A bad VITE_OPENPLAYERS_URL is reported as unavailable with its reason, never as a blocked popup. */
export function attemptLaunch(url: UrlCheck, deps: LauncherDeps, onClosed: (how: CloseKind) => void, dev: boolean): LaunchAttempt {
  if (!url.ok) return unavailable(url.reason);
  const result = launchOpenPlayers(url.url, deps, onClosed, dev);
  if (result.kind === "invalid") return unavailable(result.reason);
  if (result.kind === "blocked") return BLOCKED_ATTEMPT;
  return Object.freeze({ launch: Object.freeze({ outcome: "opened" }), handle: result.handle });
}

/** The event a closed window sends: a blocker closing it at once leaves the player seated. */
export const closedEvent = (how: CloseKind): TableEvent =>
  how === "blocked" ? { type: "popupBlocked" } : { type: "appClosed" };
