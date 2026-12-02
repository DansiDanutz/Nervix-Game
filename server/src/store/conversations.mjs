/**
 * Merchant agent conversation history, private per (property, user).
 * Methods run with `this` bound to a PostgresStore. The legacy per-property
 * `conversations` table (migration 005) is kept but no longer read or written.
 *
 * A write adds to the row in one statement and never replaces it with the
 * caller's copy. `ON CONFLICT DO UPDATE` locks the row and works on its latest
 * version, so writes that overlap, from one server process or several, are all
 * kept, and the limits are applied to the row itself, where no writer can pass
 * them.
 */

import { HISTORY_MAX, SUPPORT_MAX } from "../conversation.mjs";

export const conversationMethods = Object.freeze({
  /**
   * Adds what one request produced, `{ history: turns, support: records }`, to
   * the stored conversation and returns the stored row. History keeps its
   * newest HISTORY_MAX turns. Support records are stored only while they fit
   * under SUPPORT_MAX: when they do not, nothing is written and the result is
   * null (a save without support records is never refused).
   */
  async saveConversation(propertyId, userId, { history = [], support = [] }) {
    if (support.length > SUPPORT_MAX) return null;
    // The jsonpath keeps the last $5 items; lax mode clamps a start before the first item.
    const { rows } = await this.pool.query(
      `INSERT INTO user_conversations (property_id, user_id, history, support, updated_at)
       VALUES ($1, $2, $3::jsonb, $4::jsonb, now())
       ON CONFLICT (property_id, user_id) DO UPDATE
         SET history = jsonb_path_query_array(
               user_conversations.history || excluded.history,
               '$[last - $keep to last]',
               jsonb_build_object('keep', $5::int - 1)),
             support = user_conversations.support || excluded.support,
             updated_at = now()
         WHERE jsonb_array_length(excluded.support) = 0
            OR jsonb_array_length(user_conversations.support) + jsonb_array_length(excluded.support) <= $6::int
       RETURNING history, support`,
      [propertyId, userId, JSON.stringify(history.slice(-HISTORY_MAX)), JSON.stringify(support), HISTORY_MAX, SUPPORT_MAX],
    );
    return rows[0] ?? null;
  },

  async getConversation(propertyId, userId) {
    const { rows } = await this.pool.query(
      "SELECT history, support FROM user_conversations WHERE property_id = $1 AND user_id = $2",
      [propertyId, userId],
    );
    if (rows.length === 0) return null;
    return { history: rows[0].history ?? [], support: rows[0].support ?? [] };
  },
});
