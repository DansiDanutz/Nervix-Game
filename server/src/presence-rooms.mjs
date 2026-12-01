/**
 * Room reads and room fan-out for presence (split out of presence.mjs before
 * C9). A room is every joined record whose `room` key (`district:place`,
 * presence-districts.mjs) matches; frames for a room reach those sockets and
 * nobody else, and carry the bare place, never the key. `flush` is one tick: a `delta` per room
 * that changed since the last tick, built from the players' current records.
 */
import { deliver } from "./presence-transport.mjs";
import { placeOfRoom } from "./presence-districts.mjs";

/**
 * `players` is the live ws -> record map, `batch` the room change batcher and
 * `publicView` the record -> broadcast shape. Nothing here mutates a record.
 */
export function createRooms({ players, batch, publicView, maxBufferedBytes }) {
  let tick = 0;
  const members = (room) => [...players.values()].filter((r) => r.room === room);
  const roomOf = (room) => members(room).map(publicView);
  const roomSize = (room) => members(room).length;

  /** Sends one frame to every joined socket in room `room`, and nobody else. */
  const broadcastRoom = (room, type, payload = {}) => {
    const data = JSON.stringify({ type, ...payload });
    for (const [client, record] of players) {
      if (record.room === room) deliver(client, data, maxBufferedBytes);
    }
  };

  const flush = () => {
    tick += 1;
    for (const { place: room, changed, left } of batch.drain()) {
      const present = members(room);
      const here = new Set(present.map((r) => r.handle));
      const touched = new Set(changed);
      const upserts = present.filter((r) => touched.has(r.handle)).map(publicView);
      const gone = left.filter((handle) => !here.has(handle));
      if (upserts.length > 0 || gone.length > 0) broadcastRoom(room, "delta", { place: placeOfRoom(room), tick, players: upserts, left: gone });
    }
  };

  return Object.freeze({ roomOf, roomSize, broadcastRoom, flush });
}
