/**
 * Houses for our own products, seeded by server/seed/fixtures/directory.mjs. They never went through a
 * Business Passport, so the house panel says whose they are instead of implying a merchant check.
 */
export const OWN_PRODUCT_MERCHANTS = Object.freeze(["mer_fakereal", "mer_opengames"]);

export const isOwnProduct = (merchantId) => OWN_PRODUCT_MERCHANTS.includes(merchantId);
