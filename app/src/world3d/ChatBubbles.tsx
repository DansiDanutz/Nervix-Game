/**
 * CT3 speech bubbles in the scene: each speaker's latest place-chat line
 * (useChatBubbles) over their head, and each emote caption (useEmoting) the same way, through
 * the same bubble. A player never has two: the newer of their line and their emote replaces the
 * older (world/emotes.ts onePerPlayer). Remote bubbles sit at the speaker's latest
 * presence position; the local bubble follows the local player every frame
 * (playerState). Display only: no interaction, nothing persisted.
 */
import { useRef, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import type * as THREE from "three";
import type { RemotePlayer } from "../net/presenceCore";
import { BUBBLE_MS } from "../net/presenceChat";
import { useChatBubbles } from "../net/presenceChatStore";
import { useEmoting } from "../net/presenceEmoteStore";
import { playerState } from "../player/playerState";
import { bubbleAnchors, type BubbleAnchor } from "../world/chatBubbleAnchors";
import { emoteBubbles, onePerPlayer } from "../world/emotes";
import { SpeechBubble } from "./SpeechBubble";

function Bubble({ anchor }: { anchor: BubbleAnchor }) {
  return <SpeechBubble name={anchor.name} text={anchor.text} data-testid={`chat-bubble-${anchor.key}`} data-self={anchor.self} />;
}

/** An emote caption ("waves"): the same bubble, set in italics by its data-emote (ChatBubbles.css). */
function EmoteBubble({ anchor }: { anchor: BubbleAnchor }) {
  return <SpeechBubble name={anchor.name} text={anchor.text} data-testid="emote-bubble" data-emote={anchor.emote ?? ""} data-player={anchor.key} data-self={anchor.self} />;
}

function OverSelf({ children }: { children: ReactNode }) {
  const group = useRef<THREE.Group>(null);
  useFrame(() => {
    const { x, z } = playerState.ref.current;
    group.current?.position.set(x, 0, z);
  });
  return <group ref={group}>{children}</group>;
}

/** Over the local player, or at a remote speaker's latest presence position. */
function Anchored({ anchor, children }: { anchor: BubbleAnchor; children: ReactNode }) {
  if (anchor.self) return <OverSelf>{children}</OverSelf>;
  return <group position={[anchor.x ?? 0, 0, anchor.z ?? 0]}>{children}</group>;
}

export function ChatBubbles({ players }: { players: readonly RemotePlayer[] }) {
  const speech = onePerPlayer(useChatBubbles(), useEmoting(), BUBBLE_MS, Date.now());
  const said = bubbleAnchors(speech.chat, players);
  const emoted = bubbleAnchors(emoteBubbles(speech.emotes), players);
  return (
    <group name="chat_bubbles">
      {said.map((a) => (
        <Anchored key={a.key} anchor={a}>
          <Bubble anchor={a} />
        </Anchored>
      ))}
      {emoted.map((a) => (
        <Anchored key={`emote:${a.key}`} anchor={a}>
          <EmoteBubble anchor={a} />
        </Anchored>
      ))}
    </group>
  );
}
