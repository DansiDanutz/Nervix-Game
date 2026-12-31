/**
 * Business Passports (migration 026). Methods run with `this` bound to a PostgresStore.
 *
 * Every write goes through savePassport: one transaction that locks the
 * passport row, hands the current passport to a pure `decide` function
 * (passport.mjs builds the patch; network checks run before, never inside the
 * lock), writes only whitelisted columns, records the check rows and the
 * audit event, and verifies the merchant on approval (unverifies on revocation).
 */

import { PassportError } from "../passport.mjs";
import { closeMerchantHouses } from "./deed.mjs";

const COLUMNS = Object.freeze({
  nervixpayMerchantId: "nervixpay_merchant_id", nervixpayCheckedAt: "nervixpay_checked_at",
  websiteOrigin: "website_origin", websiteToken: "website_token", websiteMethod: "website_method",
  websiteVerifiedAt: "website_verified_at", offerListingId: "offer_listing_id", offerCheckedAt: "offer_checked_at",
  status: "status", decidedBy: "decided_by", decidedAt: "decided_at", rejectReason: "reject_reason", rejectedVersion: "rejected_version", revokeCause: "revoke_cause", lastCheckedAt: "last_checked_at",
});
// merchant_name: the business name the admin reviews and approval locks (B4), part of the review version.
const SELECT = `SELECT merchant_id, owner_id, verified_by_passport, updated_at, ${Object.values(COLUMNS).join(", ")},
  (SELECT m.name FROM merchants m WHERE m.id = business_passports.merchant_id) AS merchant_name FROM business_passports`;
const UNIQUE_VIOLATION = "23505";
const NERVIXPAY_UNIQUE = "business_passports_nervixpay_approved_key";
const LIST_MAX = 200;
const CHECKS_MAX = 30;

const iso = (v) => (v instanceof Date ? v.toISOString() : v ?? null);

function passportOf(r) {
  if (!r) return null;
  return Object.freeze({
    merchantId: r.merchant_id, ownerId: r.owner_id, verifiedByPassport: r.verified_by_passport === true, merchantName: r.merchant_name ?? null,
    ...Object.fromEntries(Object.entries(COLUMNS).map(([key, col]) => [key, iso(r[col])])),
  });
}

