/**
 * Open-source badge facts: GET /meta/repo (the server fetches and caches them from GitHub; the browser
 * never calls GitHub). The body is parsed here, so a bad or missing answer still leaves a working
 * link to the repository. No runtime imports: unit-tested with Node type stripping.
 */
import type { Call } from "./http";

export interface RepoMeta {
  readonly url: string;
  readonly stars: number | null;
  readonly license: string | null;
}

/** Used when the server cannot say; the server's own config (NERVIX_REPO_URL) wins when it answers. */
export const DEFAULT_REPO_URL = "https://github.com/DansiDanutz/Nervix-Game";

const GITHUB_REPO = /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const LICENSE_ID = /^[A-Za-z0-9.+-]{1,40}$/;

export function parseRepoMeta(body: unknown): RepoMeta {
  const raw = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  const { url, stars, license } = raw;
  return Object.freeze({
    url: typeof url === "string" && GITHUB_REPO.test(url) ? url : DEFAULT_REPO_URL,
    stars: typeof stars === "number" && Number.isInteger(stars) && stars >= 0 ? stars : null,
    license: typeof license === "string" && LICENSE_ID.test(license) ? license : null,
  });
}

export const metaEndpoints = (call: Call) => ({
  /** Never rejects: the badge works (without a count) when the route is down. */
  repoMeta: async (): Promise<RepoMeta> => parseRepoMeta(await call<unknown>("/meta/repo").catch(() => null)),
});
