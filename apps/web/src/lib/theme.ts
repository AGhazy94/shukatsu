import { useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

export type Theme = "system" | "light" | "dark";

// A cookie, not localStorage: the port changes on every launch and cookies ignore the port.
const COOKIE = "shukatsu_theme";
const listeners = new Set<() => void>();

function read(): Theme {
  const value = document.cookie.match(/(?:^|;\s*)shukatsu_theme=(light|dark|system)/)?.[1];
  return value === "light" || value === "dark" ? value : "system";
}

function apply(theme: Theme) {
  // biome-ignore lint/suspicious/noDocumentCookie: one fixed word, read back synchronously by index.html before first paint
  document.cookie = `${COOKIE}=${theme}; Path=/; Max-Age=31536000; SameSite=Strict`;
  // "system" leaves data-theme off, so tokens.css follows prefers-color-scheme live.
  if (theme === "system") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.dataset.theme = theme;
  for (const listener of listeners) listener();
}

/** Saves the choice and cross-fades the page into it; index.html applies the cookie before first paint. */
export function setTheme(theme: Theme) {
  const root = document.documentElement;
  if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    apply(theme);
    return;
  }
  root.classList.add("vt-theme");
  const transition = document.startViewTransition(() => flushSync(() => apply(theme)));
  transition.finished.finally(() => root.classList.remove("vt-theme"));
}

export function useTheme() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    read,
    () => "system" as Theme,
  );
}
