/**
 * Presence frames and filters, free of React and of relative value imports,
 * so `node --test` loads this module as is. The hook lives in ./presence.
 */

/**
 * A player as the server broadcasts it: exactly server/src/presence-privacy.mjs PUBLIC_FIELDS
 * (id, name, preset, body, place, x, z, yaw). `id` is an opaque per-connection handle, never a user id.
 * `yaw` is the look yaw (forward = (-sin yaw, -cos yaw), cameraRig.moveVector).
 */
export interface RemotePlayer {
  id: string;
  name: string;
  /** Legacy, no longer broadcast (C9). Never read it. */
  district?: string;
  /** Shared contract place id (plaza, openpoker, prop_*). */
  place: string;
  /** Avatar preset id from shared/contracts/avatar-presets.json. */
  preset: string;
  /** Body id from shared/contracts/avatar-bodies.json: "k1" or an AV2 hero. Absent means k1. */
  body?: string;
  x: number;
  z: number;
  yaw: number;
  /** Legacy, no longer broadcast (C9): samples arrive in order on the socket. Never read it. */
  seq?: number;
}

/**
 * Same-origin by default, through the Vite `/presence` WebSocket proxy, so the
 * session cookie reaches the upgrade. An explicit VITE_WS_URL still wins.
 */
export function presenceUrl(location: { protocol: string; host: string }, override?: string): string {
  if (override) return override;
  const scheme = location.protocol === "https:" ? "wss:" : "ws:";
  return `${scheme}//${location.host}/presence`;
}

/** The legacy join frame (district only). Identity comes from the session cookie, so no id or name is sent. */
export function joinMessage(district: string): { type: "join"; district: string } {
  return { type: "join", district };
}

/** The body id every player falls back to: shared/contracts/avatar-bodies.json default (A15 Traveler). */
export const FALLBACK_BODY = "a15_traveler";

/**
 * The wire is untrusted: a body outside the client's contract list (anything unknown, a URL, a
 * non-string, none at all) becomes K1 before any renderer reads it. `isBody` is isAvatarBodyId.
 * Players that are already valid keep their identity.
 */
export function withValidBody(players: RemotePlayer[], isBody: (value: unknown) => boolean): RemotePlayer[] {
  return players.map((p) => (isBody(p.body) ? p : { ...p, body: FALLBACK_BODY }));
}

/** One avatar per player id; a player with several open tabs keeps their latest position. */
export function uniqueById(players: RemotePlayer[]): RemotePlayer[] {
  return [...new Map(players.map((p) => [p.id, p] as const)).values()];
}

/** Everyone except this connection. Until the server names us, show nobody (no self ghost). */
export function othersOf(players: RemotePlayer[], selfHandle: string | null): RemotePlayer[] {
  if (!selfHandle) return [];
  return uniqueById(players).filter((p) => p.id !== selfHandle);
}

/**
 * Closes a socket we no longer want. Handlers are detached first, so its late
 * onclose or onmessage can never clear or overwrite the new socket's state.
 */
export function retireSocket(ws: WebSocket | null): void {
  if (!ws) return;
  ws.onopen = null;
  ws.onmessage = null;
  ws.onclose = null;
  ws.onerror = null;
  // Session refresh can retire a socket before its handshake finishes.
  if (ws.readyState === 0) {
    ws.onopen = () => {
      ws.onopen = null;
      ws.close();
    };
    return;
  }
  ws.close();
}
