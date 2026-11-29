/**
 * Deed wizard input (M4): the setup steps write the house's draft. Pure and
 * whitelisted like validateHouseProfile: unknown fields are dropped, every
 * kept field is bounded, and nothing is repaired. The shop name is public
 * (the sign), so it is plain text only.
 */

import { HouseProfileError, validateHouseProfile } from "./house-authority.mjs";
import { cleanSlug } from "./house-slug.mjs";
import { DeedError } from "./store/deed.mjs";
import { PassportError } from "./passport.mjs";

const NAME_MIN = 2;
const NAME_MAX = 60;
const MARKUP = /[<>]/;
const CONTROL = /[\u0000-\u001f\u007f]/;

/** Trims and collapses spaces; null when the result is not a plain-text name of NAME_MIN-NAME_MAX characters. */
function plainName(raw) {
  if (typeof raw !== "string") return null;
  const name = raw.trim().replace(/\s+/g, " ");
  if (name.length < NAME_MIN || name.length > NAME_MAX || MARKUP.test(name) || CONTROL.test(name)) return null;
  return name;
}

function cleanName(raw) {
  if (typeof raw !== "string") throw new HouseProfileError("name must be text");
  const name = plainName(raw);
  if (!name) throw new HouseProfileError(`name must be plain text, ${NAME_MIN}-${NAME_MAX} characters`);
  return name;
}

/**
 * The Business Passport's business name (starting-version B4): the shop's
 * name, by the same rule as the wizard's name step. Throws PassportError
 * invalid_business_name 400.
 */
export function cleanBusinessName(raw) {
  const name = plainName(raw);
  if (!name) throw new PassportError("invalid_business_name", 400, `businessName must be plain text, ${NAME_MIN}-${NAME_MAX} characters`);
  return name;
}

/**
 * The draft patch from a wizard body: { name?, slug?, profile? } where
 * profile is validateHouseProfile's whitelist (welcome, decor, display,
 * websiteUrl). Throws HouseProfileError (400 invalid_profile) or SlugError
 * (400 invalid_slug).
 */
export function validateDraft(body) {
  const b = body && typeof body === "object" ? body : {};
  const draft = {};
  if (b.name !== undefined) draft.name = cleanName(b.name);
  if (b.slug !== undefined) draft.slug = cleanSlug(b.slug);
  const profile = validateHouseProfile(b);
  if (Object.keys(profile).length > 0) draft.profile = profile;
  if (Object.keys(draft).length === 0) throw new HouseProfileError("nothing to save");
  return Object.freeze(draft);
}


/** The refusal for a change to a verified merchant's name or address, naming the locked name. */
export function nameLockedError(lockedName) {
  return new DeedError("name_locked", 409,
    `Your shop name is locked to your verified business name: ${lockedName}. Contact support to change it.`, { lockedName });
}

/**
 * The shop's name and address are the merchant's to choose until the Business
 * Passport is approved (the admin reviews the name), then locked: a verified
 * merchant's draft may not change them, so a shop never opens under a name the
 * admin did not see (M4 review R9). The name set before approval (the
 * passport's business name or the wizard's name step: both write the
 * merchant's name, which the admin queue shows) is what carries over.
 * Re-sending the current name or address is not a change. Throws DeedError
 * name_locked 409 with `lockedName`.
 */
export function checkDraftIdentity(draft, merchant, house = null) {
  if (!merchant?.verified) return true;
  const renamed = draft.name !== undefined && draft.name !== merchant.name;
  const readdressed = draft.slug !== undefined && draft.slug !== (house?.slug ?? null);
  if (renamed || readdressed) throw nameLockedError(merchant.name);
  return true;
}
