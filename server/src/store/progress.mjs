/** Quest progress per user. Methods run with `this` bound to a PostgresStore. */

export const progressMethods = Object.freeze({
  async getProgress(userId, questId) {
    const { rows } = await this.pool.query(
      "SELECT step_index, completed, seals FROM progress WHERE user_id = $1 AND quest_id = $2",
      [userId, questId],
    );
    if (rows.length === 0) return null;
    const r = rows[0];
    return { questId, stepIndex: r.step_index, seals: r.seals ?? [], completed: r.completed };
  },

  /**
   * `quest` is the quest's definition in code (src/quests.mjs). Progress rows reference quests(id),
   * and no migration inserts that row (only the demo seed did), so the first save on a fresh
   * database creates it. An existing row is left alone: it is never rewritten from here.
   */
  async saveProgress({ userId, questId, stepIndex, seals, completed, quest = null }) {
    if (quest && quest.id === questId) {
      await this.pool.query(
        "INSERT INTO quests (id, title, steps) VALUES ($1, $2, $3::jsonb) ON CONFLICT (id) DO NOTHING",
        [quest.id, quest.title, JSON.stringify(quest.steps.map(({ id }) => ({ id })))],
      );
    }
    await this.pool.query(
      `INSERT INTO progress (user_id, quest_id, step_index, completed, seals)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (user_id, quest_id) DO UPDATE
         SET step_index = excluded.step_index,
             completed = excluded.completed,
             seals = excluded.seals`,
      [userId, questId, stepIndex, completed, JSON.stringify(seals)],
    );
  },
});
