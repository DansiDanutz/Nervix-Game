/** Read-only preflight; use a staging secret binding, never a command-line key. */
import { createStagingMerchantRead, STAGING_READ_ENV } from "../src/nervixpay.staging.mjs";

try {
  const connection = createStagingMerchantRead();
  if (!connection) throw Error("staging merchant read is not configured");
  const { ok, detail } = await connection.lookup(
    process.env[STAGING_READ_ENV.merchant]?.trim(), process.env[STAGING_READ_ENV.owner]?.trim());
  if (!ok) {
    console.error(`NervixPay test merchant verification failed: ${detail.reason}`);
    process.exitCode = 1;
  } else {
    console.log("NervixPay test merchant verified with read-only scope. No payment action ran.");
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
