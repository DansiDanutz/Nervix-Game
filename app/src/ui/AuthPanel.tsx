import { useState } from "react";
import { api, type Session } from "../net/api";
import { authThrownMessage, parseAuthChallenge, parseAuthVerify, type AuthMode } from "../net/api/authFlow";

export function AuthPanel({ onSignedIn }: { onSignedIn: (session: Session & { verified: boolean }) => void }) {
  const [mode, setMode] = useState<AuthMode>("login");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState<{ devCode: string | null; emailed: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function requestCode() {
    setBusy(true);
    setError(null);
    try {
      const res = mode === "signup" ? await api.authSignup(email, name.trim() || undefined) : await api.authLogin(email);
      const outcome = parseAuthChallenge(res, mode);
      if (!outcome.ok) {
        setError(outcome.message);
        return;
      }
      setChallenge({ devCode: outcome.devCode, emailed: outcome.emailed });
      setCode("");
    } catch (e) {
      setError(authThrownMessage(e, mode));
    } finally {
      setBusy(false);
    }
  }

  async function verify() {
    setBusy(true);
    setError(null);
    try {
      const res = await api.authVerify(email, code);
      const outcome = parseAuthVerify(res);
      if (!outcome.ok) {
        setError(outcome.message);
        if (outcome.resetCodeStep) {
          setChallenge(null);
          setCode("");
        }
        return;
      }
      onSignedIn(outcome.session);
    } catch (e) {
      setError(authThrownMessage(e, "verify"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel" aria-label="Account">
      <header className="panel__head">
        <strong>Account</strong>
        <span className="panel__tag">{challenge ? "verify" : mode === "signup" ? "create" : "sign in"}</span>
      </header>

      <form
        className="panel__stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (challenge) {
            if (!busy && code.length === 6) void verify();
          } else if (!busy && email.includes("@")) {
            void requestCode();
          }
        }}
      >
        {!challenge ? (
          <>
            <label className="panel__field">
              Email
              <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" autoComplete="email" />
            </label>
            {mode === "signup" && (
              <label className="panel__field">
                Display name
                <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="nickname" />
              </label>
            )}
            <div className="panel__row">
              <button type="submit" disabled={busy || email.includes("@") === false}>
                {mode === "signup" ? "Create account" : "Send code"}
              </button>
              <button
                type="button"
                className="panel__link"
                onClick={() => {
                  setMode(mode === "login" ? "signup" : "login");
                  setError(null);
                }}
              >
                {mode === "login" ? "New here?" : "Have an account?"}
              </button>
            </div>
          </>
        ) : (
          <>
            {challenge.devCode ? (
              <p className="panel__hint">
                Demo code (emailed in production): <strong>{challenge.devCode}</strong>
              </p>
            ) : (
              <p className="panel__hint">
                We sent a 6-digit code to <strong>{email.trim()}</strong>. Check your email and enter it below.
              </p>
            )}
            <label className="panel__field">
              6-digit code
              <input
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                inputMode="numeric"
                autoComplete="one-time-code"
              />
            </label>
            <div className="panel__row">
              <button type="submit" disabled={busy || code.length !== 6}>
                Verify
              </button>
              <button
                type="button"
                className="panel__link"
                onClick={() => {
                  setChallenge(null);
                  setCode("");
                  setError(null);
                }}
              >
                Use another email
              </button>
            </div>
          </>
        )}

        {error && <p className="panel__error" role="alert">{error}</p>}
      </form>
    </section>
  );
}
