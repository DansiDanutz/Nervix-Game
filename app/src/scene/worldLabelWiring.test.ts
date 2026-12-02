// World label wiring: source-level checks that a label is pressable only where its own content shows.
// The maths is covered by labelPlacement.test.ts and nearFade.test.ts, the behaviour by e2e/phone-menu.spec.ts.
// Run from app/: node --test src/scene/worldLabelWiring.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const rule = (css: string, selector: string) => css.match(new RegExp(`(^|\\n)${selector.replace(".", "\\.")} \\{[^}]*\\}`))?.[0] ?? "";

test("WorldLabel builds both wrappers from the pointer-transparent styles", () => {
  const label = source("./WorldLabel.tsx");
  assert.match(label, /el\.style\.cssText = LABEL_WRAPPER_CSS;/);
  assert.match(label, /<div style=\{labelInnerStyle\(center\)\}>\{children\}<\/div>/);
  assert.doesNotMatch(label, /cssText = "/, "no second, hand-written wrapper style");
});

test("useNearFade writes the fade through nearFadeStyle, so opacity 0 always comes with visibility: hidden", () => {
  const hook = source("./useNearFade.ts");
  assert.match(hook, /nearFadeStyle\(opacity\)/);
  assert.doesNotMatch(hook, /style\.visibility = opacity/, "the hidden rule lives in nearFade.ts only");
});

test("a shown door label takes the pointer itself, and a speech bubble never does", () => {
  // The wrappers pass nothing down (pointer-events inherits), so each kind of label states its own.
  assert.match(rule(source("../styles.css"), ".door-label"), /\bpointer-events: auto;/);
  assert.match(rule(source("../world3d/ChatBubbles.css"), ".chat-bubble"), /\bpointer-events: none;/);
});

test("every faded label goes through useNearFade on the label's own element", () => {
  for (const path of ["./HouseDoors.tsx", "./OpenPokerScene.tsx"]) {
    const scene = source(path);
    const faded = [...scene.matchAll(/const (\w+) = useNearFade</g)].map((m) => m[1]);
    assert.ok(faded.length > 0, `${path} fades at least one label`);
    for (const ref of faded) assert.match(scene, new RegExp(`<div ref=\\{${ref}\\} className="door-label"`), `${path}: ${ref} is on a .door-label`);
  }
});
