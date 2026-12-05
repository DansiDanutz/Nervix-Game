/**
 * Pure parsers and human-readable messages for /auth/signup, /auth/login, and
 * /auth/verify responses.
 *
 * The server returns application-level auth errors (`no_such_user`,
 * `email_taken`, `mismatch`, `expired`, etc.) with HTTP 200 `{ error }`, so
 * fetch/http.ts resolves them cleanly. Callers MUST pass responses through
 * these helpers instead of assuming truthiness or treating `!devCode` as
 * signed-in.
 */
import type { Session } from "./types";

export type AuthMode = "login" | "signup";

export interface AuthChallengeWire {
  userId?: string;
  email?: string;
  displayName?: string;
  verified?: boolean;
  devCode?: string | null;
  emailed?: boolean;
  error?: string;
}

export interface AuthVerifyWire extends Partial<Session> {
  verified?: boolean;
  error?: string;
}

export type AuthChallengeOutcome =
  | { ok: true; devCode: string | null; emailed: boolean }
  | { ok: false; code: string; message: string; suggestedMode?: AuthMode };

export type AuthVerifyOutcome =
  | { ok: true; session: Session & { verified: true } }
  | { ok: false; code: string; message: string; resetCodeStep?: boolean };

const RESET_CODE_ERRORS = new Set(["no_code", "expired", "already_used", "too_many_attempts", "no_such_user"]);

export function authErrorMessage(code: string, context: AuthMode | "verify"): string {
  switch (code) {
    case "no_such_user":
      return context === "login"
        ? "No account found for that email. Choose Create account to join."
        : "No account found for that email. Check the address or create an account.";
    case "email_taken":
    case "already_exists":
      return "An account already exists for that email. Switch to Sign in to get a code.";
    case "invalid_email":
      return "Enter a valid email address.";
    case "mismatch":
      return "That 6-digit code doesn't match. Check the code and try again.";
    case "expired":
      return "That code has expired. Request a new 6-digit code.";
    case "already_used":
      return "That code was already used. Request a new 6-digit code.";
    case "too_many_attempts":
      return "Too many wrong attempts. Request a fresh 6-digit code.";
    case "no_code":
      return "No active verification code was found. Request a new 6-digit code.";
    case "identity_requires_database":
      return "Sign-in is temporarily unavailable because account storage is offline.";
    case "devcode_local_only":
      return "Sign-in codes require an email provider on remote connections.";
    case "client_unattributed":
      return "Sign-in is temporarily unavailable because your connection could not be verified.";
    case "too_many_requests":
      return "Too many sign-in attempts. Wait a moment and try again.";
    default:
      return context === "verify"
        ? `Verification failed (${code}). Please try again.`
        : `Sign-in failed (${code}). Please try again.`;
  }
}

export function suggestedAuthMode(code: string, mode: AuthMode): AuthMode | undefined {
  if (code === "no_such_user" && mode === "login") return "signup";
  if ((code === "email_taken" || code === "already_exists") && mode === "signup") return "login";
  return undefined;
}

/**
 * Validates the HTTP-200 JSON from POST /auth/login or POST /auth/signup.
 * Distinguishes demo code (`devCode`), emailed code (`emailed: true, devCode: null`),
 * and server errors — never treating missing `devCode` or `{ error }` as signed-in.
 */
export function parseAuthChallenge(res: AuthChallengeWire | null | undefined, mode: AuthMode): AuthChallengeOutcome {
  if (!res || typeof res !== "object") {
    return { ok: false, code: "invalid_response", message: "Unexpected sign-in response. Please try again." };
  }
  if (typeof res.error === "string" && res.error.trim().length > 0) {
    const code = res.error.trim();
    return {
      ok: false,
      code,
      message: authErrorMessage(code, mode),
      suggestedMode: suggestedAuthMode(code, mode),
    };
  }
  const devCode = typeof res.devCode === "string" && res.devCode.trim().length > 0 ? res.devCode.trim() : null;
  const emailed = res.emailed === true;
  if (!devCode && !emailed) {
    return {
      ok: false,
      code: "no_code_issued",
      message: "Could not issue a verification code. Please try again.",
    };
  }
  return { ok: true, devCode, emailed };
}

/**
 * Validates the HTTP-200 JSON from POST /auth/verify.
 * Succeeds only when no `error` is present and `verified === true` with a userId.
 */
export function parseAuthVerify(res: AuthVerifyWire | null | undefined): AuthVerifyOutcome {
  if (!res || typeof res !== "object") {
    return { ok: false, code: "invalid_response", message: "Unexpected verification response. Please try again." };
  }
  if (typeof res.error === "string" && res.error.trim().length > 0) {
    const code = res.error.trim();
    return {
      ok: false,
      code,
      message: authErrorMessage(code, "verify"),
      resetCodeStep: RESET_CODE_ERRORS.has(code),
    };
  }
  if (res.verified !== true || typeof res.userId !== "string" || res.userId.trim().length === 0) {
    return {
      ok: false,
      code: "not_verified",
      message: "Verification did not complete. Request a new 6-digit code and try again.",
      resetCodeStep: true,
    };
  }
  return {
    ok: true,
    session: {
      userId: res.userId,
      displayName: typeof res.displayName === "string" && res.displayName.length > 0 ? res.displayName : "Traveler",
      role: typeof res.role === "string" && res.role.length > 0 ? res.role : "player",
      demo: Boolean(res.demo),
      verified: true,
    },
  };
}

/** Converts a thrown fetch/ApiError into a user-facing auth message. */
export function authThrownMessage(err: unknown, context: AuthMode | "verify"): string {
  if (err && typeof err === "object") {
    const code = "code" in err && typeof err.code === "string" ? err.code.trim() : "";
    if (code && code !== "error") {
      if (
        code === "devcode_local_only" ||
        code === "client_unattributed" ||
        code === "too_many_requests" ||
        code === "identity_requires_database" ||
        code === "invalid_email" ||
        code === "no_such_user" ||
        code === "email_taken" ||
        code === "already_exists"
      ) {
        return authErrorMessage(code, context);
      }
    }
    if (err instanceof Error && err.message.trim().length > 0) return err.message;
  }
  return context === "verify" ? "Verification failed. Please try again." : "Sign-in failed. Please try again.";
}
