// Run from app/: node --test src/ui/townMapWiring.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Source-level guards for the town map (.tsx cannot run under node --test). Behaviour: app/e2e/town-map.spec.ts.
const read = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
const css = () => read("ui/TownMapPanel.css").replace(/\/\*[\s\S]*?\*\//g, "");

test("the map is mounted from the shell only in the square, and is closed whenever it may not show", () => {
  const app = read("App.tsx");
  assert.match(app, /<TownMap show=\{entered && place\.kind === "plaza" && !photo\.on\} plaza=\{plaza\} markers=\{markers\} quest=\{quest\} doors=\{directory\.plazaDoors\} \/>/);
  const panel = read("ui/TownMapPanel.tsx");
  assert.match(panel, /useSyncExternalStore\(townMapOpen\.subscribe, townMapOpen\.get\)/);
  assert.match(panel, /if \(!show\) townMapOpen\.set\(false\);/, "a key pressed behind the gate or a door walked through leaves nothing open");
  assert.match(panel, /return show && open \? <TownMapPanel/, "closed means unmounted");
  assert.doesNotMatch(panel, /localStorage|sessionStorage/, "it never remembers being open");
});

test("nothing of it can be on the first frame: closed at start, opened only by M or its menu entry", () => {
  assert.match(read("world/townMap.ts"), /let open = false;/);
  const setters = ["App.tsx", "ui/TownMapPanel.tsx", "features/townMapPanel.tsx", "input/useShellKeys.ts"].map(read).join("\n");
  assert.deepEqual([...setters.matchAll(/townMapOpen\.(set\(true\)|toggle\(\))/g)].map((m) => m[1]).sort(), ["set(true)", "toggle()"]);
  assert.match(read("input/useShellKeys.ts"), /action === "toggle-map"\) townMapOpen\.toggle\(\)/);
  assert.match(read("features/townMapPanel.tsx"), /onClick=\{\(\) => townMapOpen\.set\(true\)\}/);
  // The panel's styles apply to the panel only.
  const selectors = [...css().matchAll(/(^|[{}])\s*([^{}@]+)\{/g)].map((m) => m[2].trim());
  assert.ok(selectors.length > 5);
  for (const selector of selectors) {
    for (const part of selector.split(",")) assert.match(part.trim(), /^(\.panel )?\.townmap(__[a-z-]+)?\b/, `selector ${part.trim()}`);
  }
});

test("the menu entry is one more registered side panel, shown in the square, and names its key", () => {
  const side = read("features/sidePanels.tsx");
  assert.match(side, /import \{ townMapPanel \} from "\.\/townMapPanel"/);
  assert.match(side, /register\([\s\S]*townMapPanel\)/);
  const feature = read("features/townMapPanel.tsx");
  assert.match(feature, /TOWN_MAP_PANEL_ID = "town-map"/);
  assert.match(feature, /slot: "side", order: 4[1-4],/, "next to the District guide (40)");
  assert.match(feature, />Town map \(M\)<\/button>/);
  assert.match(feature, /className="app__account"/, "the same menu button as every other entry");
  assert.match(feature, /if \(open \|\| place\.kind !== "plaza"\) return null;/);
  assert.match(feature, /entered && <TownMapButton/);
});

test("only the player's dot follows the pose; the map itself is drawn once", () => {
  const panel = read("ui/TownMapPanel.tsx");
  assert.equal((panel.match(/useSyncExternalStore\(playerPose\.subscribe, playerPose\.get\)/g) ?? []).length, 1);
  assert.match(panel, /function PlayerDot\(/);
  const dot = panel.slice(panel.indexOf("function PlayerDot("), panel.indexOf("\n}\n", panel.indexOf("function PlayerDot(")));
  assert.match(dot, /playerPose\.subscribe/, "the subscription lives in the leaf");
  assert.match(dot, /playerMark\(projection, pose\)/);
  assert.match(panel, /useMemo\(\s*\(\) => townMapView\(/);
  assert.doesNotMatch(panel, /requestAnimationFrame|useFrame|setInterval/, "the pose store already keeps to ten a second");
  assert.doesNotMatch(read("App.tsx"), /playerPose|poseStore"/);
});

test("the drawing is one described image, and the places are real buttons beside it", () => {
  const panel = read("ui/TownMapPanel.tsx");
  assert.match(panel, /import "\.\/TownMapPanel\.css";/);
  assert.match(panel, /<section className="panel townmap" aria-labelledby=\{titleId\}/);
  assert.doesNotMatch(panel, /aria-modal|role="dialog"/, "a side panel: walking stays active");
  assert.match(panel, /<h2 id=\{titleId\}[^>]*tabIndex=\{-1\}/);
  assert.match(panel, /<svg[^>]*role="img"[^>]*aria-labelledby=\{`\$\{svgTitleId\} \$\{svgDescId\}`\}/);
  assert.match(panel, /<title id=\{svgTitleId\}>/);
  assert.match(panel, /<desc id=\{svgDescId\}>\{view\.description\}<\/desc>/);
  assert.match(panel, /<button\s+type="button"[^>]*aria-pressed=\{/, "each place is a toggle button in a list");
  assert.match(panel, /role="status"/, "the chosen place's line is announced");
  assert.match(panel, /aria-label="Close map"/);
  assert.match(panel, /title\.current\?\.focus\(/);
  assert.match(panel, /useEscapeLayer\(true, onClose\)/);
  assert.doesNotMatch(panel, /dangerouslySetInnerHTML/);
});

test("names come from the landmark data and the directory, never from the panel", () => {
  for (const file of ["ui/TownMapPanel.tsx", "features/townMapPanel.tsx", "world/townMap.ts"]) {
    const src = read(file);
    assert.doesNotMatch(src, /OpenPlayers|Test Builder/, file);
    for (const name of ["The Café", "The Fountain", "Casino Steps", "West Arch"]) assert.ok(!src.includes(name), `${file}: "${name}" comes from landmarks.ts`);
  }
  const panel = read("ui/TownMapPanel.tsx");
  assert.match(panel, /landmarks: LANDMARKS/);
  assert.match(panel, /questDestination\(quest\)/, "the quest's next place, as the compass strip reads it");
  assert.match(panel, /\{d\.label\}/, "door names are the directory's");
});

test("the styles keep the panel in the column's flow, over the world's labels, and inside a phone's width", () => {
  const sheet = css();
  assert.match(sheet, /:focus-visible/);
  assert.match(sheet, /outline:\s*2px solid/);
  assert.match(sheet, /overflow-wrap:\s*anywhere/);
  assert.match(sheet, /overflow-y:\s*auto/);
  assert.match(sheet, /overscroll-behavior:\s*contain/);
  assert.doesNotMatch(sheet, /position:\s*(fixed|absolute)/);
  assert.match(sheet, /width:\s*min\(\d+px, calc\(100vw - 32px\)\)/, "never wider than the window less the column's margins");
  assert.match(sheet, /\.townmap__svg \{[^}]*width:\s*100%;[^}]*height:\s*auto;/);
  const labelTop = Number(/DEFAULT_Z_RANGE[^=]*= Object\.freeze\(\[(\d+), 0\]\)/.exec(read("scene/WorldLabel.tsx"))?.[1]);
  assert.ok(labelTop > 1000);
  assert.equal(Number(/z-index:\s*(\d+);/.exec(sheet)?.[1]), labelTop + 1);
  assert.doesNotMatch(sheet, /animation|transition/, "nothing moves by itself, so reduced motion needs no rule");
  // On a phone the side column is a scrolling sheet (styles.css): the map is no taller and no wider than it, and nothing
  // is left of the column that hung from the bottom.
  const styles = read("styles.css");
  const phone = /@media \(max-width: 900px\), \(pointer: coarse\) \{[\s\S]*?\n\}\n/.exec(styles)?.[0] ?? "";
  assert.match(phone, /\.app__side > \.panel\.townmap \{\s*max-height: 100%;/);
  assert.match(read("ui/TownMapPanel.tsx"), /closest\("\.townmap"\)\?\.scrollIntoView\(\{ block: "nearest" \}\)/, "opened from an entry further down the sheet, it scrolls into it");
  assert.match(phone, /\.app__side > \.panel\.townmap \{\s*max-width: 100%;/);
  assert.doesNotMatch(sheet, /margin-bottom|max-height:\s*max\(|@media \(max-width/);
  // On a desktop the column scrolls and clips: while the map is open it is as wide as the map.
  assert.match(styles, /@media \(min-width: 901px\) and \(not \(pointer: coarse\)\) \{\s*\.app__side:has\(> \.townmap\) \{\s*width: min\(464px, 100vw\);/);
});
