// Run from app/: node --test src/ui/guideFinderWiring.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Source-level guards for finding the town guide (.tsx cannot run under node --test).
// The rules: world/guideFinder.test.ts. Behaviour: app/e2e/find-the-guide.spec.ts.
const read = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

test("the scene says where the guide stands only while the figure is mounted", () => {
  const guide = read("scene/TownGuide.tsx");
  // Inside the figure's own group: GPU tier, spot clear and a kit loaded, or nothing is reported.
  assert.match(guide, /const GUIDE_BODY = walkerNode\(TOWN_GUIDE\.id\);/);
  // And only once the body is in the scene: the model may still be loading, or have failed with no fallback.
  assert.match(guide, /const shown = scene\.getObjectByName\(GUIDE_BODY\) !== undefined;/);
  assert.match(guide, /guideSpot\.set\(shown \? spot : null\);/);
  assert.match(guide, /useEffect\(\(\) => \(\) => guideSpot\.set\(null\), \[\]\);/, "cleared when the guide leaves the scene");
  assert.doesNotMatch(guide, /guideSpot\.set\(spot\);/, "never published before the body is seen");
  assert.match(guide, /const spot = useMemo<GuideSpot>\(\(\) => \(\{ x: standing\.path\[0\]\[0\], z: standing\.path\[0\]\[1\] \}\), \[standing\]\);/);
  const voice = guide.slice(guide.indexOf("function GuideVoice("), guide.indexOf("export function TownGuide("));
  assert.match(voice, /guideSpot\.set\(shown \? spot : null\)/, "set by the part that is mounted only with the figure");
  assert.match(guide, /if \(tier !== "gpu" \|\| !placed \|\| \(!heroKit && !kit\)\) return null;/);
  const setters = ["App.tsx", "ui/TownMapPanel.tsx", "ui/CompassStrip.tsx", "ui/GuidePointer.tsx", "shell/useGuidePointer.ts"].map(read).join("\n");
  assert.doesNotMatch(setters, /guideSpot\.set\(/, "nothing else claims a guide is there");
});

test("the map marks the guide from that spot, as a mark and as a real button", () => {
  const panel = read("ui/TownMapPanel.tsx");
  assert.match(panel, /const guide = useSyncExternalStore\(guideSpot\.subscribe, guideSpot\.get\);/);
  assert.match(panel, /townMapView\(\{ plaza, landmarks: LANDMARKS, markers, doors, destination, guide, tourStop \}\)/);
  assert.match(panel, /\{view\.guide && <GuideMark /);
  assert.match(panel, /data-testid="town-map-guide"/);
  assert.match(panel, /<rect className="townmap__guide-pin"/, "a square: not a landmark's circle, and not rotated like a door's diamond");
  assert.match(panel, /\{view\.guide && \(\s*<p className="townmap__people">\s*<button\s+type="button"[^>]*aria-pressed=\{selected === GUIDE_PIP\.id\}/);
  assert.match(panel, /\{GUIDE_NAME\}\s*<\/button>/, "its accessible name is the guide's own name");
  assert.match(panel, /hint: GUIDE_MAP_HINT/);
  assert.match(panel, /data-testid="town-map-guide-key"/, "a legend line says what the square is");
  assert.match(read("world/townGuide.ts"), /export const GUIDE_NAME = "Town guide";/);
  const css = strip(read("ui/TownMapPanel.css"));
  const fill = (selector: string) => new RegExp(`${selector.replace(/[.]/g, "\\.")} \\{[^}]*fill: (#[0-9a-f]{6})`).exec(css)?.[1];
  assert.ok(fill(".townmap__guide-pin"), "the guide's mark has a colour of its own");
  assert.notEqual(fill(".townmap__guide-pin"), fill(".townmap__wedge"), "not the player's red");
  assert.doesNotMatch(/\.townmap__guide-pin \{[^}]*\}/.exec(css)![0], /var\(--(plum|teal)/, "not a landmark's plum or a door's teal");
  assert.match(css, /\.panel \.townmap__place:focus-visible/);
});

test("the strip marks the guide from the same spot, with a mark of its own, and stays one image", () => {
  const stripSrc = read("ui/CompassStrip.tsx");
  assert.match(stripSrc, /const guide = useSyncExternalStore\(guideSpot\.subscribe, guideSpot\.get\);/);
  assert.match(stripSrc, /compassView\(\{ pose, landmarks: LANDMARKS, markers, destination, guide, tourStop, charDeg: labelCharDeg\(trackPx\) \}, TOOLS\)/);
  assert.match(stripSrc, /\{view\.guide && \(\s*<span className="compass__pip compass__pip--guide" data-testid="compass-guide"/);
  assert.match(stripSrc, /\{view\.guide\.labelled && <span className="compass__label">\{view\.guide\.label\}<\/span>\}/);
  // The strip's own rule is untouched: mounted only while exploring the plaza (compassStripWiring.test.ts).
  assert.match(stripSrc, /return show \? <Strip markers=\{markers\} destination=\{questDestination\(quest\)\} \/> : null;/);
  assert.doesNotMatch(stripSrc, /<button|tabIndex|onClick/);
  const css = strip(read("ui/CompassStrip.css"));
  const dot = /\.compass__pip--guide \.compass__dot \{([^}]*)\}/.exec(css)?.[1] ?? "";
  assert.match(dot, /border-radius: 50%;/, "round: the landmarks' pips are diamonds");
  assert.match(dot, /transform: none;/);
  assert.match(css, /\.compass__pip--guide \{[^}]*color: #[0-9a-f]{6};/);
});

test("the pointer is asked for by the shell in one call, and never before the player explores", () => {
  const app = read("App.tsx");
  assert.match(app, /useGuidePointer\(\{ exploring: entered && exploring, atPlaza: place\.kind === "plaza", busy: questFlow\.canRecover \|\| plaque\.open !== null \|\| photo\.on \|\| table\.locked \}\);/);
  assert.match(app, /\{entered && place\.kind === "plaza" && <GuidePointer \/>\}/);
  assert.match(app, /if \(!exploring && Math\.hypot\(x - spawn\.x, z - spawn\.z\) > EXPLORE_DISTANCE\) setExploring\(true\);/, "exploring starts with the first steps");
  const hook = read("shell/useGuidePointer.ts");
  assert.match(hook, /const now = \{ exploring, atPlaza, guideInScene: spot !== null, memory, busy \};/);
  assert.match(hook, /if \(pointerDue\(\{ \.\.\.now, panelOpen: escapeLayers\.hasOpen\(\) \}\)\) \{\s*pointerShowing\.set\(true\);\s*setMemory\(\(m\) => remember\(m, \{ pointed: true \}\)\);/, "shown and remembered together");
  assert.match(hook, /pointerStays\(\{ atPlaza, busy, met: memory\.met \}\)/);
  assert.match(hook, /GUIDE_POINTER_MS/);
  assert.equal(hook.match(/pointerShowing\.set\(true\)/g)?.length, 1, "shown from one place");
});

test("what is remembered is kept in this browser under the model's key, and a refused storage is quiet", () => {
  const hook = read("shell/useGuidePointer.ts");
  assert.match(hook, /readGuideMemory\(/);
  assert.match(hook, /writeGuideMemory\(/);
  assert.equal(hook.match(/GUIDE_FINDER_STORAGE_KEY/g)?.length, 3, "imported, read and written");
  assert.doesNotMatch(hook, /["']nervix\./, "the key is the model's, never spelled here");
  assert.ok((hook.match(/\} catch \{/g) ?? []).length >= 2, "reading and writing both survive blocked site data");
  assert.doesNotMatch(hook, /\balert\(|\bconfirm\(|console\./);
  // Meeting the guide is remembered from the guide's own store.
  assert.match(hook, /townGuide\.subscribe/);
  assert.match(hook, /townGuide\.get\(\)\.visits > 0/);
  // Nothing else is identity or state the server owns.
  assert.doesNotMatch(hook, /api\.|fetch\(/);
});

test("the line is real text in a polite status region that is always in the page", () => {
  const pointer = read("ui/GuidePointer.tsx");
  assert.match(pointer, /<div className="guide-pointer" role="status" data-testid="guide-pointer">/);
  assert.match(pointer, /useSyncExternalStore\(pointerShowing\.subscribe, pointerShowing\.get\)/);
  assert.match(pointer, /\{showing && \(/, "the region is empty until the line arrives in it");
  assert.match(pointer, /segmentsOf\(touch \? GUIDE_POINTER_TOUCH_LINE : GUIDE_POINTER_LINE\)/, "the key is a <kbd>, as on the guide's card");
  assert.doesNotMatch(pointer, /aria-hidden|dangerouslySetInnerHTML|aria-live="assertive"|role="alert"|<button|onClick/);
  assert.doesNotMatch(pointer, /announcer\./, "the region reads it: it is not said twice");
});

test("the line fits a phone, takes no pointer, and gives way to an open panel", () => {
  const css = strip(read("ui/GuidePointer.css"));
  const region = /\.guide-pointer \{([^}]*)\}/.exec(css)?.[1] ?? "";
  assert.match(region, /max-width: min\(\d+px, calc\(100vw - 32px\)\);/);
  assert.match(region, /pointer-events: none;/);
  assert.doesNotMatch(region, /background|padding|border|box-shadow/, "the region itself draws nothing");
  assert.match(/\.guide-pointer__text \{([^}]*)\}/.exec(css)?.[1] ?? "", /overflow-wrap: anywhere;/);
  assert.match(css, /\.app:has\(\.app__side \.panel\) \.guide-pointer__text,\s*\.app:has\(\.app__menu\[aria-expanded="true"\]\) \.guide-pointer__text \{\s*display: none;/);
  assert.match(css, /\.app\.is-postcard \.guide-pointer \{\s*display: none;/);
  // It sits above the journal notice's slot, at both of that slot's heights.
  const journal = read("ui/JournalPanel.css");
  assert.match(journal, /\.journal-notice \{[^}]*\bbottom: 180px;/);
  assert.match(journal, /@media \(min-width: 1000px\) \{[^}]*\.journal-notice \{\s*bottom: 108px;/);
  assert.match(region, /bottom: 226px;/);
  assert.match(css, /@media \(min-width: 1000px\) \{\s*\.guide-pointer \{\s*bottom: 154px;/);
  // Its one animation is stilled under reduced motion by the page-wide rule.
  assert.match(css, /animation: guide-pointer-in/);
  assert.match(read("ui/LiveRegion.css"), /:root\[data-reduced-motion="true"\] \*,[^{]*\{\s*animation-duration: 0\.01ms !important;/);
});

test("no merchant is named, and nothing here makes a sound", () => {
  for (const file of ["world/guideFinder.ts", "shell/useGuidePointer.ts", "ui/GuidePointer.tsx"]) {
    assert.doesNotMatch(read(file), /OpenPlayers|Test Builder/, file);
    assert.doesNotMatch(read(file), /new Audio\(|AudioContext|<audio\b|\.mp3|\.ogg|\.wav/, file);
  }
});
