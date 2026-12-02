// Run from app/: node --test src/world/tally.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import {
  EMPTY_TALLY, INITIAL_TALLY, MAX_STEP_M, TALLY_TITLES, createTallyStore, distanceLabel, earnedTitles, heardRole, mergeTallies, onlyWalkDiffers,
  readPlaque, savedPostcard, serialiseTally, stepMetres, tallyFrom, tallyKey, tallyLines, tallyNoticeText, tallyReducer, walked,
  type TallyRecord, type TallyState, type TallyWorld,
} from "./tally.ts";

const WORLD: TallyWorld = Object.freeze({
  plaques: Object.freeze([
    { id: "compass-rose", name: "The Compass Rose" }, { id: "fountain", name: "The Fountain" }, { id: "cafe", name: "The Café" },
  ]),
  roles: Object.freeze(["merchant", "traveller", "cafe_keeper", "artisan"] as const),
});
const NONE_FOUND = Object.freeze({ found: 0, total: 7 });
const ALL_FOUND = Object.freeze({ found: 7, total: 7 });
const record = (over: Partial<TallyRecord>): TallyRecord => Object.freeze({ ...EMPTY_TALLY, ...over });
const line = (r: TallyRecord, id: string, landmarks = NONE_FOUND) => tallyLines(r, WORLD, landmarks).find((l) => l.id === id)!;

// --- counting ---------------------------------------------------------------------------------------

test("a plaque is counted once, only when the town has it, and the record is never changed in place", () => {
  const one = readPlaque(EMPTY_TALLY, "fountain", WORLD);
  assert.deepEqual(one.plaques, ["fountain"]);
  assert.deepEqual(EMPTY_TALLY.plaques, []);
  assert.ok(Object.isFrozen(one) && Object.isFrozen(one.plaques));
  assert.equal(readPlaque(one, "fountain", WORLD), one, "a second reading changes nothing");
  assert.equal(readPlaque(one, "atlantis", WORLD), one);
  assert.equal(readPlaque(one, "__proto__", WORLD), one);
});

test("a role is counted once and only one of the four", () => {
  const one = heardRole(EMPTY_TALLY, "artisan", WORLD);
  assert.deepEqual(one.roles, ["artisan"]);
  assert.equal(heardRole(one, "artisan", WORLD), one);
  assert.equal(heardRole(one, "mayor", WORLD), one);
});

test("a step is the ground distance, and a jump (a teleport, a change of place) is no step at all", () => {
  assert.equal(stepMetres({ x: 0, z: 0 }, { x: 0.3, z: 0.4 }), 0.5);
  assert.equal(stepMetres(null, { x: 1, z: 1 }), 0, "the first pose has nothing to measure from");
  assert.equal(stepMetres({ x: 0, z: 0 }, { x: MAX_STEP_M + 0.01, z: 0 }), 0);
  assert.equal(stepMetres({ x: 0, z: 0 }, { x: Number.NaN, z: 0 }), 0);
  assert.equal(stepMetres({ x: 0, z: 0 }, { x: Number.POSITIVE_INFINITY, z: 0 }), 0);
});

test("walking adds up; a step that is not a positive, capped number of metres adds nothing", () => {
  const a = walked(walked(EMPTY_TALLY, 0.5), 1.25);
  assert.equal(a.walkedM, 1.75);
  for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, MAX_STEP_M + 1]) assert.equal(walked(a, bad), a, String(bad));
  assert.equal(a.plaques, EMPTY_TALLY.plaques, "the lists are the same lists, so a walk alone is told apart cheaply");
});

test("a saved postcard adds one", () => {
  assert.equal(savedPostcard(savedPostcard(EMPTY_TALLY)).postcards, 2);
  assert.equal(EMPTY_TALLY.postcards, 0);
});

test("only the distance differs between two records after a walk, and not after anything else", () => {
  const base = readPlaque(EMPTY_TALLY, "cafe", WORLD);
  assert.equal(onlyWalkDiffers(base, walked(base, 1)), true);
  assert.equal(onlyWalkDiffers(base, base), false, "nothing differs");
  assert.equal(onlyWalkDiffers(base, savedPostcard(walked(base, 1))), false);
  assert.equal(onlyWalkDiffers(base, heardRole(base, "artisan", WORLD)), false);
});

// --- the lines and their titles -------------------------------------------------------------------------

