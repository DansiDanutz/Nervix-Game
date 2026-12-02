// Run from app/: node --test src/ui/tallyWiring.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Source-level guards for the traveller's tally (.tsx cannot run under node --test).
// The rules are tested in world/tally.test.ts and the behaviour in app/e2e/tally.spec.ts.
const read = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
const TALLY_SOURCES = ["world/tally.ts", "world/tallyStore.ts", "shell/useTally.ts", "ui/JournalTally.tsx"];

test("the shell starts the tally with one hook, fed what tells the arrival shot from exploring", () => {
  const app = read("App.tsx");
  assert.match(app, /useTally\(\{ session, entered, exploring, placeKind: place\.kind \}\);/);
  assert.equal(app.match(/\buseTally\(/g)?.length, 1, "one call");
  assert.doesNotMatch(app, /tallyStore|playerPose/);
});

test("each event is counted at its one source", () => {
  const sources = ["shell/usePlaque.ts", "scene/Pedestrians.tsx", "ui/PostcardMode.tsx", "shell/useTally.ts"];
  const counted = (type: string) => sources.filter((rel) => read(rel).includes(`type: "${type}"`));
  assert.deepEqual(counted("plaque"), ["shell/usePlaque.ts"]);
  assert.deepEqual(counted("role"), ["scene/Pedestrians.tsx"]);
  assert.deepEqual(counted("postcard"), ["ui/PostcardMode.tsx"]);
  assert.deepEqual(counted("walk"), ["shell/useTally.ts"]);
  // A plaque counts when its card is open, a role when its bubble is new, a postcard when the file was saved.
  assert.match(read("shell/usePlaque.ts"), /if \(open\) tallyStore\.dispatch\(\{ type: "plaque", id: open\.id \}\);/);
  assert.match(read("scene/Pedestrians.tsx"), /if \(spoken && next\.bubble\) tallyStore\.dispatch\(\{ type: "role", role: next\.bubble\.role \}\);/);
  assert.match(read("ui/PostcardMode.tsx"), /if \(result\.ok\) tallyStore\.dispatch\(\{ type: "postcard" \}\);/);
});

test("the distance comes from the slow pose store, on the plaza and only once the player has moved", () => {
  const hook = read("shell/useTally.ts");
  assert.match(hook, /playerPose\.subscribe\(/);
  assert.match(hook, /stepMetres\(/);
  assert.match(hook, /const walking = counting && exploring && placeKind === "plaza";/);
  assert.doesNotMatch(hook, /useFrame|requestAnimationFrame/);
});

test("a title is announced only once the player explores, in the journal's own notice", () => {
  const hook = read("shell/useTally.ts");
  assert.match(hook, /if \(!exploring\) return;\n\s*tallyStore\.dispatch\(\{ type: "titles", earned, quiet: false \}\);/);
  assert.doesNotMatch(hook, /announcer\.|\balert\(|console\./);
  const notice = read("ui/JournalNotice.tsx");
  assert.match(notice, /noticeText\(LANDMARKS, newest\) \?\? tallyNoticeText\(/, "the journal's own line goes first");
  assert.equal(notice.match(/role="status"/g)?.length, 1, "one region, not a second one");
});

test("the tally is kept in the browser under the user's own key, read back through the model, and written at a calm rate", () => {
  const hook = read("shell/useTally.ts");
  assert.match(hook, /tallyKey\(/);
  // The shell's session holds a guest id at the gate; the server says who is signed in.
  assert.match(hook, /const userId = useSignedInUser\(entered, session\?\.userId \?\? null\);/);
  assert.match(read("shell/useSignedInUser.ts"), /api\.me\(\)/);
  assert.doesNotMatch(read("shell/useSignedInUser.ts"), /tally|localStorage|method:|api\.(?!me\b)/i, "it only asks who is signed in");
  assert.match(hook, /tallyFrom\(/);
  assert.match(hook, /serialiseTally\(/);
  assert.match(hook, /onlyWalkDiffers\(/);
  assert.match(hook, /PERSIST_WALK_MS/);
  assert.match(hook, /"pagehide"/);
  assert.doesNotMatch(hook, /JSON\.parse/, "parsing is the model's, where it is validated");
});

test("a keepsake: no server call, no quest, nothing granted, and no fixture names", () => {
  for (const rel of TALLY_SOURCES) {
    // Types are erased: only what runs is checked.
    const source = read(rel).replace(/^import type .*$/gm, "");
    assert.doesNotMatch(source, /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|net\/api["/]|\bapi\./, rel);
    assert.doesNotMatch(source, /collectSeal|setQuest|entitlement|membership/, rel);
    assert.doesNotMatch(source, /OpenPlayers|Test Builder/, rel);
  }
  assert.doesNotMatch(read("world/tally.ts"), /localStorage|window\.|document\.|Date\.now|from "(?!\.\/)/, "the model is pure");
});

test("the Journal panel shows the tally as real text with a heading, inside the list that scrolls", () => {
  const panel = read("ui/JournalPanel.tsx");
  assert.match(panel, /<JournalTally found=\{found\} \/>/);
  assert.ok(panel.indexOf('className="journal__scroll"') < panel.indexOf("<JournalTally"), "inside the scrolling group");
  const tally = read("ui/JournalTally.tsx");
  assert.match(tally, /<section className="tally" aria-labelledby=\{headingId\} data-testid="tally">/);
  assert.match(tally, /<h3 id=\{headingId\} className="tally__heading">Tally<\/h3>/);
  assert.match(tally, /tallyLines\(/);
  assert.match(tally, /journalCount\(LANDMARKS, found\)/, "landmarks come from the journal already loaded");
  assert.match(tally, /data-testid="tally-line" data-line=\{line\.id\}/);
  assert.doesNotMatch(tally, /<button|<a |tabIndex|aria-hidden|dangerouslySetInnerHTML/, "nothing to tab to, nothing hidden");
});

test("two tabs of one account: a write merges with what is stored, and a tab takes in the other's writes", () => {
  const hook = read("shell/useTally.ts");
  // Written through one function, which first merges what is stored now (read back through the model).
  assert.equal(hook.match(/writeKept\(/g)?.length, 2, "one definition, one call");
  assert.match(hook, /tallyStore\.dispatch\(\{ type: "merge", record: tallyFrom\(raw, TALLY_WORLD\) \}\);[\s\S]*?writeKept\(key, /);
  assert.match(hook, /window\.addEventListener\("storage", onStorage\)/);
  assert.match(hook, /window\.removeEventListener\("storage", onStorage\)/);
  assert.match(hook, /event\.key !== key/, "only this account's own key");
  assert.match(hook, /type: "merge", record: tallyFrom\(event\.newValue, TALLY_WORLD\)/, "validated like any read");
  assert.match(read("world/tally.ts"), /export function mergeTallies\(/);
});
