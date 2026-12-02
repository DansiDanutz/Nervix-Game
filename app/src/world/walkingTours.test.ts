// Run from app/: node --test src/world/walkingTours.test.ts
// Walking tours of the square: three written leaflets, each a string of landmark stops.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { whereFrom, wind } from "./bearing.ts";
import { LANDMARKS, landmarkMarkers, type Footprint } from "./landmarks.ts";
import { distanceToMarker } from "../scene/marker.ts";
import { WALKING_TOURS } from "./walkingTourLeaflets.ts";
import {
  INITIAL_WALKS, TOUR_LEAVE_M, TOUR_REACH_M,
  createWalksStore, legOffset, mergeWalks, nearestFirstOrder, nextStopOf, serialiseWalks, spotsOf, stopDistance, tourAnnouncement, tourById,
  tourCardShown, tourCardView, tourLengthM, tourProblems, tourRows, walkOnLine, walksFrom, walksKey, walksLine, walksReducer,
  type TourWorld, type WalkingTour, type WalksEvent, type WalksState,
} from "./walkingTours.ts";

/** The layout and object boxes of the committed slice (app/public/slice), rounded: as landmarks.test.ts. */
const LAYOUT = { spawn: { x: 19, z: 0.6 }, fountain: { x: 0, z: 0, radius: 4.1 }, testBuilderDoor: { x: 15, z: 3.7 } };
const OBJECTS: Record<string, Footprint> = {
  cafe_terrace: { minX: -8, maxX: 2.8, minZ: 5.7, maxZ: 9.8 },
  casino_perron_W: { minX: -6.7, maxX: -1.4, minZ: -7.3, maxZ: -4.6 },
  arcade_arches: { minX: -41.5, maxX: -8.9, minZ: 8.1, maxZ: 8.9 },
  street_arch: { minX: -45, maxX: -43, minZ: -8.3, maxZ: 8.8 },
};
const MARKERS = landmarkMarkers(LAYOUT, OBJECTS);
const SPOTS = spotsOf(MARKERS);
const WORLD: TourWorld = { tours: WALKING_TOURS, landmarks: LANDMARKS, markers: MARKERS, tools: { distanceTo: distanceToMarker, whereFrom, wind } };
const UNMEASURED: TourWorld = { ...WORLD, markers: [] };
const IDS = LANDMARKS.map((l) => l.id);
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");


// ---------------------------------------------------------------------------------------------
// The tours and their order.
// ---------------------------------------------------------------------------------------------

test("there are three tours with unique ids and titles, each of four or five stops", () => {
  assert.equal(WALKING_TOURS.length, 3);
  assert.equal(new Set(WALKING_TOURS.map((t) => t.id)).size, 3);
  assert.equal(new Set(WALKING_TOURS.map((t) => t.title)).size, 3);
  for (const t of WALKING_TOURS) {
    assert.match(t.id, /^[a-z][a-z-]*$/);
    assert.ok(t.stops.length >= 4 && t.stops.length <= 5, `${t.id} has ${t.stops.length} stops`);
    assert.ok(Object.isFrozen(t) && Object.isFrozen(t.stops) && t.stops.every(Object.isFrozen), `${t.id} is immutable`);
    assert.equal(tourById(WALKING_TOURS, t.id), t);
  }
  assert.equal(tourById(WALKING_TOURS, "toString"), null);
  assert.equal(tourById(WALKING_TOURS, "nowhere"), null);
});

test("every stop is a landmark of the square, visited once, and the tours pass validation", () => {
  for (const t of WALKING_TOURS) {
    assert.deepEqual(tourProblems(t, IDS), [], t.id);
    for (const s of t.stops) assert.ok(IDS.includes(s.landmark), `${t.id}: ${s.landmark} is a landmark`);
  }
  const together = new Set(WALKING_TOURS.flatMap((t) => t.stops.map((s) => s.landmark)));
  assert.deepEqual([...together].sort(), [...IDS].sort(), "between them the tours visit all seven landmarks");
});

