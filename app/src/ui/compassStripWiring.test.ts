// Run from app/: node --test src/ui/compassStripWiring.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Source-level guards (.tsx cannot run under node --test). Behaviour: app/e2e/compass-strip.spec.ts.
const read = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
/** The declarations of one CSS rule, by its exact selector. */
const rule = (css: string, selector: string) => {
  const found = new RegExp(`(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`).exec(css);
  assert.ok(found, `rule ${selector} present`);
  return found[1];
};

test("the strip is mounted only while exploring the plaza: not on arrival, behind the gate, in a house or the salon", () => {
  const app = read("App.tsx");
  assert.match(app, /<CompassStrip markers=\{markers\} quest=\{quest\} show=\{entered && exploring && place\.kind === "plaza"\} \/>/);
  const strip = read("ui/CompassStrip.tsx");
  assert.match(strip, /return show \? <Strip markers=\{markers\} destination=\{questDestination\(quest\)\} \/> : null;/, "hidden means unmounted and unsubscribed");
});

test("the pose re-renders the strip alone: the shell never subscribes to it", () => {
  assert.doesNotMatch(read("App.tsx"), /playerPose|poseStore"/);
  assert.match(read("ui/CompassStrip.tsx"), /useSyncExternalStore\(playerPose\.subscribe, playerPose\.get\)/);
});

test("the strip is one described image with nothing to focus", () => {
  const strip = read("ui/CompassStrip.tsx");
  assert.match(strip, /role="img" aria-label=\{spoken\}/);
  assert.match(strip, /const spoken = useSpoken\(view\.spoken\);/, "the label is the throttled line");
  assert.match(strip, /spokenWaitMs\(changedAt\.current, performance\.now\(\)\)/);
  assert.doesNotMatch(strip, /<button|<a\s|<input|<select|<textarea|tabIndex|onClick|contentEditable/);
  assert.equal((strip.match(/aria-hidden="true"/g) ?? []).length, 2, "the band and the caption are drawn, not read");
});

test("the strip measures and words things as the guide does", () => {
  const strip = read("ui/CompassStrip.tsx");
  assert.match(strip, /import \{ HERE_M, whereFrom, wind \} from "\.\.\/world\/bearing";/);
  assert.match(strip, /const TOOLS: CompassTools = \{ distanceTo: distanceToMarker, whereFrom, wind, hereM: HERE_M \};/);
  assert.match(read("ui/GuidePanel.tsx"), /distanceTo: distanceToMarker, whereFrom/);
});

test("the model stays node-testable: it imports types only", () => {
  const imports = read("world/compass.ts").split("\n").filter((line) => /^import\b/.test(line));
  assert.ok(imports.length > 0);
  assert.ok(imports.every((line) => /^import type /.test(line)), imports.join("\n"));
});

test("a translucent dark band with light type, and no stacking order among the HUD", () => {
  const css = read("ui/CompassStrip.css");
  const root = rule(css, ".compass");
  assert.match(root, /--compass-band: rgba\(32, 22, 30, 0\.78\);/);
  assert.match(root, /--compass-ink: #fff4dc;/);
  assert.match(root, /pointer-events: none;/, "clicks and drags pass through to the world");
  assert.doesNotMatch(root, /z-index|transform/, "no stacking context: the menu's panels must draw over it");
  assert.match(rule(css, ".compass__band"), /isolation: isolate;/, "its inner layers are ordered inside the band only");
});

test("no easing under reduced motion, by the setting or the OS preference", () => {
  const css = read("ui/CompassStrip.css");
  assert.match(css, /\.compass__mark,\n\.compass__pip \{[^}]*transition: left 110ms linear;/);
  assert.match(css, /:root\[data-reduced-motion="true"\] \.compass__mark,\n:root\[data-reduced-motion="true"\] \.compass__pip \{\n  transition: none;/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\n  :root:not\(\[data-reduced-motion="false"\]\) \.compass__mark,/);
});

test("on narrow screens the strip steps aside for what shares its slot", () => {
  const css = read("ui/CompassStrip.css");
  assert.match(css, /@media \(max-width: 999px\) \{[^@]*\.app:has\(\.app__menu\[aria-expanded="true"\]\) \.compass,\n  \.app:has\(\.app__side \.panel\) \.compass,\n  \.app:has\(\.hud__notice\) \.compass \{\n    display: none;/);
  assert.match(css, /\n\.app:has\(\.hud__quest\.is-collapsed\):has\(\.hud__notice\) \.compass \{\n  display: none;/, "a collapsed quest card puts the story under the top row at any width");
  assert.match(read("ui/Hud.tsx"), /"hud__quest is-collapsed"/);
  assert.match(read("ui/SideMenu.tsx"), /className="app__account app__menu" aria-expanded=\{open\}/);
  assert.match(read("ui/Hud.tsx"), /className="hud__notice"/);
  assert.match(read("ui/NameChip.tsx"), /className="name-chip"/);
});
