/**
 * The traveller's journal (W4): the landmarks the session user has found.
 *
 * The journal belongs to the session user; a `userId` in the query or body is ignored. A
 * signed-out reader gets an empty journal and cannot write. A write names one landmark from
 * shared/contracts/landmarks.json and is idempotent: a repeat answers the stored entry with
 * its first time and writes nothing. Writes are budgeted per client in every mode. The budget
 * is spent before the session lookup and before any database access; the dispatcher has already
 * read and parsed the request body by then.
 *
 * NOT CHECKED, on purpose: that the player stood at the landmark (see ../journal.mjs). That is
 * why the journal carries no reward and nothing may be granted from it (plan threat table, T29).
 */

import { AccessError } from "../entitlement.mjs";
import { clientKey, createClientLimiter } from "../client-limiter.mjs";
import { assertRoom, entryView, foundEntry, journalView, parseJournalInput } from "../journal.mjs";
import { resolveUser } from "./guards.mjs";

/**
 * Per-client budget for POST /me/journal. A player finds at most a handful of landmarks, and a
 * reload may replay them; 429 cap_reached past it, and the client may simply try again later.
 */
export const JOURNAL_WRITE_RATE = Object.freeze({ burst: 20, perSecond: 1 });

const signedOut = () => new AccessError("sign in to keep a journal", "unauthorized");

export function createJournalRoutes(ctx) {
  const { db } = ctx;
  const limit = createClientLimiter(JOURNAL_WRITE_RATE, ctx.clock?.now ?? Date.now, "too many journal entries, retry shortly");

  return {
    "GET /me/journal": async (_b, params) => {
      const user = await resolveUser(ctx, params);
      return { journal: journalView(user ? await db.store.listJournalEntries(user.id) : []) };
    },

    "POST /me/journal": async (body, params) => {
      limit(clientKey(params));
      const user = await resolveUser(ctx, params);
      if (!user) throw signedOut();
      const landmark = parseJournalInput(body);
      const rows = await db.store.listJournalEntries(user.id);
      const known = foundEntry(rows, landmark);
      if (known) return { entry: entryView(known), created: false };
      assertRoom(rows);
      const saved = await db.store.addJournalEntry(user.id, landmark);
      // Null: the user was deleted after the session was read (the store answers the foreign-key error).
      if (!saved) throw signedOut();
      return { entry: entryView(saved), created: saved.created };
    },
  };
}
