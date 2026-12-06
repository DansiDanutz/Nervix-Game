import { useEffect, useRef, useState } from "react";
import { api } from "../net/api";
import { authThrownMessage, parseAuthChallenge, parseAuthVerify, type AuthMode } from "../net/api/authFlow";
import { RepoBadge } from "./RepoBadge";
import { LINK_REL } from "./repoBadgeModel";
import { useRepoMeta } from "./useRepoMeta";
import { ACCESS_TIERS, HERO_CAST, MARKET_PAGE, SHOWCASE_SCENES, SQUARE_ACTIVITIES, WORLD_HIGHLIGHTS } from "./accessGateContent";
import { MARKET_HASH } from "./marketRoute";
import { useMarketRoute } from "./useMarketRoute";
import { MarketPublicPage } from "./MarketPublicPage";
import "./AccessGate.css";

export function AccessGate({ onEnter }: { onEnter: () => void }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<AuthMode>("login");
  const [error, setError] = useState<string | null>(null);
  const [suggestedMode, setSuggestedMode] = useState<AuthMode | null>(null);
  const [challenge, setChallenge] = useState<{ devCode: string | null; emailed: boolean } | null>(null);
  const [code, setCode] = useState("");
  const [sceneIndex, setSceneIndex] = useState(0);
  const [navOpen, setNavOpen] = useState(false);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const { url: repoUrl } = useRepoMeta();
  // #market: the Market Corner's public page over the landing page, which is inert while it is open.
  const market = useMarketRoute();

  const activeScene = SHOWCASE_SCENES[sceneIndex] ?? SHOWCASE_SCENES[0];

  useEffect(() => {
    return () => {
      window.scrollTo(0, 0);
    };
  }, []);

  useEffect(() => {
    if (!navOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setNavOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [navOpen]);

  async function signIn() {
    setBusy(true);
    setError(null);
    setSuggestedMode(null);
    try {
      const res = mode === "signup" ? await api.authSignup(email) : await api.authLogin(email);
      const outcome = parseAuthChallenge(res, mode);
      if (!outcome.ok) {
        setError(outcome.message);
        setSuggestedMode(outcome.suggestedMode ?? null);
        return;
      }
      // Code issued (demo devCode or emailed in production). Enter only after verifying.
      setChallenge({ devCode: outcome.devCode, emailed: outcome.emailed });
      setCode("");
    } catch (e) {
      setError(authThrownMessage(e, mode));
    } finally {
      setBusy(false);
    }
  }

  async function verifyCode() {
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
      onEnter();
    } catch (e) {
      setError(authThrownMessage(e, "verify"));
    } finally {
      setBusy(false);
    }
  }

  function focusPortal(targetMode?: AuthMode) {
    setNavOpen(false);
    if (targetMode) {
      setMode(targetMode);
      setChallenge(null);
      setCode("");
      setError(null);
      setSuggestedMode(null);
    }
    emailInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    emailInputRef.current?.focus();
  }

  return (
    <>
    <div className="gate" inert={market.open}>
      <main aria-label="Welcome to Nervix World">
        <div className="gate__stage">
          <div className="gate__backdrop" aria-hidden="true">
            {SHOWCASE_SCENES.map((scene, idx) => (
              <img
                key={scene.id}
                src={scene.image}
                alt=""
                className={`gate__backdrop-img${idx === sceneIndex ? " is-active" : ""}`}
                loading={idx === 0 ? "eager" : "lazy"}
              />
            ))}
          </div>
          <div className="gate__scrim" aria-hidden="true" />

          <header className="gate__nav">
            <div className="gate__brand">
              <span className="gate__crest" aria-hidden="true">N</span>
              <div className="gate__brand-text">
                <span className="gate__brand-name">Nervix World</span>
                <span className="gate__brand-sub">Mediterranean Commerce City</span>
              </div>
            </div>

            <div className="gate__nav-actions">
              <span className="gate__live-pill">
                <span className="gate__live-dot" aria-hidden="true" />
                Live 3D District
              </span>
              <button
                type="button"
                className="gate__nav-toggle"
                aria-expanded={navOpen}
                aria-controls="gate-nav-links"
                onClick={() => setNavOpen((v) => !v)}
              >
                <span>{navOpen ? "Close" : "Menu"}</span>
                <span className="gate__nav-toggle-icon" aria-hidden="true">{navOpen ? "×" : "☰"}</span>
              </button>
            </div>

            <nav
              id="gate-nav-links"
              className={`gate__nav-links${navOpen ? " is-open" : ""}`}
              aria-label="Explore landing sections"
            >
              <a href="#cast" onClick={() => setNavOpen(false)}>Characters</a>
              <a href="#city" onClick={() => setNavOpen(false)}>The City</a>
              <a href="#square" onClick={() => setNavOpen(false)}>In The Square</a>
              <a href="#access" onClick={() => setNavOpen(false)}>Access</a>
            </nav>
          </header>

          <section className="gate__hero" aria-labelledby="gate-hero-title">
            <div className="gate__story">
              <span className="gate__kicker">Real-Time 3D Browser World · Powered by NervixPay</span>
              <h1 id="gate-hero-title" className="gate__title">
                Nervix World
                <span className="gate__title-accent">The city is the interface.</span>
              </h1>
              <p className="gate__lead">
                Step into a golden-hour Mediterranean city built for real businesses and live players.
                Walk sunlit squares, enter verified merchant houses, meet AI hosts, and build your own
                3D storefront — straight in your browser.
              </p>

              <div className="gate__switcher">
                <div className="gate__switcher-row" role="group" aria-label="Preview world locations">
                  {SHOWCASE_SCENES.map((scene, idx) => (
                    <button
                      key={scene.id}
                      type="button"
                      className="gate__scene-btn"
                      aria-pressed={idx === sceneIndex}
                      onClick={() => setSceneIndex(idx)}
                    >
                      <img src={scene.image} alt="" className="gate__scene-thumb" aria-hidden="true" />
                      <span>{scene.tabLabel}</span>
                    </button>
                  ))}
                </div>
                <p className="gate__scene-caption" aria-live="polite">
                  <strong>{activeScene.title}:</strong> {activeScene.caption}
                </p>
              </div>

              <div className="gate__highlights" aria-label="World highlights">
                {WORLD_HIGHLIGHTS.map((item) => (
                  <div key={item.value} className="gate__stat">
                    <strong>{item.value}</strong>
                    <span>{item.label}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="gate__card" id="enter">
              <div className="gate__card-head">
                <div>
                  <h2 className="gate__card-title">Enter Fountain Square</h2>
                  <p className="gate__card-sub">
                    {challenge
                      ? "Enter your 6-digit verification code to step inside."
                      : mode === "signup"
                        ? "Passwordless sign-up — we send a 6-digit one-time code to your email."
                        : "Passwordless sign-in — enter your email for a 6-digit one-time code."}
                  </p>
                </div>
                <span className="gate__mode-pill">{challenge ? "Verify" : mode === "signup" ? "Join" : "Sign in"}</span>
              </div>

              <form
                className="gate__signin"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (challenge) {
                    if (!busy && code.length === 6) void verifyCode();
                  } else if (!busy && email.includes("@")) {
                    void signIn();
                  }
                }}
              >
                <label>
                  Email
                  <input
                    ref={emailInputRef}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    type="email"
                    autoComplete="email"
                    placeholder="you@domain.com"
                    disabled={Boolean(challenge)}
                  />
                </label>

                {challenge ? (
                  <>
                    <div className="gate__code-banner">
                      {challenge.devCode ? (
                        <p className="gate__hint">
                          Demo code (emailed in production): <strong>{challenge.devCode}</strong>
                        </p>
                      ) : (
                        <p className="gate__hint">
                          We sent a 6-digit code to <strong>{email.trim()}</strong>. Check your inbox and enter it below.
                        </p>
                      )}
                    </div>
                    <input
                      value={code}
                      onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      placeholder="6-digit code"
                      aria-label="6-digit verification code"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                    />
                    <button
                      type="submit"
                      className="gate__primary-btn"
                      disabled={busy || code.length !== 6}
                    >
                      Verify
                    </button>
                    <button
                      type="button"
                      className="gate__link"
                      onClick={() => {
                        setChallenge(null);
                        setCode("");
                        setError(null);
                        setSuggestedMode(null);
                      }}
                    >
                      Use another email
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="submit"
                      className="gate__primary-btn"
                      disabled={busy || !email.includes("@")}
                    >
                      {mode === "signup" ? "Create account" : "Sign in"}
                    </button>
                    <button
                      type="button"
                      className={`gate__link${suggestedMode && suggestedMode !== mode ? " gate__link--emphasized" : ""}`}
                      onClick={() => {
                        setMode(mode === "login" ? "signup" : "login");
                        setError(null);
                        setSuggestedMode(null);
                      }}
                    >
                      {mode === "login" ? "New here? Create an account" : "Have an account? Sign in"}
                    </button>
                  </>
                )}

                {error && <p className="gate__error" role="alert">{error}</p>}
              </form>

              <div className="gate__card-foot">
                <p className="gate__hint">
                  No password to remember: verify your email with a one-time 6-digit code to enter
                  Fountain Square free. Account access is always verified on the server.
                </p>
                <RepoBadge variant="inline" />
              </div>
            </div>
          </section>
        </div>

        <div className="gate__sections">
          <section id="cast" className="gate__section" aria-labelledby="gate-cast-title">
            <div className="gate__section-head">
              <p className="gate__section-eyebrow">Sculpted 3D Hero Cast</p>
              <h2 id="gate-cast-title" className="gate__section-title">Choose your hero in the square</h2>
              <p className="gate__section-desc">
                Every character is a full 3D sculpted hero rigged with smooth locomotion, warm golden-hour
                rim lighting, and live multiplayer presence — switch anytime inside the world.
              </p>
            </div>
            <div className="gate__cast-grid">
              {HERO_CAST.map((hero) => (
                <article key={hero.id} className="gate__hero-card">
                  <div className="gate__hero-media">
                    <img src={hero.image} alt={hero.alt} loading="lazy" />
                  </div>
                  <div className="gate__hero-body">
                    <div className="gate__hero-top">
                      <h3 className="gate__hero-name">{hero.name}</h3>
                      <span className="gate__hero-role" style={{ background: hero.accent }}>{hero.role}</span>
                    </div>
                    <p className="gate__hero-detail">{hero.detail}</p>
                  </div>
                </article>
              ))}
            </div>
          </section>

          <section id="city" className="gate__section" aria-labelledby="gate-city-title">
            <div className="gate__section-head">
              <p className="gate__section-eyebrow">Live In-Engine Environments</p>
              <h2 id="gate-city-title" className="gate__section-title">Three places waiting beyond the gate</h2>
              <p className="gate__section-desc">
                Every screenshot below comes directly from Nervix World — golden-hour architecture,
                walk-in merchant shops, and social gathering halls running live in your browser.
              </p>
            </div>
            <div className="gate__worlds-grid">
              {SHOWCASE_SCENES.map((scene) => (
                <article key={scene.id} className="gate__world-card">
                  <img src={scene.image} alt={scene.alt} loading="lazy" />
                  <div className="gate__world-body">
                    <span className="gate__world-kicker">{scene.kicker}</span>
                    <h3>{scene.title}</h3>
                    <p>{scene.caption}</p>
                  </div>
                </article>
              ))}
            </div>
          </section>

          <section id="square" className="gate__section" aria-labelledby="gate-square-title">
            <div className="gate__section-head">
              <p className="gate__section-eyebrow">Life In The Square</p>
              <h2 id="gate-square-title" className="gate__section-title">Seven things to do before you open a door</h2>
              <p className="gate__section-desc">
                All of it is free to play from the moment you arrive, and all of it is in the game today.
              </p>
            </div>
            <ul className="gate__activities">
              {SQUARE_ACTIVITIES.map((activity, index) => (
                <li key={activity.id} className="gate__activity" data-activity={activity.id}>
                  <span className="gate__activity-step" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
                  <h3 className="gate__activity-title">{activity.title}</h3>
                  <p>{activity.body}</p>
                </li>
              ))}
            </ul>
            <p className="gate__market">
              <a id="gate-market-link" href={MARKET_HASH} className="gate__link gate__link--emphasized gate__market-link" data-testid="gate-market-link">
                {MARKET_PAGE.link}
              </a>
              <span className="gate__market-note">{MARKET_PAGE.linkNote}</span>
            </p>
          </section>

          <section id="access" className="gate__section" aria-labelledby="gate-access-title">
            <div className="gate__section-head">
              <p className="gate__section-eyebrow">Transparent Progression</p>
              <h2 id="gate-access-title" className="gate__section-title">Start free, grow into your own house</h2>
              <p className="gate__section-desc">
                Access is verified directly on the server from your account profile and membership status.
              </p>
            </div>
            <ul className="gate__levels">
              {ACCESS_TIERS.map((tier) => (
                <li key={tier.id} className="gate__level">
                  <div className="gate__level-top">
                    <span className="gate__badge">{tier.id}</span>
                    <span className="gate__level-step">{tier.step}</span>
                  </div>
                  <strong>{tier.title}</strong>
                  <p>{tier.body}</p>
                </li>
              ))}
            </ul>
          </section>

          <div className="gate__cta-banner">
            <div>
              <h2>Ready to step onto Fountain Square?</h2>
              <p>Create your free account in seconds with a one-time email code and explore in real-time 3D.</p>
            </div>
            <button type="button" className="gate__cta-btn" onClick={() => focusPortal("signup")}>
              Enter Nervix World
            </button>
          </div>
        </div>
      </main>

      <footer className="gate__footer" aria-label="Privacy, terms, and support">
        <div className="gate__footer-inner">
          <div className="gate__footer-grid">
            <section className="gate__footer-col" aria-labelledby="gate-footer-privacy">
              <h2 id="gate-footer-privacy">Privacy</h2>
              <p>
                Your email is used only for one-time sign-in codes and is never displayed in the world.
                In-world privacy settings let you hide your display name or appear anonymously, and
                photo-mode postcards stay on your device.
              </p>
            </section>
            <section className="gate__footer-col" aria-labelledby="gate-footer-terms">
              <h2 id="gate-footer-terms">Terms</h2>
              <p>
                Exploring Fountain Square and the Lost Seals quest is free with no purchase required.
                Opening a merchant house requires verified business credentials and an active monthly
                membership; all storefronts are subject to platform moderation.
              </p>
            </section>
            <section className="gate__footer-col" aria-labelledby="gate-footer-support">
              <h2 id="gate-footer-support">Support</h2>
              <p>
                Found a bug, need help signing in, or have a question about merchant verification?
                Open an issue on the public repository or review the access tiers above.
              </p>
              <nav className="gate__footer-links" aria-label="Support and quick links">
                <a href={`${repoUrl}/issues`} target="_blank" rel={LINK_REL}>
                  Report an issue on GitHub
                </a>
                <a href={repoUrl} target="_blank" rel={LINK_REL}>
                  View open-source code
                </a>
                <a href="#enter">Sign in or create account</a>
              </nav>
            </section>
          </div>
          <div className="gate__footer-bar">
            <span>Nervix World · Powered by NervixPay</span>
            <span>Real-time 3D browser world · Server-verified commerce</span>
          </div>
        </div>
      </footer>
    </div>
    {market.open && <MarketPublicPage onClose={market.close} returnFocus={() => document.getElementById("gate-market-link")} />}
    </>
  );
}
