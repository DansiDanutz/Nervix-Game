/**
 * The table app URL for this build: VITE_TABLE_APP_URL, or
 * https://dangg.live when unset. Only https is allowed (http for localhost in
 * dev), with no credentials in the URL.
 */
import { validateTableAppUrl, type UrlCheck } from "./tableAppLauncher";

export const tableAppUrl = (): UrlCheck =>
  validateTableAppUrl(import.meta.env.VITE_TABLE_APP_URL, import.meta.env.DEV === true);
