import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ACCESS_LEVELS, HANDBOOK, SECTION_TITLES, type HandbookEntry, type HandbookSection } from "./handbookContent.ts";
import { handbookText, handbookWordCount, keysIn, plainText, wordCount } from "./handbookModel.ts";
import { LOG_MAX, SAY_MAX_CHARS } from "../net/presenceChat.ts";
import { VENUE_LABEL } from "../world/place.ts";
import { STEPS as DEED_STEPS, STEP_TITLES } from "../features/deedWizard/deedModel.ts";
import { THEMES } from "../net/api/deed.ts";
import { STEPS as PASSPORT_STEPS } from "./passportModel.ts";
import { QUALITY_TIERS } from "../render/qualityTier.ts";
import { MOVE_ROWS, TURN_BUTTONS } from "./touchControlsModel.ts";
import { DISTRICTS } from "../scene/districts.ts";

/**
 * The Traveller's Handbook (W3) is content, so it is tested as content: shape
 * and size first, then every fact that can be read back out of the code or
 * the docs it describes. A failing pin means the game changed and the
 * handbook must be rewritten to match, never the other way round.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, "..");
const REPO = join(HERE, "..", "..", "..");
const read = (...parts: string[]) => readFileSync(join(REPO, ...parts), "utf8");

const section = (id: string): HandbookSection => {
  const found = HANDBOOK.sections.find((s) => s.id === id);
  assert.ok(found, `section ${id}`);
  return found;
};
const entry = (sectionId: string, id: string): HandbookEntry => {
  const found = section(sectionId).entries.find((e) => e.id === id);
  assert.ok(found, `entry ${id}`);
  return found;
};
const textOf = (s: HandbookSection) => plainText([s.title, s.intro ?? "", ...s.entries.flatMap((e) => [e.title, e.body])].join(" "));
const ALL_TEXT = handbookText(HANDBOOK);
const ALL_PLAIN = plainText(ALL_TEXT.join(" "));
/** Sentences end with a full stop or question mark followed by a space or the end (so "AGPL-3.0" is no stop). */
const sentenceCount = (text: string) => (plainText(text).match(/[.?](?=\s|$)/g) ?? []).length;

// --- Shape -----------------------------------------------------------------

test("the eight sections are present, in order, under their headings", () => {
  assert.deepEqual(HANDBOOK.sections.map((s) => s.title), [
    "Getting around",
    "Who can do what",
    "Places in District 01",
    "Meeting people",
    "Opening a business house",
    "The Lost Seals of the City",
    "Questions people ask",
    "Glossary",
  ]);
  assert.deepEqual(HANDBOOK.sections.map((s) => s.title), [...SECTION_TITLES]);
  assert.equal(HANDBOOK.title, "Traveller's Handbook");
});

test("ids are unique across the whole handbook and safe to use as element ids", () => {
  const ids = HANDBOOK.sections.flatMap((s) => [s.id, ...s.entries.map((e) => e.id)]);
  assert.equal(new Set(ids).size, ids.length, "duplicate id");
  for (const id of ids) assert.match(id, /^[a-z][a-z0-9-]*$/, id);
  for (const s of HANDBOOK.sections) for (const e of s.entries) assert.ok(e.id.startsWith(`${s.id}-`), `${e.id} belongs to ${s.id}`);
});

test("no title, intro or body is empty, padded or double-spaced", () => {
  for (const s of HANDBOOK.sections) {
    assert.ok(s.entries.length > 0, `${s.id} has entries`);
    assert.notEqual(s.intro, "", `${s.id}: an absent intro is null, never empty`);
  }
  for (const text of ALL_TEXT) {
    assert.ok(text.trim().length > 0, "empty text");
    assert.equal(text, text.trim(), `padded: ${text}`);
    assert.doesNotMatch(text, / {2}|\n|\t/, `spacing: ${text}`);
  }
  for (const s of HANDBOOK.sections) for (const e of s.entries) assert.match(e.body, /[.?]$/, `${e.id} ends a sentence`);
});

