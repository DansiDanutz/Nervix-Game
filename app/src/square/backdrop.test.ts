import { test } from "node:test";
import assert from "node:assert/strict";
import { coverAt, hillStrips, PICTURE, sinkAt, skyDome, spanOf, STRIPS } from "./backdrop.ts";

const triples = (list: number[]) => Array.from({ length: list.length / 3 }, (_, i) => list.slice(i * 3, i * 3 + 3));

test("some hill stands at its full height in every direction", () => {
  for (let bearing = 0; bearing < 360; bearing++) {
    const least = Math.min(...STRIPS.map((s) => sinkAt(s, bearing) ?? Infinity));
    assert.ok(least < 1e-9, `gap at ${bearing}`);
  }
});

test("every strip reaches under the ground along its whole foot, so no hill floats", () => {
  const { positions } = hillStrips();
  const feet = triples(positions).filter((_, i) => i % 2 === 0);
  for (const [, y] of feet) assert.ok(y < -8, String(y));
});

/** Every upper point of the hills: strip by strip, with its place, picture column and cover. */
const ridges = () => {
  const { positions, uvs, colours } = hillStrips();
  let at = 0;
  return STRIPS.map((s) => Array.from({ length: Math.ceil(spanOf(s) / 2) + 1 }, () => {
    const i = at * 2 + 1;
    at++;
    return { place: positions.slice(i * 3, i * 3 + 3), column: uvs[i * 2] * PICTURE.wide, cover: colours[i * 4 + 3] };
  }));
};

test("a strip without fading ends goes on in its neighbour, in the same column", () => {
  const joined = ridges().filter((_, i) => STRIPS[i].ends === 0);
  assert.equal(joined.length, 8);
  joined.forEach((strip, i) => {
    const next = joined[Math.floor(i / 4) * 4 + ((i + 1) % 4)][0];
    const last = strip.at(-1)!;
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(last.place[k] - next.place[k]) < 1e-6, `strip ${i}`);
    assert.ok(Math.abs(last.column - next.column) < 1e-6);
  });
});

test("a strip that ends is gone at its ends, whole in its middle, and never slopes enough to look smeared", () => {
  const ending = STRIPS.filter((s) => s.ends > 0);
  assert.ok(ending.length > 0);
  for (const s of ending) {
    assert.equal(coverAt(s, 0), 0);
    assert.equal(coverAt(s, spanOf(s) / 2), 1);
    const start = s.middle - spanOf(s) / 2;
    for (let d = 1; d < spanOf(s); d++) assert.ok(Math.abs(sinkAt(s, start + d)! - sinkAt(s, start + d - 1)!) < 0.25);
  }
});

test("strips are drawn from far to near and use only the picture", () => {
  const radii = STRIPS.map((s) => s.radius);
  assert.deepEqual(radii, [...radii].sort((a, b) => b - a));
  for (const s of STRIPS) assert.ok(s.columns[0] >= 0 && s.columns[1] <= PICTURE.wide);
});

test("the sky closes: its first and last column are the same place, one picture apart", () => {
  const { positions, uvs } = skyDome();
  const rows = 11;
  for (let r = 0; r < rows; r++) {
    const last = positions.length / 3 - rows + r;
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(positions[r * 3 + k] - positions[last * 3 + k]) < 1e-6);
    assert.equal(uvs[last * 2] - uvs[r * 2], 1);
  }
});

test("a point in the south shows the middle of the sky picture", () => {
  const { positions, uvs } = skyDome();
  const i = triples(positions).findIndex(([x, y, z]) => Math.abs(x) < 1e-6 && Math.abs(y) < 1e-6 && z > 100);
  assert.equal(uvs[i * 2], 0.5);
});
