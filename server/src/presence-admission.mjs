/**
 * Presence admission bounds beyond the global socket cap: open sockets per
 * client address, and a deadline by which a socket must join. Both are off
 * unless configured (the public demo turns them on, see public-demo.mjs), so
 * local development with many loopback sockets (fixture walkers) is unchanged.
 */

/** Per-address open-socket counts. `admit` is false once `address` holds `max` sockets; `release` frees one. */
export function createAddressCounter(max) {
  const counts = new Map();
  const limited = Number.isFinite(max) && max > 0;
  return Object.freeze({
    admit(address) {
      if (!limited) return true;
      const open = counts.get(address) ?? 0;
      if (open >= max) return false;
      counts.set(address, open + 1);
      return true;
    },
    release(address) {
      if (!limited) return;
      const open = (counts.get(address) ?? 0) - 1;
      if (open > 0) counts.set(address, open);
      else counts.delete(address);
    },
    size: () => counts.size,
  });
}

/**
 * Tracks when each socket opened; `overdue(now, isJoined)` lists sockets that
 * have not joined within `deadlineMs`. A non-positive deadline disables it.
 */
export function createJoinDeadline(deadlineMs) {
  const openedAt = new Map();
  const enabled = Number.isFinite(deadlineMs) && deadlineMs > 0;
  return Object.freeze({
    enabled,
    opened(ws, now) {
      if (enabled) openedAt.set(ws, now);
    },
    forget(ws) {
      openedAt.delete(ws);
    },
    overdue(now, isJoined) {
      const late = [];
      for (const [ws, at] of openedAt) {
        if (isJoined(ws)) openedAt.delete(ws);
        else if (now - at >= deadlineMs) late.push(ws);
      }
      return late;
    },
  });
}
