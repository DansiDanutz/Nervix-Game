import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CLOSE_GRACE_MS,
  CLOSED_POLL_MS,
  DEFAULT_OPENPLAYERS_URL,
  WINDOW_FEATURES,
  WINDOW_NAME,
  attemptLaunch,
  closedEvent,
  launchOpenPlayers,
  validateOpenPlayersUrl,
  type CloseKind,
  type LauncherDeps,
  type WindowLike,
} from "./openPlayersLauncher.ts";

test("the default OpenPlayers URL is dangg.live over https", () => {
  assert.equal(DEFAULT_OPENPLAYERS_URL, "https://dangg.live");
  assert.deepEqual(validateOpenPlayersUrl(undefined, false), { ok: true, url: "https://dangg.live/" });
  assert.deepEqual(validateOpenPlayersUrl("", false), { ok: true, url: "https://dangg.live/" });
});

test("an https URL is accepted and normalised", () => {
  assert.deepEqual(validateOpenPlayersUrl("https://openplayers.e2e.test/play", false), {
    ok: true,
    url: "https://openplayers.e2e.test/play",
  });
});

test("plain http is refused outside dev, and allowed only for localhost in dev", () => {
  assert.equal(validateOpenPlayersUrl("http://dangg.live", false).ok, false);
  assert.equal(validateOpenPlayersUrl("http://localhost:3000", false).ok, false);
  assert.equal(validateOpenPlayersUrl("http://localhost:3000", true).ok, true);
  assert.equal(validateOpenPlayersUrl("http://127.0.0.1:3000/x", true).ok, true);
  assert.equal(validateOpenPlayersUrl("http://dangg.live", true).ok, false);
});

test("credentials in the URL, other schemes and junk are refused", () => {
  assert.equal(validateOpenPlayersUrl("https://user:pw@dangg.live", false).ok, false);
  assert.equal(validateOpenPlayersUrl("https://user@dangg.live", false).ok, false);
  assert.equal(validateOpenPlayersUrl("javascript:alert(1)", true).ok, false);
  assert.equal(validateOpenPlayersUrl("ftp://dangg.live", true).ok, false);
  assert.equal(validateOpenPlayersUrl("not a url", true).ok, false);
});

test("a refused URL carries a reason", () => {
  const check = validateOpenPlayersUrl("http://dangg.live", false);
  assert.ok(!check.ok && check.reason.length > 0);
});

const APP = "https://dangg.live/";

/** A window model: blank and same-origin until navigated; a cross-origin page throws on reading href. */
function makeWindow(opts: { href?: string; crossOrigin?: boolean; closed?: boolean } = {}) {
  const log: string[] = [];
  const w = {
    closed: opts.closed ?? false,
    closes: 0,
    focuses: 0,
    log,
    crossOrigin: opts.crossOrigin ?? false,
    url: opts.href ?? "about:blank",
    location: {
      get href(): string {
        if (w.crossOrigin) throw new Error("SecurityError");
        return w.url;
      },
      replace(url: string) { log.push(`replace ${url}`); w.url = url; w.crossOrigin = true; },
    },
    close() { w.closes += 1; w.closed = true; },
    focus() { w.focuses += 1; },
  };
  return w;
}

function fakeDeps(win: WindowLike | null | "throw") {
  const calls: { url: string; name: string; features: string }[] = [];
  let tick: (() => void) | null = null;
  let interval: number | null = null;
  let cleared = 0;
  let clock = 0;
  let away: (() => void) | null = null;
  let back: (() => void) | null = null;
  let unwatched = 0;
  const deps: LauncherDeps = {
    open: (url, name, features) => {
      calls.push({ url, name, features });
      if (win === "throw") throw new Error("blocked");
      return win;
    },
    setInterval: (fn, ms) => {
      tick = fn;
      interval = ms;
      return 7;
    },
    clearInterval: () => {
      cleared += 1;
    },
    now: () => clock,
    watchGame: (onAway, onBack) => {
      away = onAway;
      back = onBack;
      return () => { unwatched += 1; };
    },
  };
  return {
    deps, calls,
    fire: () => tick?.(),
    interval: () => interval,
    cleared: () => cleared,
    unwatched: () => unwatched,
    advance: (ms: number) => { clock += ms; },
    away: () => away?.(),
    back: () => back?.(),
  };
}

const closes = () => {
  const seen: CloseKind[] = [];
  return { seen, onClosed: (how: CloseKind) => { seen.push(how); } };
};

test("launch opens a blank named popup, keeps its handle, then sends it to the app", () => {
  const win = makeWindow();
  const f = fakeDeps(win);
  const result = launchOpenPlayers(APP, f.deps, () => {});
  assert.equal(result.kind, "opened");
  assert.deepEqual(f.calls, [{ url: "", name: WINDOW_NAME, features: WINDOW_FEATURES }]);
  assert.equal(WINDOW_NAME, "openplayers");
  assert.doesNotMatch(WINDOW_FEATURES, /noopener|noreferrer/);
  assert.deepEqual(win.log, [`replace ${APP}`]);
  assert.equal(f.interval(), CLOSED_POLL_MS);
  assert.equal(CLOSED_POLL_MS, 500);
});

