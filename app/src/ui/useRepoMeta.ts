import { useEffect, useState } from "react";
import { api, type RepoMeta } from "../net/api";
import { DEFAULT_REPO_URL } from "../net/api/meta";

const FALLBACK: RepoMeta = Object.freeze({ url: DEFAULT_REPO_URL, stars: null, license: null });
let pending: Promise<RepoMeta> | null = null;

/** One read per page load, shared by every badge. The server caches the GitHub answer for 15 minutes. */
const load = () => (pending ??= api.repoMeta());

/** The repo link and star count; the link works from the first render, the count arrives when known. */
export function useRepoMeta(): RepoMeta {
  const [meta, setMeta] = useState<RepoMeta>(FALLBACK);
  useEffect(() => {
    let live = true;
    void load().then((m) => { if (live) setMeta(m); });
    return () => { live = false; };
  }, []);
  return meta;
}
