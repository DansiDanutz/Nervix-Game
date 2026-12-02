import { useSyncExternalStore } from "react";
import { journalStore, noticeText } from "../world/journal";
import { LANDMARKS } from "../world/landmarks";
import { tallyNoticeText } from "../world/tally";
import { tallyStore } from "../world/tallyStore";
import "./JournalPanel.css";

/**
 * "Added to your journal: The Café", for a few seconds after a landmark is recorded
 * (shell/useJournal.ts puts it away). The status region is always in the page, so a screen reader
 * hears the line arrive in it, and it draws nothing while empty: the first untouched frame is
 * exactly as it was without a journal.
 */
export function JournalNotice() {
  const { newest } = useSyncExternalStore(journalStore.subscribe, journalStore.get);
  // A title reached in the tally waits its turn behind the journal's own line (shell/useTally.ts).
  const title = useSyncExternalStore(tallyStore.subscribe, () => tallyStore.get().notices[0] ?? null);
  const text = noticeText(LANDMARKS, newest) ?? tallyNoticeText(title);
  return (
    <div className="journal-notice" role="status" data-testid="journal-notice">
      {text && <p className="journal-notice__text">{text}</p>}
    </div>
  );
}
