import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { startSession } from "@/lib/session";
import "./index.css";

const root = document.getElementById("root");
if (!root) throw new Error("#root is missing from index.html");

// A new launch link opened in this same tab changes only the fragment; start over to swap its key.
window.addEventListener("hashchange", () => {
  if (new URLSearchParams(window.location.hash.slice(1)).has("k")) window.location.reload();
});

// The router reads the address when it is created, so it loads only after the launch key is swapped and dropped.
startSession().finally(async () => {
  const { App } = await import("@/app");
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
