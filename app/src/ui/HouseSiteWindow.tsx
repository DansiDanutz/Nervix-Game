import { useEffect, useRef } from "react";
import { useEscapeLayer } from "../input/useEscapeLayer";
import { SITE_SANDBOX } from "../world/houseSite";
import type { HouseSiteEntry } from "./useHouseSite";
import "./HouseSiteWindow.css";

const LABEL = { app: "Open app", website: "Visit website" } as const;

/** One line per site: opens it inside the house, or in a new tab when the site refuses to be shown here. */
export function HouseSiteLinks({ sites, onShow }: { sites: readonly HouseSiteEntry[]; onShow: (kind: HouseSiteEntry["kind"]) => void }) {
  if (!sites.length) return null;
  return (
    <div className="house-sites">
      {sites.map((s) => s.embedding === "refused" ? (
        <a key={s.kind} href={s.url} target="_blank" rel="noopener noreferrer" title={`${s.host} does not allow other pages to show it`}>
          {LABEL[s.kind]} in a new tab
        </a>
      ) : (
        <button key={s.kind} type="button" disabled={s.embedding === null} onClick={() => onShow(s.kind)}>
          {LABEL[s.kind]}
        </button>
      ))}
    </div>
  );
}

/** The merchant's own site in a window over the room. The address stays visible, so nobody mistakes it for the game. */
export function HouseSiteWindow({ site, name, onClose }: { site: HouseSiteEntry; name: string; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEscapeLayer(true, onClose);
  useEffect(() => {
    // Keys go back to the game when the window closes.
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    return () => (before?.isConnected ? before : document.body).focus();
  }, []);
  return (
    <section className="house-site" role="dialog" aria-label={`${name}: ${site.host}`} data-testid="house-site">
      <header>
        <strong>{name}</strong>
        <span className="house-site__host">{site.host}</span>
        <a href={site.url} target="_blank" rel="noopener noreferrer">New tab</a>
        <button ref={closeRef} type="button" onClick={onClose}>Back to the room</button>
      </header>
      {site.embedding === "unknown" && <p>If this stays empty, {site.host} does not allow it here. Use New tab.</p>}
      <iframe key={site.url} src={site.url} title={`${name} (${site.host})`} sandbox={SITE_SANDBOX} referrerPolicy="no-referrer" />
    </section>
  );
}
