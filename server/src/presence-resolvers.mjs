/**
 * Store-backed lookups for presence (C3): is a prop_* id a real property, and
 * which avatar preset and hero body has a user stored (C5, `store.getAvatar(userId)` -> { preset, body } | null). Without
 * a store (in-memory demo) there are no extra properties and no stored preset,
 * so presence falls back to the contract places and a deterministic preset.
 *
 * Only published properties open a room: a draft house id reveals nobody.
 * The preset and body are read at join and again when PUT /me/avatar calls
 * presence.refreshUser, so a saved change shows to others without a reconnect. The C9 privacy
 * settings are read the same way, once per connection.
 *
 * src/index.mjs passes these to attachPresence next to resolveSession.
 */

export function presenceStoreResolvers(ctx) {
  const store = () => ctx.db.store;
  // Each lookup reads the store itself. A shared in-flight read could hand the refresh after
  // PUT /me/avatar a row read before the save, so others would keep seeing the old body.
  const avatarOf = (s, userId) => Promise.resolve(s.getAvatar(userId));
  return Object.freeze({
    async isKnownProperty(propertyId) {
      const s = store();
      if (!s?.getProperty) return false;
      return (await s.getProperty(propertyId))?.published === true; // drafts get no room
    },
    /** C9: the user's presence privacy settings ({ hideName, anonymous }) or null. Errors reach presence, which fails closed. */
    async resolvePrivacy(userId) {
      const s = store();
      if (!userId || typeof s?.getPresenceSettings !== "function") return null;
      const row = await s.getPresenceSettings(userId);
      return row ? Object.freeze({ hideName: row.hideName, anonymous: row.anonymous }) : null;
    },
    async resolvePreset(userId) {
      const s = store();
      if (!userId || typeof s?.getAvatar !== "function") return null;
      return (await avatarOf(s, userId))?.preset ?? null;
    },
    /** The saved hero body id or null; presence checks it against the contract and falls back to K1. */
    async resolveBody(userId) {
      const s = store();
      if (!userId || typeof s?.getAvatar !== "function") return null;
      return (await avatarOf(s, userId))?.body ?? null;
    },
  });
}
