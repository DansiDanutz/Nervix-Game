// Run from app/: node --test src/world/compass.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import {
  CARDINALS, COMPACT_CAPTION_MAX_PX, DEFAULT_CHAR_DEG, GUIDE_PIP, SPOKEN_INTERVAL_MS, STRIP_FOV_DEG, TICK_STEP_DEG,
  angleDelta, arrowSide, bearingTo, compassCaption, compassView, headingFromYaw, labelCharDeg, shortName, spokenWaitMs, stripX,
  type CompassTools,
} from "./compass.ts";
import { LANDMARKS, landmarkMarkers } from "./landmarks.ts";
import { HERE_M, whereFrom, wind } from "./bearing.ts";
import { distanceToMarker } from "../scene/marker.ts";

const tools: CompassTools = { distanceTo: distanceToMarker, whereFrom, wind, hereM: HERE_M };
const LAYOUT = { spawn: { x: 19, z: 0.6 }, fountain: { x: 0, z: 0, radius: 4.1 }, testBuilderDoor: { x: 15, z: 3.7 } };
const OBJECTS = {
  cafe_terrace: { minX: -8, maxX: 2.8, minZ: 5.7, maxZ: 9.8 },
  casino_perron_W: { minX: -6.7, maxX: -1.4, minZ: -7.3, maxZ: -4.6 },
  arcade_arches: { minX: -41.5, maxX: -8.9, minZ: 8.1, maxZ: 8.9 },
  street_arch: { minX: -45, maxX: -43, minZ: -8.3, maxZ: 8.8 },
};
const markers = landmarkMarkers(LAYOUT, OBJECTS);
/** The look yaw that faces a compass heading: yaw 0 faces -z (north) and grows turning left. */
const yawFacing = (headingDeg: number) => (-headingDeg * Math.PI) / 180;
const WEST = yawFacing(270);
/** A little off the arrival spot, as after the first steps toward the square. */
const OFF_SPAWN = { x: 17.5, z: 0.6 };
const view = (pose: { x: number; z: number; yaw: number }, destination: string | null = null, charDeg?: number) =>
  compassView({ pose, landmarks: LANDMARKS, markers, destination, charDeg }, tools);
const near = (actual: number, expected: number, message?: string) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, message ?? `${actual} is not ${expected}`);

test("the heading follows the look yaw: 0 faces north (-z) and a left turn heads west", () => {
  near(headingFromYaw(0), 0);
  near(headingFromYaw(Math.PI / 2), 270, "forward is (-sin yaw, -cos yaw): +90° of yaw faces -x, west");
  near(headingFromYaw(-Math.PI / 2), 90);
  near(headingFromYaw(Math.PI), 180);
  near(headingFromYaw(-Math.PI), 180);
  near(headingFromYaw(Math.PI / 4), 315);
});

test("a heading is always 0 up to but not including 360, however far the yaw has wound", () => {
  near(headingFromYaw(2 * Math.PI), 0);
  near(headingFromYaw(-6 * Math.PI + Math.PI / 2), 270);
  for (const yaw of [-100, -7.5, -1e-15, 0, 1e-15, 3.3, 250]) {
    const h = headingFromYaw(yaw);
    assert.ok(h >= 0 && h < 360, `${yaw} -> ${h}`);
  }
  assert.ok(Object.is(headingFromYaw(-0), 0), "never minus zero");
});

test("a bearing is measured clockwise from north, as the district is laid out", () => {
  const from = { x: 2, z: 3 };
  near(bearingTo(from, { x: 2, z: -7 }), 0, "north is -z");
  near(bearingTo(from, { x: 12, z: 3 }), 90, "east is +x");
  near(bearingTo(from, { x: 2, z: 13 }), 180);
  near(bearingTo(from, { x: -8, z: 3 }), 270);
  near(bearingTo(from, { x: 7, z: -2 }), 45);
  near(bearingTo(from, { x: -3, z: -2 }), 315);
});

test("the bearing agrees with the guide's wind words", () => {
  for (const [dx, dz] of [[0, -10], [5, -5], [19, 0], [5, 5], [0, 10], [-5, 5], [-40, 0], [-5, -5]] as const) {
    const b = bearingTo({ x: 0, z: 0 }, { x: dx, z: dz });
    const rad = (b * Math.PI) / 180;
    assert.equal(wind(Math.sin(rad), -Math.cos(rad)), wind(dx, dz));
  }
});

