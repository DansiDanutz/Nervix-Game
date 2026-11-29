import "./RepoBadge.css";
import { badgeLabels, LINK_REL } from "./repoBadgeModel";
import { useRepoMeta } from "./useRepoMeta";

/** The GitHub mark (Octicons mark-github, 16px). */
function GithubMark() {
  return (
    <svg className="repo-badge__mark" viewBox="0 0 16 16" width="18" height="18" aria-hidden="true" focusable="false">
      <path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 2-.27c.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  );
}

/**
 * "Open source" + "Star" with the live count. Both are plain links to the repository in a new tab, where a
 * signed-in GitHub visitor stars it with one click: a page cannot star on a visitor's behalf without GitHub
 * OAuth, and no GitHub script or frame is loaded here. `corner` floats over the world (compact icons on
 * phones); `inline` sits in a card on the landing screen. `liftForPad` clears the door pad on desktop.
 */
export function RepoBadge({ variant, liftForPad = false }: { variant: "corner" | "inline"; liftForPad?: boolean }) {
  const { url, stars } = useRepoMeta();
  const { count, starAria } = badgeLabels(stars);
  return (
    <div className={`repo-badge repo-badge--${variant}${liftForPad ? " is-lifted" : ""}`} data-testid="repo-badge">
      <a className="repo-badge__link" href={url} target="_blank" rel={LINK_REL} data-testid="repo-badge-open"
        aria-label="Nervix World is open source: view the code on GitHub (opens in a new tab)">
        <GithubMark />
        <span className="repo-badge__text">Open source</span>
      </a>
      <a className="repo-badge__star" href={url} target="_blank" rel={LINK_REL} data-testid="repo-badge-star" aria-label={starAria}>
        <span aria-hidden="true">★</span>
        <span className="repo-badge__text" aria-hidden="true">Star</span>
        {count !== null && <span className="repo-badge__count" data-testid="repo-badge-count" aria-hidden="true">{count}</span>}
      </a>
    </div>
  );
}
