import type { CDPSession, Page } from "@playwright/test";

/**
 * Pause other world pages (Chromium lifecycle freeze: no rAF, no timers) while `run` boots or drives
 * one page. Under SwiftShader every page shares one GPU process, so a page steadily rendering the
 * plaza can starve another page's renderer creation and first frame. The frozen pages are always
 * resumed, also when `run` fails.
 */
export async function whileFrozen<T>(others: readonly Page[], run: () => Promise<T>): Promise<T> {
  const sessions: CDPSession[] = await Promise.all(others.map((p) => p.context().newCDPSession(p)));
  await Promise.all(sessions.map((s) => s.send("Page.setWebLifecycleState", { state: "frozen" })));
  try {
    return await run();
  } finally {
    await Promise.all(sessions.map(async (s) => {
      await s.send("Page.setWebLifecycleState", { state: "active" });
      await s.detach();
    }));
  }
}
