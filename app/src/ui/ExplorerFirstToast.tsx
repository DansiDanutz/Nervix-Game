import { useEffect, useRef, useState } from "react";
import { useExplorerFirsts } from "../shell/explorerFirstsStore";
import { firstToastText } from "../world/explorerFirsts";
import "./ExplorerFirstToast.css";

/** How long "A first: ..." stays on screen (ms): as long as the journal's own line. */
const NOTICE_MS = 6000;

type Shown = Readonly<{ text: string; seq: number }>;

/**
 * "A first: <title>" for a few seconds when the player does something for the first time in this
 * browser (shell/useExplorerFirstWatch.ts notices it). The region is always in the page, so a
 * screen reader hears the line politely; it draws nothing until there is one. A first found before
 * the region mounted is not news: only a later one shows, so nothing appears on arrival.
 */
export function ExplorerFirstToast() {
  const { latest } = useExplorerFirsts();
  const seen = useRef(latest?.seq ?? 0);
  const [shown, setShown] = useState<Shown | null>(null);

  useEffect(() => {
    if (latest === null || latest.seq <= seen.current) return;
    seen.current = latest.seq;
    const text = firstToastText(latest.id);
    if (text !== null) setShown(Object.freeze({ text, seq: latest.seq }));
  }, [latest]);

  useEffect(() => {
    if (shown === null) return undefined;
    const timer = window.setTimeout(() => setShown(null), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [shown]);

  return (
    <div className="explorer-first-toast" aria-live="polite" data-testid="explorer-first-toast-region">
      {shown && <p key={shown.seq} className="explorer-first-toast__text" data-testid="explorer-first-toast">{shown.text}</p>}
    </div>
  );
}
