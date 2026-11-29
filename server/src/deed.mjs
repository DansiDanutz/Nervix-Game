/**
 * Deed wizard input (M4): the setup steps write the house's draft. Pure and
 * whitelisted like validateHouseProfile: unknown fields are dropped, every
 * kept field is bounded, and nothing is repaired. The shop name is public
 * (the sign), so it is plain text only.
 */

import { HouseProfileError, validateHouseProfile } from "./house-authority.mjs";
import { cleanSlug } from "./house-slug.mjs";
import { DeedError } from "./store/deed.mjs";

const NAME_MIN = 2;
const NAME_MAX = 60;
const MARKUP = /[<>]/;
const CONTROL = /[\u0000-\u001f\u007f]/;

function cleanName(raw) {
  if (typeof raw !== "string") throw new HouseProfileError("name must be text");
  const name = raw.trim().replace(/\s+/g, " ");
  if (name.length < NAME_MIN || name.length > NAME_MAX) throw new HouseProfileError(`name must be ${NAME_MIN}-${NAME_MAX} characters`);
  if (MARKUP.test(name) || CONTROL.test(name)) throw new HouseProfileError("name must be plain text");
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


/**
 * The shop's name and address are the merchant's to choose until the Business
 * Passport is approved (the admin reviews the name), then locked: a verified
 * merchant's draft may not change them, so a shop never opens under a name the
 * admin did not see (M4 review R9). Throws DeedError name_locked 409.
 */
export function checkDraftIdentity(draft, merchant) {
  if ((draft.name !== undefined || draft.slug !== undefined) && merchant?.verified) {
    throw new DeedError("name_locked", 409, "the shop's name and address are locked once the Business Passport is approved");
  }
  return true;
}
