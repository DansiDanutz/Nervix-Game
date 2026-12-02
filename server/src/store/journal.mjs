/**
 * The traveller's journal: one row per (user, landmark) in `journal_entries` (migration 034).
 * A row is written once and never updated, so `found_at` stays the time of the first find.
 * Landmark ids are validated upstream (journal.mjs parseJournalInput). Methods run with `this`
 * bound to a PostgresStore.
 */

/** SQLSTATE foreign_key_violation. The table's only foreign key is the user. */
const FOREIGN_KEY_VIOLATION = "23503";

const entryRow = (r) => Object.freeze({ landmarkId: r.landmark_id, foundAt: r.found_at });

export const journalMethods = Object.freeze({
  /** This user's entries in the order they were found (a tie goes by landmark id). */
  async listJournalEntries(userId) {
    if (!userId) return Object.freeze([]);
    const { rows } = await this.pool.query(
      "SELECT landmark_id, found_at FROM journal_entries WHERE user_id = $1 ORDER BY found_at, landmark_id",
      [userId],
    );
    return Object.freeze(rows.map(entryRow));
  },

  /**
   * Records that this user found a landmark and returns the entry with `created`: true when this
   * call wrote the row. A repeat writes nothing and answers the stored row, so the first time is
   * kept. Two statements on purpose: when another request inserts the same row first, the insert
   * here does nothing and a fresh read sees the row that request committed.
   *
   * Null when the user no longer exists (deleted after the session was read): the foreign-key
   * error is answered here, so no table or constraint name reaches a response.
   */
  async addJournalEntry(userId, landmarkId) {
    const inserted = await this.pool.query(
      `INSERT INTO journal_entries (user_id, landmark_id) VALUES ($1, $2)
       ON CONFLICT (user_id, landmark_id) DO NOTHING
       RETURNING landmark_id, found_at`,
      [userId, landmarkId],
    ).catch((error) => {
      if (error?.code === FOREIGN_KEY_VIOLATION) return null;
      throw error;
    });
    if (!inserted) return null;
    if (inserted.rows[0]) return Object.freeze({ ...entryRow(inserted.rows[0]), created: true });
    const { rows } = await this.pool.query(
      "SELECT landmark_id, found_at FROM journal_entries WHERE user_id = $1 AND landmark_id = $2",
      [userId, landmarkId],
    );
    return rows[0] ? Object.freeze({ ...entryRow(rows[0]), created: false }) : null;
  },
});
