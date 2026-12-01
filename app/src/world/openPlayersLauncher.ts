/**
 * Opens the OpenPlayers app (https://dangg.live by default) in its own named
 * window and reports when the player closes it. The game never sees or passes
 * credentials: the player signs in inside that window. The handle is kept (no
 * noopener) only to poll `closed` and to close it on Leave table.
 * Pure: browser APIs come in through LauncherDeps.
 */
export const DEFAULT_OPENPLAYERS_URL = "https://dangg.live";
export const WINDOW_NAME = "openplayers";
export const WINDOW_FEATURES = "popup=yes,width=1280,height=860";
export const CLOSED_POLL_MS = 500;

const DEV_HOSTS: ReadonlySet<string> = new Set(["localhost", "127.0.0.1"]);

export type UrlCheck = { readonly ok: true; readonly url: string } | { readonly ok: false; readonly reason: string };

export interface WindowLike {
  readonly closed: boolean;
  close: () => void;
  focus?: () => void;
}

export interface LauncherDeps {
  open: (url: string, name: string, features: string) => WindowLike | null;
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (id: unknown) => void;
}

export interface LaunchHandle {
  /** Stop polling; onClosed will not fire. */
  stop: () => void;
  /** Stop polling and close the app window. */
  close: () => void;
}

export type LaunchResult =
  | { readonly kind: "opened"; readonly handle: LaunchHandle }
  | { readonly kind: "blocked" }
  | { readonly kind: "invalid"; readonly reason: string };

const refuse = (reason: string): UrlCheck => Object.freeze({ ok: false, reason });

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

function openWindow(url: string, deps: LauncherDeps): WindowLike | null {
  try {
    return deps.open(url, WINDOW_NAME, WINDOW_FEATURES);
  } catch {
    return null;
  }
}

export function launchOpenPlayers(url: string, deps: LauncherDeps, onClosed: () => void, dev = false): LaunchResult {
  const check = validateOpenPlayersUrl(url, dev);
  if (!check.ok) return Object.freeze({ kind: "invalid", reason: check.reason });
  const win = openWindow(check.url, deps);
  if (!win) return Object.freeze({ kind: "blocked" });
  let active = true;
  const stop = () => {
    if (!active) return;
    active = false;
    deps.clearInterval(timer);
  };
  const timer = deps.setInterval(() => {
    if (!active || !win.closed) return;
    stop();
    onClosed();
  }, CLOSED_POLL_MS);
  const close = () => {
    stop();
    if (!win.closed) win.close();
  };
  return Object.freeze({ kind: "opened", handle: Object.freeze({ stop, close }) });
}
