import assert from "node:assert/strict";
import test from "node:test";
import { arrivalRig } from "./arrivalLighting.ts";
import {
  createDistrictMoodStore,
  festivalNightRig,
  isMoodToggleKey,
  parseDistrictMood,
} from "./districtMood.ts";

const SAMPLE_LIGHTING = {
  background: "#f6c4a0",
  fog: { color: "#efc3a3", near: 70, far: 460 },
  sun: { position: [-33.08, 39.09, 31.27] as [number, number, number], color: "#ffb26b", intensity: 4.05 },
  hemisphere: { sky: "#cfc4d8", ground: "#a8775c", intensity: 0.86 },
  skyGradient: { horizon: "#ffcda0", mid: "#ddc8d8", zenith: "#8db7e8" },
  fill: { color: "#b9c2e0", intensity: 0.35 },
};

test("parseDistrictMood defaults to golden and honours ?mood=night", () => {
  assert.equal(parseDistrictMood(""), "golden");
  assert.equal(parseDistrictMood("?renderer=webgpu"), "golden");
  assert.equal(parseDistrictMood("?mood=night"), "night");
  assert.equal(parseDistrictMood("?foo=1&mood=NIGHT"), "night");
});

test("festivalNightRig shifts to cool moonlight + warm amber fill while keeping sun position", () => {
  const day = arrivalRig(SAMPLE_LIGHTING);
  const night = festivalNightRig(day);
  assert.deepEqual(night.sun.position, day.sun.position);
  assert.ok(night.sun.intensity < day.sun.intensity);
  assert.equal(night.sky.zenith, "#050919");
  assert.equal(night.fill.color, "#FFA844");
});

test("isMoodToggleKey fires on plain N outside text inputs", () => {
  assert.equal(isMoodToggleKey({ key: "n" }), true);
  assert.equal(isMoodToggleKey({ key: "N" }), true);
  assert.equal(isMoodToggleKey({ key: "n", metaKey: true }), false);
  assert.equal(isMoodToggleKey({ key: "n", target: { tagName: "INPUT" } }), false);
  assert.equal(isMoodToggleKey({ key: "m" }), false);
});

test("createDistrictMoodStore toggles and notifies subscribers", () => {
  const store = createDistrictMoodStore("golden");
  const seen: string[] = [];
  const off = store.subscribe((m) => seen.push(m));
  assert.equal(store.toggle(), "night");
  assert.equal(store.toggle(), "golden");
  off();
  store.toggle();
  assert.deepEqual(seen, ["night", "golden"]);
});
