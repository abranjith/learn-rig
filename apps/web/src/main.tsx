import { applyThemeAttributes, PREFERS_DARK_QUERY } from "@learn-rig/ui";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { readSessionToken } from "./api/token.js";
import { App } from "./app.tsx";
import { readAppearance } from "./lib/storage.js";
import "./styles.css";

const container = document.getElementById("root");
if (container === null) {
  throw new Error("learn-rig: #root element missing from index.html");
}

// Theme the first paint; ThemeProvider keeps the attributes in sync afterwards.
applyThemeAttributes(
  document.documentElement,
  readAppearance(),
  window.matchMedia(PREFERS_DARK_QUERY).matches,
);
readSessionToken();

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