test("the angular difference is signed, the shorter way round: right is positive", () => {
  assert.equal(angleDelta(0, 90), 90);
  assert.equal(angleDelta(90, 0), -90);
  assert.equal(angleDelta(350, 10), 20, "across north, clockwise");
  assert.equal(angleDelta(10, 350), -20, "across north, anticlockwise");
  assert.equal(angleDelta(270, 271), 1);
  assert.equal(angleDelta(45, 45), 0);
  assert.equal(angleDelta(0, 180), 180, "dead behind counts as a right turn");
  assert.equal(angleDelta(180, 0), 180);
  assert.equal(angleDelta(0, 181), -179);
  for (let from = 0; from < 360; from += 37) {
    for (let to = -720; to <= 720; to += 41) {
      const d = angleDelta(from, to);
      assert.ok(d > -180 && d <= 180, `${from} -> ${to}: ${d}`);
    }
  }
});

test("a bearing sits on the strip by its angle from the heading: centre ahead, edges at half the field of view", () => {
  assert.equal(STRIP_FOV_DEG, 180);
  assert.equal(stripX(270, 270), 0.5, "dead ahead is under the centre mark");
  assert.equal(stripX(270, 180), 0, "a quarter turn left is the left edge");
  assert.equal(stripX(270, 0), 1, "a quarter turn right is the right edge");
  assert.equal(stripX(0, 45), 0.75);
  assert.equal(stripX(350, 10, 80), 0.75, "a narrower field of view spreads the same angle wider");
  assert.ok(stripX(0, 135) > 1, "behind the right shoulder is off the strip");
  assert.ok(stripX(0, 225) < 0, "behind the left shoulder is off the strip");
});

test("an off-strip destination is pointed at the shorter way round; on the strip there is no arrow", () => {
  assert.equal(arrowSide(0, 0), null);
  assert.equal(arrowSide(0, 90), null, "the edge itself is still on the strip");
  assert.equal(arrowSide(0, 270), null);
  assert.equal(arrowSide(0, 91), "right");
  assert.equal(arrowSide(0, 269), "left");
  assert.equal(arrowSide(45, 270), "left", "135° to the left");
  assert.equal(arrowSide(135, 270), "right", "135° to the right");
  assert.equal(arrowSide(90, 270), "right", "dead behind: one side, always the same");
  assert.equal(arrowSide(0, 30, 40), "right", "a narrow strip loses it sooner");
});

test("facing west the strip shows S, W and N with a tick every 15 degrees, in order", () => {
  const v = view({ ...OFF_SPAWN, yaw: WEST });
  near(v.heading, 270);
  assert.equal(v.facing, "west");
  assert.deepEqual(v.marks.filter((m) => m.letter).map((m) => [m.letter, m.x]), [["N", 1], ["S", 0], ["W", 0.5]]);
  assert.equal(v.marks.length, STRIP_FOV_DEG / TICK_STEP_DEG + 1, "both edges count");
  assert.ok(v.marks.every((m) => m.bearing % TICK_STEP_DEG === 0 && m.x >= 0 && m.x <= 1));
  assert.deepEqual(CARDINALS.map((c) => `${c.letter}${c.bearing}`), ["N0", "E90", "S180", "W270"]);
});

test("turning slides every mark the other way and brings the next cardinal under the centre", () => {
  const before = view({ ...OFF_SPAWN, yaw: yawFacing(270) });
  const after = view({ ...OFF_SPAWN, yaw: yawFacing(285) });
  const xOf = (v: typeof before, letter: string) => v.marks.find((m) => m.letter === letter)?.x;
  assert.ok(xOf(after, "W")! < xOf(before, "W")!, "turning right moves W to the left");
  const centred = (yaw: number) => view({ ...OFF_SPAWN, yaw }).marks.find((m) => m.x === 0.5)?.letter;
  assert.equal(centred(0), "N");
  assert.equal(centred(-Math.PI / 2), "E");
  assert.equal(centred(Math.PI), "S");
  assert.equal(centred(Math.PI / 2), "W");
});

