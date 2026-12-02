// Run from app/: node --test src/world/emotes.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import {
  EMOTES, EMOTE_ANNOUNCE_GAP_MS, EMOTE_COOLDOWN_SLACK_MS, EMOTE_LIMIT, EMOTE_SHOW_MS,
  emoteAnnouncement, emoteBubbles, emoteByKey, emoteBySlug, emotingReducer, fullBucket, initialEmoteState, liveEmotes,
  nextEmoteExpiry, onePerPlayer, pressEmote, readyAt, seeEmote, takeToken, tokensAt, withShownAs,
  type ActiveEmote, type EmoteState,
} from "./emotes.ts";

/** server/src/presence.mjs EMOTE_SLUG: what the server broadcasts as sent; anything else becomes "wave". */
const SERVER_EMOTE_SLUG = /^[a-z][a-z0-9-]{0,19}$/;
/** server/src/presence-config.mjs DEFAULT_EMOTE_LIMIT. */
const SERVER_EMOTE_LIMIT = { burst: 3, perSecond: 1 };
const SECOND = 1000;

const seen = (playerId: string, slug: unknown, over: { name?: string; self?: boolean } = {}) =>
  ({ playerId, slug, name: over.name ?? playerId.toUpperCase(), self: over.self ?? false });

/* The closed list. */

test("there are exactly four emotes, on the keys 1 to 4, in that order", () => {
  assert.deepEqual(EMOTES.map((e) => [e.key, e.id]), [["1", "wave"], ["2", "bow"], ["3", "cheer"], ["4", "thanks"]]);
  assert.deepEqual(EMOTES.map((e) => e.label), ["Wave", "Bow", "Cheer", "Thank you"]);
  assert.deepEqual(EMOTES.map((e) => e.caption), ["waves", "bows", "cheers", "says thank you"]);
});

test("every emote id is a slug the server broadcasts unchanged", () => {
  for (const e of EMOTES) assert.match(e.id, SERVER_EMOTE_SLUG, e.id);
});

test("the list and its entries are frozen", () => {
  assert.ok(Object.isFrozen(EMOTES));
  for (const e of EMOTES) assert.ok(Object.isFrozen(e), e.id);
});

test("an emote is found by its key, and nothing else is a key", () => {
  assert.equal(emoteByKey("1")?.id, "wave");
  assert.equal(emoteByKey("4")?.id, "thanks");
  for (const key of ["0", "5", "!", "w", "", "11", " 1", 1, null, undefined]) assert.equal(emoteByKey(key), null, String(key));
});

test("an emote is found by its wire slug", () => {
  for (const e of EMOTES) assert.equal(emoteBySlug(e.id), e);
});

test("an unknown slug from the network is no emote at all: nothing the client does not own is ever shown", () => {
  // "dance" is a well-formed slug, so the server would broadcast it as sent.
  for (const slug of ["dance", "WAVE", "wave ", "<b>wave</b>", "toString", "constructor", "__proto__", "", 7, null, undefined, {}, ["wave"]]) {
    assert.equal(emoteBySlug(slug), null, String(slug));
  }
});

test("the announcement names who did what; the player's own is in the second person", () => {
  const [wave, bow, cheer, thanks] = EMOTES;
  assert.equal(emoteAnnouncement(wave, "Mira"), "Mira waves");
  assert.equal(emoteAnnouncement(bow, "Anonymous"), "Anonymous bows");
  assert.equal(emoteAnnouncement(cheer, "Guest"), "Guest cheers");
  assert.equal(emoteAnnouncement(thanks, "Mira"), "Mira says thank you");
  assert.deepEqual(EMOTES.map((e) => emoteAnnouncement(e, "Mira", true)), ["You wave", "You bow", "You cheer", "You say thank you"]);
});

test("a caption shows for about two and a half seconds", () => {
  assert.equal(EMOTE_SHOW_MS, 2500);
});

/* The local cooldown: a token bucket with the clock passed in. */

test("the local limit is the server's: a burst of three, then one a second", () => {
  assert.deepEqual(EMOTE_LIMIT, SERVER_EMOTE_LIMIT);
  assert.ok(Object.isFrozen(EMOTE_LIMIT));
});

test("a full bucket gives three at once and refuses the fourth, without ever changing the old bucket", () => {
  const start = fullBucket(0);
  assert.ok(Object.isFrozen(start));
  let bucket = start;
  for (let i = 0; i < 3; i += 1) {
    const taken = takeToken(bucket, 0);
    assert.equal(taken.ok, true, `take ${i + 1}`);
    assert.notEqual(taken.bucket, bucket);
    assert.ok(Object.isFrozen(taken.bucket));
    bucket = taken.bucket;
  }
  const fourth = takeToken(bucket, 0);
  assert.equal(fourth.ok, false);
  assert.equal(fourth.bucket, bucket, "a refused take costs nothing");
  assert.equal(start.tokens, 3, "the first bucket is untouched");
});

