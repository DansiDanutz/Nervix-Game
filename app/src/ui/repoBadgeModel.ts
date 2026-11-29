/** Text for the open-source badge. Pure, so it is unit-tested with Node type stripping. */

/** Outbound links open a new tab and give GitHub neither the opener nor the referrer. */
export const LINK_REL = "noopener noreferrer";

/** 999 -> "999", 1234 -> "1.2k", 1250000 -> "1.3M". */
export function formatStars(stars: number): string {
  const compact = (value: number, unit: string) => `${Number(value.toFixed(1))}${unit}`;
  if (stars >= 1_000_000) return compact(stars / 1_000_000, "M");
  if (stars >= 1000) return compact(stars / 1000, "k");
  return String(stars);
}

export function badgeLabels(stars: number | null) {
  if (stars === null) return { count: null, starAria: "Star Nervix World on GitHub (opens in a new tab)" };
  return {
    count: formatStars(stars),
    starAria: `Star Nervix World on GitHub, ${stars} ${stars === 1 ? "star" : "stars"} (opens in a new tab)`,
  };
}
