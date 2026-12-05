/**
 * The wish made at the fountain today, if any, and the act of making one. Remembered in this
 * browser only, under world/fountainWish.ts WISH_STORAGE_KEY; the rules are the model's, and what
 * is read back is validated there as untrusted input. Where site data is blocked nothing is
 * remembered past the open card: the wish is still answered.
 */
import { useCallback, useState } from "react";
import { recordExplorerFirst } from "../shell/explorerFirstsStore";
import { announcer } from "../world/announce";
import {
  WISH_SEED_MAX, WISH_STORAGE_KEY, makeWish, parseWishRecord, serializeWishRecord, todaysWish, wishAnnouncement, wishReply, type WishRecord,
} from "../world/fountainWish";

/** localStorage, or null where even the accessor throws (blocked site data, sandboxed preview). */
function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function storedRecord(): WishRecord | null {
  try {
    return parseWishRecord(storage()?.getItem(WISH_STORAGE_KEY) ?? null);
  } catch {
    return null;
  }
}

function storeRecord(record: WishRecord): void {
  try {
    storage()?.setItem(WISH_STORAGE_KEY, serializeWishRecord(record));
  } catch {
    // Storage full or refused: the reply still shows while the card is open, and nothing else depends on it.
  }
}

/** A seed for a browser's first wish. It decides which line of text is shown and nothing more. */
function freshSeed(): number {
  return Math.floor(Math.random() * (WISH_SEED_MAX + 1));
}

export interface FountainWishState {
  /** Today's reply once a wish has been made today, else null. */
  reply: string | null;
  makeWish: () => void;
}

/** Read when the card mounts, so a card opened on a new day offers the button again. */
export function useFountainWish(): FountainWishState {
  const [record, setRecord] = useState<WishRecord | null>(storedRecord);
  const wish = useCallback(() => {
    // The model returns the same record for a wish already made today: nothing is written or said twice.
    const next = makeWish(record, new Date(), freshSeed());
    if (next === record) return;
    storeRecord(next);
    setRecord(next);
    announcer.announce(wishAnnouncement(wishReply(next)));
    recordExplorerFirst("wish");
  }, [record]);
  return { reply: todaysWish(record, new Date()), makeWish: wish };
}
