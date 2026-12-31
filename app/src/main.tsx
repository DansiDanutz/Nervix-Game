import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { cornerRequested } from "./corner/cornerFacts";
import { startDisplayCadence } from "./render/displayCadence";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("root element missing");

// Sampled before the world draws: the quality probe needs the idle cadence (displayCadence.ts).
startDisplayCadence();

// DEV only: ?view=corner opens the cafe corner look test instead of the game. The production build drops it.
const CornerView = import.meta.env.DEV && cornerRequested(window.location.search) ? lazy(() => import("./corner/CornerView")) : null;

createRoot(root).render(
  <StrictMode>
    {CornerView ? <Suspense fallback={null}><CornerView /></Suspense> : <App />}
  </StrictMode>,
);