test("validation names what is wrong with a tour", () => {
  const [good] = WALKING_TOURS;
  const withStops = (stops: WalkingTour["stops"]): WalkingTour => ({ ...good, stops });
  assert.match(tourProblems(withStops(good.stops.slice(0, 3)), IDS).join(" "), /four or five stops/);
  assert.match(tourProblems(withStops([...good.stops.slice(0, 3), { ...good.stops[3], landmark: "the-moon" }]), IDS).join(" "), /the-moon is not a landmark/);
  assert.match(tourProblems(withStops([good.stops[0], good.stops[0], good.stops[2], good.stops[3]]), IDS).join(" "), /visited twice/);
  assert.match(tourProblems(withStops([{ ...good.stops[0], walkOn: "Walk west." }, ...good.stops.slice(1)]), IDS).join(" "), /\{wind\}/);
  assert.match(tourProblems(withStops([{ ...good.stops[0], walkOn: null }, ...good.stops.slice(1)]), IDS).join(" "), /walk-on/);
  assert.match(tourProblems(withStops([...good.stops.slice(0, 3), { ...good.stops[3], walkOn: "Walk {wind} to {next}." }]), IDS).join(" "), /last stop/);
});

test("each tour's order is the walkable one: from its first stop, always on to the nearest stop not yet seen", () => {
  for (const t of WALKING_TOURS) {
    const authored = t.stops.map((s) => s.landmark);
    assert.deepEqual(nearestFirstOrder(authored, SPOTS), authored, t.id);
    // The same answer however the stops are listed after the first.
    assert.deepEqual(nearestFirstOrder([authored[0], ...authored.slice(1).reverse()], SPOTS), authored, t.id);
  }
  assert.equal(nearestFirstOrder(["fountain", "cafe"], spotsOf(landmarkMarkers(LAYOUT, {}))), null, "a stop not measured yet gives no order");
  assert.deepEqual(nearestFirstOrder([], SPOTS), []);
});

test("every stop can be reached: a point of open paving lies within the landmark's reach", () => {
  // Where a player can stand beside each landmark in the committed slice (walked in e2e/walking-tours.spec.ts and the plaque specs).
  const STAND: Record<string, { x: number; z: number }> = {
    "compass-rose": { x: 18, z: 0.6 }, fountain: { x: 6, z: 0.5 }, cafe: { x: 3.6, z: 4.9 }, casino: { x: -4, z: -3.9 },
    arcade: { x: -15, z: 6.2 }, "merchant-house": { x: 15, z: 2.4 }, "street-arch": { x: -41, z: 0 },
  };
  for (const id of IDS) {
    const marker = MARKERS.find((m) => m.id === id)!;
    assert.ok(distanceToMarker(marker, STAND[id].x, STAND[id].z) < TOUR_REACH_M, `${id} is in reach from the paving`);
  }
  assert.ok(TOUR_LEAVE_M > TOUR_REACH_M, "walking on needs a real step away, so the card does not flicker at the edge");
});

test("the reach is the landmark prompt's own", () => {
  const controller = read("../player/PlayerController.tsx");
  assert.match(controller, new RegExp(`const INTERACT_DISTANCE = ${TOUR_REACH_M};`));
});

test("a tour's length is the walk between its stops, and the shortest tour is short enough to finish", () => {
  for (const t of WALKING_TOURS) {
    const metres = tourLengthM(t, SPOTS)!;
    assert.ok(metres > 20 && metres < 90, `${t.id} is ${metres} m`);
  }
  assert.equal(tourLengthM(WALKING_TOURS[0], {}), null);
});

// ---------------------------------------------------------------------------------------------
// Directions: compass words come from the positions, never from the writer.
// ---------------------------------------------------------------------------------------------

const WIND_WORDS = /\b(north|south|east|west)(-?(north|south|east|west))?(ern|wards?|erly)?\b/i;

