import { useEffect, useState, useSyncExternalStore } from "react";
import { ApiError, api, type Session } from "../net/api";
import type { Marker } from "../scene/marker";
import {
  failureReason, foundFrom, journalStore, landmarkToRecord, nextAttemptIn, recordedFrom, type JournalEvent,
} from "../world/journal";
import { LANDMARKS } from "../world/landmarks";

/** How long "Added to your journal: ..." stays on screen (ms). */
const NOTICE_MS = 6000;
/** The access level GET /me reports when nobody is signed in (server/src/entitlement.mjs). */
const SIGNED_OUT_LEVEL = "signed_out";

interface JournalInput {
  session: Session | null;
  entered: boolean;
  /**
   * The landmark in reach once the player is exploring (App.tsx `landmark`, the HUD prompt's
   * value). The arrival spawn is itself a landmark, so the raw nearest marker would record it,
   * and announce it, in the first untouched frame.
   */
  landmark: Marker | null;
}

const statusOf = (error: unknown): number | null => (error instanceof ApiError ? error.status : null);

/**
 * Reads the journal of whoever is signed in. GET /me comes first because a signed-out reader's
 * journal is the same shape as an empty one. Never rejects: a failure is an event too.
 */
async function readJournal(epoch: number): Promise<JournalEvent> {
  try {
    const me = await api.me();
    if (me.level === SIGNED_OUT_LEVEL) return { type: "load-failed", epoch, at: Date.now(), reason: "signed-out" };
    return { type: "loaded", epoch, found: foundFrom(await api.journal()) };
  } catch (error) {
    return { type: "load-failed", epoch, at: Date.now(), reason: failureReason(statusOf(error)) };
  }
}

/** Records one landmark. An answer that is not that landmark's entry is not retried: asking again would get it again. */
async function writeLandmark(epoch: number, id: string): Promise<JournalEvent> {
  try {
    const answer = recordedFrom(await api.recordLandmark(id), id);
    return answer ? { type: "recorded", epoch, ...answer } : { type: "record-failed", epoch, id, at: Date.now(), reason: "refused" };
  } catch (error) {
    return { type: "record-failed", epoch, id, at: Date.now(), reason: failureReason(statusOf(error)) };
  }
}

/**
 * Keeps the traveller's journal (W4): reads it once the player is signed in and has entered, and
 * records the landmark in reach when the model says so (world/journal.ts decides; the server
 * validates the id and holds the list). The state lives in `journalStore`, where the Journal panel
 * and its notice read it, including the newest entry while its notice shows.
 *
 * A failure is quiet, because a keepsake must never interrupt play: the journal backs off and
 * tries again later (the read by itself, a write while the player still stands at the landmark).
 */
export function useJournal({ session, entered, landmark }: JournalInput): void {
  const state = useSyncExternalStore(journalStore.subscribe, journalStore.get);
  const userId = session?.userId ?? null;
  const reading = entered && userId !== null;
  const standingAt = landmark?.id ?? null;
  const [readAttempt, setReadAttempt] = useState(0);
  const [writeAttempt, setWriteAttempt] = useState(0);

  // Read. A different user id is a different journal, and so is a retry after a failed read.
  useEffect(() => {
    if (!reading) {
      journalStore.dispatch({ type: "signed-out" });
      return;
    }
    journalStore.dispatch({ type: "load" });
    void readJournal(journalStore.get().epoch).then(journalStore.dispatch);
  }, [reading, userId, readAttempt]);

  // Record. The store is read here, not the render's snapshot: a write just started must be seen.
  useEffect(() => {
    const current = journalStore.get();
    const id = landmarkToRecord(current, standingAt, LANDMARKS, Date.now());
    if (id === null) return;
    journalStore.dispatch({ type: "record", id });
    void writeLandmark(current.epoch, id).then(journalStore.dispatch);
  }, [state, standingAt, writeAttempt]);

  // Try again when a back-off ends. The attempts are dependencies so a timer that fires early is set again.
  useEffect(() => {
    const wait = nextAttemptIn(state, standingAt, Date.now());
    if (wait === null) return;
    const retry = state.status === "failed" ? setReadAttempt : setWriteAttempt;
    const timer = window.setTimeout(() => retry((n) => n + 1), wait);
    return () => window.clearTimeout(timer);
  }, [state, standingAt, readAttempt, writeAttempt]);

  // Put the notice away after a few seconds; a newer entry starts the time again.
  const newestId = state.newest?.id ?? null;
  useEffect(() => {
    if (newestId === null) return;
    const timer = window.setTimeout(() => journalStore.dispatch({ type: "notice-done", id: newestId }), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [newestId]);
}