test("every landmark within the field of view gets a pip where it lies; the rest are left off", () => {
  const west = view({ ...OFF_SPAWN, yaw: WEST });
  assert.deepEqual(west.pips.map((p) => p.id), ["fountain", "cafe", "casino", "arcade", "merchant-house", "street-arch"]);
  const x = Object.fromEntries(west.pips.map((p) => [p.id, p.x]));
  assert.ok(Math.abs(x.fountain - 0.5) < 0.02, "the fountain is dead ahead on the arrival street");
  assert.ok(x.casino > 0.5 && x.casino < 0.65, "the casino steps are a little to the right (north)");
  assert.ok(x.cafe < 0.5 && x.cafe > 0.35, "the café a little to the left (south)");
  assert.ok(x["merchant-house"] < x.cafe, "the merchant's house further left still");
  const east = view({ x: 10, z: 0.6, yaw: yawFacing(90) });
  assert.deepEqual(east.pips.map((p) => p.id), ["compass-rose", "merchant-house"], "looking back up the arrival street");
  assert.ok(west.pips.every((p) => p.x >= 0 && p.x <= 1));
});

test("a landmark underfoot has no pip: a bearing to where you stand means nothing", () => {
  const onStar = view({ x: 19, z: 0.6, yaw: yawFacing(180) });
  assert.ok(!onStar.pips.some((p) => p.id === "compass-rose"));
  const stepped = view({ x: 19 + HERE_M + 0.5, z: 0.6, yaw: WEST });
  assert.ok(stepped.pips.some((p) => p.id === "compass-rose"));
});

test("landmarks not measured yet are left out, not guessed", () => {
  const early = compassView({ pose: { ...OFF_SPAWN, yaw: WEST }, landmarks: LANDMARKS, markers: landmarkMarkers(LAYOUT, {}), destination: "cafe" }, tools);
  assert.deepEqual(early.pips.map((p) => p.id), ["fountain", "merchant-house"]);
  assert.equal(early.destination, null, "the café has no marker yet");
  assert.equal(early.spoken, "Facing west.");
});

test("the quest's destination is marked out on the strip and named with the guide's distance", () => {
  const v = view({ ...OFF_SPAWN, yaw: WEST }, "fountain");
  assert.deepEqual(v.pips.filter((p) => p.destination).map((p) => p.id), ["fountain"]);
  const d = v.destination!;
  assert.equal(d.id, "fountain");
  assert.equal(d.name, "The Fountain");
  assert.equal(d.where, "15 m west", "rounded as the guide rounds it");
  assert.equal(d.where, whereFrom(distanceToMarker(markers[1], OFF_SPAWN.x, OFF_SPAWN.z), -OFF_SPAWN.x, -OFF_SPAWN.z));
  assert.equal(d.arrow, null);
  assert.equal(d.x, v.pips.find((p) => p.id === "fountain")!.x);
});

test("turned away, the destination leaves the strip and an arrow is pinned at the nearer edge", () => {
  const leftward = view({ ...OFF_SPAWN, yaw: yawFacing(45) }, "fountain");
  assert.equal(leftward.destination!.arrow, "left");
  assert.equal(leftward.destination!.x, null);
  assert.ok(!leftward.pips.some((p) => p.id === "fountain"));
  assert.equal(leftward.destination!.where, "15 m west", "still named, with its distance");
  const rightward = view({ ...OFF_SPAWN, yaw: yawFacing(135) }, "fountain");
  assert.equal(rightward.destination!.arrow, "right");
  assert.equal(view({ ...OFF_SPAWN, yaw: yawFacing(300) }, "fountain").destination!.arrow, null);
});

test("standing at the destination it is here: no pip, no arrow, whichever way the player faces", () => {
  for (const heading of [0, 90, 180, 270]) {
    const d = view({ x: 6, z: 0.5, yaw: yawFacing(heading) }, "fountain").destination!;
    assert.deepEqual([d.where, d.here, d.x, d.arrow], ["here", true, null, null]);
  }
});

