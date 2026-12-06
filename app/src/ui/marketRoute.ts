/**
 * The Market Corner's public page lives at the landing page's own URL with #market: a link guests
 * can share and open with no sign-in and no server route (the hash never reaches the server).
 * Pure; no runtime imports: unit-tested with Node type stripping.
 */
export const MARKET_HASH = "#market";

/** True when the page's hash asks for the Market Corner. */
export const isMarketHash = (hash: string): boolean => hash === MARKET_HASH;

/** The URL to put back when the page is closed: the same page and query, no hash. */
export const withoutHash = (pathname: string, search: string): string => `${pathname}${search}`;