test("five lines in a fixed order, each with a label and a value", () => {
  const lines = tallyLines(EMPTY_TALLY, WORLD, NONE_FOUND);
  assert.deepEqual(lines.map((l) => l.id), ["landmarks", "plaques", "townsfolk", "distance", "postcards"]);
  assert.deepEqual(lines.map((l) => l.label), ["Landmarks visited", "Plaques read", "Townsfolk heard", "Distance walked", "Postcards saved"]);
  assert.deepEqual(lines.map((l) => l.value), ["0 of 7", "0 of 3", "0 of 4", "0 m", "0"]);
  assert.ok(lines.every((l) => l.title === null));
});

test("the landmarks line reads the journal's count and is never kept here", () => {
  assert.equal(line(EMPTY_TALLY, "landmarks", { found: 2, total: 7 }).value, "2 of 7");
  assert.equal(line(EMPTY_TALLY, "landmarks", ALL_FOUND).title, "Knows the square");
  assert.equal(line(EMPTY_TALLY, "landmarks", { found: 0, total: 0 }).title, null, "an empty list is not a finished one");
  assert.equal(Object.hasOwn(EMPTY_TALLY, "landmarks"), false);
});

test("the plaques line names the ones still to read, in the town's order", () => {
  const one = readPlaque(EMPTY_TALLY, "fountain", WORLD);
  assert.equal(line(one, "plaques").value, "1 of 3");
  assert.equal(line(one, "plaques").note, "Still to read: The Compass Rose, The Café");
  const all = WORLD.plaques.reduce((r, p) => readPlaque(r, p.id, WORLD), EMPTY_TALLY);
  assert.equal(line(all, "plaques").value, "3 of 3");
  assert.equal(line(all, "plaques").note, null);
  assert.equal(line(all, "plaques").title, "Well-read");
});

test("all four roles heard is a good listener", () => {
  const three = record({ roles: ["merchant", "traveller", "artisan"] });
  assert.equal(line(three, "townsfolk").value, "3 of 4");
  assert.equal(line(three, "townsfolk").title, null);
  assert.equal(line(heardRole(three, "cafe_keeper", WORLD), "townsfolk").title, "Good listener");
});

test("distance reads in metres, then in kilometres to one place, never rounded up", () => {
  assert.equal(distanceLabel(0), "0 m");
  assert.equal(distanceLabel(339.9), "339 m");
  assert.equal(distanceLabel(999.99), "999 m");
  assert.equal(distanceLabel(1000), "1.0 km");
  assert.equal(distanceLabel(1290), "1.2 km");
  assert.equal(distanceLabel(12_345), "12.3 km");
  assert.equal(distanceLabel(Number.NaN), "0 m");
});

test("the distance and postcard lines show the furthest title reached", () => {
  assert.equal(line(record({ walkedM: 499 }), "distance").title, null);
  assert.equal(line(record({ walkedM: 500 }), "distance").title, "Stretched your legs");
  assert.equal(line(record({ walkedM: 2000 }), "distance").title, "Seasoned walker");
  assert.equal(line(record({ walkedM: 5000 }), "distance").title, "Wayfarer");
  assert.equal(line(record({ postcards: 1 }), "postcards").title, "Keen eye");
  assert.equal(line(record({ postcards: 5 }), "postcards").title, "Album keeper");
  assert.deepEqual(earnedTitles(record({ walkedM: 2000, postcards: 1 }), WORLD, NONE_FOUND), ["walk-500", "walk-2000", "postcard-1"]);
});

test("six to eight titles, warm and plain: no rewards, money, gambling or names of anyone", () => {
  assert.ok(TALLY_TITLES.length >= 6 && TALLY_TITLES.length <= 8, String(TALLY_TITLES.length));
  assert.equal(new Set(TALLY_TITLES.map((t) => t.name)).size, TALLY_TITLES.length);
  const words = [...TALLY_TITLES.map((t) => t.name), ...TALLY_TITLES.map((t) => tallyNoticeText(t.id) ?? ""), ...tallyLines(EMPTY_TALLY, WORLD, NONE_FOUND).flatMap((l) => [l.label, l.note ?? ""])];
  for (const text of words) {
    assert.doesNotMatch(text, /reward|prize|win|won\b|earn|coin|credit|price|pay|jackpot|bet\b|gambl|casino|poker|luck|unlock|bonus|points?\b|\$|€|£/i, text);
    assert.doesNotMatch(text, /OpenPlayers|Test Builder/i, text);
    assert.doesNotMatch(text, /traveler|color\b|center/i, `British spelling: ${text}`);
  }
});

