import "@fontsource-variable/atkinson-hyperlegible-next";
import "@fontsource-variable/pixelify-sans";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { applyPrefs } from "./lib/prefs.ts";
import { Crash } from "./ui/Crash.tsx";
import "./ui/style.css";

applyPrefs();
createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <Crash>
      <App />
    </Crash>
  </StrictMode>,
);
