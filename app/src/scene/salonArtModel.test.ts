// Run from app/: node --test src/scene/salonArtModel.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import {
  FRAME,
  PAINTINGS,
  RED_NUMBERS,
  ROULETTE,
  WALLS,
  WHEEL_ORDER,
  alongWall,
  frameBars,
  numberColour,
  paintingPixels,
  pocketColour,
  rouletteBall,
} from "./salonArtModel.ts";
import { CHIPS, chipStacks } from "./salonDetailsModel.ts";

const outerTop = (p: (typeof PAINTINGS)[number]) => p.y + p.height / 2 + FRAME.border;
const outerBottom = (p: (typeof PAINTINGS)[number]) => p.y - p.height / 2 - FRAME.border;

test("paintings hang just off their wall, at eye height, under the loggias", () => {
  for (const p of PAINTINGS) {
    const gap = p.wall === "entrance" ? WALLS.entranceFaceZ - p.z : p.z - WALLS.backFaceZ;
    assert.ok(gap > FRAME.depth / 2 && gap < 0.1, `${p.id} sits off the stone by ${gap}`);
    assert.ok(outerBottom(p) > 1.0, `${p.id} bottom above furniture`);
    const ceiling = p.wall === "back" ? WALLS.gallerySoffitY : WALLS.loggiaSillY;
    assert.ok(outerTop(p) < ceiling - 0.3, `${p.id} clear of the loggia sill or gallery floor above`);
  }
});

test("entrance paintings stay clear of the door, the columns and the corners", () => {
  for (const p of PAINTINGS.filter((q) => q.wall === "entrance")) {
    const { from, to } = alongWall(p);
    assert.ok(Math.min(Math.abs(from), Math.abs(to)) > WALLS.doorHalfWidth + 0.5, `${p.id} clear of the door`);
    assert.ok(Math.max(Math.abs(from), Math.abs(to)) < WALLS.entranceEndX - 0.5, `${p.id} clear of the corner`);
    for (const c of WALLS.columns.filter((k) => k.z > 5)) {
      assert.ok(to < c.x - c.r || from > c.x + c.r, `${p.id} not hidden behind the column at x ${c.x}`);
    }
    const overUrn = WALLS.cornerUrnsX.some((x) => Math.abs(x - p.x) < p.width / 2 + FRAME.border + 0.3);
    if (overUrn) assert.ok(outerBottom(p) > WALLS.urnTopY, `${p.id} hangs above the corner urn's flowers`);
  }
});

test("the back-wall painting hangs beside the stair flights and clear of the corner urn", () => {
  for (const p of PAINTINGS.filter((q) => q.wall === "back")) {
    const { from, to } = alongWall(p);
    assert.ok(to < -WALLS.stairHalfWidth - 0.1 || from > WALLS.stairHalfWidth + 0.1, `${p.id} beside, not behind, the stairs`);
    assert.ok(Math.abs(WALLS.backUrnX - (from + to) / 2) > (to - from) / 2 + 0.4, `${p.id} clear of the urn`);
  }
});

test("each painting is its own subject, and the frame bars wrap the canvas exactly", () => {
  assert.equal(new Set(PAINTINGS.map((p) => p.subject)).size, PAINTINGS.length);
  for (const p of PAINTINGS) {
    const bars = frameBars(p);
    const left = Math.min(...bars.map((b) => b.x - b.width / 2));
    const right = Math.max(...bars.map((b) => b.x + b.width / 2));
    const top = Math.max(...bars.map((b) => b.y + b.height / 2));
    const bottom = Math.min(...bars.map((b) => b.y - b.height / 2));
    assert.ok(Math.abs(right - left - (p.width + 2 * FRAME.border)) < 1e-9);
    assert.ok(Math.abs(top - bottom - (p.height + 2 * FRAME.border)) < 1e-9);
    for (const b of bars) {
      const innerEdgeX = Math.abs(b.x) - b.width / 2;
      const innerEdgeY = Math.abs(b.y) - b.height / 2;
      assert.ok(innerEdgeX >= p.width / 2 - 1e-9 || innerEdgeY >= p.height / 2 - 1e-9, "no bar covers the canvas");
    }
  }
});

test("painting textures keep the canvas's shape and stay within 1024 px", () => {
  for (const p of PAINTINGS) {
    const { w, h } = paintingPixels(p);
    assert.ok(w <= 1024 && h <= 1024);
    assert.ok(Math.abs(w / h - p.width / p.height) < 0.01);
  }
});

test("the wheel holds every number once, and each pocket's paint matches its number's colour", () => {
  assert.deepEqual([...WHEEL_ORDER].sort((a, b) => a - b), Array.from({ length: 37 }, (_, i) => i));
  assert.equal(RED_NUMBERS.size, 18);
  WHEEL_ORDER.forEach((n, k) => assert.equal(numberColour(n), pocketColour(k), `pocket ${k} shows ${n}`));
});

test("the number ring fits between the spindle cup and the pockets", () => {
  const spindleCup = 0.18 * 0.65;
  const pocketInner = ROULETTE.pocketRadius - (0.14 * 0.65) / 2;
  assert.ok(ROULETTE.numbersInner > spindleCup);
  assert.ok(ROULETTE.numbersOuter <= pocketInner);
});

test("the ball rests on the winning number's pocket", () => {
  const b = rouletteBall();
  assert.ok(Math.abs(Math.hypot(b.x - ROULETTE.x, b.z - ROULETTE.z) - ROULETTE.pocketRadius) < 1e-9);
  assert.ok(b.y > ROULETTE.pocketTopY);
  const k = WHEEL_ORDER.indexOf(ROULETTE.ballNumber);
  assert.equal(pocketColour(k), numberColour(ROULETTE.ballNumber), "the pocket's paint matches the number called");
});

test("roulette chips sit on the rim ring in front of each stool, not on the wheel", () => {
  const spot = { id: "roulette", x: ROULETTE.x, z: ROULETTE.z, seatAnglesDeg: ROULETTE.stoolAnglesDeg };
  const chips = chipStacks(spot, { distance: ROULETTE.chipDistance, baseY: ROULETTE.rimTopY });
  assert.equal(new Set(chips.map((c) => c.seat)).size, ROULETTE.stoolAnglesDeg.length);
  for (const c of chips) {
    const r = Math.hypot(c.x - ROULETTE.x, c.z - ROULETTE.z);
    assert.ok(r - CHIPS.radius > 1.3 * 0.65, "outside the wheel");
    assert.ok(r + CHIPS.radius < 1.105 - 0.0585, "inside the rounded rim");
    assert.ok(c.y - CHIPS.thickness / 2 >= ROULETTE.rimTopY - 1e-9);
  }
});