test("the notice names the title, and an unknown title has no notice", () => {
  assert.equal(tallyNoticeText("plaques"), "New in your tally: Well-read");
  assert.equal(tallyNoticeText(null), null);
  assert.equal(tallyNoticeText("mayor" as never), null);
});

// --- what the browser kept: untrusted ---------------------------------------------------------------------

test("the key is the user's own, and nobody has no key", () => {
  assert.equal(tallyKey("u_42"), "nervix.tally.v1:u_42");
  assert.equal(tallyKey(""), null);
  assert.equal(tallyKey(null), null);
  assert.equal(tallyKey("x".repeat(200)), null);
  assert.notEqual(tallyKey("a"), tallyKey("b"));
});

test("a record survives being written and read back", () => {
  const kept = savedPostcard(walked(heardRole(readPlaque(EMPTY_TALLY, "cafe", WORLD), "artisan", WORLD), 2.5));
  const withTitles = record({ ...kept, announced: ["postcard-1"] });
  assert.deepEqual(tallyFrom(serialiseTally(withTitles), WORLD), withTitles);
  assert.ok(Object.isFrozen(tallyFrom(serialiseTally(withTitles), WORLD)));
});

test("nothing kept, or something that is not a tally, reads as an empty one", () => {
  for (const raw of [null, "", "not json", "null", "[]", "7", '"x"', "{", "{}", "x".repeat(10_000)]) {
    assert.deepEqual(tallyFrom(raw, WORLD), EMPTY_TALLY, String(raw).slice(0, 20));
  }
});

test("what is read back is checked field by field", () => {
  const raw = JSON.stringify({
    plaques: ["cafe", "atlantis", "cafe", 7, null, "fountain", "__proto__"],
    roles: ["artisan", "mayor", "artisan", {}],
    walkedM: "12",
    postcards: 2.9,
    announced: ["plaques", "postcard-1", "postcard-1", "grand-prize"],
    admin: true,
  });
  const read = tallyFrom(raw, WORLD);
  assert.deepEqual(read.plaques, ["fountain", "cafe"], "known ones, once each, in the town's order");
  assert.deepEqual(read.roles, ["artisan"]);
  assert.equal(read.walkedM, 0, "a distance that is not a number is no distance");
  assert.equal(read.postcards, 2);
  assert.deepEqual(read.announced, ["plaques", "postcard-1"]);
  assert.deepEqual(Object.keys(read).sort(), ["announced", "plaques", "postcards", "roles", "walkedM"]);
});

test("numbers that make no sense are dropped, and huge ones are capped", () => {
  for (const bad of [-5, Number.NaN, null, "9", [], {}]) {
    const read = tallyFrom(JSON.stringify({ walkedM: bad, postcards: bad }), WORLD);
    assert.equal(read.walkedM, 0);
    assert.equal(read.postcards, 0);
  }
  const huge = tallyFrom('{"walkedM":1e308,"postcards":1e308}', WORLD);
  assert.ok(Number.isFinite(huge.walkedM) && huge.walkedM <= 1e7);
  assert.ok(Number.isSafeInteger(huge.postcards) && huge.postcards <= 1e6);
  assert.equal(tallyFrom(JSON.stringify({ plaques: Array.from({ length: 500 }, () => "cafe") }), WORLD).plaques.length, 1);
});

// --- the state ------------------------------------------------------------------------------------------

const step = (state: TallyState, ...events: Parameters<typeof tallyReducer>[1][]) => events.reduce((s, e) => tallyReducer(s, e, WORLD), state);
const OPEN = step(INITIAL_TALLY, { type: "open", userId: "u1", record: EMPTY_TALLY });

test("nothing is counted for nobody: before a tally is opened every event is dropped", () => {
  const events = [{ type: "plaque", id: "cafe" }, { type: "role", role: "artisan" }, { type: "walk", metres: 1 }, { type: "postcard" }, { type: "titles", earned: ["plaques"], quiet: false }] as const;
  for (const event of events) assert.equal(tallyReducer(INITIAL_TALLY, event, WORLD), INITIAL_TALLY, event.type);
});