test("no destination when the quest wants the guide or nothing, or names a place that does not exist", () => {
  assert.equal(view({ ...OFF_SPAWN, yaw: WEST }, null).destination, null);
  assert.equal(view({ ...OFF_SPAWN, yaw: WEST }, "nowhere").destination, null);
  assert.ok(view({ ...OFF_SPAWN, yaw: WEST }, null).pips.every((p) => !p.destination));
});

test("the spoken line states the heading and the destination in words", () => {
  assert.equal(view({ x: 18, z: -13, yaw: yawFacing(315) }, "cafe").spoken, "Facing north-west. The Café is 25 m south-west.");
  assert.equal(view({ ...OFF_SPAWN, yaw: yawFacing(45) }, "fountain").spoken, "Facing north-east. The Fountain is 15 m west.");
  assert.equal(view({ x: 6, z: 0.5, yaw: 0 }, "fountain").spoken, "Facing north. The Fountain is here.");
  assert.equal(view({ ...OFF_SPAWN, yaw: yawFacing(180) }, null).spoken, "Facing south.");
});

test("pip labels drop the article and never run into each other: the destination first, then what is faced", () => {
  assert.equal(shortName("The Merchants' Arcade"), "Merchants' Arcade");
  assert.equal(shortName("Theatre Row"), "Theatre Row");
  // A wide strip: the fountain (the destination) keeps its label over the arch dead ahead; the café and the house have room.
  const wide = view({ ...OFF_SPAWN, yaw: WEST }, "fountain", 2);
  assert.deepEqual(wide.pips.filter((p) => p.labelled).map((p) => p.label), ["Fountain", "Café", "Merchant's House"]);
  // The narrowest strip: only the destination keeps its label in that crowd.
  const narrow = view({ ...OFF_SPAWN, yaw: WEST }, "fountain");
  assert.deepEqual(narrow.pips.filter((p) => p.labelled).map((p) => p.id), ["fountain"]);
  // With no quest the landmark nearest the centre mark is named first: the arch, not the fountain beside it.
  const idle = view({ ...OFF_SPAWN, yaw: WEST }, null, 2);
  assert.deepEqual(idle.pips.filter((p) => p.labelled).map((p) => p.id), ["cafe", "merchant-house", "street-arch"]);
  for (const v of [wide, narrow, idle]) {
    const shown = v.pips.filter((p) => p.labelled);
    const charDeg = v === narrow ? DEFAULT_CHAR_DEG : 2;
    for (const a of shown) {
      for (const b of shown) {
        if (a === b) continue;
        const apart = Math.abs(a.x - b.x) * STRIP_FOV_DEG;
        assert.ok(apart >= ((a.label.length + b.label.length) / 2) * charDeg, `${a.label} and ${b.label} overlap`);
      }
    }
  }
});

test("a label that would be cut off by the strip's edge is not drawn; the pip stays", () => {
  // Facing north the fountain (west) sits at the left edge: its pip shows, its name would be cut in half.
  const edge = view({ ...OFF_SPAWN, yaw: yawFacing(0) }, "fountain", 2);
  const fountain = edge.pips.find((p) => p.id === "fountain")!;
  assert.ok(fountain.x < 0.03 && fountain.destination);
  assert.equal(fountain.labelled, false);
  // A few degrees further round it has room again.
  const room = view({ ...OFF_SPAWN, yaw: yawFacing(350) }, "fountain", 2);
  assert.equal(room.pips.find((p) => p.id === "fountain")!.labelled, true);
  for (const heading of [0, 40, 95, 180, 222, 270, 301]) {
    for (const p of view({ ...OFF_SPAWN, yaw: yawFacing(heading) }, "fountain", 2).pips.filter((q) => q.labelled)) {
      const half = ((p.label.length / 2) * 2) / STRIP_FOV_DEG;
      assert.ok(p.x - half >= 0 && p.x + half <= 1, `${p.label} at ${p.x} facing ${heading}`);
    }
  }
});

test("an unlabelled destination still keeps a neighbour's name from sitting under its pip", () => {
  // The arch is 1.6 degrees from the fountain: with the fountain's name cut at the edge, the arch's must not stand in for it.
  const edge = view({ ...OFF_SPAWN, yaw: yawFacing(183) }, "fountain", 0.5);
  const byId = Object.fromEntries(edge.pips.map((p) => [p.id, p]));
  assert.equal(byId.fountain.labelled, false);
  assert.ok(byId["street-arch"], "the arch is in view beside it");
  assert.equal(byId["street-arch"].labelled, false);
});

