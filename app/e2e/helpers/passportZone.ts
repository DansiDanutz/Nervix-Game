/**
 * The test-only DNS zone file the E2E server reads for Business Passport
 * website checks (server/src/passport-test-zone.mjs; NODE_ENV=test only).
 * One file per API port, so two runs never share it. Erasable TypeScript only.
 */
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const passportZonePath = (apiPort: number) => join(tmpdir(), `nervix-e2e-passport-zone-${apiPort}.json`);

/** Publishes these TXT records (name -> values), replacing the whole zone. */
export function writePassportZone(apiPort: number, txt: Readonly<Record<string, readonly string[]>>) {
  const zone = { txt: Object.fromEntries(Object.entries(txt).map(([name, values]) => [name, values.map((v) => [v])])) };
  writeFileSync(passportZonePath(apiPort), JSON.stringify(zone));
}
