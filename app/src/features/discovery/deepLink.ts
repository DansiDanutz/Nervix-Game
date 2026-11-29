/**
 * Shop deep links (M4): /h/<slug> opens that shop. Pure: the path is read,
 * the server says which house the address names (GET /world/houses/:slug),
 * and the plaza doors say whether it can be walked into now. No runtime
 * imports, so Node tests it.
 */
const SHOP_PATH = /^\/h\/([a-z0-9][a-z0-9-]{1,46}[a-z0-9])\/?$/;

/** The shop address in a /h/<slug> path; null for every other path. */
export function slugFromPath(pathname: string): string | null {
  const m = SHOP_PATH.exec(pathname);
  return m ? m[1] : null;
}

interface LinkHouse {
  readonly propertyId: string;
  readonly stage: "open" | "construction";
}

interface Door {
  readonly propertyId: string;
}

export type DeepLinkOutcome<D extends Door> =
  | { readonly kind: "enter"; readonly door: D }
  | { readonly kind: "soon" }
  | { readonly kind: "missing" };

export const DEEP_LINK_NOTICES = Object.freeze({
  soon: "This shop is still being built. Coming soon!",
  missing: "No open shop has this address.",
});

/** Where a deep link leads: the open shop's door, a "Coming soon" site, or nowhere. */
export function deepLinkOutcome<D extends Door>(house: LinkHouse | null, doors: readonly D[]): DeepLinkOutcome<D> {
  if (!house) return Object.freeze({ kind: "missing" });
  if (house.stage === "construction") return Object.freeze({ kind: "soon" });
  const door = doors.find((d) => d.propertyId === house.propertyId);
  return door ? Object.freeze({ kind: "enter", door }) : Object.freeze({ kind: "missing" });
}
