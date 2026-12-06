import { Component, useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import { SkinnedAvatar, type LocomotionSource } from "../world3d/SkinnedAvatar";
import { SpeechBubble } from "../world3d/SpeechBubble";
import { ContactShadow } from "./ContactShadow";
import { FIGURE_HEIGHT_M } from "../player/avatarShape";
import { playerState } from "../player/playerState";
import { RECEPTIONIST, receptionistSpeaks, yawToward } from "./salonLook";
import { casinoAdmission, receptionLine, seatAllowed } from "./receptionDesk";
import { api } from "../net/api";

/** Still: the locomotion machine holds her on the idle clip, and idle_happy only while talking. */
const STILL: LocomotionSource = Object.freeze({ current: Object.freeze({ x: 0, z: 0, tMs: 0 }) });

type Spot = { x: number; z: number };

/** The hostess behind the salon's reception desk: an AV2 hero on an idle loop who speaks the chip check's answer to a player who walks up. */
function Hostess({ spot, onApproach }: { spot: Spot; onApproach: () => void }) {
  const speaking = useRef(false);
  const [speaks, setSpeaks] = useState(false);
  const desk = useSyncExternalStore(casinoAdmission.subscribe, casinoAdmission.get);
  const heading = yawToward(spot, RECEPTIONIST.faces);

  useFrame(({ camera }) => {
    const next = receptionistSpeaks(Math.hypot(camera.position.x - spot.x, camera.position.z - spot.z), speaking.current);
    if (next === speaking.current) return;
    speaking.current = next;
    setSpeaks(next);
    if (next) onApproach();
  });

  return (
    <group name="salon_receptionist" position={[spot.x, 0, spot.z]}>
      <SkinnedAvatar preset="burgundy" body={RECEPTIONIST.heroId} source={STILL} initialHeading={heading} listener={playerState.ref} rim />
      <ContactShadow height={FIGURE_HEIGHT_M} />
      {speaks && <SpeechBubble name={RECEPTIONIST.name} text={receptionLine(desk)} data-testid="receptionist-greeting" data-desk={desk.kind === "answered" ? desk.entry.status : desk.kind} />}
    </group>
  );
}

/** A broken hero GLB loses only the hostess, never the salon. */
class HostessBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    console.warn(`[salon] receptionist disabled: ${error.message}`);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * Asks the server for the chip check: once on arriving in the salon, and again each time a player who
 * was not admitted walks back up to the desk (after topping up, say). Lives outside the hostess's
 * error boundary, so a broken hero model never leaves the tables shut. Leaving the salon forgets the
 * answer, so the next visit checks again.
 */
function useChipCheck(): () => void {
  const inFlight = useRef(false);
  const alive = useRef(true);
  const check = useCallback(() => {
    if (inFlight.current || seatAllowed(casinoAdmission.get())) return;
    inFlight.current = true;
    casinoAdmission.set({ kind: "checking" });
    api.casinoEntry()
      .then((entry) => alive.current && casinoAdmission.set(entry ? { kind: "answered", entry } : { kind: "unavailable" }))
      .catch(() => alive.current && casinoAdmission.set({ kind: "unavailable" }))
      .finally(() => { inFlight.current = false; });
  }, []);
  useEffect(() => {
    alive.current = true;
    check();
    return () => {
      alive.current = false;
      casinoAdmission.reset();
    };
  }, [check]);
  return check;
}

export function Receptionist({ spot }: { spot: Spot }) {
  const check = useChipCheck();
  return (
    <HostessBoundary>
      <Hostess spot={spot} onApproach={check} />
    </HostessBoundary>
  );
}
