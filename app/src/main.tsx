import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { startDisplayCadence } from "./render/displayCadence";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("root element missing");

// Sampled before the world draws: the quality probe needs the idle cadence (displayCadence.ts).
startDisplayCadence();

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);