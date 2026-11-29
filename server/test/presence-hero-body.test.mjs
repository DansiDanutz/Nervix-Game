/**
 * AV2 over presence: others see a player's saved hero body. The body is a
 * contract id (avatar-bodies.json), never a URL. C9 fails closed: an anonymous
 * user, a failed privacy lookup, a failed body lookup and an unknown stored id
 * all broadcast the default K1 body; hide-name alone keeps the saved body. A
 * saved PUT /me/avatar reaches the room without a reconnect.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { attachPresence } from "../src/presence.mjs";
import { publicIdentity } from "../src/presence-identity.mjs";
import { DEFAULT_BODY } from "../src/avatar.mjs";
import { presenceStoreResolvers } from "../src/presence-resolvers.mjs";
import { createMeRoutes } from "../src/routes/me.mjs";
import { createFakeClock } from "./helpers/fakeClock.mjs";
import { closeAll, join, nextRoom, open, selfIn, withPresence } from "./helpers/presenceClient.mjs";

const HERO = "a13_merchant";
const USERS = Object.freeze({
  watcher: Object.freeze({ id: "usr_watch", displayName: "Watcher Wim" }),
  hero: Object.freeze({ id: "usr_hero", displayName: "Hero Hal" }),
  hidden: Object.freeze({ id: "usr_hidden", displayName: "Hidden Hana" }),
  anon: Object.freeze({ id: "usr_anon", displayName: "Anon Ari" }),
  broken: Object.freeze({ id: "usr_broken", displayName: "Broken Bo" }),
  bodyless: Object.freeze({ id: "usr_bodyless", displayName: "Lost Lou" }),
  odd: Object.freeze({ id: "usr_odd", displayName: "Odd Oz" }),
});
const SETTINGS = Object.freeze({
  usr_hidden: Object.freeze({ hideName: true, anonymous: false }),
  usr_anon: Object.freeze({ hideName: false, anonymous: true }),
});
const cookieOf = (req) => /nervix_session=(\w+)/.exec(req.headers.cookie ?? "")?.[1];

/** Everyone saved the hero body except: usr_bodyless (lookup throws), usr_odd (an id outside the contract). */
function bodyStore() {
  let bodies = { usr_odd: "https://evil.example/x.glb" };
  return {
    set: (userId, body) => { bodies = { ...bodies, [userId]: body }; },
    options: Object.freeze({
      resolveSession: async (req) => USERS[cookieOf(req)] ?? null,
      resolvePreset: async () => "linen",
      resolvePrivacy: async (userId) => {
        if (userId === "usr_broken") throw new Error("settings store down");
        return SETTINGS[userId] ?? null;
      },
      resolveBody: async (userId) => {
        if (userId === "usr_bodyless") throw new Error("avatar store down");
        return bodies[userId] ?? HERO;
      },
    }),
  };
}

/** What the watcher sees of the player behind `cookie`. */
async function seenBody(url, cookie) {
  const watcher = await open(url, { cookie: "watcher" });
  await join(watcher);
  const other = await open(url, { cookie });
  const seen = nextRoom(watcher, (v) => v.players.length === 2);
  const welcome = await join(other);
  const view = selfIn(await seen, welcome.id);
  closeAll(watcher, other);
  return view;
}

test("the watcher sees a signed-in player's saved hero body", withPresence(attachPresence, bodyStore().options, async (url) => {
  assert.equal((await seenBody(url, "hero")).body, HERO);
}));

test("hide-name alone keeps the saved body", withPresence(attachPresence, bodyStore().options, async (url) => {
  const view = await seenBody(url, "hidden");
  assert.equal(view.name, "Anonymous");
  assert.equal(view.body, HERO);
}));

test("an anonymous user broadcasts the default K1 body", withPresence(attachPresence, bodyStore().options, async (url) => {
  assert.equal((await seenBody(url, "anon")).body, DEFAULT_BODY);
}));

test("a failed privacy lookup fails closed to K1", withPresence(attachPresence, bodyStore().options, async (url) => {
  assert.equal((await seenBody(url, "broken")).body, DEFAULT_BODY);
}));

