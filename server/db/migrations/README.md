# Migration ledger

Migrations run in file-name order (`NNN_name.sql`). Every file must be safe to
apply once on top of the previous ones; tests apply all of them to a throwaway
database (`server/test/helpers/db.mjs`). Never edit an applied migration: add a
new one.

**Out-of-order exception: 020.** File-name order is the real order only on a
fresh database. 020 is reserved for B5 but not written yet, while 021 and 022
(M1) already exist, so every database built today applies 021 and 022 first.
`scripts/deploy/install.sh` records applied migrations by file name, so on an
existing database it will apply 020 *after* 022 once B5 adds it; a fresh
database applies 020 before 021. B5's `020_district_plots.sql` must therefore
give the same result in both orders: it must not depend on, alter or conflict
with anything 021 or 022 create or change (`campaigns.owner_id` and its FK,
`merchants.agent_config`, `verification_codes.failed_attempts`), and 021/022
must not be edited to fit it. If B5 needs any of that, it takes the next free
number instead of 020.

**Out-of-order exception: 023.** M3's 024 exists before M2's 023, so every
database built today applies 024 first, and an existing database will apply
023 *after* 024 once M2 adds it. The same rule as for 020 holds: 023 must not
depend on, alter or conflict with anything 024 creates or changes
(`membership_plans`, `membership_orders`, `world_payment_links`, the new
`payment_events` and `entitlements` columns and indexes), and 024 does not
touch avatars. If M2 needs any of that, it takes the next free number instead.

**Out-of-order exception: 025.** M14-lite's 026 exists before 025 (M3/M4
merchant onboarding), so every database built today applies 026 first, and an
existing database will apply 025 *after* 026 once M4 adds it. The same rule
holds: 025 must not depend on, alter or conflict with anything 026 creates
(`business_passports`, `passport_checks`), and 026 does not touch
`merchants.status`, `merchant_verifications`, `plot_holds` or the house slug
and stage (passport approval writes `merchants.verified_at` from 015). If M4
needs to change the passport tables, it takes the next free number instead.

**Out-of-order exception: 034.** W4's 034 exists before 020, 023 and 027-033,
so every database built today applies it first, and an existing database will
apply those *after* 034 once their milestones add them. The same rule holds:
none of them may depend on, alter or conflict with what 034 creates
(`journal_entries`), and 034 touches nothing they are reserved for: it creates
one table that references only `users`. A milestone that needs to change the
journal takes the next free number instead.

**This table is the single source of migration numbers.** Plans and other
docs (`docs/architecture/world-platform.md`, the plan of record) mirror it;
when they disagree, this table wins and the doc is corrected. Numbers are
reserved up front so two milestones never both write the same number. Take the
next free number only after checking this table, and add your row in the same
change.