test("a window already showing the app is reattached and focused, never reloaded", () => {
  const win = makeWindow({ href: APP, crossOrigin: true });
  const f = fakeDeps(win);
  const c = closes();
  const result = launchOpenPlayers(APP, f.deps, c.onClosed);
  assert.equal(result.kind, "opened");
  assert.deepEqual(win.log, [], "no navigation of a live app window");
  assert.equal(win.focuses, 1);
  // A long-lived window closing soon after the reattach is the player, not a blocker.
  win.closed = true;
  f.fire();
  assert.deepEqual(c.seen, ["closed"]);
});

test("onClosed fires once as closed after the grace period, and watching stops", () => {
  const win = makeWindow();
  const f = fakeDeps(win);
  const c = closes();
  launchOpenPlayers(APP, f.deps, c.onClosed);
  f.fire();
  assert.deepEqual(c.seen, []);
  f.advance(CLOSE_GRACE_MS + 1);
  win.closed = true;
  f.fire();
  f.fire();
  assert.deepEqual(c.seen, ["closed"]);
  assert.equal(f.cleared(), 1);
  assert.equal(f.unwatched(), 1);
});

test("a window closed at once, before the game lost focus, was closed by a blocker", () => {
  const win = makeWindow();
  const f = fakeDeps(win);
  const c = closes();
  launchOpenPlayers(APP, f.deps, c.onClosed);
  f.advance(CLOSED_POLL_MS);
  win.closed = true;
  f.fire();
  assert.deepEqual(c.seen, ["blocked"]);
});

test("a quick close after the game lost focus to the app is the player closing it", () => {
  const win = makeWindow();
  const f = fakeDeps(win);
  const c = closes();
  launchOpenPlayers(APP, f.deps, c.onClosed);
  f.away();
  f.advance(CLOSED_POLL_MS);
  win.closed = true;
  f.fire();
  assert.deepEqual(c.seen, ["closed"]);
});

test("coming back to the game checks at once, without waiting for a throttled poll", () => {
  const win = makeWindow();
  const f = fakeDeps(win);
  const c = closes();
  launchOpenPlayers(APP, f.deps, c.onClosed);
  f.away();
  f.advance(60_000);
  win.closed = true;
  f.back();
  assert.deepEqual(c.seen, ["closed"]);
  f.fire();
  assert.equal(c.seen.length, 1);
});

test("a null window, a throwing open or a window already closed at open is blocked", () => {
  assert.equal(launchOpenPlayers(APP, fakeDeps(null).deps, () => {}).kind, "blocked");
  assert.equal(launchOpenPlayers(APP, fakeDeps("throw").deps, () => {}).kind, "blocked");
  const shut = makeWindow({ closed: true });
  const f = fakeDeps(shut);
  assert.equal(launchOpenPlayers(APP, f.deps, () => {}).kind, "blocked");
  assert.deepEqual(shut.log, [], "a closed window is never navigated");
  assert.equal(f.interval(), null, "nothing is watched");
});

test("an invalid URL is never opened", () => {
  const f = fakeDeps(makeWindow());
  const result = launchOpenPlayers("http://evil.example", f.deps, () => {});
  assert.equal(result.kind, "invalid");
  assert.equal(f.calls.length, 0);
});

test("stop ends watching without firing onClosed; close also closes the window", () => {
  const win = makeWindow();
  const f = fakeDeps(win);
  const c = closes();
  const result = launchOpenPlayers(APP, f.deps, c.onClosed);
  if (result.kind !== "opened") throw new Error("expected opened");
  result.handle.stop();
  result.handle.stop();
  assert.equal(f.cleared(), 1);
  assert.equal(f.unwatched(), 1);
  win.closed = true;
  f.fire();
  f.back();
  assert.deepEqual(c.seen, []);

  const win2 = makeWindow();
  const g = fakeDeps(win2);
  const r2 = launchOpenPlayers(APP, g.deps, c.onClosed);
  if (r2.kind !== "opened") throw new Error("expected opened");
  r2.handle.close();
  assert.equal(win2.closes, 1);
  assert.equal(g.cleared(), 1);
  assert.deepEqual(c.seen, []);
});

test("attemptLaunch reports a bad configured URL as unavailable with its reason, never as blocked", () => {
  const f = fakeDeps(makeWindow());
  const bad = attemptLaunch({ ok: false, reason: "must use https" }, f.deps, () => {}, false);
  assert.deepEqual(bad, { launch: { outcome: "unavailable", reason: "must use https" }, handle: null });
  const http = attemptLaunch({ ok: true, url: "http://dangg.live/" }, f.deps, () => {}, false);
  assert.equal(http.launch.outcome, "unavailable");
  assert.equal(f.calls.length, 0);
});

test("attemptLaunch gives opened with a handle, or blocked without one", () => {
  const opened = attemptLaunch({ ok: true, url: APP }, fakeDeps(makeWindow()).deps, () => {}, false);
  assert.equal(opened.launch.outcome, "opened");
  assert.ok(opened.handle);
  assert.deepEqual(attemptLaunch({ ok: true, url: APP }, fakeDeps(null).deps, () => {}, false), { launch: { outcome: "blocked" }, handle: null });
});

test("a blocker's close becomes popupBlocked, the player's close appClosed", () => {
  assert.deepEqual(closedEvent("blocked"), { type: "popupBlocked" });
  assert.deepEqual(closedEvent("closed"), { type: "appClosed" });
});
