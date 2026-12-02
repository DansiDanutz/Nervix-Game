// Run from app/: node --test src/net/presenceEmote.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as model from "../world/emotes.ts";
import { EMOTE_ANNOUNCE_GAP_MS, EMOTE_COOLDOWN_SLACK_MS, EMOTE_SHOW_MS } from "../world/emotes.ts";
import { EMOTE_HOLD_MAX, EMOTE_HOLD_MS, createEmoteStore, emoteMessage, emoteSeenIn, holdEmote, releaseHeld, shownNameIn } from "./presenceEmote.ts";

const ME = "p_aaaaaaaaaaaa";
const MIRA = "p_bbbbbbbbbbbb";
const FAR = "p_cccccccccccc";
const member = (id: string, name: string, place = "plaza") => Object.freeze({ id, name, place, preset: "teal", x: 0, z: 0, yaw: 0 });
const ROOM = Object.freeze([member(ME, "Anonymous"), member(MIRA, "Mira"), member(FAR, "Far", "openpoker")]);
/** The server's broadcast, exactly as server/src/presence.mjs sends it: the handle as `id`, and the slug. */
const broadcast = (id: string, emote: unknown = "wave") => ({ type: "emote", id, emote });

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

/* The wire. */

test("the emote frame carries the slug and nothing else: no id, name or place", () => {
  assert.deepEqual(emoteMessage("wave"), { type: "emote", emote: "wave" });
  assert.doesNotMatch(JSON.stringify(emoteMessage("thanks")), /usr_|demo_|userId|name|place|"id"/);
});

test("a broadcast from someone in this place is seen under the name the room shows for them", () => {
  assert.deepEqual(emoteSeenIn(broadcast(MIRA, "bow"), ROOM, ME, "plaza"), { playerId: MIRA, slug: "bow", name: "Mira", self: false });
});

test("the sender hears their own emote back, under the name the others see", () => {
  assert.deepEqual(emoteSeenIn(broadcast(ME), ROOM, ME, "plaza"), { playerId: ME, slug: "wave", name: "Anonymous", self: true });
});

test("an emote from a handle that is not in this place is dropped", () => {
  assert.equal(emoteSeenIn(broadcast("p_dddddddddddd"), ROOM, ME, "plaza"), null, "unknown handle");
  assert.equal(emoteSeenIn(broadcast(FAR), ROOM, ME, "plaza"), null, "a stale entry from another place");
  assert.equal(emoteSeenIn(broadcast(MIRA), ROOM, ME, null), null, "no room at all");
  assert.equal(emoteSeenIn(broadcast(MIRA), [], ME, "plaza"), null);
});

test("malformed frames are dropped, and other frame types are not emotes", () => {
  for (const frame of [null, undefined, "emote", 7, [], [broadcast(MIRA)], {}, { type: "emote" }, { type: "emote", id: MIRA },
    { type: "emote", id: 7, emote: "wave" }, { type: "emote", id: "", emote: "wave" }, broadcast(MIRA, 7), broadcast(MIRA, null),
    { type: "say", id: MIRA, emote: "wave", text: "hi" }, { type: "delta", id: MIRA, emote: "wave" }]) {
    assert.equal(emoteSeenIn(frame, ROOM, ME, "plaza"), null, JSON.stringify(frame));
  }
});

test("the name others see is the room's entry for this connection, and null in no room", () => {
  assert.equal(shownNameIn(ROOM, ME, "plaza"), "Anonymous");
  assert.equal(shownNameIn(ROOM, MIRA, "plaza"), "Mira");
  assert.equal(shownNameIn(ROOM, null, "plaza"), null, "the server has not named this connection yet");
  assert.equal(shownNameIn(ROOM, ME, null), null, "parked in no room");
  assert.equal(shownNameIn([], ME, "plaza"), null, "a refused place empties the room");
  assert.equal(shownNameIn(ROOM, FAR, "plaza"), null, "still listed under the place just left");
});

/* The store: the say path, for emotes. */

function setup() {
  const clock = { now: 0 };
  const said: string[] = [];
  const sent: unknown[] = [];
  const store = createEmoteStore(model, { now: () => clock.now, announce: (text) => said.push(text) });
  const online = () => {
    store.setSender((frame) => sent.push(frame));
    store.setRoom(ROOM, ME, "plaza");
  };
  return { clock, said, sent, store, online };
}

test("offline, a press sends nothing and says so", () => {
  const { store, sent } = setup();
  assert.deepEqual(store.press("wave"), { ok: false, reason: "unseen" });
  assert.deepEqual(sent, []);
  assert.equal(store.get().shownAs, null);
});

