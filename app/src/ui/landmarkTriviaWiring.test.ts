// Run from app/: node --test src/ui/landmarkTriviaWiring.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Source-level guards (.tsx cannot run under node --test). The words and the daily turn are
// world/landmarkTrivia.test.ts; behaviour in the browser: app/e2e/landmark-plaques.spec.ts and
// app/e2e/town-guide.spec.ts.
const read = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
/** The declarations of one CSS rule, by its exact selector. */
const rule = (css: string, selector: string) => {
  const found = new RegExp(`(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`).exec(css);
  assert.ok(found, `rule ${selector} present`);
  return found[1];
};

test("the plaque card shows the day's fact under the plaque's own words, and before the fountain's wish", () => {
  const ui = read("ui/LandmarkPlaque.tsx");
  assert.match(ui, /import \{ TRIVIA_LABEL, triviaDay, triviaLineFor \} from "\.\.\/world\/landmarkTrivia";/);
  // The day is read once, when the card opens: the fact never changes under the reader at midnight.
  assert.match(ui, /const \[day\] = useState\(\(\) => triviaDay\(new Date\(\)\)\);/);
  assert.match(ui, /const fact = triviaLineFor\(plaque\.id, day\);/);
  assert.match(ui, /\{fact && \(\s*<div className="plaque__trivia" role="note" data-testid="plaque-trivia">\s*<strong className="plaque__trivia-label">\{TRIVIA_LABEL\}<\/strong> \{fact\}\s*<\/div>\s*\)\}/);
  const paragraphs = ui.indexOf("plaque.paragraphs.map(");
  const trivia = ui.indexOf('data-testid="plaque-trivia"');
  const wish = ui.indexOf("<FountainWish />");
  assert.ok(paragraphs > 0 && paragraphs < trivia && trivia < wish, "story, lore, the fact, then the wish");
  // The card's paragraphs stay the story and the lore (e2e/landmark-plaques.spec.ts reads them as such).
  assert.doesNotMatch(ui, /<p[^>]*plaque__trivia/);
});

test("the fact is quiet text on the card: no motion, and room on a phone", () => {
  const css = read("ui/LandmarkPlaque.css");
  const trivia = rule(css, ".plaque__trivia");
  assert.match(trivia, /margin: 0;/);
  assert.match(trivia, /font-size: 13px;/);
  assert.match(rule(css, ".plaque__trivia-label"), /font-weight: 700;/);
  assert.doesNotMatch(css, /transition|animation/);
  // The card already scrolls where a phone is too short for it (landmarkPlaqueWiring.test.ts).
  assert.match(rule(css, ".plaque"), /overflow-y: auto;/);
});