test("after the burst one more is ready a second later, plus the slack that covers network jitter", () => {
  let bucket = fullBucket(0);
  for (let i = 0; i < 3; i += 1) bucket = takeToken(bucket, 0).bucket;
  assert.equal(readyAt(bucket), SECOND + EMOTE_COOLDOWN_SLACK_MS);
  assert.equal(takeToken(bucket, SECOND).ok, false, "exactly a second later the server may still see it early");
  assert.equal(takeToken(bucket, SECOND + EMOTE_COOLDOWN_SLACK_MS - 1).ok, false);
  const next = takeToken(bucket, SECOND + EMOTE_COOLDOWN_SLACK_MS);
  assert.equal(next.ok, true);
  assert.equal(takeToken(next.bucket, SECOND + EMOTE_COOLDOWN_SLACK_MS).ok, false, "one a second, not a new burst");
});

test("the bucket never offers more than the server's own bucket would give", () => {
  // Presses every 400 ms for 20 s: whatever the local bucket allows, the server's (no slack) allows too.
  let local = fullBucket(0);
  let server = fullBucket(0);
  let sent = 0;
  for (let t = 0; t <= 20 * SECOND; t += 400) {
    const taken = takeToken(local, t);
    local = taken.bucket;
    if (!taken.ok) continue;
    sent += 1;
    const accepted = takeToken(server, t, SERVER_EMOTE_LIMIT, 0);
    assert.equal(accepted.ok, true, `the server accepts the press at ${t} ms`);
    server = accepted.bucket;
  }
  assert.ok(sent >= 3 + 15 && sent <= 3 + 20, `${sent} sent in 20 s`);
});

test("the bucket refills to the burst and no further, and waiting is free", () => {
  let bucket = fullBucket(0);
  for (let i = 0; i < 3; i += 1) bucket = takeToken(bucket, 0).bucket;
  assert.equal(tokensAt(bucket, 0), 0);
  assert.equal(tokensAt(bucket, 60 * SECOND), 3);
  assert.equal(readyAt(fullBucket(5)), 5, "a full bucket is ready at once");
  let later = bucket;
  for (let i = 0; i < 3; i += 1) {
    const taken = takeToken(later, 60 * SECOND);
    assert.equal(taken.ok, true);
    later = taken.bucket;
  }
  assert.equal(takeToken(later, 60 * SECOND).ok, false);
});

test("a clock that runs backwards never mints tokens", () => {
  const spent = takeToken(takeToken(takeToken(fullBucket(5000), 5000).bucket, 5000).bucket, 5000).bucket;
  assert.equal(tokensAt(spent, 0), 0);
  assert.equal(takeToken(spent, 0).ok, false);
});

/* Who is emoting now. */

test("an emote seen is kept for its lifetime, keyed by the player's handle", () => {
  const state = emotingReducer([], { type: "seen", ...seen("p1", "wave", { name: "Mira" }), now: 1000 });
  assert.deepEqual(state, [{ playerId: "p1", emote: "wave", name: "Mira", self: false, at: 1000, expiresAt: 1000 + EMOTE_SHOW_MS }]);
  assert.ok(Object.isFrozen(state));
  assert.ok(Object.isFrozen(state[0]));
});

test("a player's newer emote replaces their older one; other players keep theirs", () => {
  const first = emotingReducer([], { type: "seen", ...seen("p1", "wave"), now: 0 });
  const second = emotingReducer(first, { type: "seen", ...seen("p2", "bow"), now: 100 });
  const third = emotingReducer(second, { type: "seen", ...seen("p1", "cheer"), now: 200 });
  assert.deepEqual(third.map((e) => [e.playerId, e.emote, e.at]), [["p2", "bow", 100], ["p1", "cheer", 200]]);
  assert.equal(first.length, 1, "the old state is untouched");
  assert.equal(second.length, 2);
});

test("an unknown slug, or an emote with no sender, changes nothing", () => {
  const state = emotingReducer([], { type: "seen", ...seen("p1", "wave"), now: 0 });
  assert.equal(emotingReducer(state, { type: "seen", ...seen("p2", "dance"), now: 10 }), state);
  assert.equal(emotingReducer(state, { type: "seen", ...seen("", "wave"), now: 10 }), state);
  assert.equal(emotingReducer(state, { type: "seen", ...seen("p1", "moonwalk"), now: 10 }), state, "the known emote stays");
});

