/**
 * Follows a /h/<slug> deep link once per page load (M4): after the player
 * enters and the house directory has loaded, the server names the house and
 * the plaza door it stands behind; entering goes through the shell's go(),
 * so the usual entry checks apply. Otherwise it returns a notice to show.
 */
import { useEffect, useRef, useState } from "react";
import { api } from "../../net/api";
import type { Place } from "../../scene/slice";
import type { WorldDirectory } from "../../world/useWorldDirectory";
import { DEEP_LINK_NOTICES, deepLinkOutcome, slugFromPath } from "./deepLink";

export function useDeepLink(ready: boolean, directory: WorldDirectory, go: (next: Place) => Promise<void>): string | null {
  const [notice, setNotice] = useState<string | null>(null);
  const done = useRef(false);
  useEffect(() => {
    if (done.current || !ready || directory.houses === null) return;
    const slug = slugFromPath(window.location.pathname);
    done.current = true;
    if (!slug) return;
    void api.worldHouseBySlug(slug)
      .catch(() => null)
      .then((house) => {
        const outcome = deepLinkOutcome(house, directory.plazaDoors);
        if (outcome.kind === "enter") return go({ kind: "house", door: outcome.door, from: "plaza" });
        setNotice(DEEP_LINK_NOTICES[outcome.kind]);
      });
  }, [ready, directory, go]);
  return notice;
}
