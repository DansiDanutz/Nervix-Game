// Run from app/: node --test src/world/explorerFirstsWatch.test.ts
// Which store changes are an explorer's first: only a change the player made, never the state the
// page opened in (the first-frame rule), and a door only once the player is out exploring.
import test from "node:test";
import assert from "node:assert/strict";
import { doorFirst, mapFirst, newSelfEmote, postcardFirst, saidSomething, walkFirst, watchStore } from "./explorerFirstsWatch.ts";

const emote = (emoteId: string, self: boolean) => Object.freeze({ emote: emoteId, self });
const line = (key: string, self: boolean) => Object.freeze({ key, self });

test("the map is a first when it opens, not when it stays open or closes", () => {
  assert.equal(mapFirst(false, true), "map");
  assert.equal(mapFirst(true, true), null);
  assert.equal(mapFirst(true, false), null);
});

test("framing a photo is one first and keeping the postcard another", () => {
  assert.equal(postcardFirst("off", "framing"), "photo");
  assert.equal(postcardFirst("framing", "saving"), null);
  assert.equal(postcardFirst("saving", "saved"), "postcard");
  assert.equal(postcardFirst("saving", "failed"), null, "a postcard that failed was not kept");
  assert.equal(postcardFirst("saved", "off"), null);
  assert.equal(postcardFirst("failed", "framing"), null, "framing again after a failure is not a new first");
  assert.equal(postcardFirst("framing", "framing"), null);
});

test("a walk is a first when a tour starts, not as it goes on or ends", () => {
  const start = { tourId: "old-town", index: 0 };
  assert.equal(walkFirst(null, start), "walk");
  assert.equal(walkFirst(start, { tourId: "old-town", index: 1 }), null);
  assert.equal(walkFirst(start, null), null);
  assert.equal(walkFirst(null, null), null);
});

test("a door is a first when the player, out exploring, leaves the square for a building", () => {
  assert.equal(doorFirst("plaza", "house", true), "door");
  assert.equal(doorFirst("plaza", "venue", true), "door");
  assert.equal(doorFirst("plaza", "house", false), null, "a link that lands in a house on arrival is not a door walked through");
  assert.equal(doorFirst("house", "plaza", true), null);
  assert.equal(doorFirst("plaza", "plaza", true), null);
});

test("an emote is a first when the player's own appears, never someone else's", () => {
  const theirs = emote("wave", false);
  const mine = emote("cheer", true);
  assert.equal(newSelfEmote([], [theirs]), null);
  assert.equal(newSelfEmote([theirs], [theirs, mine]), "cheer");
  assert.equal(newSelfEmote([mine], [theirs, mine]), null, "the same emote still showing is not new");
  const again = emote("cheer", true);
  assert.equal(newSelfEmote([mine], [again]), "cheer", "a new press of the same emote is a new entry");
});

test("a chat line is a first when the player's own line appears", () => {
  const theirs = line("1", false);
  const mine = line("2", true);
  assert.equal(saidSomething([], [theirs]), null);
  assert.equal(saidSomething([theirs], [theirs, mine]), "chat");
  assert.equal(saidSomething([theirs, mine], [theirs, mine]), null);
  assert.equal(saidSomething([theirs, mine], [mine]), null, "a line scrolling away is not a new one");
});

/** A tiny store: what the real module stores share (get, subscribe, a change notifies). */
function fakeStore<T>(initial: T) {
  let value = initial;
  let listeners: ReadonlyArray<() => void> = [];
  return {
    get: () => value,
    subscribe: (l: () => void) => {
      listeners = [...listeners, l];
      return () => {
        listeners = listeners.filter((x) => x !== l);
      };
    },
    set: (next: T) => {
      value = next;
      listeners.forEach((l) => l());
    },
    listeners: () => listeners.length,
  };
}

test("watching a store records what each change reveals, and nothing for the state it started in", () => {
  const store = fakeStore(true); // already open when the watch begins: not the player's act
  const recorded: string[] = [];
  const stop = watchStore(store.get, store.subscribe, mapFirst, (id) => recorded.push(id));
  assert.deepEqual(recorded, []);
  store.set(false);
  store.set(true);
  store.set(true);
  assert.deepEqual(recorded, ["map"]);
  stop();
  assert.equal(store.listeners(), 0);
  store.set(false);
  store.set(true);
  assert.deepEqual(recorded, ["map"], "nothing after the watch stops");
});
