// Crok Desktop's renderer: the React window over the store (store/store.ts), which talks to the
// harness through the preload bridge (window.crok).
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/app.css";
import { App } from "./App";
import { initialize } from "./store/store";

const root = createRoot(document.getElementById("root")!);
root.render(
  <StrictMode>
    <App />
  </StrictMode>,
);
void initialize().catch((error) => {
  console.error("Crok Desktop failed to start", error);
  document.getElementById("root")!.textContent = `Crok Desktop failed to start: ${error instanceof Error ? error.message : String(error)}`;
});
