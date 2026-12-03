import { useRef, useState } from "react";
import { api } from "../net/api";
import { RepoBadge } from "./RepoBadge";
import { ACCESS_TIERS, HERO_CAST, SHOWCASE_SCENES, SQUARE_ACTIVITIES, WORLD_HIGHLIGHTS } from "./accessGateContent";
import "./AccessGate.css";

export function AccessGate({ onEnter }: { onEnter: () => void }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [error, setError] = useState<string | null>(null);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [sceneIndex, setSceneIndex] = useState(0);
  const emailInputRef = useRef<HTMLInputElement>(null);

  const activeScene = SHOWCASE_SCENES[sceneIndex] ?? SHOWCASE_SCENES[0];

  async function signIn() {
    setBusy(true);
    setError(null);
    try {
      const res = mode === "signup" ? await api.authSignup(email) : await api.authLogin(email);
      if (!res.devCode) {
        onEnter();
        return;
      }
      // Email is sent, not a session. Enter only after the code is verified.
      setDevCode(res.devCode);
    } catch (e) {
      setError(e instanceof Error ? e.message : "sign-in failed");
    } finally {
      setBusy(false);
    }
  }

  async function verifyCode() {
    setBusy(true);
    setError(null);
    try {
      await api.authVerify(email, code);
      onEnter();
    } catch (e) {
      setError(e instanceof Error ? e.message : "verification failed");
    } finally {
      setBusy(false);
    }
  }

  function focusPortal(targetMode?: "login" | "signup") {
    if (targetMode) {
      setMode(targetMode);
      setDevCode(null);
      setCode("");
      setError(null);
    }
    emailInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    emailInputRef.current?.focus();
  }

  return (
    <main className="gate" aria-label="Welcome to Nervix World">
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
            <nav className="gate__nav-links" aria-label="Explore landing sections">
              <a href="#cast">Characters</a>
              <a href="#city">The City</a>
              <a href="#access">Access</a>
            </nav>
            <span className="gate__live-pill">
              <span className="gate__live-dot" aria-hidden="true" />
              Live 3D District
            </span>
          </div>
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
                  {devCode
                    ? "Enter your 6-digit code to step inside."
                    : mode === "signup"
                      ? "Create a free account to start exploring in seconds."
                      : "Sign in with your verified email to continue."}
                </p>
              </div>
              <span className="gate__mode-pill">{devCode ? "Verify" : mode === "signup" ? "Join" : "Sign in"}</span>
            </div>

            <form
              className="gate__signin"
              onSubmit={(e) => {
                e.preventDefault();
                if (devCode) {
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
                  disabled={Boolean(devCode)}
                />
              </label>

              {devCode ? (
                <>
                  <div className="gate__code-banner">
                    <p className="gate__hint">
                      Demo code (emailed in production): <strong>{devCode}</strong>
                    </p>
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
                      setDevCode(null);
                      setCode("");
                      setError(null);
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
                    className="gate__link"
                    onClick={() => {
                      setMode(mode === "login" ? "signup" : "login");
                      setError(null);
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
                Signed out? You can read this page, but entering needs a verified account — access
                always comes from the server, never from the browser.
              </p>
              <RepoBadge variant="inline" />
            </div>
          </div>
        </section>
      </div>

      <div className="gate__sections">
        <section id="cast" className="gate__section" aria-labelledby="gate-cast-title">
          <div className="gate__section-head">
            <p className="gate__section-eyebrow">Sculpted AV2 Lineup</p>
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
        </section>

        <section id="access" className="gate__section" aria-labelledby="gate-access-title">
          <div className="gate__section-head">
            <p className="gate__section-eyebrow">Transparent Progression</p>
            <h2 id="gate-access-title" className="gate__section-title">Start free, grow into your own house</h2>
            <p className="gate__section-desc">
              Build access requires a verified account and either a merchant membership or an approved founding merchant invite.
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
            <p>Create your free account in 15 seconds and explore the city in real-time 3D.</p>
          </div>
          <button type="button" className="gate__cta-btn" onClick={() => focusPortal("signup")}>
            Enter Nervix World
          </button>
        </div>
      </div>
    </main>
  );
}