test("a sender without a room is still nobody to wave at: parked players send nothing", () => {
  const { store, sent } = setup();
  store.setSender((frame) => sent.push(frame));
  store.setRoom([], ME, "plaza");
  assert.deepEqual(store.press("wave"), { ok: false, reason: "unseen" });
  assert.deepEqual(sent, []);
});

test("in a room, a press sends exactly the emote frame, once", () => {
  const { store, sent, online } = setup();
  online();
  assert.equal(store.get().shownAs, "Anonymous");
  assert.deepEqual(store.press("cheer"), { ok: true });
  assert.deepEqual(sent, [{ type: "emote", emote: "cheer" }]);
  assert.deepEqual(store.get().emoting, [], "nothing is shown until the server broadcasts it");
});

test("five quick presses send three frames; one more goes a second later", () => {
  const { store, sent, online, clock } = setup();
  online();
  const results = [0, 1, 2, 3, 4].map(() => store.press("wave").ok);
  assert.deepEqual(results, [true, true, true, false, false]);
  assert.equal(sent.length, 3);
  assert.deepEqual(store.press("wave"), { ok: false, reason: "cooldown" });
  clock.now = 1000 + EMOTE_COOLDOWN_SLACK_MS;
  assert.equal(store.press("wave").ok, true);
  assert.equal(sent.length, 4);
});

test("a socket that drops takes the sender and the audience with it", () => {
  const { store, sent, online } = setup();
  online();
  store.setSender(null);
  store.setRoom([], null, "plaza");
  assert.deepEqual(store.press("wave"), { ok: false, reason: "unseen" });
  assert.deepEqual(sent, []);
  assert.equal(store.get().bucket.tokens, 3, "a refused press costs nothing");
});

test("a broadcast is shown for its lifetime and announced through the live region's announcer", () => {
  const { store, said, online, clock } = setup();
  online();
  let notified = 0;
  const unsubscribe = store.subscribe(() => { notified += 1; });
  store.receive(broadcast(MIRA, "bow"), ROOM, ME, "plaza");
  assert.equal(notified, 1);
  assert.deepEqual(store.get().emoting.map((e) => [e.playerId, e.emote, e.name, e.self]), [[MIRA, "bow", "Mira", false]]);
  assert.deepEqual(said, ["Mira bows"]);
  clock.now = EMOTE_SHOW_MS - 1;
  store.expire();
  assert.equal(store.get().emoting.length, 1);
  assert.equal(notified, 1, "nothing changed, nobody is told");
  clock.now = EMOTE_SHOW_MS;
  store.expire();
  assert.deepEqual(store.get().emoting, []);
  assert.equal(notified, 2);
  unsubscribe();
  store.receive(broadcast(MIRA), ROOM, ME, "plaza");
  assert.equal(notified, 2);
});

test("the player's own broadcast is drawn over them with the name others see, and announced as theirs", () => {
  const { store, said, online } = setup();
  online();
  store.press("thanks");
  store.receive(broadcast(ME, "thanks"), ROOM, ME, "plaza");
  assert.deepEqual(store.get().emoting.map((e) => [e.self, e.name, e.emote]), [[true, "Anonymous", "thanks"]]);
  assert.deepEqual(said, ["You say thank you"]);
});

test("a slug the client does not own is never shown or spoken, whatever the server relays", () => {
  const { store, said, online } = setup();
  online();
  const before = store.get();
  for (const slug of ["dance", "moonwalk", "wave-harder", "a"]) store.receive(broadcast(MIRA, slug), ROOM, ME, "plaza");
  assert.equal(store.get(), before);
  assert.deepEqual(said, []);
});

test("a crowd is announced at most once a second; every emote is still drawn", () => {
  const { store, said, online, clock } = setup();
  online();
  const crowd = Array.from({ length: 30 }, (_, i) => member(`p_${String(i).padStart(12, "0")}`, `N${i}`));
  for (const [i, p] of crowd.entries()) {
    clock.now = i * 100; // 30 emotes in 3 s
    store.receive(broadcast(p.id, "cheer"), crowd, ME, "plaza");
  }
  assert.deepEqual(said, ["N0 cheers", "N10 cheers", "N20 cheers"]);
  assert.equal(EMOTE_ANNOUNCE_GAP_MS, 1000);
  assert.equal(store.get().emoting.length, 25, "the five that ran out were dropped as the others came in");
});

test("leaving the place clears who was emoting at once; the cooldown stays", () => {
  const { store, online } = setup();
  online();
  store.press("wave");
  store.receive(broadcast(MIRA), ROOM, ME, "plaza");
  store.leavePlace();
  assert.deepEqual(store.get().emoting, []);
  assert.equal(store.get().shownAs, null, "nobody can see the player until the next room arrives");
  assert.equal(store.get().bucket.tokens, 2);
  store.setRoom(ROOM, ME, "plaza");
  assert.equal(store.get().shownAs, "Anonymous");
});

