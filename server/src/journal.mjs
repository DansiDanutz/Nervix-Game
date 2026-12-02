/**
 * The traveller's journal (W4), pure rules: which landmarks a signed-in player has found, kept
 * per user so it survives a reload and another device.
 *
 * A landmark is one of the ids in shared/contracts/landmarks.json, the list the client's
 * LANDMARKS are pinned to. A journal holds each landmark at most once, so never more entries
 * than there are landmarks (JOURNAL_CAP). Identity always comes from the session; this module
 * only validates and shapes the data.
 *
 * NOT CHECKED, on purpose: that the player was standing at the landmark. Position is reported
 * by the client, and presence is scoped to a place (the whole plaza), not to a spot in it, so the
 * server cannot tell. Anyone signed in can mark any landmark found. The journal is therefore a
 * keepsake only: it carries no reward, and no counter, entitlement, price or unlock may ever be
 * derived from it (plan threat table, T29).
 */

import { readFileSync } from "node:fs";

const CONTRACT = JSON.parse(readFileSync(new URL("../../shared/contracts/landmarks.json", import.meta.url), "utf8"));

/** Every landmark id, in the contract's (guide) order. */
export const LANDMARK_IDS = Object.freeze(CONTRACT.landmarks.map((l) => l.id));
/** The most rows a journal may hold: one per landmark. */
export const JOURNAL_CAP = LANDMARK_IDS.length;

/** Only `landmark` is understood; `userId` is tolerated and ignored (identity is the session). */
const ACCEPTED_FIELDS = Object.freeze(["landmark", "userId"]);

/**
 * A refused journal write; the dispatcher maps it to 400 { error: <code> }. Codes:
 * invalid_journal (the body is not one landmark), unknown_landmark (not a contract id),
 * journal_full (the journal already holds every landmark; a guard, since a landmark already
 * held is answered as a repeat before it).
 */
export class JournalError extends Error {
  constructor(code, message) {
    super(message);
    this.name = code;
  }
}

export function isLandmarkId(value) {
  return typeof value === "string" && LANDMARK_IDS.includes(value);
}

/** Validates a POST /me/journal body and returns its landmark id. Messages never repeat the input. */
export function parseJournalInput(body) {
  if (body === null || typeof body !== "object" || Array.isArray(body)) throw new JournalError("invalid_journal", "body must be an object");
  if (Object.keys(body).some((k) => !ACCEPTED_FIELDS.includes(k))) throw new JournalError("invalid_journal", "send only the landmark");
  if (!isLandmarkId(body.landmark)) throw new JournalError("unknown_landmark", `landmark must be one of ${LANDMARK_IDS.join(", ")}`);
  return body.landmark;
}

/** The public form of a stored row: the landmark and when it was first found (ISO 8601, UTC). */
export function entryView(row) {
  return Object.freeze({ id: row.landmarkId, foundAt: new Date(row.foundAt).toISOString() });
}

/**
 * The GET /me/journal payload for stored rows, kept in the order given (the store lists them
 * as found). A stored id the contract no longer lists is left out, and the list never exceeds
 * the cap, so `found.length <= total` whatever the table holds.
 */
export function journalView(rows) {
  const found = rows.filter((r) => isLandmarkId(r.landmarkId)).slice(0, JOURNAL_CAP).map(entryView);
  return Object.freeze({ found: Object.freeze(found), total: JOURNAL_CAP });
}

/** The stored row for a landmark already in the journal, or null. */
export function foundEntry(rows, landmarkId) {
  return rows.find((r) => r.landmarkId === landmarkId) ?? null;
}

/**
 * Refuses a new entry once the journal holds JOURNAL_CAP landmarks of the contract. A stored id
 * the contract no longer lists is not counted, as journalView does not show it: a retired
 * landmark must never stop a player from recording a real one.
 */
export function assertRoom(rows) {
  const held = rows.filter((r) => isLandmarkId(r.landmarkId)).length;
  if (held >= JOURNAL_CAP) throw new JournalError("journal_full", "the journal is full");
}
