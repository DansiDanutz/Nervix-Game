# Locked guest house previews

Option B from M4-pilot: a free World account with a verified email and
completed profile can use **Menu → Build a shop** to hold a guest plot.
Other players see a generic Coming Soon exterior in the city, without a
door they can enter or a public shop address. The owner can edit the name,
interior, and welcome; those details are not public until opening.

## Stage the pilot

- Off by default. On an isolated beta using real email verification, set
  `NERVIX_WORLD_GUEST_HOUSE_PLOTS=slot-14` or up to five distinct contract
  street plots. Choose actual vacant locations and leave eligible regular
  street plots available. Public demo mode ignores the setting and continues
  blocking all deed writes.
- A guest may hold just one plot. The hold expires (48 hours by default)
  and is not extended by repetition; after release or expiry that guest
  cannot use that same plot again for at least 24 hours. An expired hold
  removes the exterior, but keeps the house and its draft for later.
- The guest hold does not grant merchant BUILD powers, billing access,
  checkout privileges, or a subscription. Opening uses the existing
  merchant subscription, ownership, active plot, approved Business
  Passport (including reviewed NervixPay setup), and current eligible
  product checks. When preparing a real launch, verify the live NervixPay
  account review path independently; the test adapter is not proof of
  a production setup. Do not enable payments merely to preview houses.
- To stop new guest placements, unset the setting and restart. Existing
  holds still expire normally; publishing authorizations are unchanged.