test("no walk-on line carries a hand-written compass word: the wind is filled in", () => {
  for (const t of WALKING_TOURS) {
    for (const [i, s] of t.stops.entries()) {
      if (i === t.stops.length - 1) {
        assert.equal(s.walkOn, null, `${t.id}: the last stop walks on nowhere`);
        continue;
      }
      assert.equal(s.walkOn!.split("{wind}").length, 2, `${t.id} stop ${i}: one {wind}`);
      assert.equal(s.walkOn!.split("{next}").length, 2, `${t.id} stop ${i}: one {next}`);
      assert.doesNotMatch(s.walkOn!.replace("{wind}", ""), WIND_WORDS, `${t.id} stop ${i}`);
      assert.doesNotMatch(s.walkOn!, /\b(left|right)\b/i, `${t.id} stop ${i}: no turn that depends on the way the player faces`);
    }
  }
});

test("the walk-on line names the next stop and the wind from this stop to it", () => {
  for (const t of WALKING_TOURS) {
    for (const [i, s] of t.stops.slice(0, -1).entries()) {
      const [from, to] = [SPOTS[s.landmark], SPOTS[t.stops[i + 1].landmark]];
      const line = walkOnLine(t, i, LANDMARKS, SPOTS, wind)!;
      const next = LANDMARKS.find((l) => l.id === t.stops[i + 1].landmark)!.name.replace(/^The /, "the ");
      const leg = legOffset(from, to);
      assert.ok(line.includes(` ${wind(leg.dx, leg.dz)} `), `${t.id} stop ${i}: "${line}"`);
      assert.ok(line.includes(next), `${t.id} stop ${i} names ${next}: "${line}"`);
      assert.doesNotMatch(line, /[{}]/);
      assert.match(line, /^[A-Z].*\.$/);
    }
    assert.equal(walkOnLine(t, t.stops.length - 1, LANDMARKS, SPOTS, wind), null);
    assert.equal(walkOnLine(t, 0, LANDMARKS, {}, wind), null, "no positions, no direction");
  }
});

test("a leg is measured from the middle of one stop to the nearest ground of the next", () => {
  // The arch spans the street's whole width; from the arcade's side of it the way is due west.
  assert.deepEqual(legOffset(SPOTS.arcade, SPOTS["street-arch"]), { dx: -43 - SPOTS.arcade.x, dz: 0 });
  assert.deepEqual(legOffset(SPOTS.fountain, SPOTS.cafe), { dx: 0, dz: 5.7 });
  assert.deepEqual(legOffset(SPOTS["compass-rose"], SPOTS["merchant-house"]), { dx: -4, dz: 3.1 }, "a point has no ground but itself");
});

test("the directions hold in the committed square and move with it", () => {
  const water = tourById(WALKING_TOURS, "waters-way")!;
  assert.deepEqual(water.stops.map((s) => s.landmark), ["fountain", "cafe", "arcade", "street-arch"]);
  assert.match(walkOnLine(water, 0, LANDMARKS, SPOTS, wind)!, / south /, "the café keeps the south side");
  assert.match(walkOnLine(water, 1, LANDMARKS, SPOTS, wind)!, / west /, "the arcade runs west of the café");
  assert.match(walkOnLine(water, 2, LANDMARKS, SPOTS, wind)!, / west /, "the arch closes the west end: the way there is along the street, not across it");
  // Move the café north of the fountain: the same sentence now says north.
  const moved = { ...SPOTS, cafe: { x: 0, z: -9, minX: -1, maxX: 1, minZ: -10, maxZ: -8 } };
  assert.match(walkOnLine(water, 0, LANDMARKS, moved, wind)!, / north /);
});

// ---------------------------------------------------------------------------------------------
// The state machine: start, arrive, next, finish, abandon.
// ---------------------------------------------------------------------------------------------

const run = (events: readonly WalksEvent[], from: WalksState = INITIAL_WALKS) => events.reduce((s, e) => walksReducer(s, e, WALKING_TOURS), from);
const ALLOWED = run([{ type: "allow", allowed: true }]);
const FAR = TOUR_LEAVE_M + 5;
const HERE = TOUR_REACH_M - 0.1;
const SHORT = "waters-way";

