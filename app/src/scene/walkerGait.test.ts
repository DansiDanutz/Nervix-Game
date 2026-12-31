// Run from app/: node --test src/scene/walkerGait.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { clipMix, easeGesture, gestureWanted, gestureWeight, startGait, stepGait, type Gait } from "./walkerGait.ts";
import { WALK_SPEED, samplePath } from "./plazaWalkers.ts";

const DT = 1 / 60;
const STREET = { path: [[0, 0], [8, 0]] as const, speed: WALK_SPEED, offset: 3 };
const PERSON = { path: [[0, 0]] as const, speed: 0, offset: 0, yaw: 0 };
type Input = Parameters<typeof stepGait>[2];
const WALKING: Input = { dtS: DT, hold: false, blocked: false, faceYaw: null, mayRest: true };
const film = (plan: Parameters<typeof stepGait>[1], input: Input, seconds: number, from: Gait = startGait(plan)) => {
  const frames = [from];
  for (let i = 0; i < seconds / DT; i++) frames.push(stepGait(frames[frames.length - 1], plan, input));
  return frames;
};
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

test("a walker starts on its path in full stride, so the first frame is unchanged", () => {
  const gait = startGait(STREET);
  assert.equal(gait.travelled, 3);
  assert.equal(gait.pace, WALK_SPEED);
  assert.equal(gait.yaw, samplePath(STREET.path, 3).heading);
});

test("nobody snaps: pace and facing change a little per frame, over several laps", () => {
  const frames = film(STREET, WALKING, 60);
  for (let i = 1; i < frames.length; i++) {
    assert.ok(Math.abs(frames[i].pace - frames[i - 1].pace) < 0.08, `pace jump at ${i}`);
    assert.ok(Math.abs(wrap(frames[i].yaw - frames[i - 1].yaw)) < 0.06, `turn jump at ${i}`);
    assert.ok(frames[i].travelled >= frames[i - 1].travelled);
  }
  assert.ok(frames[frames.length - 1].travelled > 24, "the walker keeps doing laps");
});

test("at the end of the path a walker stands a while, turns round, then walks back", () => {
  const frames = film(STREET, WALKING, 11);
  const resting = frames.filter((f) => f.pace === 0);
  assert.ok(resting.length * DT > 1.5);
  assert.ok(resting.every((f) => Math.abs(f.travelled - 8) < 0.02));
  const back = frames.find((f) => f.travelled > 8.5);
  assert.ok(back && Math.abs(wrap(back.yaw + Math.PI / 2)) < 0.3);
});

test("before the player has moved a walker turns back at the end without lingering", () => {
  const still = film(STREET, { ...WALKING, mayRest: false }, 11).filter((f) => f.pace === 0);
  assert.ok(still.length * DT < 1.5, `${still.length * DT}`);
});

test("a walker slows down to stop, and at once when somebody is in the way", () => {
  const asked = film(STREET, { ...WALKING, hold: true, faceYaw: 0 }, 2);
  const blocked = film(STREET, { ...WALKING, hold: true, blocked: true, faceYaw: 0 }, 2);
  const slide = (frames: Gait[]) => frames[frames.length - 1].travelled - 3;
  assert.equal(asked[asked.length - 1].pace, 0);
  assert.ok(slide(asked) > 0.2 && slide(asked) < 0.8);
  assert.ok(slide(blocked) < 0.3);
});

test("someone standing turns the body only for a player well to the side; the head does the rest", () => {
  assert.equal(film(PERSON, { ...WALKING, hold: true, faceYaw: 0.4 }, 3).at(-1)!.yaw, 0);
  const turned = film(PERSON, { ...WALKING, hold: true, faceYaw: 2 }, 3).at(-1)!;
  assert.ok(Math.abs(turned.yaw - 2) < 0.12);
});

test("the clips always add up to one whole pose", () => {
  for (const frame of film(STREET, WALKING, 20)) {
    const mix = clipMix(frame, WALK_SPEED, 1.78, 0.6);
    assert.ok(Math.abs(mix.idle + mix.walk + mix.gesture - 1) < 1e-9);
    assert.ok(mix.idle >= 0 && mix.walk >= 0 && mix.gesture >= 0);
  }
});

test("the stride covers the ground walked, so feet do not slide", () => {
  for (const pace of [0.4, 0.9, WALK_SPEED]) {
    const mix = clipMix({ ...startGait(STREET), pace }, WALK_SPEED, 1.78, 0);
    assert.ok(Math.abs(mix.walk * mix.walkRate * 1.78 - pace) < 1e-9);
  }
});

test("a gesture is made once in a while, not in a loop", () => {
  const weights = Array.from({ length: 200 }, (_, i) => gestureWeight(i / 10, 2.93, 10));
  assert.equal(Math.max(...weights), 1);
  assert.ok(weights.filter((w) => w === 0).length > 100);
});

const CUE = { talks: true, polite: true, attending: false, livedS: 1.5, greetedS: Infinity, clipS: 2.93 };

test("somebody who only talks (the town guide) gestures for the whole conversation, and not before it", () => {
  for (let livedS = 0; livedS < 30; livedS += 0.5) {
    assert.equal(gestureWanted({ ...CUE, polite: false, livedS }), 1);
    assert.equal(gestureWanted({ ...CUE, polite: false, talks: false, livedS }), 0);
  }
});

test("a chatting pair gestures now and then, and greets a player once", () => {
  assert.equal(gestureWanted(CUE), 1);
  assert.equal(gestureWanted({ ...CUE, livedS: 6 }), 0);
  assert.equal(gestureWanted({ ...CUE, attending: true }), 0, "the chat stops for the player");
  assert.equal(gestureWanted({ ...CUE, attending: true, greetedS: -0.2 }), 0, "the head turns first");
  assert.equal(gestureWanted({ ...CUE, attending: true, greetedS: 1.5 }), 1);
  assert.equal(gestureWanted({ ...CUE, attending: true, greetedS: 20 }), 0);
});

test("a gesture that is broken off fades instead of snapping", () => {
  let shown = 1;
  for (let i = 0; i < 120; i++) {
    const next = easeGesture(shown, 0, DT);
    assert.ok(shown - next < 0.1, String(shown - next));
    shown = next;
  }
  assert.equal(shown, 0);
});
