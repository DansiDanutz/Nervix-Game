import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { BLINK_MAX_S, BLINK_MIN_S, BLINK_S, applyFace, createFaceClock, findFaces, stepBlink } from "./faceLife.ts";

const FRAME = 1 / 60;

test("blinks are short, fully closed once, and 2.4 to 6 s apart", () => {
  const clock = createFaceClock(7);
  const starts: number[] = [];
  let peak = 0;
  let was = 0;
  for (let t = 0; t < 120; t += FRAME) {
    const closed = stepBlink(clock, FRAME);
    assert.ok(closed >= 0 && closed <= 1);
    if (closed > 0 && was === 0) starts.push(clock.time);
    peak = Math.max(peak, closed);
    was = closed;
  }
  assert.ok(peak > 0.95);
  assert.ok(starts.length >= 15, String(starts.length));
  for (let i = 1; i < starts.length; i++) {
    const gap = starts[i] - starts[i - 1];
    assert.ok(gap >= BLINK_MIN_S && gap <= BLINK_MAX_S + BLINK_S + 3 * FRAME, String(gap));
  }
});

test("two figures do not blink together, and a bad delta changes nothing", () => {
  const a = createFaceClock(1);
  assert.notEqual(a.blinkAt, createFaceClock(2).blinkAt);
  for (const dt of [NaN, -1, Infinity]) stepBlink(a, dt);
  assert.equal(a.time, 0);
});

test("a face gets its lids, the half-closed correction and a clamped smile; other meshes are left alone", () => {
  const root = new THREE.Group();
  const face = new THREE.Mesh();
  face.morphTargetDictionary = { blink: 0, smile: 1, blinkMid: 2 };
  face.morphTargetInfluences = [0, 0, 0];
  root.add(face, new THREE.Mesh());
  const faces = findFaces(root);
  assert.equal(faces.length, 1);
  applyFace(faces, 0.5, 3);
  assert.deepEqual(face.morphTargetInfluences, [0.5, 1, 1]);
  assert.equal(findFaces(new THREE.Group()).length, 0);
});

test("the shipped artisan has the face shapes", () => {
  const glb = readFileSync(new URL("../../public/kits/av2/ref3_artisan.glb", import.meta.url));
  const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString("utf8"));
  const face = json.meshes.find((m: { extras?: { targetNames?: string[] } }) => m.extras?.targetNames);
  assert.deepEqual([...face.extras.targetNames].sort(), ["blink", "blinkMid", "smile"]);
});