test("events count into the open tally, and an event that changes nothing returns the same state", () => {
  const s = step(OPEN, { type: "plaque", id: "cafe" }, { type: "role", role: "artisan" }, { type: "walk", metres: 1.5 }, { type: "postcard" });
  assert.deepEqual(s.record, record({ plaques: ["cafe"], roles: ["artisan"], walkedM: 1.5, postcards: 1 }));
  assert.ok(Object.isFrozen(s));
  assert.equal(step(s, { type: "plaque", id: "cafe" }), s);
  assert.equal(step(s, { type: "walk", metres: 99 }), s);
  assert.deepEqual(OPEN.record, EMPTY_TALLY);
});

test("opening another user's tally forgets the last one, and closing forgets everything", () => {
  const mine = step(OPEN, { type: "postcard" }, { type: "titles", earned: ["postcard-1"], quiet: false });
  const theirs = step(mine, { type: "open", userId: "u2", record: EMPTY_TALLY });
  assert.deepEqual(theirs, { userId: "u2", record: EMPTY_TALLY, notices: [] });
  assert.deepEqual(step(mine, { type: "close" }), INITIAL_TALLY);
  assert.equal(step(INITIAL_TALLY, { type: "close" }), INITIAL_TALLY);
  assert.equal(step(OPEN, { type: "open", userId: "", record: EMPTY_TALLY }).userId, null, "nobody cannot open a tally");
});

test("a title is announced once: it joins the notices and is remembered with the record", () => {
  const s = step(OPEN, { type: "titles", earned: ["plaques", "postcard-1"], quiet: false });
  assert.deepEqual(s.notices, ["plaques", "postcard-1"]);
  assert.deepEqual(s.record.announced, ["plaques", "postcard-1"]);
  assert.equal(step(s, { type: "titles", earned: ["plaques", "postcard-1"], quiet: false }), s, "never twice");
  const next = step(s, { type: "notice-done" });
  assert.deepEqual(next.notices, ["postcard-1"]);
  assert.deepEqual(step(next, { type: "notice-done" }).notices, []);
  assert.equal(step(OPEN, { type: "notice-done" }), OPEN);
});

test("a title already held on arrival is remembered quietly, and one kept as announced is not announced again", () => {
  const quiet = step(OPEN, { type: "titles", earned: ["landmarks"], quiet: true });
  assert.deepEqual(quiet.notices, []);
  assert.deepEqual(quiet.record.announced, ["landmarks"]);
  assert.equal(step(quiet, { type: "titles", earned: ["landmarks"], quiet: false }), quiet);
  const back = step(INITIAL_TALLY, { type: "open", userId: "u1", record: record({ postcards: 1, announced: ["postcard-1"] }) });
  assert.equal(step(back, { type: "titles", earned: ["postcard-1"], quiet: false }), back, "a reload announces nothing again");
  assert.equal(step(OPEN, { type: "titles", earned: ["grand-prize" as never], quiet: false }), OPEN);
});

test("the store tells its listeners only when something changed", () => {
  const store = createTallyStore(WORLD);
  let calls = 0;
  const off = store.subscribe(() => { calls += 1; });
  store.dispatch({ type: "postcard" });
  assert.equal(calls, 0, "nobody's tally is open");
  store.dispatch({ type: "open", userId: "u1", record: EMPTY_TALLY });
  store.dispatch({ type: "postcard" });
  assert.equal(calls, 2);
  assert.equal(store.get().record.postcards, 1);
  off();
  store.dispatch({ type: "postcard" });
  assert.equal(calls, 2);
});

// --- two tabs, one account: merging ---------------------------------------------------------------------

const TAB_A = record({ plaques: ["fountain"], roles: ["artisan"], walkedM: 120.5, postcards: 0, announced: ["plaques"] });
const TAB_B = record({ plaques: ["cafe"], roles: ["merchant", "artisan"], walkedM: 40, postcards: 2, announced: ["postcard-1"] });
const SAMPLES: readonly TallyRecord[] = [EMPTY_TALLY, TAB_A, TAB_B, record({ walkedM: 9000, postcards: 7, announced: ["walk-500", "walk-2000", "walk-5000", "postcard-1", "postcard-5"] })];

test("merging keeps everything either side has: the lists are joined and each counter is the larger", () => {
  const merged = mergeTallies(TAB_A, TAB_B, WORLD);
  assert.deepEqual(merged, { plaques: ["fountain", "cafe"], roles: ["merchant", "artisan"], walkedM: 120.5, postcards: 2, announced: ["plaques", "postcard-1"] });
  assert.ok(Object.isFrozen(merged) && Object.isFrozen(merged.plaques) && Object.isFrozen(merged.announced));
  assert.deepEqual(TAB_A.plaques, ["fountain"], "neither side is changed in place");
});

