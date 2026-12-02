/**
 * The range of a Postgres `integer` (int4) column, and the one check every
 * client-supplied integer bound for such a column passes before it is stored.
 * Money is integer minor units in int4 columns, so this is also the largest
 * amount the platform can hold. Pure.
 */

export const MAX_INT4 = 2147483647;
export const MIN_INT4 = -2147483648;

/**
 * True for a plain integer number from `min` to `max` (by default the whole
 * int4 range). A numeric string, a float, NaN, Infinity, null, a boolean and
 * an array are all refused: nothing is coerced.
 */
export function isInt4(value, { min = MIN_INT4, max = MAX_INT4 } = {}) {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

/** True for a non-negative int4: an amount in minor units, a quantity or a cap. */
export function isInt4Amount(value) {
  return isInt4(value, { min: 0 });
}