test("a failed body lookup and an unknown stored id both broadcast K1, never the stored value", withPresence(attachPresence, bodyStore().options, async (url) => {
  assert.equal((await seenBody(url, "bodyless")).body, DEFAULT_BODY);
  const odd = await seenBody(url, "odd");
  assert.equal(odd.body, DEFAULT_BODY);
  assert.ok(!JSON.stringify(odd).includes("evil"));
}));

test("guests broadcast K1", withPresence(attachPresence, bodyStore().options, async (url) => {
  const watcher = await open(url, { cookie: "watcher" });
  await join(watcher);
  const guest = await open(url);
  const seen = nextRoom(watcher, (v) => v.players.length === 2);
  const wg = await join(guest);
  assert.equal(selfIn(await seen, wg.id).body, DEFAULT_BODY);
  closeAll(watcher, guest);
}));

test("without a body resolver every player is K1", withPresence(attachPresence, { resolveSession: bodyStore().options.resolveSession }, async (url) => {
  assert.equal((await seenBody(url, "hero")).body, DEFAULT_BODY);
}));

test("a body change re-applied with refreshUser reaches the room without a reconnect", async () => {
  const store = bodyStore();
  store.set("usr_hero", DEFAULT_BODY);
  let wss = null;
  const attach = (server, options) => (wss = attachPresence(server, options));
  await withPresence(attach, { ...store.options, sessionRecheckMs: 0 }, async (url) => {
    const watcher = await open(url, { cookie: "watcher" });
    await join(watcher);
    const hero = await open(url, { cookie: "hero" });
    const seen = nextRoom(watcher, (v) => v.players.length === 2);
    const wh = await join(hero);
    assert.equal(selfIn(await seen, wh.id).body, DEFAULT_BODY);
    const changed = nextRoom(watcher, (v) => selfIn(v, wh.id)?.body === "a15_traveler");
    store.set("usr_hero", "a15_traveler");
    await wss.refreshUser("usr_hero");
    await changed;
    closeAll(watcher, hero);
  })();
});

test("publicIdentity carries the body and falls back to K1 on any doubt", async () => {
  const opts = (overrides) => ({ resolvePreset: async () => "linen", resolvePrivacy: async () => null, resolveBody: async () => HERO, onError: () => {}, ...overrides });
  assert.equal((await publicIdentity({ userId: "usr_a", name: "A" }, "p_1", opts({}))).body, HERO);
  assert.equal((await publicIdentity({ userId: null, name: "Guest" }, "p_1", opts({}))).body, DEFAULT_BODY);
  assert.equal((await publicIdentity({ userId: "usr_a", name: "A" }, "p_1", opts({ resolveBody: async () => "a99" }))).body, DEFAULT_BODY);
  const errors = [];
  const failed = await publicIdentity({ userId: "usr_a", name: "A" }, "p_1", opts({ resolveBody: async () => { throw new Error("down"); }, onError: (e) => errors.push(e) }));
  assert.equal(failed.body, DEFAULT_BODY);
  assert.equal(errors.length, 1);
});

test("the store resolver reads the saved body, null without a store or user", async () => {
  const ctx = { db: { store: { getAvatar: async () => ({ preset: "linen", body: HERO }) } } };
  assert.equal(await presenceStoreResolvers(ctx).resolveBody("usr_a"), HERO);
  assert.equal(await presenceStoreResolvers(ctx).resolveBody(null), null);
  assert.equal(await presenceStoreResolvers({ db: {} }).resolveBody("usr_a"), null);
});

test("a saved PUT /me/avatar refreshes the caller's live presence; a refused one does not; a failed refresh never fails the save", async () => {
  const refreshed = [];
  const store = {
    getSession: async (token) => (token === "tok_a" ? { id: "usr_a" } : null),
    setAvatarPreset: async (_userId, preset, body) => Object.freeze({ preset, body: body ?? DEFAULT_BODY }),
  };
  const params = { req: { headers: { authorization: "Bearer tok_a" } } };
  const routes = createMeRoutes(Object.freeze({ db: { store, presence: { refreshUser: async (id) => { refreshed.push(id); } } }, clock: createFakeClock() }));
  const saved = await routes["PUT /me/avatar"]({ preset: "linen", body: HERO }, params);
  assert.equal(saved.body, HERO);
  await assert.rejects(routes["PUT /me/avatar"]({ preset: "linen", body: "a99" }, params));
  assert.deepEqual(refreshed, ["usr_a"]);
  const failing = createMeRoutes(Object.freeze({ db: { store, presence: { refreshUser: async () => { throw new Error("presence down"); } } }, clock: createFakeClock() }));
  assert.equal((await failing["PUT /me/avatar"]({ preset: "linen", body: HERO }, params)).body, HERO);
});

