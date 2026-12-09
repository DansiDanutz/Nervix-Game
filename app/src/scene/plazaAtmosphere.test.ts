import assert from "node:assert/strict";
import test from "node:test";
import { atmosphereStyle, buildPlazaParticles } from "./plazaAtmosphere.ts";

test("buildPlazaParticles is deterministic and keeps the arrival spawn camera clear", () => {
  const a = buildPlazaParticles(72, 42);
  const b = buildPlazaParticles(72, 42);
  assert.deepEqual(a.basePositions, b.basePositions);
  assert.equal(a.count, 72);
  for (let i = 0; i < a.count; i++) {
    const x = a.basePositions[i * 3];
    const y = a.basePositions[i * 3 + 1];
    assert.ok(x <= 16.01, `particle x=${x} should stay clear of spawn camera`);
    assert.ok(y >= 0.7 && y <= 5.11, `particle y=${y} out of plaza height band`);
  }
});

test("atmosphereStyle is subtle at Golden Hour and luminous at Festival Night", () => {
  const day = atmosphereStyle("golden");
  const night = atmosphereStyle("night");
  assert.ok(day.opacity < 0.3);
  assert.ok(night.opacity > day.opacity);
  assert.ok(night.size > day.size);
  assert.equal(night.color, "#FFBE55");
});
