/**
 * B1: a pending merchant's draft catalogue. Before the Business passport is
 * approved, a merchant member drafts its first listings through the /builders
 * routes, so the passport's offer step has one of its own listings to name.
 *
 * The open-source client is untrusted: it sends a listing's name, description,
 * price and currency, nothing else. Whether the caller may draft (an active
 * membership, its own merchant, a passport not yet approved, no live house) and
 * who may see a draft are the server's decisions. Drafts stay hidden from the
 * public until the merchant is verified and the house is published.
 */
import type { Call } from "./http";

export interface Catalogue {
  readonly id: string;
  readonly ownerId: string;
}

export interface DraftListingInput {
  readonly name: string;
  readonly description: string;
  readonly priceMinor: number;
  readonly currency: string;
}

export interface DraftListing {
  readonly id: string;
  readonly name: string;
  readonly priceMinor: number;
  readonly currency: string;
}

export class DraftCatalogueShapeError extends Error {
  constructor(what: string) {
    super(`unexpected catalogue response: ${what}`);
    this.name = "DraftCatalogueShapeError";
  }
}

type Rec = Record<string, unknown>;

function rec(value: unknown, what: string): Rec {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new DraftCatalogueShapeError(what);
  return value as Rec;
}

function text(value: unknown, what: string): string {
  if (typeof value !== "string" || value.length === 0) throw new DraftCatalogueShapeError(what);
  return value;
}

function parseCatalogue(value: unknown): Catalogue {
  const b = rec(value, "builder");
  return Object.freeze({ id: text(b.id, "builder.id"), ownerId: text(b.ownerId, "builder.ownerId") });
}

function parseCatalogues(body: unknown): readonly Catalogue[] {
  const list = rec(body, "body").builders;
  if (!Array.isArray(list)) throw new DraftCatalogueShapeError("builders");
  return Object.freeze(list.map(parseCatalogue));
}

function parseListing(body: unknown): DraftListing {
  const o = rec(rec(body, "body").offering, "offering");
  if (!Number.isSafeInteger(o.priceMinor) || (o.priceMinor as number) < 0) throw new DraftCatalogueShapeError("offering.priceMinor");
  return Object.freeze({ id: text(o.id, "offering.id"), name: text(o.name, "offering.name"), priceMinor: o.priceMinor as number, currency: text(o.currency, "offering.currency") });
}

/** The caller's own catalogue among those GET /builders lists (it also lists published shops'). */
export function ownCatalogue(catalogues: readonly Catalogue[], userId: string): Catalogue | null {
  if (!userId) return null;
  return catalogues.find((c) => c.ownerId === userId) ?? null;
}

const offeringsPath = (catalogueId: string) => `/builders/${encodeURIComponent(catalogueId)}/offerings`;

export const draftCatalogueEndpoints = (call: Call) => ({
  /**
   * Adds one draft listing to the caller's catalogue, making the catalogue (named after the
   * business) first when the caller has none. The server binds it to the caller's merchant.
   */
  addDraftListing: async (userId: string, businessName: string, listing: DraftListingInput): Promise<DraftListing> => {
    const mine = ownCatalogue(parseCatalogues(await call<unknown>("/builders")), userId)
      ?? parseCatalogue(rec(await call<unknown>("/builders", { name: businessName }), "body").builder);
    const { name, description, priceMinor, currency } = listing;
    return parseListing(await call<unknown>(offeringsPath(mine.id), { name, description, priceMinor, currency }));
  },
});

export type DraftCatalogueCalls = ReturnType<typeof draftCatalogueEndpoints>;
