// E1: CityScene and the /manifest.json fallback are retired. These are file and import guards only
// (.tsx cannot run under node --test). The behaviour of a district without an arrival square (an
// error alert over a dark room, no legacy fetches) is covered by e2e/arrival-missing.spec.ts.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("..", import.meta.url));
const SELF = fileURLToPath(import.meta.url);
const read = (rel: string) => readFileSync(join(SRC, rel), "utf8");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) && path !== SELF ? [path] : [];
  });
}

test("CityScene, its placement offsets and the runtime legacy dressing are deleted", () => {
  for (const rel of ["scene/CityScene.tsx", "scene/placement.ts", "scene/PlazaDressing.tsx", "scene/SetDressing.tsx"]) {
    assert.equal(existsSync(join(SRC, rel)), false, `${rel} still exists`);
  }
});

test("no client source imports CityScene or fetches the global /manifest.json", () => {
  for (const file of sourceFiles(SRC)) {
    const text = readFileSync(file, "utf8");
    assert.doesNotMatch(text, /from "[./]*\/?(scene\/)?CityScene"/, `${file} imports CityScene`);
    assert.doesNotMatch(text, /["'`]\/manifest\.json["'`]/, `${file} reads the global /manifest.json`);
  }
});

test("Marker lives in scene/marker.ts and every consumer imports it from there", () => {
  assert.match(read("scene/marker.ts"), /export interface Marker\b/);
  for (const rel of ["App.tsx", "input/useShellKeys.ts", "player/PlayerController.tsx", "ui/GuidePanel.tsx", "ui/Hud.tsx", "scene/SceneView.tsx"]) {
    assert.match(read(rel), /import type \{ Marker \} from "\.{1,2}\/(scene\/)?marker"/, `${rel} imports Marker from scene/marker`);
  }
});
