/**
 * Quest progress on a database that was never seeded. The quest is defined in code
 * (src/quests.mjs), but progress rows reference quests(id), and only the demo seed inserted that
 * row: on a fresh database (every E2E run, any new deployment) the first save failed with
 * "violates foreign key constraint progress_quest_id_fkey" and the quest could not be played.
 */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { PostgresStore } from "../src/store.mjs";
import { QUEST, advance, collectSeal, newProgress } from "../src/quests.mjs";
import { createProgressRoutes } from "../src/routes/progress.mjs";
import { createThrowawayDb, pgAvailable } from "./helpers/db.mjs";

const available = pgAvailable();
let db = null;
let store = null;

before(() => {
  if (!available) return;
  db = createThrowawayDb({ prefix: "nervix_world_progress" });
  store = new PostgresStore(db.url);
});

after(async () => {
  await store?.close();
  db?.drop();
});

const questRows = async () => (await store.pool.query("SELECT id, title, steps FROM quests ORDER BY id")).rows;

test("a fresh database has no quest row (the seed is not part of the migrations)", { skip: !available }, async () => {
  assert.deepEqual(await questRows(), []);
});

test("saving progress with the quest's definition creates the quest row and the progress", { skip: !available }, async () => {
  await store.ensureUser("usr_fresh_a", "Fresh A");
  const progress = advance(newProgress(), "find-fountain").progress;
  await store.saveProgress({ userId: "usr_fresh_a", questId: QUEST.id, stepIndex: progress.stepIndex, seals: progress.seals, completed: false, quest: QUEST });
  assert.deepEqual(await store.getProgress("usr_fresh_a", QUEST.id), { questId: QUEST.id, stepIndex: 1, seals: [], completed: false });
  const rows = await questRows();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, QUEST.id);
  assert.equal(rows[0].title, QUEST.title);
  assert.deepEqual(rows[0].steps.map((s) => s.id), QUEST.steps.map((s) => s.id));
});

test("a second save reuses the row and never rewrites the quest", { skip: !available }, async () => {
  await store.pool.query("UPDATE quests SET title = 'Edited by an operator' WHERE id = $1", [QUEST.id]);
  await store.saveProgress({ userId: "usr_fresh_a", questId: QUEST.id, stepIndex: 2, seals: [], completed: false, quest: QUEST });
  assert.equal((await questRows())[0].title, "Edited by an operator");
  assert.equal((await store.getProgress("usr_fresh_a", QUEST.id)).stepIndex, 2);
});

test("without a definition an unknown quest is still refused by the database", { skip: !available }, async () => {
  await assert.rejects(
    store.saveProgress({ userId: "usr_fresh_a", questId: "no-such-quest", stepIndex: 0, seals: [], completed: false }),
    /progress_quest_id_fkey/,
  );
});

test("the progress route plays the whole quest for the session user on a fresh database", { skip: !available }, async () => {
  await store.ensureUser("usr_fresh_b", "Fresh B");
  await store.pool.query("DELETE FROM progress");
  await store.pool.query("DELETE FROM quests");
  // The real store, with the session lookup answered for this test's user (identity is not under test here).
  const signedIn = Object.assign(Object.create(store), { getSession: async () => ({ id: "usr_fresh_b" }) });
  const routes = createProgressRoutes({ db: { store: signedIn } });
  const params = { req: { headers: { authorization: "Bearer test-session" } } };
  const post = (body) => routes["POST /progress"](body, params);
  const calls = [{ step: "find-fountain" }, { step: "meet-guide" }, { seal: "seal-court" }, { step: "seal-court" }, { seal: "seal-cafe" }, { step: "seal-cafe" }, { seal: "seal-venue" }];
  let last = null;
  for (const body of calls) {
    last = await post(body);
    assert.equal(last.error, undefined, JSON.stringify(body));
  }
  assert.equal(last.progress.completed, true);
  assert.deepEqual((await store.getProgress("usr_fresh_b", QUEST.id)).seals, ["seal-court", "seal-cafe", "seal-venue"]);
  assert.equal(collectSeal(last.progress, "seal-venue").error, "already_collected");
});
