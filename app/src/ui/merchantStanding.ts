import type { House } from "../net/api";

/** The house panel's line about its merchant. It names NervixPay only when NervixPay confirmed the account exists. */
export function merchantStanding(house: Pick<House, "merchantVerified" | "nervixpayConfirmed" | "ownProduct">): string {
  if (house.nervixpayConfirmed === true) return "NervixPay account confirmed";
  if (house.ownProduct === true) return "Our own product · not a NervixPay merchant check";
  return house.merchantVerified ? "Nervix World merchant" : "Merchant not verified";
}
