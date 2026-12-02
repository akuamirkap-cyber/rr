import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import "./live-menu.css";
import "./supergt.css";
import "./arcade-hud.css";
import App from "./App.tsx";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