test("expiry drops what has run out and keeps the same state when nothing has", () => {
  const one = emotingReducer([], { type: "seen", ...seen("p1", "wave"), now: 0 });
  const two = emotingReducer(one, { type: "seen", ...seen("p2", "bow"), now: 1000 });
  assert.equal(emotingReducer(two, { type: "expire", now: EMOTE_SHOW_MS - 1 }), two);
  assert.deepEqual(emotingReducer(two, { type: "expire", now: EMOTE_SHOW_MS }).map((e) => e.playerId), ["p2"]);
  assert.deepEqual(emotingReducer(two, { type: "expire", now: 1000 + EMOTE_SHOW_MS }), []);
  assert.deepEqual(emotingReducer(two, { type: "clear" }), []);
  assert.equal(emotingReducer([], { type: "clear" }).length, 0);
});

test("liveEmotes and nextEmoteExpiry read the state at a time without changing it", () => {
  const one = emotingReducer([], { type: "seen", ...seen("p1", "wave"), now: 0 });
  const two = emotingReducer(one, { type: "seen", ...seen("p2", "bow"), now: 1000 });
  assert.deepEqual(liveEmotes(two, 2000).map((e) => e.playerId), ["p1", "p2"]);
  assert.deepEqual(liveEmotes(two, EMOTE_SHOW_MS).map((e) => e.playerId), ["p2"]);
  assert.deepEqual(liveEmotes(two, 9999), []);
  assert.equal(nextEmoteExpiry(two), EMOTE_SHOW_MS);
  assert.equal(nextEmoteExpiry([]), null);
  assert.equal(two.length, 2);
});

/* The whole client state: pressing, seeing, announcing. */

const inRoom = (now = 0, shownAs = "Mira"): EmoteState => withShownAs(initialEmoteState(now), shownAs);

test("nobody can see a player who is in no room, so a press sends nothing and costs nothing", () => {
  const state = initialEmoteState(0);
  assert.equal(state.shownAs, null);
  const step = pressEmote(state, "wave", 0);
  assert.deepEqual([step.send, step.refused], [null, "unseen"]);
  assert.equal(step.state, state);
});

test("a press in a room sends the slug and spends a token; the press itself shows nothing", () => {
  const state = inRoom();
  const step = pressEmote(state, "bow", 0);
  assert.deepEqual([step.send, step.refused], ["bow", null]);
  assert.equal(step.state.bucket.tokens, 2);
  assert.deepEqual(step.state.emoting, [], "the bubble waits for the server's own broadcast");
  assert.equal(state.bucket.tokens, 3, "the old state is untouched");
  assert.ok(Object.isFrozen(step.state));
});

test("five quick presses send three: the rest are refused locally, as the server would drop them", () => {
  let state = inRoom();
  const sent: (string | null)[] = [];
  for (let i = 0; i < 5; i += 1) {
    const step = pressEmote(state, "wave", i * 50);
    sent.push(step.send ?? step.refused);
    state = step.state;
  }
  assert.deepEqual(sent, ["wave", "wave", "wave", "cooldown", "cooldown"]);
});

test("the name others see is kept as given, and leaving every room clears who was emoting", () => {
  const named = withShownAs(initialEmoteState(0), "Anonymous");
  assert.equal(named.shownAs, "Anonymous");
  assert.equal(withShownAs(named, "Anonymous"), named, "no change, same state");
  const busy = seeEmote(named, seen("p1", "wave"), 0).state;
  assert.equal(busy.emoting.length, 1);
  const gone = withShownAs(busy, null);
  assert.equal(gone.shownAs, null);
  assert.deepEqual(gone.emoting, []);
  assert.equal(gone.bucket, busy.bucket, "the cooldown outlives a place change");
});

test("an emote seen is shown and announced once, by the name the room shows", () => {
  const step = seeEmote(inRoom(), seen("p1", "wave", { name: "Mira" }), 5000);
  assert.equal(step.announce, "Mira waves");
  assert.deepEqual(step.state.emoting.map((e) => [e.playerId, e.emote, e.name]), [["p1", "wave", "Mira"]]);
  assert.equal(step.state.announcedAt, 5000);
});

test("the player's own emote comes back from the server like anyone's, and is announced as theirs", () => {
  const step = seeEmote(inRoom(0, "Anonymous"), seen("me", "thanks", { name: "Anonymous", self: true }), 0);
  assert.equal(step.announce, "You say thank you");
  assert.deepEqual(step.state.emoting.map((e) => [e.self, e.name]), [[true, "Anonymous"]], "the bubble carries the name others see, never another");
});