| # | File | Status | Owner / purpose |
|---|---|---|---|
| 001 | `001_init.sql` | applied | Initial schema |
| 002 | `002_text_ids.sql` | applied | Text ids |
| 003 | `003_users_text.sql` | applied | Text user ids |
| 004 | `004_merchants_text.sql` | applied | Text merchant ids |
| 005 | `005_conversations.sql` | applied | Agent conversations (one per property) |
| 006 | `006_campaigns_text.sql` | applied | Text campaign ids |
| 007 | `007_verification.sql` | applied | Email verification codes |
| 008 | `008_property_palette.sql` | applied | Property palette |
| 009 | `009_usage.sql` | applied | Agent usage |
| 010 | `010_moderation.sql` | applied | Merchant suspension and audit events |
| 011 | `011_refunds.sql` | applied | Refunds |
| 012 | `012_app_url.sql` | applied | Product app URLs |
| 013 | `013_sessions.sql` | applied | Sessions |
| 014 | `014_builders.sql` | applied | Builders and offerings |
| 015 | `015_house_authority.sql` | applied | House authority and profiles |
| 016 | `016_conversations_per_user.sql` | applied (reserved: S3) | Conversations keyed by (property_id, user_id); old table kept |
| 017 | `017_plots.sql` | applied (reserved: B1) | Plot registry tied to Blender doors: `plots`, `properties.plot_id` UNIQUE FK, one house per merchant, owner checks on house and catalogue bindings, `builders.merchant_id` |
| 018 | `018_listing_display.sql` | applied (reserved: P1) | Listing display on `builder_offerings`: `category` (CHECK against `shared/contracts/product-categories.json` ids, NULL = generic), `display_slot` 0-31, `sort_order` ±10000, `active` (false hides from visitors) |
| 019 | `019_presence_settings.sql` | applied (reserved: C9) | Presence privacy: `presence_settings` (user_id PK FK users ON DELETE CASCADE, `hide_name`, `anonymous`, both default false = names visible, `updated_at`) |
| 020 | `020_district_plots.sql` | **reserved: B5** | District plots. Applied after 021/022 on existing databases: see the out-of-order note above |
| 021 | `021_trust_fixes.sql` | applied by M1 (PR #16) | Platform safety baseline: `campaigns.owner_id` with a composite FK `(merchant_id, owner_id)` to `merchants (id, owner_id)` (backfilled), and `merchants.agent_config jsonb` (per-merchant assistant config; NULL = frozen default) |
| 022 | `022_code_attempts.sql` | applied by M1 (PR #16) | Sign-in code brute force (H1): `verification_codes.failed_attempts` (default 0); the try that reaches the limit burns the code |
| 023 | `023_avatar_specs.sql` | **reserved: M2** | Avatar specs (`world-platform.md` §4) |
| 024 | `024_memberships.sql` | applied by M3 (PR #19) | Membership plans, `membership_orders` (one pending per buyer), `world_payment_links`, `payment_events` for non-goods subjects, entitlement windows (`starts_at`, `ends_at`, `revoked_at`, `source`, `is_test`, `source_event_id` UNIQUE, one trial per kind and test flag), plus `entitlements.cancelled_at` and one public demo grant per user and kind (`world-platform.md` §4.1). Applied before 023 on existing databases: see the out-of-order note above |
| 025 | `025_merchant_onboarding.sql` | applied by M4 (PR #25) | Merchant onboarding and the Deed flow (`world-platform.md` §4): `merchants.status` GENERATED from `suspended`/`verified_at` (pending, verified, suspended), `merchants.created_via` (legacy, provision, membership); `plots.street` set for exactly the `shared/contracts/house-plots.json` plots (missing ones inserted); `properties.stage` (construction, open, closed; CHECK `(stage = 'open') = published`, kept in step by a trigger), `published_at`, `published_by`, `slug` (unique, backfilled from the merchant name); `plot_holds` (plot PK, one per user, one per property, composite FK `(merchant_id, user_id)` to `merchants (id, owner_id)`, `expires_at`). No `merchant_verifications`: `passport_checks` (026) and `audit_events` record verification. Applied after 026 on existing databases: see the out-of-order note above |
| 026 | `026_business_passport.sql` | applied by M14-lite (PR #23) | Business Passport (`world-platform.md` §7A): `business_passports` (merchant_id PK, composite FK `(merchant_id, owner_id)` to `merchants (id, owner_id)`, `nervixpay_merchant_id` unique among approved passports (partial index), random `website_token`, `website_method` dns_txt/meta_tag, `offer_listing_id`, `offer_checked_at`, `last_checked_at`, status incomplete/ready/approved/rejected/revoked, decision columns with consistency checks, `rejected_version`, `revoke_cause`, `verified_by_passport`) and `passport_checks` (kind, pass/fail, detail, at). Applied before 025 on existing databases: see the out-of-order note above |
| 027 | `027_house_designs.sql` | **reserved: M5** | House designs |
| 028 | `028_catalog_parts.sql` | **reserved: M6** | Catalogue parts |
| 029 | `029_product_media.sql` | **reserved: M7** | Product media and quarantine |
| 030 | `030_world_builds.sql` | **reserved: M8** | Night Shift builds and release pointer |
| 031 | `031_counter_apps.sql` | **reserved: M9** | Counter Apps, server-side counters |
| 032 | `032_social_discovery.sql` | **reserved: M11** | Follows, guestbook, visits, ratings |
| 033 | `033_creator_assets.sql` | **reserved: M12** | Creator Asset Market (`world-platform.md` §7B) |
| 034 | `034_journal_entries.sql` | applied by W4 | The traveller's journal: `journal_entries` (`user_id` FK users ON DELETE CASCADE, `landmark_id` an id from `shared/contracts/landmarks.json`, shape-checked only, `found_at` default now and never updated, PK `(user_id, landmark_id)`). A keepsake: nothing may grant a reward or an entitlement from it (`world-platform.md` T29). Applied before 020, 023 and 027-033 on existing databases: see the out-of-order note above |
| 035 | `035_world_return_points.sql` | applied | The seat a player returns to after the table app: `world_return_points` (`user_id` PK FK users ON DELETE CASCADE, `place` fixed to `openpoker`, `seat_id` shape-checked, `x`, `z`, `yaw` written by the server from `openpoker_seats.json`, `updated_at`). One row per user. No money and no reward (`world-platform.md` T32) |

The file names for 016–020 and 023 onward are the planned names; the owner may
refine the suffix but must keep the number. Items in the plan's "Later"
appendix get a number here only when they are scheduled.