/*
 * An emote that arrives before its sender. The server broadcasts an emote at once but tells the
 * room who joined on its next tick (server/src/presence.mjs), so a newcomer's first emote can be
 * here before the delta that names them.
 */

const NEW = "p_eeeeeeeeeeee";
const WITH_NEW = Object.freeze([...ROOM, member(NEW, "Noor")]);
const known = (slug: unknown) => model.emoteBySlug(slug) !== null;
const NOTHING_HELD = Object.freeze([]);

test("the hold is a little over the server's room tick, and bounded", () => {
  const tick = Number(source("../../../server/src/presence-transport.mjs").match(/export const DEFAULT_TICK_MS = (\d+);/)?.[1]);
  assert.equal(tick, 100, "the tick this hold was sized for");
  assert.ok(EMOTE_HOLD_MS > tick && EMOTE_HOLD_MS <= 3 * tick, `${EMOTE_HOLD_MS} ms`);
  assert.ok(EMOTE_HOLD_MAX >= 1 && EMOTE_HOLD_MAX <= 16);
});

test("an emote from a handle the room does not list yet is held, with the place it was heard in", () => {
  const held = holdEmote(NOTHING_HELD, broadcast(NEW, "bow"), "plaza", 1000, known);
  assert.deepEqual(held, [{ id: NEW, emote: "bow", place: "plaza", until: 1000 + EMOTE_HOLD_MS }]);
  assert.ok(Object.isFrozen(held) && Object.isFrozen(held[0]));
});

test("nothing is held that could never be shown: no room, a malformed frame, an unknown slug, an oversized id", () => {
  assert.equal(holdEmote(NOTHING_HELD, broadcast(NEW), null, 0, known), NOTHING_HELD, "in no room");
  for (const frame of [null, "emote", {}, { type: "emote", id: NEW }, { type: "emote", id: "", emote: "wave" }, broadcast(NEW, 7), { type: "say", id: NEW, emote: "wave" },
    broadcast(NEW, "moonwalk"), broadcast("p_".padEnd(200, "x"))]) {
    assert.equal(holdEmote(NOTHING_HELD, frame, "plaza", 0, known), NOTHING_HELD, JSON.stringify(frame));
  }
});

test("one held emote per handle, the newer one, and what has run out goes as others come in", () => {
  const first = holdEmote(NOTHING_HELD, broadcast(NEW, "wave"), "plaza", 0, known);
  const second = holdEmote(first, broadcast(NEW, "bow"), "plaza", 10, known);
  assert.deepEqual(second.map((h) => [h.id, h.emote]), [[NEW, "bow"]]);
  const later = holdEmote(second, broadcast(FAR, "cheer"), "plaza", 10 + EMOTE_HOLD_MS, known);
  assert.deepEqual(later.map((h) => h.id), [FAR], "the one that ran out is gone");
});

test("a flood of emotes from unknown handles never holds more than the cap: the oldest go", () => {
  let held: ReturnType<typeof holdEmote> = NOTHING_HELD;
  for (let i = 0; i < 10_000; i += 1) held = holdEmote(held, broadcast(`p_${String(i).padStart(12, "0")}`), "plaza", 0, known);
  assert.equal(held.length, EMOTE_HOLD_MAX);
  assert.equal(held.at(-1)?.id, "p_000000009999", "the newest is kept");
  assert.ok(JSON.stringify(held).length < 4096);
});

test("when the room lists the sender in time, the held emote is released under the room's name for them", () => {
  const held = holdEmote(NOTHING_HELD, broadcast(NEW, "bow"), "plaza", 0, known);
  const waiting = releaseHeld(held, ROOM, ME, "plaza", 50);
  assert.deepEqual(waiting.seen, []);
  assert.equal(waiting.held, held, "still waiting, unchanged");
  const out = releaseHeld(held, WITH_NEW, ME, "plaza", EMOTE_HOLD_MS - 1);
  assert.deepEqual(out.seen, [{ playerId: NEW, slug: "bow", name: "Noor", self: false }]);
  assert.deepEqual(out.held, []);
});

test("a held emote whose sender never arrives is dropped when the hold runs out, and is not shown late", () => {
  const held = holdEmote(NOTHING_HELD, broadcast(NEW), "plaza", 0, known);
  const out = releaseHeld(held, WITH_NEW, ME, "plaza", EMOTE_HOLD_MS);
  assert.deepEqual(out, { seen: [], held: [] });
});