test("an unknown slug is neither shown nor announced, and does not use up the announcement", () => {
  const state = inRoom();
  const step = seeEmote(state, seen("p1", "dance"), 0);
  assert.equal(step.announce, null);
  assert.equal(step.state, state);
  assert.equal(seeEmote(step.state, seen("p1", "wave"), 1).announce, "P1 waves");
});

test("a crowd cannot flood a screen reader: at most one emote announcement a second, the rest are dropped", () => {
  let state = inRoom();
  const spoken: string[] = [];
  for (let i = 0; i < 40; i += 1) {
    const step = seeEmote(state, seen(`p${i}`, "cheer"), i * 100); // 40 players in 4 s
    if (step.announce) spoken.push(step.announce);
    state = step.state;
  }
  assert.deepEqual(spoken, ["P0 cheers", "P10 cheers", "P20 cheers", "P30 cheers"]);
  assert.equal(EMOTE_ANNOUNCE_GAP_MS, SECOND);
  assert.equal(liveEmotes(state.emoting, 3900).length, 25, "every bubble is still drawn; only the speech is rate-limited");
});

/* One bubble per player: an emote and a chat line never overlap. */

const CHAT_MS = 6000;
const chatLine = (playerId: string, at: number, text = "hello") => ({ playerId, self: false, name: playerId.toUpperCase(), text, expiresAt: at + CHAT_MS });
const emoteAt = (playerId: string, at: number, emote: ActiveEmote["emote"] = "wave"): ActiveEmote =>
  emotingReducer([], { type: "seen", ...seen(playerId, emote), now: at })[0];

test("the newer replaces the older: an emote after a chat line covers the line while the emote lasts", () => {
  const chat = [chatLine("p1", 0)];
  const emotes = [emoteAt("p1", 1000)];
  const during = onePerPlayer(chat, emotes, CHAT_MS, 2000);
  assert.deepEqual(during.chat, []);
  assert.deepEqual(during.emotes.map((e) => e.playerId), ["p1"]);
  // The emote has run out and the line has not: the line is back for what is left of it.
  const after = onePerPlayer(chat, emotes, CHAT_MS, 1000 + EMOTE_SHOW_MS);
  assert.deepEqual(after.chat, chat);
  assert.deepEqual(after.emotes, []);
});

test("the newer replaces the older: a chat line after an emote ends the emote at once", () => {
  const split = onePerPlayer([chatLine("p1", 1500)], [emoteAt("p1", 1000)], CHAT_MS, 2000);
  assert.deepEqual(split.chat.map((c) => c.playerId), ["p1"]);
  assert.deepEqual(split.emotes, []);
});

test("a line and an emote at the same instant show the emote (it is the shorter of the two)", () => {
  const split = onePerPlayer([chatLine("p1", 1000)], [emoteAt("p1", 1000)], CHAT_MS, 1000);
  assert.deepEqual([split.chat.length, split.emotes.length], [0, 1]);
});

test("no player ever has two bubbles, and other players are left alone", () => {
  const chat = [chatLine("p1", 0), chatLine("p2", 0), chatLine("p3", 900)];
  const emotes = [emoteAt("p1", 500), emoteAt("p3", 500), emoteAt("p4", 500)];
  for (const now of [500, 1000, 2999, 3000, 5999]) {
    const split = onePerPlayer(chat, emotes, CHAT_MS, now);
    const ids = [...split.chat.map((c) => c.playerId), ...split.emotes.map((e) => e.playerId)];
    assert.equal(new Set(ids).size, ids.length, `one bubble each at ${now} ms`);
    assert.ok(ids.includes("p2"), "p2 only spoke");
  }
  const early = onePerPlayer(chat, emotes, CHAT_MS, 1000);
  assert.deepEqual(early.chat.map((c) => c.playerId), ["p2", "p3"]);
  assert.deepEqual(early.emotes.map((e) => e.playerId), ["p1", "p4"]);
  assert.ok(Object.isFrozen(early.chat) && Object.isFrozen(early.emotes));
});

test("an emote bubble is the caption under the name, tagged with its emote for the scene", () => {
  const bubbles = emoteBubbles([emoteAt("p1", 0, "thanks"), { ...emoteAt("me", 0, "bow"), self: true, name: "Anonymous" }]);
  assert.deepEqual(bubbles, [
    { playerId: "p1", self: false, name: "P1", text: "says thank you", emote: "thanks" },
    { playerId: "me", self: true, name: "Anonymous", text: "bows", emote: "bow" },
  ]);
  assert.ok(Object.isFrozen(bubbles) && Object.isFrozen(bubbles[0]));
});