test("nothing is under way at first, and no tour starts before the player has moved", () => {
  assert.equal(INITIAL_WALKS.active, null);
  assert.equal(INITIAL_WALKS.allowed, false);
  assert.deepEqual(INITIAL_WALKS.walked, []);
  assert.equal(run([{ type: "start", tourId: SHORT }]), INITIAL_WALKS, "refused: the same state");
  assert.equal(walksReducer(ALLOWED, { type: "start", tourId: "nowhere" }, WALKING_TOURS), ALLOWED);
  assert.equal(walksReducer(ALLOWED, { type: "start", tourId: "constructor" }, WALKING_TOURS), ALLOWED);
});

test("starting sets out for the first stop; arriving within reach opens its passage", () => {
  const started = run([{ type: "start", tourId: SHORT }], ALLOWED);
  assert.deepEqual(started.active, { tourId: SHORT, index: 0, phase: "walking" });
  assert.ok(Object.isFrozen(started) && Object.isFrozen(started.active));
  assert.equal(walksReducer(started, { type: "near", distance: TOUR_REACH_M }, WALKING_TOURS), started, "at the edge of reach is not yet there");
  assert.equal(walksReducer(started, { type: "near", distance: Number.NaN }, WALKING_TOURS), started);
  const arrived = walksReducer(started, { type: "near", distance: HERE }, WALKING_TOURS);
  assert.deepEqual(arrived.active, { tourId: SHORT, index: 0, phase: "reading" });
  assert.equal(walksReducer(arrived, { type: "near", distance: HERE }, WALKING_TOURS), arrived, "standing there changes nothing: it is announced once");
  assert.equal(walksReducer(arrived, { type: "near", distance: TOUR_LEAVE_M - 0.1 }, WALKING_TOURS), arrived, "a step back keeps the passage");
});

test("Next stop, or walking on, sets out for the following stop", () => {
  const reading = run([{ type: "start", tourId: SHORT }, { type: "near", distance: HERE }], ALLOWED);
  const byButton = walksReducer(reading, { type: "next" }, WALKING_TOURS);
  assert.deepEqual(byButton.active, { tourId: SHORT, index: 1, phase: "walking" });
  const byWalking = walksReducer(reading, { type: "near", distance: FAR }, WALKING_TOURS);
  assert.deepEqual(byWalking.active, { tourId: SHORT, index: 1, phase: "walking" });
  assert.equal(walksReducer(byButton, { type: "next" }, WALKING_TOURS), byButton, "Next does nothing between stops: a stop is not skipped");
});

test("the last stop finishes the tour and records it once; leaving or closing puts the card away", () => {
  const tour = tourById(WALKING_TOURS, SHORT)!;
  const steps: WalksEvent[] = [{ type: "start", tourId: SHORT }, ...tour.stops.slice(0, -1).flatMap((): WalksEvent[] => [{ type: "near", distance: HERE }, { type: "next" }])];
  const atLast = run(steps, ALLOWED);
  assert.deepEqual(atLast.active, { tourId: SHORT, index: tour.stops.length - 1, phase: "walking" });
  assert.deepEqual(atLast.walked, [], "not recorded until the last stop is reached");
  const finished = walksReducer(atLast, { type: "near", distance: HERE }, WALKING_TOURS);
  assert.deepEqual(finished.active, { tourId: SHORT, index: tour.stops.length - 1, phase: "finished" });
  assert.deepEqual(finished.walked, [SHORT]);
  assert.equal(walksReducer(finished, { type: "next" }, WALKING_TOURS).active, null);
  assert.equal(walksReducer(finished, { type: "near", distance: FAR }, WALKING_TOURS).active, null);
  assert.deepEqual(walksReducer(finished, { type: "end" }, WALKING_TOURS).walked, [SHORT], "the record stays");
  // Walked again: still once, and the list keeps its identity.
  const again = run([...steps, { type: "near", distance: HERE }], walksReducer(finished, { type: "end" }, WALKING_TOURS));
  assert.equal(again.walked, finished.walked);
});