test("a held emote never crosses places: heard in one place, it is not shown in another", () => {
  const held = holdEmote(NOTHING_HELD, broadcast(NEW), "plaza", 0, known);
  const elsewhere = Object.freeze([member(ME, "Anonymous", "openpoker"), member(NEW, "Noor", "openpoker")]);
  assert.deepEqual(releaseHeld(held, elsewhere, ME, "openpoker", 10), { seen: [], held: [] });
  assert.deepEqual(releaseHeld(held, [...ROOM, member(NEW, "Noor", "openpoker")], ME, "plaza", 10).seen, [], "listed, but under another place");
  assert.deepEqual(releaseHeld(held, WITH_NEW, ME, null, 10), { seen: [], held: [] }, "in no room");
});

test("the store shows a newcomer's emote that arrived before the room named them, and announces it once", () => {
  const { store, said, online, clock } = setup();
  online();
  clock.now = 1000;
  store.receive(broadcast(NEW, "bow"), ROOM, ME, "plaza");
  assert.deepEqual(store.get().emoting, [], "nobody to draw it over yet");
  assert.deepEqual(said, []);
  clock.now = 1100; // the server's next tick
  store.setRoom(WITH_NEW, ME, "plaza");
  assert.deepEqual(store.get().emoting.map((e) => [e.playerId, e.emote, e.name, e.self, e.expiresAt]), [[NEW, "bow", "Noor", false, 1100 + EMOTE_SHOW_MS]]);
  assert.deepEqual(said, ["Noor bows"]);
  store.setRoom(WITH_NEW, ME, "plaza");
  assert.equal(store.get().emoting.length, 1);
  assert.deepEqual(said, ["Noor bows"], "released once");
});

test("in the store, a sender who never arrives is never shown, however late the room names them", () => {
  const { store, said, online, clock } = setup();
  online();
  store.receive(broadcast(NEW), ROOM, ME, "plaza");
  clock.now = EMOTE_HOLD_MS;
  store.setRoom(WITH_NEW, ME, "plaza");
  assert.deepEqual(store.get().emoting, []);
  assert.deepEqual(said, []);
});

test("in the store, leaving the place or losing the socket drops what was held", () => {
  const { store, said, online, clock } = setup();
  online();
  store.receive(broadcast(NEW), ROOM, ME, "plaza");
  store.leavePlace();
  clock.now = 10;
  store.setRoom(WITH_NEW, ME, "plaza");
  assert.deepEqual(store.get().emoting, [], "back in the same place within the hold: still gone");
  assert.deepEqual(said, []);
});

test("a held emote obeys the rules of one that arrived in order: one caption per player, announcements a second apart", () => {
  const { store, said, online, clock } = setup();
  online();
  store.receive(broadcast(MIRA, "wave"), ROOM, ME, "plaza");
  store.receive(broadcast(NEW, "wave"), ROOM, ME, "plaza");
  store.receive(broadcast(NEW, "cheer"), ROOM, ME, "plaza");
  clock.now = 100;
  store.setRoom(WITH_NEW, ME, "plaza");
  assert.deepEqual(store.get().emoting.map((e) => [e.playerId, e.emote]), [[MIRA, "wave"], [NEW, "cheer"]]);
  assert.deepEqual(said, ["Mira waves"], "inside the announcement gap the newcomer is drawn, not spoken");
});

test("a flood from unknown handles leaves the store's state untouched", () => {
  const { store, said, online } = setup();
  online();
  const before = store.get();
  for (let i = 0; i < 1000; i += 1) store.receive(broadcast(`p_${String(i).padStart(12, "0")}`), ROOM, ME, "plaza");
  assert.equal(store.get(), before);
  assert.deepEqual(said, []);
});

/* Source-level guards for the hook (it needs a browser WebSocket). */

test("usePresence feeds the emote store the way it feeds chat: frames, the sender, the room, and place changes", () => {
  const hook = source("./presence.ts");
  assert.match(hook, /if \(msg\.type === EMOTE_FRAME\) return emoteStore\.receive\(msg, room, selfHandle, placeRef\.current\);/);
  assert.match(hook, /emoteStore\.setSender\(send\);/);
  assert.equal(hook.match(/emoteStore\.setSender\(null\)/g)?.length, 2, "on close and on unmount, like chat");
  assert.match(hook, /emoteStore\.setRoom\(list, selfHandle, placeRef\.current\);/);
  assert.match(hook, /emoteStore\.leavePlace\(\);/);
  assert.doesNotMatch(source("./presenceEmote.ts"), /Date\.now\(|new Audio\(|AudioContext|localStorage/, "pure: the clock is passed in, nothing is stored or played");
});

test("the running store is wired to the page's announcer and the real clock", () => {
  const store = source("./presenceEmoteStore.ts");
  assert.match(store, /createEmoteStore\(model, \{ now: Date\.now, announce: announcer\.announce \}\)/);
  assert.match(store, /import \{ announcer \} from "\.\.\/world\/announce";/);
});
