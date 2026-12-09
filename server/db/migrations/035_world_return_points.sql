-- The seat a player was holding when they opened the table app. The server writes
-- the pose from the seat contract (openpoker_seats.json); the client never chooses
-- the coordinates. One row per user. No money, no reward, no free text.
BEGIN;
CREATE TABLE IF NOT EXISTS world_return_points (
  user_id    text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  place      text NOT NULL CHECK (place = 'openpoker'),
  seat_id    text NOT NULL CHECK (seat_id ~ '^[a-z0-9_]{1,40}$'),
  x          double precision NOT NULL,
  z          double precision NOT NULL,
  yaw        double precision NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMIT;