test("a tour can be ended at any time and is not recorded; leaving the square ends it too", () => {
  const walking = run([{ type: "start", tourId: SHORT }], ALLOWED);
  const reading = walksReducer(walking, { type: "near", distance: HERE }, WALKING_TOURS);
  for (const state of [walking, reading]) {
    const ended = walksReducer(state, { type: "end" }, WALKING_TOURS);
    assert.equal(ended.active, null);
    assert.deepEqual(ended.walked, []);
    assert.equal(ended.allowed, true, "another can be started");
    const left = walksReducer(state, { type: "allow", allowed: false }, WALKING_TOURS);
    assert.equal(left.active, null);
    assert.equal(left.allowed, false);
  }
  assert.equal(walksReducer(ALLOWED, { type: "end" }, WALKING_TOURS), ALLOWED);
  assert.equal(walksReducer(ALLOWED, { type: "allow", allowed: true }, WALKING_TOURS), ALLOWED);
});

test("starting another tour replaces the one under way", () => {
  const state = run([{ type: "start", tourId: SHORT }, { type: "near", distance: HERE }, { type: "start", tourId: "traders-round" }], ALLOWED);
  assert.deepEqual(state.active, { tourId: "traders-round", index: 0, phase: "walking" });
});

test("the next stop to mark: the one being walked to, then the one the passage sends you on to", () => {
  assert.equal(nextStopOf(null, WALKING_TOURS), null);
  assert.equal(nextStopOf({ tourId: SHORT, index: 0, phase: "walking" }, WALKING_TOURS), "fountain");
  assert.equal(nextStopOf({ tourId: SHORT, index: 0, phase: "reading" }, WALKING_TOURS), "cafe");
  assert.equal(nextStopOf({ tourId: SHORT, index: 3, phase: "finished" }, WALKING_TOURS), null);
  assert.equal(nextStopOf({ tourId: "gone", index: 0, phase: "walking" }, WALKING_TOURS), null);
});

test("the distance to the stop under way is measured to the landmark's ground, as its prompt measures it", () => {
  const walking = { tourId: SHORT, index: 1, phase: "walking" } as const;
  assert.equal(stopDistance(walking, WORLD, { x: 0, z: 7 }), 0, "on the terrace");
  assert.ok(Math.abs(stopDistance(walking, WORLD, { x: 0, z: 3.7 })! - 2) < 1e-9);
  assert.equal(stopDistance(walking, UNMEASURED, { x: 0, z: 0 }), null, "not measured yet");
  assert.equal(stopDistance(null, WORLD, { x: 0, z: 0 }), null);
});

// ---------------------------------------------------------------------------------------------
// What the card and the map's list show.
// ---------------------------------------------------------------------------------------------

test("the card: stop n of N, the tour's name, and where to walk", () => {
  const setOut = tourCardView({ tourId: SHORT, index: 0, phase: "walking" }, WORLD, { x: 17.5, z: 0.6 })!;
  assert.equal(setOut.title, "The Water's Way");
  assert.equal(setOut.count, "Stop 1 of 4");
  assert.equal(setOut.stopName, "The Fountain");
  assert.equal(setOut.passage, null);
  assert.equal(setOut.direction, "Make your way to the Fountain.", "nothing walked on from yet");
  assert.equal(setOut.where, "15 m west", "live, as the guide rounds it");
  assert.equal(setOut.action, null);

  const reading = tourCardView({ tourId: SHORT, index: 0, phase: "reading" }, WORLD, { x: 6, z: 0.5 })!;
  assert.equal(reading.passage, tourById(WALKING_TOURS, SHORT)!.stops[0].passage);
  assert.equal(reading.direction, walkOnLine(tourById(WALKING_TOURS, SHORT)!, 0, LANDMARKS, SPOTS, wind));
  assert.match(reading.where!, /^\d+ m south/, "to the next stop, the café");
  assert.equal(reading.action, "Next stop");
  assert.equal(reading.closing, null);

  const walkingOn = tourCardView({ tourId: SHORT, index: 1, phase: "walking" }, WORLD, { x: 6, z: 0.5 })!;
  assert.equal(walkingOn.count, "Stop 2 of 4");
  assert.equal(walkingOn.direction, reading.direction, "the walk-on line stays while it is walked");
  assert.equal(walkingOn.passage, null);

  const done = tourCardView({ tourId: SHORT, index: 3, phase: "finished" }, WORLD, { x: -41, z: 0 })!;
  assert.equal(done.count, "Stop 4 of 4");
  assert.equal(done.closing, tourById(WALKING_TOURS, SHORT)!.closing);
  assert.equal(done.direction, null);
  assert.equal(done.where, null);
  assert.equal(done.action, "Close");

  assert.equal(tourCardView(null, WORLD, null), null);
  assert.equal(tourCardView({ tourId: "gone", index: 0, phase: "walking" }, WORLD, null), null);
  const blind = tourCardView({ tourId: SHORT, index: 0, phase: "walking" }, UNMEASURED, null)!;
  assert.equal(blind.where, null, "no pose or no marker: no distance, and nothing invented");
});

