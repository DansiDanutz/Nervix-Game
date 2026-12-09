/**
 * The table app URL for this build: VITE_TABLE_APP_URL, or
 * https://dangg.live when unset. Only https is allowed (http for localhost in
 * dev), with no credentials in the URL.
 */
import { validateTableAppUrl, type UrlCheck } from "./tableAppLauncher";
import { withReturnQuery } from "./returnPoint";

export const tableAppUrl = (): UrlCheck =>
  validateTableAppUrl(import.meta.env.VITE_TABLE_APP_URL, import.meta.env.DEV === true);

/** The table app URL for a sit, with this page's return address on the query string. */
export function tableAppLaunchUrl(pageHref: string): UrlCheck {
  const base = tableAppUrl();
  if (!base.ok) return base;
  try {
    return validateTableAppUrl(withReturnQuery(base.url, pageHref), import.meta.env.DEV === true);
  } catch {
    return base;
  }
}