test("a lone landmark is always labelled", () => {
  const alone = compassView({ pose: { x: 10, z: 0.6, yaw: yawFacing(90) }, landmarks: LANDMARKS, markers: markers.slice(0, 1), destination: null }, tools);
  assert.deepEqual(alone.pips.map((p) => [p.label, p.labelled]), [["Compass Rose", true]]);
});

test("the room a label character takes follows the strip's drawn width", () => {
  assert.equal(labelCharDeg(0), DEFAULT_CHAR_DEG, "not measured yet: assume the narrowest strip");
  assert.equal(labelCharDeg(Number.NaN), DEFAULT_CHAR_DEG);
  assert.ok(labelCharDeg(520) < labelCharDeg(260), "a wider strip fits more labels");
  near(labelCharDeg(260) * 2, labelCharDeg(130));
  assert.ok(labelCharDeg(256) <= DEFAULT_CHAR_DEG, "the default covers the narrowest strip (320 px screens)");
});

test("the spoken line may change at most once a second", () => {
  assert.equal(SPOKEN_INTERVAL_MS, 1000);
  assert.equal(spokenWaitMs(5000, 5000), 1000);
  assert.equal(spokenWaitMs(5000, 5400), 600);
  assert.equal(spokenWaitMs(5000, 6000), 0);
  assert.equal(spokenWaitMs(5000, 9000), 0, "never negative");
});

test("the view and everything in it is frozen", () => {
  const v = view({ ...OFF_SPAWN, yaw: yawFacing(45) }, "fountain");
  assert.ok(Object.isFrozen(v) && Object.isFrozen(v.marks) && Object.isFrozen(v.pips) && Object.isFrozen(v.destination));
  assert.ok(v.marks.every(Object.isFrozen) && v.pips.every(Object.isFrozen));
  assert.ok(Object.isFrozen(CARDINALS) && CARDINALS.every(Object.isFrozen));
});

test("the same pose gives the same view (no hidden state)", () => {
  const pose = { ...OFF_SPAWN, yaw: 1.234 };
  assert.deepEqual(view(pose, "fountain"), view(pose, "fountain"));
});

// --- The town guide on the strip ------------------------------------------------------------------

/** Where the guide stands (scene/plazaWalkers.ts TOWN_GUIDE): east of the spawn, behind the arrival camera. */
const GUIDE = { x: 26, z: 1.8 };
const withGuide = (pose: { x: number; z: number; yaw: number }, destination: string | null = null, charDeg?: number, guide: { x: number; z: number } | null = GUIDE) =>
  compassView({ pose, landmarks: LANDMARKS, markers, destination, charDeg, guide }, tools);

test("the guide is marked like a landmark, with a mark and a label of its own", () => {
  assert.deepEqual(GUIDE_PIP, { id: "town-guide", label: "Guide" });
  assert.ok(Object.isFrozen(GUIDE_PIP));
  // Looking back up the arrival street, the guide is almost dead ahead.
  const east = withGuide({ ...OFF_SPAWN, yaw: yawFacing(90) }, null, 2);
  assert.ok(east.guide, "the guide is on the strip");
  near(east.guide.x, stripX(90, bearingTo(OFF_SPAWN, GUIDE)));
  assert.ok(Math.abs(east.guide.x - 0.5) < 0.06);
  assert.equal(east.guide.label, "Guide");
  assert.ok(Object.isFrozen(east.guide));
  assert.ok(!east.pips.some((p) => p.id === GUIDE_PIP.id), "never one of the landmark pips");
});

test("with no guide in the scene the strip is exactly as it was", () => {
  for (const heading of [0, 90, 200, 270]) {
    const pose = { ...OFF_SPAWN, yaw: yawFacing(heading) };
    const without = view(pose, "fountain", 2);
    assert.equal(without.guide, null);
    assert.equal(withGuide(pose, "fountain", 2, null).guide, null);
    assert.deepEqual(withGuide(pose, "fountain", 2, null), without);
    // The guide never changes a landmark's pip or the spoken line: only labels step aside for each other.
    const seen = withGuide(pose, "fountain", 2);
    assert.deepEqual(seen.pips.map((p) => [p.id, p.x, p.destination]), without.pips.map((p) => [p.id, p.x, p.destination]));
    assert.equal(seen.spoken, without.spoken);
    assert.deepEqual(seen.destination, without.destination);
  }
});

