import { useCallback, useEffect, useRef, useState } from "react";
import { api, type QuestProgress, type Session } from "../net/api";
import type { Marker } from "../scene/marker";
import { LANDMARKS } from "../world/landmarks";
import { questRows, sealAt, stepAfterSeal, stepFor, type StepId, type WorldEvent } from "../world/questFlow";
import { errandOfStep, questErrand } from "../world/questErrand";

/** How long a recovered seal's line stays on the HUD. */
const NOTICE_MS = 9000;

interface QuestFlow {
  session: Session | null;
  quest: QuestProgress | null;
  /** The landmark the player stands at, on the plaza. */
  nearby: Marker | null;
  guideOpen: boolean;
  onQuest: (q: QuestProgress) => void;
}

/**
 * Moves the Lost Seals quest on as things happen in the world (world/questFlow.ts decides what to
 * report; the server decides whether it counts): reaching the fountain, opening the guide, and
 * recovering a seal, which also reports that seal's step so the next one unlocks.
 */
export function useQuestFlow({ session, quest, nearby, guideOpen, onQuest }: QuestFlow) {
  const [notice, setNotice] = useState<string | null>(null);
  /** One report in flight at a time: a second effect run must not send the same step again. */
  const reporting = useRef<StepId | null>(null);
  /**
   * The guide was opened while an earlier step was still being saved. The quest could not take
   * "consult the guide" yet, and the player may close the guide before it can: without this the
   * step was lost until they opened the guide a second time.
   */
  const guideSeenWhileSaving = useRef(false);
  const userId = session?.userId ?? null;

  const report = useCallback(
    (event: WorldEvent) => {
      const step = stepFor(quest, event);
      if (!userId || !step || reporting.current === step) return;
      reporting.current = step;
      void api
        .advance(userId, step)
        .then((r) => onQuest(r.progress))
        .catch(() => undefined)
        .finally(() => {
          reporting.current = null;
        });
    },
    [quest, userId, onQuest],
  );

  // What the townsfolk can point the way to (world/questErrand.ts): the step the quest waits on.
  const waitingOn = userId ? questRows(quest).find((row) => row.current)?.id ?? null : null;
  useEffect(() => {
    questErrand.set(errandOfStep(waitingOn));
    return () => questErrand.set(null);
  }, [waitingOn]);

  const nearbyId = nearby?.id ?? null;
  useEffect(() => {
    if (nearbyId) report({ kind: "near", landmark: nearbyId });
  }, [nearbyId, report]);

  useEffect(() => {
    if (guideOpen && reporting.current !== null) guideSeenWhileSaving.current = true;
    if (guideOpen) report({ kind: "guide-opened" });
  }, [guideOpen, report]);

  // `report` is rebuilt when the quest changes: the earlier step has now been saved.
  useEffect(() => {
    if (!guideSeenWhileSaving.current || reporting.current !== null) return;
    guideSeenWhileSaving.current = false;
    report({ kind: "guide-opened" });
  }, [report]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

  /** E or a tap on the prompt: recover the seal at the landmark in reach, if the quest allows it. */
  const recoverSeal = useCallback(() => {
    const seal = sealAt(quest, nearby?.seal);
    if (!userId || !seal) return;
    void api
      .collectSeal(userId, seal)
      .then(async (r) => {
        onQuest(r.progress);
        if (!r.progress.seals.includes(seal)) return;
        setNotice(LANDMARKS.find((l) => l.seal?.id === seal)?.seal?.recovered ?? null);
        const next = stepAfterSeal(r.progress, seal);
        if (next) onQuest((await api.advance(userId, next)).progress);
      })
      .catch(() => undefined);
  }, [quest, nearby, userId, onQuest]);

  return { notice, recoverSeal, canRecover: sealAt(quest, nearby?.seal) !== null };
}
