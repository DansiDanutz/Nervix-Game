/**
 * Public repository facts for the open-source badge (GET /meta/repo).
 *
 * The browser never calls api.github.com (that would leak visitor addresses and
 * break connect-src 'self'): this server asks once per 15 minutes, with a
 * generic User-Agent and nothing taken from any visitor's request, and every
 * visitor shares the cached answer. A website cannot star a repo on a
 * visitor's behalf (that needs GitHub OAuth, which this app does not add), so
 * the badge only links to the repo page.
 */

export const DEFAULT_REPO_URL = "https://github.com/DansiDanutz/Nervix-Game";
export const REPO_URL_ENV = "NERVIX_REPO_URL";
export const REPO_CACHE_MS = 15 * 60_000;
/** After a failed refresh the next try waits this long, so a dead upstream is not hit on every request. */
export const REPO_RETRY_MS = 60_000;
export const REPO_FETCH_TIMEOUT_MS = 3000;
export const REPO_USER_AGENT = "nervix-world-server";

const GITHUB_REPO = /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/;
const LICENSE_ID = /^[A-Za-z0-9.+-]{1,40}$/;

/** { url, owner, repo } from the constant or the env override; throws on anything but an https github.com repo URL. */
export function repoConfig(env = process.env) {
  const raw = String(env?.[REPO_URL_ENV] ?? "").trim().replace(/\/+$/, "") || DEFAULT_REPO_URL;
  const match = GITHUB_REPO.exec(raw);
  if (!match) throw new Error(`${REPO_URL_ENV} must be an https://github.com/<owner>/<repo> URL`);
  return Object.freeze({ url: raw, owner: match[1], repo: match[2] });
}

/** The fields this server trusts from the upstream body; null when the body is not a repository. */
function parseUpstream(body) {
  const stars = body?.stargazers_count;
  if (!Number.isInteger(stars) || stars < 0) return null;
  const spdx = body?.license?.spdx_id;
  return { stars, license: typeof spdx === "string" && LICENSE_ID.test(spdx) ? spdx : null };
}

/** { get() }: the cached { url, stars, license }. Never throws; stars and license are null until a fetch has succeeded. */
export function createRepoMeta({
  env = process.env,
  fetchImpl = globalThis.fetch,
  now = Date.now,
  timeoutMs = REPO_FETCH_TIMEOUT_MS,
} = {}) {
  const { url, owner, repo } = repoConfig(env);
  let good = null; // last successful { stars, license }
  let validUntil = 0;
  let inflight = null;
  const view = () => Object.freeze({ url, stars: good?.stars ?? null, license: good?.license ?? null });

  async function refresh() {
    try {
      const res = await fetchImpl(`https://api.github.com/repos/${owner}/${repo}`, {
        headers: { Accept: "application/vnd.github+json", "User-Agent": REPO_USER_AGENT },
        signal: AbortSignal.timeout(timeoutMs),
      });
      const parsed = res.ok ? parseUpstream(await res.json()) : null;
      if (parsed) {
        good = parsed;
        validUntil = now() + REPO_CACHE_MS;
        return;
      }
    } catch {
      // Upstream down, slow or not JSON: serve the last good value below.
    }
    validUntil = now() + REPO_RETRY_MS;
  }

  return Object.freeze({
    async get() {
      if (now() >= validUntil) {
        inflight ??= refresh().finally(() => { inflight = null; });
        await inflight;
      }
      return view();
    },
  });
}
