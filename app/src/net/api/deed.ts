/**
 * The Deed flow (M4): the owner's deed (GET /me/deed), the street plots a
 * member may hold, holding and releasing one, the wizard's draft, and opening
 * or closing the shop.
 *
 * The open-source client is untrusted: it sends a plot id, a name, an address,
 * a welcome and an interior choice, and nothing else. Every status, hold,
 * expiry and verdict (whether the shop may open) is the server's. The parsers
 * reject a shape they do not know (DeedShapeError) instead of repairing it.
 */
import type { Call } from "./http";

export const STAGES = ["construction", "open", "closed"] as const;
export type Stage = (typeof STAGES)[number];
export const MERCHANT_STATUSES = ["pending", "verified", "suspended"] as const;
export type MerchantStatus = (typeof MERCHANT_STATUSES)[number];
export const THEMES = ["salon", "workshop", "gallery", "cafe"] as const;
export type Theme = (typeof THEMES)[number];

export interface DeedHouse {
  readonly propertyId: string;
  readonly plotId: string | null;
  readonly stage: Stage;
  readonly slug: string | null;
  readonly publishedAt: string | null;
}

export interface DeedHold {
  readonly plotId: string;
  readonly propertyId: string;
  readonly expiresAt: string;
}

export interface DeedProfile {
  readonly welcome: string | null;
  readonly theme: Theme | null;
  readonly accent: string | null;
}

export interface Deed {
  readonly member: boolean;
  readonly foundingMerchant?: boolean;
  readonly merchant: { readonly id: string; readonly name: string; readonly status: MerchantStatus } | null;
  readonly house: DeedHouse | null;
  readonly hold: DeedHold | null;
  readonly profile: DeedProfile | null;
  readonly passportStatus: string | null;
  /** The server's first reason the shop may not open now; null when it may. */
  readonly publishBlocker: string | null;
  readonly holdTtlMinutes: number;
  /** B4: the shop name and address are locked to the verified business name (false from an older server). */
  readonly nameLocked: boolean;
}

export interface StreetPlot {
  readonly plotId: string;
  readonly district: string;
}

export interface DraftInput {
  readonly name?: string;
  readonly slug?: string;
  readonly welcome?: string;
  readonly decor?: { readonly theme?: Theme; readonly accent?: string };
}

export class DeedShapeError extends Error {
  constructor(what: string) {
    super(`unexpected deed response: ${what}`);
    this.name = "DeedShapeError";
  }
}

type Rec = Record<string, unknown>;
const ID = /^[A-Za-z0-9_:-]{1,64}$/;
const HEX = /^#[0-9a-fA-F]{6}$/;

function rec(value: unknown, what: string): Rec {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new DeedShapeError(what);
  return value as Rec;
}

const nullable = <T>(value: unknown, parse: (v: unknown) => T): T | null => (value === null || value === undefined ? null : parse(value));

function id(value: unknown, what: string): string {
  if (typeof value !== "string" || !ID.test(value)) throw new DeedShapeError(what);
  return value;
}

function text(value: unknown, what: string): string {
  if (typeof value !== "string" || value.length === 0) throw new DeedShapeError(what);
  return value;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], what: string): T {
  if (!allowed.includes(value as T)) throw new DeedShapeError(what);
  return value as T;
}

function parseHouse(value: unknown): DeedHouse {
  const h = rec(value, "house");
  return Object.freeze({
    propertyId: id(h.propertyId, "house.propertyId"),
    plotId: nullable(h.plotId, (v) => id(v, "house.plotId")),
    stage: oneOf(h.stage, STAGES, "house.stage"),
    slug: nullable(h.slug, (v) => text(v, "house.slug")),
    publishedAt: nullable(h.publishedAt, (v) => text(v, "house.publishedAt")),
  });
}

function parseHold(value: unknown): DeedHold {
  const h = rec(value, "hold");
  return Object.freeze({ plotId: id(h.plotId, "hold.plotId"), propertyId: id(h.propertyId, "hold.propertyId"), expiresAt: text(h.expiresAt, "hold.expiresAt") });
}