test("the handbook is frozen all the way down", () => {
  assert.ok(Object.isFrozen(HANDBOOK));
  assert.ok(Object.isFrozen(HANDBOOK.sections));
  for (const s of HANDBOOK.sections) {
    assert.ok(Object.isFrozen(s), s.id);
    assert.ok(Object.isFrozen(s.entries), s.id);
    for (const e of s.entries) assert.ok(Object.isFrozen(e), e.id);
  }
  assert.ok(Object.isFrozen(ACCESS_LEVELS));
  assert.ok(Object.isFrozen(SECTION_TITLES));
  assert.throws(() => { (HANDBOOK.sections[0] as { title: string }).title = "x"; }, TypeError);
});

test("the text is 1,100 to 1,600 words, however the titles are counted", () => {
  const all = handbookWordCount(HANDBOOK);
  const bodiesOnly = HANDBOOK.sections.reduce((n, s) => n + wordCount(s.intro ?? "") + s.entries.reduce((m, e) => m + wordCount(e.body), 0), 0);
  assert.ok(bodiesOnly >= 1100, `bodies and intros: ${bodiesOnly} words`);
  assert.ok(all <= 1600, `with every title: ${all} words`);
});

test("there are at least 12 questions and 14 glossary terms", () => {
  const questions = section("questions").entries;
  assert.ok(questions.length >= 12, `${questions.length} questions`);
  for (const q of questions) assert.match(q.title, /\?$/, q.id);
  const terms = section("glossary").entries;
  assert.ok(terms.length >= 14, `${terms.length} terms`);
  for (const t of terms) assert.equal(sentenceCount(t.body), 1, `${t.id} is one sentence`);
  const names = terms.map((t) => t.title.toLowerCase());
  assert.equal(new Set(names).size, names.length, "a term is defined once");
  for (const wanted of ["District", "Plot", "Deed", "Business Passport", "Seal", "Salon", "Presence", "Listing", "Membership", "Verified merchant", "Quality tier"]) {
    assert.ok(terms.some((t) => t.title === wanted), `glossary has ${wanted}`);
  }
});

test("each place gets two or three sentences", () => {
  const places = section("places").entries;
  assert.deepEqual(places.map((p) => p.id), ["places-square", "places-houses", "places-cafe", "places-casino", "places-salon", "places-skyline"]);
  for (const p of places) {
    const n = sentenceCount(p.body);
    assert.ok(n === 2 || n === 3, `${p.id}: ${n} sentences`);
  }
});

// --- Voice -----------------------------------------------------------------

test("no exclamation marks, no marketing voice", () => {
  assert.doesNotMatch(ALL_PLAIN, /!/);
  assert.doesNotMatch(ALL_PLAIN, /\b(amazing|awesome|immersive|seamless|stunning|revolutionary|unleash|cutting-edge|world-class|effortless|delight\w*|magic\w*)\b/i);
});

test("British spelling, like the rest of the repository", () => {
  // "licensed" (verb) is British; the noun is "licence".
  assert.doesNotMatch(ALL_PLAIN, /\b(color|colors|center|centers|traveler|travelers|catalog|catalogs|customize\w*|organize\w*|neighbor\w*|favorite\w*|gray|license)\b/i);
  assert.match(ALL_PLAIN, /\bcolour\b/);
});

