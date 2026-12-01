/**
 * District-scoped presence rooms. A room is one place inside one district (key
 * `${districtId}:${place}`): two districts that both have a `plaza` never see
 * each other. The district is named in `join` (presence name or canonical id),
 * defaults to the default district and is fixed for the socket; delta frames
 * carry the bare place, never the room key.
 */
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { fileURLToPath } from "node:url";

import { attachPresence } from "../src/presence.mjs";
import { createRegistry, loadRegistry } from "../../shared/contracts/districts/district-registry.mjs";
import { closeAll, join, next, open, send, settle, sync, withPresence as withPresenceOn } from "./helpers/presenceClient.mjs";

const SPEC_DIR = fileURLToPath(new URL("../../shared/contracts/districts/", import.meta.url));
const ANNEX_PATH = fileURLToPath(new URL("../../shared/contracts/districts/__fixtures__/test_annex.json", import.meta.url));
const TWO_DISTRICTS = loadRegistry(SPEC_DIR, undefined, [ANNEX_PATH]);
const CENTRAL = "central-plaza";
const ANNEX = "test-annex";

const withPresence = (options, fn) => withPresenceOn(attachPresence, { districts: TWO_DISTRICTS, ...options }, fn);
const parsed = (ws) => ws.frames.map((f) => JSON.parse(f));
const mentions = (ws, id) => ws.frames.some((f) => f.includes(id));

test("the registry fixture holds both districts", () => {
  assert.deepEqual(TWO_DISTRICTS.ids, ["nervix_city_district_01", "test_annex"]);
});

test("two districts with the same plaza never see each other's joins, moves, emotes or says", withPresence({}, async (url) => {
  const central = await open(url);
  const wc = await join(central, { district: CENTRAL });
  const annex = await open(url);
  const wa = await join(annex, { district: ANNEX });
  assert.equal(wa.place, "plaza");
  assert.deepEqual(wa.players.map((p) => p.id), [wa.id], "the annex plaza does not list the central player");
  send(annex, { type: "move", x: 3, z: 4, yaw: 0.5, seq: 1 });
  send(annex, { type: "emote", emote: "wave" });
  const echo = next(annex, "say");
  send(annex, { type: "say", text: "hello annex" });
  await echo;
  await settle();
  await sync(central);
  assert.equal(mentions(central, wa.id), false, "the central socket never hears of the annex player");
  assert.equal(mentions(annex, wc.id), false, "the annex socket never hears of the central player");
  closeAll(central, annex);
}));

test("a delta frame carries the bare place, never the room key or the district", withPresence({}, async (url) => {
  const watcher = await open(url);
  const ww = await join(watcher, { district: ANNEX });
  const delta = next(watcher, "delta", (m) => m.players.some((p) => p.id !== ww.id));
  const mover = await open(url);
  const wm = await join(mover, { district: ANNEX });
  const frame = await delta;
  assert.ok(frame.players.some((p) => p.id === wm.id));
  assert.equal(frame.place, "plaza");
  assert.ok(frame.players.every((p) => p.place === "plaza"));
  assert.equal(watcher.frames.some((f) => f.includes("test_annex") || f.includes("\"room\"")), false, "no room key is broadcast");
  closeAll(watcher, mover);
}));

test("a district named by its canonical id joins the same room as its presence name", withPresence({}, async (url) => {
  const byName = await open(url);
  const wn = await join(byName, { district: ANNEX });
  const byId = await open(url);
  const wi = await join(byId, { district: "test_annex" });
  assert.deepEqual(wi.players.map((p) => p.id).sort(), [wn.id, wi.id].sort());
  closeAll(byName, byId);
}));

test("an unknown or non-string district is refused and the socket may retry", withPresence({}, async (url) => {
  const ws = await open(url);
  for (const district of ["nowhere", "", 42, null, { id: CENTRAL }, "usr_openplayers"]) {
    const error = next(ws, "error");
    send(ws, { type: "join", district });
    assert.equal((await error).message, "unknown district", JSON.stringify(district));
  }
  const w = await join(ws, { district: ANNEX });
  assert.equal(w.place, "plaza");
  ws.close();
}));