test("the card is not drawn in photo mode, and the walk carries on behind it", () => {
  const walking = { tourId: SHORT, index: 0, phase: "walking" } as const;
  assert.equal(tourCardShown(walking, false), true);
  assert.equal(tourCardShown(walking, true), false);
  assert.equal(tourCardShown(null, false), false);
});

test("a stop is announced in words: where on the tour, the landmark, the passage and the way on", () => {
  const tour = tourById(WALKING_TOURS, SHORT)!;
  assert.equal(tourAnnouncement({ tourId: SHORT, index: 0, phase: "walking" }, WORLD), null, "walking is not announced");
  const first = tourAnnouncement({ tourId: SHORT, index: 0, phase: "reading" }, WORLD)!;
  assert.ok(first.startsWith("The Water's Way, stop 1 of 4: The Fountain. "));
  assert.ok(first.includes(tour.stops[0].passage));
  assert.ok(first.endsWith(walkOnLine(tour, 0, LANDMARKS, SPOTS, wind)!));
  const last = tourAnnouncement({ tourId: SHORT, index: 3, phase: "finished" }, WORLD)!;
  assert.ok(last.includes(tour.stops[3].passage) && last.endsWith(tour.closing));
});

test("the map's Walks list: title, number of stops, one-line blurb, whether walked and whether it can be started", () => {
  const rows = tourRows(run([{ type: "merge", walked: ["traders-round"] }], ALLOWED), WALKING_TOURS, MARKERS);
  assert.deepEqual(rows.map((r) => [r.id, r.stops, r.walked, r.canStart, r.active]), [
    ["waters-way", "4 stops", false, true, false],
    ["traders-round", "5 stops", true, true, false],
    ["stonecutters-eye", "4 stops", false, true, false],
  ]);
  assert.equal(rows[0].title, "The Water's Way");
  assert.equal(rows[0].blurb, WALKING_TOURS[0].blurb);
  assert.ok(tourRows(INITIAL_WALKS, WALKING_TOURS, MARKERS).every((r) => !r.canStart), "not before the player has moved");
  const partial = tourRows(ALLOWED, WALKING_TOURS, landmarkMarkers(LAYOUT, {}));
  assert.ok(partial.every((r) => !r.canStart), "not while a stop has not been measured");
  const under = tourRows(run([{ type: "start", tourId: SHORT }], ALLOWED), WALKING_TOURS, MARKERS);
  assert.deepEqual(under.map((r) => r.active), [true, false, false]);
});

// ---------------------------------------------------------------------------------------------
// The record: kept in the browser, per user, and never trusted as typed.
// ---------------------------------------------------------------------------------------------

test("the record is kept under a namespaced key per signed-in user, and nobody shares one", () => {
  assert.equal(walksKey("u-1"), "nervix.walks.v1:u-1");
  assert.notEqual(walksKey("u-1"), walksKey("u-2"));
  assert.equal(walksKey(null), null);
  assert.equal(walksKey(""), null);
  assert.equal(walksKey("x".repeat(129)), null);
  assert.equal(walksKey(42 as unknown as string), null);
});

