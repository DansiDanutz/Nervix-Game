/**
 * The seat the session user returns to after the table app (world_return_points, migration 035).
 * The route decides the pose; these methods only read and write that row.
 */

const FOREIGN_KEY_VIOLATION = "23503";

const view = (row) => Object.freeze({
  place: row.place,
  seatId: row.seat_id,
  x: row.x,
  z: row.z,
  yaw: row.yaw,
  updatedAt: row.updated_at,
});

export const returnPointMethods = Object.freeze({
  async getReturnPoint(userId) {
    if (!userId) return null;
    const { rows } = await this.pool.query(
      "SELECT place, seat_id, x, z, yaw, updated_at FROM world_return_points WHERE user_id = $1",
      [userId],
    );
    return rows[0] ? view(rows[0]) : null;
  },

  /** Upserts the caller's row. Null when the user no longer exists. */
  async saveReturnPoint(userId, pose) {
    const saved = await this.pool.query(
      `INSERT INTO world_return_points (user_id, place, seat_id, x, z, yaw)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (user_id) DO UPDATE
         SET place = EXCLUDED.place, seat_id = EXCLUDED.seat_id, x = EXCLUDED.x,
             z = EXCLUDED.z, yaw = EXCLUDED.yaw, updated_at = now()
       RETURNING place, seat_id, x, z, yaw, updated_at`,
      [userId, pose.place, pose.seatId, pose.x, pose.z, pose.yaw],
    ).catch((error) => {
      if (error?.code === FOREIGN_KEY_VIOLATION) return null;
      throw error;
    });
    if (!saved) return null;
    return saved.rows[0] ? view(saved.rows[0]) : null;
  },
});
