/**
 * The OpenPlayers app URL for this build: VITE_OPENPLAYERS_URL, or
 * https://dangg.live when unset. Only https is allowed (http for localhost in
 * dev), with no credentials in the URL.
 */
import { validateOpenPlayersUrl, type UrlCheck } from "./openPlayersLauncher";

export const openPlayersUrl = (): UrlCheck =>
  validateOpenPlayersUrl(import.meta.env.VITE_OPENPLAYERS_URL, import.meta.env.DEV === true);
