/**
 * OpenPlayers casino entry: the hostess at the reception desk lets a player
 * go in when they hold at least the minimum of OpenPlayers chips.
 *
 * Chips are play money (MASTER_PROMPT: demo chips are distinct from money and
 * balances). SIMULATED: OpenPlayers (DanGG, dangg.live) has no endpoint that
 * reports a Nervix World player's chips and no account link between the two,
 * so every signed-in player is read as holding `demoChips`, and every answer
 * says demo. A live adapter needs, from DanGG: a server-to-server balance
 * endpoint, its credential, and how a Nervix World user maps to a DanGG
 * account. It must replace `readChips` only; the decision stays here.
 *
 * The decision is made from the session alone; the request body is ignored.
 * Both numbers are configuration, validated once at startup (createContext):
 * an invalid value stops the server and the error names the variable only.
 */

export class CasinoEntryConfigError extends Error {
  constructor(problems) {
    super(`invalid casino entry config: ${problems.join("; ")}`);
    this.name = "CasinoEntryConfigError";
  }
}

export const CASINO_ENTRY_DEFAULTS = Object.freeze({
  minimum: 1000, // chips needed to go past reception
  demoChips: 5000, // the simulated stack every signed-in player holds
});

const MAX_CHIPS = 1_000_000_000;
const INTEGER = /^\d+$/;
const VARIABLES = Object.freeze({ minimum: "OPENPLAYERS_ENTRY_MIN_CHIPS", demoChips: "OPENPLAYERS_DEMO_CHIPS" });

function readChipCount(env, name, fallback, problems) {
  const raw = String(env?.[name] ?? "").trim();
  if (raw === "") return fallback;
  const value = INTEGER.test(raw) ? Number(raw) : NaN;
  if (Number.isSafeInteger(value) && value <= MAX_CHIPS) return value;
  problems.push(`${name} must be a whole number from 0 to ${MAX_CHIPS}`);
  return fallback;
}

export function loadCasinoEntryConfig(env = process.env) {
  const problems = [];
  const config = Object.freeze({
    minimum: readChipCount(env, VARIABLES.minimum, CASINO_ENTRY_DEFAULTS.minimum, problems),
    demoChips: readChipCount(env, VARIABLES.demoChips, CASINO_ENTRY_DEFAULTS.demoChips, problems),
  });
  if (problems.length > 0) throw new CasinoEntryConfigError(problems);
  return config;
}

/** The demo adapter: the caller's chip count. The live adapter replaces this. */
const readChips = (_user, config) => config.demoChips;

/** The hostess's answer for this caller. `user` comes from the session only. */
export function decideCasinoEntry(user, config = CASINO_ENTRY_DEFAULTS) {
  const { minimum } = config;
  if (!user?.id) return Object.freeze({ status: "sign_in", admitted: false, chips: null, minimum, demo: true });
  const chips = readChips(user, config);
  if (chips >= minimum) return Object.freeze({ status: "admitted", admitted: true, chips, minimum, demo: true });
  return Object.freeze({ status: "short", admitted: false, chips, minimum, shortBy: minimum - chips, demo: true });
}