test("every key mark is paired", () => {
  for (const text of ALL_TEXT) assert.equal((text.match(/`/g) ?? []).length % 2, 0, text);
});

// --- Facts: controls -------------------------------------------------------

/** First-column cells of the Keyboard table in docs/CONTROLS.md, split into single keys ("W / ↑" gives W). */
function documentedKeys(): readonly string[] {
  const doc = read("docs", "CONTROLS.md");
  const table = doc.slice(doc.indexOf("## Keyboard"), doc.indexOf("### Rules that apply to every key"));
  return table.split("\n").filter((l) => l.startsWith("| ") && !l.startsWith("| Key") && !l.startsWith("|---"))
    .flatMap((l) => l.split("|")[1].split("/")).map((cell) => cell.replace(/\(held\)/, "").trim());
}

/** Where each key the handbook names is read in the client. */
const KEY_SOURCES: Readonly<Record<string, readonly [file: string, pattern: RegExp]>> = Object.freeze({
  W: ["input/movement.ts", /held\.has\("w"\)/],
  A: ["input/movement.ts", /held\.has\("a"\)/],
  S: ["input/movement.ts", /held\.has\("s"\)/],
  D: ["input/movement.ts", /held\.has\("d"\)/],
  Shift: ["input/movement.ts", /run: held\.has\("shift"\)/],
  Q: ["input/movement.ts", /turn: axis\(held\.has\("q"\), held\.has\("r"\)\)/],
  R: ["input/movement.ts", /turn: axis\(held\.has\("q"\), held\.has\("r"\)\)/],
  Z: ["input/keys.ts", /keyName\(e\) === "z"/],
  E: ["input/keys.ts", /key === "e" \|\| key === "enter"/],
  Enter: ["input/keys.ts", /key === "e" \|\| key === "enter"/],
  Esc: ["input/keys.ts", /key === "escape"/],
  G: ["input/keys.ts", /key === "g"/],
  T: ["ui/playerChatModel.ts", /key === "t"\) return "focus"/],
});
/** Chat's key is not in docs/CONTROLS.md; its source is the chat model and the box's own placeholder. */
const UNDOCUMENTED_KEYS: readonly string[] = ["T"];

test("every key the handbook names is a real key: in docs/CONTROLS.md and in the input source", () => {
  const named = [...new Set(ALL_TEXT.flatMap(keysIn))];
  const documented = documentedKeys();
  assert.ok(documented.includes("W") && documented.includes("Esc"), `the Keyboard table was parsed: ${documented.join(" ")}`);
  for (const key of named) {
    const source = KEY_SOURCES[key];
    assert.ok(source, `"${key}" has no known source`);
    assert.match(readFileSync(join(SRC, source[0]), "utf8"), source[1], `${key} in ${source[0]}`);
    if (!UNDOCUMENTED_KEYS.includes(key)) assert.ok(documented.includes(key), `${key} is in docs/CONTROLS.md`);
  }
  assert.match(readFileSync(join(SRC, "ui", "PlayerChat.tsx"), "utf8"), /placeholder="Press T to chat"/);
});

test("Getting around covers walking, running, turning, looking, zoom, E, the guide, chat and Esc", () => {
  const around = section("getting-around");
  const keys = new Set(around.entries.flatMap((e) => keysIn(e.body)));
  for (const key of ["W", "A", "S", "D", "Shift", "Q", "R", "Z", "E", "Enter", "G", "T", "Esc"]) assert.ok(keys.has(key), key);
  const text = textOf(around);
  for (const word of [/arrow keys/, /\brun\b/, /\bturn\b/i, /\blook\b/, /\bzoom\b/i, /\bguide\b/, /\bchat\b/, /\bpinch\b/, /double-click/]) assert.match(text, word);
});

test("the arrow keys, the mouse and the touch pad do what the handbook says", () => {
  const movement = readFileSync(join(SRC, "input", "movement.ts"), "utf8");
  for (const arrow of ["arrowup", "arrowdown", "arrowleft", "arrowright"]) assert.match(movement, new RegExp(`held\\.has\\("${arrow}"\\)`));
  const controls = read("docs", "CONTROLS.md");
  assert.match(controls, /Scroll down over the world to pull the camera back/);
  assert.match(controls, /Double-click the world \| Reset the zoom/);
  assert.match(controls, /Each new place starts at normal zoom/);
  assert.match(controls, /Click a door[^|]*\| Enter that door/);
  // Mouse steering is on by default and has its switch in the Controls panel.
  assert.match(readFileSync(join(SRC, "ui", "controlSettingsModel.ts"), "utf8"), /mouseSteer: true,/);
  assert.match(readFileSync(join(SRC, "ui", "ControlSettings.tsx"), "utf8"), /label="Steer with the mouse while walking"/);
  // The pad: four direction buttons, two turn buttons and a Run toggle (a mode, not a hold).
  assert.equal(MOVE_ROWS.flat().length, 4);
  assert.equal(TURN_BUTTONS.length, 2);
  const pad = readFileSync(join(SRC, "ui", "TouchControls.tsx"), "utf8");
  assert.match(pad, /aria-pressed=\{pad\.run\} onClick=\{toggleTouchRun\}/);
  const touch = entry("getting-around", "getting-around-touch").body;
  assert.match(touch, /four direction buttons/);
  assert.match(touch, /two turn buttons/);
  assert.match(touch, /Run/);
});

// --- Facts: access ---------------------------------------------------------

test("the access levels are the server's, in rank order, and the client's", () => {
  const entitlement = read("server", "src", "entitlement.mjs");
  const block = entitlement.slice(entitlement.indexOf("export const LEVELS"), entitlement.indexOf("const RANK"));
  const serverLevels = [...block.matchAll(/:\s*"([a-z_]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...ACCESS_LEVELS], serverLevels);
  const client = readFileSync(join(SRC, "profile", "access.ts"), "utf8");
  const clientLevels = new Set([...client.matchAll(/level === "([a-z_]+)"/g)].map((m) => m[1]));
  assert.deepEqual([...clientLevels].sort(), ["browse", "build", "explore"]);
  for (const level of clientLevels) assert.ok(ACCESS_LEVELS.includes(level as (typeof ACCESS_LEVELS)[number]), level);
});

test("Who can do what has one entry per level, each naming its level", () => {
  const access = section("access");
  assert.equal(access.entries.length, ACCESS_LEVELS.length);
  ACCESS_LEVELS.forEach((level, i) => assert.ok(access.entries[i].title.includes(`(${level})`), `${access.entries[i].title} names ${level}`));
});

test("a display name is 2 to 40 characters, as the server's policy says", async () => {
  const policy = (await import(new URL("../../../server/src/display-name.mjs", import.meta.url).href)) as { DISPLAY_NAME_MIN: number; DISPLAY_NAME_MAX: number };
  assert.match(textOf(section("access")), new RegExp(`${policy.DISPLAY_NAME_MIN} to ${policy.DISPLAY_NAME_MAX} characters`));
});

// --- Facts: places ---------------------------------------------------------

test("place names are the contract's and the fixture names are the game's own", async () => {
  const contract = JSON.parse(read("shared", "contracts", "place-ids.json")) as { places: { id: string; label: string }[] };
  const label = (id: string) => contract.places.find((p) => p.id === id)?.label;
  assert.equal(label("plaza"), "Fountain Square");
  assert.equal(label("openpoker"), VENUE_LABEL);
  assert.equal(entry("places", "places-square").title, "Fountain Square");
  assert.ok(entry("places", "places-casino").body.includes(`Enter ${VENUE_LABEL}`), "the door prompt as shell/HintStack.tsx writes it");
  assert.match(readFileSync(join(SRC, "shell", "HintStack.tsx"), "utf8"), /`Enter \$\{target\.label\}`/);
  const { MERCHANTS } = (await import(new URL("../../../server/seed/fixtures/merchants.mjs", import.meta.url).href)) as { MERCHANTS: readonly (readonly [string, string, string, boolean])[] };
  const fixtureNames = MERCHANTS.map(([, , name]) => name);
  for (const name of ["Test Builder", "OpenPlayers"]) {
    assert.ok(fixtureNames.includes(name), `${name} is a fixture`);
    assert.ok(ALL_PLAIN.includes(name), `${name} is in the handbook`);
  }
});

test("District 01 is the only district the client can load", () => {
  assert.equal(Object.keys(DISTRICTS).length, 1);
  assert.match(section("places").intro ?? "", /the one district built so far/);
});

test("the salon has two poker tables and the skyline lies outside the walkable square", () => {
  const seats = JSON.parse(read("shared", "contracts", "venues", "openpoker_seats.json")) as { tables: unknown[] };
  assert.equal(seats.tables.length, 2);
  assert.match(entry("places", "places-salon").body, /two poker tables/);
  const manifest = JSON.parse(read("app", "public", "slice", "manifest.json")) as { runtime_layout: { plaza: { bounds: { minX: number } }; plots: { id: string; door: number[] }[] } };
  const skyline = read("blender", "scripts", "arrival_skyline.py");
  const aqueductX = Number(/AQUEDUCT_X = (-?[\d.]+)/.exec(skyline)?.[1]);
  assert.ok(aqueductX < manifest.runtime_layout.plaza.bounds.minX, "the aqueduct stands beyond the plaza's walk bounds");
  // The café front (blender/scripts/arrival_frontage.py CAFE_X) carries no plot door: it cannot be entered.
  const frontage = read("blender", "scripts", "arrival_frontage.py");
  const [x0, x1] = /CAFE_X = \((-?[\d.]+), (-?[\d.]+)\)/.exec(frontage)!.slice(1).map(Number);
  assert.deepEqual(manifest.runtime_layout.plots.filter((p) => p.door[0] > x0 && p.door[0] < x1 && p.door[2] > 0).map((p) => p.id), []);
  assert.match(entry("places", "places-cafe").body, /no door/);
});

// --- Facts: people ---------------------------------------------------------

test("the chat numbers are the code's", async () => {
  const chat = entry("people", "people-chat").body;
  assert.ok(chat.includes(`${SAY_MAX_CHARS} characters`));
  assert.ok(chat.includes(`last ${LOG_MAX} lines`));
  const limits = (await import(new URL("../../../server/src/presence-chat-limits.mjs", import.meta.url).href)) as { DEFAULT_SAY_LIMIT: { burst: number; perSecond: number } };
  assert.deepEqual({ ...limits.DEFAULT_SAY_LIMIT }, { burst: 3, perSecond: 0.5 });
  assert.match(chat, /three quick lines/);
  assert.match(chat, /one every two seconds/);
  const server = read("server", "src", "presence-chat.mjs");
  assert.match(server, /keeps nothing: no history, no log of the text/);
  assert.match(server, /if \(hasLink\(text\) \|\| isDenied\(text\)\) return rejected\("moderated"\)/);
});

test("presence shares only the public fields, and privacy offers the two switches named", () => {
  const privacy = read("server", "src", "presence-privacy.mjs");
  assert.match(privacy, /PUBLIC_FIELDS = Object\.freeze\(\["id", "name", "preset", "body", "place", "x", "z", "yaw"\]\)/);
  const panel = readFileSync(join(SRC, "ui", "PrivacySettings.tsx"), "utf8");
  const people = textOf(section("people"));
  for (const label of ["Hide my name", "Go anonymous"]) {
    assert.ok(panel.includes(`label: "${label}"`), label);
    assert.ok(people.includes(label), label);
  }
  assert.match(privacy, /ANON_NAME = "Anonymous"/);
});

test("a merchant's assistant answers in captions, privately, and the conversation is stored", () => {
  assert.match(readFileSync(join(SRC, "ui", "talkToMerchantModel.ts"), "utf8"), /This conversation is private to you and the merchant's assistant/);
  const routes = read("server", "src", "routes", "agent.mjs");
  assert.match(routes, /captionsOnly: true/);
  assert.match(routes, /saveConversation\(who\.property\.id, who\.user\.id/);
  const talk = entry("people", "people-assistant").body;
  assert.match(talk, /captions/);
  assert.match(talk, /private/);
  assert.match(talk, /stores/);
});

// --- Facts: business -------------------------------------------------------

test("the deed steps, interiors and passport parts are the client's own lists", () => {
  const deed = entry("business", "business-deed").body;
  assert.equal(DEED_STEPS.length, 5);
  assert.match(deed, /five steps/);
  for (const step of DEED_STEPS) assert.ok(deed.includes(STEP_TITLES[step]), STEP_TITLES[step]);
  assert.equal(THEMES.length, 4);
  assert.match(entry("places", "places-cafe").body, /four interiors/);
  assert.deepEqual([...PASSPORT_STEPS], ["nervixpay", "website", "offer"]);
  assert.match(entry("business", "business-passport").body, /three checks/);
});

test("the plan names are the server's", async () => {
  const config = (await import(new URL("../../../server/src/membership-config.mjs", import.meta.url).href)) as {
    loadMembershipConfig: (env: Record<string, string>) => unknown; publicPlans: (config: unknown) => { name: string }[];
  };
  const names = config.publicPlans(config.loadMembershipConfig({})).map((p) => p.name);
  assert.deepEqual(names, ["Free", "Creator", "Merchant", "Both"]);
  const membership = entry("business", "business-membership").body;
  for (const name of names) assert.ok(membership.includes(name), name);
});

test("what the public demo switches off is what the route policy lists", () => {
  const policy = read("server", "src", "routes", "public-demo-policy.mjs");
  const disabled = policy.slice(policy.indexOf("export const PUBLIC_DEMO_DISABLED = "), policy.indexOf("export const PUBLIC_DEMO_LIMITED"));
  for (const route of [
    "POST /orders", "POST /memberships/checkout", "POST /memberships/trial",
    "POST /merchants/:merchantId/passport/check", "GET /me/passport",
    "POST /plots/:plotId/hold", "PATCH /houses/:propertyId/draft", "POST /houses/:propertyId/publish",
  ]) assert.ok(disabled.includes(`"${route}"`), route);
  const allowed = policy.slice(policy.indexOf("export const PUBLIC_DEMO_ALLOWED"));
  for (const route of ["POST /progress", "PUT /me/avatar", "PUT /me/privacy", "POST /me/profile"]) assert.ok(allowed.includes(`"${route}"`), route);
  assert.match(entry("business", "business-demo").body, /Live payments are off/);
});

test("the menu entries the handbook sends you to exist under those names", () => {
  const labels: Readonly<Record<string, string>> = {
    Privacy: "features/privacyPanel.tsx",
    Appearance: "features/avatarPanel.tsx",
    Membership: "features/membershipPanel.tsx",
    "Build a shop": "features/deedWizardPanel.tsx",
    "Controls and accessibility": "features/controlSettingsPanel.tsx",
  };
  for (const [label, file] of Object.entries(labels)) {
    assert.ok(readFileSync(join(SRC, file), "utf8").includes(label), `${label} in ${file}`);
    assert.ok(ALL_PLAIN.includes(label), `the handbook names ${label}`);
  }
  assert.match(readFileSync(join(SRC, "ui", "HouseEditor.tsx"), "utf8"), /<h3>Customise your house<\/h3>/);
  assert.ok(ALL_PLAIN.includes("Customise your house"));
  assert.match(readFileSync(join(SRC, "ui", "GraphicsQuality.tsx"), "utf8"), />Graphics quality</);
  assert.ok(ALL_PLAIN.includes("Graphics quality"));
  // The picker offers bodies, and colours for the classic body only.
  const picker = readFileSync(join(SRC, "ui", "AvatarPicker.tsx"), "utf8");
  assert.match(picker, />Colours \(classic body\)</);
  assert.match(entry("questions", "questions-look").body, /colours for the classic body/);
});

// --- Facts: quest ----------------------------------------------------------

test("the quest is the server's: its title, its five steps word for word, its three seals", async () => {
  const { QUEST } = (await import(new URL("../../../server/src/quests.mjs", import.meta.url).href)) as {
    QUEST: { title: string; steps: readonly { text: string }[]; seals: readonly string[] };
  };
  const quest = section("quest");
  assert.equal(quest.title, QUEST.title);
  assert.equal(QUEST.steps.length, 5);
  assert.equal(QUEST.seals.length, 3);
  const text = textOf(quest);
  for (const step of QUEST.steps) assert.ok(text.includes(step.text), step.text);
  assert.match(text, /five steps/i);
  assert.match(text, /three seals/);
});

// --- Facts: questions and glossary -----------------------------------------

test("nothing in the client or the server asks for a wallet", () => {
  const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.(ts|tsx|mjs)$/.test(name) && !/handbook/i.test(name) ? [path] : [];
  });
  const offenders = [...files(SRC), ...files(join(REPO, "server", "src"))].filter((f) => /wallet/i.test(readFileSync(f, "utf8")));
  assert.deepEqual(offenders, []);
  assert.match(entry("questions", "questions-wallet").body, /^No\./);
});

test("the licence, the quality tiers and the repository badge are as described", () => {
  const pkg = JSON.parse(read("app", "package.json")) as { license: string };
  assert.equal(pkg.license, "AGPL-3.0-only");
  assert.match(read("LICENSE"), /GNU AFFERO GENERAL PUBLIC LICENSE/);
  assert.ok(entry("questions", "questions-open-source").body.includes("AGPL-3.0"));
  const tiers = entry("glossary", "glossary-quality-tier").body;
  assert.equal(QUALITY_TIERS.length, 4);
  for (const tier of QUALITY_TIERS) assert.ok(tiers.includes(tier[0].toUpperCase() + tier.slice(1)), tier);
  assert.match(readFileSync(join(SRC, "App.tsx"), "utf8"), /<RepoBadge variant="corner"/);
});

test("the questions the brief asked for are answered", () => {
  const titles = section("questions").entries.map((q) => q.title);
  for (const wanted of [
    "Is it free?", "Do I need a wallet?", "Can others see me?", "Why can't I enter a shop?",
    "How do I run on a phone?", "Is my chat stored?", "What is open source here?",
  ]) assert.ok(titles.includes(wanted), wanted);
});
