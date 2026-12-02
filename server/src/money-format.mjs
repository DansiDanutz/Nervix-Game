/**
 * Money for display. Amounts are integer minor units (never a float) with an
 * ISO-4217 code; this words them the way the client's price labels do,
 * "39.99 EUR", using integer division and remainder only.
 *
 * A currency is listed only when its ISO-4217 exponent is known and is also
 * what the house stores. Every price editor in the client stores 100 minor
 * units per major unit whatever the currency (app/src/ui/listingEditModel.ts,
 * parsePrice), so a zero-decimal (JPY) or three-decimal (KWD) amount has two
 * possible readings. For those, and for any code not listed, formatPrice
 * returns null: saying no price is better than saying a wrong one.
 */

/** Decimal places (ISO-4217 minor-unit exponent) per currency code. */
export const CURRENCY_EXPONENTS = Object.freeze({
  EUR: 2, USD: 2, GBP: 2, RON: 2, CHF: 2, PLN: 2, CZK: 2, HUF: 2, BGN: 2,
  SEK: 2, NOK: 2, DKK: 2, MDL: 2, UAH: 2, TRY: 2, CAD: 2, AUD: 2, NZD: 2,
});

/** The largest ISO-4217 exponent in use. */
const EXPONENT_MAX = 4;
const DECIMAL_BASE = 10n;

const isExponent = (value) => Number.isInteger(value) && value >= 0 && value <= EXPONENT_MAX;
const isAmountMinor = (value) => Number.isSafeInteger(value) && value >= 0;

/** "12.34" for 1234 minor units at exponent 2; null unless both are whole and in range. */
export function formatMinorUnits(amountMinor, exponent) {
  if (!isAmountMinor(amountMinor) || !isExponent(exponent)) return null;
  const units = BigInt(amountMinor);
  const unitsPerMajor = DECIMAL_BASE ** BigInt(exponent);
  const major = units / unitsPerMajor;
  if (exponent === 0) return String(major);
  return `${major}.${String(units % unitsPerMajor).padStart(exponent, "0")}`;
}

/** The listed code of a currency written in any case ("eur" is "EUR"), or null when it is not listed. */
export function currencyCode(currency) {
  const code = typeof currency === "string" ? currency.trim().toUpperCase() : "";
  return Object.hasOwn(CURRENCY_EXPONENTS, code) ? code : null;
}

/** "39.99 EUR" for 3999 minor units of EUR; null when the amount or the currency cannot be worded safely. */
export function formatPrice(amountMinor, currency) {
  const code = currencyCode(currency);
  if (code === null) return null;
  const amount = formatMinorUnits(amountMinor, CURRENCY_EXPONENTS[code]);
  return amount === null ? null : `${amount} ${code}`;
}