test("an unknown place in a known district is still refused", withPresence({}, async (url) => {
  const ws = await open(url);
  const error = next(ws, "error");
  send(ws, { type: "join", district: ANNEX, place: "prop_nope" });
  assert.match((await error).message, /unknown place/);
  ws.close();
}));

test("a join without a district lands in the default district, with central-plaza players", withPresence({}, async (url) => {
  const named = await open(url);
  const wn = await join(named, { district: CENTRAL });
  const bare = await open(url);
  const wb = await join(bare);
  assert.equal(wb.place, "plaza");
  assert.equal(wb.district, CENTRAL);
  assert.deepEqual(wb.players.map((p) => p.id).sort(), [wn.id, wb.id].sort());
  closeAll(named, bare);
}));

test("the welcome names the joined district's presence name", withPresence({}, async (url) => {
  const ws = await open(url);
  const w = await join(ws, { district: "test_annex" });
  assert.equal(w.district, ANNEX);
  assert.deepEqual(Object.keys(w.players[0]).sort(), ["body", "id", "name", "place", "preset", "x", "yaw", "z"]);
  ws.close();
}));

test("capacity is counted per district room", withPresence({ roomCapacity: 1 }, async (url) => {
  const first = await open(url);
  await join(first, { district: CENTRAL });
  const other = await open(url);
  const wo = await join(other, { district: ANNEX });
  assert.equal(wo.place, "plaza", "the annex plaza has its own capacity");
  const third = await open(url);
  const full = next(third, "error");
  send(third, { type: "join", district: CENTRAL });
  assert.equal((await full).message, "room full");
  closeAll(first, other, third);
}));

test("a place change stays inside the joined district", withPresence({}, async (url) => {
  const centralSalon = await open(url);
  const wc = await join(centralSalon, { district: CENTRAL, place: "openpoker" });
  const annexSalon = await open(url);
  const ws = await join(annexSalon, { district: ANNEX, place: "openpoker" });
  const mover = await open(url);
  const wm = await join(mover, { district: ANNEX });
  const moved = next(mover, "players", (m) => m.place === "openpoker");
  send(mover, { type: "place", place: "openpoker" });
  const snapshot = await moved;
  assert.deepEqual(snapshot.players.map((p) => p.id).sort(), [ws.id, wm.id].sort());
  await settle();
  await sync(centralSalon);
  assert.equal(mentions(centralSalon, wm.id), false, "the central salon never sees the annex mover");
  assert.ok(parsed(annexSalon).some((f) => f.type === "delta" && f.place === "openpoker" && f.players.some((p) => p.id === wm.id)));
  assert.equal(mentions(mover, wc.id), false);
  closeAll(centralSalon, annexSalon, mover);
}));

for (const [how, leave] of [
  ["place null", (ws) => send(ws, { type: "place", place: null })],
  ["socket close", (ws) => ws.close()],
]) {
  test(`${how} in a non-default district reaches only that district's room`, withPresence({}, async (url) => {
    const central = await open(url);
    await join(central, { district: CENTRAL });
    const watcher = await open(url);
    await join(watcher, { district: ANNEX });
    const leaver = await open(url);
    const wl = await join(leaver, { district: ANNEX });
    const gone = next(watcher, "delta", (m) => m.left.includes(wl.id));
    leave(leaver);
    const frame = await gone;
    assert.equal(frame.place, "plaza");
    await settle();
    await sync(central);
    assert.equal(mentions(central, wl.id), false, "the central room never hears the annex leave");
    closeAll(central, watcher, leaver);
  }));
}

test("attachPresence fails fast when the registry lacks the default district", () => {
  const empty = createRegistry([]);
  assert.throws(() => attachPresence(http.createServer(), { onError: () => {}, districts: empty }), /default district/);
});
