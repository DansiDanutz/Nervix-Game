/**
 * The merchant's own app and website, shown inside the game when its house is
 * entered. Pure: which addresses a house has, and whether a site's framing
 * headers (reported by the server) let this game show it.
 */
import type { House, SiteFraming } from "../net/api/types";

export type SiteKind = "app" | "website";
export interface HouseSite {
  readonly kind: SiteKind;
  readonly url: string;
  readonly host: string;
}
/** "unknown": the server could not read the site's headers, so the player may try. */
export type Embedding = "allowed" | "refused" | "unknown";

/**
 * The frame has its own origin's rights only: it cannot navigate the game or
 * reach its page. `allow-same-origin` gives the site its own cookies and
 * storage; siteOf never returns an address on the game's own origin, where that would be unsafe.
 */
export const SITE_SANDBOX = "allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox";

/** The server refuses these too (safeHouseSiteUrl); this covers an address stored before that rule. */
const NERVIXPAY_HOST = /(^|\.)nervixpay\.live\.?$/;

function siteOf(kind: SiteKind, raw: string | null | undefined, gameOrigin: string): HouseSite | null {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  if (url.hostname === new URL(gameOrigin).hostname) return null;
  if (NERVIXPAY_HOST.test(url.hostname)) return null; // a checkout never opens by itself inside a house
  return Object.freeze({ kind, url: url.href, host: url.hostname });
}

/** The house's app, then its website; an address used for both is listed once. */
export function houseSites(house: Pick<House, "appUrl" | "profile"> | null, gameOrigin: string): readonly HouseSite[] {
  if (!house) return [];
  const app = house.profile.display.showApp === false ? null : siteOf("app", house.appUrl, gameOrigin);
  const website = siteOf("website", house.profile.websiteUrl, gameOrigin);
  return [app, website?.url === app?.url ? null : website].filter((s): s is HouseSite => s !== null);
}

const portOf = (url: URL) => url.port || (url.protocol === "https:" ? "443" : "80");

/** One frame-ancestors source against the game's origin. Anything not understood does not match. */
function sourceMatches(source: string, game: URL): boolean {
  if (source === "*") return true;
  if (/^[a-z][a-z0-9+.-]*:$/i.test(source)) return source.toLowerCase() === game.protocol;
  const m = source.match(/^(?:(https?):\/\/)?(\*\.)?([a-z0-9.-]+)(?::(\d+|\*))?\/?$/i);
  if (!m) return false; // 'none', and 'self': the site is never on the game's origin
  const [, scheme, wildcard, rawHost, port] = m;
  // http://host also covers https, as in browsers; without a scheme the site's own (https) applies.
  const schemeOk = scheme?.toLowerCase() === "http" || game.protocol === "https:";
  const host = rawHost.toLowerCase();
  const hostOk = wildcard ? game.hostname.endsWith(`.${host}`) : game.hostname === host;
  const portOk = port === "*" || portOf(game) === (port ?? (game.protocol === "https:" ? "443" : "80"));
  return schemeOk && hostOk && portOk;
}

export function embeddingOf(framing: SiteFraming, gameOrigin: string): Embedding {
  if (!framing.known) return "unknown";
  if (framing.sameOriginOnly) return "refused";
  const game = new URL(gameOrigin);
  return framing.frameAncestors.every((list) => list.some((source) => sourceMatches(source, game))) ? "allowed" : "refused";
}
