// World label wiring: source-level checks that an in-world label is only ever something to read.
// It stacks under the HUD and takes no pointer events (labelPlacement.ts LABEL_LAYER_CSS); the
// behaviour is covered by e2e/phone-menu.spec.ts. Run from app/: node --test src/scene/worldLabelWiring.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const SRC = new URL("../", import.meta.url);
const source = (path: string) => readFileSync(new URL(path, SRC), "utf8");
const files = (extension: string) =>
  (readdirSync(SRC, { recursive: true }) as string[]).filter((path) => path.endsWith(extension) && !path.endsWith(`.test${extension}`));

test("WorldLabel puts every label in the shared layer, never straight into the canvas wrapper", () => {
  const label = source("scene/WorldLabel.tsx");
  assert.match(label, /const layer = labelLayerOf\(target\);\s+layer\.appendChild\(el\);/);
  assert.match(label, /if \(layer\.childElementCount === 0\) layer\.remove\(\);/, "an emptied layer is removed with its last label");
  assert.doesNotMatch(label, /target\.appendChild\(el\)/, "a label hung off the wrapper would stack over the HUD");
  assert.match(label, /layer\.setAttribute\(LABEL_LAYER_ATTRIBUTE, ""\);/);
  assert.match(label, /layer\.style\.cssText = LABEL_LAYER_CSS;/);
  assert.doesNotMatch(label, /pointer-?events/i, "the layer's rule is the only one: no wrapper overrides it");
});

test("no label has a handler of its own: nothing inside a WorldLabel listens for the pointer", () => {
  const users = files(".tsx").filter((path) => /<WorldLabel\b/.test(source(path)));
  assert.ok(users.length >= 4, `door, venue, room and bubble labels (found ${users.join(", ")})`);
  for (const path of users) {
    const blocks = source(path).match(/<WorldLabel\b[\s\S]*?<\/WorldLabel>/g) ?? [];
    assert.ok(blocks.length > 0, `${path}: a WorldLabel with children`);
    for (const block of blocks) assert.doesNotMatch(block, /\bon[A-Z]\w*=/, `${path}: a label is read, not pressed`);
  }
});

test("a door is entered through its 3D mesh, so the label over it needs no click", () => {
  for (const path of ["scene/HouseDoors.tsx", "scene/OpenPokerScene.tsx"]) {
    const scene = source(path);
    assert.match(scene, /<mesh\b[^>]*\bonClick=/, `${path}: the door's click target is a mesh`);
    assert.match(scene, /isDeliberateClick\(e\.delta\)/, `${path}: a look-drag over the door is not a click`);
  }
});

test("no stylesheet gives a label its pointer events back", () => {
  for (const path of files(".css")) {
    for (const rule of source(path).match(/[^{}]*\{[^{}]*\}/g) ?? []) {
      if (!/\.(door-label|chat-bubble)\b/.test(rule.split("{")[0])) continue;
      for (const [, value] of rule.matchAll(/pointer-events:\s*([a-z-]+)/g)) assert.equal(value, "none", `${path}: ${rule.split("{")[0].trim()}`);
    }
  }
});

test("useNearFade writes the fade through nearFadeStyle, so opacity 0 always comes with visibility: hidden", () => {
  const hook = source("scene/useNearFade.ts");
  assert.match(hook, /nearFadeStyle\(opacity\)/);
  assert.doesNotMatch(hook, /style\.visibility = opacity/, "the hidden rule lives in nearFade.ts only");
});

test("every faded label goes through useNearFade on the label's own element", () => {
  for (const path of ["scene/HouseDoors.tsx", "scene/OpenPokerScene.tsx"]) {
    const scene = source(path);
    const faded = [...scene.matchAll(/const (\w+) = useNearFade</g)].map((m) => m[1]);
    assert.ok(faded.length > 0, `${path} fades at least one label`);
    for (const ref of faded) assert.match(scene, new RegExp(`<div ref=\\{${ref}\\} className="door-label"`), `${path}: ${ref} is on a .door-label`);
  }
});
