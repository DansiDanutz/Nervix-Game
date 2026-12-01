import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CLOSED_POLL_MS,
  DEFAULT_OPENPLAYERS_URL,
  WINDOW_FEATURES,
  WINDOW_NAME,
  launchOpenPlayers,
  validateOpenPlayersUrl,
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

function fakeDeps(win: WindowLike | null | "throw") {
  const calls: { url: string; name: string; features: string }[] = [];
  let tick: (() => void) | null = null;
  let interval: number | null = null;
  let cleared = 0;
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
  };
  return { deps, calls, fire: () => tick?.(), interval: () => interval, cleared: () => cleared };
}

const makeWindow = () => {
  const w = { closed: false, closes: 0, close() { w.closes += 1; w.closed = true; } };
  return w;
};

test("launch opens one named popup without noopener so the handle stays usable", () => {
  const win = makeWindow();
  const f = fakeDeps(win);
  const result = launchOpenPlayers("https://dangg.live/", f.deps, () => {});
  assert.equal(result.kind, "opened");
  assert.deepEqual(f.calls, [{ url: "https://dangg.live/", name: WINDOW_NAME, features: WINDOW_FEATURES }]);
  assert.equal(WINDOW_NAME, "openplayers");
  assert.doesNotMatch(WINDOW_FEATURES, /noopener|noreferrer/);
  assert.equal(f.interval(), CLOSED_POLL_MS);
  assert.equal(CLOSED_POLL_MS, 500);
});

test("onClosed fires once when the polled window reports closed, and polling stops", () => {
  const win = makeWindow();
  const f = fakeDeps(win);
  let closedCount = 0;
  launchOpenPlayers("https://dangg.live/", f.deps, () => { closedCount += 1; });
  f.fire();
  assert.equal(closedCount, 0);
  win.closed = true;
  f.fire();
  f.fire();
  assert.equal(closedCount, 1);
  assert.equal(f.cleared(), 1);
});

test("a null window or a throwing open counts as blocked", () => {
  assert.equal(launchOpenPlayers("https://dangg.live/", fakeDeps(null).deps, () => {}).kind, "blocked");
  assert.equal(launchOpenPlayers("https://dangg.live/", fakeDeps("throw").deps, () => {}).kind, "blocked");
});

test("an invalid URL is never opened", () => {
  const f = fakeDeps(makeWindow());
  const result = launchOpenPlayers("http://evil.example", f.deps, () => {});
  assert.equal(result.kind, "invalid");
  assert.equal(f.calls.length, 0);
});

test("stop ends polling without firing onClosed; close also closes the window", () => {
  const win = makeWindow();
  const f = fakeDeps(win);
  let closedCount = 0;
  const result = launchOpenPlayers("https://dangg.live/", f.deps, () => { closedCount += 1; });
  assert.equal(result.kind, "opened");
  if (result.kind !== "opened") return;
  result.handle.stop();
  result.handle.stop();
  assert.equal(f.cleared(), 1);
  win.closed = true;
  f.fire();
  assert.equal(closedCount, 0);

  const win2 = makeWindow();
  const g = fakeDeps(win2);
  const r2 = launchOpenPlayers("https://dangg.live/", g.deps, () => { closedCount += 1; });
  if (r2.kind !== "opened") throw new Error("expected opened");
  r2.handle.close();
  assert.equal(win2.closes, 1);
  assert.equal(g.cleared(), 1);
  assert.equal(closedCount, 0);
});
