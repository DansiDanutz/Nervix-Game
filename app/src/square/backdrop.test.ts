import { test } from "node:test";
import assert from "node:assert/strict";
import { hillStrips, PICTURE, sinkAt, skyDome, spanOf, STRIPS } from "./backdrop.ts";

const triples = (list: number[]) => Array.from({ length: list.length / 3 }, (_, i) => list.slice(i * 3, i * 3 + 3));

test("some hill stands at its full height in every direction", () => {
  for (let bearing = 0; bearing < 360; bearing++) {
    const least = Math.min(...STRIPS.map((s) => sinkAt(s, bearing) ?? Infinity));
    assert.ok(least < 0.5, `gap at ${bearing}`);
  }
});

test("every strip reaches under the ground along its whole foot, so no hill floats", () => {
  const { positions } = hillStrips();
  const feet = triples(positions).filter((_, i) => i % 2 === 0);
  for (const [, y] of feet) assert.ok(y < -8, String(y));
});

test("the ends of a strip are out of sight", () => {
  for (const s of STRIPS) for (const side of [-1, 1]) {
    const sunk = sinkAt(s, s.middle + side * (spanOf(s) / 2 - 1e-6))!;
    assert.ok((s.level - PICTURE.ridge) / s.perDegree - sunk < 1.5, `strip at ${s.middle}`);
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
