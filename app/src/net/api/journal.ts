import type { Call } from "./http";
import type { Journal, JournalFound } from "./types";

/**
 * The traveller's journal (W4, server/src/routes/journal.mjs): the landmarks the session user has
 * found. Identity is the session's, so no user id is sent. A repeat write answers the stored entry
 * with `created: false`.
 */
export const journalEndpoints = (call: Call) => ({
  journal: () => call<{ journal: Journal }>("/me/journal"),
  recordLandmark: (landmark: string) => call<{ entry: JournalFound; created: boolean }>("/me/journal", { landmark }),
});