test("merging is commutative and idempotent, and never loses progress", () => {
  for (const a of SAMPLES) {
    assert.equal(mergeTallies(a, a, WORLD), a, "merging a record with itself is that record");
    for (const b of SAMPLES) {
      const ab = mergeTallies(a, b, WORLD);
      assert.deepEqual(ab, mergeTallies(b, a, WORLD));
      assert.deepEqual(mergeTallies(ab, b, WORLD), ab, "merging the same snapshot again adds nothing");
      assert.equal(mergeTallies(ab, b, WORLD), ab, "and returns the same record, so nothing is written or announced for it");
      for (const side of [a, b]) {
        for (const id of side.plaques) assert.ok(ab.plaques.includes(id));
        for (const role of side.roles) assert.ok(ab.roles.includes(role));
        for (const id of side.announced) assert.ok(ab.announced.includes(id));
        assert.ok(ab.walkedM >= side.walkedM && ab.postcards >= side.postcards);
      }
      for (const c of SAMPLES) assert.deepEqual(mergeTallies(ab, c, WORLD), mergeTallies(a, mergeTallies(b, c, WORLD), WORLD), "the order tabs write in does not matter");
    }
  }
});

test("a merge with nothing new returns the first record itself", () => {
  assert.equal(mergeTallies(TAB_A, EMPTY_TALLY, WORLD), TAB_A);
  assert.equal(mergeTallies(TAB_A, record({ plaques: ["fountain"], walkedM: 3 }), WORLD), TAB_A);
});

test("what another tab left is untrusted too: a tampered record merges as nothing, and unknown items never get in", () => {
  for (const raw of ["not json", "[]", '{"plaques":["atlantis"],"roles":["mayor"],"walkedM":"far","postcards":-3,"announced":["grand-prize"]}']) {
    assert.equal(mergeTallies(TAB_A, tallyFrom(raw, WORLD), WORLD), TAB_A, raw);
  }
  // Even a record that skipped the reader cannot add what the town does not have, or a number that is not an amount.
  const forged = { plaques: ["atlantis", "cafe"], roles: ["mayor"], walkedM: Number.NaN, postcards: -1, announced: ["grand-prize"] } as unknown as TallyRecord;
  assert.deepEqual(mergeTallies(TAB_A, forged, WORLD), { ...TAB_A, plaques: ["fountain", "cafe"] });
  const huge = mergeTallies(TAB_A, { ...EMPTY_TALLY, walkedM: Number.POSITIVE_INFINITY, postcards: 1e308 }, WORLD);
  assert.equal(huge.walkedM, TAB_A.walkedM);
  assert.ok(Number.isSafeInteger(huge.postcards) && huge.postcards <= 1e6);
});

test("the open tally takes in what another tab wrote, without announcing a title that tab already announced", () => {
  const mine = step(OPEN, { type: "plaque", id: "fountain" });
  const theirs = record({ postcards: 1, announced: ["postcard-1"] });
  const merged = step(mine, { type: "merge", record: theirs });
  assert.deepEqual(merged.record, record({ plaques: ["fountain"], postcards: 1, announced: ["postcard-1"] }));
  assert.deepEqual(merged.notices, []);
  assert.equal(step(merged, { type: "titles", earned: earnedTitles(merged.record, WORLD, NONE_FOUND), quiet: false }), merged, "Keen eye was the other tab's to announce");
  assert.equal(step(merged, { type: "merge", record: theirs }), merged, "the same write again changes nothing");
  assert.equal(step(INITIAL_TALLY, { type: "merge", record: theirs }), INITIAL_TALLY, "nobody's tally takes nothing in");
});

test("titles are remembered in one fixed order, so two tabs write the same words for the same tally", () => {
  const s = step(OPEN, { type: "titles", earned: ["postcard-1"], quiet: false }, { type: "titles", earned: ["plaques", "postcard-1"], quiet: false });
  assert.deepEqual(s.record.announced, ["plaques", "postcard-1"]);
  assert.deepEqual(s.notices, ["postcard-1", "plaques"], "the notices keep the order they were reached in");
  assert.equal(serialiseTally(mergeTallies(TAB_A, TAB_B, WORLD)), serialiseTally(mergeTallies(TAB_B, TAB_A, WORLD)));
});