function parseProfile(value: unknown): DeedProfile {
  const p = rec(value, "profile");
  const decor = p.decor && typeof p.decor === "object" ? (p.decor as Rec) : {};
  return Object.freeze({
    welcome: typeof p.welcome === "string" ? p.welcome : null,
    theme: THEMES.includes(decor.theme as Theme) ? (decor.theme as Theme) : null,
    accent: typeof decor.accent === "string" && HEX.test(decor.accent) ? decor.accent : null,
  });
}

function parseMerchant(value: unknown): Deed["merchant"] {
  const m = rec(value, "merchant");
  return Object.freeze({ id: id(m.id, "merchant.id"), name: text(m.name, "merchant.name"), status: oneOf(m.status, MERCHANT_STATUSES, "merchant.status") });
}

/** GET /me/deed. */
export function parseDeed(body: unknown): Deed {
  const b = rec(body, "body");
  if (typeof b.member !== "boolean") throw new DeedShapeError("member");
  if (!Number.isSafeInteger(b.holdTtlMinutes) || (b.holdTtlMinutes as number) <= 0) throw new DeedShapeError("holdTtlMinutes");
  if (b.nameLocked !== undefined && typeof b.nameLocked !== "boolean") throw new DeedShapeError("nameLocked");
  if (b.foundingMerchant !== undefined && typeof b.foundingMerchant !== "boolean") throw new DeedShapeError("foundingMerchant");
  const passport = nullable(b.passport, (v) => text(rec(v, "passport").status, "passport.status"));
  return Object.freeze({
    member: b.member,
    ...(b.foundingMerchant === true ? { foundingMerchant: true } : {}),
    merchant: nullable(b.merchant, parseMerchant),
    house: nullable(b.house, parseHouse),
    hold: nullable(b.hold, parseHold),
    profile: nullable(b.profile, parseProfile),
    passportStatus: passport,
    publishBlocker: nullable(b.publishBlocker, (v) => text(v, "publishBlocker")),
    holdTtlMinutes: b.holdTtlMinutes as number,
    nameLocked: b.nameLocked === true,
  });
}

/** GET /plots/available. */
export function parsePlots(body: unknown): readonly StreetPlot[] {
  const b = rec(body, "body");
  if (!Array.isArray(b.plots)) throw new DeedShapeError("plots");
  return Object.freeze(b.plots.map((raw) => {
    const p = rec(raw, "plot");
    return Object.freeze({ plotId: id(p.plotId, "plot.plotId"), district: text(p.district, "plot.district") });
  }));
}

const housePath = (propertyId: string, action: string) => `/houses/${encodeURIComponent(propertyId)}/${action}`;
const plotPath = (plotId: string) => `/plots/${encodeURIComponent(plotId)}/hold`;

export const deedEndpoints = (call: Call) => ({
  myDeed: async () => parseDeed(await call<unknown>("/me/deed")),
  claimFoundingHouse: async () => { await call<unknown>("/me/deed/founding-merchant", {}); },
  availablePlots: async () => parsePlots(await call<unknown>("/plots/available")),
  holdPlot: async (plotId: string) => parseHouse(rec(await call<unknown>(plotPath(plotId), {}), "body").house),
  releasePlot: async (plotId: string) => { await call<unknown>(plotPath(plotId), {}, "DELETE"); },
  saveDraft: async (propertyId: string, draft: DraftInput) => parseHouse(rec(await call<unknown>(housePath(propertyId, "draft"), draft, "PATCH"), "body").house),
  publish: async (propertyId: string) => parseHouse(rec(await call<unknown>(housePath(propertyId, "publish"), {}), "body").house),
  unpublish: async (propertyId: string) => parseHouse(rec(await call<unknown>(housePath(propertyId, "unpublish"), {}), "body").house),
});

export type DeedCalls = ReturnType<typeof deedEndpoints>;