test("on an upright phone the fountain's card keeps its fact and its wish without scrolling", () => {
  const css = read("ui/LandmarkPlaque.css");
  const phone = /\n@media \(max-width: 480px\) \{\n  \.plaque \{([\s\S]*?)\n\}\n/.exec(css)?.[1] ?? "";
  assert.match(phone, /gap: 8px;\s*padding: 12px 14px 14px;/);
  assert.match(phone, /\.plaque__text \{\s*line-height: 1\.4;/);
  assert.match(phone, /\.plaque__trivia \{[^}]*font-size: 12px;\s*line-height: 1\.4;/);
  // The card's own rules stay as landmarkPlaqueWiring.test.ts pins them.
  assert.match(rule(css, ".plaque"), /gap: 10px;/);
  assert.match(rule(css, ".plaque__text"), /line-height: 1\.55;/);
});

test("on an upright phone a wish's reply takes the fact's room, so the card still shows whole", () => {
  // The phone card keeps to the sheet's room (about 460 px tall at 390 x 844) and lets the pointer
  // through, so anything cut off could not be scrolled to: e2e/fountain-wish.spec.ts measures it.
  const css = read("ui/LandmarkPlaque.css");
  const phone = /\n@media \(max-width: 480px\) \{\n  \.plaque \{([\s\S]*?)\n\}\n/.exec(css)?.[1] ?? "";
  assert.match(phone, /\n  \.plaque:has\(\.wish__reply\) \.plaque__trivia \{\n    display: none;\n  \}/);
  // Only there: on a wider screen the fact stays beside the reply.
  assert.doesNotMatch(rule(css, ".plaque__trivia"), /display/);
  assert.equal(css.match(/\.plaque:has\(\.wish__reply\)/g)?.length, 1);
  // The reply's own lines sit as close as the plaque's on that phone.
  const wish = read("ui/FountainWish.css");
  const wishPhone = /\n@media \(max-width: 480px\) \{\n([\s\S]*?)\n\}\n/.exec(wish)?.[1] ?? "";
  assert.match(wishPhone, /\.wish \{\s*gap: 4px;\s*padding-top: 8px;/);
  assert.match(wishPhone, /\.wish__reply \{\s*line-height: 1\.4;/);
  assert.match(rule(wish, ".wish__reply"), /line-height: 1\.55;/);
  assert.doesNotMatch(wish, /transition|animation/);
});

test("the town guide offers the riddle of the day, with its answer folded away", () => {
  const ui = read("ui/TownGuideCard.tsx");
  assert.match(ui, /import \{ RIDDLE_ANSWER_LABEL, RIDDLE_LABEL, riddleFor, triviaDay \} from "\.\.\/world\/landmarkTrivia";/);
  assert.match(ui, /import \{ LANDMARKS \} from "\.\.\/world\/landmarks";/);
  // Read once, when the guide starts talking: the riddle does not change between two tips.
  assert.match(ui, /const \[riddle\] = useState\(\(\) => riddleFor\(LANDMARKS, triviaDay\(new Date\(\)\)\)\);/);
  assert.match(ui, /<div className="town-guide__riddle" role="note" data-testid="town-guide-riddle" data-landmark=\{riddle\.id\}>/);
  assert.match(ui, /<p className="town-guide__riddle-text"><strong>\{RIDDLE_LABEL\}:<\/strong> \{riddle\.text\}<\/p>/);
  assert.match(ui, /<details className="town-guide__answer">\s*<summary>\{RIDDLE_ANSWER_LABEL\}<\/summary>\s*<span data-testid="town-guide-riddle-answer">\{riddle\.answer\}<\/span>\s*<\/details>/);
  // Drawn only inside the card, which is drawn only while a tip shows: never on the first untouched frame.
  assert.match(ui, /if \(!tip\) return null;/);
  const tipAt = ui.indexOf('data-testid="town-guide-tip"');
  const riddleAt = ui.indexOf("<GuideRiddle />");
  const nextAt = ui.indexOf('data-testid="town-guide-next"');
  assert.ok(tipAt > 0 && tipAt < riddleAt && riddleAt < nextAt, "the tip, the riddle, then the button");
});

test("the answer is a finger's target in a card that otherwise lets drags through, and nothing moves", () => {
  const css = read("ui/TownGuideCard.css");
  assert.match(rule(css, ".town-guide"), /pointer-events: none;/);
  const summary = rule(css, ".town-guide__answer summary");
  assert.match(summary, /pointer-events: auto;/);
  assert.match(summary, /min-height: 32px;/);
  assert.match(rule(css, ".town-guide__answer summary:focus-visible"), /outline: 3px solid var\(--teal\);/);
  for (const selector of [".town-guide__riddle", ".town-guide__riddle-text", ".town-guide__answer summary"]) {
    assert.doesNotMatch(rule(css, selector), /transition|animation/, selector);
  }
  // The card's own entrance stays the only motion, and only where reduced motion is not asked for.
  assert.equal(css.match(/transition|animation:/g)?.length, 1);
  assert.match(css, /@media \(prefers-reduced-motion: no-preference\) \{\n  \.town-guide \{\n    animation:/);
});

test("a phone on its side folds the riddle away: under the name chip there is no room for it", () => {
  // At 844 x 390 the card keeps to the sheet's room, whose top row is the name chip; with the
  // riddle it would grow over the chip (e2e/phone-menu.spec.ts). Elsewhere the riddle stays.
  const css = read("ui/TownGuideCard.css");
  const landscape = "@media (max-height: 500px) and (min-width: 560px) and (max-width: 900px), (max-height: 500px) and (min-width: 560px) and (pointer: coarse) {";
  const blocks = css.split(landscape).slice(1).map((rest) => rest.slice(0, rest.indexOf("\n}\n")));
  assert.equal(blocks.length, 2, "the card's own landscape block, and the riddle's at the end of the file");
  assert.doesNotMatch(blocks[0], /town-guide__riddle/, "the card's own block is left as it was");
  assert.match(blocks[1], /^\n  \.town-guide__riddle \{\n    display: none;\n  \}$/);
  assert.ok(css.trimEnd().endsWith(`${landscape}${blocks[1]}\n}`), "a block of its own at the end of the file");
  assert.doesNotMatch(rule(css, ".town-guide__riddle"), /display/);
  assert.equal(css.match(/\.town-guide__riddle \{/g)?.length, 2);
});

test("photo mode hides the fact and the riddle with the cards they sit on", () => {
  const photo = read("ui/PostcardMode.css");
  assert.match(photo, /\.app\.is-postcard \.hud,/);
  assert.match(photo, /\.app\.is-postcard \.town-guide,/);
  assert.match(read("ui/Hud.tsx"), /\{plaque\.open && <PlaqueCard plaque=\{plaque\.open\} onClose=\{plaque\.close\} \/>\}/);
});

test("no fixture merchant name in the files this feature touches", async () => {
  const fixtures = new URL("../../../server/seed/fixtures/merchants.mjs", import.meta.url).href;
  const { MERCHANTS } = (await import(fixtures)) as { MERCHANTS: readonly (readonly [string, string, string, boolean])[] };
  assert.ok(MERCHANTS.length > 0);
  for (const rel of ["ui/LandmarkPlaque.tsx", "ui/TownGuideCard.tsx", "world/landmarkTrivia.ts"]) {
    for (const [, , merchant] of MERCHANTS) assert.ok(!read(rel).includes(merchant), `${merchant} in ${rel}`);
  }
});