test("the store is never asked for a guest's or an anonymous player's body", async () => {
  let asked = 0;
  const opts = { resolvePreset: async () => "linen", resolveBody: async () => { asked += 1; return HERO; }, onError: () => {} };
  await publicIdentity({ userId: null, name: "Guest" }, "p_1", { ...opts, resolvePrivacy: async () => null });
  await publicIdentity({ userId: "usr_a", name: "A" }, "p_1", { ...opts, resolvePrivacy: async () => ({ hideName: false, anonymous: true }) });
  assert.equal(asked, 0);
});

test("no stored value outside the contract ids is ever broadcast", async () => {
  for (const body of ["https://evil.example/model.glb", "A13_MERCHANT", "", 7, {}, [], null, undefined, "k2", "__proto__"]) {
    const opts = { resolvePreset: async () => "linen", resolvePrivacy: async () => null, resolveBody: async () => body, onError: () => {} };
    assert.equal((await publicIdentity({ userId: "usr_a", name: "A" }, "p_1", opts)).body, DEFAULT_BODY, JSON.stringify(body));
  }
});

test("a slow older identity re-apply never overwrites a newer anonymous state", async () => {
  const store = bodyStore();
  let privacyCalls = 0;
  let releaseFirst = () => {};
  const gate = new Promise((resolve) => { releaseFirst = resolve; });
  let wss = null;
  const attach = (server, options) => (wss = attachPresence(server, options));
  const options = {
    ...store.options,
    sessionRecheckMs: 0,
    resolvePrivacy: async (userId) => {
      if (userId !== "usr_hero") return null;
      privacyCalls += 1;
      if (privacyCalls === 1) return null; // join: public
      if (privacyCalls === 2) { await gate; return { hideName: false, anonymous: false }; } // R1: stale, slow
      return { hideName: false, anonymous: true }; // R2: the user went anonymous
    },
  };
  await withPresence(attach, options, async (url) => {
    const hero = await open(url, { cookie: "hero" });
    await join(hero);
    const slow = wss.refreshUser("usr_hero"); // R1 reads "public" and waits
    await new Promise((resolve) => setTimeout(resolve, 20));
    await wss.refreshUser("usr_hero"); // R2 resolves anonymous and k1
    releaseFirst();
    await slow;
    const late = await open(url, { cookie: "watcher" });
    const welcome = await join(late);
    const seen = welcome.players.find((p) => p.name !== "Watcher Wim");
    assert.equal(seen.body, DEFAULT_BODY, "the stale reapply must not restore the saved body");
    assert.equal(seen.name, "Anonymous");
    closeAll(hero, late);
  })();
});

test("a body read that starts after a save never reuses a read that started before it", async () => {
  let row = { preset: "linen", body: HERO };
  let releaseOld;
  const held = new Promise((resolve) => { releaseOld = resolve; });
  let reads = 0;
  const store = {
    getAvatar: async () => {
      reads += 1;
      const snapshot = row; // what the database returns is fixed when the query starts
      if (reads === 1) await held; // a recheck's read is still in flight during the save
      return snapshot;
    },
  };
  const r = presenceStoreResolvers({ db: { store } });
  const recheck = r.resolveBody("usr_a");
  row = { preset: "linen", body: DEFAULT_BODY }; // PUT /me/avatar commits k1
  const refreshed = await r.resolveBody("usr_a");
  releaseOld();
  assert.equal(refreshed, DEFAULT_BODY, "the post-save refresh must see the saved body");
  assert.equal(await recheck, HERO);
});

test("the API wires presence into db.presence so a save refreshes open sockets", () => {
  const source = readFileSync(new URL("../src/index.mjs", import.meta.url), "utf8");
  assert.match(source, /ctx\.db\.presence\s*=\s*attachPresence\(/);
});
