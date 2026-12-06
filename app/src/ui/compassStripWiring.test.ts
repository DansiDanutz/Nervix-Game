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

test("on the phone layout the strip sits under the Menu button, and on the narrowest phones it is one line", () => {
  const css = read("ui/CompassStrip.css");
  // Placed from the Menu button's named place (styles.css), with or without the name chip, which is pinned beside the button.
  assert.match(css, /@media \(max-width: 900px\), \(pointer: coarse\) and \(max-width: 999px\) \{\n  \.app \.compass,\n  \.app:not\(:has\(\.name-chip\)\) \.compass \{\n    top: calc\(var\(--menu-top\) \+ var\(--menu-height\) \+ 8px\);/);
  assert.match(read("styles.css"), /--menu-top: calc\(env\(safe-area-inset-top, 0px\) \+ 108px\);\s*--menu-height: 44px;/);
  assert.match(read("ui/NameChip.css"), /@media \(max-width: 900px\), \(pointer: coarse\) \{\n  \.name-chip \{\n    position: fixed;\n    top: var\(--menu-top\);/);
  // Up to 375px wide the Menu button is 50px lower: the strip is one 40px row, so it ends by 256px on a 640px screen.
  // The caption is drawn there too (it used to be left out), beside the band in the same row, never under it.
  const narrow = css.slice(css.indexOf("@media (max-width: 375px) {"), css.indexOf("@media (max-height: 500px)"));
  assert.match(narrow, /^@media \(max-width: 375px\) \{\n  \.compass \{\n    flex-direction: row;\n    align-items: stretch;/);
  assert.match(narrow, /\.compass__band \{\n    flex: 1 1 0;\n    min-width: 0;/);
  assert.match(narrow, /\.compass__caption \{\n    flex: none;/);
  assert.doesNotMatch(narrow, /\.compass__(caption|words|where) \{[^}]*display: none/, "the caption and its distance are not left out");
  assert.doesNotMatch(narrow, /font-size/, "the caption keeps its 11px type");
  assert.match(rule(css, ".compass__caption"), /font-size: 11px;/);
  assert.match(narrow, /\.compass__between \{\n    display: none;/, "two lines: the separator gives way, the words do not");
  assert.match(rule(css, ".compass__band"), /height: 40px;/);
  const menuTopNarrow = Number(/@media \(max-width: 375px\) \{\s*:root \{\s*--menu-top: calc\(env\(safe-area-inset-top, 0px\) \+ (\d+)px\);/.exec(read("styles.css"))?.[1]);
  assert.ok(menuTopNarrow + 44 + 8 + 40 <= 640 * 0.4, `the strip ends at ${menuTopNarrow + 92}px`);
  // The rule comes after the strip's and the caption's own, or those would win.
  assert.ok(css.indexOf("@media (max-width: 375px) {\n  .compass {") > css.indexOf("\n.compass__caption {"));
  // The words shorten at the same width (world/compass.ts), and the distance is never left out.
  assert.match(read("world/compass.ts"), /export const COMPACT_CAPTION_MAX_PX = 375;/);
  // A phone on its side: the band alone, in the top row between the wordmark and the Seals pill, clear of the chat field and the pad.
  assert.match(css, /\(max-height: 500px\) and \(min-width: 560px\) and \(max-width: 999px\) and \(pointer: coarse\) \{\n  \.app \.compass,\n  \.app:not\(:has\(\.name-chip\)\) \.compass \{\n    top: calc\(env\(safe-area-inset-top, 0px\) \+ 16px\);\n    left: 286px;\n    right: calc\(max\(16px, env\(safe-area-inset-right\)\) \+ 88px \+ 12px\);\n  \}\n  \.compass__caption \{\n    display: none;/);
  // The caption was never the spoken part: the strip's own name says where the destination lies.
  const strip = read("ui/CompassStrip.tsx");
  assert.match(strip, /className="compass" role="img" aria-label=\{spoken\}/);
  assert.match(strip, /<p className="compass__caption" aria-hidden="true"/);
  assert.match(strip, /const caption = wanted \? compassCaption\(wanted\.name, wanted\.where, viewportPx\) : null;/);
  assert.match(strip, /<span className="compass__name">\{caption\.name\}<\/span>\s*<span className="compass__between"> · <\/span>\s*<span className="compass__where">\{caption\.where\}<\/span>/);
  // It steps aside for a landmark's plaque, and on a short screen for the town guide's card.
  assert.match(css, /@media \(max-width: 999px\) \{[^@]*\.app:has\(\.plaque\) \.compass,/);
  assert.match(css, /@media \(max-width: 999px\) and \(max-height: 600px\) \{\n  \.app:has\(\.town-guide\) \.compass \{\n    display: none;/);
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
