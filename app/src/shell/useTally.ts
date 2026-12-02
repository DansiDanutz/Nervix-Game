import { useEffect, useRef, useSyncExternalStore } from "react";
import type { Session } from "../net/api";
import { playerPose } from "../player/poseStore";
import { usePostcardState } from "../ui/usePostcardMode";
import { journalCount, journalStore } from "../world/journal";
import { LANDMARKS } from "../world/landmarks";
import { isPostcardOn } from "../world/postcard";
import { earnedTitles, onlyWalkDiffers, serialiseTally, stepMetres, tallyFrom, tallyKey, type GroundPose, type TallyRecord } from "../world/tally";
import { TALLY_WORLD, tallyStore } from "../world/tallyStore";
import { useSignedInUser } from "./useSignedInUser";

/** How long "New in your tally: ..." stays on screen (ms): as long as the journal's own line. */
const NOTICE_MS = 6000;
/** A walk alone is written at most this often (ms); anything else is written at once. */
const PERSIST_WALK_MS = 5000;

interface TallyInput {
  session: Session | null;
  entered: boolean;
  /** The player has walked off the spawn (App.tsx): nothing is walked or announced before. */
  exploring: boolean;
  placeKind: string;
}

/** The browser's own storage, or null where even the accessor throws (blocked site data, a sandboxed preview). */
function browserStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function readKept(key: string): string | null {
  try {
    return browserStorage()?.getItem(key) ?? null;
  } catch {
    // Storage is blocked: the tally starts empty and lasts for this visit.
    return null;
  }
}

function writeKept(key: string, record: TallyRecord): void {
  try {
    browserStorage()?.setItem(key, serialiseTally(record));
  } catch {
    // Full or blocked. A keepsake never interrupts play: the tally still counts for this visit.
  }
}

/** Opens the tally of whoever is signed in and keeps it written: a walk at a calm rate, the rest at once. */
function useKeptTally(userId: string | null, counting: boolean): void {
  useEffect(() => {
    const key = counting ? tallyKey(userId) : null;
    if (key === null || userId === null) {
      tallyStore.dispatch({ type: "close" });
      return;
    }
    let saved = tallyFrom(readKept(key), TALLY_WORLD);
    let timer: number | null = null;
    tallyStore.dispatch({ type: "open", userId, record: saved });
    // Another tab of this account may have written since: what is stored is merged in, never replaced.
    const flush = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = null;
      if (tallyStore.get().userId !== userId || tallyStore.get().record === saved) return;
      const raw = readKept(key);
      tallyStore.dispatch({ type: "merge", record: tallyFrom(raw, TALLY_WORLD) });
      saved = tallyStore.get().record;
      // The same words again would tell the other tabs nothing.
      if (serialiseTally(saved) !== raw) writeKept(key, saved);
    };
    // The other tab's write, as it lands: untrusted like any read, so it comes in through the model.
    const onStorage = (event: StorageEvent) => {
      if (event.key !== key || tallyStore.get().userId !== userId) return;
      tallyStore.dispatch({ type: "merge", record: tallyFrom(event.newValue, TALLY_WORLD) });
    };
    const onChange = () => {
      const { record, userId: owner } = tallyStore.get();
      if (owner !== userId || record === saved) return;
      if (!onlyWalkDiffers(saved, record)) flush();
      else if (timer === null) timer = window.setTimeout(flush, PERSIST_WALK_MS);
    };
    const unsubscribe = tallyStore.subscribe(onChange);
    window.addEventListener("pagehide", flush);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pagehide", flush);
      unsubscribe();
      flush();
    };
  }, [userId, counting]);
}

/** Adds up the ground walked, from the slow pose store (about ten poses a second). */
function useWalked(walking: boolean): void {
  useEffect(() => {
    if (!walking) return;
    let last: GroundPose | null = playerPose.get();
    return playerPose.subscribe(() => {
      const pose = playerPose.get();
      if (!pose) return;
      const metres = stepMetres(last, pose);
      last = pose;
      if (metres > 0) tallyStore.dispatch({ type: "walk", metres });
    });
  }, [walking]);
}

/**
 * Keeps the traveller's tally (world/tally.ts decides everything): opens the one kept in this
 * browser for the signed-in player, adds the distance walked on the square, announces a title once
 * when a line completes, and puts each notice away. The plaques, townsfolk and postcards are
 * counted where they happen. A keepsake: nothing is sent anywhere and nothing is granted.
 */
export function useTally({ session, entered, exploring, placeKind }: TallyInput): void {
  // The account the server names, not the shell's session id: a tally belongs to who is signed in.
  const userId = useSignedInUser(entered, session?.userId ?? null);
  const counting = entered && tallyKey(userId) !== null;
  const walking = counting && exploring && placeKind === "plaza";
  useKeptTally(userId, counting);
  useWalked(walking);

  // Titles. The snapshots are strings, so the shell re-renders when a title is reached and not on every step.
  const journal = useSyncExternalStore(journalStore.subscribe, journalStore.get);
  const journalRead = journal.status === "loaded";
  const landmarks = journalCount(LANDMARKS, journal.found);
  const earnedKey = useSyncExternalStore(tallyStore.subscribe, () => earnedTitles(tallyStore.get().record, TALLY_WORLD, landmarks).join(","));
  const settledFor = useRef<string | null>(null);
  useEffect(() => {
    if (!counting || tallyStore.get().userId !== userId) return;
    const earned = earnedTitles(tallyStore.get().record, TALLY_WORLD, landmarks);
    // A journal already full when it is first read is not news: only a landmark found now completes the line aloud.
    if (journalRead && settledFor.current !== userId) {
      settledFor.current = userId;
      tallyStore.dispatch({ type: "titles", earned: earned.filter((id) => id === "landmarks"), quiet: true });
    }
    if (!exploring) return;
    tallyStore.dispatch({ type: "titles", earned, quiet: false });
    // `landmarks` is a new object each render and is left out: earnedKey changes whenever it matters.
  }, [counting, userId, journalRead, exploring, earnedKey]);

  // Put the notice away after a few seconds. The time runs only while the line can be seen: on the
  // plaza, outside photo mode, and after the journal's own "Added to your journal" has gone.
  const showing = useSyncExternalStore(tallyStore.subscribe, () => tallyStore.get().notices[0] ?? null);
  const photoMode = isPostcardOn(usePostcardState());
  const visible = showing !== null && placeKind === "plaza" && !photoMode && journal.newest === null;
  useEffect(() => {
    if (!visible) return;
    const timer = window.setTimeout(() => tallyStore.dispatch({ type: "notice-done" }), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [visible, showing]);
}
