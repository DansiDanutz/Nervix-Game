// Run from app/: node --test src/net/presenceEmote.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as model from "../world/emotes.ts";
import { EMOTE_ANNOUNCE_GAP_MS, EMOTE_COOLDOWN_SLACK_MS, EMOTE_SHOW_MS } from "../world/emotes.ts";
import { createEmoteStore, emoteMessage, emoteSeenIn, shownNameIn } from "./presenceEmote.ts";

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
