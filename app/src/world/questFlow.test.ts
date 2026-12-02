// Run from app/: node --test src/world/questFlow.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { QUEST_STEPS, QUEST_TITLE, questDestination, questRows, sealAt, stepAfterSeal, stepFor, type QuestState } from "./questFlow.ts";
import { LANDMARKS, landmarkById } from "./landmarks.ts";
import { QUEST, advance, collectSeal, newProgress } from "../../../server/src/quests.mjs";

const fresh: QuestState = { stepIndex: 0, seals: [], completed: false };

test("the client's steps are the server's, in the server's order, under the server's title", () => {
  assert.deepEqual(QUEST_STEPS.map((s) => s.id), QUEST.steps.map((s: { id: string }) => s.id));
  assert.equal(QUEST_TITLE, QUEST.title);
});

test("every step that names a place names a real landmark, and a seal step names the landmark holding that seal", () => {
  for (const step of QUEST_STEPS) {
    if (step.where === null) continue;
    const place = landmarkById(step.where);
    assert.ok(place, `${step.id} points at ${step.where}`);
    if (step.id.startsWith("seal-")) assert.equal(place.seal?.id, step.id);
  }
});

test("a new quest shows nothing done and the fountain as the thing to do", () => {
  const rows = questRows(null);
  assert.deepEqual(rows.map((r) => r.done), [false, false, false, false, false]);
  assert.deepEqual(rows.filter((r) => r.current).map((r) => r.id), ["find-fountain"]);
  assert.equal(questDestination(null), "fountain");
});

test("walking to the fountain reports the first step, and only while the quest waits on it", () => {
  assert.equal(stepFor(fresh, { kind: "near", landmark: "fountain" }), "find-fountain");
  assert.equal(stepFor(fresh, { kind: "near", landmark: "cafe" }), null);
  assert.equal(stepFor({ ...fresh, stepIndex: 1 }, { kind: "near", landmark: "fountain" }), null, "already found");
  assert.equal(stepFor(null, { kind: "near", landmark: "fountain" }), null, "no quest loaded");
});

test("opening the guide reports the second step only when the quest waits on it", () => {
  assert.equal(stepFor(fresh, { kind: "guide-opened" }), null, "the fountain comes first");
  assert.equal(stepFor({ ...fresh, stepIndex: 1 }, { kind: "guide-opened" }), "meet-guide");
  assert.equal(stepFor({ ...fresh, stepIndex: 2 }, { kind: "guide-opened" }), null);
});

test("walking past a seal's landmark never reports its step: the seal has to be recovered", () => {
  assert.equal(stepFor({ ...fresh, stepIndex: 2 }, { kind: "near", landmark: "arcade" }), null);
});

test("a seal can be recovered only once the quest has reached it, and only once", () => {
  assert.equal(sealAt(fresh, "seal-court"), null, "locked until the guide has been consulted");
  assert.equal(sealAt({ ...fresh, stepIndex: 2 }, "seal-court"), "seal-court");
  assert.equal(sealAt({ ...fresh, stepIndex: 2 }, "seal-cafe"), null, "the next seal is still locked");
  assert.equal(sealAt({ ...fresh, stepIndex: 2, seals: ["seal-court"] }, "seal-court"), null, "already held");
  assert.equal(sealAt({ ...fresh, stepIndex: 2 }, undefined), null, "a landmark without a seal");
  assert.equal(sealAt({ stepIndex: 4, seals: [], completed: true }, "seal-venue"), null);
});

test("after a seal is recovered its own step is reported, which unlocks the next seal", () => {
  assert.equal(stepAfterSeal({ ...fresh, stepIndex: 2, seals: ["seal-court"] }, "seal-court"), "seal-court");
  assert.equal(stepAfterSeal({ ...fresh, stepIndex: 3, seals: ["seal-court"] }, "seal-court"), null, "already reported");
  assert.equal(stepAfterSeal({ ...fresh, stepIndex: 2 }, "seal-court"), null, "not recovered");
});

test("driven by these rules alone, the server's quest runs from the first step to completion", () => {
  // The real server module: every call the client would make is accepted, in order.
  let progress = newProgress();
  const report = (step: string | null) => {
    if (!step) return;
    const r = advance(progress, step);
    assert.equal(r.error, null, `advance ${step}`);
    progress = r.progress;
  };
  const recover = (landmark: string) => {
    const seal = sealAt(progress, landmarkById(landmark)?.seal?.id);
    assert.ok(seal, `a seal waits at ${landmark}`);
    const r = collectSeal(progress, seal);
    assert.equal(r.error, null, `collect ${seal}`);
    progress = r.progress;
    report(stepAfterSeal(progress, seal));
  };
  report(stepFor(progress, { kind: "near", landmark: "fountain" }));
  report(stepFor(progress, { kind: "guide-opened" }));
  assert.equal(questDestination(progress), "arcade");
  recover("arcade");
  assert.equal(questDestination(progress), "cafe");
  recover("cafe");
  recover("casino");
  assert.equal(progress.completed, true);
  assert.deepEqual(progress.seals, ["seal-court", "seal-cafe", "seal-venue"]);
  const rows = questRows(progress);
  assert.ok(rows.every((r) => r.done) && rows.every((r) => !r.current), "all done, nothing current");
  assert.equal(questDestination(progress), null);
});

test("the old client could never finish the quest: it collected seals but never reported a step", () => {
  // Kept as the reason for stepFor and stepAfterSeal: a fresh quest refuses the first seal.
  assert.equal(collectSeal(newProgress(), "seal-court").error, "seal_locked");
});

test("rows are frozen and the input is not changed", () => {
  const q = Object.freeze({ stepIndex: 2, seals: Object.freeze(["seal-court"]), completed: false });
  const rows = questRows(q);
  assert.ok(rows.every((r) => Object.isFrozen(r)));
  assert.deepEqual(rows.map((r) => r.done), [true, true, true, false, false]);
  assert.equal(LANDMARKS.length, 7);
});

test("opening the guide while the fountain step is still being saved is not lost when the guide closes", () => {
  // Found by a full E2E run under load: G then Esc before the first save returned left the quest
  // waiting on "consult the guide" until the guide was opened a second time.
  const hook = readFileSync(new URL("../shell/useQuestFlow.ts", import.meta.url), "utf8");
  assert.match(hook, /if \(guideOpen && reporting\.current !== null\) guideSeenWhileSaving\.current = true;/);
  assert.match(hook, /if \(!guideSeenWhileSaving\.current \|\| reporting\.current !== null\) return;\s+guideSeenWhileSaving\.current = false;\s+report\(\{ kind: "guide-opened" \}\);/);
  // The rule the latch relies on: once the fountain is saved, the guide step is the one waited on.
  assert.equal(stepFor({ stepIndex: 1, seals: [], completed: false }, { kind: "guide-opened" }), "meet-guide");
});