test("what the browser hands back is read as untrusted: only known tours, once each, in the tours' order", () => {
  assert.deepEqual(walksFrom(serialiseWalks(["stonecutters-eye", "waters-way"]), WALKING_TOURS), ["waters-way", "stonecutters-eye"]);
  assert.deepEqual(walksFrom('{"walked":["waters-way","waters-way","the-moon",7,null,{"id":"traders-round"},"__proto__"]}', WALKING_TOURS), ["waters-way"]);
  for (const junk of [null, "", "not json", "[]", '"waters-way"', "42", "null", '{"walked":"waters-way"}', '{"walked":{"0":"waters-way"}}', '{"__proto__":{"walked":["waters-way"]}}']) {
    assert.deepEqual(walksFrom(junk, WALKING_TOURS), [], String(junk));
  }
  assert.deepEqual(walksFrom(`{"walked":["waters-way"],"pad":"${"x".repeat(5000)}"}`, WALKING_TOURS), [], "far too long to be a record: not parsed");
  assert.ok(Object.isFrozen(walksFrom(serialiseWalks(["waters-way"]), WALKING_TOURS)));
  assert.equal(serialiseWalks(["waters-way"]), '{"walked":["waters-way"]}');
});

test("two tabs of one account: the union, the same either way round, safe to repeat, and never less", () => {
  const a = ["waters-way"] as const;
  const b = ["stonecutters-eye"] as const;
  const ab = mergeWalks(a, b, WALKING_TOURS);
  assert.deepEqual(ab, ["waters-way", "stonecutters-eye"]);
  assert.deepEqual(mergeWalks(b, a, WALKING_TOURS), ab);
  assert.equal(mergeWalks(ab, a, WALKING_TOURS), ab, "nothing new: the same list");
  assert.equal(mergeWalks(ab, ab, WALKING_TOURS), ab);
  assert.equal(mergeWalks(a, ["the-moon"], WALKING_TOURS), a, "an unknown tour adds nothing");
  assert.equal(mergeWalks(a, [], WALKING_TOURS), a);
});

test("opening a user's record replaces the last user's; a merge only adds; a walk under way is kept", () => {
  const mine = run([{ type: "open", userId: "u-1", walked: ["waters-way"] }, { type: "start", tourId: "traders-round" }], ALLOWED);
  assert.equal(mine.userId, "u-1");
  assert.deepEqual(mine.walked, ["waters-way"]);
  const merged = walksReducer(mine, { type: "merge", walked: ["stonecutters-eye"] }, WALKING_TOURS);
  assert.deepEqual(merged.walked, ["waters-way", "stonecutters-eye"]);
  assert.deepEqual(merged.active, mine.active);
  assert.equal(walksReducer(merged, { type: "merge", walked: ["waters-way"] }, WALKING_TOURS), merged);
  const other = walksReducer(merged, { type: "open", userId: "u-2", walked: [] }, WALKING_TOURS);
  assert.deepEqual(other.walked, [], "nothing of the last account's record is shown to the next");
  assert.equal(other.userId, "u-2");
  const signedOut = walksReducer(merged, { type: "open", userId: null, walked: ["waters-way"] }, WALKING_TOURS);
  assert.deepEqual(signedOut.walked, [], "nobody signed in: nothing is read from anywhere");
  assert.equal(walksReducer(other, { type: "open", userId: "u-2", walked: [] }, WALKING_TOURS), other);
});

test("the Tally's line counts the walks taken out of the walks there are", () => {
  assert.deepEqual(walksLine([], WALKING_TOURS), { label: "Walks taken", value: "0 of 3", complete: false });
  assert.deepEqual(walksLine(["waters-way"], WALKING_TOURS), { label: "Walks taken", value: "1 of 3", complete: false });
  assert.deepEqual(walksLine(WALKING_TOURS.map((t) => t.id), WALKING_TOURS), { label: "Walks taken", value: "3 of 3", complete: true });
});

test("the store tells its listeners of a change and of nothing else", () => {
  const store = createWalksStore(WALKING_TOURS);
  let calls = 0;
  const off = store.subscribe(() => { calls += 1; });
  store.dispatch({ type: "start", tourId: SHORT });
  assert.equal(calls, 0, "refused before the player has moved");
  store.dispatch({ type: "allow", allowed: true });
  store.dispatch({ type: "start", tourId: SHORT });
  assert.equal(calls, 2);
  assert.equal(store.get().active?.tourId, SHORT);
  off();
  store.dispatch({ type: "end" });
  assert.equal(calls, 2);
  assert.equal(store.get().active, null);
});
