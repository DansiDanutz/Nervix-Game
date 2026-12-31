// Town guide wiring: source-level checks. The behaviour is covered by townGuide.test.ts,
// scene/townGuideSpot.test.ts and e2e/town-guide.spec.ts.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("the guide is drawn as a member of the cast, on the GPU tier only, and only where the spot is clear", () => {
  const guide = source("../scene/TownGuide.tsx");
  assert.match(guide, /<CastMember plan=\{plan\} heroKit=\{heroKit\} kit=\{kit\} \/>/, "the pedestrians' own figure: no new asset");
  assert.match(guide, /if \(tier !== "gpu" \|\| !placed \|\| \(!heroKit && !kit\)\) return null;/);
  assert.match(guide, /standing = TOWN_GUIDE \}/, "the live square's own guide unless a view names another spot");
  assert.match(guide, /clearWalkers\(\[standing\], plaza\.obstacles, plaza\.bounds\)/);
  assert.doesNotMatch(guide, /useGLTF|\.glb|\.png|\.jpg|\.webp/, "no asset of its own");
  assert.match(source("../scene/SceneView.tsx"), /<Pedestrians plaza=\{plaza\} \/>\s*<TownGuide plaza=\{plaza\} \/>/);
});

test("the guide measures to the player of its own canvas and writes the shared store through one place", () => {
  const guide = source("../scene/TownGuide.tsx");
  assert.match(guide, /getObjectByName\(PLAYER_NODE\)/, "never a stale store position");
  assert.match(guide, /tellGuide\(stepGuide\(townGuide\.get\(\), \{ distanceM, errand: questErrand\.get\(\) \}\)\)/);
  assert.match(guide, /tellGuide\(stepGuide\(townGuide\.get\(\), NOBODY\)\)/, "leaving the square puts the tip away");
  assert.match(guide, /<SpeechBubble name=\{GUIDE_NAME\} text=\{greetingFor\(visits\)\} data-testid="town-guide-bubble" \/>/);
  assert.doesNotMatch(guide, /announcer/, "the scene does not announce by itself");
});

test("every new tip is announced once, at one call site, the way townsfolk captions are", () => {
  const tell = source("./tellTownGuide.ts");
  assert.equal(tell.match(/announcer\.announce\(/g)?.length, 1);
  assert.match(tell, /const said = guideAnnouncement\(prev, next\);\s*if \(said\) announcer\.announce\(said\);/);
  assert.match(tell, /tellGuide\(nextGuideTip\(townGuide\.get\(\), questErrand\.get\(\)\)\)/);
  for (const path of ["../scene/TownGuide.tsx", "../ui/TownGuideCard.tsx", "../input/useShellKeys.ts"]) {
    assert.doesNotMatch(source(path), /announcer\.announce\(/, path);
  }
});

test("the card shows the tip with its keys as <kbd>, and a real button for the next tip", () => {
  const card = source("../ui/TownGuideCard.tsx");
  assert.match(card, /useSyncExternalStore\(townGuide\.subscribe, townGuide\.get\)/);
  assert.match(card, /if \(!tip\) return null;/, "nothing is drawn until the player walks up: the first frame is untouched");
  assert.match(card, /segmentsOf\(tip\.text\)/);
  assert.match(card, /<kbd key=\{i\}>/);
  assert.match(card, /<button type="button" className="town-guide__next" data-testid="town-guide-next" onClick=\{askNextTip\}>/);
  assert.match(card, /data-testid="town-guide-card" data-tip=\{tip\.id\}/);
  // The live region reads the tip (tellTownGuide.ts); the card is not a second live region.
  assert.doesNotMatch(card, /aria-live|role="status"|role="alert"/);
  assert.match(source("../App.tsx"), /\{entered && place\.kind === "plaza" && <TownGuideCard \/>\}/);
});

test("E asks for the next tip, read from the store when the key goes down", () => {
  const keys = source("../input/useShellKeys.ts");
  assert.match(keys, /guideTalking: townGuide\.get\(\)\.talking/);
  assert.match(keys, /action === "next-tip"\) askNextTip\(\)/);
});

test("the card fits a phone, wraps its words and is hidden in photo mode", () => {
  const css = source("../ui/TownGuideCard.css");
  const rule = css.match(/\.town-guide \{[^}]*\}/)?.[0] ?? "";
  assert.match(rule, /\bmax-width: min\(\d+px, calc\(100vw - 32px\)\);/);
  assert.match(rule, /\boverflow-wrap: anywhere;/);
  assert.match(css, /@media \(pointer: coarse\)[^}]*\{\s*\.town-guide__next \{\s*min-height: 44px;/);
  assert.match(source("../ui/PostcardMode.css"), /\.app\.is-postcard \.town-guide,/);
});

test("on a short phone and on a phone on its side the card keeps to the side sheet's room", () => {
  const css = source("../ui/TownGuideCard.css");
  // Shorter than the card is tall between the Menu button and the chat field: it scrolls inside itself, so it takes the pointer.
  assert.match(css, /@media \(max-width: 900px\) and \(max-height: 600px\), \(pointer: coarse\) and \(max-height: 600px\) \{\n  \.town-guide,\n  \.app:has\(\.journal-notice__text\) \.town-guide \{\n    bottom: calc\(var\(--sheet-bottom\) \+ 8px\);\n    max-height: calc\(100dvh - var\(--sheet-top\) - var\(--sheet-bottom\) - 16px\);\n    overflow-y: auto;\n    overscroll-behavior: contain;\n    pointer-events: auto;/);
  // On its side: between the chat field on the left and the Menu button on the right.
  assert.match(css, /\(max-height: 500px\) and \(min-width: 560px\) and \(pointer: coarse\) \{\n  \.town-guide,\n  \.app:has\(\.journal-notice__text\) \.town-guide \{\n    left: calc\(var\(--sheet-left\) \+ 8px\);\n    right: calc\(var\(--sheet-right\) \+ 8px\);\n    transform: none;/);
  assert.match(source("../styles.css"), /--sheet-left: calc\(16px \+ var\(--chat-width-landscape\)\);\s*--sheet-right: calc\(max\(16px, env\(safe-area-inset-right\)\) \+ 96px\);/);
});

test("the guide is captions only: no audio anywhere", () => {
  for (const path of ["./townGuide.ts", "./tellTownGuide.ts", "../scene/TownGuide.tsx", "../ui/TownGuideCard.tsx"]) {
    assert.doesNotMatch(source(path), /new Audio\(|AudioContext|<audio\b|\.mp3|\.ogg|\.wav/, path);
  }
});

test("the card steps above the journal's notice while that shows, at both of the notice's heights", () => {
  const journal = source("../ui/JournalPanel.css");
  assert.match(journal, /\.journal-notice \{[^}]*\bbottom: 180px;/);
  assert.match(journal, /@media \(min-width: 1000px\) \{[^}]*\.journal-notice \{\s*bottom: 108px;/);
  const css = source("../ui/TownGuideCard.css");
  // The notice is one line, under 40px tall: 180 + 40 and 108 + 40 are both cleared.
  assert.match(css, /\.app:has\(\.journal-notice__text\) \.town-guide \{\s*bottom: 226px;/);
  assert.match(css, /@media \(min-width: 1000px\) \{\s*\.app:has\(\.journal-notice__text\) \.town-guide \{\s*bottom: 154px;/);
});
