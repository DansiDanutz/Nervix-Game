import type { House } from "../net/api";

/** The house panel's line about its merchant. It names NervixPay only when NervixPay confirmed the account. */
export function merchantStanding(house: Pick<House, "merchantVerified" | "nervixpayConfirmed">): string {
  if (house.nervixpayConfirmed === true) return "Verified NervixPay merchant";
  return house.merchantVerified ? "Nervix World merchant" : "Merchant not verified";
}
