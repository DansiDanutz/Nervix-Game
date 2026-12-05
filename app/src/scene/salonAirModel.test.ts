// Run from app/: node --test src/scene/salonAirModel.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import {
  BOTTLE,
  COUPE,
  FELT_TOP_Y,
  MOTES,
  alcoveChampagne,
  moteAt,
  motesFor,
  shaftPoint,
  tableCoupes,
  type Shaft,
} from "./salonAirModel.ts";
import { SALON_SUN, SALON_WINDOWS, sunPatch } from "./salonLook.ts";
import { CHIPS, DEALER_BUTTON, FELT, chipStacks, dealerButton } from "./salonDetailsModel.ts";
import { SEAT_SOURCE } from "../world/seats.ts";

const shaft = (centreZ: number): Shaft => ({
  sun: SALON_SUN.position,
  wallX: SALON_WINDOWS.wallX,
  centreZ,
  width: SALON_WINDOWS.width,
  sillY: SALON_WINDOWS.sillY,
  litTopY: SALON_WINDOWS.litTopY,
  floorY: 0,
});
const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

test("a shaft's far end lands exactly on its window's sun patch", () => {
  for (const z of SALON_WINDOWS.centresZ) {
    const patch = sunPatch(z);
    const corners = [[0, 0], [0, 1], [1, 1], [1, 0]] as const;
    corners.forEach(([up, across], i) => {
      const p = shaftPoint(shaft(z), up, across, 1);
      assert.ok(near(p.x, patch[i][0]) && near(p.z, patch[i][1]) && near(p.y, 0), `corner ${i} of window at z ${z}`);
    });
  }
});

test("motes start on the lit glass and fall into the room with the light", () => {
  const s = shaft(SALON_WINDOWS.centresZ[0]);
  const onGlass = shaftPoint(s, 0.5, 0.5, 0);
  assert.equal(onGlass.x, SALON_WINDOWS.wallX);
  const further = shaftPoint(s, 0.5, 0.5, 0.5);
  assert.ok(further.x > onGlass.x && further.y < onGlass.y, "into the hall and down");
});

test("each window has its own fixed motes, all inside the shaft", () => {
  const a = motesFor(0);
  assert.equal(a.length, MOTES.perWindow);
  assert.deepEqual(a, motesFor(0));
  assert.notDeepEqual(a, motesFor(1));
  for (const m of a) {
    assert.ok(m.up >= 0 && m.up <= 1 && m.across > 0 && m.across < 1);
    assert.ok(m.along >= MOTES.alongMin && m.along <= MOTES.alongMax);
    assert.ok(m.periodS >= MOTES.minPeriodS && m.periodS <= MOTES.maxPeriodS);
  }
});

test("a drifting mote stays close to its place in the light, above the floor, and keeps glowing", () => {
  const s = shaft(SALON_WINDOWS.centresZ[1]);
  for (const m of motesFor(1)) {
    const home = shaftPoint(s, m.up, m.across, m.along);
    for (const t of [0, 1.3, 4.7, 12.1, 60]) {
      const p = moteAt(s, m, t);
      assert.ok(Math.hypot(p.x - home.x, p.y - home.y, p.z - home.z) <= MOTES.sway + MOTES.bob + 1e-9);
      assert.ok(p.y > 0.05, "never sinks into the floor");
      assert.ok(p.glow >= MOTES.dimmest - 1e-9 && p.glow <= MOTES.brightest + 1e-9);
    }
  }
});

const tables = SEAT_SOURCE.tables.map((t) => ({ id: t.id, x: t.center[0], z: t.center[1], seatAnglesDeg: t.seat_angles_deg }));
const flat = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

test("coupes stand on the felt beside every other seat, clear of chips, button and the gold line", () => {
  for (const t of tables) {
    const coupes = tableCoupes(t);
    assert.equal(coupes.length, Math.ceil(t.seatAnglesDeg.length / 2));
    for (const c of coupes) {
      assert.equal(c.y, FELT_TOP_Y);
      assert.ok(flat(c, t) + COUPE.footRadius < FELT.radius - 0.02, "inside the gold line");
      for (const chip of chipStacks(t)) assert.ok(flat(c, chip) > COUPE.footRadius + CHIPS.radius, "not on a chip stack");
      assert.ok(flat(c, dealerButton(t)) > COUPE.footRadius + DEALER_BUTTON.radius, "not on the dealer button");
    }
  }
});

test("the coupe profile rises from the foot to the rim, and the wine sits inside the bowl", () => {
  const ys = COUPE.profile.map(([, y]) => y);
  assert.deepEqual([...ys].sort((a, b) => a - b), ys);
  const rim = Math.max(...COUPE.profile.map(([r]) => r));
  assert.ok(COUPE.wineRadius < rim && COUPE.wineY < ys[ys.length - 1]);
});

test("the alcove bottle and its coupes stay on the felt and clear of the cards and each other", () => {
  const t = { x: 5.3, z: 1.6 };
  const { bottle, coupes } = alcoveChampagne(t);
  const cardsHalfWidth = (5 * 0.07 + 4 * 0.015) / 2;
  assert.ok(Math.abs(bottle.x - t.x) - BOTTLE.radius > cardsHalfWidth, "clear of the community cards");
  for (const c of coupes) {
    assert.ok(flat(c, t) + COUPE.footRadius < FELT.radius - 0.02);
    assert.ok(flat(c, bottle) > COUPE.footRadius + BOTTLE.radius + 0.02);
  }
  assert.ok(flat(coupes[0], coupes[1]) > 2 * COUPE.footRadius);
});
