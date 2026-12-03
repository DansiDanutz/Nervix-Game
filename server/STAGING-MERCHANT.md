# NervixPay test merchant rehearsal

This is a one-account, read-only staging adapter, not production
account linking. The NervixPay owner consents to the connection through
NervixPay's own integration authorization and grants only the
`merchant:read` scope in **test** mode.

## Configure an isolated World instance

Use a fresh, separate database named `nervix_world_staging` or
`nervix_world_staging_<suffix>`. Do not reuse, clone or promote production
merchant records through this instance. Start on loopback; the read
connection does not change World startup restrictions or enable remote
exposure without separate safe configuration.

- `NERVIX_WORLD_STAGING_MERCHANT_READ=1`
- `NERVIX_WORLD_STAGING_OWNER_ID`: one server-issued ID from the consenting
  owner's verified World session.
- `NERVIX_WORLD_STAGING_MERCHANT_ID`: the matching real merchant ID issued
  by NervixPay (not a `demo_` ID).
- `NERVIX_WORLD_STAGING_MERCHANT_READ_KEY`: that merchant's test credential,
  with only `merchant:read`. Add it to the staging secret store, not chat,
  a commit, a browser field, or a command argument.
- Optional `NERVIX_WORLD_STAGING_NERVIXPAY_ORIGIN`: defaults to the official
  HTTPS API origin. For a truly local NervixPay test instance use
  `http://127.0.0.1:<port>`; no arbitrary remote origins or redirects are allowed.

Keep `NERVIXPAY_MODE` off live, and leave the general payment token and
webhook secret unset. This feature refuses to start on public demo,
non-staging databases, or when live payment settings are present.

## Rehearse

1. From `server/` run `node scripts/staging-merchant-check.mjs` with the
   staging environment injected. It makes just one scoped GET, prints
   only the verification verdict, and exits nonzero on failure.
2. On World staging, the same signed-in owner completes the existing
   Business Passport: submit the configured merchant ID, prove the
   website, attach a qualifying product, and submit for manual review.
   A different World account and a different merchant ID must be refused.
3. Review the Passport and rehearse opening the locked guest house under
   the existing test membership and publication rules. Do not send funds
   or treat a staged listing as verification for the live site.
4. Remove the staging secret and revoke its credential when finished.
   Rechecks made with a revoked credential fail; a lost Passport retains
   the existing storefront closure behavior. Do not copy its test data
   into production. To disable the adapter, unset all five staging
   variables listed above.

The GET path is documented by [NervixPay](https://github.com/DansiDanutz/NervixPay/blob/main/app/api/v1/merchant/route.ts).
The returned ID, test mode, scope, and onboarding/blocked state are checked
on the server. No balances, wallet details, provider bodies or tokens are
stored or returned by this adapter.
