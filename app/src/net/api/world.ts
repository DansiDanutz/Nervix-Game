/**
 * B3 world directory: GET /world/houses lists the open houses of verified,
 * non-suspended merchants and (M4) construction sites: unopened houses whose
 * owner holds the plot. The body is external data, so it is parsed here:
 * unknown fields, malformed or unverified entries and duplicate ids are
 * dropped, and accents that are not #rrggbb fall back to a default. Open
 * houses and construction sites are parsed apart, so a site can never become
 * an enterable door. No runtime imports: unit-tested with Node type stripping.
 */
import type { Call } from "./http";

export interface WorldHouse {
  readonly plotId: string;
  readonly propertyId: string;
  readonly merchantName: string;
  readonly verified: true;
  /** NervixPay confirmed the merchant's account; only then does the sign carry a check mark. */
  readonly nervixpayConfirmed?: boolean;
  readonly theme: string;
  readonly accent: string;
}

/** M4: a plot a member holds, drawn as scaffolding with a "Coming soon" sign; never a door. */
export interface ConstructionSite {
  readonly plotId: string;
  readonly propertyId: string;
}

/** One house as the /h/:slug deep link resolves it (GET /world/houses/:slug). */
export interface WorldHouseLink {
  readonly plotId: string;
  readonly propertyId: string;
  readonly slug: string;
  readonly stage: "open" | "construction";
}

export interface WorldDirectoryBody {
  readonly houses: readonly WorldHouse[];
  readonly sites: readonly ConstructionSite[];
}

export const DEFAULT_ACCENT = "#e8dcc0";
const MAX_NAME = 80;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const HEX = /^#[0-9a-fA-F]{6}$/;
const SLUG = /^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$/;

type Raw = Record<string, unknown>;
const isRecord = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v);
const isId = (v: unknown): v is string => typeof v === "string" && ID.test(v);

function parseEntry(raw: unknown): WorldHouse | null {
  // An entry without a stage comes from a pre-M4 server: those listed open houses only.
  if (!isRecord(raw) || raw.verified !== true || (raw.stage !== undefined && raw.stage !== "open")) return null;
  const { plotId, propertyId, merchantName, theme, accent } = raw;
  if (!isId(plotId) || !isId(propertyId) || typeof merchantName !== "string" || !merchantName.trim()) return null;
  return Object.freeze({
    plotId,
    propertyId,
    merchantName: merchantName.trim().slice(0, MAX_NAME),
    verified: true,
    nervixpayConfirmed: raw.nervixpayConfirmed === true,
    theme: isId(theme) ? theme : "merchant_house",
    accent: typeof accent === "string" && HEX.test(accent) ? accent : DEFAULT_ACCENT,
  });
}

/** First entry wins on a duplicate property or plot id. */
const firstOfEach = <T extends { plotId: string; propertyId: string }>(list: readonly T[]) =>
  list.filter((h, i) => list.findIndex((o) => o.propertyId === h.propertyId || o.plotId === h.plotId) === i);

/** The directory list from a response body; never throws. First entry wins on a duplicate id. */
export function parseWorldHouses(body: unknown): readonly WorldHouse[] {
  const list = isRecord(body) && Array.isArray(body.houses) ? body.houses : [];
  const parsed = list.map(parseEntry).filter((h): h is WorldHouse => h !== null);
  return Object.freeze(firstOfEach(parsed));
}

/** The construction sites in a /world/houses body; never throws. A plot an open house stands on is never a site. */
export function parseConstructionSites(body: unknown): readonly ConstructionSite[] {
  const list = isRecord(body) && Array.isArray(body.houses) ? body.houses : [];
  const open = new Set(parseWorldHouses(body).map((h) => h.plotId));
  const sites = list.flatMap((raw) => {
    if (!isRecord(raw) || raw.stage !== "construction" || !isId(raw.plotId) || !isId(raw.propertyId) || open.has(raw.plotId)) return [];
    return [Object.freeze({ plotId: raw.plotId, propertyId: raw.propertyId })];
  });
  return Object.freeze(firstOfEach(sites));
}

/** GET /world/houses/:slug's house, or null for anything this client does not understand. */
export function parseWorldHouseLink(body: unknown): WorldHouseLink | null {
  const h = isRecord(body) && isRecord(body.house) ? body.house : null;
  if (!h || !isId(h.plotId) || !isId(h.propertyId) || typeof h.slug !== "string" || !SLUG.test(h.slug)) return null;
  if (h.stage !== "open" && h.stage !== "construction") return null;
  if (h.stage === "open" && h.verified !== true) return null;
  return Object.freeze({ plotId: h.plotId, propertyId: h.propertyId, slug: h.slug, stage: h.stage });
}

export const worldEndpoints = (call: Call) => ({
  worldHouses: async () => parseWorldHouses(await call<unknown>("/world/houses")),
  /** One read of the directory: open houses and construction sites. */
  worldDirectory: async (): Promise<WorldDirectoryBody> => {
    const body = await call<unknown>("/world/houses");
    return Object.freeze({ houses: parseWorldHouses(body), sites: parseConstructionSites(body) });
  },
  /** The deep link's house; rejects (ApiError 404) when no shown house has this address. */
  worldHouseBySlug: async (slug: string) => parseWorldHouseLink(await call<unknown>(`/world/houses/${encodeURIComponent(slug)}`)),
});
