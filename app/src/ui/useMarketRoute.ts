import { useCallback, useEffect, useState } from "react";
import { isMarketHash, withoutHash } from "./marketRoute";

/** Whether the URL asks for the Market Corner's public page (#market), and how to close it. */
export function useMarketRoute(): { open: boolean; close: () => void } {
  const [open, setOpen] = useState(() => isMarketHash(window.location.hash));
  useEffect(() => {
    const onHash = () => setOpen(isMarketHash(window.location.hash));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const close = useCallback(() => {
    // No new history entry: Back after closing goes where it went before the page was opened.
    window.history.replaceState(window.history.state, "", withoutHash(window.location.pathname, window.location.search));
    setOpen(false);
  }, []);
  return { open, close };
}
