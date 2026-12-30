import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, type House } from "../net/api";
import { productSelection } from "./ProductCardModel";
import { embeddingOf, houseSites, type Embedding, type HouseSite, type SiteKind } from "../world/houseSite";

export interface HouseSiteEntry extends HouseSite {
  /** null while the server is still checking. */
  readonly embedding: Embedding | null;
}

/** A slower answer no longer belongs to the act of entering. */
const AUTO_OPEN_MS = 2500;

/** True while the player is typing or reading a product: the site must not open over that. */
const playerIsBusy = () =>
  productSelection.get() !== null || !!document.activeElement?.closest("input, textarea, select, [contenteditable]");

/**
 * The house's sites and which one is open. Entering a house opens its first
 * site as soon as the server says it may be shown here; a site that refuses or
 * could not be checked never opens by itself, and neither does an address the owner changes while inside.
 */
export function useHouseSite(house: House | null) {
  const origin = window.location.origin;
  const propertyId = house?.propertyId ?? null;
  const key = houseSites(house, origin).map((s) => `${s.kind} ${s.url}`).join("\n");
  // Same addresses, same list: an owner's edit elsewhere in the house does not reopen the site.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const sites = useMemo(() => houseSites(house, origin), [propertyId, key, origin]);
  const [checked, setChecked] = useState<Partial<Record<SiteKind, Embedding>>>({});
  const enteredRef = useRef<string | null>(null);
  const [openKind, setOpenKind] = useState<SiteKind | null>(null);

  useEffect(() => {
    setChecked({});
    setOpenKind(null);
    if (!propertyId) {
      enteredRef.current = null;
      return;
    }
    let alive = true;
    const entering = enteredRef.current !== propertyId;
    enteredRef.current = propertyId;
    const since = performance.now();
    sites.forEach((site, i) => {
      api.houseSite(propertyId, site.kind)
        .then((r) => (r.url === site.url ? embeddingOf(r.framing, origin) : "unknown"))
        .catch((): Embedding => "unknown")
        .then((embedding) => {
          if (!alive) return;
          setChecked((prev) => ({ ...prev, [site.kind]: embedding }));
          const mayOpen = entering && i === 0 && embedding === "allowed" && performance.now() - since < AUTO_OPEN_MS && !playerIsBusy();
          if (mayOpen) setOpenKind((now) => now ?? site.kind);
        });
    });
    return () => {
      alive = false;
    };
  }, [propertyId, sites, origin]);

  const entries: readonly HouseSiteEntry[] = sites.map((s) => ({ ...s, embedding: checked[s.kind] ?? null }));
  const close = useCallback(() => setOpenKind(null), []);
  return { sites: entries, open: entries.find((s) => s.kind === openKind) ?? null, show: setOpenKind, close };
}
