import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { SALON_CAST, shortestAngleDelta, stepNpcYaw } from "./npcTurn.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

test("shortestAngleDelta always chooses the shortest arc across the pi boundary", () => {
  const d = shortestAngleDelta(Math.PI - 0.1, -Math.PI + 0.1);
  assert.ok(Math.abs(d - 0.2) < 1e-6);
  const d2 = shortestAngleDelta(-Math.PI + 0.1, Math.PI - 0.1);
  assert.ok(Math.abs(d2 + 0.2) < 1e-6);
});

test("stepNpcYaw converges smoothly without overshooting", () => {
  let yaw = 0;
  for (let i = 0; i < 30; i++) yaw = stepNpcYaw(yaw, 1.5, 0.05, 3.0);
  assert.ok(Math.abs(yaw - 1.5) < 1e-6);
});

test("SALON_CAST characters never overlap any OpenPlayers player seat", () => {
  const seats = JSON.parse(readFileSync(join(ROOT, "shared/contracts/venues/openpoker_seats.json"), "utf8"));
  const r = seats.chair_radius as number;
  for (const npc of SALON_CAST) {
    assert.ok(npc.lines.length >= 2, `${npc.id} should have rich dialogue lines`);
    for (const table of seats.tables as { id: string; center: [number, number]; seat_angles_deg: number[] }[]) {
      const [cx, cz] = table.center;
      for (const deg of table.seat_angles_deg) {
        const rad = (deg * Math.PI) / 180;
        const sx = cx + r * Math.cos(rad);
        const sz = cz - r * Math.sin(rad);
        const dist = Math.hypot(npc.spot[0] - sx, npc.spot[1] - sz);
        assert.ok(dist >= 0.85, `${npc.id} too close (${dist.toFixed(2)}m) to ${table.id} seat ${deg} deg`);
      }
    }
  }
});