test("the guide is off the strip when behind the player, and has no direction when the player stands there", () => {
  // Arriving, the player looks west: the guide is behind.
  assert.equal(withGuide({ ...OFF_SPAWN, yaw: WEST }).guide, null);
  assert.equal(withGuide({ x: GUIDE.x - 1, z: GUIDE.z, yaw: yawFacing(90) }).guide, null, "closer than HERE_M: here, as for a landmark");
  assert.ok(withGuide({ x: GUIDE.x - HERE_M - 1, z: GUIDE.z, yaw: yawFacing(90) }).guide);
});

test("the guide's label keeps clear of the others, and the destination's label comes first", () => {
  // The compass rose (the spawn) lies between the player and the guide here, on the same bearing.
  const pose = { x: 10, z: 0.6, yaw: yawFacing(90) };
  const crowded = withGuide(pose, "compass-rose", 2);
  assert.equal(crowded.pips.find((p) => p.id === "compass-rose")?.labelled, true);
  assert.equal(crowded.guide?.labelled, false, "the destination's name wins the spot");
  const alone = compassView({ pose, landmarks: LANDMARKS, markers: [], destination: null, charDeg: 2, guide: GUIDE }, tools);
  assert.equal(alone.guide?.labelled, true);
  // A label the strip's edge would cut is not drawn; the mark stays.
  const edge = withGuide({ ...OFF_SPAWN, yaw: yawFacing(10) }, null, 2);
  assert.ok(edge.guide && edge.guide.x > 0.97);
  assert.equal(edge.guide.labelled, false);
  // Whatever is labelled never overlaps, the guide included.
  for (const heading of [20, 60, 90, 120, 160]) {
    const v = withGuide({ ...OFF_SPAWN, yaw: yawFacing(heading) }, null, 2);
    const shown = [...v.pips.filter((p) => p.labelled), ...(v.guide?.labelled ? [v.guide] : [])];
    for (const a of shown) {
      for (const b of shown) {
        if (a === b) continue;
        assert.ok(Math.abs(a.x - b.x) * STRIP_FOV_DEG >= ((a.label.length + b.label.length) / 2) * 2, `${a.label} and ${b.label} overlap facing ${heading}`);
      }
    }
  }
});

// Walking tours (world/walkingTours.ts): the next stop is marked too, apart from the quest's destination.
const touring = (pose: { x: number; z: number; yaw: number }, destination: string | null, tourStop: string | null, charDeg?: number) =>
  compassView({ pose, landmarks: LANDMARKS, markers, destination, tourStop, charDeg }, tools);

test("with no tour under way nothing on the strip is a tour stop, and the spoken line is as before", () => {
  const v = view({ ...OFF_SPAWN, yaw: WEST }, "fountain");
  assert.equal(v.tourStop, null);
  assert.ok(v.pips.every((p) => p.tourStop === false));
  assert.equal(v.spoken, "Facing west. The Fountain is 15 m west.");
  assert.equal(touring({ ...OFF_SPAWN, yaw: WEST }, "fountain", null).spoken, v.spoken);
  assert.equal(touring({ ...OFF_SPAWN, yaw: WEST }, null, "the-moon").tourStop, null, "an unknown stop marks nothing");
});

test("a tour's next stop is marked out apart from the quest's destination, and both show", () => {
  const pose = { ...OFF_SPAWN, yaw: WEST };
  const v = touring(pose, "fountain", "cafe");
  assert.deepEqual(v.pips.filter((p) => p.destination).map((p) => p.id), ["fountain"], "the quest keeps its own mark");
  assert.deepEqual(v.pips.filter((p) => p.tourStop).map((p) => p.id), ["cafe"]);
  assert.equal(v.destination!.id, "fountain");
  const stop = v.tourStop!;
  assert.equal(stop.id, "cafe");
  assert.equal(stop.name, "The Café");
  assert.equal(stop.where, view(pose, "cafe").destination!.where, "measured as the destination is");
  assert.equal(stop.arrow, null);
  assert.equal(v.spoken, `Facing west. The Fountain is 15 m west. Next stop on your walk: The Café, ${stop.where}.`);
  assert.equal(touring(pose, null, "cafe").spoken, `Facing west. Next stop on your walk: The Café, ${stop.where}.`);
});

