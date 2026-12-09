import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("..", import.meta.url));
const read = (...parts: string[]) => readFileSync(join(SRC, ...parts), "utf8");

test("districtMoodPanel is registered in sidePanels and wires districtMoodStore.toggle", () => {
  const panel = read("features", "districtMoodPanel.tsx");
  const side = read("features", "sidePanels.tsx");
  assert.match(panel, /id:\s*"district-mood"/);
  assert.match(panel, /order:\s*42\b/);
  assert.match(panel, /districtMoodStore\.toggle\(\)/);
  assert.match(panel, /aria-pressed=\{mood === "night"\}/);
  assert.match(panel, /Festival night \(N\)/);
  assert.match(panel, /Golden hour \(N\)/);
  assert.match(side, /import \{ districtMoodPanel \} from "\.\/districtMoodPanel";/);
  assert.match(side, /register\([^)]*districtMoodPanel\)/);
});