async function inTransaction(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function writePatch(client, merchantId, patch) {
  const fields = Object.keys(COLUMNS).filter((k) => patch[k] !== undefined);
  if (fields.length === 0) return;
  const sets = fields.map((k, i) => `${COLUMNS[k]} = $${i + 2}`);
  await client.query(`UPDATE business_passports SET ${sets.join(", ")}, updated_at = now() WHERE merchant_id = $1`,
    [merchantId, ...fields.map((k) => patch[k])]);
}

async function writeChecks(client, merchantId, checks) {
  for (const c of checks) {
    await client.query("INSERT INTO passport_checks (merchant_id, kind, result, detail) VALUES ($1, $2, $3, $4)",
      [merchantId, c.kind, c.result, c.detail === null || c.detail === undefined ? null : JSON.stringify(c.detail)]);
  }
}

/**
 * Approval verifies an unverified merchant and records that it did; leaving
 * `approved` (any revocation) removes exactly that verification, so a revoked
 * merchant loses what approval granted (products, orders, the public listing).
 * A merchant verified some other way before its passport keeps it. Either
 * way its open house closes (stage 'closed'): it may open again only after a
 * new approval.
 */
async function syncVerification(client, current, decision) {
  const next = decision.patch?.status ?? current.status;
  if (decision.verifyMerchant && next === "approved") {
    // Only under the business name this decision was made on (B4): a rename that committed since is a stale review.
    const { rowCount } = await client.query(
      "UPDATE merchants SET verified_at = now() WHERE id = $1 AND verified_at IS NULL AND name IS NOT DISTINCT FROM $2", [current.merchantId, current.merchantName]);
    if (rowCount > 0) {
      await client.query("UPDATE business_passports SET verified_by_passport = true WHERE merchant_id = $1", [current.merchantId]);
      return;
    }
    const { rows } = await client.query("SELECT verified_at FROM merchants WHERE id = $1", [current.merchantId]);
    if (rows[0] && rows[0].verified_at === null) throw new PassportError("review_stale", 409, "the business name changed since you reviewed it; reload the queue");
    return;
  }
  if (current.status !== "approved" || next === "approved") return;
  // A house opens only with an approved passport (authorizePublish), so leaving approved closes it (M4).
  await closeMerchantHouses(client, current.merchantId, decision.audit?.actorId ?? null, "passport_revoked");
  if (current.verifiedByPassport) {
    await client.query("UPDATE merchants SET verified_at = NULL WHERE id = $1", [current.merchantId]);
    await client.query("UPDATE business_passports SET verified_by_passport = false WHERE merchant_id = $1", [current.merchantId]);
  }
}

async function lockedPassport(client, merchantId) {
  const { rows } = await client.query(`${SELECT} WHERE merchant_id = $1 FOR UPDATE`, [merchantId]);
  return passportOf(rows[0]);
}

/**
 * SQL: NervixPay itself confirmed the account of merchant `m`: verified, not suspended, passport
 * approved, and the latest account check passed against NervixPay. verified_at alone does not say so
 * (seeds and admins set it), nor does a demo adapter pass, which contacts nobody.
 */
export const NERVIXPAY_CONFIRMED_SQL = `(m.verified_at IS NOT NULL AND NOT m.suspended
  AND EXISTS (SELECT 1 FROM business_passports bp
               WHERE bp.merchant_id = m.id AND bp.status = 'approved' AND bp.nervixpay_checked_at IS NOT NULL)
  AND COALESCE((SELECT c.result = 'pass' AND c.detail->>'adapter' = 'live' FROM passport_checks c
                 WHERE c.merchant_id = m.id AND c.kind = 'nervixpay' ORDER BY c.id DESC LIMIT 1), false))`;

export const passportMethods = Object.freeze({
  /** Whether the house panel may say that NervixPay confirmed the shop's account (NERVIXPAY_CONFIRMED_SQL). */
  async nervixpayConfirmed(merchantId) {
    if (!merchantId) return false;
    const { rows } = await this.pool.query(`SELECT 1 FROM merchants m WHERE m.id = $1 AND ${NERVIXPAY_CONFIRMED_SQL}`, [merchantId]);
    return rows.length > 0;
  },

  async getPassport(merchantId) {
    if (!merchantId) return null;
    const { rows } = await this.pool.query(`${SELECT} WHERE merchant_id = $1`, [merchantId]);
    return passportOf(rows[0]);
  },

  /**
   * Locks and updates one passport. `create` ({ ownerId, websiteToken }) makes
   * the row first if it is missing; without it a missing row is 404.
   * `decide(current)` returns null (no change) or { patch, checks, audit,
   * verifyMerchant }. Returns the stored passport after the change.
   */
  async savePassport(merchantId, decide, { create = null } = {}) {
    try {
      return await inTransaction(this.pool, async (client) => {
        if (create) {
          await client.query(
            "INSERT INTO business_passports (merchant_id, owner_id, website_token) VALUES ($1, $2, $3) ON CONFLICT (merchant_id) DO NOTHING",
            [merchantId, create.ownerId, create.websiteToken]);
        }
        const current = await lockedPassport(client, merchantId);
        if (!current) throw new PassportError("not_found", 404, "this merchant has no passport yet");
        const decision = decide(current);
        if (!decision) return current;
        await writePatch(client, merchantId, decision.patch ?? {});
        await writeChecks(client, merchantId, decision.checks ?? []);
        await syncVerification(client, current, decision);
        if (decision.audit) {
          await client.query("INSERT INTO audit_events (actor_id, action, subject, detail) VALUES ($1, $2, $3, $4)",
            [decision.audit.actorId ?? null, decision.audit.action, merchantId, JSON.stringify(decision.audit.detail ?? {})]);
        }
        return lockedPassport(client, merchantId);
      });
    } catch (error) {
      if (error?.code === UNIQUE_VIOLATION && error.constraint === NERVIXPAY_UNIQUE) {
        throw new PassportError("nervixpay_in_use", 409, "this NervixPay account is linked to another merchant");
      }
      throw error;
    }
  },

  /**
   * Passports in one status, oldest change first (the admin queue), each with
   * what the admin judges: `merchantName`, the offer listing (the same
   * ownership join as getMerchantOffer; null when it is not this merchant's or
   * gone) and `nervixpayClaims`, how many other passports name the same account.
   */
  async listPassports(status, limit = LIST_MAX) {
    const { rows } = await this.pool.query(
      `SELECT p.*,
              o.id AS o_id, o.name AS o_name, o.price_minor AS o_price, o.currency AS o_currency, o.active AS o_active, o.description AS o_description,
              (SELECT count(*)::int FROM business_passports c
                WHERE c.nervixpay_merchant_id = p.nervixpay_merchant_id AND c.merchant_id <> p.merchant_id) AS nervixpay_claims
         FROM (${SELECT} WHERE status = $1 ORDER BY updated_at, merchant_id LIMIT $2) p
         JOIN merchants m ON m.id = p.merchant_id
         LEFT JOIN LATERAL (
           SELECT o.* FROM builder_offerings o JOIN builders b ON b.id = o.builder_id
            WHERE o.id = p.offer_listing_id AND b.merchant_id = p.merchant_id AND b.owner_id = m.owner_id LIMIT 1) o ON true
        ORDER BY p.updated_at, p.merchant_id`,
      [status, Math.min(limit, LIST_MAX)]);
    return rows.map((r) => Object.freeze({
      ...passportOf(r),
      merchantName: r.merchant_name,
      nervixpayClaims: r.nervixpay_claims,
      offer: r.o_id ? Object.freeze({
        id: r.o_id, name: r.o_name, priceMinor: r.o_price, currency: r.o_currency, active: r.o_active, description: r.o_description,
      }) : null,
    }));
  },

  /** True when another merchant's approved passport holds this NervixPay account. */
  async nervixpayHeldElsewhere(nervixpayMerchantId, merchantId) {
    const { rows } = await this.pool.query(
      "SELECT 1 FROM business_passports WHERE nervixpay_merchant_id = $1 AND status = 'approved' AND merchant_id <> $2 LIMIT 1",
      [nervixpayMerchantId, merchantId]);
    return rows.length > 0;
  },

  /** The latest check rows for one passport, newest first. */
  async listPassportChecks(merchantId, limit = CHECKS_MAX) {
    const { rows } = await this.pool.query(
      "SELECT kind, result, detail, at FROM passport_checks WHERE merchant_id = $1 ORDER BY at DESC, id DESC LIMIT $2",
      [merchantId, Math.min(limit, CHECKS_MAX)]);
    return rows.map((r) => Object.freeze({ kind: r.kind, result: r.result, detail: r.detail, at: iso(r.at) }));
  },

  /** The merchants whose passport names this listing as its offer. */
  async listPassportsByOffer(listingId) {
    const { rows } = await this.pool.query("SELECT merchant_id FROM business_passports WHERE offer_listing_id = $1 ORDER BY merchant_id", [listingId]);
    return rows.map((r) => r.merchant_id);
  },

  /** Approved passports not checked since `before` (the re-check job). */
  async listPassportsDue(before, limit = LIST_MAX) {
    const { rows } = await this.pool.query(
      `SELECT merchant_id FROM business_passports
        WHERE status = 'approved' AND (last_checked_at IS NULL OR last_checked_at < $1)
        ORDER BY last_checked_at NULLS FIRST, merchant_id LIMIT $2`,
      [before, Math.min(limit, LIST_MAX)]);
    return rows.map((r) => r.merchant_id);
  },

  /**
   * A listing owned by this merchant: its catalogue (builders) is bound to the
   * merchant and owned by the merchant's owner. Null for anyone else's listing.
   */
  async getMerchantOffer(merchantId, listingId) {
    const { rows } = await this.pool.query(
      `SELECT o.id, o.price_minor, o.currency, o.active, o.description
         FROM builder_offerings o
         JOIN builders b ON b.id = o.builder_id
         JOIN merchants m ON m.id = b.merchant_id AND m.owner_id = b.owner_id
        WHERE o.id = $1 AND b.merchant_id = $2`,
      [listingId, merchantId]);
    const r = rows[0];
    return r ? Object.freeze({ id: r.id, priceMinor: r.price_minor, currency: r.currency, active: r.active, description: r.description }) : null;
  },

  /** The merchant's own active listings (the same ownership join as getMerchantOffer), for the offer step. */
  async listMerchantOffers(merchantId, limit = LIST_MAX) {
    const { rows } = await this.pool.query(
      `SELECT o.id, o.name, o.price_minor, o.currency, o.active, o.description
         FROM builder_offerings o
         JOIN builders b ON b.id = o.builder_id
         JOIN merchants m ON m.id = b.merchant_id AND m.owner_id = b.owner_id
        WHERE b.merchant_id = $1 AND o.active
        ORDER BY o.name, o.id LIMIT $2`,
      [merchantId, Math.min(limit, LIST_MAX)]);
    return rows.map((r) => Object.freeze({
      id: r.id, name: r.name, priceMinor: r.price_minor, currency: r.currency, active: r.active, description: r.description,
    }));
  },
});

/**
 * Sets a pending merchant's name, the Business Passport's business name and
 * the shop's name (starting-version B4), with its audit event. Only while the
 * merchant is unverified and not suspended, checked in the same statement, so
 * a name never changes after approval. Returns whether it was written.
 */
export async function setBusinessName(store, { merchantId, name, actorId }) {
  return inTransaction(store.pool, async (client) => {
    const { rowCount } = await client.query(
      "UPDATE merchants SET name = $2 WHERE id = $1 AND verified_at IS NULL AND NOT suspended", [merchantId, name]);
    if (rowCount === 0) return false;
    await client.query("INSERT INTO audit_events (actor_id, action, subject, detail) VALUES ($1, 'passport.name', $2, $3)",
      [actorId, merchantId, JSON.stringify({ name })]);
    return true;
  });
}