test("one landmark can be the quest's destination and the tour's next stop at once", () => {
  const v = touring({ ...OFF_SPAWN, yaw: WEST }, "fountain", "fountain");
  const pip = v.pips.find((p) => p.id === "fountain")!;
  assert.deepEqual([pip.destination, pip.tourStop], [true, true]);
  assert.equal(v.destination!.id, v.tourStop!.id);
});

test("a next stop behind the player gets an arrow at the nearer edge, and none when it is here", () => {
  const behind = touring({ ...OFF_SPAWN, yaw: yawFacing(90) }, null, "fountain").tourStop!;
  assert.equal(behind.x, null);
  assert.ok(behind.arrow === "left" || behind.arrow === "right");
  const here = touring({ x: 3, z: 0, yaw: WEST }, null, "fountain").tourStop!;
  assert.deepEqual([here.where, here.here, here.x, here.arrow], ["here", true, null, null]);
});

test("the next stop keeps its label after the quest's destination and before whatever is nearest the centre", () => {
  const pose = { ...OFF_SPAWN, yaw: WEST };
  const plain = view(pose, "fountain", 12).pips.filter((p) => p.labelled).map((p) => p.id);
  assert.ok(!plain.includes("casino"), "crowded out on a narrow strip");
  const withStop = touring(pose, "fountain", "casino", 12).pips.filter((p) => p.labelled).map((p) => p.id);
  assert.ok(withStop.includes("fountain"), "the destination first");
  const stopOnly = touring(pose, null, "casino", 12).pips.filter((p) => p.labelled).map((p) => p.id);
  assert.ok(stopOnly.includes("casino"), "then the tour's stop");
  assert.ok(withStop.length >= 1);
});

test("the caption is in full down to 376px wide, and shortened on the narrowest phones", () => {
  // The CSS breakpoint the caption moves beside the band at (ui/CompassStrip.css), and the same number here.
  assert.equal(COMPACT_CAPTION_MAX_PX, 375);
  const full = { name: "The Fountain", where: "15 m west" };
  assert.deepEqual(compassCaption("The Fountain", "15 m west", 1280), full);
  assert.deepEqual(compassCaption("The Fountain", "15 m west", COMPACT_CAPTION_MAX_PX + 1), full);
  // No article, and the wind as its letters: the distance itself is never shortened.
  assert.deepEqual(compassCaption("The Fountain", "15 m west", COMPACT_CAPTION_MAX_PX), { name: "Fountain", where: "15 m W" });
  assert.deepEqual(compassCaption("The Compass Rose", "120 m south-west", 320), { name: "Compass Rose", where: "120 m SW" });
  assert.deepEqual(compassCaption("The Café", "here", 320), { name: "Café", where: "here" });
  // A window not measured yet (0) gets the full caption, as before this rule.
  assert.deepEqual(compassCaption("The Fountain", "15 m west", 0), full);
});

test("every wind the caption can name has its short form, and nothing else is touched", () => {
  const winds = [["north", "N"], ["north-east", "NE"], ["east", "E"], ["south-east", "SE"], ["south", "S"], ["south-west", "SW"], ["west", "W"], ["north-west", "NW"]] as const;
  for (const [long, short] of winds) assert.equal(compassCaption("Guide", `25 m ${long}`, 320).where, `25 m ${short}`, long);
  // Every wind whereFrom gives is one of them.
  for (let deg = 0; deg < 360; deg += 15) {
    const rad = (deg * Math.PI) / 180;
    const where = whereFrom(40, Math.sin(rad), -Math.cos(rad));
    assert.match(compassCaption("Guide", where, 320).where, /^40 m (N|NE|E|SE|S|SW|W|NW)$/, where);
  }
  assert.equal(compassCaption("Guide", "somewhere west", 320).where, "somewhere west");
});
