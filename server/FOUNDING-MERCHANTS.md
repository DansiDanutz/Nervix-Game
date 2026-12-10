# Founding merchant beta (M4-pilot)

The pilot is off unless the operator configures up to five explicit pairs on
the World server. It is not supported on the public demo. Verification codes
must go to real email, and Business Passport approval remains manual.

## Before inviting one merchant

1. Confirm the merchant has completed NervixPay onboarding and controls the
   actual NervixPay merchant account, using a trusted operator workflow.
   An ID from a message or the fact that an account exists is not proof.
2. Have the owner create and verify their World account on the beta server
   and complete their World profile. Record the authenticated account's
   server-issued World user ID (the owner's `GET /me` response, verified by the operator).
3. Confirm that the NervixPay ID does not already belong to another
   approved World Business Passport. Add the pair to the beta's private
   environment and restart the API. Example shape (these are not real IDs):

   ```text
   NERVIX_WORLD_FOUNDING_MERCHANTS=[["usr_example","merchant_example"]]
   ```

   Never commit the configured list. Use the same configuration for the
   existing Passport re-check job. Do not point the beta at the public demo
   database or enable live World payments just to run the pilot.
4. Send the approved merchant the beta URL. After signing in, they open
   **Menu → Build a shop → Claim my free storefront**, pick a plot, and
   complete the existing Business Passport with the approved NervixPay
   merchant ID, their website proof, and a valid offer. Once the operator
   approves the passport the owner can open and share the storefront. No
   subscription is created. The grant does not include any special checkout
   permissions or bypass NervixPay's own payment verification.

## Release and rollback safeguards

On a staging database, rehearse a claimed storefront through publishing
and ensure a non-invited account cannot claim one. Replay the claim and
confirm it reuses the same merchant and does not create billing records.
Send the merchant to their normal NervixPay checkout for the first real
customer payment; a simulated World checkout does not count.

To revoke an invite, remove its pair and restart the API. The usual shop
standing sweep closes the storefront on a directory read if it has no
active qualifying membership. The draft, listing, and audit history are not
deleted. Normal Passport suspension and revocation also continue to apply.
